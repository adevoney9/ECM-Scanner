import type { NextRequest } from "next/server";
import { handle, UserFacingError } from "@/lib/server/http";
import { getAssetSummary } from "@/lib/server/yahoo";

// GET /api/market/summary?symbol=AAPL  → price, key stats, float, profile
export function GET(req: NextRequest) {
  return handle(async () => {
    const symbol = req.nextUrl.searchParams.get("symbol");
    if (!symbol) throw new UserFacingError("symbol is required");
    return Response.json(await getAssetSummary(symbol));
  });
}
