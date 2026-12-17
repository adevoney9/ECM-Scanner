// One-time copy of your local database (data/ecm.db) into your Turso database.
// Usage:  node --env-file=.env scripts/copy-to-turso.mjs
// Needs TURSO_DATABASE_URL and TURSO_AUTH_TOKEN in .env. Safe to stop and run again: existing rows are skipped.
import path from "node:path";
import { createClient } from "@libsql/client";

const url = process.env.TURSO_DATABASE_URL?.trim();
if (!url) throw new Error("Set TURSO_DATABASE_URL (and TURSO_AUTH_TOKEN) in .env first.");
const localPath = process.env.ECM_DB_PATH?.trim() || path.join(process.cwd(), "data", "ecm.db");

const local = createClient({ url: `file:${localPath.replace(/\\/g, "/")}` });
const remote = createClient({ url, authToken: process.env.TURSO_AUTH_TOKEN?.trim() });

const objects = (await local.execute("SELECT type, name, sql FROM sqlite_master WHERE sql IS NOT NULL AND name NOT LIKE 'sqlite_%' AND name != '_meta'")).rows;
const tables = objects.filter((o) => o.type === "table").map((o) => String(o.name));
for (const o of objects.filter((x) => x.type === "table")) {
  await remote.execute(String(o.sql).replace(/^CREATE TABLE/i, "CREATE TABLE IF NOT EXISTS"));
}
for (const o of objects.filter((x) => x.type === "index")) {
  await remote.execute(String(o.sql).replace(/^CREATE (UNIQUE )?INDEX/i, "CREATE $1INDEX IF NOT EXISTS"));
}

// Tell the app the tables are already up to date so it doesn't try to create them again.
const version = Number((await local.execute("PRAGMA user_version")).rows[0][0]);
await remote.execute("CREATE TABLE IF NOT EXISTS _meta (id INTEGER PRIMARY KEY CHECK (id = 1), version INTEGER NOT NULL)");
await remote.execute({ sql: "INSERT OR REPLACE INTO _meta (id, version) VALUES (1, ?)", args: [version] });

// Parents before children.
const order = ["prospects", "activity", "analyses", "filing_events", "reports", "company_stats", "contacts"];
for (const t of [...order.filter((t) => tables.includes(t)), ...tables.filter((t) => !order.includes(t))]) {
  const res = await local.execute(`SELECT * FROM ${t}`);
  const cols = res.columns;
  const sql = `INSERT OR IGNORE INTO ${t} (${cols.join(", ")}) VALUES (${cols.map(() => "?").join(", ")})`;
  for (let i = 0; i < res.rows.length; i += 50) {
    await remote.batch(res.rows.slice(i, i + 50).map((r) => ({ sql, args: cols.map((_, j) => r[j]) })), "write");
  }
  console.log(`${t}: ${res.rows.length} rows`);
}
console.log(`Done. Copied to ${url}`);
