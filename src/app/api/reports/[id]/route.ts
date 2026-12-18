import { z } from "zod";
import { ReportOptionsSchema } from "@/lib/report-options";
import { LetterExtrasSchema, LetterNarrativeSchema, ReportNarrativeSchema } from "@/lib/report-schema";
import { deleteReport, getReport, updateReportData } from "@/lib/server/db";
import { handle, UserFacingError } from "@/lib/server/http";

export function GET(_req: Request, ctx: RouteContext<"/api/reports/[id]">) {
  return handle(async () => {
    const report = await getReport((await ctx.params).id);
    if (!report) throw new UserFacingError("Report not found.", 404);
    return Response.json(report);
  });
}

export function DELETE(_req: Request, ctx: RouteContext<"/api/reports/[id]">) {
  return handle(async () => {
    if (!(await deleteReport((await ctx.params).id))) throw new UserFacingError("Report not found.", 404);
    return Response.json({ ok: true });
  });
}

const PatchBody = z.object({
  narrative: z.union([LetterNarrativeSchema.extend(LetterExtrasSchema.shape), ReportNarrativeSchema]).optional(),
  // Only the keys sent are changed; the merged result is validated below.
  options: z.record(z.string(), z.unknown()).optional(),
});

// PATCH /api/reports/:id  { narrative?, options? }  → save hand edits and display settings (no Claude call)
export function PATCH(req: Request, ctx: RouteContext<"/api/reports/[id]">) {
  return handle(async () => {
    const id = (await ctx.params).id;
    const report = await getReport(id);
    if (!report) throw new UserFacingError("Report not found.", 404);
    const body = PatchBody.parse(await req.json());
    const options = ReportOptionsSchema.parse({ ...report.data.options, ...body.options });
    report.data = { ...report.data, narrative: body.narrative ?? report.data.narrative, options };
    await updateReportData(id, report.data);
    return Response.json(report);
  });
}
