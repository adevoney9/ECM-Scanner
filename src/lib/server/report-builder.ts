import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { EMPHASIS, SECTIONS, type ReportOptions } from "@/lib/report-options";
import type { FilingRef, Report, ReportData } from "@/lib/types";
import { FIRM } from "@/lib/firm";
import { generateReportNarrative } from "./claude";
import { addActivity, findProspect, insertReport, newId } from "./db";
import { getCompany, getFilingText, getFinancialHistory, lookupTicker } from "./edgar";
import { UserFacingError } from "./http";
import { getAssetSummary, getQuotes } from "./yahoo";

/** Characters of each filing sent to Claude (~4 chars per token). Beyond this the filing is cut off and flagged. */
const MAX_ANNUAL_CHARS = 500_000;
const MAX_QUARTERLY_CHARS = 250_000;
const MAX_OTHER_CHARS = 150_000; // 8-Ks, prospectuses, shelf registrations…
const MAX_TOTAL_CHARS = 1_300_000;

const g = globalThis as unknown as { __reportsInFlight?: Set<string> };
const inFlight = (g.__reportsInFlight ??= new Set());

function readFirmProfile(): string {
  const file = path.join(process.cwd(), "firm-profile.md");
  if (!existsSync(file)) return "";
  return readFileSync(file, "utf8").replace(/<!--[\s\S]*?-->/g, "").trim();
}

const LENGTH_RULES = {
  brief: "Keep it short: about one page. 1-2 sentences per paragraph and 3 strategy points of 1-2 sentences each.",
  standard: "Standard length: two pages. 2-4 sentences per paragraph and 3-4 strategy points of 2-3 sentences each.",
  detailed: "Fuller letter, up to about two and a half pages: paragraphs up to ~5 sentences, 4 strategy points with supporting numbers.",
} as const;
const AUDIENCE = {
  cfo: "the CFO: focus on liquidity, capital structure, financing mechanics and cost of capital.",
  ceo: "the CEO: focus on strategy, growth plans, and how funding supports them; keep mechanics lighter.",
  board: "the board of directors: focus on governance, risk, dilution and capital allocation trade-offs.",
} as const;

const STYLE = {
  straightforward:
    "Writing style: STRAIGHTFORWARD, like the sample in the system prompt. Plain, confident, relationship-style prose that a CEO or CFO reads in one pass. Name one or two concrete, recent company events (a raise, a regulatory, clinical or commercial milestone, a launch) and say why capital efficiency matters next. Do NOT recite balance-sheet detail: no cash-and-investments breakdowns, operating cash-flow figures, individual note tranches, coupons or repayment dates. Use at most one or two numbers per paragraph and round them (\"about $1.9 billion\"). Do not open sentences with \"Per your 10-Q\" or cite filing dates; write \"your recent results\" or simply state the fact. If the filings do not name an ATM agent, say so in one short clause at most (or leave it to dataGaps). Short sentences; no stacked clauses. Read it back as if a banker typed it from memory: plain words, no flourishes, no em dashes.",
  financial:
    "Writing style: FINANCIAL DETAIL. The reader is a finance professional, so specific figures from the filings are welcome: cash and investments, burn, debt structure and maturities, and the existing ATM or shelf position, with the filing and period they come from. Still keep sentences clear and avoid stacking more than two or three numbers in one sentence.",
} as const;

/** Turns the banker's choices into plain instructions for Claude. */
function instructionsFor(o: ReportOptions): string {
  const omitted = SECTIONS.filter((s) => o.hide.includes(s.key)).map((s) => s.label);
  const lines = [
    `Audience: ${AUDIENCE[o.audience]}`,
    STYLE[o.style],
    LENGTH_RULES[o.length],
    o.emphasis.length
      ? `In the situation and strategy parts, lead with and give most weight to: ${o.emphasis
          .map((k) => EMPHASIS.find((e) => e.key === k)?.prompt)
          .filter(Boolean)
          .join("; ")}.`
      : "",
    omitted.length ? `Omit these parts entirely (return empty values): ${omitted.join("; ")}.` : "",
    o.focusNotes.trim() ? `Banker notes, angle for this company: ${o.focusNotes.trim()}` : "",
    o.mustInclude.trim() ? `Banker notes, make sure the letter covers: ${o.mustInclude.trim()}` : "",
    o.avoid.trim() ? `Do not mention or lean on: ${o.avoid.trim()}` : "",
  ];
  return lines.filter(Boolean).join("\n");
}

const toUsd = (n: number | null | undefined) => (n == null ? null : Math.round(n));

export async function buildReport(tickerInput: string, options: ReportOptions): Promise<Report> {
  const ticker = tickerInput.trim().toUpperCase();
  if (inFlight.has(ticker)) throw new UserFacingError(`A report for ${ticker} is already being generated.`, 409);
  inFlight.add(ticker);
  try {
    const match = await lookupTicker(ticker);
    if (!match) throw new UserFacingError(`"${ticker}" is not in the SEC ticker list, so there are no filings to report on.`, 404);

    const [company, history, quotes, summary] = await Promise.all([
      getCompany(match.cik),
      getFinancialHistory(match.cik),
      getQuotes([ticker]).catch(() => []),
      getAssetSummary(ticker).catch(() => null),
    ]);
    const quote = quotes[0];
    const m = company.metrics;

    // Which filings Claude reads: the banker's picks, or the latest annual report plus any later 10-Q.
    const annual = company.filings.find((f) => /^(10-K|20-F|40-F)$/.test(f.form));
    let picked: FilingRef[];
    if (options.filingAccessions.length) {
      picked = options.filingAccessions
        .map((acc) => company.filings.find((f) => f.accession === acc))
        .filter((f): f is FilingRef => !!f);
      if (picked.length === 0) throw new UserFacingError("None of the selected filings were found on EDGAR.", 422);
    } else {
      if (!annual) throw new UserFacingError(`${ticker} has no 10-K, 20-F or 40-F on EDGAR to build a report from.`, 422);
      const quarterly = company.filings.find((f) => f.form === "10-Q" && f.filingDate > annual.filingDate);
      picked = quarterly ? [annual, quarterly] : [annual];
    }
    // Annual reports first, then newest first.
    picked.sort((a, b) => Number(/^(10-K|20-F|40-F)/.test(b.form)) - Number(/^(10-K|20-F|40-F)/.test(a.form)) || b.filingDate.localeCompare(a.filingDate));

    const capFor = (f: FilingRef) => (/^(10-K|20-F|40-F)/.test(f.form) ? MAX_ANNUAL_CHARS : f.form === "10-Q" ? MAX_QUARTERLY_CHARS : MAX_OTHER_CHARS);
    const docs = [];
    let total = 0;
    for (const f of picked) {
      const full = await getFilingText(company.cik, f.accession, f.primaryDocument);
      const text = full.slice(0, capFor(f));
      total += text.length;
      if (total > MAX_TOTAL_CHARS) {
        throw new UserFacingError("The selected filings are too long to read together. Select fewer or shorter filings.", 413);
      }
      docs.push({ form: f.form, date: f.filingDate, url: f.url, text, truncated: full.length > text.length });
    }

    // Everything numeric is computed here, in code.
    const price = quote?.price ?? null;
    const shares = m?.sharesOutstanding?.value ?? null;
    // Public float comes only from Yahoo Finance (float shares × price), never from the 10-K cover page.
    const floatShares = summary?.floatShares ?? null;
    const publicFloat = floatShares != null && price != null ? toUsd(floatShares * price) : null;
    const avgVolume = quote?.avgVolume ?? null;
    const burn = m?.monthlyOperatingBurn;
    const data: Omit<ReportData, "narrative"> = {
      asOf: new Date().toISOString(),
      company: {
        name: company.name,
        ticker,
        cik: company.cik,
        exchange: company.exchanges[0] ?? quote?.exchange ?? null,
        industry: company.sicDescription,
        stateOfIncorporation: company.stateOfIncorporation,
        fiscalYearEnd: company.fiscalYearEnd,
        edgarUrl: company.edgarUrl,
      },
      market: {
        price,
        marketCap: toUsd(quote?.marketCap),
        sharesOutstanding: shares,
        publicFloat,
        publicFloatAsOf: null, // Yahoo's figure is current, so there is no filing date to show
        floatShares: toUsd(floatShares),
        avgDailyVolume: toUsd(avgVolume),
        avgDailyDollarVolume: avgVolume != null && price != null ? toUsd(avgVolume * price) : null,
        dailyTurnoverPct: avgVolume != null && shares ? (avgVolume / shares) * 100 : null,
        babyShelfCeilingUsd: publicFloat != null && publicFloat < 75_000_000 ? toUsd(publicFloat / 3) : null,
        fiftyTwoWeekLow: summary?.fiftyTwoWeekLow ?? null,
        fiftyTwoWeekHigh: summary?.fiftyTwoWeekHigh ?? null,
        shortPercentOfFloat: summary?.shortPercentOfFloat != null ? Math.round(summary.shortPercentOfFloat * 1000) / 10 : null,
      },
      recipient: {
        ...(() => {
          const ceo = summary?.officers.find((o) => /chief executive|\bceo\b/i.test(o.title ?? ""));
          // Yahoo lists credentials ("Victor Perlroth M.D."); a letter addresses "Dr. Perlroth" instead.
          return { name: ceo?.name ?? null, title: ceo ? "Chief Executive Officer" : null };
        })(),
        addressLines: summary?.address ?? [],
      },
      liquidity: {
        cash: toUsd(m?.cash?.value),
        cashAsOf: m?.cash?.asOf ?? null,
        quarterlyBurn: burn != null && burn > 0 ? toUsd(burn * 3) : null,
        runwayMonths: m?.runwayMonths != null ? Math.round(m.runwayMonths * 10) / 10 : null,
        cashFlowPositive: burn === 0,
      },
      history,
      offeringFilings: company.filings
        .filter((f) => /^(S-3|F-3|S-1|F-1|424B)/.test(f.form))
        .slice(0, 15)
        .map((f) => ({ form: f.form, date: f.filingDate, url: f.url })),
      sources: docs.map((d) => ({ form: d.form, date: d.date, url: d.url, truncated: d.truncated })),
    };

    const firmProfile = readFirmProfile();
    const { narrative, model, usage } = await generateReportNarrative({
      computed: { ...data, sources: undefined, offeringFilings: undefined },
      firmProfile,
      instructions: instructionsFor(options),
      filings: docs.map((d) => ({ form: d.form, filed: d.date, text: d.text })),
    });

    narrative.tradingApproach = FIRM.tradingApproach; // fixed, compliance-reviewable wording; editable on the report
    if (!firmProfile.trim()) narrative.firmIntro = "[AC Sunshine Securities introduction to be added before sending. See firm-profile.md.]";
    const report: Report = {
      id: newId(),
      ticker,
      cik: company.cik,
      companyName: company.name,
      createdAt: new Date().toISOString(),
      model,
      usage,
      data: { ...data, narrative, options },
    };
    await insertReport(report);
    const prospect = await findProspect(ticker, company.cik);
    if (prospect) await addActivity(prospect.id, { at: report.createdAt, kind: "update", text: "ATM report generated" });
    return report;
  } finally {
    inFlight.delete(ticker);
  }
}
