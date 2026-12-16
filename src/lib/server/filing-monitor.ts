import type { FilingPollResult, Prospect } from "@/lib/types";
import { addActivity, insertFilingEvent, listProspects, listUnemailedFilingEvents, markFilingEventsEmailed, transaction } from "./db";
import { emailConfigured, sendFilingDigest } from "./email";
import { fullTextSearch, getCurrentFilings, getRecentFilings, tickerByCik, type RecentFiling } from "./edgar";

/**
 * Detects new EDGAR filings relevant to equity capital markets work.
 *  - prospects: each pipeline company's submissions index, filtered to capital-raising forms
 *  - discovery: EDGAR's market-wide "latest filings" feed for shelf registrations and takedowns
 */

/** Forms worth alerting on for a company already in the pipeline. */
const PROSPECT_FORMS = /^(S-3|F-3|S-1|F-1|424B\d|EFFECT|8-K|SC 13D|SC 13G)/;
/** Form types polled market-wide. EDGAR matches these as prefixes (S-3 also returns S-3ASR, S-3/A). */
const DISCOVERY_FORMS = ["424B5", "S-3", "F-3"] as const;
const DISCOVERY_PATTERN = /^(424B5|S-3|F-3)/;

const PROSPECT_LOOKBACK_DAYS = 14;
const MIN_POLL_INTERVAL_MS = 60_000;

/**
 * The live feed above only shows the newest ~100 filings, so anything filed while the app wasn't running is gone from
 * it. Once an hour (and on the first poll after the server starts) search EDGAR for the last few days of these
 * forms and add whatever we don't have yet.
 */
const BACKFILL_DAYS = 30;
const BACKFILL_EVERY_MS = 3_600_000;
const BACKFILL_FORMS = ["S-3", "S-3ASR", "S-3MEF", "F-3", "F-3ASR", "F-3MEF", "424B5"];
const BACKFILL_MAX_PAGES = 15; // up to 1500 filings per form
/** Filings from the last couple of days still raise an alert when found late; older ones are just filled in quietly. */
const ALERT_IF_FILED_WITHIN_DAYS = 2;

const g = globalThis as unknown as { __filingPoll?: { at: number; run: Promise<FilingPollResult> }; __filingBackfill30At?: number };

/** Runs a poll, sharing the result with concurrent callers and refusing to hit the SEC more than once a minute. */
export function pollFilings(): Promise<FilingPollResult> {
  const last = g.__filingPoll;
  if (last && Date.now() - last.at < MIN_POLL_INTERVAL_MS) return last.run;
  const run = doPoll();
  g.__filingPoll = { at: Date.now(), run };
  return run;
}

async function doPoll(): Promise<FilingPollResult> {
  const errors: string[] = [];
  const prospects = listProspects().filter((p) => p.cik);
  const byCik = new Map<string, Prospect>(prospects.map((p) => [p.cik!, p]));
  let newProspectEvents = 0;
  let newDiscoveryEvents = 0;

  // 1. Pipeline companies (sequential: edgar.ts throttles to stay under the SEC rate limit).
  const since = new Date(Date.now() - PROSPECT_LOOKBACK_DAYS * 86_400_000).toISOString().slice(0, 10);
  for (const p of prospects) {
    try {
      const filings = (await getRecentFilings(p.cik!, since)).filter((f) => PROSPECT_FORMS.test(f.form));
      for (const f of filings) {
        const isNew = transaction(() => {
          const inserted = insertFilingEvent(toEvent(f, p.ticker, "prospect", p.id));
          if (inserted) {
            addActivity(p.id, {
              at: new Date().toISOString(),
              kind: "update",
              text: `New ${f.form} filed on EDGAR (${f.filingDate})`,
            });
          }
          return inserted;
        });
        if (isNew) newProspectEvents++;
      }
    } catch (e) {
      errors.push(`${p.ticker}: ${e instanceof Error ? e.message : String(e)}`);
      if (/SEC_USER_AGENT|403|rate limit/i.test(String(e instanceof Error ? e.message : e))) break;
    }
  }

  // 2. Market-wide discovery.
  try {
    const tickers = await tickerByCik();
    for (const form of DISCOVERY_FORMS) {
      try {
        for (const f of await getCurrentFilings(form)) {
          if (!DISCOVERY_PATTERN.test(f.form)) continue;
          const prospect = byCik.get(f.cik);
          const inserted = insertFilingEvent(
            toEvent(f, prospect?.ticker ?? tickers.get(f.cik) ?? null, prospect ? "prospect" : "discovery", prospect?.id ?? null),
          );
          if (inserted) {
            if (prospect) newProspectEvents++;
            else newDiscoveryEvents++;
          }
        }
      } catch (e) {
        errors.push(`${form} feed: ${e instanceof Error ? e.message : String(e)}`);
      }
    }
  } catch (e) {
    errors.push(`discovery: ${e instanceof Error ? e.message : String(e)}`);
  }

  // 2b. Catch up on anything the live feed missed.
  let backfilled = 0;
  if (Date.now() - (g.__filingBackfill30At ?? 0) > BACKFILL_EVERY_MS) {
    try {
      backfilled = await backfill(byCik, errors);
      g.__filingBackfill30At = Date.now();
    } catch (e) {
      errors.push(`backfill: ${e instanceof Error ? e.message : String(e)}`);
    }
  }

  // 3. Email anything not yet sent. Failures leave events unsent so the next poll retries them.
  let emailed = 0;
  if (emailConfigured()) {
    const pending = listUnemailedFilingEvents(process.env.ALERT_EMAIL_DISCOVERY?.toLowerCase() === "true");
    if (pending.length) {
      try {
        await sendFilingDigest(pending);
        markFilingEventsEmailed(pending.map((e) => e.id));
        emailed = pending.length;
      } catch (e) {
        errors.push(`email: ${e instanceof Error ? e.message : String(e)}`);
      }
    }
  }

  return {
    ranAt: new Date().toISOString(),
    prospectsChecked: prospects.length,
    newProspectEvents,
    newDiscoveryEvents,
    errors,
    emailed,
    backfilled,
  };
}

function toEvent(f: RecentFiling, ticker: string | null, source: "prospect" | "discovery", prospectId: string | null) {
  return {
    accession: f.accession,
    cik: f.cik,
    ticker,
    companyName: f.companyName,
    form: f.form,
    filingDate: f.filingDate,
    filedAt: f.filedAt,
    url: f.url,
    description: f.description,
    source,
    prospectId,
  };
}

async function backfill(byCik: Map<string, Prospect>, errors: string[]): Promise<number> {
  const tickers = await tickerByCik();
  const startdt = new Date(Date.now() - BACKFILL_DAYS * 86_400_000).toISOString().slice(0, 10);
  const alertAfter = new Date(Date.now() - ALERT_IF_FILED_WITHIN_DAYS * 86_400_000).toISOString().slice(0, 10);
  let added = 0;
  for (const form of BACKFILL_FORMS) {
    try {
      for (let page = 0; page < BACKFILL_MAX_PAGES; page++) {
        const res = await fullTextSearch({ q: "", forms: [form], startdt, from: page * 100 });
        for (const h of res.hits) {
          if (!h.cik || !h.accession) continue;
          const prospect = byCik.get(h.cik);
          const filing: RecentFiling = {
            cik: h.cik,
            companyName: h.companyName,
            accession: h.accession,
            form: h.form,
            filingDate: h.fileDate,
            filedAt: null,
            url: h.url ?? `https://www.sec.gov/Archives/edgar/data/${Number(h.cik)}/${h.accession.replace(/-/g, "")}/${h.accession}-index.htm`,
            description: null,
          };
          const inserted = insertFilingEvent(
            toEvent(filing, prospect?.ticker ?? h.ticker ?? tickers.get(h.cik) ?? null, prospect ? "prospect" : "discovery", prospect?.id ?? null),
            { old: h.fileDate < alertAfter },
          );
          if (inserted) added++;
        }
        if ((page + 1) * 100 >= res.total) break;
      }
    } catch (e) {
      errors.push(`backfill ${form}: ${e instanceof Error ? e.message : String(e)}`);
    }
  }
  return added;
}
