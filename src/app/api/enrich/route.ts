import { z } from "zod";
import { handle, UserFacingError } from "@/lib/server/http";
import { enrichSheet, parseSheet } from "@/lib/server/sheet-enrich";

const Fields = z.object({ column: z.coerce.number().int().min(0).max(500), kind: z.enum(["ticker", "name", "cik"]) });

// POST /api/enrich  (multipart: file, column, kind)  → the same sheet with market and financial columns added (.xlsx)
export function POST(req: Request) {
  return handle(async () => {
    const form = await req.formData();
    const file = form.get("file");
    if (!(file instanceof File)) throw new UserFacingError("Choose a spreadsheet to upload.", 400);
    if (file.size > 5_000_000) throw new UserFacingError("That file is over 5 MB.", 413);
    const { column, kind } = Fields.parse({ column: form.get("column"), kind: form.get("kind") });

    const sheet = await parseSheet(Buffer.from(await file.arrayBuffer()), file.name);
    if (column >= sheet.headers.length) throw new UserFacingError("That column doesn't exist in the sheet.", 400);
    const { buffer, matched, total } = await enrichSheet(sheet, column, kind);

    const base = file.name.replace(/\.(xlsx|csv)$/i, "");
    return new Response(buffer, {
      headers: {
        "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        "Content-Disposition": `attachment; filename="${base.replace(/[^\w.\- ]/g, "_")}-enriched.xlsx"`,
        "X-Matched": String(matched),
        "X-Total": String(total),
      },
    });
  });
}
