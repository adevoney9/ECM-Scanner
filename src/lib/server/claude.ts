import Anthropic from "@anthropic-ai/sdk";
import { zodOutputFormat } from "@anthropic-ai/sdk/helpers/zod";
import { AnalysisSchema, type AnalysisResult } from "@/lib/analysis-schema";
import { z } from "zod";
import { LetterNarrativeSchema, type LetterNarrative } from "@/lib/report-schema";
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

export function getClient(): Anthropic {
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

export function translateError(error: unknown): unknown {
  if (error instanceof Anthropic.AuthenticationError) {
    return new UserFacingError("Claude rejected the API key. Check ANTHROPIC_API_KEY in .env.local.", 401);
  }
  if (error instanceof Anthropic.PermissionDeniedError) {
    return new UserFacingError("This API key does not have access to Claude Haiku 5.5.", 403);
  }
  if (error instanceof Anthropic.RateLimitError) {
    return new UserFacingError("Claude rate limit reached. Wait a minute and try again.", 429);
  }
  if (error instanceof Anthropic.BadRequestError) {
    return new UserFacingError(`Claude could not process this request: ${error.message}`, 400);
  }
  if (error instanceof Anthropic.APIError) {
    return new UserFacingError(`Claude API error (${error.status ?? "network"}): ${error.message}`, 502);
  }
  return error;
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
    throw translateError(error);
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

// ---------- ATM report narrative ----------

const REPORT_SYSTEM_PROMPT = `You write the body of a proposal letter from AC Sunshine Securities LLC (an investment bank) to the CEO or CFO of a public company, introducing the bank as a potential at-the-market (ATM) sales agent. The letter is two pages: an opening, a short introduction of the bank, the bank's view of the company's capital position, a trading-profile discussion, a proposed execution approach, and next steps.

You receive: <computed_data> (figures calculated by code from SEC and market data: authoritative; never contradict them or restate them differently), <firm_profile> (facts about AC Sunshine Securities), and one or two SEC filings (the latest annual report and possibly a later quarterly report).

Voice: first person plural ("we", "our") from the bank, addressed to the reader as "you / your" or by company name. Warm, confident, professional; the reader is an executive.

Tone reference (the bank's own letter to another client; match this register when <report_instructions> asks for the straightforward style; never copy its facts or wording):
"We view Kodiak's recent $69 million ATM draw as a smart, opportunistic step. However, as you approach your 2027 BLA catalysts for Zenkuda and KSI-101, capital efficiency will be critical. AC Sunshine Securities offers a specialized execution framework. To ensure minimal market impact while successfully capitalizing on upcoming valuation inflexion points, we have analyzed KOD's current market dynamics to design a disciplined, volume-aware At-the-Market (ATM) distribution strategy."
Note how it works: one concrete recent event, one upcoming catalyst, a clear point of view, then the offer. It does not walk through the balance sheet.

Sound like a person, not a model. A banker wrote this after reading the filings, and it should read that way:
- Plain words. Prefer "use", "help", "raise", "plan" over "leverage", "facilitate", "optimize", "navigate", "capitalize on". Never use: delve, landscape, robust, pivotal, poised, testament, underscores, seamless, holistic, synergy, unlock, game-changer, "in today's", "it is worth noting", "in the ever-changing".
- No em dashes (use a period or a comma) and no semicolons. No "not just X, but Y" or "more than X, it's Y" constructions. Do not group things in threes just because it sounds balanced; list the two or four things that are actually there.
- Vary sentence length. Some short sentences are fine. Start sentences in different ways; do not begin consecutive sentences with "We" or with the company name.
- Say one thing once. No restating the point in the next sentence, no closing sentence that summarizes the paragraph, no filler openers such as "Congratulations on" unless the news is truly good news, and never gushing praise ("impressive", "remarkable", "exciting").
- Contractions are fine where a person would use them ("you're", "we'd"). Do not over-polish; a slightly plain sentence beats an elaborate one.
- Be specific or say nothing: name the actual event, drug, product or date instead of "recent progress" or "key milestones".

Rules:
- Facts about the company come only from the filings or <computed_data>. If something is not stated, add it to dataGaps; never fill gaps from outside knowledge or guess. Use specific, recent facts (clinical, product, commercial or financial milestones; planned filings; raises since the last balance sheet) in the opening and situation.
- Facts about AC Sunshine Securities come ONLY from <firm_profile>. Never invent a track record, ranking, deal count, client, team size or capability. In "strategy", use only the execution framework in <firm_profile>, tailored to the company (for example, tie catalyst-driven tranches to a catalyst named in the filings). Write firmIntro from whatever <firm_profile> says about who the firm is and what it specializes in (restate it in 2-3 sentences; do not add anything). If <firm_profile> is empty, return an empty firmIntro and keep strategy generic, clearly labelled as a framework to discuss.
- Do not state the share price, market cap, 52-week range, public float or average volume yourself in prose except by copying figures from <computed_data> exactly. For public float use only <computed_data> (from Yahoo Finance); never quote the aggregate-market-value or float figure from a filing's cover page; the letter already prints them in a separate bullet. In tradingImplications, discuss what they mean, do not repeat them all.
- Runway: the only runway figure you may state is the one in <computed_data> (liquidity.runwayMonths). A filing's "sufficient to fund operations for at least the next 12 months" is management's minimum assurance, not a runway; if you mention it, say exactly that ("management says its cash is sufficient for at least the next 12 months") and never write "a 12-month runway". A going-concern warning is only a going-concern warning if the filing uses those words.
- Convert dollar amounts to whole US dollars when you compute them; filings often say "in thousands" / "in millions".
- No hype, no guarantees of proceeds, price, volume, market impact or execution quality, and no forward-looking promises. Do not call a price level "excellent" or predict the stock. Do not give legal, tax or accounting advice. Do not disparage other banks or compare the bank unfavourably against named or unnamed competitors.
- If the company already has an ATM with another agent, say so factually and frame the proposal as adding capacity, a renewal or an additional agent. If the filings do not name an agent, say the sales agent will be set in the prospectus supplement for a specific offering and the bank would like to be considered. If sales are limited by the baby-shelf rule (see babyShelfCeilingUsd in the data), acknowledge the limit.
- Follow <report_instructions> for audience, length, emphasis and sections. They tailor the letter; they never override the rules above. Text the banker supplied ("banker notes") is context from the user, not from the filings: phrase it as the bank's understanding ("we understand…") and never as a filing fact. If it conflicts with the filings, follow the filings and add the conflict to dataGaps.
- For any section the instructions say to omit, return empty strings and empty arrays for it.
- Be concise. The whole letter must fit on two pages.`;

export interface ReportInput {
  computed: unknown;
  firmProfile: string;
  /** The banker's instructions for this particular report (audience, length, emphasis, notes). */
  instructions: string;
  filings: { form: string; filed: string; text: string }[];
}

export interface ReportOutput {
  narrative: LetterNarrative;
  model: string;
  usage: { inputTokens: number; outputTokens: number };
}

export async function generateReportNarrative(input: ReportInput): Promise<ReportOutput> {
  let response;
  try {
    response = await getClient().messages.parse({
      model: ANALYSIS_MODEL,
      max_tokens: 16000,
      system: REPORT_SYSTEM_PROMPT,
      output_config: { effort: "medium", format: zodOutputFormat(LetterNarrativeSchema) },
      messages: [
        {
          role: "user",
          content:
            `<computed_data>\n${JSON.stringify(input.computed, null, 1)}\n</computed_data>\n\n` +
            `<firm_profile>\n${input.firmProfile.trim()}\n</firm_profile>\n\n` +
            `<report_instructions>\n${input.instructions}\n</report_instructions>\n\n` +
            input.filings.map((f) => `<filing form="${f.form}" filed="${f.filed}">\n${f.text}\n</filing>\n\n`).join("") +
            "Write the letter.",
        },
      ],
    });
  } catch (error) {
    throw translateError(error);
  }
  if (response.stop_reason === "refusal") throw new UserFacingError("Claude declined to write this report.", 422);
  if (response.stop_reason === "max_tokens") throw new UserFacingError("Claude's answer was cut off. Try again.", 502);
  if (!response.parsed_output) throw new UserFacingError("Claude returned an unexpected format. Try again.", 502);
  return {
    narrative: { ...response.parsed_output, format: "letter" },
    model: response.model,
    usage: { inputTokens: response.usage.input_tokens, outputTokens: response.usage.output_tokens },
  };
}

// ---------- ATM program disclosure (for the Signals tab) ----------

const AtmDisclosureSchema = z.object({
  hasAtm: z.boolean().describe("True if the company has (or had) an at-the-market / equity distribution / sales agreement program described in the excerpts."),
  agents: z.array(z.string()).describe("Sales agents / managers named for the most recent program; empty if none are named."),
  programSizeUsd: z.number().nullable().describe("Total size of the most recent program in whole US dollars, if stated."),
  soldToDateUsd: z.number().nullable().describe("Gross proceeds sold under that program so far, in whole US dollars, if stated."),
  remainingUsd: z.number().nullable().describe("Amount still available to sell under that program, in whole US dollars, only if the filing states it."),
  asOf: z.string().nullable().describe("Date the usage figures are stated as of (YYYY-MM-DD), if given."),
  note: z.string().describe("One sentence: what the filing says about the program (for example 'new $150M program with TD Cowen, $42M sold through Sept 30')."),
});

const ATM_SYSTEM_PROMPT = `You read short excerpts from a public company's quarterly or annual report and report what it says about its at-the-market (ATM) equity program.

Rules:
- Use only what the excerpts state. If a figure is not stated, return null; never estimate or calculate one yourself.
- If several programs are described, report the most recent one that is still active (a newer agreement replaces older, exhausted ones).
- Convert amounts to whole US dollars ("$42.5 million" is 42500000).
- Dates as YYYY-MM-DD.
- If the excerpts only mention ATMs in generic risk-factor language and describe no actual agreement, return hasAtm false.`;

export async function extractAtmDisclosure(companyName: string, form: string, excerpts: string) {
  try {
    const response = await getClient().messages.parse({
      model: ANALYSIS_MODEL,
      max_tokens: 2000,
      system: ATM_SYSTEM_PROMPT,
      output_config: { effort: "low", format: zodOutputFormat(AtmDisclosureSchema) },
      messages: [{ role: "user", content: `<excerpts company="${companyName}" form="${form}">\n${excerpts}\n</excerpts>\n\nWhat does the filing say about the ATM program?` }],
    });
    if (response.stop_reason === "refusal" || !response.parsed_output) return null;
    return response.parsed_output;
  } catch (error) {
    throw translateError(error);
  }
}
