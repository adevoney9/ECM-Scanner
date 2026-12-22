import { z } from "zod";
import { handle } from "@/lib/server/http";
import { reportDocxFile } from "@/lib/server/report-docx-file";

async function respond(req: Request, id: string, override?: { narrative?: unknown; options?: Record<string, unknown> }) {
  const { buffer, fileName } = await reportDocxFile(req, id, override);
  return new Response(new Uint8Array(buffer), {
    headers: {
      "Content-Type": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
      "Content-Disposition": `attachment; filename="${fileName}"`,
    },
  });
}

// GET /api/reports/:id/docx  → the saved report as a Word document
export function GET(req: Request, ctx: RouteContext<"/api/reports/[id]/docx">) {
  return handle(async () => respond(req, (await ctx.params).id));
}

const Body = z.object({ narrative: z.unknown().optional(), options: z.record(z.string(), z.unknown()).optional() });

// POST /api/reports/:id/docx  { narrative?, options? }  → the same, using edits that haven't been saved yet
export function POST(req: Request, ctx: RouteContext<"/api/reports/[id]/docx">) {
  return handle(async () => respond(req, (await ctx.params).id, Body.parse(await req.json())));
}
