import type { NextRequest } from "next/server";
import { handle } from "@/lib/server/http";
import { search } from "@/lib/server/yahoo";

// GET /api/market/search?q=apple&news=10  → matching symbols + Yahoo Finance news articles
export function GET(req: NextRequest) {
  return handle(async () => {
    const q = req.nextUrl.searchParams.get("q") ?? "";
    const news = Math.min(Number(req.nextUrl.searchParams.get("news") ?? 10) || 0, 30);
    return Response.json(await search(q, news));
  });
}
