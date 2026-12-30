import { getComplianceFile } from "@/lib/server/db";
import { handle, UserFacingError } from "@/lib/server/http";

// GET /api/compliance/:id/file  → the file exactly as it was submitted
export function GET(req: Request, ctx: RouteContext<"/api/compliance/[id]/file">) {
  return handle(async () => {
    const f = await getComplianceFile((await ctx.params).id);
    if (!f) throw new UserFacingError("Not found.", 404);
    // ?inline=1 shows a PDF in the browser instead of downloading it
    const inline = new URL(req.url).searchParams.get("inline") === "1" && f.mime === "application/pdf";
    return new Response(new Uint8Array(f.bytes), {
      headers: { "Content-Type": f.mime, "Content-Disposition": `${inline ? "inline" : "attachment"}; filename="${f.fileName.replace(/"/g, "")}"` },
    });
  });
}
