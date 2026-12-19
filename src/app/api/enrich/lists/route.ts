import { z } from "zod";
import { createEnrichList, listEnrichLists } from "@/lib/server/db";
import { handle, UserFacingError } from "@/lib/server/http";
import { MAX_ROWS, parseSheet } from "@/lib/server/sheet-enrich";

const Fields = z.object({
  column: z.coerce.number().int().min(0).max(500),
  kind: z.enum(["ticker", "name", "cik"]),
  name: z.string().trim().max(80).optional(),
});

// GET /api/enrich/lists  → every saved list, newest first, with how many companies are looked up so far
export function GET() {
  return handle(async () => Response.json(await listEnrichLists()));
}

// POST /api/enrich/lists  (multipart: file, column, kind, name?)  → saves the sheet as a new list ("List 1", "List 2"…).
// Nothing is looked up yet: the page then calls /api/enrich/lists/:id/process until the list is done.
export function POST(req: Request) {
  return handle(async () => {
    const form = await req.formData();
    const file = form.get("file");
    if (!(file instanceof File)) throw new UserFacingError("Choose a spreadsheet to upload.", 400);
    if (file.size > 4_000_000) throw new UserFacingError("That file is over 4 MB.", 413);
    const { column, kind, name } = Fields.parse({ column: form.get("column"), kind: form.get("kind"), name: form.get("name") || undefined });

    const sheet = await parseSheet(Buffer.from(await file.arrayBuffer()), file.name);
    if (column >= sheet.headers.length) throw new UserFacingError("That column doesn't exist in the sheet.", 400);
    if (sheet.rows.length === 0) throw new UserFacingError("The sheet has no rows below the header.", 400);
    if (sheet.rows.length > MAX_ROWS) throw new UserFacingError(`That sheet has ${sheet.rows.length} rows. The limit is ${MAX_ROWS} per list; split it and upload in parts.`, 413);

    const id = await createEnrichList({ name, fileName: file.name, kind, column, headers: sheet.headers, rows: sheet.rows });
    const list = (await listEnrichLists()).find((l) => l.id === id);
    return Response.json(list, { status: 201 });
  });
}
