/**
 * The engine's own key (ENGINE_API_KEY), asked for by every route under
 * /api/public that does work on the engine's behalf.
 *
 * The key travels only in the `x-engine-key` header, never in a URL; it is
 * held in the panel's server environment and in the repository's Actions
 * secrets, and never in the browser bundle. Both sides are hashed before the
 * constant-time comparison, so neither the key's length nor its first
 * differing character is told by the time an answer takes.
 */
import { createHash, timingSafeEqual } from "node:crypto";

const digest = (s: string) => createHash("sha256").update(s, "utf8").digest();

/** True only when the server holds a key and the request carries the same one. */
export function engineKeyOk(
  headers: Headers,
  expected: string | undefined = process.env["ENGINE_API_KEY"],
): boolean {
  if (!expected) return false;
  const given = headers.get("x-engine-key") ?? "";
  if (!given) return false;
  return timingSafeEqual(digest(given), digest(expected));
}

/** The one answer a request without the key gets: nothing about what is there. */
export function unauthorized(): Response {
  return new Response("Unauthorized", { status: 401, headers: { "Cache-Control": "no-store" } });
}
