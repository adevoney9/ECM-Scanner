import { sendTestEmail } from "@/lib/server/email";
import { handle } from "@/lib/server/http";

// POST /api/filings/test-email  → send a test message using the SMTP settings in .env
export function POST() {
  return handle(async () => {
    await sendTestEmail();
    return Response.json({ ok: true });
  });
}
