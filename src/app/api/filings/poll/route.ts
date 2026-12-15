import { pollFilings } from "@/lib/server/filing-monitor";
import { handle } from "@/lib/server/http";

// POST /api/filings/poll  → check EDGAR for new filings (pipeline companies + market-wide S-3 / F-3 / 424B5).
// Safe to call from a scheduler (Task Scheduler / cron): calls within a minute of each other share one run.
export function POST() {
  return handle(async () => Response.json(await pollFilings()));
}
