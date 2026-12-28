import Anthropic from "@anthropic-ai/sdk";
import { z } from "zod";
import { ANALYSIS_MODEL, getClient, translateError } from "./claude";
import { fullTextSearch, getCompany, getFilingText, lookupTicker } from "./edgar";
import { UserFacingError } from "./http";

/**
 * "Ask Claude about this company": Claude answers questions from the company's own SEC filings. It isn't handed a
 * filing up front; it gets the company's metrics and filing list, then uses two tools to search EDGAR and read
 * just the passages it needs. That keeps most questions to a fraction of the tokens of reading whole filings.
 */

const MAX_TURNS = 8;
const MAX_TOOL_OUTPUT_CHARS = 24_000;
const EXCERPT_RADIUS = 1_200;
const RELEVANT_FORMS = /^(10-K|10-Q|20-F|40-F|6-K|8-K|S-3|F-3|S-1|F-1|424B|EFFECT|DEF 14A|SC 13)/;
const HISTORY_LIMIT = 8;

export interface QaMessage {
  role: "user" | "assistant";
  content: string;
}

export interface QaSource {
  form: string;
  date: string;
  url: string;
}

export interface QaResult {
  answer: string;
  sources: QaSource[];
  /** inputTokens are billed at the full rate; cachedTokens are re-reads of the same conversation, billed at a steep discount. */
  usage: { inputTokens: number; cachedTokens: number; outputTokens: number; toolCalls: number };
}

const SYSTEM_PROMPT = `You are a research assistant on an investment bank's equity capital markets (ECM) desk. You answer questions about ONE public company, using only its SEC filings, which you reach through tools.

How to work:
- You are given the company's key metrics and a list of its recent filings (accession number, form, date). Use search_filings to find where something is discussed, and read_filing to read it. For long filings pass search_terms so you read only the relevant passages. Read as little as you need: usually 2-5 tool calls.
- Typical places to look. ATM sales agent and program: the most recent 424B5 prospectus supplements, an 8-K announcing a sales / equity distribution agreement, the S-3 plan of distribution, and "Liquidity" or "Subsequent events" in the latest 10-Q / 10-K. Amounts raised: the latest 10-Q / 10-K liquidity discussion and equity notes (ATM sales to date, gross vs net proceeds), 8-Ks and 424B5s for individual offerings. Planned raise and use of proceeds: the 424B5 / S-3 "Use of proceeds" and the 10-Q liquidity discussion.
- Ground every fact in a filing and name it (form and date), for example "(10-Q filed 2026-11-13)". Never guess, and never fill gaps from outside knowledge. If you can't find something, say so plainly and say what you checked.
- Be careful with numbers: say whether an amount is authorized or actually sold, gross or net, and what period it covers. Show the arithmetic when you add several offerings. Dollar amounts in USD.
- If the company has terminated an agreement or replaced an agent, say so. If filings conflict, say which is newer.
- Answer directly first, then give the supporting detail. Short paragraphs or "- " bullets. No headings or tables.
- You provide research from public filings, not investment advice.`;

const TOOLS: Anthropic.Tool[] = [
  {
    name: "search_filings",
    description:
      "Full-text search of this company's SEC filings on EDGAR (last 3 years). Returns up to 10 matching filings with form, date, accession number and document name. Use it to find which filing discusses a topic.",
    input_schema: {
      type: "object",
      properties: {
        query: { type: "string", description: 'Search terms. Quote exact phrases, e.g. "sales agreement" OR "at the market".' },
        forms: { type: "array", items: { type: "string" }, description: "Optional form types to limit to, e.g. [\"424B5\", \"8-K\"]." },
      },
      required: ["query"],
    },
  },
  {
    name: "read_filing",
    description:
      "Read part of one of this company's filings. Pass the accession number from the filing list or a search result. For long filings (10-K, 10-Q, prospectuses) pass search_terms to get only the passages around those words; without them a long filing returns just its opening.",
    input_schema: {
      type: "object",
      properties: {
        accession: { type: "string", description: "Accession number, e.g. 0001234567-26-000123." },
        document: { type: "string", description: "Optional document file name (e.g. an exhibit) from a search result. Defaults to the filing's main document." },
        search_terms: { type: "array", items: { type: "string" }, description: "Words or phrases to find, e.g. [\"sales agent\", \"at the market\", \"aggregate offering price\"]." },
      },
      required: ["accession"],
    },
  },
];

const SearchInput = z.object({ query: z.string().min(1).max(300), forms: z.array(z.string().max(12)).max(8).optional() });
const ReadInput = z.object({
  accession: z.string().regex(/^[\d-]+$/),
  document: z.string().regex(/^[\w.\-]+$/).optional(),
  search_terms: z.array(z.string().min(2).max(80)).max(10).optional(),
});

/** Passages around each search term, merged and capped. */
function excerpts(text: string, terms: string[]): string {
  const lower = text.toLowerCase();
  const spans: [number, number][] = [];
  for (const t of terms) {
    const needle = t.toLowerCase();
    let from = 0;
    for (let n = 0; n < 40; n++) {
      const i = lower.indexOf(needle, from);
      if (i < 0) break;
      spans.push([Math.max(0, i - EXCERPT_RADIUS), Math.min(text.length, i + needle.length + EXCERPT_RADIUS)]);
      from = i + needle.length;
    }
  }
  if (spans.length === 0) return "";
  spans.sort((a, b) => a[0] - b[0]);
  const merged: [number, number][] = [];
  for (const s of spans) {
    const last = merged[merged.length - 1];
    if (last && s[0] <= last[1]) last[1] = Math.max(last[1], s[1]);
    else merged.push([...s]);
  }
  let out = "";
  for (const [a, b] of merged) {
    const piece = `[characters ${a}-${b} of ${text.length}]\n${text.slice(a, b)}\n\n`;
    if (out.length + piece.length > MAX_TOOL_OUTPUT_CHARS) return out + "[more matches omitted; narrow the search terms]";
    out += piece;
  }
  return out;
}

export async function askAboutCompany(tickerInput: string, question: string, history: QaMessage[]): Promise<QaResult> {
  const match = await lookupTicker(tickerInput);
  if (!match) throw new UserFacingError(`"${tickerInput.toUpperCase()}" is not in the SEC ticker list, so there are no filings to ask about.`, 404);
  const company = await getCompany(match.cik);

  // Filings Claude may open: the company's own, plus anything its searches turn up.
  const known = new Map(company.filings.map((f) => [f.accession, { form: f.form, date: f.filingDate, document: f.primaryDocument, url: f.url }]));
  const sources = new Map<string, QaSource>();
  let toolCalls = 0;

  async function runTool(name: string, input: unknown): Promise<string> {
    toolCalls++;
    try {
      if (name === "search_filings") {
        const { query, forms } = SearchInput.parse(input);
        const startdt = new Date(Date.now() - 3 * 365 * 86_400_000).toISOString().slice(0, 10);
        const res = await fullTextSearch({ q: query, forms, ciks: [company.cik], startdt });
        const rows = res.hits.slice(0, 10).map((h) => {
          const document = h.id.split(":")[1] ?? "";
          if (!known.has(h.accession)) known.set(h.accession, { form: h.form, date: h.fileDate, document, url: h.url ?? "" });
          return `${h.accession} | ${h.form} | ${h.fileDate} | document: ${document}`;
        });
        return rows.length ? `${res.total} matching documents; top filings:\n${rows.join("\n")}` : "No matches. Try different or fewer search terms.";
      }
      if (name === "read_filing") {
        const { accession, document, search_terms } = ReadInput.parse(input);
        const filing = known.get(accession);
        if (!filing) return "Unknown accession. Use one from the filing list or a search result.";
        const doc = document ?? filing.document;
        const text = await getFilingText(company.cik, accession, doc);
        sources.set(accession, { form: filing.form, date: filing.date, url: filing.url });
        if (search_terms?.length) {
          return excerpts(text, search_terms) || `None of those terms appear in this document (${text.length} characters). Try other wording.`;
        }
        if (text.length <= MAX_TOOL_OUTPUT_CHARS) return text;
        return `${text.slice(0, 14_000)}\n\n[document continues: ${text.length} characters in total. Call read_filing again with search_terms to read specific passages.]`;
      }
      return `Unknown tool ${name}.`;
    } catch (e) {
      return `Error: ${e instanceof Error ? e.message : String(e)}`;
    }
  }

  // What Claude is told up front.
  const m = company.metrics;
  const fact = (label: string, v: { value: number; asOf: string } | null | undefined) => (v ? `${label}: ${v.value} (as of ${v.asOf})` : null);
  const filingList = company.filings
    .filter((f) => RELEVANT_FORMS.test(f.form))
    .slice(0, 80)
    .map((f) => `${f.accession} | ${f.form} | ${f.filingDate}${f.description ? ` | ${f.description}` : ""}`)
    .join("\n");
  const context = [
    `Today is ${new Date().toISOString().slice(0, 10)}.`,
    `Company: ${company.name} (${match.ticker}), CIK ${company.cik}${company.sicDescription ? `, industry: ${company.sicDescription}` : ""}.`,
    m
      ? [
          fact("Cash and investments (cash + short-term investments + marketable securities)", m.cash),
          fact("Shares outstanding", m.sharesOutstanding),
          fact("Public float", m.publicFloat),
          m.runwayMonths != null ? `Estimated cash runway: ${m.runwayMonths.toFixed(1)} months` : null,
        ]
          .filter(Boolean)
          .join("\n")
      : "",
    `424B prospectus supplements filed in the last 12 months: ${company.signals.prospectusSupplements12m}.`,
    `Recent filings (accession | form | filed):\n${filingList}`,
  ]
    .filter(Boolean)
    .join("\n");

  const messages: Anthropic.MessageParam[] = [
    { role: "user", content: `<company_context>\n${context}\n</company_context>` },
    { role: "assistant", content: "Understood. What would you like to know?" },
    ...history.slice(-HISTORY_LIMIT).map((h) => ({ role: h.role, content: h.content }) as Anthropic.MessageParam),
    { role: "user", content: question },
  ];

  const usage = { inputTokens: 0, cachedTokens: 0, outputTokens: 0, toolCalls: 0 };
  const client = getClient();

  for (let turn = 0; turn < MAX_TURNS; turn++) {
    const lastTurn = turn === MAX_TURNS - 1;
    let response: Anthropic.Message;
    try {
      response = await client.messages.create({
        model: ANALYSIS_MODEL,
        max_tokens: 4000,
        system: SYSTEM_PROMPT,
        tools: TOOLS,
        // On the final allowed turn, force an answer from what has been read.
        ...(lastTurn ? { tool_choice: { type: "none" as const } } : {}),
        cache_control: { type: "ephemeral" }, // each loop iteration re-sends the growing conversation: cache it
        messages,
      });
    } catch (error) {
      throw translateError(error);
    }
    usage.inputTokens += response.usage.input_tokens + (response.usage.cache_creation_input_tokens ?? 0);
    usage.cachedTokens += response.usage.cache_read_input_tokens ?? 0;
    usage.outputTokens += response.usage.output_tokens;

    if (response.stop_reason === "refusal") throw new UserFacingError("Claude declined to answer that question.", 422);
    if (response.stop_reason === "max_tokens") throw new UserFacingError("The answer was cut off. Try a narrower question.", 502);

    if (response.stop_reason === "tool_use") {
      messages.push({ role: "assistant", content: response.content });
      const results: Anthropic.ToolResultBlockParam[] = [];
      for (const block of response.content) {
        if (block.type !== "tool_use") continue;
        results.push({ type: "tool_result", tool_use_id: block.id, content: await runTool(block.name, block.input) });
      }
      messages.push({ role: "user", content: results });
      continue;
    }

    const answer = response.content
      .filter((b): b is Anthropic.TextBlock => b.type === "text")
      .map((b) => b.text)
      .join("\n")
      .trim();
    if (!answer) throw new UserFacingError("Claude returned an empty answer. Try rephrasing.", 502);
    return { answer, sources: [...sources.values()], usage: { ...usage, toolCalls } };
  }
  throw new UserFacingError("Claude couldn't finish researching that question. Try a narrower one.", 502);
}
