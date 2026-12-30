import { fill424b5 } from "@/lib/server/enrich-lists";
import { handle } from "@/lib/server/http";

export const maxDuration = 60;

// POST /api/enrich/lists/:id/filings  → records each company's latest 424B5 date for a few companies that don't have it yet; returns how many still need it
export function POST(_req: Request, ctx: RouteContext<"/api/enrich/lists/[id]/filings">) {
  return handle(async () => Response.json(await fill424b5((await ctx.params).id)));
}
