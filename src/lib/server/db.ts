import path from "node:path";
import type { Client, InValue } from "@libsql/client";
import type { AnalysisResult } from "@/lib/analysis-schema";
import type { ComplianceComment, ComplianceItem, ComplianceStatus, CompanySignals, EnrichedCompany, EnrichListSummary, EnrichRowView, ProspectShelf, ActivityEntry, Contact, FilingAnalysis, FilingEvent, Report, ReportData, ReportSummary, MarketSnapshot, Priority, Prospect, StageId } from "@/lib/types";
import { UserFacingError } from "./http";

/**
 * Database access through libSQL (SQLite-compatible).
 *  - Hosted: set TURSO_DATABASE_URL and TURSO_AUTH_TOKEN (a Turso database). Used on Vercel.
 *  - Local: with neither set, a SQLite file at ./data/ecm.db (or ECM_DB_PATH) is used.
 * Every function is async because a hosted database is reached over the network.
 */

const DB_PATH = process.env.ECM_DB_PATH?.trim() || path.join(process.cwd(), "data", "ecm.db");

// ---------- schema & migrations ----------

/** Append new migrations to the end; never edit one that has shipped. The `_meta` table tracks progress. */
const MIGRATIONS: string[] = [
  `
  CREATE TABLE prospects (
    id               TEXT PRIMARY KEY,
    ticker           TEXT NOT NULL UNIQUE,
    name             TEXT NOT NULL,
    cik              TEXT,
    stage            TEXT NOT NULL,
    priority         TEXT NOT NULL,
    target_raise_usd REAL,
    tags             TEXT NOT NULL DEFAULT '[]',  -- JSON array of strings
    notes            TEXT NOT NULL DEFAULT '',
    snapshot         TEXT,                        -- JSON MarketSnapshot
    created_at       TEXT NOT NULL,
    updated_at       TEXT NOT NULL,
    stage_changed_at TEXT NOT NULL
  );
  CREATE INDEX prospects_cik ON prospects(cik);

  CREATE TABLE activity (
    id          TEXT PRIMARY KEY,
    prospect_id TEXT NOT NULL REFERENCES prospects(id) ON DELETE CASCADE,
    at          TEXT NOT NULL,
    kind        TEXT NOT NULL,
    text        TEXT NOT NULL
  );
  CREATE INDEX activity_prospect ON activity(prospect_id, at);

  CREATE TABLE analyses (
    id            TEXT PRIMARY KEY,
    cik           TEXT NOT NULL,
    ticker        TEXT NOT NULL,
    company_name  TEXT NOT NULL,
    accession     TEXT NOT NULL,
    form          TEXT NOT NULL,
    filing_date   TEXT NOT NULL,
    url           TEXT NOT NULL,
    model         TEXT NOT NULL,
    created_at    TEXT NOT NULL,
    result        TEXT NOT NULL,                  -- JSON AnalysisResult
    input_tokens  INTEGER NOT NULL,
    output_tokens INTEGER NOT NULL
  );
  CREATE INDEX analyses_cik ON analyses(cik, created_at);
  `,
  `
  CREATE TABLE filing_events (
    id           TEXT PRIMARY KEY,
    accession    TEXT NOT NULL,
    cik          TEXT NOT NULL,
    ticker       TEXT,
    company_name TEXT NOT NULL,
    form         TEXT NOT NULL,
    filing_date  TEXT NOT NULL,
    filed_at     TEXT,                            -- acceptance timestamp when EDGAR provides one
    url          TEXT NOT NULL,
    description  TEXT,
    source       TEXT NOT NULL,                   -- 'prospect' (pipeline company) | 'discovery' (market-wide feed)
    prospect_id  TEXT,
    detected_at  TEXT NOT NULL,
    seen         INTEGER NOT NULL DEFAULT 0,
    UNIQUE (accession, cik)
  );
  CREATE INDEX filing_events_detected ON filing_events(detected_at);
  CREATE INDEX filing_events_seen ON filing_events(seen, detected_at);
  `,
  `
  ALTER TABLE filing_events ADD COLUMN emailed INTEGER NOT NULL DEFAULT 0;
  UPDATE filing_events SET emailed = 1;  -- anything detected before email alerts existed is never emailed
  `,
  `
  CREATE TABLE reports (
    id            TEXT PRIMARY KEY,
    ticker        TEXT NOT NULL,
    cik           TEXT NOT NULL,
    company_name  TEXT NOT NULL,
    created_at    TEXT NOT NULL,
    model         TEXT NOT NULL,
    input_tokens  INTEGER NOT NULL,
    output_tokens INTEGER NOT NULL,
    data          TEXT NOT NULL                   -- JSON ReportData
  );
  CREATE INDEX reports_created ON reports(created_at);
  `,
  `
  CREATE TABLE company_stats (
    cik                 TEXT PRIMARY KEY,
    runway_months       REAL,                         -- null when unknown or cash-flow positive
    cash_flow_positive  INTEGER NOT NULL DEFAULT 0,
    updated_at          TEXT NOT NULL
  );
  `,
  `
  CREATE TABLE contacts (
    id           TEXT PRIMARY KEY,
    ticker       TEXT NOT NULL,
    name         TEXT NOT NULL,
    title        TEXT,
    email        TEXT,
    phone        TEXT,
    linkedin_url TEXT,
    notes        TEXT NOT NULL DEFAULT '',
    created_at   TEXT NOT NULL,
    updated_at   TEXT NOT NULL
  );
  CREATE INDEX contacts_ticker ON contacts(ticker);
  `,
  `
  CREATE TABLE shelf_info (
    cik         TEXT PRIMARY KEY,
    kind        TEXT NOT NULL,          -- fixed | unlimited | unknown
    amount_usd  REAL,
    form        TEXT,
    filing_date TEXT,
    accession   TEXT,
    url         TEXT,
    updated_at  TEXT NOT NULL
  );
  `,
  `
  CREATE TABLE company_signals (
    cik                TEXT PRIMARY KEY,
    ticker             TEXT,
    company_name       TEXT NOT NULL,
    periodic_accession TEXT,
    data               TEXT NOT NULL,   -- JSON CompanySignals
    updated_at         TEXT NOT NULL
  );
  `,
  `
  CREATE TABLE signal_alerts (
    cik           TEXT NOT NULL,
    kind          TEXT NOT NULL,
    first_seen_at TEXT NOT NULL,
    seen          INTEGER NOT NULL DEFAULT 0,
    PRIMARY KEY (cik, kind)
  );
  `,
  `
  CREATE TABLE enrich_lists (
    id           TEXT PRIMARY KEY,
    name         TEXT NOT NULL,
    file_name    TEXT NOT NULL,
    kind         TEXT NOT NULL,
    col          INTEGER NOT NULL,
    headers      TEXT NOT NULL,     -- JSON string[] (the uploaded sheet's headers)
    created_at   TEXT NOT NULL,
    refreshed_at TEXT
  );
  CREATE TABLE enrich_rows (
    list_id TEXT NOT NULL,
    idx     INTEGER NOT NULL,
    orig    TEXT NOT NULL,          -- JSON of the uploaded row
    status  TEXT NOT NULL DEFAULT 'pending',
    miss    TEXT,
    data    TEXT,                   -- JSON EnrichedCompany
    PRIMARY KEY (list_id, idx)
  );
  `,
  `
  ALTER TABLE prospects ADD COLUMN has_424b INTEGER;
  ALTER TABLE prospects ADD COLUMN has_424b_checked_at TEXT;
  `,
  // The rule became "a 424B5 within the last 12 months": re-check everyone once.
  `
  UPDATE prospects SET has_424b_checked_at = NULL;
  `,
  `
  CREATE TABLE compliance_items (
    id          TEXT PRIMARY KEY,
    title       TEXT NOT NULL,
    ticker      TEXT,
    report_id   TEXT,
    file_name   TEXT NOT NULL,
    mime        TEXT NOT NULL,
    size        INTEGER NOT NULL,
    file        BLOB NOT NULL,
    status      TEXT NOT NULL,
    notes       TEXT NOT NULL DEFAULT '',
    history     TEXT NOT NULL DEFAULT '[]',
    created_at  TEXT NOT NULL,
    updated_at  TEXT NOT NULL,
    decided_at  TEXT
  );
  `,
  `
  CREATE TABLE compliance_comments (
    id          TEXT PRIMARY KEY,
    item_id     TEXT NOT NULL,
    ticker      TEXT,
    author      TEXT NOT NULL,
    text        TEXT NOT NULL,
    created_at  TEXT NOT NULL
  );
  CREATE INDEX compliance_comments_item ON compliance_comments(item_id);
  `,
];

async function connect(): Promise<Client> {
  const url = process.env.TURSO_DATABASE_URL?.trim();
  if (url) {
    // The web build has no native code, so it runs on serverless hosts.
    const { createClient } = await import("@libsql/client/web");
    return createClient({ url, authToken: process.env.TURSO_AUTH_TOKEN?.trim() });
  }
  const { mkdirSync } = await import("node:fs");
  mkdirSync(path.dirname(DB_PATH), { recursive: true });
  const { createClient } = await import("@libsql/client");
  return createClient({ url: `file:${DB_PATH.replace(/\\/g, "/")}` });
}

async function migrate(c: Client): Promise<void> {
  await c.execute("CREATE TABLE IF NOT EXISTS _meta (id INTEGER PRIMARY KEY CHECK (id = 1), version INTEGER NOT NULL)");
  let version: number;
  const row = (await c.execute("SELECT version FROM _meta WHERE id = 1")).rows[0];
  if (row) {
    version = Number(row[0]);
  } else {
    // A database created by the earlier local-only version tracked progress in PRAGMA user_version.
    let legacy = 0;
    try {
      legacy = Number((await c.execute("PRAGMA user_version")).rows[0]?.[0] ?? 0);
    } catch {
      /* hosted databases may not support it */
    }
    version = legacy;
    await c.execute({ sql: "INSERT INTO _meta (id, version) VALUES (1, ?)", args: [version] });
  }
  for (let v = version; v < MIGRATIONS.length; v++) {
    await c.executeMultiple(MIGRATIONS[v]);
    await c.execute({ sql: "UPDATE _meta SET version = ? WHERE id = 1", args: [v + 1] });
  }
}

// One connection per server process, kept across dev hot reloads; migrations run once (and again if new ones are added).
const g = globalThis as unknown as { __ecmClient?: Promise<Client>; __ecmMigrated?: Promise<void>; __ecmMigratedCount?: number };

async function client(): Promise<Client> {
  const c = await (g.__ecmClient ??= connect());
  if (g.__ecmMigratedCount !== MIGRATIONS.length) {
    g.__ecmMigratedCount = MIGRATIONS.length;
    g.__ecmMigrated = migrate(c);
  }
  await g.__ecmMigrated;
  return c;
}

type Row = Record<string, unknown>;

/** Runs a query and returns rows as plain objects. */
async function all(sql: string, args: InValue[] = []): Promise<Row[]> {
  const res = await (await client()).execute({ sql, args });
  return res.rows.map((r) => Object.fromEntries(res.columns.map((col, i) => [col, r[i]])));
}
async function one(sql: string, args: InValue[] = []): Promise<Row | undefined> {
  return (await all(sql, args))[0];
}
/** Runs a write and returns how many rows it changed. */
async function run(sql: string, args: InValue[] = []): Promise<number> {
  return (await (await client()).execute({ sql, args })).rowsAffected;
}
/** Several writes applied together: all succeed or none do. */
async function batch(stmts: { sql: string; args?: InValue[] }[]): Promise<void> {
  if (stmts.length === 0) return;
  await (await client()).batch(stmts.map((s) => ({ sql: s.sql, args: s.args ?? [] })), "write");
}

export const newId = (): string => crypto.randomUUID();

// ---------- row mapping ----------

const parseJson = <T>(v: unknown, fallback: T): T => {
  if (typeof v !== "string") return fallback;
  try {
    return JSON.parse(v) as T;
  } catch {
    return fallback;
  }
};

function toActivity(r: Row): ActivityEntry {
  return { id: String(r.id), at: String(r.at), kind: r.kind as ActivityEntry["kind"], text: String(r.text) };
}

function toProspect(r: Row, activity: ActivityEntry[]): Prospect {
  return {
    id: String(r.id),
    ticker: String(r.ticker),
    name: String(r.name),
    cik: (r.cik as string | null) ?? null,
    stage: r.stage as StageId,
    priority: r.priority as Priority,
    targetRaiseUsd: (r.target_raise_usd as number | null) ?? null,
    tags: parseJson<string[]>(r.tags, []),
    notes: String(r.notes ?? ""),
    snapshot: parseJson<MarketSnapshot | null>(r.snapshot, null),
    createdAt: String(r.created_at),
    updatedAt: String(r.updated_at),
    stageChangedAt: String(r.stage_changed_at),
    activity,
    has424b: r.has_424b == null ? null : Number(r.has_424b) === 1,
    has424bCheckedAt: (r.has_424b_checked_at as string | null) ?? null,
  };
}

function toAnalysis(r: Row): FilingAnalysis {
  return {
    id: String(r.id),
    cik: String(r.cik),
    ticker: String(r.ticker),
    companyName: String(r.company_name),
    accession: String(r.accession),
    form: String(r.form),
    filingDate: String(r.filing_date),
    url: String(r.url),
    model: String(r.model),
    createdAt: String(r.created_at),
    result: parseJson<AnalysisResult>(r.result, {} as AnalysisResult),
    usage: { inputTokens: Number(r.input_tokens), outputTokens: Number(r.output_tokens) },
  };
}


// Newest first; rowid breaks ties between entries written in the same request.
const ACTIVITY_ORDER = "ORDER BY at DESC, rowid DESC";

async function activityFor(prospectId: string): Promise<ActivityEntry[]> {
  return (await all(`SELECT * FROM activity WHERE prospect_id = ? ${ACTIVITY_ORDER}`, [prospectId])).map(toActivity);
}

// ---------- prospects ----------

const toShelf = (r: Row): ProspectShelf => ({
  kind: r.kind as ProspectShelf["kind"],
  amountUsd: (r.amount_usd as number | null) ?? null,
  form: String(r.form ?? ""),
  filingDate: String(r.filing_date ?? ""),
  accession: String(r.accession ?? ""),
  url: String(r.url ?? ""),
  updatedAt: String(r.updated_at),
});

export async function getShelfRows(ciks: string[]): Promise<Map<string, ProspectShelf>> {
  const out = new Map<string, ProspectShelf>();
  if (ciks.length === 0) return out;
  for (const r of await all(`SELECT * FROM shelf_info WHERE cik IN (${ciks.map(() => "?").join(",")})`, ciks)) out.set(String(r.cik), toShelf(r));
  return out;
}

/** Saves a shelf lookup; null (nothing found) is remembered as "unknown" so it isn't retried on every page load. */
export async function upsertShelf(cik: string, s: Omit<ProspectShelf, "updatedAt"> | null): Promise<void> {
  await run(
    `INSERT INTO shelf_info (cik, kind, amount_usd, form, filing_date, accession, url, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(cik) DO UPDATE SET kind = excluded.kind, amount_usd = excluded.amount_usd, form = excluded.form,
       filing_date = excluded.filing_date, accession = excluded.accession, url = excluded.url, updated_at = excluded.updated_at`,
    [cik, s?.kind ?? "unknown", s?.amountUsd ?? null, s?.form ?? null, s?.filingDate ?? null, s?.accession ?? null, s?.url ?? null, new Date().toISOString()],
  );
}

async function withShelf(p: Prospect): Promise<Prospect> {
  return { ...p, shelf: p.cik ? ((await getShelfRows([p.cik])).get(p.cik) ?? null) : null };
}

export async function listProspects(): Promise<Prospect[]> {
  const rows = await all("SELECT * FROM prospects ORDER BY created_at");
  const shelves = await getShelfRows(rows.map((r) => r.cik).filter((c): c is string => typeof c === "string"));
  const byProspect = new Map<string, ActivityEntry[]>();
  for (const a of await all(`SELECT * FROM activity ${ACTIVITY_ORDER}`)) {
    const list = byProspect.get(String(a.prospect_id)) ?? [];
    list.push(toActivity(a));
    byProspect.set(String(a.prospect_id), list);
  }
  return rows.map((r) => ({
    ...toProspect(r, byProspect.get(String(r.id)) ?? []),
    shelf: typeof r.cik === "string" ? (shelves.get(r.cik) ?? null) : null,
  }));
}

export async function getProspect(id: string): Promise<Prospect | null> {
  const row = await one("SELECT * FROM prospects WHERE id = ?", [id]);
  return row ? withShelf(toProspect(row, await activityFor(id))) : null;
}

export async function findProspect(ticker: string, cik: string | null): Promise<Prospect | null> {
  const row = await one("SELECT * FROM prospects WHERE ticker = ? OR (? IS NOT NULL AND cik = ?) LIMIT 1", [ticker, cik, cik]);
  return row ? toProspect(row, await activityFor(String(row.id))) : null;
}

const activityInsert = (prospectId: string, entry: Omit<ActivityEntry, "id"> & { id?: string }) => ({
  sql: "INSERT INTO activity (id, prospect_id, at, kind, text) VALUES (?, ?, ?, ?, ?)",
  args: [entry.id ?? newId(), prospectId, entry.at, entry.kind, entry.text] as InValue[],
});

export async function insertProspect(p: Prospect): Promise<Prospect> {
  if (await one("SELECT 1 FROM prospects WHERE ticker = ?", [p.ticker])) {
    throw new UserFacingError(`${p.ticker} is already in the pipeline.`, 409);
  }
  await batch([
    {
      sql: `INSERT INTO prospects (id, ticker, name, cik, stage, priority, target_raise_usd, tags, notes, snapshot,
                                   created_at, updated_at, stage_changed_at, has_424b, has_424b_checked_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      args: [
        p.id,
        p.ticker,
        p.name,
        p.cik,
        p.stage,
        p.priority,
        p.targetRaiseUsd,
        JSON.stringify(p.tags),
        p.notes,
        p.snapshot ? JSON.stringify(p.snapshot) : null,
        p.createdAt,
        p.updatedAt,
        p.stageChangedAt,
        p.has424b == null ? null : p.has424b ? 1 : 0,
        p.has424b == null ? null : new Date().toISOString(),
      ],
    },
    ...[...p.activity].reverse().map((a) => activityInsert(p.id, a)),
  ]);
  return (await getProspect(p.id))!;
}

export interface ProspectFields {
  stage?: StageId;
  stageChangedAt?: string;
  priority?: Priority;
  targetRaiseUsd?: number | null;
  notes?: string;
  tags?: string[];
  snapshot?: MarketSnapshot | null;
  updatedAt?: string;
  has424b?: boolean;
}

const COLUMN: Record<keyof ProspectFields, string> = {
  stage: "stage",
  stageChangedAt: "stage_changed_at",
  priority: "priority",
  targetRaiseUsd: "target_raise_usd",
  notes: "notes",
  tags: "tags",
  snapshot: "snapshot",
  updatedAt: "updated_at",
  has424b: "has_424b",
};

export async function updateProspect(id: string, fields: ProspectFields): Promise<void> {
  const entries = Object.entries(fields).filter(([, v]) => v !== undefined) as [keyof ProspectFields, unknown][];
  if (entries.length === 0) return;
  const sets = entries.map(([k]) => `${COLUMN[k]} = ?`).join(", ");
  const values = entries.map(([k, v]) =>
    k === "tags" || k === "snapshot" ? (v == null ? null : JSON.stringify(v)) : k === "has424b" ? (v ? 1 : 0) : v,
  ) as InValue[];
  const checked = "has424b" in fields && fields.has424b !== undefined ? ", has_424b_checked_at = ?" : "";
  await run(`UPDATE prospects SET ${sets}${checked} WHERE id = ?`, [...values, ...(checked ? [new Date().toISOString()] : []), id]);
}

export async function deleteProspect(id: string): Promise<boolean> {
  // Delete the activity explicitly rather than relying on foreign-key cascade settings of the host.
  await run("DELETE FROM activity WHERE prospect_id = ?", [id]);
  return (await run("DELETE FROM prospects WHERE id = ?", [id])) > 0;
}

export async function addActivity(prospectId: string, entry: Omit<ActivityEntry, "id"> & { id?: string }): Promise<void> {
  const s = activityInsert(prospectId, entry);
  await run(s.sql, s.args);
}

// ---------- analyses ----------

export async function listAnalyses({ cik, limit = 100 }: { cik?: string | null; limit?: number } = {}): Promise<FilingAnalysis[]> {
  const rows = cik
    ? await all("SELECT * FROM analyses WHERE cik = ? ORDER BY created_at DESC LIMIT ?", [cik, limit])
    : await all("SELECT * FROM analyses ORDER BY created_at DESC LIMIT ?", [limit]);
  return rows.map(toAnalysis);
}

export async function insertAnalysis(a: FilingAnalysis): Promise<void> {
  await run(
    `INSERT INTO analyses (id, cik, ticker, company_name, accession, form, filing_date, url, model, created_at,
                           result, input_tokens, output_tokens)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      a.id,
      a.cik,
      a.ticker,
      a.companyName,
      a.accession,
      a.form,
      a.filingDate,
      a.url,
      a.model,
      a.createdAt,
      JSON.stringify(a.result),
      a.usage.inputTokens,
      a.usage.outputTokens,
    ],
  );
}

// ---------- filing events (EDGAR monitor) ----------

function toFilingEvent(r: Row): FilingEvent {
  return {
    id: String(r.id),
    accession: String(r.accession),
    cik: String(r.cik),
    ticker: (r.ticker as string | null) ?? null,
    companyName: String(r.company_name),
    form: String(r.form),
    filingDate: String(r.filing_date),
    filedAt: (r.filed_at as string | null) ?? null,
    url: String(r.url),
    description: (r.description as string | null) ?? null,
    source: r.source as FilingEvent["source"],
    prospectId: (r.prospect_id as string | null) ?? null,
    detectedAt: String(r.detected_at),
    seen: Number(r.seen) === 1,
  };
}

/** Inserts the event unless (accession, cik) is already recorded. Returns true when it was new. */
export async function insertFilingEvent(
  e: Omit<FilingEvent, "id" | "detectedAt" | "seen">,
  /** Pass `old: true` for filings found late (a backfill): they're recorded as already seen and emailed, so they don't raise alerts. */
  opts: { old?: boolean } = {},
): Promise<boolean> {
  const changed = await run(
    `INSERT OR IGNORE INTO filing_events (id, accession, cik, ticker, company_name, form, filing_date, filed_at,
                                          url, description, source, prospect_id, detected_at, seen, emailed)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      newId(),
      e.accession,
      e.cik,
      e.ticker,
      e.companyName,
      e.form,
      e.filingDate,
      e.filedAt,
      e.url,
      e.description,
      e.source,
      e.prospectId,
      new Date().toISOString(),
      opts.old ? 1 : 0,
      opts.old ? 1 : 0,
    ],
  );
  return changed > 0;
}

/** The three form families shown on the Notifications page, as SQL conditions on `form`. */
export const FORM_FAMILIES = {
  "S-3": "form LIKE 'S-3%'",
  "F-3": "form LIKE 'F-3%'",
  "424B5": "form = '424B5'",
} as const;
export type FormFamily = keyof typeof FORM_FAMILIES;

export async function listFilingEvents({
  source,
  family,
  unseenOnly = false,
  limit = 100,
}: { source?: FilingEvent["source"]; family?: FormFamily; unseenOnly?: boolean; limit?: number } = {}): Promise<FilingEvent[]> {
  const where = [source ? "source = ?" : "", family ? FORM_FAMILIES[family] : "", unseenOnly ? "seen = 0" : ""]
    .filter(Boolean)
    .join(" AND ");
  const sql = `SELECT * FROM filing_events ${where ? `WHERE ${where}` : ""} ORDER BY filing_date DESC, detected_at DESC LIMIT ?`;
  const args: InValue[] = source ? [source, limit] : [limit];
  return (await all(sql, args)).map(toFilingEvent);
}

export async function getFilingEventsByIds(ids: string[]): Promise<FilingEvent[]> {
  if (ids.length === 0) return [];
  const rows = await all(
    `SELECT * FROM filing_events WHERE id IN (${ids.map(() => "?").join(",")}) ORDER BY form, filing_date DESC`,
    ids,
  );
  return rows.map(toFilingEvent);
}

/** Unseen counts per notification family (other forms, e.g. pipeline 8-Ks, aren't shown on that page). */
export async function countUnseenFilingEvents(): Promise<Record<FormFamily, number> & { total: number }> {
  const count = async (cond: string) =>
    Number((await one(`SELECT COUNT(*) AS n FROM filing_events WHERE seen = 0 AND ${cond}`))?.n ?? 0);
  const out = {
    "S-3": await count(FORM_FAMILIES["S-3"]),
    "F-3": await count(FORM_FAMILIES["F-3"]),
    "424B5": await count(FORM_FAMILIES["424B5"]),
  };
  return { ...out, total: out["S-3"] + out["F-3"] + out["424B5"] };
}

/** Events detected in the last day that haven't been emailed yet, oldest first. */
export async function listUnemailedFilingEvents(includeDiscovery: boolean): Promise<FilingEvent[]> {
  const cutoff = new Date(Date.now() - 86_400_000).toISOString();
  const sql = `SELECT * FROM filing_events WHERE emailed = 0 AND detected_at >= ? ${
    includeDiscovery ? "" : "AND source = 'prospect'"
  } ORDER BY detected_at, rowid`;
  return (await all(sql, [cutoff])).map(toFilingEvent);
}

export async function markFilingEventsEmailed(ids: string[]): Promise<void> {
  await batch(ids.map((id) => ({ sql: "UPDATE filing_events SET emailed = 1 WHERE id = ?", args: [id] })));
}

export async function markFilingEventsSeen(ids?: string[]): Promise<void> {
  if (!ids) {
    await run("UPDATE filing_events SET seen = 1 WHERE seen = 0");
    return;
  }
  await batch(ids.map((id) => ({ sql: "UPDATE filing_events SET seen = 1 WHERE id = ?", args: [id] })));
}

// ---------- reports ----------

function toReportSummary(r: Row): ReportSummary {
  return {
    id: String(r.id),
    ticker: String(r.ticker),
    cik: String(r.cik),
    companyName: String(r.company_name),
    createdAt: String(r.created_at),
    model: String(r.model),
    usage: { inputTokens: Number(r.input_tokens), outputTokens: Number(r.output_tokens) },
  };
}

export async function insertReport(r: Report): Promise<void> {
  await run(
    `INSERT INTO reports (id, ticker, cik, company_name, created_at, model, input_tokens, output_tokens, data)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [r.id, r.ticker, r.cik, r.companyName, r.createdAt, r.model, r.usage.inputTokens, r.usage.outputTokens, JSON.stringify(r.data)],
  );
}

export async function listReports(): Promise<ReportSummary[]> {
  const rows = await all(
    "SELECT id, ticker, cik, company_name, created_at, model, input_tokens, output_tokens FROM reports ORDER BY created_at DESC",
  );
  return rows.map(toReportSummary);
}

export async function getReport(id: string): Promise<Report | null> {
  const row = await one("SELECT * FROM reports WHERE id = ?", [id]);
  return row ? { ...toReportSummary(row), data: parseJson<ReportData>(row.data, {} as ReportData) } : null;
}

export async function updateReportData(id: string, data: ReportData): Promise<void> {
  await run("UPDATE reports SET data = ? WHERE id = ?", [JSON.stringify(data), id]);
}

export async function deleteReport(id: string): Promise<boolean> {
  return (await run("DELETE FROM reports WHERE id = ?", [id])) > 0;
}

// ---------- company stats cache (runway shown on the notifications list) ----------

export interface StoredCompanyStats {
  cik: string;
  runwayMonths: number | null;
  cashFlowPositive: boolean;
  updatedAt: string;
}

export async function getCompanyStatsRows(ciks: string[]): Promise<Map<string, StoredCompanyStats>> {
  const out = new Map<string, StoredCompanyStats>();
  if (ciks.length === 0) return out;
  const rows = await all(`SELECT * FROM company_stats WHERE cik IN (${ciks.map(() => "?").join(",")})`, ciks);
  for (const r of rows) {
    out.set(String(r.cik), {
      cik: String(r.cik),
      runwayMonths: (r.runway_months as number | null) ?? null,
      cashFlowPositive: Number(r.cash_flow_positive) === 1,
      updatedAt: String(r.updated_at),
    });
  }
  return out;
}

export async function upsertCompanyStats(s: Omit<StoredCompanyStats, "updatedAt">): Promise<void> {
  await run(
    `INSERT INTO company_stats (cik, runway_months, cash_flow_positive, updated_at) VALUES (?, ?, ?, ?)
     ON CONFLICT(cik) DO UPDATE SET runway_months = excluded.runway_months,
       cash_flow_positive = excluded.cash_flow_positive, updated_at = excluded.updated_at`,
    [s.cik, s.runwayMonths, s.cashFlowPositive ? 1 : 0, new Date().toISOString()],
  );
}

// ---------- contacts ----------

function toContact(r: Row): Contact {
  return {
    id: String(r.id),
    ticker: String(r.ticker),
    name: String(r.name),
    title: (r.title as string | null) ?? null,
    email: (r.email as string | null) ?? null,
    phone: (r.phone as string | null) ?? null,
    linkedinUrl: (r.linkedin_url as string | null) ?? null,
    notes: String(r.notes ?? ""),
    createdAt: String(r.created_at),
    updatedAt: String(r.updated_at),
  };
}

export type ContactFields = Pick<Contact, "name" | "title" | "email" | "phone" | "linkedinUrl" | "notes">;

export async function listContacts(ticker: string): Promise<Contact[]> {
  return (await all("SELECT * FROM contacts WHERE ticker = ? ORDER BY created_at", [ticker])).map(toContact);
}

export async function getContact(id: string): Promise<Contact | null> {
  const r = await one("SELECT * FROM contacts WHERE id = ?", [id]);
  return r ? toContact(r) : null;
}

export async function insertContact(ticker: string, f: ContactFields): Promise<Contact> {
  const id = newId();
  const now = new Date().toISOString();
  await run(
    `INSERT INTO contacts (id, ticker, name, title, email, phone, linkedin_url, notes, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [id, ticker, f.name, f.title, f.email, f.phone, f.linkedinUrl, f.notes, now, now],
  );
  return (await getContact(id))!;
}

export async function updateContact(id: string, f: ContactFields): Promise<Contact | null> {
  await run(
    "UPDATE contacts SET name = ?, title = ?, email = ?, phone = ?, linkedin_url = ?, notes = ?, updated_at = ? WHERE id = ?",
    [f.name, f.title, f.email, f.phone, f.linkedinUrl, f.notes, new Date().toISOString(), id],
  );
  return getContact(id);
}

export async function deleteContact(id: string): Promise<boolean> {
  return (await run("DELETE FROM contacts WHERE id = ?", [id])) > 0;
}

// ---------- trigger signals ----------

/** Companies worth watching for trigger events: the pipeline first, then recent S-3 / F-3 / 424B5 filers. */
export async function signalUniverse(limit = 250): Promise<{ cik: string; ticker: string | null; name: string }[]> {
  const out = new Map<string, { cik: string; ticker: string | null; name: string }>();
  for (const p of await all("SELECT cik, ticker, name FROM prospects WHERE cik IS NOT NULL")) {
    out.set(String(p.cik), { cik: String(p.cik), ticker: String(p.ticker), name: String(p.name) });
  }
  const since = new Date(Date.now() - 90 * 86_400_000).toISOString().slice(0, 10);
  const rows = await all(
    `SELECT cik, MAX(ticker) AS ticker, MAX(company_name) AS name, MAX(filing_date) AS d FROM filing_events
     WHERE (form LIKE 'S-3%' OR form LIKE 'F-3%' OR form = '424B5') AND filing_date >= ? AND cik != ''
     GROUP BY cik ORDER BY d DESC LIMIT ?`,
    [since, limit],
  );
  for (const r of rows) {
    if (out.size >= limit) break;
    if (!out.has(String(r.cik))) out.set(String(r.cik), { cik: String(r.cik), ticker: (r.ticker as string | null) ?? null, name: String(r.name) });
  }
  return [...out.values()];
}

export async function getSignalRows(ciks: string[]): Promise<Map<string, CompanySignals>> {
  const out = new Map<string, CompanySignals>();
  for (let i = 0; i < ciks.length; i += 200) {
    const chunk = ciks.slice(i, i + 200);
    const rows = await all(`SELECT * FROM company_signals WHERE cik IN (${chunk.map(() => "?").join(",")})`, chunk);
    for (const r of rows) {
      const data = parseJson<CompanySignals | null>(r.data, null);
      if (data) out.set(String(r.cik), { ...data, updatedAt: String(r.updated_at) });
    }
  }
  return out;
}

export async function upsertSignalRow(s: Omit<CompanySignals, "updatedAt">): Promise<void> {
  await run(
    `INSERT INTO company_signals (cik, ticker, company_name, periodic_accession, data, updated_at) VALUES (?, ?, ?, ?, ?, ?)
     ON CONFLICT(cik) DO UPDATE SET ticker = excluded.ticker, company_name = excluded.company_name,
       periodic_accession = excluded.periodic_accession, data = excluded.data, updated_at = excluded.updated_at`,
    [s.cik, s.ticker, s.companyName, s.periodic?.accession ?? null, JSON.stringify(s), new Date().toISOString()],
  );
}

/**
 * Keeps the "new signal" list in step with what is active right now.
 * `active` is every (cik, kind) that currently has a trigger. New ones are recorded as unseen; ones that
 * stopped being active are forgotten, so they notify again if they come back. The very first run records
 * everything as already seen so the badge doesn't start with a flood.
 * Returns the unseen (cik|kind) keys.
 */
export async function syncSignalAlerts(active: { cik: string; kind: string }[]): Promise<Set<string>> {
  const existing = await all("SELECT cik, kind, seen FROM signal_alerts");
  const firstRun = existing.length === 0;
  const have = new Set(existing.map((r) => `${r.cik}|${r.kind}`));
  const now = new Date().toISOString();
  const activeKeys = new Set(active.map((a) => `${a.cik}|${a.kind}`));
  const stmts: { sql: string; args?: InValue[] }[] = [];
  for (const a of active) {
    if (!have.has(`${a.cik}|${a.kind}`)) {
      stmts.push({ sql: "INSERT OR IGNORE INTO signal_alerts (cik, kind, first_seen_at, seen) VALUES (?, ?, ?, ?)", args: [a.cik, a.kind, now, firstRun ? 1 : 0] });
    }
  }
  for (const r of existing) {
    if (!activeKeys.has(`${r.cik}|${r.kind}`)) stmts.push({ sql: "DELETE FROM signal_alerts WHERE cik = ? AND kind = ?", args: [String(r.cik), String(r.kind)] });
  }
  await batch(stmts);
  const unseen = await all("SELECT cik, kind FROM signal_alerts WHERE seen = 0");
  return new Set(unseen.map((r) => `${r.cik}|${r.kind}`));
}

export async function markSignalAlertsSeen(): Promise<void> {
  await run("UPDATE signal_alerts SET seen = 1 WHERE seen = 0");
}

// ---------- Upload & Enrich lists ----------

export interface EnrichListRecord {
  id: string;
  name: string;
  fileName: string;
  kind: "ticker" | "name" | "cik";
  column: number;
  headers: string[];
  createdAt: string;
}

/** "List 1", "List 2"…: one more than the highest numbered list name in use, so deleting a list never reuses a number. */
async function nextListName(): Promise<string> {
  const names = (await all("SELECT name FROM enrich_lists")).map((r) => String(r.name));
  const highest = names.reduce((max, n) => Math.max(max, Number(n.match(/^List (\d+)$/)?.[1] ?? 0)), 0);
  return `List ${highest + 1}`;
}

export async function createEnrichList(input: {
  name?: string;
  fileName: string;
  kind: "ticker" | "name" | "cik";
  column: number;
  headers: string[];
  rows: unknown[][];
}): Promise<string> {
  const id = newId();
  const now = new Date().toISOString();
  await run("INSERT INTO enrich_lists (id, name, file_name, kind, col, headers, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)", [
    id,
    input.name?.trim() || (await nextListName()),
    input.fileName,
    input.kind,
    input.column,
    JSON.stringify(input.headers),
    now,
  ]);
  const rows = input.rows.map((r, i) => ({
    sql: "INSERT INTO enrich_rows (list_id, idx, orig) VALUES (?, ?, ?)",
    args: [id, i, JSON.stringify(r.map((c) => (c instanceof Date ? c.toISOString().slice(0, 10) : c)))] as InValue[],
  }));
  for (let i = 0; i < rows.length; i += 200) await batch(rows.slice(i, i + 200));
  return id;
}

export async function listEnrichLists(): Promise<EnrichListSummary[]> {
  const rows = await all(
    `SELECT l.id, l.name, l.file_name, l.created_at, l.refreshed_at,
            COUNT(r.idx) AS total,
            COALESCE(SUM(CASE WHEN r.status <> 'pending' THEN 1 ELSE 0 END), 0) AS done,
            COALESCE(SUM(CASE WHEN r.data IS NOT NULL THEN 1 ELSE 0 END), 0) AS matched
       FROM enrich_lists l LEFT JOIN enrich_rows r ON r.list_id = l.id
      GROUP BY l.id ORDER BY l.created_at DESC`,
  );
  return rows.map((r) => ({
    id: String(r.id),
    name: String(r.name),
    fileName: String(r.file_name),
    createdAt: String(r.created_at),
    refreshedAt: (r.refreshed_at as string | null) ?? null,
    total: Number(r.total),
    done: Number(r.done),
    matched: Number(r.matched),
  }));
}

export async function getEnrichList(id: string): Promise<EnrichListRecord | null> {
  const r = await one("SELECT * FROM enrich_lists WHERE id = ?", [id]);
  if (!r) return null;
  return {
    id: String(r.id),
    name: String(r.name),
    fileName: String(r.file_name),
    kind: r.kind as EnrichListRecord["kind"],
    column: Number(r.col),
    headers: parseJson<string[]>(r.headers, []),
    createdAt: String(r.created_at),
  };
}

/** Every row of a list, in upload order. `orig` is the uploaded row (used for the Excel download). */
export async function getEnrichRows(listId: string, column: number): Promise<(EnrichRowView & { orig: unknown[] })[]> {
  const rows = await all("SELECT idx, orig, status, miss, data FROM enrich_rows WHERE list_id = ? ORDER BY idx", [listId]);
  return rows.map((r) => {
    const orig = parseJson<unknown[]>(r.orig, []);
    return {
      idx: Number(r.idx),
      orig,
      value: String(orig[column] ?? ""),
      status: r.status as EnrichRowView["status"],
      miss: (r.miss as string | null) ?? null,
      data: parseJson<EnrichedCompany | null>(r.data, null),
    };
  });
}

export async function pendingEnrichRows(listId: string, limit: number): Promise<{ idx: number; orig: unknown[] }[]> {
  const rows = await all("SELECT idx, orig FROM enrich_rows WHERE list_id = ? AND status = 'pending' ORDER BY idx LIMIT ?", [listId, limit]);
  return rows.map((r) => ({ idx: Number(r.idx), orig: parseJson<unknown[]>(r.orig, []) }));
}

export async function countPendingEnrichRows(listId: string): Promise<number> {
  return Number((await one("SELECT COUNT(*) AS n FROM enrich_rows WHERE list_id = ? AND status = 'pending'", [listId]))?.n ?? 0);
}

export async function saveEnrichRows(
  listId: string,
  results: { idx: number; status: "done" | "error"; miss: string | null; data: EnrichedCompany | null }[],
): Promise<void> {
  await batch(
    results.map((r) => ({
      sql: "UPDATE enrich_rows SET status = ?, miss = ?, data = COALESCE(?, data) WHERE list_id = ? AND idx = ?",
      args: [r.status, r.miss, r.data ? JSON.stringify(r.data) : null, listId, r.idx],
    })),
  );
}

/** Queues every row to be looked up again (the old values stay visible until each row is replaced). */
export async function resetEnrichList(id: string): Promise<void> {
  await batch([
    { sql: "UPDATE enrich_rows SET status = 'pending' WHERE list_id = ?", args: [id] },
    { sql: "UPDATE enrich_lists SET refreshed_at = ? WHERE id = ?", args: [new Date().toISOString(), id] },
  ]);
}

export async function renameEnrichList(id: string, name: string): Promise<boolean> {
  return (await run("UPDATE enrich_lists SET name = ? WHERE id = ?", [name.trim(), id])) > 0;
}

export async function deleteEnrichList(id: string): Promise<boolean> {
  await run("DELETE FROM enrich_rows WHERE list_id = ?", [id]);
  return (await run("DELETE FROM enrich_lists WHERE id = ?", [id])) > 0;
}

// ---------- compliance review ----------

const toComment = (r: Row): ComplianceComment => ({
  id: String(r.id),
  itemId: String(r.item_id),
  ticker: (r.ticker as string | null) ?? null,
  author: String(r.author),
  text: String(r.text),
  createdAt: String(r.created_at),
});

const toCompliance = (r: Row, comments: ComplianceComment[] = []): ComplianceItem => ({
  id: String(r.id),
  title: String(r.title),
  ticker: (r.ticker as string | null) ?? null,
  reportId: (r.report_id as string | null) ?? null,
  fileName: String(r.file_name),
  size: Number(r.size),
  status: r.status as ComplianceStatus,
  notes: String(r.notes ?? ""),
  history: parseJson<{ at: string; text: string }[]>(r.history, []),
  comments,
  createdAt: String(r.created_at),
  updatedAt: String(r.updated_at),
  decidedAt: (r.decided_at as string | null) ?? null,
});

const COMPLIANCE_COLUMNS = "id, title, ticker, report_id, file_name, size, status, notes, history, created_at, updated_at, decided_at";

export async function listComplianceItems(): Promise<ComplianceItem[]> {
  const comments = new Map<string, ComplianceComment[]>();
  for (const c of (await all("SELECT * FROM compliance_comments ORDER BY created_at")).map(toComment)) {
    comments.set(c.itemId, [...(comments.get(c.itemId) ?? []), c]);
  }
  return (await all(`SELECT ${COMPLIANCE_COLUMNS} FROM compliance_items ORDER BY created_at DESC`)).map((r) => toCompliance(r, comments.get(String(r.id)) ?? []));
}

export async function getComplianceItem(id: string): Promise<ComplianceItem | null> {
  const row = await one(`SELECT ${COMPLIANCE_COLUMNS} FROM compliance_items WHERE id = ?`, [id]);
  if (!row) return null;
  return toCompliance(row, (await all("SELECT * FROM compliance_comments WHERE item_id = ? ORDER BY created_at", [id])).map(toComment));
}

export async function addComplianceComment(itemId: string, author: string, text: string): Promise<ComplianceComment | null> {
  const item = await one("SELECT ticker FROM compliance_items WHERE id = ?", [itemId]);
  if (!item) return null;
  const id = newId();
  await run("INSERT INTO compliance_comments (id, item_id, ticker, author, text, created_at) VALUES (?, ?, ?, ?, ?, ?)", [
    id,
    itemId,
    (item.ticker as string | null) ?? null,
    author,
    text,
    new Date().toISOString(),
  ]);
  return toComment((await one("SELECT * FROM compliance_comments WHERE id = ?", [id]))!);
}

export async function deleteComplianceComment(itemId: string, id: string): Promise<boolean> {
  return (await run("DELETE FROM compliance_comments WHERE id = ? AND item_id = ?", [id, itemId])) > 0;
}

export async function getComplianceFile(id: string): Promise<{ fileName: string; mime: string; bytes: Uint8Array } | null> {
  const row = await one("SELECT file_name, mime, file FROM compliance_items WHERE id = ?", [id]);
  if (!row) return null;
  const f = row.file;
  const bytes = f instanceof ArrayBuffer ? new Uint8Array(f) : ArrayBuffer.isView(f) ? new Uint8Array(f.buffer, f.byteOffset, f.byteLength) : new Uint8Array();
  return { fileName: String(row.file_name), mime: String(row.mime), bytes };
}

export async function insertComplianceItem(i: {
  title: string;
  ticker: string | null;
  reportId: string | null;
  fileName: string;
  mime: string;
  bytes: Uint8Array;
  note: string;
}): Promise<ComplianceItem> {
  const id = newId();
  const now = new Date().toISOString();
  const history = [{ at: now, text: i.note ? `Submitted for review: ${i.note}` : "Submitted for review" }];
  const buf = i.bytes.buffer.slice(i.bytes.byteOffset, i.bytes.byteOffset + i.bytes.byteLength) as ArrayBuffer;
  await run(
    `INSERT INTO compliance_items (id, title, ticker, report_id, file_name, mime, size, file, status, notes, history, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'in_review', '', ?, ?, ?)`,
    [id, i.title, i.ticker, i.reportId, i.fileName, i.mime, i.bytes.byteLength, buf, JSON.stringify(history), now, now],
  );
  return (await getComplianceItem(id))!;
}

export async function updateComplianceItem(
  id: string,
  fields: { status?: ComplianceStatus; notes?: string; title?: string },
  historyText?: string,
): Promise<ComplianceItem | null> {
  const cur = await getComplianceItem(id);
  if (!cur) return null;
  const now = new Date().toISOString();
  const history = historyText ? [{ at: now, text: historyText }, ...cur.history] : cur.history;
  const statusChanged = fields.status !== undefined && fields.status !== cur.status;
  await run(
    "UPDATE compliance_items SET title = ?, notes = ?, status = ?, history = ?, updated_at = ?, decided_at = ? WHERE id = ?",
    [
      fields.title ?? cur.title,
      fields.notes ?? cur.notes,
      fields.status ?? cur.status,
      JSON.stringify(history),
      now,
      statusChanged ? (fields.status === "in_review" ? null : now) : cur.decidedAt,
      id,
    ],
  );
  return getComplianceItem(id);
}

export async function deleteComplianceItem(id: string): Promise<boolean> {
  await run("DELETE FROM compliance_comments WHERE item_id = ?", [id]);
  return (await run("DELETE FROM compliance_items WHERE id = ?", [id])) > 0;
}
