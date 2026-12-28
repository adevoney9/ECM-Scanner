import { FIRM, signatureFor, signerEmail } from "@/lib/firm";
import { fmtCompact, fmtDate, fmtMoneyCompact, fmtNumber } from "@/lib/format";
import { THEMES, type ReportOptions } from "@/lib/report-options";
import type { LetterNarrative } from "@/lib/report-schema";
import type { ReportData } from "@/lib/types";

/**
 * Everything the printed letter says, resolved from a saved report: the report data, the (possibly hand-edited)
 * narrative, and the display options. The on-screen report and the Word download both read from here, so a
 * figure or sentence can't differ between them. Text keeps `**bold**` markers where words are bold.
 */

const DASH = "—";
export const money = (n: number | null | undefined) => (n == null ? DASH : fmtMoneyCompact(n));
export const num = (n: number | null | undefined) => (n == null ? DASH : fmtCompact(n));
export const price = (n: number) => `$${fmtNumber(n, n < 1 ? 4 : 2)}`;

export const stripCredentials = (name: string) =>
  name.replace(/,?\s+(M\.?D\.?|Ph\.?D\.?|J\.?D\.?|M\.?B\.?A\.?|C\.?P\.?A\.?|Esq\.?)(?=[\s,]|$)/gi, "").trim();

/** "Dr. Victor Perlroth M.D." → "Dr. Perlroth"; no honorific → the full name (we can't guess Mr./Ms.). */
export function salutation(name: string): string {
  const clean = stripCredentials(name);
  const m = clean.match(/^(Dr|Mr|Ms|Mrs|Prof)\.?\s+(.+)$/i);
  if (!m) return clean;
  const last = m[2].trim().split(/\s+/).pop()!;
  return `${m[1][0].toUpperCase()}${m[1].slice(1).toLowerCase()}. ${last}`;
}

export const longDate = (iso: string) => new Date(iso).toLocaleDateString("en-US", { year: "numeric", month: "long", day: "numeric" });

export const DISCLAIMER =
  "This letter is provided by AC Sunshine Securities for discussion purposes only. It is not an offer to sell or a solicitation of an offer to buy any security, and it is not a commitment to underwrite or place any securities. It is based on public information believed to be reliable but not independently verified. Any offering would be made only by means of a prospectus supplement and accompanying prospectus. DRAFT: subject to compliance review before distribution.";

/** The values the page builds in code (each can be replaced by hand; the replacement is saved in `narrative.custom`). */
export function letterTexts(d: ReportData, n: LetterNarrative, opts: ReportOptions) {
  const m = d.market;
  // Hand edits on the page (saved in n.custom) win, even when emptied; otherwise the Display-panel value, then Yahoo's guess.
  const recipientName = n.custom?.recipientName ?? (opts.recipientName || d.recipient?.name || "");
  const recipientTitle = n.custom?.recipientTitle ?? (opts.recipientTitle || d.recipient?.title || "");
  const addressText = n.custom?.recipientAddress ?? (opts.recipientAddress.trim() ? opts.recipientAddress : (d.recipient?.addressLines ?? []).join("\n"));
  const addressLines = addressText.split("\n").filter((l) => l.trim());
  const fromName = n.custom?.fromName ?? (opts.fromName || FIRM.signatory);
  const fromTitle = n.custom?.fromTitle ?? (opts.fromTitle || FIRM.signatoryTitle);

  const priceBits = [
    m.price != null ? `Trading around **${price(m.price)}**` : null,
    m.marketCap != null ? `with a market capitalization of **${money(m.marketCap)}**` : null,
    m.fiftyTwoWeekLow != null && m.fiftyTwoWeekHigh != null ? `and a 52-week range of **${price(m.fiftyTwoWeekLow)} – ${price(m.fiftyTwoWeekHigh)}**` : null,
  ].filter(Boolean);
  const volumeBit =
    m.avgDailyVolume != null
      ? `Average daily volume stands at **${num(m.avgDailyVolume)} shares**${m.avgDailyDollarVolume != null ? ` (about ${money(m.avgDailyDollarVolume)} per day)` : ""}${
          m.dailyTurnoverPct != null ? `, or ${fmtNumber(m.dailyTurnoverPct, 2)}% of shares outstanding` : ""
        }.`
      : "";

  return {
    recipientName,
    recipientTitle,
    addressText,
    addressLines,
    fromName,
    fromTitle,
    valuationDefault: priceBits.length > 0 ? `${priceBits.join(", ")}. ${volumeBit}`.trim() : "",
    babyShelfDefault:
      m.babyShelfCeilingUsd != null
        ? `**Baby-shelf note:** public float is under $75 million, so Form S-3 General Instruction I.B.6 would limit sales to roughly **${money(m.babyShelfCeilingUsd)}** in any 12 months (one-third of public float; estimate based on ${m.floatShares != null ? "Yahoo Finance float" : "public float"}).`
        : "",
    sourcesDefault: `Sources: ${d.sources.map((s) => `${s.form} filed ${fmtDate(s.date)}${s.truncated ? " (partial)" : ""}`).join("; ")}; Yahoo Finance market data as of ${fmtDate(d.asOf)}.`,
    disclaimerDefault: DISCLAIMER,
  };
}

// ---------- the resolved letter, for the Word download ----------

export interface LetterBullet {
  label: string;
  text: string;
}
export interface LetterSection {
  heading: string;
  bullets: LetterBullet[];
  note?: string;
}
export interface LetterAppendix {
  stats: [string, string, string?][] | null;
  financials: { years: string[]; rows: { label: string; values: string[] }[] } | null;
  offerings: { form: string; date: string; url: string }[] | null;
}
export interface LetterModel {
  theme: { brand: string; accent: string };
  compact: boolean;
  date: string;
  recipientLines: string[];
  subject: string;
  salutation: string;
  intro: { text: string; boldPhrases?: string[] }[];
  sections: LetterSection[];
  nextStepsHeading: string;
  closingParagraphs: string[];
  signature: { sincerely: string; name: string; title: string; script: string | null; email: string | null };
  appendix: LetterAppendix | null;
  /** Either hand-written text, or the list of filings (to be shown as links) followed by the market-data date. */
  sources: { text: string } | { items: { label: string; url: string; partial: boolean }[]; marketDataAsOf: string };
  disclaimer: string;
}

/** The letter exactly as the page prints it (read-only view: edit boxes, the "Check before sending" box and other screen-only parts are left out). */
export function buildLetterModel(d: ReportData, n: LetterNarrative, opts: ReportOptions): LetterModel {
  const t = letterTexts(d, n, opts);
  const m = d.market;
  const ov = (k: string, def: string) => n.custom?.[k] ?? def;
  const show = (k: string) => !opts.hide.includes(k);

  const sections: LetterSection[] = [];
  if (show("tradingProfile")) {
    const bullets: LetterBullet[] = [];
    if (ov("valText", t.valuationDefault)) bullets.push({ label: ov("valLabel", "Share Price & Valuation:"), text: ov("valText", t.valuationDefault) });
    bullets.push({ label: ov("implLabel", "Implications for ATM Execution:"), text: n.tradingImplications });
    sections.push({
      heading: ov("h1", "Current Trading Profile & Liquidity Analysis"),
      bullets,
      note: show("babyShelfNote") && ov("babyShelf", t.babyShelfDefault) ? ov("babyShelf", t.babyShelfDefault) : undefined,
    });
  }
  if (show("strategy")) {
    sections.push({
      heading: ov("h2", "Proposed AC Sunshine ATM Execution Strategy"),
      bullets: [
        { label: ov("approachLabel", "Execution Approach:"), text: n.tradingApproach ?? FIRM.tradingApproach },
        ...n.strategy.map((s) => ({ label: `${s.title.replace(/:$/, "")}:`, text: s.text })),
      ],
    });
  }

  let appendix: LetterAppendix | null = null;
  if (opts.showAppendix) {
    appendix = {
      stats: show("keyStats")
        ? [
            ["Market cap", money(m.marketCap)],
            ["Cash & investments", money(d.liquidity.cash), d.liquidity.cashAsOf ? `as of ${fmtDate(d.liquidity.cashAsOf)}` : undefined],
            ["Quarterly cash burn", d.liquidity.cashFlowPositive ? "Cash-flow positive" : money(d.liquidity.quarterlyBurn)],
            ["Est. runway", d.liquidity.cashFlowPositive ? DASH : d.liquidity.runwayMonths != null ? `${fmtNumber(d.liquidity.runwayMonths, 1)} months` : DASH, "cash ÷ operating burn"],
            ["Shares outstanding", num(m.sharesOutstanding)],
            ["Public float", money(m.publicFloat), m.floatShares != null ? "Yahoo float × price" : m.publicFloatAsOf ? `per 10-K, ${fmtDate(m.publicFloatAsOf)}` : undefined],
            ["Avg daily volume", num(m.avgDailyVolume), "shares, 3-month"],
            ["Avg daily value traded", money(m.avgDailyDollarVolume), "volume × price"],
          ]
        : null,
      financials:
        show("financialTable") && d.history.length > 0
          ? {
              years: d.history.map((h) => fmtDate(h.fiscalYearEnd)),
              rows: (
                [
                  ["Revenue", "revenue"],
                  ["Net income (loss)", "netIncome"],
                  ["Operating cash flow", "operatingCashFlow"],
                  ["Equity raised", "equityProceeds"],
                  ["Debt raised", "debtProceeds"],
                  ["Year-end cash", "cash"],
                  ["Accumulated deficit", "accumulatedDeficit"],
                ] as const
              ).map(([label, key]) => ({ label, values: d.history.map((h) => money(h[key])) })),
            }
          : null,
      offerings: show("offeringFilings") && d.offeringFilings.length > 0 ? d.offeringFilings.slice(0, 10).map((f) => ({ form: f.form, date: fmtDate(f.date), url: f.url })) : null,
    };
  }

  return {
    theme: THEMES[opts.theme],
    compact: opts.density === "compact",
    date: ov("date", longDate(d.asOf)),
    recipientLines: [
      ...(t.recipientName ? [stripCredentials(t.recipientName)] : []),
      ...(t.recipientTitle ? [t.recipientTitle] : []),
      ov("company", d.company.name),
      ...t.addressLines,
    ],
    subject: n.subject,
    salutation: ov("salutation", `Dear ${t.recipientName ? salutation(t.recipientName) : "Sir or Madam"},`),
    intro: [
      { text: n.opening },
      { text: n.firmIntro, boldPhrases: ["AC Sunshine Securities LLC"] },
      { text: n.situation },
      { text: n.strategyLeadIn },
    ].filter((p) => p.text),
    sections,
    nextStepsHeading: ov("h3", "Next Steps"),
    closingParagraphs: [n.nextSteps, n.closing].filter(Boolean),
    signature: { sincerely: ov("sincerely", "Sincerely,"), name: t.fromName, title: t.fromTitle, script: signatureFor(t.fromName), email: signerEmail(t.fromName) },
    appendix,
    sources:
      n.custom?.sources != null
        ? { text: n.custom.sources }
        : {
            items: d.sources.map((s) => ({ label: `${s.form} filed ${fmtDate(s.date)}`, url: s.url, partial: !!s.truncated })),
            marketDataAsOf: fmtDate(d.asOf),
          },
    disclaimer: ov("disclaimer", t.disclaimerDefault),
  };
}
