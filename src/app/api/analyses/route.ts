import type { NextRequest } from "next/server";
import { listAnalyses } from "@/lib/server/db";
import { handle } from "@/lib/server/http";

// GET /api/analyses?cik=0001234567  (omit cik for all)  → newest first
export function GET(req: NextRequest) {
  return handle(async () => {
    const cik = req.nextUrl.searchParams.get("cik");
    const limit = Math.min(Number(req.nextUrl.searchParams.get("limit") ?? 100) || 100, 500);
    return Response.json(await listAnalyses({ cik, limit }));
  });
}
