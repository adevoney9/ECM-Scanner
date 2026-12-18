import { getCompanyStatsRows, upsertCompanyStats } from "./db";
import { getMetrics } from "./edgar";
import { getQuotes } from "./yahoo";

export interface RowStats {
  marketCap: number | null;
  price: number | null;
  fiftyTwoWeekHigh: number | null;
  fiftyTwoWeekLow: number | null;
  avgVolume: number | null;
  avgDollarVolume: number | null;
  runwayMonths: number | null;
  cashFlowPositive: boolean;
  /** False until the runway has been looked up on EDGAR. */
  runwayLoaded: boolean;
}

const RUNWAY_TTL_MS = 7 * 86_400_000; // runway only changes when a new 10-Q/10-K is filed
// A lookup that found nothing (SEC hiccup, missing setting, company with no cash data) is retried soon instead of being remembered for a week.
const EMPTY_RETRY_MS = 3_600_000;
const RUNWAY_LOOKUPS_PER_CALL = 8;

/**
 * Market data (Yahoo, live) plus cash runway (EDGAR, cached in the database) for a list of companies.
 * Runway needs one SEC request per company, so each call looks up a few and reports how many are still
 * pending; the page calls again until none are.
 */
export async function statsFor(items: { cik: string; ticker: string | null }[]): Promise<{
  stats: Record<string, RowStats>;
  pending: number;
}> {
  const byCik = new Map<string, string | null>();
  for (const i of items) if (!byCik.has(i.cik) || (!byCik.get(i.cik) && i.ticker)) byCik.set(i.cik, i.ticker);
  const ciks = [...byCik.keys()];

  // Runway: look up whatever is missing or stale, a few at a time.
  const stored = await getCompanyStatsRows(ciks);
  const stale = ciks.filter((c) => {
    const row = stored.get(c);
    if (!row) return true;
    const age = Date.now() - new Date(row.updatedAt).getTime();
    const empty = row.runwayMonths == null && !row.cashFlowPositive;
    return age > (empty ? EMPTY_RETRY_MS : RUNWAY_TTL_MS);
  });
  for (const cik of stale.slice(0, RUNWAY_LOOKUPS_PER_CALL)) {
    const m = await getMetrics(cik).catch(() => null);
    const burn = m?.monthlyOperatingBurn;
    await upsertCompanyStats({
      cik,
      runwayMonths: m?.runwayMonths != null ? Math.round(m.runwayMonths * 10) / 10 : null,
      cashFlowPositive: burn === 0,
    });
  }
  const fresh = await getCompanyStatsRows(ciks);

  // Market data, in batches (Yahoo allows 50 symbols per call).
  const tickers = [...new Set([...byCik.values()].filter((t): t is string => !!t).map((t) => t.toUpperCase()))];
  const quotes = new Map<string, Awaited<ReturnType<typeof getQuotes>>[number]>();
  for (let i = 0; i < tickers.length; i += 50) {
    for (const q of await getQuotes(tickers.slice(i, i + 50)).catch(() => [])) quotes.set(q.symbol.toUpperCase(), q);
  }

  const stats: Record<string, RowStats> = {};
  for (const [cik, ticker] of byCik) {
    const q = ticker ? quotes.get(ticker.toUpperCase()) : undefined;
    const r = fresh.get(cik);
    stats[cik] = {
      marketCap: q?.marketCap ?? null,
      price: q?.price ?? null,
      fiftyTwoWeekHigh: q?.fiftyTwoWeekHigh ?? null,
      fiftyTwoWeekLow: q?.fiftyTwoWeekLow ?? null,
      avgVolume: q?.avgVolume ?? null,
      avgDollarVolume: q?.avgVolume != null && q.price != null ? q.avgVolume * q.price : null,
      runwayMonths: r?.runwayMonths ?? null,
      cashFlowPositive: r?.cashFlowPositive ?? false,
      runwayLoaded: !!r,
    };
  }
  return { stats, pending: Math.max(0, stale.length - RUNWAY_LOOKUPS_PER_CALL) };
}
