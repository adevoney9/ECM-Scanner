import Anthropic from "@anthropic-ai/sdk";
import { zodOutputFormat } from "@anthropic-ai/sdk/helpers/zod";
import { AnalysisSchema, type AnalysisResult } from "@/lib/analysis-schema";
import { UserFacingError } from "./http";

export const ANALYSIS_MODEL = "claude-haiku-5-5";

/**
 * Haiku 5.5 has a 1M-token context window. Plain-text filings average ~4 characters per
 * token, so this leaves headroom for the prompt and output. Longer documents are rejected,
 * not silently truncated, so an analysis never misses part of a filing without saying so.
 */
const MAX_DOCUMENT_CHARS = 3_400_000;

const SYSTEM_PROMPT = `You are an equity capital markets (ECM) analyst at an investment bank. You screen public companies as candidates for at-the-market (ATM) equity offerings, where the bank acts as sales agent selling newly issued shares into the market over time under an effective shelf registration.

You will receive the full text of one SEC filing. Extract what it says that bears on an ATM mandate:
- Liquidity: cash, short-term investments, operating cash burn, and stated runway.
- Going-concern / substantial-doubt language.
- Shelf registration status (Form S-3), and any existing ATM / equity distribution / sales agreement: agents, program size, amount sold to date, termination.
- Whether sales are capped by Form S-3 General Instruction I.B.6 ("baby shelf", public float under $75 million: at most one-third of public float in any 12 months).
- Recent equity and debt financings, stated capital needs and use of proceeds.
- Risk flags (Nasdaq/NYSE deficiency notices, reverse splits, debt covenants, defaults, material litigation) and upcoming catalysts (trial readouts, FDA dates, product launches, debt maturities).

Rules:
- Use only facts stated in this filing. Where the filing does not state a figure, return null instead of estimating it from outside knowledge.
- Convert every dollar amount to whole US dollars. Filings often present tables "in thousands" or "in millions"; apply that scale.
- Dates as YYYY-MM-DD.
- Score ATM fit from 1 (poor) to 10 (excellent). Strong candidates have a real capital need (short runway, upcoming catalysts or spending plans), an effective or fileable S-3, a liquid stock, and no ATM already covering the need. A company with ample cash and no stated need, or with an active, under-used ATM with another agent, scores lower.
- Be concise; the reader is a banker deciding whether to call the CFO.`;

let client: Anthropic | null = null;

function getClient(): Anthropic {
  if (client) return client;
  if (!process.env.ANTHROPIC_API_KEY?.trim()) {
    throw new UserFacingError(
      "ANTHROPIC_API_KEY is not set. Add it to .env.local and restart the dev server to enable filing analysis.",
      500,
    );
  }
  client = new Anthropic();
  return client;
}

export interface AnalyzeInput {
  companyName: string;
  ticker: string;
  form: string;
  filingDate: string;
  text: string;
}

export interface AnalyzeOutput {
  result: AnalysisResult;
  model: string;
  usage: { inputTokens: number; outputTokens: number };
}

export async function analyzeFiling(input: AnalyzeInput): Promise<AnalyzeOutput> {
  if (input.text.length > MAX_DOCUMENT_CHARS) {
    throw new UserFacingError(
      `This filing is too long to analyze in one pass (${(input.text.length / 1e6).toFixed(1)}M characters). ` +
        "Try a shorter filing such as the 10-Q, 8-K or prospectus supplement.",
      413,
    );
  }

  let response;
  try {
    response = await getClient().messages.parse({
      model: ANALYSIS_MODEL,
      max_tokens: 16000,
      system: SYSTEM_PROMPT,
      output_config: {
        effort: "medium",
        format: zodOutputFormat(AnalysisSchema),
      },
      messages: [
        {
          role: "user",
          content:
            `<filing company="${input.companyName}" ticker="${input.ticker}" form="${input.form}" filed="${input.filingDate}">\n` +
            `${input.text}\n</filing>\n\n` +
            "Analyze this filing for ATM-offering suitability.",
        },
      ],
    });
  } catch (error) {
    if (error instanceof Anthropic.AuthenticationError) {
      throw new UserFacingError("Claude rejected the API key. Check ANTHROPIC_API_KEY in .env.local.", 401);
    }
    if (error instanceof Anthropic.PermissionDeniedError) {
      throw new UserFacingError("This API key does not have access to Claude Haiku 5.5.", 403);
    }
    if (error instanceof Anthropic.RateLimitError) {
      throw new UserFacingError("Claude rate limit reached. Wait a minute and try again.", 429);
    }
    if (error instanceof Anthropic.BadRequestError) {
      throw new UserFacingError(`Claude could not process this request: ${error.message}`, 400);
    }
    if (error instanceof Anthropic.APIError) {
      throw new UserFacingError(`Claude API error (${error.status ?? "network"}): ${error.message}`, 502);
    }
    throw error;
  }

  if (response.stop_reason === "refusal") {
    throw new UserFacingError("Claude declined to analyze this document.", 422);
  }
  if (response.stop_reason === "max_tokens") {
    throw new UserFacingError("Claude's answer was cut off before it finished. Try again.", 502);
  }
  if (!response.parsed_output) {
    throw new UserFacingError("Claude returned an answer that did not match the expected format. Try again.", 502);
  }

  return {
    result: response.parsed_output,
    model: response.model,
    usage: { inputTokens: response.usage.input_tokens, outputTokens: response.usage.output_tokens },
  };
}
