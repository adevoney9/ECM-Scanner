import type { NextRequest } from "next/server";
import { getCompany } from "@/lib/server/edgar";
import { handle } from "@/lib/server/http";

// GET /api/edgar/company/ACME  → EDGAR profile, recent filings, XBRL metrics, shelf/ATM signals
export function GET(_req: NextRequest, ctx: RouteContext<"/api/edgar/company/[ticker]">) {
  return handle(async () => {
    const { ticker } = await ctx.params;
    return Response.json(await getCompany(decodeURIComponent(ticker)));
  });
}
