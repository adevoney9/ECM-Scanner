import type { AnalysisResult } from "./analysis-schema";

// ---------- Pipeline ----------

export type StageId =
  | "sourced"
  | "screening"
  | "qualified"
  | "outreach"
  | "discussions"
  | "mandate"
  | "shelf"
  | "live"
  | "passed";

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
  currency: string | null;
  exchange: string | null;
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
