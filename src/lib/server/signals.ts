import type { AtmDisclosure, CompanySignals, SignalKind, SignalRow } from "@/lib/types";
import { extractAtmDisclosure } from "./claude";
import { getSignalRows, listProspects, signalUniverse, syncSignalAlerts, upsertSignalRow } from "./db";
import { filingUrl, getFilingList, getFilingText, tickerByCik } from "./edgar";
import { getQuotes } from "./yahoo";

/**
 * Trigger events that make a call to the company timely:
 *  - shelfUnused:   an S-3 / F-3 that is effective but has had no takedown (424B) since
 *  - atmNearlyUsed: an existing ATM that is mostly or fully sold, so the company needs a new program or another agent
 *  - goingConcern:  the latest 10-Q / 10-K states substantial doubt about continuing as a going concern
 *  - priceJump:     the stock is up sharply today (live, from Yahoo Finance)
 * Everything except the ATM reading is plain code; Claude reads only short ATM excerpts, once per new periodic report.
 */

const RESCAN_AFTER_MS = 6 * 3_600_000;
const SCANS_PER_CALL = 2;
const PRICE_JUMP_PCT = 10;
const SHELF_UNUSED_MAX_DAYS = 180;
const ATM_USED_FRACTION = 0.75;
const ATM_REMAINING_FLOOR_USD = 5_000_000;

const PERIODIC = /^(10-Q|10-K|10-KT|20-F|40-F)$/;
const SHELF = /^(S-3|F-3)(ASR)?$/;
const ATM_TERMS = /at[- ]the[- ]market|equity distribution agreement|sales agreement|controlled equity offering|\bATM (?:offering|program|facility|agreement)/gi;

const daysBetween = (a: string, b: string) => (new Date(a).getTime() - new Date(b).getTime()) / 86_400_000;

/** True when the text states substantial doubt about continuing as a going concern (not "no substantial doubt" or hypotheticals). */
export function hasGoingConcern(text: string): boolean {
  for (const m of text.matchAll(/substantial doubt/gi)) {
    const i = m.index ?? 0;
    const before = text.slice(Math.max(0, i - 120), i);
    const after = text.slice(i, i + 160);
    if (/\b(no|not|alleviat\w*|without|could|may|might|would|if)\b[^.]{0,80}$/i.test(before)) continue;
    if (/going concern|ability to continue/i.test(after)) return true;
  }
  return false;
}

/** Up to ~6,000 characters of text around ATM mentions, merged so overlapping windows aren't repeated. */
export function atmExcerpts(text: string): string {
  const windows: [number, number][] = [];
  for (const m of text.matchAll(ATM_TERMS)) {
    const i = m.index ?? 0;
    const [s, e] = [Math.max(0, i - 700), Math.min(text.length, i + 1500)];
    const last = windows[windows.length - 1];
    if (last && s <= last[1]) last[1] = Math.max(last[1], e);
    else windows.push([s, e]);
    if (windows.length >= 6) break;
  }
  return windows.map(([s, e]) => text.slice(s, e)).join("\n…\n").slice(0, 9000);
}

async function readPeriodic(cik: string, name: string, f: { form: string; accession: string; primaryDocument: string }) {
  try {
    const text = await getFilingText(cik, f.accession, f.primaryDocument);
    const goingConcern = hasGoingConcern(text);
    const excerpts = atmExcerpts(text);
    let atm: AtmDisclosure | null = null;
    if (excerpts) {
      const x = await extractAtmDisclosure(name, f.form, excerpts);
      if (x) {
        const remaining = x.remainingUsd ?? (x.programSizeUsd != null && x.soldToDateUsd != null ? Math.max(0, x.programSizeUsd - x.soldToDateUsd) : null);
        atm = { ...x, remainingUsd: remaining };
      }
    } else {
      atm = { hasAtm: false, agents: [], programSizeUsd: null, soldToDateUsd: null, remainingUsd: null, asOf: null, note: "No ATM program mentioned." };
    }
    return { goingConcern, atm };
  } catch {
    return { goingConcern: false, atm: null };
  }
}

/** Reads one company's filings and stores its signals. Reuses the ATM / going-concern reading while the latest periodic report is unchanged. */
async function scanCompany(c: { cik: string; ticker: string | null; name: string }, previous?: CompanySignals): Promise<void> {
  const filings = await getFilingList(c.cik);

  // Shelf: latest S-3 / F-3, effective on filing if automatic (ASR), otherwise when an EFFECT notice follows it.
  const shelfFiling = filings.find((f) => SHELF.test(f.form));
  let shelf: CompanySignals["shelf"] = null;
  if (shelfFiling) {
    const effect = [...filings].reverse().find((f) => f.form === "EFFECT" && f.filingDate >= shelfFiling.filingDate);
    const effectiveDate = /ASR/.test(shelfFiling.form) ? shelfFiling.filingDate : (effect?.filingDate ?? null);
    const takedownSince = effectiveDate != null && filings.some((f) => /^424B[2-8]$/.test(f.form) && f.filingDate >= effectiveDate);
    shelf = { form: shelfFiling.form, filingDate: shelfFiling.filingDate, effectiveDate, takedownSince, url: shelfFiling.url };
  }

  const periodicFiling = filings.find((f) => PERIODIC.test(f.form));
  let goingConcern = false;
  let atm: AtmDisclosure | null = null;
  if (periodicFiling) {
    if (previous?.periodic?.accession === periodicFiling.accession) {
      goingConcern = previous.goingConcern;
      atm = previous.atm;
    } else {
      ({ goingConcern, atm } = await readPeriodic(c.cik, c.name, periodicFiling));
    }
  }

  await upsertSignalRow({
    cik: c.cik,
    ticker: c.ticker,
    companyName: c.name,
    shelf,
    periodic: periodicFiling
      ? { form: periodicFiling.form, filingDate: periodicFiling.filingDate, accession: periodicFiling.accession, url: filingUrl(c.cik, periodicFiling.accession, periodicFiling.primaryDocument) }
      : null,
    goingConcern,
    atm,
  });
}

/** Scans the next couple of companies that have no (or an old) reading. `pending` is how many are still waiting. */
export async function scanSignals(): Promise<{ scanned: number; total: number; pending: number }> {
  const universe = await signalUniverse();
  const stored = await getSignalRows(universe.map((u) => u.cik));
  const tickers = await tickerByCik().catch(() => new Map<string, string>());
  const stale = universe.filter((u) => {
    const row = stored.get(u.cik);
    return !row || Date.now() - new Date(row.updatedAt).getTime() > RESCAN_AFTER_MS;
  });
  for (const u of stale.slice(0, SCANS_PER_CALL)) {
    try {
      await scanCompany({ ...u, ticker: u.ticker ?? tickers.get(u.cik) ?? null }, stored.get(u.cik));
    } catch {
      // SEC hiccup: leave it, it will be retried on the next pass.
      await upsertSignalRow({ cik: u.cik, ticker: u.ticker, companyName: u.name, shelf: null, periodic: null, goingConcern: false, atm: null });
    }
  }
  if (stale.length > 0) clearSignalsCache();
  const pending = Math.max(0, stale.length - SCANS_PER_CALL);
  return { scanned: universe.length - pending, total: universe.length, pending };
}

const money = (n: number) => (n >= 1e9 ? `$${(n / 1e9).toFixed(1)}B` : n >= 1e6 ? `$${(n / 1e6).toFixed(n >= 1e8 ? 0 : 1)}M` : `$${Math.round(n / 1e3)}K`);

export interface SignalsResult {
  rows: SignalRow[];
  scanned: number;
  total: number;
  /** Number of triggers that appeared since the Signals page was last opened. */
  unseen: number;
}

// Computing the list needs live prices for every candidate; reuse a result for a short while.
const g = globalThis as unknown as { __signalsCache?: { at: number; value: SignalsResult } };
const CACHE_MS = 90_000;

export async function listSignals(): Promise<SignalsResult> {
  const hit = g.__signalsCache;
  if (hit && Date.now() - hit.at < CACHE_MS) return hit.value;
  const value = await computeSignals();
  g.__signalsCache = { at: Date.now(), value };
  return value;
}

/** Called when the user has seen the list: the next read must come from the database again. */
export function clearSignalsCache() {
  g.__signalsCache = undefined;
}

/** Every scanned company that currently has at least one trigger, strongest first. */
async function computeSignals(): Promise<SignalsResult> {
  const universe = await signalUniverse();
  const stored = await getSignalRows(universe.map((u) => u.cik));
  const inPipeline = new Set((await listProspects()).map((p) => p.cik).filter(Boolean));
  const today = new Date().toISOString().slice(0, 10);

  const candidates = [...stored.values()].filter((s) => s.periodic || s.shelf);
  const tickers = [...new Set(candidates.map((s) => s.ticker).filter((t): t is string => !!t))];
  const quotes = new Map<string, Awaited<ReturnType<typeof getQuotes>>[number]>();
  for (let i = 0; i < tickers.length; i += 50) {
    for (const q of await getQuotes(tickers.slice(i, i + 50)).catch(() => [])) quotes.set(q.symbol.toUpperCase(), q);
  }

  const rows: SignalRow[] = [];
  for (const s of candidates) {
    const q = s.ticker ? quotes.get(s.ticker.toUpperCase()) : undefined;
    const flags: Record<SignalKind, boolean> = { shelfUnused: false, atmNearlyUsed: false, goingConcern: s.goingConcern, priceJump: false };
    const details: SignalRow["details"] = {};

    if (s.shelf?.effectiveDate && !s.shelf.takedownSince && daysBetween(today, s.shelf.effectiveDate) <= SHELF_UNUSED_MAX_DAYS) {
      flags.shelfUnused = true;
      details.shelfUnused = `${s.shelf.form} effective ${s.shelf.effectiveDate}; no prospectus supplement (424B) filed since`;
    }
    const a = s.atm;
    if (a?.hasAtm) {
      const size = a.programSizeUsd;
      const left = a.remainingUsd;
      // A reading where more was "sold" than the program size (several programs mixed together) isn't trusted.
      const rawFraction = size && a.soldToDateUsd != null ? a.soldToDateUsd / size : null;
      const usedFraction = rawFraction != null && rawFraction <= 1 ? rawFraction : null;
      const sold = a.soldToDateUsd != null && a.soldToDateUsd > 0;
      // Nearly used up: most of the program sold, or only a small amount left of a program that has actually been used.
      if ((usedFraction != null && usedFraction >= ATM_USED_FRACTION) || (sold && usedFraction != null && left != null && left <= ATM_REMAINING_FLOOR_USD)) {
        flags.atmNearlyUsed = true;
        details.atmNearlyUsed = [
          size ? `${money(size)} program` : "ATM program",
          a.agents.filter((x) => !/not named/i.test(x)).length ? `(${a.agents.filter((x) => !/not named/i.test(x)).join(", ")})` : "",
          usedFraction != null ? `${Math.round(usedFraction * 100)}% sold` : "",
          left != null ? `${money(left)} left` : "",
          a.asOf ? `as of ${a.asOf}` : "",
        ]
          .filter(Boolean)
          .join(" · ");
      }
    }
    if (s.goingConcern) details.goingConcern = `${s.periodic?.form ?? "Latest report"} filed ${s.periodic?.filingDate ?? ""} states substantial doubt about continuing as a going concern`;
    if (q?.changePercent != null && q.changePercent >= PRICE_JUMP_PCT) {
      flags.priceJump = true;
      details.priceJump = `Up ${q.changePercent.toFixed(1)}% today`;
    }
    if (!Object.values(flags).some(Boolean)) continue;
    rows.push({
      ...s,
      flags,
      details,
      priceChangePct: q?.changePercent ?? null,
      price: q?.price ?? null,
      fiftyTwoWeekHigh: q?.fiftyTwoWeekHigh ?? null,
      fiftyTwoWeekLow: q?.fiftyTwoWeekLow ?? null,
      marketCap: q?.marketCap ?? null,
      avgDollarVolume: q?.avgVolume != null && q.price != null ? q.avgVolume * q.price : null,
      inPipeline: inPipeline.has(s.cik),
      newKinds: [],
    });
  }
  const strength = (r: SignalRow) => Object.values(r.flags).filter(Boolean).length + (r.flags.atmNearlyUsed ? 0.5 : 0);
  rows.sort((a, b) => strength(b) - strength(a) || (b.marketCap ?? 0) - (a.marketCap ?? 0));

  const active = rows.flatMap((r) => (Object.keys(r.flags) as SignalKind[]).filter((k) => r.flags[k]).map((kind) => ({ cik: r.cik, kind })));
  const unseen = await syncSignalAlerts(active);
  for (const r of rows) r.newKinds = (Object.keys(r.flags) as SignalKind[]).filter((k) => unseen.has(`${r.cik}|${k}`));
  return { rows, scanned: stored.size, total: universe.length, unseen: unseen.size };
}
