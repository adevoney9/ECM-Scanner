import type { MarketSnapshot, QuoteLite } from "@/lib/types";
import { getQuotes } from "./yahoo";

export function toSnapshot(q: QuoteLite): MarketSnapshot {
  return {
    price: q.price,
    changePercent: q.changePercent,
    marketCap: q.marketCap,
    fiftyTwoWeekHigh: q.fiftyTwoWeekHigh,
    fiftyTwoWeekLow: q.fiftyTwoWeekLow,
    currency: q.currency,
    exchange: q.exchange,
    updatedAt: new Date().toISOString(),
  };
}

/** Best-effort market snapshot for a pipeline card; null if Yahoo has nothing. */
export async function snapshotFor(ticker: string): Promise<{ name: string; snapshot: MarketSnapshot } | null> {
  try {
    const [q] = await getQuotes([ticker]);
    return q ? { name: q.name, snapshot: toSnapshot(q) } : null;
  } catch {
    return null;
  }
}
