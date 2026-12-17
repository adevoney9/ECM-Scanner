import { NextResponse, type NextRequest } from "next/server";
import { appPassword, safeEqual, SESSION_COOKIE, sessionToken } from "@/lib/server/auth";

// Everything except the login page, the login endpoint and static files requires the password.
export function proxy(req: NextRequest) {
  const { pathname } = req.nextUrl;
  if (pathname === "/login" || pathname === "/api/login") return NextResponse.next();

  const password = appPassword();
  if (!password) {
    // No password configured: open on a developer machine, locked everywhere else.
    if (process.env.NODE_ENV !== "production") return NextResponse.next();
    return new NextResponse("APP_PASSWORD is not set on the server, so the app is locked.", { status: 503 });
  }

  const cookie = req.cookies.get(SESSION_COOKIE)?.value ?? "";
  if (safeEqual(cookie, sessionToken(password))) return NextResponse.next();

  if (pathname.startsWith("/api/")) return Response.json({ error: "Not signed in." }, { status: 401 });
  return NextResponse.redirect(new URL("/login", req.url));
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico|ac-sunshine-logo.png).*)"],
};
