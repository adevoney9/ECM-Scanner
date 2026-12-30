import ExcelJS from "exceljs";
import { rangePosition } from "@/lib/range";
import type { EnrichedCompany, MarketSnapshot, Prospect } from "@/lib/types";
import {
  countPendingEnrichRows,
  findProspect,
  getEnrichList,
  getEnrichRows,
  insertProspect,
  newId,
  pendingEnrichRows,
  saveEnrichRows,
} from "./db";
import { getCompanyProfile, getMetrics, latest424b5Date } from "./edgar";
import { UserFacingError } from "./http";
import { resolve, type Resolved } from "./sheet-enrich";
import { getQuotes } from "./yahoo";

/**
 * Looks up the next few unfinished companies of an uploaded list: each is matched to its SEC record, then market data
 * (Yahoo Finance, one call for the whole batch) and financials (SEC EDGAR) are added. No AI is involved, so this costs
 * no Claude tokens. The page calls it repeatedly until nothing is pending, so a long list never hits a time limit.
 */
const CHUNK = 6;
const SEC_CONCURRENCY = 3;

async function mapLimit<T, R>(items: T[], limit: number, fn: (item: T) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(items.length);
  let next = 0;
  await Promise.all(
    Array.from({ length: Math.min(limit, items.length) }, async () => {
      while (next < items.length) {
        const i = next++;
        out[i] = await fn(items[i]);
      }
    }),
  );
  return out;
}

export async function processEnrichList(listId: string): Promise<{ pending: number }> {
  const list = await getEnrichList(listId);
  if (!list) throw new UserFacingError("List not found.", 404);
  const batch = await pendingEnrichRows(listId, CHUNK);
  if (batch.length === 0) return { pending: 0 };

  // 1. Match each row to a company.
  const matched = await Promise.all(
    batch.map(async (row) => {
      try {
        return { row, r: await resolve(String(row.orig[list.column] ?? ""), list.kind), error: null as string | null };
      } catch (e) {
        return { row, r: null, error: e instanceof Error ? e.message : String(e) };
      }
    }),
  );

  // 2. Market data for the whole batch in one Yahoo call.
  const tickers = [...new Set(matched.flatMap((m) => (m.r && "cik" in m.r && m.r.ticker ? [m.r.ticker.toUpperCase()] : [])))];
  const quotes = new Map<string, Awaited<ReturnType<typeof getQuotes>>[number]>();
  if (tickers.length) for (const q of await getQuotes(tickers).catch(() => [])) quotes.set(q.symbol.toUpperCase(), q);

  // 3. SEC financials and profile, once per company.
  const found = matched.filter((m): m is typeof m & { r: Resolved } => !!m.r && "cik" in m.r);
  const sec = new Map<string, { metrics: Awaited<ReturnType<typeof getMetrics>>; profile: Awaited<ReturnType<typeof getCompanyProfile>> | null; last424b5: string | null | undefined }>();
  await mapLimit([...new Set(found.map((m) => m.r.cik))], SEC_CONCURRENCY, async (cik) => {
    sec.set(cik, {
      metrics: await getMetrics(cik).catch(() => null),
      profile: await getCompanyProfile(cik).catch(() => null),
      last424b5: await latest424b5Date(cik).catch(() => undefined),
    });
  });

  const now = new Date().toISOString();
  await saveEnrichRows(
    listId,
    matched.map(({ row, r, error }) => {
      if (error) return { idx: row.idx, status: "error" as const, miss: `Lookup failed: ${error}`, data: null };
      if (!r || "miss" in r) return { idx: row.idx, status: "done" as const, miss: r && "miss" in r ? r.miss : "Not matched", data: null };
      const { metrics: m, profile: p, last424b5 } = sec.get(r.cik)!;
      const q = r.ticker ? quotes.get(r.ticker.toUpperCase()) : undefined;
      const burn = m?.monthlyOperatingBurn;
      const data: EnrichedCompany = {
        cik: r.cik,
        ticker: r.ticker,
        name: r.name || q?.name || "",
        how: r.how,
        industry: p?.industry ?? "",
        exchange: p?.exchange ?? q?.exchange ?? "",
        price: q?.price ?? null,
        fiftyTwoWeekLow: q?.fiftyTwoWeekLow ?? null,
        fiftyTwoWeekHigh: q?.fiftyTwoWeekHigh ?? null,
        marketCap: q?.marketCap ?? null,
        shares: m?.sharesOutstanding?.value ?? null,
        publicFloat: m?.publicFloat?.value ?? null,
        cash: m?.cash?.value ?? null,
        cashAsOf: m?.cash?.asOf ?? "",
        quarterlyBurn: burn != null && burn > 0 ? Math.round(burn * 3) : null,
        runwayMonths: m?.runwayMonths != null ? Math.round(m.runwayMonths * 10) / 10 : null,
        cashFlowPositive: burn === 0,
        avgVolume: q?.avgVolume ?? null,
        avgDollarVolume: q?.avgVolume != null && q.price != null ? Math.round(q.avgVolume * q.price) : null,
        asOf: now,
        last424b5,
      };
      return { idx: row.idx, status: "done" as const, miss: null, data };
    }),
  );
  return { pending: await countPendingEnrichRows(listId) };
}

/**
 * Lists looked up before the 424B5 date was kept have none saved. This fills it in for a few companies per call
 * (from EDGAR's filing index, no Claude tokens) and returns how many still need it.
 */
export async function fill424b5(listId: string): Promise<{ pending: number }> {
  const list = await getEnrichList(listId);
  if (!list) throw new UserFacingError("List not found.", 404);
  const missing = (await getEnrichRows(listId, list.column)).filter((r) => r.data && r.data.last424b5 === undefined);
  const batch = missing.slice(0, 10);
  const results = (
    await mapLimit(batch, SEC_CONCURRENCY, async (r) => {
      try {
        const last = await latest424b5Date(r.data!.cik);
        return { idx: r.idx, status: r.status === "error" ? ("error" as const) : ("done" as const), miss: r.miss, data: { ...r.data!, last424b5: last } };
      } catch {
        return null; // SEC hiccup: stays missing and is retried
      }
    })
  ).filter((x): x is NonNullable<typeof x> => !!x);
  await saveEnrichRows(listId, results);
  return { pending: Math.max(0, missing.length - results.length) };
}

// ---------- Excel download (only when asked for) ----------

const NEW_COLUMNS: { header: string; key: string; width: number; fmt?: string }[] = [
  { header: "Matched ticker", key: "ticker", width: 11 },
  { header: "Matched company", key: "company", width: 32 },
  { header: "Match", key: "match", width: 26 },
  { header: "Industry", key: "industry", width: 32 },
  { header: "Exchange", key: "exchange", width: 11 },
  { header: "Price", key: "price", width: 10, fmt: '"$"#,##0.00' },
  { header: "52-wk low", key: "low52", width: 10, fmt: '"$"#,##0.00' },
  { header: "52-wk high", key: "high52", width: 10, fmt: '"$"#,##0.00' },
  { header: "Position in 52-wk range", key: "rangePos", width: 22, fmt: "0%" },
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

export async function buildEnrichWorkbook(listId: string): Promise<{ buffer: ArrayBuffer; fileName: string }> {
  const list = await getEnrichList(listId);
  if (!list) throw new UserFacingError("List not found.", 404);
  const rows = await getEnrichRows(listId, list.column);

  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet("Enriched", { views: [{ state: "frozen", ySplit: 1 }] });
  const origWidth = list.headers.length;
  ws.columns = [
    ...list.headers.map((h, i) => ({ header: h, key: `o${i}`, width: Math.min(40, Math.max(12, h.length + 4)) })),
    ...NEW_COLUMNS.map((c) => ({ header: c.header, key: c.key, width: c.width, style: c.fmt ? { numFmt: c.fmt } : {} })),
  ];
  for (const r of rows) {
    const out: Record<string, unknown> = {};
    r.orig.forEach((v, c) => (out[`o${c}`] = v));
    const d = r.data;
    if (d) {
      Object.assign(out, {
        ticker: d.ticker ?? "",
        company: d.name,
        match: d.how,
        industry: d.industry,
        exchange: d.exchange,
        price: d.price,
        low52: d.fiftyTwoWeekLow,
        high52: d.fiftyTwoWeekHigh,
        rangePos: rangePosition(d.price, d.fiftyTwoWeekLow, d.fiftyTwoWeekHigh),
        marketCap: d.marketCap,
        shares: d.shares,
        float: d.publicFloat,
        cash: d.cash,
        cashAsOf: d.cashAsOf,
        quarterlyBurn: d.quarterlyBurn,
        runway: d.runwayMonths ?? (d.cashFlowPositive ? "Cash-flow positive" : null),
        avgVolume: d.avgVolume,
        avgDollar: d.avgDollarVolume,
      });
    } else {
      out.match = r.status === "pending" ? "Not looked up yet" : `Not matched: ${r.miss ?? "unknown"}`;
    }
    const row = ws.addRow(out);
    if (!d) row.getCell("match").font = { color: { argb: "FFC00000" } };
  }
  const head = ws.getRow(1);
  head.font = { bold: true, color: { argb: "FFFFFFFF" } };
  head.alignment = { wrapText: true, vertical: "middle" };
  head.eachCell((cell, col) => {
    cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: col > origWidth ? "FF1F3A5F" : "FF6B7280" } };
  });

  // Shade "Position in 52-wk range" from red (at the low) through amber to green (at the high).
  const posLetter = ws.getColumn(origWidth + NEW_COLUMNS.findIndex((c) => c.key === "rangePos") + 1).letter;
  ws.addConditionalFormatting({
    ref: `${posLetter}2:${posLetter}${Math.max(rows.length, 1) + 1}`,
    rules: [
      {
        type: "colorScale",
        priority: 1,
        cfvo: [{ type: "num", value: 0 }, { type: "num", value: 0.5 }, { type: "num", value: 1 }],
        color: [{ argb: "FFF8696B" }, { argb: "FFFFEB84" }, { argb: "FF63BE7B" }],
      },
    ],
  });
  ws.autoFilter = { from: { row: 1, column: 1 }, to: { row: Math.max(rows.length, 1) + 1, column: origWidth + NEW_COLUMNS.length } };

  const notes = wb.addWorksheet("Notes");
  notes.getColumn(1).width = 120;
  [
    `${list.name} (${list.fileName}), exported ${new Date().toISOString().slice(0, 10)}. Your original columns are first (grey headers); added columns are on the right (blue headers).`,
    "• Price, market cap, 52-week range and average volume are from Yahoo Finance as of the time each company was looked up. Average daily volume is the 3-month average; dollar volume = average shares × price.",
    "• Position in 52-wk range = (price − 52-week low) ÷ (52-week high − 52-week low): 0% is at the 52-week low, 100% is at the 52-week high. The cell is shaded red to green.",
    "• Shares outstanding, public float, cash, burn and runway come from each company's latest 10-K or 10-Q on SEC EDGAR. 'Cash as of' shows the balance sheet date.",
    "• Runway = cash ÷ monthly operating cash burn. 'Cash-flow positive' means the company isn't burning cash. Blank = not reported (common for foreign filers).",
    "• Companies that have been delisted or renamed may not be in the SEC's current ticker list and show as 'Not matched'. Name matches marked 'approximate' should be checked by eye.",
  ].forEach((t) => (notes.addRow([t]).alignment = { wrapText: true, vertical: "top" }));

  return {
    buffer: (await wb.xlsx.writeBuffer()) as ArrayBuffer,
    fileName: `${list.name.replace(/[^\w.\- ]/g, "_")}-enriched.xlsx`,
  };
}

// ---------- add a list to the pipeline ----------

export async function addEnrichListToPipeline(listId: string): Promise<{ added: string[]; existing: string[]; failed: { value: string; reason: string }[] }> {
  const list = await getEnrichList(listId);
  if (!list) throw new UserFacingError("List not found.", 404);
  const added: string[] = [];
  const existing: string[] = [];
  const failed: { value: string; reason: string }[] = [];
  for (const row of await getEnrichRows(listId, list.column)) {
    const d = row.data;
    if (!d) {
      failed.push({ value: row.value, reason: row.status === "pending" ? "Not looked up yet" : (row.miss ?? "Not matched") });
      continue;
    }
    if (!d.ticker) {
      failed.push({ value: row.value, reason: "No ticker for this company" });
      continue;
    }
    const ticker = d.ticker.toUpperCase();
    if (await findProspect(ticker, d.cik)) {
      existing.push(ticker);
      continue;
    }
    const snapshot: MarketSnapshot = {
      price: d.price,
      changePercent: null,
      marketCap: d.marketCap,
      fiftyTwoWeekHigh: d.fiftyTwoWeekHigh,
      fiftyTwoWeekLow: d.fiftyTwoWeekLow,
      currency: "USD",
      exchange: d.exchange || null,
      updatedAt: d.asOf,
    };
    const now = new Date().toISOString();
    await insertProspect({
      id: newId(),
      ticker,
      name: d.name || ticker,
      cik: d.cik,
      stage: "sourced",
      priority: "medium",
      targetRaiseUsd: null,
      tags: [],
      notes: "",
      snapshot,
      createdAt: now,
      updatedAt: now,
      stageChangedAt: now,
      activity: [{ id: newId(), at: now, kind: "created", text: `Imported from ${list.name}` }],
    } satisfies Prospect);
    added.push(ticker);
  }
  return { added, existing, failed };
}
