import type { NextRequest } from "next/server";
import { z } from "zod";
import { countUnseenFilingEvents, FORM_FAMILIES, listFilingEvents, markFilingEventsSeen, type FormFamily } from "@/lib/server/db";
import { handle } from "@/lib/server/http";

// GET /api/filings/events?form=S-3|F-3|424B5&source=prospect|discovery&unseen=1&limit=100  → { events, unseen }
export function GET(req: NextRequest) {
  return handle(async () => {
    const q = req.nextUrl.searchParams;
    const source = q.get("source");
    const family = q.get("form");
    const events = await listFilingEvents({
      family: family && family in FORM_FAMILIES ? (family as FormFamily) : undefined,
      source: source === "prospect" || source === "discovery" ? source : undefined,
      unseenOnly: q.get("unseen") === "1",
      limit: Math.min(Number(q.get("limit") ?? 100) || 100, 500),
    });
    return Response.json({ events, unseen: await countUnseenFilingEvents() });
  });
}

const SeenBody = z.object({ ids: z.array(z.string()).max(500).optional() });

// POST /api/filings/events  { ids?: string[] }  → mark events seen (all when ids omitted)
export function POST(req: Request) {
  return handle(async () => {
    const body = SeenBody.parse(await req.json().catch(() => ({})));
    await markFilingEventsSeen(body.ids);
    return Response.json({ unseen: await countUnseenFilingEvents() });
  });
}
