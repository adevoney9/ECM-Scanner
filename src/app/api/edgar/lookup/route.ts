import type { NextRequest } from "next/server";
import { searchTickers } from "@/lib/server/edgar";
import { handle } from "@/lib/server/http";

// GET /api/edgar/lookup?q=acm  → SEC-registered tickers matching a ticker or name
export function GET(req: NextRequest) {
  return handle(async () => {
    const q = req.nextUrl.searchParams.get("q") ?? "";
    return Response.json(await searchTickers(q));
  });
}
