import { markSignalAlertsSeen } from "@/lib/server/db";
import { handle } from "@/lib/server/http";
import { clearSignalsCache } from "@/lib/server/signals";

// POST /api/signals/seen  → the Signals page was opened: clear the sidebar badge
export function POST() {
  return handle(async () => {
    await markSignalAlertsSeen();
    clearSignalsCache();
    return Response.json({ ok: true });
  });
}
