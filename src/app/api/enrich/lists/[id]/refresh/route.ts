import { getEnrichList, resetEnrichList } from "@/lib/server/db";
import { handle, UserFacingError } from "@/lib/server/http";

// POST /api/enrich/lists/:id/refresh  → queues every company to be looked up again with current prices and filings
export function POST(_req: Request, ctx: RouteContext<"/api/enrich/lists/[id]/refresh">) {
  return handle(async () => {
    const id = (await ctx.params).id;
    if (!(await getEnrichList(id))) throw new UserFacingError("List not found.", 404);
    await resetEnrichList(id);
    return Response.json({ ok: true });
  });
}
