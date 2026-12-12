# ECM Scanner

A local research and pipeline tool for sourcing companies that are likely to raise capital through **at-the-market (ATM) offerings**.

- **Dashboard**: market tiles (S&P 500, Nasdaq, Russell 2000, Nasdaq Biotech, VIX, 10Y), symbol search, price charts, key stats, Yahoo Finance news, and a pipeline overview.
- **Pipeline**: kanban board through the ATM flow (Sourced → Screening → Qualified → Outreach → In Discussions → Mandate Signed → Shelf & Docs → ATM Live, plus Passed). Drag cards between stages or use the arrows.
- **Company research** (`/companies/<TICKER>`): ATM-readiness metrics (public float, baby-shelf limit, cash, burn, runway, last S-3, 424B activity), the EDGAR filing list, notes and an activity log, and **AI filing analysis**.
- **Filing Search**: EDGAR full-text search with presets for new ATM prospectus supplements, S-3 shelves, going-concern 10-Qs, sales-agreement 8-Ks and ATM terminations.

It runs only on your own machine and has no login.

## Setup

Requires Node.js 24 or newer (for the built-in SQLite module).

```powershell
npm install
copy .env.example .env.local
```

Then edit `.env.local`:

| Variable | What it's for |
|---|---|
| `ANTHROPIC_API_KEY` | Claude API key, used to scan filings with Claude Haiku 5.5. Create one at https://platform.claude.com under Settings → API Keys. |
| `SEC_USER_AGENT` | The SEC requires every automated request to identify the requester, e.g. `ECM Scanner you@example.com`. Without it, EDGAR blocks requests. |
| `ECM_DB_PATH` (optional) | Where to keep the SQLite database. Defaults to `data/ecm.db`. |

Run it:

```powershell
npm run dev
```

Open http://localhost:3000. Restart `npm run dev` after editing `.env.local`.

Everything except AI analysis works without the Anthropic key.

## Data sources

| Source | Used for | Notes |
|---|---|---|
| [SEC EDGAR APIs](https://www.sec.gov/search-filings/edgar-application-programming-interfaces) | Ticker→CIK, filing index, XBRL financials, full-text search, filing documents | Free, no key. Requests are throttled to ~8/sec (SEC limit is 10). |
| [yahoo-finance2](https://github.com/gadicc/yahoo-finance2) | Quotes, charts, key stats, float, news | Unofficial Yahoo API. It can break or rate-limit without notice. |
| Claude Haiku 5.5 (`claude-haiku-5-5`) | Reading a filing and extracting liquidity, shelf/ATM status, financings, risks and an ATM-fit score | Via the official `@anthropic-ai/sdk` with structured outputs. Costs a few cents per filing at most. |

## Project layout

```
src/
  app/
    page.tsx                     Dashboard
    pipeline/page.tsx            Kanban pipeline
    companies/[ticker]/page.tsx  Company research
    filings/page.tsx             EDGAR full-text search
    api/
      market/{quote,chart,search,summary}   Yahoo Finance
      edgar/company/[ticker]                EDGAR profile + filings + XBRL metrics
      edgar/{lookup,search}                 Ticker autocomplete, full-text search
      analyze                               POST: scan a filing with Claude
      analyses                              Saved analyses
      prospects, prospects/[id], prospects/refresh   Pipeline CRUD
  components/   UI, grouped by page (dashboard, pipeline, company, filings) plus shared ui/charts
  lib/
    server/     Server-only modules: edgar.ts, yahoo.ts, claude.ts, db.ts (SQLite)
    analysis-schema.ts   The structured-output schema Claude fills in for each filing
    stages.ts            Pipeline stage definitions (edit to change the flow)
    types.ts             Shared types
data/ecm.db     SQLite database: your pipeline, activity log and saved analyses (created on first run, git-ignored)
```

## Notes

- **Storage** is SQLite via Node's built-in `node:sqlite` module, with nothing extra to install or compile. The database is one file (`data/ecm.db`, plus `-wal`/`-shm` files while the app runs). To back it up, stop the app and copy `ecm.db`. You can open it with any SQLite tool, e.g. [DB Browser for SQLite](https://sqlitebrowser.org/).
  - Tables: `prospects`, `activity` (each prospect's timeline; deleted with the prospect) and `analyses` (Claude's filing scans, full result stored as JSON).
  - Schema changes go in the `MIGRATIONS` list in `src/lib/server/db.ts`. They are applied automatically on startup and tracked with `PRAGMA user_version`.
  - If the project folder is synced by OneDrive or Dropbox, set `ECM_DB_PATH` to a folder outside it. Sync clients can lock SQLite's files mid-write.
- **Changing the pipeline stages:** edit `STAGES` in `src/lib/stages.ts` (and the `StageId` union in `types.ts`).
- **Tuning the AI analysis:** the prompt is in `src/lib/server/claude.ts`; the fields Claude returns are in `src/lib/analysis-schema.ts`.
- Filings longer than ~3.4M characters are rejected with a message rather than truncated, so an analysis never silently skips part of a document.
- Built on Next.js 16 with Cache Components enabled. Pages are thin server shells; data loads client-side from the API routes.
