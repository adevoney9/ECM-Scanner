import { buildEnrichWorkbook } from "@/lib/server/enrich-lists";
import { handle } from "@/lib/server/http";

// GET /api/enrich/lists/:id/export  → the list as an Excel file (only built when asked for)
export function GET(_req: Request, ctx: RouteContext<"/api/enrich/lists/[id]/export">) {
  return handle(async () => {
    const { buffer, fileName } = await buildEnrichWorkbook((await ctx.params).id);
    return new Response(buffer, {
      headers: {
        "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        "Content-Disposition": `attachment; filename="${fileName}"`,
      },
    });
  });
}
