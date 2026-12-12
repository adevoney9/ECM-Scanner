import { z } from "zod";
import { analyzeFiling } from "@/lib/server/claude";
import { filingUrl, getCompany, getFilingText, padCik } from "@/lib/server/edgar";
import {
  addActivity,
  findProspect,
  insertAnalysis,
  newId,
  transaction,
  updateProspect,
} from "@/lib/server/db";
import { handle } from "@/lib/server/http";
import type { FilingAnalysis } from "@/lib/types";

const Body = z.object({
  cik: z.string().regex(/^\d{1,10}$/),
  ticker: z.string().min(1).max(12),
  accession: z.string().regex(/^[\d-]+$/),
  primaryDocument: z.string().min(1),
  form: z.string().min(1),
  filingDate: z.string(),
});

// POST /api/analyze  → download an EDGAR filing, scan it with Claude Haiku 5.5, save the result
export function POST(req: Request) {
  return handle(async () => {
    const body = Body.parse(await req.json());
    const cik = padCik(body.cik);
    const ticker = body.ticker.toUpperCase();

    const [company, text] = await Promise.all([
      getCompany(cik),
      getFilingText(cik, body.accession, body.primaryDocument),
    ]);

    const { result, model, usage } = await analyzeFiling({
      companyName: company.name,
      ticker,
      form: body.form,
      filingDate: body.filingDate,
      text,
    });

    const analysis: FilingAnalysis = {
      id: newId(),
      cik,
      ticker,
      companyName: company.name,
      accession: body.accession,
      form: body.form,
      filingDate: body.filingDate,
      url: filingUrl(cik, body.accession, body.primaryDocument),
      model,
      createdAt: new Date().toISOString(),
      result,
      usage,
    };

    transaction(() => {
      insertAnalysis(analysis);
      // Log it on the prospect's timeline if this company is in the pipeline.
      const prospect = findProspect(ticker, cik);
      if (prospect) {
        addActivity(prospect.id, {
          at: analysis.createdAt,
          kind: "analysis",
          text: `Analyzed ${body.form} filed ${body.filingDate}: ATM fit ${result.atmFitScore}/10`,
        });
        updateProspect(prospect.id, { updatedAt: analysis.createdAt });
      }
    });

    return Response.json(analysis, { status: 201 });
  });
}
