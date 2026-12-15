import { handle, UserFacingError } from "@/lib/server/http";
import { guessColumn, MAX_ROWS, parseSheet } from "@/lib/server/sheet-enrich";

const MAX_BYTES = 5_000_000;

// POST /api/enrich/preview  (multipart: file)  → headers, a few sample rows, and the column that looks like tickers/names
export function POST(req: Request) {
  return handle(async () => {
    const file = (await req.formData()).get("file");
    if (!(file instanceof File)) throw new UserFacingError("Choose a spreadsheet to upload.", 400);
    if (file.size > MAX_BYTES) throw new UserFacingError("That file is over 5 MB.", 413);
    const sheet = await parseSheet(Buffer.from(await file.arrayBuffer()), file.name);
    return Response.json({
      headers: sheet.headers,
      rowCount: sheet.rows.length,
      maxRows: MAX_ROWS,
      sample: sheet.rows.slice(0, 3).map((r) => r.map((c) => String(c instanceof Date ? c.toISOString().slice(0, 10) : (c ?? "")))),
      guess: guessColumn(sheet),
    });
  });
}
