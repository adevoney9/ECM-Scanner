import { z } from "zod";
import { getReport, insertComplianceItem, listComplianceItems } from "@/lib/server/db";
import { handle, UserFacingError } from "@/lib/server/http";
import { reportDocxFile } from "@/lib/server/report-docx-file";

export const maxDuration = 60;

const MIME: Record<string, string> = {
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  doc: "application/msword",
  pdf: "application/pdf",
};

// GET /api/compliance  → everything submitted for review, newest first (without the files)
export function GET() {
  return handle(async () => Response.json(await listComplianceItems()));
}

const FromReport = z.object({
  reportId: z.string().min(1),
  note: z.string().trim().max(2000).default(""),
  /** Edits on screen that aren't saved yet; the Word file is built from these when given. */
  narrative: z.unknown().optional(),
  options: z.record(z.string(), z.unknown()).optional(),
});

// POST /api/compliance
//   JSON { reportId, note?, narrative?, options? }                  → freezes a saved report as a Word file and submits it
//   multipart (file, title?, ticker?, note?)    → submits an uploaded Word or PDF file
export function POST(req: Request) {
  return handle(async () => {
    if ((req.headers.get("content-type") ?? "").includes("application/json")) {
      const { reportId, note, narrative, options } = FromReport.parse(await req.json());
      const report = await getReport(reportId);
      if (!report) throw new UserFacingError("Report not found.", 404);
      const f = await reportDocxFile(req, reportId, { narrative, options });
      const item = await insertComplianceItem({
        title: `${f.companyName} (${f.ticker}) proposal letter`,
        ticker: f.ticker,
        reportId,
        fileName: f.fileName,
        mime: MIME.docx,
        bytes: new Uint8Array(f.buffer),
        note,
      });
      return Response.json(item, { status: 201 });
    }

    const form = await req.formData();
    const file = form.get("file");
    if (!(file instanceof File)) throw new UserFacingError("Choose a Word or PDF file to upload.", 400);
    const ext = file.name.split(".").pop()?.toLowerCase() ?? "";
    if (!MIME[ext]) throw new UserFacingError("Upload a Word (.docx, .doc) or PDF file.", 400);
    if (file.size > 4_000_000) throw new UserFacingError("That file is over 4 MB.", 413);
    if (file.size === 0) throw new UserFacingError("That file is empty.", 400);
    const title = String(form.get("title") ?? "").trim().slice(0, 200) || file.name.replace(/\.[^.]+$/, "");
    const ticker = String(form.get("ticker") ?? "").trim().toUpperCase().slice(0, 12) || null;
    const note = String(form.get("note") ?? "").trim().slice(0, 2000);
    const item = await insertComplianceItem({
      title,
      ticker,
      reportId: null,
      fileName: file.name.replace(/[^\w.\- ]/g, "_"),
      mime: MIME[ext],
      bytes: new Uint8Array(await file.arrayBuffer()),
      note,
    });
    return Response.json(item, { status: 201 });
  });
}
