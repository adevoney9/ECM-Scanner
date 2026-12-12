import { unstable_rethrow } from "next/navigation";
import { connection } from "next/server";
import { ZodError } from "zod";

/** An error whose message is safe and useful to show in the UI. */
export class UserFacingError extends Error {
  constructor(
    message: string,
    public status = 400,
  ) {
    super(message);
  }
}

export function jsonError(error: unknown): Response {
  if (error instanceof UserFacingError) {
    return Response.json({ error: error.message }, { status: error.status });
  }
  if (error instanceof ZodError) {
    const issue = error.issues[0];
    return Response.json(
      { error: `Invalid request: ${issue?.path.join(".") || "body"} ${issue?.message ?? ""}`.trim() },
      { status: 400 },
    );
  }
  console.error(error);
  const message = error instanceof Error ? error.message : "Unexpected server error";
  return Response.json({ error: message }, { status: 500 });
}

/** Run a route handler body and convert thrown errors into JSON responses. */
export async function handle(fn: () => Promise<Response>): Promise<Response> {
  try {
    // Every API route reads live data (SQLite, SEC, Yahoo). SQLite reads are synchronous, so
    // Next.js can't detect them; mark the request dynamic explicitly so nothing gets
    // prerendered and frozen at build time.
    await connection();
    return await fn();
  } catch (error) {
    // Let Next.js control-flow signals (e.g. "this route is dynamic") pass through.
    unstable_rethrow(error);
    return jsonError(error);
  }
}

// ---------- tiny in-memory TTL cache (survives dev hot reloads) ----------

type Entry = { expires: number; value: Promise<unknown> };
const g = globalThis as unknown as { __ecmCache?: Map<string, Entry> };
const cache = (g.__ecmCache ??= new Map());

export function cached<T>(key: string, ttlMs: number, fn: () => Promise<T>): Promise<T> {
  const hit = cache.get(key);
  if (hit && hit.expires > Date.now()) return hit.value as Promise<T>;
  const value = fn();
  cache.set(key, { expires: Date.now() + ttlMs, value });
  // Never cache failures.
  value.catch(() => cache.delete(key));
  return value;
}

/** Coerce unknown API values (numbers, numeric strings, Yahoo {raw} objects) to number | null. */
export function num(v: unknown): number | null {
  if (typeof v === "number") return Number.isFinite(v) ? v : null;
  if (typeof v === "string" && v.trim() !== "") {
    const n = Number(v);
    return Number.isFinite(n) ? n : null;
  }
  if (v && typeof v === "object" && "raw" in v) return num((v as { raw: unknown }).raw);
  return null;
}

export function str(v: unknown): string | null {
  return typeof v === "string" && v.trim() !== "" ? v.trim() : null;
}
