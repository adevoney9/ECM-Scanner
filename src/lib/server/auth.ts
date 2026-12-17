import { createHmac, timingSafeEqual } from "node:crypto";

export const SESSION_COOKIE = "ecm_session";
export const SESSION_DAYS = 30;

/** The shared password, from the APP_PASSWORD environment variable (never stored in the code). */
export const appPassword = () => process.env.APP_PASSWORD?.trim() || null;

/** A cookie value that proves the password was entered. Changing APP_PASSWORD invalidates every session. */
export function sessionToken(password: string): string {
  return createHmac("sha256", password).update("ecm-scanner-session-v1").digest("hex");
}

export function safeEqual(a: string, b: string): boolean {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}
