import { Readable } from "node:stream";
import ExcelJS from "exceljs";
import { getCompanyProfile, getMetrics, lookupTicker, padCik, searchTickers } from "./edgar";
import { UserFacingError } from "./http";
import { getQuotes } from "./yahoo";

export type ColumnKind = "ticker" | "name" | "cik";
export const MAX_ROWS = 250;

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

interface Resolved {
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

// ---------- building the enriched workbook ----------

const NEW_COLUMNS: { header: string; key: string; width: number; fmt?: string }[] = [
  { header: "Matched ticker", key: "ticker", width: 11 },
  { header: "Matched company", key: "company", width: 32 },
  { header: "Match", key: "match", width: 26 },
  { header: "Industry", key: "industry", width: 32 },
  { header: "Exchange", key: "exchange", width: 11 },
  { header: "Price", key: "price", width: 10, fmt: '"$"#,##0.00' },
  { header: "Market cap", key: "marketCap", width: 15, fmt: '"$"#,##0' },
  { header: "Shares outstanding", key: "shares", width: 18, fmt: "#,##0" },
  { header: "Public float", key: "float", width: 15, fmt: '"$"#,##0' },
  { header: "Cash & equivalents", key: "cash", width: 18, fmt: '"$"#,##0' },
  { header: "Cash as of", key: "cashAsOf", width: 12 },
  { header: "Quarterly cash burn", key: "quarterlyBurn", width: 18, fmt: '"$"#,##0' },
  { header: "Cash runway (months)", key: "runway", width: 20, fmt: "0.0" },
  { header: "Avg daily volume (shares)", key: "avgVolume", width: 24, fmt: "#,##0" },
  { header: "Avg daily volume ($)", key: "avgDollar", width: 20, fmt: '"$"#,##0' },
];

export async function enrichSheet(
  sheet: ParsedSheet,
  column: number,
  kind: ColumnKind,
): Promise<{ buffer: ArrayBuffer; matched: number; total: number }> {
  if (sheet.rows.length > MAX_ROWS) {
    throw new UserFacingError(`That sheet has ${sheet.rows.length} rows. The limit is ${MAX_ROWS} per upload; split it and upload in parts.`, 413);
  }

  // 1. Match each row to a company.
  const resolved: (Resolved | { miss: string })[] = [];
  for (const row of sheet.rows) resolved.push(await resolve(String(row[column] ?? ""), kind));

  // 2. Market data for every matched ticker.
  const tickers = [...new Set(resolved.flatMap((r) => ("cik" in r && r.ticker ? [r.ticker] : [])))];
  const quotes = new Map<string, Awaited<ReturnType<typeof getQuotes>>[number]>();
  for (let i = 0; i < tickers.length; i += 50) {
    for (const q of await getQuotes(tickers.slice(i, i + 50)).catch(() => [])) quotes.set(q.symbol.toUpperCase(), q);
  }

  // 3. SEC financials and profile, once per company.
  const byCik = new Map<string, { metrics: Awaited<ReturnType<typeof getMetrics>>; profile: Awaited<ReturnType<typeof getCompanyProfile>> | null }>();
  for (const r of resolved) {
    if (!("cik" in r) || byCik.has(r.cik)) continue;
    byCik.set(r.cik, {
      metrics: await getMetrics(r.cik).catch(() => null),
      profile: await getCompanyProfile(r.cik).catch(() => null),
    });
  }

  // 4. Write the original columns untouched, then the new ones.
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet("Enriched", { views: [{ state: "frozen", ySplit: 1 }] });
  const origWidth = sheet.headers.length;
  ws.columns = [
    ...sheet.headers.map((h) => ({ header: h, key: `o${sheet.headers.indexOf(h)}`, width: Math.min(40, Math.max(12, h.length + 4)) })),
    ...NEW_COLUMNS.map((c) => ({ header: c.header, key: c.key, width: c.width, style: c.fmt ? { numFmt: c.fmt } : {} })),
  ];
  let matched = 0;
  sheet.rows.forEach((orig, i) => {
    const r = resolved[i];
    const out: Record<string, unknown> = {};
    orig.forEach((v, c) => (out[`o${c}`] = v));
    if ("cik" in r) {
      matched++;
      const { metrics: m, profile: p } = byCik.get(r.cik)!;
      const ticker = r.ticker ?? "";
      const q = ticker ? quotes.get(ticker.toUpperCase()) : undefined;
      const burn = m?.monthlyOperatingBurn;
      Object.assign(out, {
        ticker,
        company: r.name,
        match: r.how,
        industry: p?.industry ?? "",
        exchange: p?.exchange ?? q?.exchange ?? "",
        price: q?.price ?? null,
        marketCap: q?.marketCap ?? null,
        shares: m?.sharesOutstanding?.value ?? null,
        float: m?.publicFloat?.value ?? null,
        cash: m?.cash?.value ?? null,
        cashAsOf: m?.cash?.asOf ?? "",
        quarterlyBurn: burn != null && burn > 0 ? Math.round(burn * 3) : null,
        runway: m?.runwayMonths != null ? Math.round(m.runwayMonths * 10) / 10 : burn === 0 ? "Cash-flow positive" : null,
        avgVolume: q?.avgVolume ?? null,
        avgDollar: q?.avgVolume != null && q.price != null ? Math.round(q.avgVolume * q.price) : null,
      });
    } else {
      out.match = `Not matched: ${r.miss}`;
    }
    const row = ws.addRow(out);
    if (!("cik" in r)) row.getCell("match").font = { color: { argb: "FFC00000" } };
  });
  const head = ws.getRow(1);
  head.font = { bold: true, color: { argb: "FFFFFFFF" } };
  head.alignment = { wrapText: true, vertical: "middle" };
  head.eachCell((cell, col) => {
    cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: col > origWidth ? "FF1F3A5F" : "FF6B7280" } };
  });
  ws.autoFilter = { from: { row: 1, column: 1 }, to: { row: Math.max(sheet.rows.length, 1) + 1, column: origWidth + NEW_COLUMNS.length } };

  const notes = wb.addWorksheet("Notes");
  notes.getColumn(1).width = 120;
  [
    `Enriched ${new Date().toISOString().slice(0, 10)}. Your original columns are first (grey headers); added columns are on the right (blue headers).`,
    "• Price, market cap and average volume are current (Yahoo Finance). Average daily volume is the 3-month average; dollar volume = average shares × current price.",
    "• Shares outstanding, public float, cash, burn and runway come from each company's latest 10-K or 10-Q on SEC EDGAR, not from the filing date in your sheet. 'Cash as of' shows the balance sheet date.",
    "• Runway = cash ÷ monthly operating cash burn. 'Cash-flow positive' means the company isn't burning cash. Blank = not reported (common for foreign filers).",
    "• Companies that have been delisted or renamed may not be in the SEC's current ticker list and show as 'Not matched'. Name matches marked 'approximate' should be checked by eye.",
  ].forEach((t) => (notes.addRow([t]).alignment = { wrapText: true, vertical: "top" }));

  return { buffer: (await wb.xlsx.writeBuffer()) as ArrayBuffer, matched, total: sheet.rows.length };
}
