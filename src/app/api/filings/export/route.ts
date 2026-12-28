import ExcelJS from "exceljs";
import { z } from "zod";
import { getFilingEventsByIds } from "@/lib/server/db";
import { checkFilingForAtm, findAtmStatus, type AtmFinding, type AtmStatus } from "@/lib/server/atm-status";
import { getCompany } from "@/lib/server/edgar";
import { handle, UserFacingError } from "@/lib/server/http";
import { rangePosition } from "@/lib/range";
import { getQuotes } from "@/lib/server/yahoo";
import type { EdgarCompany, FilingEvent, QuoteLite } from "@/lib/types";

// Each company needs ~4 SEC requests (throttled to 8/s); companies are read a few at a time so 200 finish in a few minutes.
export const maxDuration = 300;
const MAX_EXPORT = 200;
const PARALLEL = 4;
const Body = z.object({ ids: z.array(z.string()).min(1).max(MAX_EXPORT) });

const SHEETS: Record<AtmStatus, string> = {
  has: "Has ATM agent",
  none: "No ATM agent",
  unclear: "Could not determine",
};

// POST /api/filings/export  { ids: string[] }  → .xlsx of the selected companies, split by ATM status
export function POST(req: Request) {
  return handle(async () => {
    const { ids } = Body.parse(await req.json());
    const events = await getFilingEventsByIds(ids);
    if (events.length === 0) throw new UserFacingError("None of the selected notifications exist any more.", 404);

    // One row per company, even when several of its filings were selected.
    const byCik = new Map<string, FilingEvent[]>();
    for (const e of events) byCik.set(e.cik, [...(byCik.get(e.cik) ?? []), e]);

    // Market data, in batches (Yahoo allows 50 symbols per call).
    const tickers = [...new Set(events.map((e) => e.ticker).filter((t): t is string => !!t))];
    const quotes = new Map<string, QuoteLite>();
    for (let i = 0; i < tickers.length; i += 50) {
      for (const q of await getQuotes(tickers.slice(i, i + 50)).catch(() => [])) quotes.set(q.symbol.toUpperCase(), q);
    }

    const rows: Record<AtmStatus, Row[]> = { has: [], none: [], unclear: [] };
    const processCompany = async (cik: string, filings: FilingEvent[]) => {
      const first = filings[0];
      const company: EdgarCompany | null = await getCompany(cik).catch(() => null);
      let atm = await findAtmStatus(cik);
      if (atm.status !== "has") {
        // Search lags new filings: read the selected shelf / prospectus supplement directly.
        for (const ev of filings.filter((x) => /^(424B|S-3|F-3)/.test(x.form))) {
          const direct = await checkFilingForAtm(cik, ev.accession, ev.form, ev.url);
          if (direct) {
            atm = { ...direct, evidence: { ...direct.evidence!, date: ev.filingDate } };
            break;
          }
        }
      }
      const ticker = first.ticker ?? company?.tickers[0] ?? null;
      rows[atm.status].push(toRow(filings, company, ticker ? quotes.get(ticker.toUpperCase()) : undefined, atm));
    };
    const queue = [...byCik];
    await Promise.all(
      Array.from({ length: Math.min(PARALLEL, queue.length) }, async () => {
        for (let next = queue.shift(); next; next = queue.shift()) await processCompany(next[0], next[1]);
      }),
    );
    for (const list of Object.values(rows)) list.sort((a, b) => (b.marketCap ?? 0) - (a.marketCap ?? 0));

    const wb = new ExcelJS.Workbook();
    for (const status of ["has", "none", "unclear"] as const) addSheet(wb, SHEETS[status], rows[status]);
    addNotes(wb);

    const buffer = await wb.xlsx.writeBuffer();
    return new Response(buffer as ArrayBuffer, {
      headers: {
        "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        "Content-Disposition": `attachment; filename="ecm-filings-${new Date().toISOString().slice(0, 10)}.xlsx"`,
      },
    });
  });
}

interface Row {
  ticker: string;
  company: string;
  industry: string;
  forms: string;
  filed: string;
  marketCap: number | null;
  price: number | null;
  rangePosition: number | null;
  shares: number | null;
  cash: number | null;
  cashAsOf: string;
  runway: number | string | null;
  avgVolume: number | null;
  avgDollarVolume: number | null;
  atmNote: string;
  atmEvidence: { text: string; hyperlink: string } | null;
  filingUrl: string;
}

function toRow(filings: FilingEvent[], co: EdgarCompany | null, q: QuoteLite | undefined, atm: AtmFinding): Row {
  const f = filings[0];
  const m = co?.metrics;
  // Burn is null when there's no cash-flow data and 0 when the company is cash-flow positive.
  const runway = m?.runwayMonths != null ? Math.round(m.runwayMonths * 10) / 10 : m?.monthlyOperatingBurn === 0 ? "Cash-flow positive" : null;
  return {
    ticker: f.ticker ?? co?.tickers[0] ?? "",
    company: f.companyName,
    industry: co?.sicDescription ?? "",
    forms: [...new Set(filings.map((x) => x.form))].join(", "),
    filed: filings.map((x) => x.filingDate).sort().at(-1) ?? "",
    marketCap: q?.marketCap ?? null,
    price: q?.price ?? null,
    rangePosition: rangePosition(q?.price, q?.fiftyTwoWeekLow, q?.fiftyTwoWeekHigh),
    shares: m?.sharesOutstanding?.value ?? null,
    cash: m?.cash?.value ?? null,
    cashAsOf: m?.cash?.asOf ?? "",
    runway,
    avgVolume: q?.avgVolume ?? null,
    avgDollarVolume: q?.avgVolume != null && q.price != null ? Math.round(q.avgVolume * q.price) : null,
    atmNote: atm.note,
    atmEvidence: atm.evidence?.url
      ? { text: `${atm.evidence.form} · ${atm.evidence.date}`, hyperlink: atm.evidence.url }
      : null,
    filingUrl: f.url,
  };
}

function addSheet(wb: ExcelJS.Workbook, name: string, rows: Row[]) {
  const ws = wb.addWorksheet(`${name} (${rows.length})`, { views: [{ state: "frozen", ySplit: 1, xSplit: 2 }] });
  const usd = '"$"#,##0';
  ws.columns = [
    { header: "Ticker", key: "ticker", width: 9 },
    { header: "Company", key: "company", width: 36 },
    { header: "Industry", key: "industry", width: 34 },
    { header: "Filing(s)", key: "forms", width: 14 },
    { header: "Filed", key: "filed", width: 12 },
    { header: "Market cap", key: "marketCap", width: 16, style: { numFmt: usd } },
    { header: "Price", key: "price", width: 10, style: { numFmt: '"$"#,##0.00' } },
    { header: "Position in 52-wk range", key: "rangePosition", width: 22, style: { numFmt: "0%" } },
    { header: "Shares outstanding", key: "shares", width: 19, style: { numFmt: "#,##0" } },
    { header: "Cash & equivalents", key: "cash", width: 19, style: { numFmt: usd } },
    { header: "Cash as of", key: "cashAsOf", width: 12 },
    { header: "Cash runway (months)", key: "runway", width: 20, style: { numFmt: "0.0" } },
    { header: "Avg daily volume (shares)", key: "avgVolume", width: 24, style: { numFmt: "#,##0" } },
    { header: "Avg daily volume ($)", key: "avgDollarVolume", width: 21, style: { numFmt: usd } },
    { header: "ATM check", key: "atmNote", width: 52 },
    { header: "ATM evidence", key: "atmEvidence", width: 22 },
    { header: "Filing link", key: "filingUrl", width: 14 },
  ];
  for (const r of rows) {
    const row = ws.addRow({ ...r, atmEvidence: r.atmEvidence ?? "", filingUrl: { text: "Open filing", hyperlink: r.filingUrl } });
    for (const key of ["filingUrl", ...(r.atmEvidence ? ["atmEvidence"] : [])]) {
      row.getCell(key).font = { color: { argb: "FF0563C1" }, underline: true };
    }
  }
  ws.getRow(1).font = { bold: true, color: { argb: "FFFFFFFF" } };
  ws.getRow(1).fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF1F3A5F" } };
  ws.getRow(1).alignment = { wrapText: true, vertical: "middle" };
  ws.autoFilter = { from: "A1", to: `P${Math.max(rows.length, 1) + 1}` };
}

function addNotes(wb: ExcelJS.Workbook) {
  const ws = wb.addWorksheet("Notes");
  ws.getColumn(1).width = 120;
  [
    "How this file was built (no AI involved):",
    "• Cash, shares outstanding and runway: SEC EDGAR XBRL filings (latest 10-K/10-Q). Runway = cash ÷ monthly operating cash burn. Blank = no data (common for foreign filers).",
    "• Market cap, price and average volume: Yahoo Finance. Average daily volume is the 3-month average. Dollar volume = average shares × current price.",
    "• Number of trades per day is not available from these free sources, so volume is given in shares and dollars.",
    "• ATM check: EDGAR full-text search of the last 3 years of S-3/F-3/424B/8-K filings for at-the-market language, plus a direct read of the selected filing (search lags new filings by about a day). It does not know whether an agreement was later terminated, so open the evidence link to confirm.",
    "• 'Could not determine' = ATM wording only in 10-K/10-Q filings, or the EDGAR search failed.",
  ].forEach((t, i) => {
    const r = ws.addRow([t]);
    r.alignment = { wrapText: true, vertical: "top" };
    if (i === 0) r.font = { bold: true };
  });
}
