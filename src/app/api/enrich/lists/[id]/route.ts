import { z } from "zod";
import { deleteEnrichList, getEnrichList, getEnrichRows, listEnrichLists, renameEnrichList } from "@/lib/server/db";
import { handle, UserFacingError } from "@/lib/server/http";

// GET /api/enrich/lists/:id  → the list and every company in it (without the original uploaded row)
export function GET(_req: Request, ctx: RouteContext<"/api/enrich/lists/[id]">) {
  return handle(async () => {
    const id = (await ctx.params).id;
    const list = await getEnrichList(id);
    const summary = (await listEnrichLists()).find((l) => l.id === id);
    if (!list || !summary) throw new UserFacingError("List not found.", 404);
    const rows = (await getEnrichRows(id, list.column)).map((r) => ({ idx: r.idx, value: r.value, status: r.status, miss: r.miss, data: r.data }));
    return Response.json({ list: summary, rows });
  });
}

const Rename = z.object({ name: z.string().trim().min(1).max(80) });

// PATCH /api/enrich/lists/:id  { name }  → rename
export function PATCH(req: Request, ctx: RouteContext<"/api/enrich/lists/[id]">) {
  return handle(async () => {
    const { name } = Rename.parse(await req.json());
    if (!(await renameEnrichList((await ctx.params).id, name))) throw new UserFacingError("List not found.", 404);
    return Response.json({ ok: true });
  });
}

// DELETE /api/enrich/lists/:id
export function DELETE(_req: Request, ctx: RouteContext<"/api/enrich/lists/[id]">) {
  return handle(async () => {
    if (!(await deleteEnrichList((await ctx.params).id))) throw new UserFacingError("List not found.", 404);
    return Response.json({ ok: true });
  });
}
