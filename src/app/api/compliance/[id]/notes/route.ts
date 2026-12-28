import { z } from "zod";
import { addComplianceComment } from "@/lib/server/db";
import { handle, UserFacingError } from "@/lib/server/http";

const Body = z.object({ author: z.string().trim().min(1).max(80), text: z.string().trim().min(1).max(5000) });

// POST /api/compliance/:id/notes  { author, text }  → the reviewer leaves a dated note on this submission's company
export function POST(req: Request, ctx: RouteContext<"/api/compliance/[id]/notes">) {
  return handle(async () => {
    const { id } = await ctx.params;
    const { author, text } = Body.parse(await req.json());
    const comment = await addComplianceComment(id, author, text);
    if (!comment) throw new UserFacingError("Not found.", 404);
    return Response.json(comment, { status: 201 });
  });
}
