import { listProspects, transaction, updateProspect } from "@/lib/server/db";
import { handle } from "@/lib/server/http";
import { toSnapshot } from "@/lib/server/prospects";
import { getQuotes } from "@/lib/server/yahoo";

// POST /api/prospects/refresh  → re-pull price / market cap for every prospect from Yahoo Finance
export function POST() {
  return handle(async () => {
    const prospects = listProspects();
    const quotes = await getQuotes(prospects.map((p) => p.ticker));
    const bySymbol = new Map(quotes.map((q) => [q.symbol.toUpperCase(), q]));

    transaction(() => {
      for (const p of prospects) {
        const q = bySymbol.get(p.ticker);
        if (q) updateProspect(p.id, { snapshot: toSnapshot(q) });
      }
    });
    return Response.json(listProspects());
  });
}
