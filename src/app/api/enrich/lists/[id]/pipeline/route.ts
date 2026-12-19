import { addEnrichListToPipeline } from "@/lib/server/enrich-lists";
import { handle } from "@/lib/server/http";

export const maxDuration = 60;

// POST /api/enrich/lists/:id/pipeline  → adds every matched company in the list to the pipeline ("Sourced")
export function POST(_req: Request, ctx: RouteContext<"/api/enrich/lists/[id]/pipeline">) {
  return handle(async () => Response.json(await addEnrichListToPipeline((await ctx.params).id)));
}
