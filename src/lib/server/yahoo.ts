import YahooFinance from "yahoo-finance2";
import type { AssetSummary, ChartData, NewsItem, QuoteLite, SearchHit } from "@/lib/types";
import { cached, num, str, UserFacingError } from "./http";

/**
 * Yahoo Finance via the open-source yahoo-finance2 library (unofficial API).
 * Server-only: Yahoo's CORS/cookie rules mean it can't be called from the browser.
 */

const g = globalThis as unknown as { __yahoo?: InstanceType<typeof YahooFinance> };
const yf = (g.__yahoo ??= new YahooFinance({ queue: { concurrency: 4 } }));

type Loose = Record<string, unknown>;

function toQuoteLite(q: Loose): QuoteLite {
  return {
    symbol: String(q.symbol),
    name: str(q.longName) ?? str(q.shortName) ?? String(q.symbol),
    price: num(q.regularMarketPrice),
    change: num(q.regularMarketChange),
    changePercent: num(q.regularMarketChangePercent),
    currency: str(q.currency),
    marketCap: num(q.marketCap),
    volume: num(q.regularMarketVolume),
    avgVolume: num(q.averageDailyVolume3Month) ?? num(q.averageDailyVolume10Day),
    fiftyTwoWeekHigh: num(q.fiftyTwoWeekHigh),
    fiftyTwoWeekLow: num(q.fiftyTwoWeekLow),
    quoteType: str(q.quoteType),
    exchange: str(q.fullExchangeName) ?? str(q.exchange),
    marketState: str(q.marketState),
  };
}

export function getQuotes(symbols: string[]): Promise<QuoteLite[]> {
  const list = [...new Set(symbols.map((s) => s.trim().toUpperCase()).filter(Boolean))].slice(0, 50);
  if (list.length === 0) return Promise.resolve([]);
  return cached(`quotes:${list.join(",")}`, 30_000, async () => {
    const result = (await yf.quote(list)) as unknown as Loose[];
    return result.map(toQuoteLite);
  });
}

export type ChartRange = "5d" | "1mo" | "3mo" | "6mo" | "ytd" | "1y" | "5y";
export const CHART_RANGES: ChartRange[] = ["5d", "1mo", "3mo", "6mo", "ytd", "1y", "5y"];

function rangeToQuery(range: ChartRange): { period1: Date; interval: "30m" | "1h" | "1d" | "1wk" } {
  const now = new Date();
  const daysAgo = (d: number) => new Date(now.getTime() - d * 86_400_000);
  switch (range) {
    case "5d":
      return { period1: daysAgo(7), interval: "30m" };
    case "1mo":
      return { period1: daysAgo(31), interval: "1h" };
    case "3mo":
      return { period1: daysAgo(92), interval: "1d" };
    case "6mo":
      return { period1: daysAgo(183), interval: "1d" };
    case "ytd":
      return { period1: new Date(now.getFullYear(), 0, 1), interval: "1d" };
    case "1y":
      return { period1: daysAgo(366), interval: "1d" };
    case "5y":
      return { period1: daysAgo(5 * 366), interval: "1wk" };
  }
}

export function getChart(symbol: string, range: ChartRange): Promise<ChartData> {
  const sym = symbol.trim().toUpperCase();
  return cached(`chart:${sym}:${range}`, 60_000, async () => {
    const { period1, interval } = rangeToQuery(range);
    const res = await yf.chart(sym, { period1, interval, return: "array" });
    const meta = res.meta as Loose;
    const points = res.quotes
      .filter((q) => q.close != null)
      .map((q) => ({ t: q.date.getTime(), close: q.close as number, volume: q.volume ?? null }));
    // Price change over the window is measured from the close before the first point.
    const previousClose = num(meta.chartPreviousClose) ?? num(meta.previousClose) ?? points[0]?.close ?? null;
    return { symbol: sym, currency: str(meta.currency), previousClose, points };
  });
}

export function search(query: string, newsCount = 10): Promise<{ quotes: SearchHit[]; news: NewsItem[] }> {
  const q = query.trim();
  if (!q) return Promise.resolve({ quotes: [], news: [] });
  return cached(`search:${q.toLowerCase()}:${newsCount}`, 120_000, async () => {
    const res = await yf.search(q, { quotesCount: 8, newsCount });
    const quotes: SearchHit[] = (res.quotes as Loose[])
      .filter((r) => typeof r.symbol === "string" && r.isYahooFinance !== false)
      .map((r) => ({
        symbol: String(r.symbol),
        name: str(r.longname) ?? str(r.shortname) ?? String(r.symbol),
        exchange: str(r.exchDisp) ?? str(r.exchange),
        type: str(r.typeDisp) ?? str(r.quoteType),
      }));
    const news: NewsItem[] = res.news.map((n) => {
      const thumbs = n.thumbnail?.resolutions ?? [];
      // Pick the smallest thumbnail that is still at least ~140px wide.
      const thumb =
        [...thumbs].sort((a, b) => a.width - b.width).find((t) => t.width >= 140) ?? thumbs[0] ?? null;
      return {
        id: n.uuid,
        title: n.title,
        publisher: n.publisher,
        link: n.link,
        publishedAt: n.providerPublishTime ? new Date(n.providerPublishTime).toISOString() : null,
        thumbnail: thumb?.url ?? null,
        relatedTickers: n.relatedTickers ?? [],
      };
    });
    return { quotes, news };
  });
}

export function getAssetSummary(symbol: string): Promise<AssetSummary> {
  const sym = symbol.trim().toUpperCase();
  return cached(`summary:${sym}`, 60_000, async () => {
    let s: Loose;
    try {
      s = (await yf.quoteSummary(sym, {
        modules: ["price", "summaryDetail", "defaultKeyStatistics", "assetProfile", "financialData"],
      })) as unknown as Loose;
    } catch (error) {
      // Indices and some funds have no assetProfile/financialData; retry with the basics.
      try {
        s = (await yf.quoteSummary(sym, { modules: ["price", "summaryDetail"] })) as unknown as Loose;
      } catch {
        throw new UserFacingError(
          `Yahoo Finance has no data for "${sym}" (${error instanceof Error ? error.message : "unknown error"})`,
          404,
        );
      }
    }
    const price = (s.price ?? {}) as Loose;
    const detail = (s.summaryDetail ?? {}) as Loose;
    const stats = (s.defaultKeyStatistics ?? {}) as Loose;
    const profile = (s.assetProfile ?? {}) as Loose;
    const fin = (s.financialData ?? {}) as Loose;

    // Yahoo reports regularMarketChangePercent in quoteSummary as a ratio (0.0123).
    const changeRatio = num(price.regularMarketChangePercent);

    return {
      symbol: sym,
      name: str(price.longName) ?? str(price.shortName) ?? sym,
      quoteType: str(price.quoteType),
      exchange: str(price.exchangeName),
      currency: str(price.currency),
      price: num(price.regularMarketPrice),
      change: num(price.regularMarketChange),
      changePercent: changeRatio == null ? null : changeRatio * 100,
      marketCap: num(price.marketCap) ?? num(detail.marketCap),
      volume: num(price.regularMarketVolume) ?? num(detail.volume),
      avgVolume: num(detail.averageVolume),
      address: [
        str(profile.address1),
        str(profile.address2),
        [str(profile.city), [str(profile.state), str(profile.zip)].filter(Boolean).join(" ")].filter(Boolean).join(", "),
      ].filter((x): x is string => !!x),
      fiftyTwoWeekLow: num(detail.fiftyTwoWeekLow),
      fiftyTwoWeekHigh: num(detail.fiftyTwoWeekHigh),
      trailingPE: num(detail.trailingPE),
      beta: num(detail.beta),
      sharesOutstanding: num(stats.sharesOutstanding),
      floatShares: num(stats.floatShares),
      shortPercentOfFloat: num(stats.shortPercentOfFloat),
      insiderPercent: num(stats.heldPercentInsiders),
      institutionPercent: num(stats.heldPercentInstitutions),
      totalCash: num(fin.totalCash),
      totalDebt: num(fin.totalDebt),
      operatingCashflow: num(fin.operatingCashflow),
      freeCashflow: num(fin.freeCashflow),
      sector: str(profile.sector),
      industry: str(profile.industry),
      website: str(profile.website),
      employees: num(profile.fullTimeEmployees),
      description: str(profile.longBusinessSummary),
      phone: str(profile.phone),
      officers: (Array.isArray(profile.companyOfficers) ? (profile.companyOfficers as Loose[]) : [])
        .map((o) => ({ name: str(o.name) ?? "", title: str(o.title) }))
        .filter((o) => o.name)
        .slice(0, 8),
    };
  });
}
