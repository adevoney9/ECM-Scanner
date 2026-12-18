import type { NextRequest } from "next/server";
import { suggestContacts } from "@/lib/server/contact-finder";
import { lookupTicker } from "@/lib/server/edgar";
import { handle, UserFacingError } from "@/lib/server/http";

// GET /api/contacts/suggest?ticker=ACME  → officers/directors (from Form 4s) and investor-relations contacts (from press releases), each with its source filing
export function GET(req: NextRequest) {
  return handle(async () => {
    const ticker = req.nextUrl.searchParams.get("ticker")?.trim().toUpperCase();
    if (!ticker) throw new UserFacingError("Missing ticker.", 400);
    const match = await lookupTicker(ticker);
    if (!match) throw new UserFacingError(`"${ticker}" is not in the SEC ticker list.`, 404);
    return Response.json(await suggestContacts(match.cik));
  });
}
