import type { NextRequest } from "next/server";
import { handle, UserFacingError } from "@/lib/server/http";
import { CHART_RANGES, getChart, type ChartRange } from "@/lib/server/yahoo";

// GET /api/market/chart?symbol=AAPL&range=6mo
export function GET(req: NextRequest) {
  return handle(async () => {
    const symbol = req.nextUrl.searchParams.get("symbol");
    const range = (req.nextUrl.searchParams.get("range") ?? "6mo") as ChartRange;
    if (!symbol) throw new UserFacingError("symbol is required");
    if (!CHART_RANGES.includes(range)) throw new UserFacingError(`range must be one of ${CHART_RANGES.join(", ")}`);
    return Response.json(await getChart(symbol, range));
  });
}
