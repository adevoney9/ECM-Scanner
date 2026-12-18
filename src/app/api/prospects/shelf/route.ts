import { listProspects } from "@/lib/server/db";
import { handle } from "@/lib/server/http";
import { refreshShelves } from "@/lib/server/shelf";

// POST /api/prospects/shelf  → looks up shelf sizes for a few pipeline companies that don't have one yet; { pending } says how many remain
export function POST() {
  return handle(async () => {
    const ciks = (await listProspects()).map((p) => p.cik).filter((c): c is string => !!c);
    return Response.json(await refreshShelves(ciks));
  });
}
