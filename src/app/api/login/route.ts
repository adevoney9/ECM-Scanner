import { z } from "zod";
import { appPassword, safeEqual, SESSION_COOKIE, SESSION_DAYS, sessionToken } from "@/lib/server/auth";

const Body = z.object({ password: z.string().max(200) });

// POST /api/login { password }  → sets the session cookie
export async function POST(req: Request) {
  const expected = appPassword();
  if (!expected) return Response.json({ error: "APP_PASSWORD is not set on the server." }, { status: 503 });
  const parsed = Body.safeParse(await req.json().catch(() => null));
  // A short pause on every attempt slows down guessing.
  await new Promise((r) => setTimeout(r, 700));
  if (!parsed.success || !safeEqual(parsed.data.password, expected)) {
    return Response.json({ error: "Wrong password." }, { status: 401 });
  }
  const secure = process.env.NODE_ENV === "production" ? "; Secure" : "";
  return new Response(JSON.stringify({ ok: true }), {
    headers: {
      "Content-Type": "application/json",
      "Set-Cookie": `${SESSION_COOKIE}=${sessionToken(expected)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${SESSION_DAYS * 86400}${secure}`,
    },
  });
}

// DELETE /api/login  → signs out
export function DELETE() {
  return new Response(JSON.stringify({ ok: true }), {
    headers: { "Content-Type": "application/json", "Set-Cookie": `${SESSION_COOKIE}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0` },
  });
}
