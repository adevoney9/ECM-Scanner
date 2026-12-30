import type {
  EdgarCompany,
  HistoryRow,
  EdgarMetrics,
  EdgarSignals,
  FactValue,
  FilingRef,
  FullTextHit,
  FullTextResults,
  TickerMatch,
} from "@/lib/types";
import { htmlToText } from "./html-to-text";
import { cached, num, str, UserFacingError } from "./http";

/**
 * SEC EDGAR public APIs (no key needed).
 * SEC rules: identify yourself with a User-Agent and stay under 10 requests/second.
 * https://www.sec.gov/search-filings/edgar-application-programming-interfaces
 */

const MIN_INTERVAL_MS = 125; // ≈ 8 requests/second, safely under the SEC limit

const g = globalThis as unknown as { __secNext?: number };

async function throttle(): Promise<void> {
  const now = Date.now();
  const slot = Math.max(now, g.__secNext ?? 0);
  g.__secNext = slot + MIN_INTERVAL_MS;
  if (slot > now) await new Promise((r) => setTimeout(r, slot - now));
}

function userAgent(): string {
  const ua = process.env.SEC_USER_AGENT?.trim();
  if (!ua) {
    throw new UserFacingError(
      'SEC_USER_AGENT is not set. Add a line like SEC_USER_AGENT="ECM Scanner you@example.com" to .env.local and restart the dev server.',
      500,
    );
  }
  return ua;
}

async function secFetch(url: string): Promise<Response> {
  const headers = { "User-Agent": userAgent(), Accept: "application/json, text/html;q=0.9, */*;q=0.8" };
  // The SEC's servers return brief 502/503/504s under load, most often on deep search pages: retry a couple of times.
  let res: Response | undefined;
  for (let attempt = 0; attempt < 3; attempt++) {
    await throttle();
    res = await fetch(url, { headers, cache: "no-store" });
    if (![502, 503, 504].includes(res.status)) break;
    await new Promise((r) => setTimeout(r, 800 * (attempt + 1)));
  }
  if (!res) throw new UserFacingError("SEC EDGAR did not respond.", 502);
  if (res.status === 404) throw new UserFacingError("Not found on SEC EDGAR.", 404);
  if (res.status === 403) {
    throw new UserFacingError(
      "SEC EDGAR refused the request (403). Check that SEC_USER_AGENT contains a name and a real email address.",
      502,
    );
  }
  if (res.status === 429) throw new UserFacingError("SEC EDGAR rate limit hit. Wait a few seconds and retry.", 429);
  if (!res.ok) throw new UserFacingError(`SEC EDGAR returned ${res.status} for ${url}`, 502);
  return res;
}

async function secJson<T>(url: string): Promise<T> {
  return (await secFetch(url)).json() as Promise<T>;
}

export const padCik = (cik: string | number): string => String(cik).replace(/\D/g, "").padStart(10, "0");

export function filingUrl(cik: string, accession: string, document: string): string {
  return `https://www.sec.gov/Archives/edgar/data/${Number(cik)}/${accession.replace(/-/g, "")}/${document}`;
}

// ---------- ticker ↔ CIK ----------

interface TickerFileRow {
  cik_str: number;
  ticker: string;
  title: string;
}

function getTickerList(): Promise<TickerMatch[]> {
  return cached("sec:tickers", 24 * 3_600_000, async () => {
    const raw = await secJson<Record<string, TickerFileRow>>("https://www.sec.gov/files/company_tickers.json");
    return Object.values(raw).map((r) => ({ ticker: r.ticker.toUpperCase(), name: r.title, cik: padCik(r.cik_str) }));
  });
}

export async function lookupTicker(ticker: string): Promise<TickerMatch | null> {
  const t = ticker.trim().toUpperCase().replace(".", "-");
  const list = await getTickerList();
  return list.find((r) => r.ticker === t) ?? null;
}

/** Autocomplete over SEC-registered tickers and company names. */
export async function searchTickers(query: string, limit = 10): Promise<TickerMatch[]> {
  const q = query.trim().toUpperCase();
  if (!q) return [];
  const list = await getTickerList();
  const exact = list.filter((r) => r.ticker === q);
  const prefix = list.filter((r) => r.ticker !== q && r.ticker.startsWith(q));
  const name = list.filter((r) => !r.ticker.startsWith(q) && r.name.toUpperCase().includes(q));
  return [...exact, ...prefix, ...name].slice(0, limit);
}

// ---------- submissions (company profile + filing index) ----------

interface Submissions {
  cik: string;
  name: string;
  tickers: string[];
  exchanges: string[];
  sic: string;
  sicDescription: string;
  category: string;
  stateOfIncorporation: string;
  fiscalYearEnd: string;
  filings: {
    recent: {
      accessionNumber: string[];
      filingDate: string[];
      reportDate: string[];
      form: string[];
      primaryDocument: string[];
      primaryDocDescription: string[];
    };
  };
}

function toFilings(cik: string, sub: Submissions): FilingRef[] {
  const r = sub.filings.recent;
  return r.accessionNumber.map((accession, i) => ({
    accession,
    form: r.form[i],
    filingDate: r.filingDate[i],
    reportDate: str(r.reportDate[i]),
    primaryDocument: r.primaryDocument[i],
    description: str(r.primaryDocDescription[i]),
    url: r.primaryDocument[i]
      ? filingUrl(cik, accession, r.primaryDocument[i])
      : `https://www.sec.gov/Archives/edgar/data/${Number(cik)}/${accession.replace(/-/g, "")}/`,
  }));
}

function buildSignals(filings: FilingRef[]): EdgarSignals {
  const first = (pred: (f: FilingRef) => boolean) => filings.find(pred) ?? null; // newest first
  const yearAgo = new Date(Date.now() - 365 * 86_400_000).toISOString().slice(0, 10);
  return {
    lastShelf: first((f) => /^S-3/.test(f.form)),
    lastProspectusSupplement: first((f) => /^424B/.test(f.form)),
    prospectusSupplements12m: filings.filter((f) => /^424B/.test(f.form) && f.filingDate >= yearAgo).length,
    lastAnnual: first((f) => f.form === "10-K" || f.form === "20-F" || f.form === "40-F"),
    lastQuarterly: first((f) => f.form === "10-Q"),
  };
}

// ---------- filing monitor feeds ----------

export interface RecentFiling {
  cik: string;
  companyName: string;
  accession: string;
  form: string;
  filingDate: string;
  filedAt: string | null;
  url: string;
  description: string | null;
}

/** A company's recent filings (newest first) from the submissions index only; no XBRL download. */
export function getFilingList(cikInput: string): Promise<FilingRef[]> {
  const cik = padCik(cikInput);
  return cached(`sec:filinglist:${cik}`, 10 * 60_000, async () =>
    toFilings(cik, await secJson<Submissions>(`https://data.sec.gov/submissions/CIK${cik}.json`)),
  );
}

/** Latest filings for one company, from the submissions index only (no XBRL download). */
export async function getRecentFilings(cikInput: string, sinceDate: string): Promise<RecentFiling[]> {
  const cik = padCik(cikInput);
  const sub = await secJson<
    Submissions & { filings: { recent: Submissions["filings"]["recent"] & { items?: string[]; acceptanceDateTime?: string[] } } }
  >(`https://data.sec.gov/submissions/CIK${cik}.json`);
  const r = sub.filings.recent;
  const out: RecentFiling[] = [];
  for (let i = 0; i < r.accessionNumber.length; i++) {
    if (r.filingDate[i] < sinceDate) break; // arrays are newest first
    const items = str(r.items?.[i]);
    out.push({
      cik,
      companyName: sub.name,
      accession: r.accessionNumber[i],
      form: r.form[i],
      filingDate: r.filingDate[i],
      filedAt: str(r.acceptanceDateTime?.[i]),
      url: r.primaryDocument[i]
        ? filingUrl(cik, r.accessionNumber[i], r.primaryDocument[i])
        : `https://www.sec.gov/Archives/edgar/data/${Number(cik)}/${r.accessionNumber[i].replace(/-/g, "")}/`,
      description: [str(r.primaryDocDescription[i]), items ? `Items ${items}` : null].filter(Boolean).join(" · ") || null,
    });
  }
  return out;
}

const xmlDecode = (s: string) =>
  s.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'").replace(/&amp;/g, "&");

/** Parses EDGAR's "latest filings" Atom feed. Exported separately so it can be tested without the network. */
export function parseCurrentFeed(xml: string): RecentFiling[] {
  const out: RecentFiling[] = [];
  for (const m of xml.matchAll(/<entry>([\s\S]*?)<\/entry>/g)) {
    const entry = m[1];
    const title = xmlDecode(entry.match(/<title[^>]*>([\s\S]*?)<\/title>/)?.[1] ?? "");
    const accession = entry.match(/accession-number=(\d{10}-\d{2}-\d{6})/)?.[1];
    // "424B5 - ACME CORP (0001234567) (Filer)"
    const t = title.match(/^(\S+)\s+-\s+(.+?)\s+\((\d{4,10})\)\s+\((\w+)\)\s*$/);
    if (!accession || !t) continue;
    if (t[4].toLowerCase() !== "filer") continue; // skip "Subject"/"Reporting" duplicates of the same accession
    const link = entry.match(/<link[^>]*href="([^"]+)"/)?.[1] ?? "";
    const updated = entry.match(/<updated>([^<]+)<\/updated>/)?.[1] ?? null;
    out.push({
      cik: padCik(t[3]),
      companyName: t[2].trim(),
      accession,
      form: t[1],
      filingDate: (updated ?? new Date().toISOString()).slice(0, 10),
      filedAt: updated,
      url: xmlDecode(link) || `https://www.sec.gov/Archives/edgar/data/${Number(t[3])}/${accession.replace(/-/g, "")}/`,
      description: null,
    });
  }
  return out;
}

/** Newest filings of one form type across all of EDGAR (the "latest filings" feed). */
export async function getCurrentFilings(formType: string, count = 100): Promise<RecentFiling[]> {
  const params = new URLSearchParams({
    action: "getcurrent",
    type: formType,
    company: "",
    dateb: "",
    owner: "include",
    start: "0",
    count: String(count),
    output: "atom",
  });
  const res = await secFetch(`https://www.sec.gov/cgi-bin/browse-edgar?${params}`);
  const xml = await res.text();
  if (!xml.includes("<feed")) {
    throw new UserFacingError("EDGAR's latest-filings feed returned an unexpected response.", 502);
  }
  return parseCurrentFeed(xml);
}

export interface CompanyProfile {
  industry: string | null;
  exchange: string | null;
  stateOfIncorporation: string | null;
}

/** Light profile for exports (industry, exchange); cached so repeat exports are fast. */
export function getCompanyProfile(cikInput: string): Promise<CompanyProfile> {
  const cik = padCik(cikInput);
  return cached(`sec:profile:${cik}`, 6 * 3_600_000, async () => {
    const sub = await secJson<Submissions>(`https://data.sec.gov/submissions/CIK${cik}.json`);
    return {
      industry: str(sub.sicDescription),
      exchange: (sub.exchanges ?? []).filter(Boolean)[0] ?? null,
      stateOfIncorporation: str(sub.stateOfIncorporation),
    };
  });
}

/** CIK → ticker, from the SEC ticker file (cached). */
export async function tickerByCik(): Promise<Map<string, string>> {
  const list = await getTickerList();
  const map = new Map<string, string>();
  for (const r of list) if (!map.has(r.cik)) map.set(r.cik, r.ticker);
  return map;
}

// ---------- XBRL company facts ----------

interface FactPoint {
  start?: string;
  end: string;
  val: number;
  form?: string;
  filed?: string;
}
interface CompanyFacts {
  facts: Record<string, Record<string, { units: Record<string, FactPoint[]> }>>;
}

function points(facts: CompanyFacts, taxonomy: string, concepts: string[], unit = "USD"): FactPoint[] {
  for (const c of concepts) {
    const pts = facts.facts[taxonomy]?.[c]?.units[unit];
    if (pts?.length) return pts;
  }
  return [];
}

const durationMonths = (p: FactPoint): number =>
  p.start ? (new Date(p.end).getTime() - new Date(p.start).getTime()) / (30.44 * 86_400_000) : 0;

/** Most recent value; for duration facts, prefer the longest period ending on that date. */
function latest(pts: FactPoint[], kind: "instant" | "duration" = "instant"): FactPoint | null {
  const usable = pts.filter((p) => (kind === "duration" ? !!p.start : true));
  if (!usable.length) return null;
  return usable.reduce((best, p) => {
    if (p.end > best.end) return p;
    if (p.end === best.end && durationMonths(p) > durationMonths(best)) return p;
    if (p.end === best.end && (p.filed ?? "") > (best.filed ?? "")) return p;
    return best;
  });
}

const STALE_AFTER_MS = 2 * 365 * 86_400_000;

/** Drops values older than two years: a company that stopped reporting a concept shouldn't show it as current. */
const toFact = (p: FactPoint | null): FactValue | null =>
  p && Date.now() - new Date(p.end).getTime() < STALE_AFTER_MS
    ? { value: p.val, asOf: p.end, form: p.form ?? null, filed: p.filed ?? null }
    : null;

// Liquidity = cash + short-term investments + marketable securities. Companies tag these differently: some report one
// combined figure, many report them as separate lines, so the parts are added up when there is no combined figure.
const CASH_COMBINED = "CashCashEquivalentsAndShortTermInvestments";
const CASH_ONLY = ["CashAndCashEquivalentsAtCarryingValue", "CashCashEquivalentsRestrictedCashAndRestrictedCashEquivalents"];
const SHORT_TERM_INVESTMENTS = ["ShortTermInvestments"];
const MARKETABLE_CURRENT = ["MarketableSecuritiesCurrent", "AvailableForSaleSecuritiesDebtSecuritiesCurrent", "AvailableForSaleSecuritiesCurrent"];
// Totals that already include any long-term portion (so the long-term line is not added on top).
const MARKETABLE_TOTAL = ["AvailableForSaleSecuritiesDebtSecurities", "AvailableForSaleSecurities", "AvailableForSaleSecuritiesDebtMaturitiesSingleMaturityDate"];
// AFS tags that, next to a short-term-investments line, normally describe the same holdings.
const AFS_OVERLAP = ["AvailableForSaleSecuritiesDebtSecuritiesCurrent", "AvailableForSaleSecuritiesDebtSecuritiesNoncurrent", "AvailableForSaleSecuritiesDebtSecurities", "AvailableForSaleSecurities", "AvailableForSaleSecuritiesCurrent"];
const MARKETABLE_NONCURRENT = ["MarketableSecuritiesNoncurrent", "AvailableForSaleSecuritiesDebtSecuritiesNoncurrent"];

/** The value of the first listed concept reported for exactly this balance-sheet date (newest filing wins). */
function instantAt(facts: CompanyFacts, concepts: string[], end: string, annualOnly = false): number | null {
  for (const c of concepts) {
    let best: FactPoint | null = null;
    for (const p of facts.facts["us-gaap"]?.[c]?.units.USD ?? []) {
      if (p.end !== end || p.start) continue;
      if (annualOnly && !ANNUAL_FORM.test(p.form ?? "")) continue;
      if (!best || (p.filed ?? "") > (best.filed ?? "")) best = p;
    }
    if (best) return best.val;
  }
  return null;
}

/** Cash plus investments at one balance-sheet date, with a plain-words breakdown. Null if no cash figure exists for that date. */
function liquidityAt(facts: CompanyFacts, end: string, annualOnly = false): { value: number; parts: string } | null {
  const combined = instantAt(facts, [CASH_COMBINED], end, annualOnly);
  if (combined != null) return { value: combined, parts: "cash and short-term investments as reported" };
  const cash = instantAt(facts, CASH_ONLY, end, annualOnly);
  if (cash == null) return null;
  const sti = instantAt(facts, SHORT_TERM_INVESTMENTS, end, annualOnly) ?? 0;
  // Marketable securities. Where the company also reports "short-term investments", the available-for-sale (AFS) tags usually
  // describe those same holdings, so only the dedicated marketable-securities lines (or, if nothing else is tagged, the AFS
  // total) are added; otherwise the AFS tags are the investments.
  let marketable: number;
  if (sti > 0) {
    marketable = (instantAt(facts, ["MarketableSecuritiesCurrent"], end, annualOnly) ?? 0) + (instantAt(facts, ["MarketableSecuritiesNoncurrent"], end, annualOnly) ?? 0);
    if (marketable === 0 && instantAt(facts, AFS_OVERLAP, end, annualOnly) == null) {
      marketable = instantAt(facts, ["AvailableForSaleSecuritiesDebtMaturitiesSingleMaturityDate"], end, annualOnly) ?? 0;
    }
  } else {
    const current = instantAt(facts, MARKETABLE_CURRENT, end, annualOnly);
    const noncurrent = instantAt(facts, MARKETABLE_NONCURRENT, end, annualOnly);
    marketable = current != null || noncurrent != null ? (current ?? 0) + (noncurrent ?? 0) : (instantAt(facts, MARKETABLE_TOTAL, end, annualOnly) ?? 0);
  }
  if (sti > 0 && Math.abs(marketable - sti) <= sti * 0.01) marketable = 0; // the same holding tagged twice
  const m = (n: number) => `$${(n / 1e6).toFixed(1)}M`;
  const parts = [`cash ${m(cash)}`, sti ? `short-term investments ${m(sti)}` : "", marketable ? `marketable securities ${m(marketable)}` : ""]
    .filter(Boolean)
    .join(" + ");
  return { value: cash + sti + marketable, parts };
}

/** The newest balance-sheet date on which any cash concept is reported. */
function latestCashDate(facts: CompanyFacts): string | null {
  const ends = [CASH_COMBINED, ...CASH_ONLY].flatMap((c) => (facts.facts["us-gaap"]?.[c]?.units.USD ?? []).filter((p) => !p.start).map((p) => p.end));
  return ends.length ? ends.reduce((a, b) => (a > b ? a : b)) : null;
}

function buildMetrics(facts: CompanyFacts): EdgarMetrics {
  const cashEnd = latestCashDate(facts);
  const liquidity = cashEnd ? liquidityAt(facts, cashEnd) : null;
  // The filing that reported that date's cash, for the form / filed-date fields.
  const source = cashEnd
    ? latest([CASH_COMBINED, ...CASH_ONLY].flatMap((c) => facts.facts["us-gaap"]?.[c]?.units.USD ?? []).filter((p) => p.end === cashEnd && !p.start))
    : null;
  const cashPoint: FactPoint | null = liquidity && cashEnd ? { end: cashEnd, val: liquidity.value, form: source?.form, filed: source?.filed } : null;
  const cash = toFact(cashPoint) ? cashPoint : null;
  // Operating cash flow is reported year-to-date; normalise to a monthly rate.
  const ocfPoint = latest(
    points(facts, "us-gaap", [
      "NetCashProvidedByUsedInOperatingActivities",
      "NetCashProvidedByUsedInOperatingActivitiesContinuingOperations",
    ]),
    "duration",
  );
  const ocf = toFact(ocfPoint) ? ocfPoint : null;
  const months = ocf ? durationMonths(ocf) : 0;
  const monthlyFlow = ocf && months >= 2 ? ocf.val / months : null;
  const monthlyBurn = monthlyFlow != null && monthlyFlow < 0 ? -monthlyFlow : monthlyFlow != null ? 0 : null;
  const runway = cash && monthlyBurn ? cash.val / monthlyBurn : null;

  return {
    publicFloat: toFact(latest(points(facts, "dei", ["EntityPublicFloat"]))),
    sharesOutstanding: toFact(latest(points(facts, "dei", ["EntityCommonStockSharesOutstanding"], "shares"))),
    cash: toFact(cash),
    cashBreakdown: cash ? (liquidity?.parts ?? null) : null,
    monthlyOperatingBurn: monthlyBurn,
    burnPeriod: ocf?.start ? { start: ocf.start, end: ocf.end } : null,
    runwayMonths: runway,
    revenue: toFact(
      latest(
        points(facts, "us-gaap", ["Revenues", "RevenueFromContractWithCustomerExcludingAssessedTax", "SalesRevenueNet"]),
        "duration",
      ),
    ),
    netIncome: toFact(latest(points(facts, "us-gaap", ["NetIncomeLoss", "ProfitLoss"]), "duration")),
    stockholdersEquity: toFact(
      latest(
        points(facts, "us-gaap", [
          "StockholdersEquity",
          "StockholdersEquityIncludingPortionAttributableToNoncontrollingInterest",
        ]),
      ),
    ),
  };
}

// ---------- multi-year financial history (for reports) ----------

const ANNUAL_FORM = /^(10-K|20-F|40-F)/;

/** Fiscal-year values for the first concept that reports each year, keyed by period end. */
function annualDurations(facts: CompanyFacts, taxonomy: string, concepts: string[]): Map<string, number> {
  const out = new Map<string, number>();
  for (const concept of concepts) {
    const latest = new Map<string, FactPoint>();
    for (const p of facts.facts[taxonomy]?.[concept]?.units.USD ?? []) {
      const months = durationMonths(p);
      if (!p.start || months < 11.5 || months > 12.5 || !ANNUAL_FORM.test(p.form ?? "")) continue;
      const prev = latest.get(p.end);
      if (!prev || (p.filed ?? "") > (prev.filed ?? "")) latest.set(p.end, p); // restatements win
    }
    for (const [end, p] of latest) if (!out.has(end)) out.set(end, p.val);
  }
  return out;
}

function annualInstants(facts: CompanyFacts, concepts: string[]): Map<string, number> {
  const out = new Map<string, number>();
  for (const concept of concepts) {
    const latest = new Map<string, FactPoint>();
    for (const p of facts.facts["us-gaap"]?.[concept]?.units.USD ?? []) {
      if (!ANNUAL_FORM.test(p.form ?? "")) continue;
      const prev = latest.get(p.end);
      if (!prev || (p.filed ?? "") > (prev.filed ?? "")) latest.set(p.end, p);
    }
    for (const [end, p] of latest) if (!out.has(end)) out.set(end, p.val);
  }
  return out;
}

/** Up to `years` fiscal years of key financials and financing flows, newest first. Not cached (the facts file is large). */
export async function getFinancialHistory(cikInput: string, years = 4): Promise<HistoryRow[]> {
  const facts = await secJson<CompanyFacts>(`https://data.sec.gov/api/xbrl/companyfacts/CIK${padCik(cikInput)}.json`).catch(
    () => null,
  );
  if (!facts) return [];
  const revenue = annualDurations(facts, "us-gaap", [
    "Revenues",
    "RevenueFromContractWithCustomerExcludingAssessedTax",
    "SalesRevenueNet",
  ]);
  const netIncome = annualDurations(facts, "us-gaap", ["NetIncomeLoss", "ProfitLoss"]);
  const ocf = annualDurations(facts, "us-gaap", [
    "NetCashProvidedByUsedInOperatingActivities",
    "NetCashProvidedByUsedInOperatingActivitiesContinuingOperations",
  ]);
  const equity = annualDurations(facts, "us-gaap", [
    "ProceedsFromIssuanceOfCommonStock",
    "ProceedsFromIssuanceOrSaleOfEquity",
    "ProceedsFromIssuanceOfCommonStockAndWarrants",
    "ProceedsFromIssuanceInitialPublicOffering",
    "ProceedsFromIssuanceOfPrivatePlacement",
  ]);
  const debt = annualDurations(facts, "us-gaap", [
    "ProceedsFromIssuanceOfDebt",
    "ProceedsFromIssuanceOfLongTermDebt",
    "ProceedsFromConvertibleNotesPayable",
    "ProceedsFromNotesPayable",
  ]);
  const deficit = annualInstants(facts, ["RetainedEarningsAccumulatedDeficit"]);

  const ends = [...new Set([...revenue.keys(), ...netIncome.keys(), ...ocf.keys()])].sort().reverse().slice(0, years);
  return ends.map((end) => ({
    fiscalYearEnd: end,
    revenue: revenue.get(end) ?? null,
    netIncome: netIncome.get(end) ?? null,
    operatingCashFlow: ocf.get(end) ?? null,
    equityProceeds: equity.get(end) ?? null,
    debtProceeds: debt.get(end) ?? null,
    cash: liquidityAt(facts, end, true)?.value ?? null,
    accumulatedDeficit: deficit.get(end) ?? null,
  }));
}

/** Reported financial metrics only (one SEC request, not cached). Null when the company has no XBRL facts. */
export async function getMetrics(cikInput: string): Promise<EdgarMetrics | null> {
  const facts = await secJson<CompanyFacts>(`https://data.sec.gov/api/xbrl/companyfacts/CIK${padCik(cikInput)}.json`).catch(
    () => null,
  );
  return facts ? buildMetrics(facts) : null;
}

// ---------- public API ----------

export async function getCompany(tickerOrCik: string): Promise<EdgarCompany> {
  let cik: string;
  if (/^\d+$/.test(tickerOrCik)) {
    cik = padCik(tickerOrCik);
  } else {
    const match = await lookupTicker(tickerOrCik);
    if (!match) {
      throw new UserFacingError(
        `"${tickerOrCik.toUpperCase()}" is not in the SEC ticker list. ETFs, indices and non-SEC registrants have no EDGAR filings.`,
        404,
      );
    }
    cik = match.cik;
  }

  return cached(`sec:company:v2:${cik}`, 10 * 60_000, async () => {
    const [sub, facts] = await Promise.all([
      secJson<Submissions>(`https://data.sec.gov/submissions/CIK${cik}.json`),
      // Some registrants (e.g. new or foreign filers) have no XBRL facts.
      secJson<CompanyFacts>(`https://data.sec.gov/api/xbrl/companyfacts/CIK${cik}.json`).catch(() => null),
    ]);
    const filings = toFilings(cik, sub);
    return {
      cik,
      name: sub.name,
      tickers: sub.tickers ?? [],
      exchanges: (sub.exchanges ?? []).filter(Boolean),
      sic: str(sub.sic),
      sicDescription: str(sub.sicDescription),
      filerCategory: str(sub.category)?.replace(/<br\s*\/?>/gi, " · ") ?? null,
      stateOfIncorporation: str(sub.stateOfIncorporation),
      fiscalYearEnd: str(sub.fiscalYearEnd),
      edgarUrl: `https://www.sec.gov/edgar/browse/?CIK=${Number(cik)}`,
      filings,
      metrics: facts ? buildMetrics(facts) : null,
      signals: buildSignals(filings),
    };
  });
}

/** Date (YYYY-MM-DD) of the company's most recent 424B5 prospectus supplement in its recent filings, or null if none. */
export async function latest424b5Date(cik: string): Promise<string | null> {
  const sub = await cached(`sec:subs:${cik}`, 10 * 60_000, () => secJson<Submissions>(`https://data.sec.gov/submissions/CIK${padCik(cik)}.json`));
  const { form, filingDate } = sub.filings.recent;
  let best: string | null = null;
  form.forEach((f, i) => {
    if (f.toUpperCase() === "424B5" && (!best || filingDate[i] > best)) best = filingDate[i];
  });
  return best;
}

/** True if the company filed a 424B5 prospectus supplement within the last 12 months. Reads only the filing index. */
export async function has424bFilings(cik: string): Promise<boolean> {
  const last = await latest424b5Date(cik);
  const cutoff = new Date();
  cutoff.setFullYear(cutoff.getFullYear() - 1);
  return !!last && last >= cutoff.toISOString().slice(0, 10);
}

/** Name of a filing's main document, from its folder listing (for filings known only by accession number). */
export async function getMainDocumentName(cik: string, accession: string): Promise<string | null> {
  const dir = `https://www.sec.gov/Archives/edgar/data/${Number(cik)}/${accession.replace(/-/g, "")}`;
  const listing = await secJson<{ directory?: { item?: { name: string; size?: string }[] } }>(`${dir}/index.json`);
  const all = (listing.directory?.item ?? []).filter((i) => /\.(htm|html|txt)$/i.test(i.name) && !/-index/i.test(i.name));
  // Exhibits are often named "ex4-2", "exhibit43", "ex-filingfees"; skip them unless nothing else is left.
  const docs = all.filter((i) => !/(^|[^a-z])ex[-_]?\d|exhibit|filingfee/i.test(i.name));
  if (docs.length === 0) docs.push(...all);
  // The main document is the largest HTML file (exhibits are usually smaller or numbered later).
  docs.sort((a, b) => Number(b.size ?? 0) - Number(a.size ?? 0));
  return docs[0]?.name ?? null;
}

/** File names in a filing's folder (for finding exhibits such as the earnings press release). */
export async function listFilingFiles(cik: string, accession: string): Promise<string[]> {
  if (!/^[\d-]+$/.test(accession)) throw new UserFacingError("Invalid filing reference.", 400);
  const dir = `https://www.sec.gov/Archives/edgar/data/${Number(cik)}/${accession.replace(/-/g, "")}`;
  return cached(`sec:files:${dir}`, 30 * 60_000, async () => {
    const listing = await secJson<{ directory?: { item?: { name: string }[] } }>(`${dir}/index.json`);
    return (listing.directory?.item ?? []).map((i) => i.name);
  });
}

/** A filing document exactly as filed (no HTML-to-text conversion); used for the XML in ownership forms (Forms 3/4). */
export async function getRawDocument(cik: string, accession: string, document: string): Promise<string> {
  if (!/^[\w.\-]+$/.test(document) || !/^[\d-]+$/.test(accession)) throw new UserFacingError("Invalid filing reference.", 400);
  const url = filingUrl(cik, accession, document);
  return cached(`sec:raw:${url}`, 30 * 60_000, async () => (await secFetch(url)).text());
}

/** Download a filing document and convert it to plain text for analysis. */
export async function getFilingText(cik: string, accession: string, document: string): Promise<string> {
  if (!/^[\w.\-]+$/.test(document) || !/^[\d-]+$/.test(accession)) {
    throw new UserFacingError("Invalid filing reference.", 400);
  }
  const url = filingUrl(cik, accession, document);
  return cached(`sec:doc:${url}`, 30 * 60_000, async () => {
    const res = await secFetch(url);
    const type = res.headers.get("content-type") ?? "";
    if (type.includes("pdf") || /\.pdf$/i.test(document)) {
      throw new UserFacingError("This filing's main document is a PDF; only HTML/text filings can be scanned.", 415);
    }
    const body = await res.text();
    const text = /\.txt$/i.test(document) && !/<html/i.test(body.slice(0, 2000)) ? body : htmlToText(body);
    if (text.length < 200) throw new UserFacingError("The filing document is empty or unreadable.", 422);
    return text;
  });
}

// ---------- full-text search (filings since 2001) ----------

interface EftsHit {
  _id: string;
  _source: {
    ciks?: string[];
    display_names?: string[];
    file_date?: string;
    form?: string;
    root_forms?: string[];
    adsh?: string;
    file_description?: string;
    file_type?: string;
  };
}

export interface FullTextQuery {
  q: string;
  forms?: string[];
  /** Restrict to these companies (CIKs). */
  ciks?: string[];
  startdt?: string; // YYYY-MM-DD
  enddt?: string;
  from?: number;
}

/**
 * EDGAR full-text search returns one hit per DOCUMENT, and one S-3 can have several (the registration statement,
 * the legal opinion, the fee table…), which looks like duplicate rows. Keep one row per filing, preferring its main
 * document. A filing matched only through an exhibit links to the filing's index page instead.
 */
function collapseToFilings(hits: FullTextHit[], raw: EftsHit[]): FullTextHit[] {
  const fileType = new Map(raw.map((r) => [r._id, r._source.file_type ?? ""]));
  const isExhibit = (h: FullTextHit) => /^EX-/i.test(fileType.get(h.id) ?? "");
  const byFiling = new Map<string, FullTextHit>();
  for (const h of hits) {
    const key = `${h.accession}|${h.cik}`;
    const prev = byFiling.get(key);
    if (!prev || (isExhibit(prev) && !isExhibit(h))) byFiling.set(key, h);
  }
  return [...byFiling.values()].map((h) =>
    isExhibit(h) && h.cik
      ? {
          ...h,
          url: `https://www.sec.gov/Archives/edgar/data/${Number(h.cik)}/${h.accession.replace(/-/g, "")}/${h.accession}-index.htm`,
          description: `Matched in an exhibit (${fileType.get(h.id)})`,
        }
      : h,
  );
}

export async function fullTextSearch(query: FullTextQuery): Promise<FullTextResults> {
  const params = new URLSearchParams({ q: query.q });
  if (query.forms?.length) params.set("forms", query.forms.join(","));
  if (query.startdt || query.enddt) {
    // EDGAR ignores a custom range unless both ends are present.
    params.set("dateRange", "custom");
    params.set("startdt", query.startdt ?? "2001-01-01");
    params.set("enddt", query.enddt ?? new Date().toISOString().slice(0, 10));
  }
  if (query.ciks?.length) params.set("ciks", query.ciks.map(padCik).join(","));
  if (query.from) params.set("from", String(query.from));

  const url = `https://efts.sec.gov/LATEST/search-index?${params}`;
  return cached(`sec:fts:${params}`, 5 * 60_000, async () => {
    const data = await secJson<{ hits?: { total?: { value?: number }; hits?: EftsHit[] } }>(url);
    const hits: FullTextHit[] = (data.hits?.hits ?? []).map((h) => {
      const [idAccession, fileName] = h._id.split(":");
      const accession = h._source.adsh ?? idAccession;
      const cik = h._source.ciks?.[0] ?? null;
      // display_names look like: "Acme Corp  (ACME, ACMEW)  (CIK 0001234567)"
      const display = h._source.display_names?.[0] ?? "";
      const companyName = display.replace(/\s*\(CIK \d+\)\s*$/, "").replace(/\s*\([^)]*\)\s*$/, "").trim();
      const tickerMatch = display.match(/\(([A-Z0-9.\-, ]+)\)\s*\(CIK/);
      return {
        id: h._id,
        accession,
        form: h._source.form ?? h._source.root_forms?.[0] ?? "",
        fileDate: h._source.file_date ?? "",
        companyName: companyName || display || "Unknown",
        ticker: tickerMatch ? tickerMatch[1].split(",")[0].trim() : null,
        cik: cik ? padCik(cik) : null,
        description: str(h._source.file_description) ?? str(h._source.file_type),
        url: cik && fileName ? filingUrl(cik, accession, fileName) : null,
      };
    });
    // EDGAR ranks by relevance; newest-first is more useful for sourcing.
    hits.sort((a, b) => b.fileDate.localeCompare(a.fileDate));
    return { total: num(data.hits?.total?.value) ?? hits.length, hits: collapseToFilings(hits, data.hits?.hits ?? []) };
  });
}
