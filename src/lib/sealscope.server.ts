/**
 * Least privilege for the seal route (2 Dec 2026): the engine key may count,
 * seal and reseal, but turning every sealed secret back into plain text also
 * needs a second secret, SEAL_UNSEAL_KEY, which is set only while a way back
 * is wanted. Unset or empty, nobody can unseal.
 */
import { timingSafeEqual, createHash } from "node:crypto";

/** Whether the presented unseal key matches the configured one. Constant time; false when either is missing. */
export function unsealAllowed(presented: string | null | undefined, configured: string | null | undefined): boolean {
  const want = String(configured ?? "");
  const got = String(presented ?? "");
  if (want.length < 16 || !got) return false;
  const a = createHash("sha256").update(want).digest();
  const b = createHash("sha256").update(got).digest();
  return timingSafeEqual(a, b);
}
