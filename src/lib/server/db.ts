import { existsSync, mkdirSync, readFileSync, renameSync } from "node:fs";
import path from "node:path";
import { DatabaseSync, type SQLInputValue } from "node:sqlite";
import type { AnalysisResult } from "@/lib/analysis-schema";
import type { ActivityEntry, FilingAnalysis, MarketSnapshot, Priority, Prospect, StageId } from "@/lib/types";
import { UserFacingError } from "./http";

/**
 * Local SQLite database, using Node's built-in `node:sqlite` (no native build step).
 * Default location: ./data/ecm.db. Set ECM_DB_PATH in .env.local to keep it elsewhere,
 * e.g. outside a OneDrive/Dropbox folder, since sync clients can interfere with SQLite's lock files.
 *
 * node:sqlite is synchronous, so each exported function runs to completion without
 * interleaving with other requests; `transaction()` groups several writes atomically.
 */

const DB_PATH = process.env.ECM_DB_PATH?.trim() || path.join(process.cwd(), "data", "ecm.db");
const LEGACY_JSON_PATH = path.join(process.cwd(), "data", "db.json");

// ---------- schema & migrations ----------

/** Append new migrations to the end; never edit one that has shipped. PRAGMA user_version tracks progress. */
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
];

function migrate(db: DatabaseSync): void {
  const { user_version: version } = db.prepare("PRAGMA user_version").get() as { user_version: number };
  for (let v = version; v < MIGRATIONS.length; v++) {
    transactionOn(db, () => {
      db.exec(MIGRATIONS[v]);
      db.exec(`PRAGMA user_version = ${v + 1}`);
    });
  }
}

function open(): DatabaseSync {
  mkdirSync(path.dirname(DB_PATH), { recursive: true });
  const db = new DatabaseSync(DB_PATH);
  db.exec("PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000;");
  migrate(db);
  importLegacyJson(db);
  return db;
}

// One connection per server process, kept across dev hot reloads.
const g = globalThis as unknown as { __ecmDb?: DatabaseSync };
function db(): DatabaseSync {
  return (g.__ecmDb ??= open());
}

function transactionOn<T>(conn: DatabaseSync, fn: () => T): T {
  if (conn.isTransaction) return fn(); // already inside one: join it
  conn.exec("BEGIN IMMEDIATE");
  try {
    const result = fn();
    conn.exec("COMMIT");
    return result;
  } catch (error) {
    conn.exec("ROLLBACK");
    throw error;
  }
}

/** Run several reads/writes atomically. */
export function transaction<T>(fn: () => T): T {
  return transactionOn(db(), fn);
}

export const newId = (): string => crypto.randomUUID();

// ---------- row mapping ----------

type Row = Record<string, unknown>;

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

function activityFor(prospectId: string): ActivityEntry[] {
  return (db().prepare(`SELECT * FROM activity WHERE prospect_id = ? ${ACTIVITY_ORDER}`).all(prospectId) as Row[]).map(
    toActivity,
  );
}

// ---------- prospects ----------

export function listProspects(): Prospect[] {
  const rows = db().prepare("SELECT * FROM prospects ORDER BY created_at").all() as Row[];
  const byProspect = new Map<string, ActivityEntry[]>();
  for (const a of db().prepare(`SELECT * FROM activity ${ACTIVITY_ORDER}`).all() as Row[]) {
    const list = byProspect.get(String(a.prospect_id)) ?? [];
    list.push(toActivity(a));
    byProspect.set(String(a.prospect_id), list);
  }
  return rows.map((r) => toProspect(r, byProspect.get(String(r.id)) ?? []));
}

export function getProspect(id: string): Prospect | null {
  const row = db().prepare("SELECT * FROM prospects WHERE id = ?").get(id) as Row | undefined;
  return row ? toProspect(row, activityFor(id)) : null;
}

export function findProspect(ticker: string, cik: string | null): Prospect | null {
  const row = db()
    .prepare("SELECT * FROM prospects WHERE ticker = ? OR (? IS NOT NULL AND cik = ?) LIMIT 1")
    .get(ticker, cik, cik) as Row | undefined;
  return row ? toProspect(row, activityFor(String(row.id))) : null;
}

export function insertProspect(p: Prospect): Prospect {
  return transaction(() => {
    if (db().prepare("SELECT 1 FROM prospects WHERE ticker = ?").get(p.ticker)) {
      throw new UserFacingError(`${p.ticker} is already in the pipeline.`, 409);
    }
    db()
      .prepare(
        `INSERT INTO prospects (id, ticker, name, cik, stage, priority, target_raise_usd, tags, notes, snapshot,
                                created_at, updated_at, stage_changed_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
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
      );
    for (const a of [...p.activity].reverse()) addActivity(p.id, a);
    return getProspect(p.id)!;
  });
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
};

export function updateProspect(id: string, fields: ProspectFields): void {
  const entries = Object.entries(fields).filter(([, v]) => v !== undefined) as [keyof ProspectFields, unknown][];
  if (entries.length === 0) return;
  const sets = entries.map(([k]) => `${COLUMN[k]} = ?`).join(", ");
  const values = entries.map(([k, v]) =>
    k === "tags" || k === "snapshot" ? (v == null ? null : JSON.stringify(v)) : v,
  ) as SQLInputValue[];
  db().prepare(`UPDATE prospects SET ${sets} WHERE id = ?`).run(...values, id);
}

export function deleteProspect(id: string): boolean {
  // Activity rows go with it (ON DELETE CASCADE).
  return Number(db().prepare("DELETE FROM prospects WHERE id = ?").run(id).changes) > 0;
}

export function addActivity(prospectId: string, entry: Omit<ActivityEntry, "id"> & { id?: string }): void {
  db()
    .prepare("INSERT INTO activity (id, prospect_id, at, kind, text) VALUES (?, ?, ?, ?, ?)")
    .run(entry.id ?? newId(), prospectId, entry.at, entry.kind, entry.text);
}

// ---------- analyses ----------

export function listAnalyses({ cik, limit = 100 }: { cik?: string | null; limit?: number } = {}): FilingAnalysis[] {
  const rows = cik
    ? db().prepare("SELECT * FROM analyses WHERE cik = ? ORDER BY created_at DESC LIMIT ?").all(cik, limit)
    : db().prepare("SELECT * FROM analyses ORDER BY created_at DESC LIMIT ?").all(limit);
  return (rows as Row[]).map(toAnalysis);
}

export function insertAnalysis(a: FilingAnalysis): void {
  db()
    .prepare(
      `INSERT INTO analyses (id, cik, ticker, company_name, accession, form, filing_date, url, model, created_at,
                             result, input_tokens, output_tokens)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(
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
    );
}

// ---------- one-time import from the earlier JSON store ----------

function importLegacyJson(conn: DatabaseSync): void {
  if (!existsSync(LEGACY_JSON_PATH)) return;
  const { n } = conn.prepare("SELECT COUNT(*) AS n FROM prospects").get() as { n: number };
  const { m } = conn.prepare("SELECT COUNT(*) AS m FROM analyses").get() as { m: number };
  if (n > 0 || m > 0) return; // never merge into a database that already has data

  const legacy = JSON.parse(readFileSync(LEGACY_JSON_PATH, "utf8")) as {
    prospects?: Prospect[];
    analyses?: FilingAnalysis[];
  };
  g.__ecmDb = conn; // the helpers below use db()
  transactionOn(conn, () => {
    for (const p of legacy.prospects ?? []) insertProspect(p);
    for (const a of legacy.analyses ?? []) insertAnalysis(a);
  });
  renameSync(LEGACY_JSON_PATH, `${LEGACY_JSON_PATH}.imported`);
  console.log(
    `[db] Imported ${legacy.prospects?.length ?? 0} prospects and ${legacy.analyses?.length ?? 0} analyses from data/db.json`,
  );
}
