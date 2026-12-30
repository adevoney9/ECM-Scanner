import type { AnalysisResult } from "./analysis-schema";
import type { ReportOptions } from "./report-options";
import type { LetterNarrative, ReportNarrative } from "./report-schema";

// ---------- Pipeline ----------

export type StageId =
  | "sourced"
  | "screening"
  | "qualified"
  | "compliance"
  | "outreach"
  | "discussions"
  | "mandate"
  | "shelf"
  | "live"
  | "passed"
  | "stale";

export type Priority = "low" | "medium" | "high";

export interface ActivityEntry {
  id: string;
  at: string; // ISO timestamp
  kind: "created" | "stage" | "note" | "analysis" | "update";
  text: string;
}

export interface MarketSnapshot {
  price: number | null;
  changePercent: number | null;
  marketCap: number | null;
  /** 52-week high and low (added later, so older saved snapshots lack them until the next refresh). */
  fiftyTwoWeekHigh?: number | null;
  fiftyTwoWeekLow?: number | null;
  currency: string | null;
  exchange: string | null;
  updatedAt: string;
}

/** The company's latest shelf registration (S-3 / F-3): "fixed" has an amount, "unlimited" is an automatic (ASR) shelf. */
export interface ProspectShelf {
  kind: "fixed" | "unlimited" | "resale" | "unknown";
  amountUsd: number | null;
  form: string;
  filingDate: string;
  accession: string;
  url: string;
  updatedAt: string;
}

export interface Prospect {
  id: string;
  ticker: string;
  name: string;
  cik: string | null; // 10-digit, zero padded
  stage: StageId;
  priority: Priority;
  targetRaiseUsd: number | null;
  tags: string[];
  notes: string;
  snapshot: MarketSnapshot | null;
  createdAt: string;
  updatedAt: string;
  stageChangedAt: string;
  activity: ActivityEntry[];
  /** Filled in from the shelf_info cache; null until looked up. */
  shelf?: ProspectShelf | null;
  /** Which pipeline it sits in: true = the company filed a 424B5 in the last 12 months; null = not checked yet (shown with the "without" pipeline until it is). */
  has424b?: boolean | null;
  has424bCheckedAt?: string | null;
}

// ---------- Market data (Yahoo Finance) ----------

export interface QuoteLite {
  symbol: string;
  name: string;
  price: number | null;
  change: number | null;
  changePercent: number | null;
  currency: string | null;
  marketCap: number | null;
  volume: number | null;
  /** Average daily share volume (3-month, falling back to 10-day). */
  avgVolume: number | null;
  fiftyTwoWeekHigh: number | null;
  fiftyTwoWeekLow: number | null;
  quoteType: string | null;
  exchange: string | null;
  marketState: string | null;
}

export interface ChartPoint {
  t: number; // epoch ms
  close: number;
  volume: number | null;
}

export interface ChartData {
  symbol: string;
  currency: string | null;
  previousClose: number | null;
  points: ChartPoint[];
}

export interface SearchHit {
  symbol: string;
  name: string;
  exchange: string | null;
  type: string | null;
}

export interface NewsItem {
  id: string;
  title: string;
  publisher: string;
  link: string;
  publishedAt: string | null;
  thumbnail: string | null;
  relatedTickers: string[];
}

export interface AssetSummary {
  symbol: string;
  name: string;
  quoteType: string | null;
  exchange: string | null;
  currency: string | null;
  price: number | null;
  change: number | null;
  changePercent: number | null;
  marketCap: number | null;
  volume: number | null;
  avgVolume: number | null;
  address?: string[];
  fiftyTwoWeekLow: number | null;
  fiftyTwoWeekHigh: number | null;
  trailingPE: number | null;
  beta: number | null;
  sharesOutstanding: number | null;
  floatShares: number | null;
  shortPercentOfFloat: number | null;
  insiderPercent: number | null;
  institutionPercent: number | null;
  totalCash: number | null;
  totalDebt: number | null;
  operatingCashflow: number | null;
  freeCashflow: number | null;
  sector: string | null;
  industry: string | null;
  website: string | null;
  employees: number | null;
  description: string | null;
  phone: string | null;
  /** Executives listed in Yahoo Finance's company profile (may be out of date). */
  officers: { name: string; title: string | null }[];
}

// ---------- SEC EDGAR ----------

export interface TickerMatch {
  ticker: string;
  name: string;
  cik: string;
}

export interface FilingRef {
  accession: string;
  form: string;
  filingDate: string;
  reportDate: string | null;
  primaryDocument: string;
  description: string | null;
  url: string;
}

export interface FactValue {
  value: number;
  asOf: string; // period end date
  form: string | null;
  filed: string | null;
}

export interface EdgarMetrics {
  /** What the cash figure is made of, e.g. "cash $35.9M + short-term investments $24.0M + marketable securities $20.3M". */
  cashBreakdown?: string | null;
  publicFloat: FactValue | null; // from the 10-K cover page (dei)
  sharesOutstanding: FactValue | null;
  cash: FactValue | null;
  monthlyOperatingBurn: number | null; // positive = burning cash
  burnPeriod: { start: string; end: string } | null;
  runwayMonths: number | null;
  revenue: FactValue | null;
  netIncome: FactValue | null;
  stockholdersEquity: FactValue | null;
}

export interface EdgarSignals {
  lastShelf: FilingRef | null; // S-3 family
  lastProspectusSupplement: FilingRef | null; // 424B family
  prospectusSupplements12m: number;
  lastAnnual: FilingRef | null;
  lastQuarterly: FilingRef | null;
}

export interface EdgarCompany {
  cik: string;
  name: string;
  tickers: string[];
  exchanges: string[];
  sic: string | null;
  sicDescription: string | null;
  filerCategory: string | null;
  stateOfIncorporation: string | null;
  fiscalYearEnd: string | null;
  edgarUrl: string;
  filings: FilingRef[];
  metrics: EdgarMetrics | null;
  signals: EdgarSignals;
}

export interface FullTextHit {
  id: string;
  accession: string;
  form: string;
  fileDate: string;
  companyName: string;
  ticker: string | null;
  cik: string | null;
  description: string | null;
  url: string | null;
}

export interface FullTextResults {
  total: number;
  hits: FullTextHit[];
}

// ---------- AI analysis ----------

export interface FilingAnalysis {
  id: string;
  cik: string;
  ticker: string;
  companyName: string;
  accession: string;
  form: string;
  filingDate: string;
  url: string;
  model: string;
  createdAt: string;
  result: AnalysisResult;
  usage: { inputTokens: number; outputTokens: number };
}

// ---------- EDGAR filing monitor ----------

export interface FilingEvent {
  id: string;
  accession: string;
  cik: string;
  ticker: string | null;
  companyName: string;
  form: string;
  filingDate: string;
  filedAt: string | null;
  url: string;
  description: string | null;
  /** 'prospect' = a pipeline company; 'discovery' = market-wide new-filing feed. */
  source: "prospect" | "discovery";
  prospectId: string | null;
  detectedAt: string;
  seen: boolean;
}

export interface FilingPollResult {
  ranAt: string;
  prospectsChecked: number;
  newProspectEvents: number;
  newDiscoveryEvents: number;
  errors: string[];
  /** Filings included in an alert email this run (0 when email isn't configured or nothing was new). */
  emailed: number;
  /** Filings recovered by the hourly catch-up search of the last 30 days (missed while the app was closed). */
  backfilled: number;
}

// ---------- ATM reports ----------

export interface HistoryRow {
  fiscalYearEnd: string; // YYYY-MM-DD
  revenue: number | null;
  netIncome: number | null;
  operatingCashFlow: number | null;
  equityProceeds: number | null;
  debtProceeds: number | null;
  cash: number | null;
  accumulatedDeficit: number | null;
}

export interface ReportData {
  asOf: string;
  company: {
    name: string;
    ticker: string;
    cik: string;
    exchange: string | null;
    industry: string | null;
    stateOfIncorporation: string | null;
    fiscalYearEnd: string | null;
    edgarUrl: string;
  };
  market: {
    price: number | null;
    marketCap: number | null;
    sharesOutstanding: number | null;
    /** Dollar float: Yahoo Finance float shares × price (older reports used the 10-K cover page; see publicFloatAsOf). */
    publicFloat: number | null;
    publicFloatAsOf: string | null;
    /** Yahoo Finance float, in shares. */
    floatShares?: number | null;
    avgDailyVolume: number | null;
    avgDailyDollarVolume: number | null;
    dailyTurnoverPct: number | null;
    /** One-third of public float when float < $75M (Form S-3 General Instruction I.B.6); null otherwise. */
    babyShelfCeilingUsd: number | null;
    fiftyTwoWeekLow?: number | null;
    fiftyTwoWeekHigh?: number | null;
    shortPercentOfFloat?: number | null;
  };
  /** Best guess at the letter's addressee (Yahoo's officer list); the banker can override it in the report's options. */
  recipient?: { name: string | null; title: string | null; addressLines: string[] };
  liquidity: {
    cash: number | null;
    cashAsOf: string | null;
    quarterlyBurn: number | null;
    runwayMonths: number | null;
    cashFlowPositive: boolean;
  };
  history: HistoryRow[]; // newest first
  offeringFilings: { form: string; date: string; url: string }[];
  sources: { form: string; date: string; url: string; truncated: boolean }[];
  narrative: ReportNarrative | LetterNarrative;
  /** Absent on reports saved before options existed; the view falls back to defaults. */
  options?: ReportOptions;
}

export interface ReportSummary {
  id: string;
  ticker: string;
  cik: string;
  companyName: string;
  createdAt: string;
  model: string;
  usage: { inputTokens: number; outputTokens: number };
}

export interface Report extends ReportSummary {
  data: ReportData;
}

// ---------- Trigger signals ----------

/** What a company's latest periodic report says about its at-the-market program (read by Claude from the filing text). */
export interface AtmDisclosure {
  hasAtm: boolean;
  agents: string[];
  programSizeUsd: number | null;
  soldToDateUsd: number | null;
  remainingUsd: number | null;
  asOf: string | null;
  note: string;
}

export interface CompanySignals {
  cik: string;
  ticker: string | null;
  companyName: string;
  updatedAt: string;
  /** Latest S-3 / F-3 and whether it is effective and has been used. */
  shelf: { form: string; filingDate: string; effectiveDate: string | null; takedownSince: boolean; url: string } | null;
  /** The periodic report (10-Q / 10-K) the ATM and going-concern readings come from. */
  periodic: { form: string; filingDate: string; accession: string; url: string } | null;
  goingConcern: boolean;
  atm: AtmDisclosure | null;
}

export type SignalKind = "shelfUnused" | "atmNearlyUsed" | "goingConcern" | "priceJump";

export interface SignalRow extends CompanySignals {
  flags: Record<SignalKind, boolean>;
  /** Short human text for each active flag. */
  details: Partial<Record<SignalKind, string>>;
  priceChangePct: number | null;
  price: number | null;
  fiftyTwoWeekHigh: number | null;
  fiftyTwoWeekLow: number | null;
  marketCap: number | null;
  avgDollarVolume: number | null;
  inPipeline: boolean;
  /** Triggers that appeared since the Signals page was last opened. */
  newKinds: SignalKind[];
}

// ---------- Contacts ----------

// ---------- Upload & Enrich lists ----------

/** Everything looked up for one company in an uploaded list (market data from Yahoo, financials from SEC EDGAR). */
export interface EnrichedCompany {
  cik: string;
  ticker: string | null;
  name: string;
  /** How the spreadsheet cell was matched: "Ticker", "Name (exact)", "Name (approximate, please verify)", "CIK". */
  how: string;
  industry: string;
  exchange: string;
  price: number | null;
  fiftyTwoWeekLow: number | null;
  fiftyTwoWeekHigh: number | null;
  marketCap: number | null;
  shares: number | null;
  /** Public float in dollars from the latest 10-K cover page. */
  publicFloat: number | null;
  cash: number | null;
  cashAsOf: string;
  quarterlyBurn: number | null;
  runwayMonths: number | null;
  cashFlowPositive: boolean;
  avgVolume: number | null;
  avgDollarVolume: number | null;
  /** When the market data was pulled. */
  asOf: string;
  /** Date of its latest 424B5 prospectus supplement; null = none found; missing = not checked yet. */
  last424b5?: string | null;
}

export interface EnrichListSummary {
  id: string;
  name: string;
  fileName: string;
  createdAt: string;
  refreshedAt: string | null;
  total: number;
  /** Rows finished (matched or not). */
  done: number;
  matched: number;
}

export interface EnrichRowView {
  idx: number;
  /** What the spreadsheet cell said. */
  value: string;
  status: "pending" | "done" | "error";
  /** Why a row wasn't matched, when it wasn't. */
  miss: string | null;
  data: EnrichedCompany | null;
}

/** A person or contact point found in an SEC filing; every one carries the filing it came from. */
export interface ContactSuggestion {
  kind: "insider" | "ir";
  name: string;
  /** Officer title, "Director", or the heading it appeared under ("Investor Relations"). */
  title: string | null;
  email: string | null;
  phone: string | null;
  source: { form: string; filed: string; url: string };
}

export interface ContactSuggestions {
  people: ContactSuggestion[];
  ir: ContactSuggestion[];
}

export interface Contact {
  id: string;
  ticker: string;
  name: string;
  title: string | null;
  email: string | null;
  phone: string | null;
  linkedinUrl: string | null;
  notes: string;
  createdAt: string;
  updatedAt: string;
}

// ---------- Compliance review ----------

export type ComplianceStatus = "in_review" | "changes" | "approved" | "sent";

/** A comment the reviewer left on a company's submission. */
export interface ComplianceComment {
  id: string;
  itemId: string;
  ticker: string | null;
  author: string;
  text: string;
  createdAt: string;
}

/** A report (an uploaded file, or a saved report as Word) handed to compliance before it goes out. */
export interface ComplianceItem {
  id: string;
  title: string;
  ticker: string | null;
  /** Set when it was made from a saved report in the app. */
  reportId: string | null;
  fileName: string;
  size: number;
  status: ComplianceStatus;
  /** The reviewer's comments. */
  notes: string;
  history: { at: string; text: string }[];
  /** The reviewer's dated comments, oldest first. */
  comments: ComplianceComment[];
  createdAt: string;
  updatedAt: string;
  /** When it was last approved, sent back or marked sent. */
  decidedAt: string | null;
}
