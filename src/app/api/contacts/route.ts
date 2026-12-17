import type { NextRequest } from "next/server";
import { z } from "zod";
import { ContactBody } from "@/lib/contact-schema";
import { insertContact, listContacts } from "@/lib/server/db";
import { handle, UserFacingError } from "@/lib/server/http";

const Ticker = z.string().trim().min(1).max(12).transform((t) => t.toUpperCase());

// GET /api/contacts?ticker=ACME  → saved contacts for a company
export function GET(req: NextRequest) {
  return handle(async () => {
    const ticker = Ticker.safeParse(req.nextUrl.searchParams.get("ticker"));
    if (!ticker.success) throw new UserFacingError("Missing ticker.", 400);
    return Response.json(await listContacts(ticker.data));
  });
}

// POST /api/contacts  { ticker, name, title?, email?, phone?, linkedinUrl?, notes? }
export function POST(req: Request) {
  return handle(async () => {
    const body = await req.json();
    const ticker = Ticker.parse(body?.ticker);
    const { name, title, email, phone, linkedinUrl, notes } = ContactBody.parse(body);
    return Response.json(await insertContact(ticker, { name, title, email, phone, linkedinUrl, notes }), { status: 201 });
  });
}
