import type { NextRequest } from "next/server";
import { fullTextSearch } from "@/lib/server/edgar";
import { handle, UserFacingError } from "@/lib/server/http";

const DATE = /^\d{4}-\d{2}-\d{2}$/;

// GET /api/edgar/search?q="at-the-market"&forms=424B5&startdt=2026-01-01&enddt=2026-12-31&from=0
export function GET(req: NextRequest) {
  return handle(async () => {
    const p = req.nextUrl.searchParams;
    const q = p.get("q")?.trim() ?? "";
    const startdt = p.get("startdt") || undefined;
    const enddt = p.get("enddt") || undefined;
    if ((startdt && !DATE.test(startdt)) || (enddt && !DATE.test(enddt))) {
      throw new UserFacingError("Dates must be YYYY-MM-DD.");
    }
    const forms = (p.get("forms") ?? "")
      .split(",")
      .map((f) => f.trim().toUpperCase())
      .filter(Boolean);
    if (!q && forms.length === 0) throw new UserFacingError("Enter search terms or at least one form type.");
    const from = Math.max(0, Number(p.get("from") ?? 0) || 0);
    return Response.json(await fullTextSearch({ q, forms, startdt, enddt, from }));
  });
}
