import { readFile } from "node:fs/promises";
import path from "node:path";
import { z } from "zod";
import { FIRM } from "@/lib/firm";
import { ReportOptionsSchema } from "@/lib/report-options";
import { isLetter, LetterExtrasSchema, LetterNarrativeSchema, type LetterNarrative } from "@/lib/report-schema";
import { getReport } from "@/lib/server/db";
import { handle, UserFacingError } from "@/lib/server/http";
import { buildReportDocx } from "@/lib/server/report-docx";

/** The letterhead logo: from the app's public folder, or (if the file isn't bundled with the server) fetched from the site itself. */
async function loadLogo(req: Request): Promise<Buffer | null> {
  try {
    return await readFile(path.join(process.cwd(), "public", "ac-sunshine-logo.png"));
  } catch {
    try {
      const res = await fetch(new URL(FIRM.logo, req.url), { headers: { cookie: req.headers.get("cookie") ?? "" } });
      return res.ok ? Buffer.from(await res.arrayBuffer()) : null;
    } catch {
      return null;
    }
  }
}

async function build(req: Request, id: string, override?: { narrative?: unknown; options?: Record<string, unknown> }) {
  const report = await getReport(id);
  if (!report) throw new UserFacingError("Report not found.", 404);
  const saved = report.data.narrative;
  if (!isLetter(saved)) {
    throw new UserFacingError("This report uses the older layout, which has no Word version. Use Regenerate to make it as a letter.", 422);
  }
  const narrative: LetterNarrative = override?.narrative
    ? LetterNarrativeSchema.extend(LetterExtrasSchema.shape).parse(override.narrative)
    : saved;
  const options = ReportOptionsSchema.parse({ ...report.data.options, ...override?.options });
  const file = await buildReportDocx({ data: report.data, narrative, options, logo: await loadLogo(req) });

  const day = report.data.asOf.slice(0, 10);
  const name = `${report.ticker}-ATM-Proposal-${day}.docx`.replace(/[^\w.\-]/g, "_");
  return new Response(new Uint8Array(file), {
    headers: {
      "Content-Type": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
      "Content-Disposition": `attachment; filename="${name}"`,
    },
  });
}

// GET /api/reports/:id/docx  → the saved report as a Word document
export function GET(req: Request, ctx: RouteContext<"/api/reports/[id]/docx">) {
  return handle(async () => build(req, (await ctx.params).id));
}

const Body = z.object({ narrative: z.unknown().optional(), options: z.record(z.string(), z.unknown()).optional() });

// POST /api/reports/:id/docx  { narrative?, options? }  → the same, using edits that haven't been saved yet
export function POST(req: Request, ctx: RouteContext<"/api/reports/[id]/docx">) {
  return handle(async () => build(req, (await ctx.params).id, Body.parse(await req.json())));
}
