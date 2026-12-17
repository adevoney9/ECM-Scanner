import type { NextRequest } from "next/server";
import { z } from "zod";
import { addActivity, deleteProspect, getProspect, updateProspect } from "@/lib/server/db";
import { handle, UserFacingError } from "@/lib/server/http";
import { STAGE_IDS, stageById } from "@/lib/stages";

const PatchBody = z.object({
  stage: z.enum(STAGE_IDS).optional(),
  priority: z.enum(["low", "medium", "high"]).optional(),
  targetRaiseUsd: z.number().positive().nullable().optional(),
  notes: z.string().max(20_000).optional(),
  tags: z.array(z.string().trim().min(1).max(40)).max(20).optional(),
  /** Appends a timestamped note to the activity log. */
  addNote: z.string().trim().min(1).max(5_000).optional(),
});

// PATCH /api/prospects/:id  → move stage, edit fields, log a note
export function PATCH(req: NextRequest, ctx: RouteContext<"/api/prospects/[id]">) {
  return handle(async () => {
    const { id } = await ctx.params;
    const body = PatchBody.parse(await req.json());

    const p = await getProspect(id);
      if (!p) throw new UserFacingError("Prospect not found.", 404);
      const now = new Date().toISOString();
      const stageChanged = body.stage !== undefined && body.stage !== p.stage;
      const priorityChanged = body.priority !== undefined && body.priority !== p.priority;

      await updateProspect(id, {
        stage: stageChanged ? body.stage : undefined,
        stageChangedAt: stageChanged ? now : undefined,
        priority: priorityChanged ? body.priority : undefined,
        targetRaiseUsd: body.targetRaiseUsd,
        notes: body.notes,
        tags: body.tags,
        updatedAt: now,
      });

      if (stageChanged) {
        await addActivity(id, {
          at: now,
          kind: "stage",
          text: `Moved from ${stageById(p.stage).label} to ${stageById(body.stage!).label}`,
        });
      }
      if (priorityChanged) await addActivity(id, { at: now, kind: "update", text: `Priority set to ${body.priority}` });
      if (body.addNote) await addActivity(id, { at: now, kind: "note", text: body.addNote });

    return Response.json(await getProspect(id));
  });
}

// DELETE /api/prospects/:id
export function DELETE(_req: NextRequest, ctx: RouteContext<"/api/prospects/[id]">) {
  return handle(async () => {
    const { id } = await ctx.params;
    if (!(await deleteProspect(id))) throw new UserFacingError("Prospect not found.", 404);
    return new Response(null, { status: 204 });
  });
}
