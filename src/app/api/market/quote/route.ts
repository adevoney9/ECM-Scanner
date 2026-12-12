import type { NextRequest } from "next/server";
import { handle } from "@/lib/server/http";
import { getQuotes } from "@/lib/server/yahoo";

// GET /api/market/quote?symbols=^GSPC,AAPL
export function GET(req: NextRequest) {
  return handle(async () => {
    const symbols = (req.nextUrl.searchParams.get("symbols") ?? "").split(",");
    return Response.json(await getQuotes(symbols));
  });
}
