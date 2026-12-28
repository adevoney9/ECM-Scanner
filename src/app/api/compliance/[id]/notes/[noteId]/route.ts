import { deleteComplianceComment } from "@/lib/server/db";
import { handle, UserFacingError } from "@/lib/server/http";

// DELETE /api/compliance/:id/notes/:noteId
export function DELETE(_req: Request, ctx: RouteContext<"/api/compliance/[id]/notes/[noteId]">) {
  return handle(async () => {
    const { id, noteId } = await ctx.params;
    if (!(await deleteComplianceComment(id, noteId))) throw new UserFacingError("Not found.", 404);
    return Response.json({ ok: true });
  });
}
