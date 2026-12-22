import { readFile } from "node:fs/promises";
import path from "node:path";
import { FIRM } from "@/lib/firm";
import { ReportOptionsSchema } from "@/lib/report-options";
import { isLetter, LetterExtrasSchema, LetterNarrativeSchema, type LetterNarrative } from "@/lib/report-schema";
import { getReport } from "./db";
import { UserFacingError } from "./http";
import { buildReportDocx } from "./report-docx";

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

/** A saved report as a Word file (optionally using edits that haven't been saved yet). */
export async function reportDocxFile(
  req: Request,
  id: string,
  override?: { narrative?: unknown; options?: Record<string, unknown> },
): Promise<{ buffer: Buffer; fileName: string; ticker: string; companyName: string }> {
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
  const buffer = await buildReportDocx({ data: report.data, narrative, options, logo: await loadLogo(req) });
  const day = report.data.asOf.slice(0, 10);
  const fileName = `${report.ticker}-ATM-Proposal-${day}.docx`.replace(/[^\w.\-]/g, "_");
  return { buffer, fileName, ticker: report.ticker, companyName: report.companyName };
}
