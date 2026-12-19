import { Readable } from "node:stream";
import ExcelJS from "exceljs";
import { getCompanyProfile, lookupTicker, padCik, searchTickers } from "./edgar";
import { UserFacingError } from "./http";

export type ColumnKind = "ticker" | "name" | "cik";
/** Companies per uploaded list. They are looked up a few at a time, so a long list just takes longer. */
export const MAX_ROWS = 2000;

export interface ParsedSheet {
  headers: string[];
  rows: unknown[][]; // data rows, aligned with headers
}

/** Plain value for a cell: formulas give their result, links their text, rich text its plain text. */
function cellValue(v: ExcelJS.CellValue): unknown {
  if (v == null) return "";
  if (typeof v !== "object" || v instanceof Date) return v;
  if ("result" in v) return v.result ?? "";
  if ("richText" in v) return v.richText.map((r) => r.text).join("");
  if ("text" in v) return String(v.text);
  return "";
}

export async function parseSheet(buffer: Buffer, filename: string): Promise<ParsedSheet> {
  const wb = new ExcelJS.Workbook();
  try {
    if (/\.csv$/i.test(filename)) await wb.csv.read(Readable.from(buffer));
    else await wb.xlsx.load(buffer as unknown as ArrayBuffer);
  } catch {
    throw new UserFacingError("Couldn't read that file. Upload an .xlsx or .csv spreadsheet.", 400);
  }
  const ws = wb.worksheets.find((w) => w.rowCount > 0);
  if (!ws) throw new UserFacingError("The spreadsheet is empty.", 400);

  const width = ws.actualColumnCount;
  const all: unknown[][] = [];
  ws.eachRow({ includeEmpty: false }, (row) => {
    all.push(Array.from({ length: width }, (_, i) => cellValue(row.getCell(i + 1).value)));
  });
  const [head, ...rows] = all;
  const headers = head.map((h, i) => String(h ?? "").trim() || `Column ${i + 1}`);
  return { headers, rows: rows.filter((r) => r.some((c) => String(c ?? "").trim() !== "")) };
}

/** Best guess at which column holds the companies, and what it holds. */
export function guessColumn(sheet: ParsedSheet): { column: number; kind: ColumnKind } | null {
  const find = (re: RegExp) => sheet.headers.findIndex((h) => re.test(h));
  let i = find(/\b(ticker|symbol)\b/i);
  if (i >= 0) return { column: i, kind: "ticker" };
  i = find(/\bcik\b/i);
  if (i >= 0) return { column: i, kind: "cik" };
  i = find(/(company|issuer|registrant|name)/i);
  if (i >= 0) return { column: i, kind: "name" };
  // No helpful header: a column of short all-caps values looks like tickers.
  for (let c = 0; c < sheet.headers.length; c++) {
    const vals = sheet.rows.slice(0, 20).map((r) => String(r[c] ?? "").trim()).filter(Boolean);
    if (vals.length && vals.every((v) => /^[A-Z][A-Z.\-]{0,5}$/.test(v))) return { column: c, kind: "ticker" };
  }
  return null;
}

// ---------- matching a spreadsheet cell to an SEC company ----------

export interface Resolved {
  cik: string;
  ticker: string | null;
  name: string;
  how: string;
}

const SUFFIX = /\b(INCORPORATED|INC|CORPORATION|CORP|LIMITED|LTD|COMPANY|CO|PLC|LLC|LP|THE)\b/g;
const normalize = (s: string) =>
  s.toUpperCase().replace(/&/g, " AND ").replace(/[^A-Z0-9 ]/g, " ").replace(SUFFIX, " ").replace(/\s+/g, " ").trim();

export async function resolve(raw: string, kind: ColumnKind): Promise<Resolved | { miss: string }> {
  const value = raw.trim();
  if (!value) return { miss: "Blank" };

  if (kind === "cik") {
    if (!/^\d{1,10}$/.test(value.replace(/^CIK/i, ""))) return { miss: "Not a CIK" };
    const cik = padCik(value);
    const p = await getCompanyProfile(cik).catch(() => null);
    return p ? { cik, ticker: null, name: "", how: "CIK" } : { miss: "CIK not found" };
  }
  if (kind === "ticker") {
    const m = await lookupTicker(value.replace(/^\$/, ""));
    return m ? { cik: m.cik, ticker: m.ticker, name: m.name, how: "Ticker" } : { miss: "Ticker not in SEC list (delisted or renamed?)" };
  }
  const core = normalize(value);
  if (!core) return { miss: "Blank" };
  const hits = await searchTickers(core, 25);
  const exact = hits.find((h) => normalize(h.name) === core);
  if (exact) return { cik: exact.cik, ticker: exact.ticker, name: exact.name, how: "Name (exact)" };
  const ciks = [...new Set(hits.map((h) => h.cik))];
  if (ciks.length === 1) return { cik: hits[0].cik, ticker: hits[0].ticker, name: hits[0].name, how: "Name (approximate, please verify)" };
  return { miss: ciks.length ? "Name matches several companies" : "Name not found" };
}
