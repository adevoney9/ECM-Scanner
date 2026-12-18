import { handle } from "@/lib/server/http";
import { listSignals } from "@/lib/server/signals";

// GET /api/signals  → companies with an active trigger event (effective unused shelf, nearly-used ATM, going concern, price jump)
export function GET() {
  return handle(async () => Response.json(await listSignals()));
}
