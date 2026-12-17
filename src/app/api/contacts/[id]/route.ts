import { ContactBody } from "@/lib/contact-schema";
import { deleteContact, updateContact } from "@/lib/server/db";
import { handle, UserFacingError } from "@/lib/server/http";

export function PATCH(req: Request, ctx: RouteContext<"/api/contacts/[id]">) {
  return handle(async () => {
    const { id } = await ctx.params;
    const { name, title, email, phone, linkedinUrl, notes } = ContactBody.parse(await req.json());
    const updated = await updateContact(id, { name, title, email, phone, linkedinUrl, notes });
    if (!updated) throw new UserFacingError("Contact not found.", 404);
    return Response.json(updated);
  });
}

export function DELETE(_req: Request, ctx: RouteContext<"/api/contacts/[id]">) {
  return handle(async () => {
    const { id } = await ctx.params;
    if (!(await deleteContact(id))) throw new UserFacingError("Contact not found.", 404);
    return Response.json({ ok: true });
  });
}
