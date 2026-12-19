import { processEnrichList } from "@/lib/server/enrich-lists";
import { handle } from "@/lib/server/http";

export const maxDuration = 60;

// POST /api/enrich/lists/:id/process  → looks up the next few unfinished companies; returns how many are still pending
export function POST(_req: Request, ctx: RouteContext<"/api/enrich/lists/[id]/process">) {
  return handle(async () => Response.json(await processEnrichList((await ctx.params).id)));
}
