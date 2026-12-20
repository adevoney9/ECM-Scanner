import { handle } from "@/lib/server/http";
import { refreshPipelineClass } from "@/lib/server/pipeline-class";

// POST /api/prospects/pipeline  → works out which pipeline (with / without 424B filings) a few companies belong in; { pending } says how many remain
export function POST() {
  return handle(async () => Response.json(await refreshPipelineClass()));
}
