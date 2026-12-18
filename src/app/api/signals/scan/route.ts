import { handle } from "@/lib/server/http";
import { scanSignals } from "@/lib/server/signals";

export const maxDuration = 60;

// POST /api/signals/scan  → reads the filings of the next couple of companies; { pending } says how many remain
export function POST() {
  return handle(async () => Response.json(await scanSignals()));
}
