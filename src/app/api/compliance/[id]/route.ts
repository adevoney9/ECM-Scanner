import { z } from "zod";
import { deleteComplianceItem, getComplianceItem, updateComplianceItem } from "@/lib/server/db";
import { handle, UserFacingError } from "@/lib/server/http";

const LABEL = { in_review: "In review", changes: "Changes requested", approved: "Approved", sent: "Sent" } as const;

const Body = z.object({
  status: z.enum(["in_review", "changes", "approved", "sent"]).optional(),
  notes: z.string().max(20_000).optional(),
  title: z.string().trim().min(1).max(200).optional(),
});

// PATCH /api/compliance/:id  → set the status, the reviewer's notes, or the title (each change is logged)
export function PATCH(req: Request, ctx: RouteContext<"/api/compliance/[id]">) {
  return handle(async () => {
    const { id } = await ctx.params;
    const body = Body.parse(await req.json());
    const cur = await getComplianceItem(id);
    if (!cur) throw new UserFacingError("Not found.", 404);
    const parts: string[] = [];
    if (body.status && body.status !== cur.status) parts.push(`Status: ${LABEL[cur.status]} → ${LABEL[body.status]}`);
    if (body.notes !== undefined && body.notes !== cur.notes) parts.push(body.notes.trim() ? `Reviewer notes: ${body.notes.trim()}` : "Reviewer notes cleared");
    const item = await updateComplianceItem(id, body, parts.join(" · ") || undefined);
    return Response.json(item);
  });
}

// DELETE /api/compliance/:id
export function DELETE(_req: Request, ctx: RouteContext<"/api/compliance/[id]">) {
  return handle(async () => {
    const { id } = await ctx.params;
    if (!(await deleteComplianceItem(id))) throw new UserFacingError("Not found.", 404);
    return Response.json({ ok: true });
  });
}
