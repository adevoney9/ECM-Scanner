import { z } from "zod";
import { findProspect, insertProspect, newId } from "@/lib/server/db";
import { handle, UserFacingError } from "@/lib/server/http";
import { snapshotFor } from "@/lib/server/prospects";
import { MAX_ROWS, parseSheet, resolve } from "@/lib/server/sheet-enrich";
import type { Prospect } from "@/lib/types";

const Fields = z.object({ column: z.coerce.number().int().min(0).max(500), kind: z.enum(["ticker", "name", "cik"]) });

// POST /api/prospects/import  (multipart: file, column, kind)  → adds every matched company to the pipeline ("Sourced")
export function POST(req: Request) {
  return handle(async () => {
    const form = await req.formData();
    const file = form.get("file");
    if (!(file instanceof File)) throw new UserFacingError("Choose a spreadsheet to upload.", 400);
    if (file.size > 5_000_000) throw new UserFacingError("That file is over 5 MB.", 413);
    const { column, kind } = Fields.parse({ column: form.get("column"), kind: form.get("kind") });
    const sheet = await parseSheet(Buffer.from(await file.arrayBuffer()), file.name);
    if (column >= sheet.headers.length) throw new UserFacingError("That column doesn't exist in the sheet.", 400);
    if (sheet.rows.length > MAX_ROWS) throw new UserFacingError(`Limit is ${MAX_ROWS} rows per upload.`, 413);

    const added: string[] = [];
    const existing: string[] = [];
    const failed: { value: string; reason: string }[] = [];
    for (const row of sheet.rows) {
      const value = String(row[column] ?? "").trim();
      const r = await resolve(value, kind);
      if ("miss" in r) {
        failed.push({ value, reason: r.miss });
        continue;
      }
      if (!r.ticker) {
        failed.push({ value, reason: "No ticker for this company" });
        continue;
      }
      const ticker = r.ticker.toUpperCase();
      if (await findProspect(ticker, r.cik)) {
        existing.push(ticker);
        continue;
      }
      const snap = await snapshotFor(ticker);
      const now = new Date().toISOString();
      await insertProspect({
        id: newId(),
        ticker,
        name: snap?.name ?? r.name ?? ticker,
        cik: r.cik,
        stage: "sourced",
        priority: "medium",
        targetRaiseUsd: null,
        tags: [],
        notes: "",
        snapshot: snap?.snapshot ?? null,
        createdAt: now,
        updatedAt: now,
        stageChangedAt: now,
        activity: [{ id: newId(), at: now, kind: "created", text: "Imported from spreadsheet" }],
      } satisfies Prospect);
      added.push(ticker);
    }
    return Response.json({ added, existing, failed });
  });
}
