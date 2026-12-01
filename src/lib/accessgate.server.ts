/**
 * The public door's guard (apx/sec, 1 Dec 2026; inventory F1, finding S5).
 *
 * A request to join cannot be tied to its address: public sign-up is off on
 * Lovable Cloud and there is no way to send mail from the panel, so no code
 * can be mailed to the address given. What can be done without either:
 *
 *  1. Nothing about which addresses already have a login is told to anybody.
 *     A request for an address that has one is answered exactly as a new one
 *     is (same status, same words, a reference of the same shape that leads
 *     nowhere), so the door cannot be used to find out who is a member.
 *  2. Each caller has a small allowance of its own (by a keyed hash of its
 *     network address: the address itself is never stored), so one caller
 *     knocking cannot close the door for everybody, as the one global limit
 *     of 25 an hour could. The global limit and the waiting-list cap stay
 *     as the last line.
 *  3. Every request gets a reference the requester is shown and the owner
 *     sees beside it (members.request_ref). The owner approves only after the
 *     person, reached by a way the owner already knows, reads it back. That
 *     ties the request to a human the owner knows; it does NOT prove the
 *     address belongs to them. That remains open (owner decision I11).
 *
 * Every database step is feature-detected: without migration
 * 20261206150000_access_gate the door works as before (global limit only, no
 * stored reference).
 */
import { createHmac, randomInt } from "node:crypto";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;

/** Per caller: at most this many requests an hour, and a day. */
export const PER_CALLER_HOUR = 3;
export const PER_CALLER_DAY = 6;
/** What the door remembers, and for how long. */
export const KEEP_HOURS = 48;

/** The one answer a request that was taken, or looked as if it was, gets. */
export const TAKEN_MESSAGE =
  "Your request is with the owner. If you already have a login, sign in instead. " +
  "The owner may ask you to read back your reference before saying yes.";

const ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789"; // no 0/O, 1/I/L

/** A reference to read aloud: eight letters and digits that are hard to confuse. */
export function newReference(pick: (n: number) => number = (n) => randomInt(n)): string {
  let s = "";
  for (let i = 0; i < 8; i++) s += ALPHABET[pick(ALPHABET.length)];
  return s;
}

/** How a reference is shown: two groups of four. */
export function showReference(ref: string): string {
  return `${ref.slice(0, 4)}-${ref.slice(4)}`;
}

/**
 * The caller's network address, only as the edge itself sets it
 * (`cf-connecting-ip`: Cloudflare overwrites whatever the caller sent), or ""
 * where there is none. `x-forwarded-for` and `x-real-ip` are not read: a
 * caller can write them, and each made-up address would be a fresh allowance.
 */
export function callerAddress(headers: Headers): string {
  const v = String(headers.get("cf-connecting-ip") ?? "").trim();
  return /^[0-9a-fA-F:.]{2,45}$/.test(v) ? v : "";
}

/**
 * The caller's bucket: a keyed hash of its address (never the address). The
 * key is the server's own secret, so a stored bucket cannot be turned back
 * into an address by trying them all. Null (no per-caller limit; the global
 * limit still holds) where there is no address or no key: callers are never
 * lumped into one shared bucket, and nothing reversible is stored.
 */
export function callerBucket(headers: Headers, key: string | undefined): string | null {
  const addr = callerAddress(headers);
  if (!addr || !key || key.length < 16) return null;
  return createHmac("sha256", `access-bucket:${key}`).update(addr).digest("hex").slice(0, 32);
}

/** Whether a caller with these counts may make one more request. */
export function callerAllowed(lastHour: number, lastDay: number): boolean {
  return lastHour < PER_CALLER_HOUR && lastDay < PER_CALLER_DAY;
}

/** True for the login service's "that address already has a login" answer. */
export function alreadyThere(message: unknown): boolean {
  return /already|registered|exists/i.test(String(message ?? ""));
}

/**
 * One read the length of a members write, for the path that files nothing
 * (an address that has a login), so the two answers take about as long.
 */
export async function evenOut(db: Any): Promise<void> {
  try {
    await db
      .from("members")
      .select("user_id", { count: "exact", head: true })
      .eq("user_id", "00000000-0000-4000-8000-000000000000");
  } catch {
    /* only time is spent here */
  }
}

const missing = (e: Any) =>
  /PGRST20[45]|does not exist|schema cache|column .* not found|42P01|42703/i.test(
    String(e?.code ?? "") + " " + String(e?.message ?? ""),
  );

/**
 * Note this request, then count the caller's (this one included), so that a
 * burst of requests at once cannot all read a count of zero. Returns
 * { allowed } — false only when the table answered and the caller is over
 * its allowance; a database without the table, a failed write or read, or no
 * bucket lets the request through to the global limit, as before (`table`
 * says whether the per-caller limit was in force).
 */
export async function noteAttempt(
  db: Any,
  bucket: string | null,
  now = Date.now(),
): Promise<{ allowed: boolean; table: boolean }> {
  if (!bucket) return { allowed: true, table: false };
  try {
    const put = await db
      .from("access_attempts")
      .insert({ bucket, at: new Date(now).toISOString() });
    if (put?.error) return { allowed: true, table: false };
    const hourAgo = new Date(now - 3_600_000).toISOString();
    const dayAgo = new Date(now - 86_400_000).toISOString();
    const [h, d] = await Promise.all([
      db
        .from("access_attempts")
        .select("id", { count: "exact", head: true })
        .eq("bucket", bucket)
        .gte("at", hourAgo),
      db
        .from("access_attempts")
        .select("id", { count: "exact", head: true })
        .eq("bucket", bucket)
        .gte("at", dayAgo),
    ]);
    if (h.error || d.error) return { allowed: true, table: false };
    // The counts include this request: allowed while they were under the limit before it.
    if (!callerAllowed((h.count ?? 1) - 1, (d.count ?? 1) - 1))
      return { allowed: false, table: true };
    // What is older than two days is of no use to the limit: let it go.
    await db
      .from("access_attempts")
      .delete()
      .lt("at", new Date(now - KEEP_HOURS * 3_600_000).toISOString());
    return { allowed: true, table: true };
  } catch {
    return { allowed: true, table: false };
  }
}

/**
 * File the request in the members list with its reference; where the column
 * is not there yet, without it. Returns the error of the last try, or null.
 */
export async function fileRequest(
  db: Any,
  row: { user_id: string; email: string; full_name: string },
  ref: string,
): Promise<Any> {
  const base = { ...row, status: "pending" };
  const first = await db
    .from("members")
    .upsert({ ...base, request_ref: ref }, { onConflict: "user_id", ignoreDuplicates: true });
  if (!first?.error) return null;
  if (!missing(first.error)) return first.error;
  const again = await db
    .from("members")
    .upsert(base, { onConflict: "user_id", ignoreDuplicates: true });
  return again?.error ?? null;
}
