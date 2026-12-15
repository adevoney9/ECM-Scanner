import { z } from "zod";
import { statsFor } from "@/lib/server/company-stats";
import { handle } from "@/lib/server/http";

const Body = z.object({
  items: z.array(z.object({ cik: z.string().regex(/^\d{1,10}$/), ticker: z.string().max(12).nullable() })).max(800),
});

// POST /api/filings/stats  { items: [{ cik, ticker }] }  → market cap, avg volume and cash runway per company
export function POST(req: Request) {
  return handle(async () => Response.json(await statsFor(Body.parse(await req.json()).items)));
}
