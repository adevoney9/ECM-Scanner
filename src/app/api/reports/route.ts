import { z } from "zod";
import { listReports } from "@/lib/server/db";
import { ReportOptionsSchema } from "@/lib/report-options";
import { handle } from "@/lib/server/http";
import { buildReport } from "@/lib/server/report-builder";

// GET /api/reports  → every saved report (newest first, without the report body)
export function GET() {
  return handle(async () => Response.json(await listReports()));
}

const Body = z.object({
  ticker: z.string().trim().min(1).max(12),
  options: ReportOptionsSchema.default(ReportOptionsSchema.parse({})),
});

// POST /api/reports { ticker, options? }  → read the company's latest filings, write the report with Claude, save it
export function POST(req: Request) {
  return handle(async () => {
    const { ticker, options } = Body.parse(await req.json());
    return Response.json(await buildReport(ticker, options), { status: 201 });
  });
}
