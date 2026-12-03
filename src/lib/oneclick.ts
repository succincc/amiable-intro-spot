// ============================================================================
// oneclick.ts: what one click on a structured answer does (asr/life, the
// owner's live test of 2 Dec: "each option should save on click"). Pure: no
// database, no clock; oneclick.server.ts reads and writes.
//
// One click is one save, and a save is truthful:
//   - idempotent: the same answer again changes nothing and says "saved" with
//     unchanged: true (a retried click after a lost response is safe);
//   - compare-and-set: the panel sends the version it showed; when what is on
//     file changed since (another tab, another device), nothing is written and
//     the current value comes back ("conflict");
//   - sensitive and consent items keep an explicit confirmation: the first
//     click says "confirm" and writes nothing; only a second call with
//     confirm: true saves (legal answers are never saved by a stray click);
//   - nothing is ever guessed: only the value the person pressed is saved.
// ============================================================================

import { SENSITIVE } from "@/lib/questionnaire";

/** The facts only the person can state, which a stray click must never set. */
export const EXPLICIT_FACTS = new Set([
  "work_authorized",
  "needs_sponsorship",
  "citizenship",
  "date_of_birth",
  "over_18",
  "veteran_status",
  "disability_status",
  "gender",
  "race_ethnicity",
  "hispanic_latino",
  "can_background_check",
]);

/** Wording that makes a question a consent, an attestation or an agreement. */
export const CONSENT =
  /\bconsent|\bi agree\b|\bagree (to|with)\b|\backnowledg|\battest|\bcertif(y|ication)\b|\bauthori[sz]e (the |this |us\b|you\b|[a-z]+ to\b)|\bbackground (check|screen)|\bdrug (test|screen)|\bterms (and|&) conditions\b|\bprivacy (policy|notice)\b|\be-?signature\b|\bsignature\b|\bsign(ed)? (below|here)\b|\brelease of information\b/i;

/**
 * The answers the rules protect beyond SENSITIVE: termination, restrictive agreements, debarment,
 * prior employment, relatives and conflicts of interest (never guessed, never set by a stray click).
 */
export const LEGAL =
  /terminat|\bfired\b|dismiss|discharg|asked to resign|non-?compete|non-?solicit|restrictive (covenant|agreement)|debar|sanction|conflict of interest|previously (been )?(employed|worked)|ever (been )?(employed|worked) (by|for|at)|former employee|relative|related to|family member|work authori[sz]|authori[sz]ed to work|legally (eligible|authori[sz]ed)/i;

export type ExplicitReason = "sensitive" | "consent";

/** Whether a click on this item must be confirmed before it is saved, and why. */
export function explicitReason(item: {
  question?: string | null;
  key?: string | null;
  sensitive?: boolean;
  profileField?: string | null;
}): ExplicitReason | null {
  const words = `${item.question ?? ""} ${item.key ?? ""}`;
  if (CONSENT.test(words)) return "consent";
  if (item.sensitive || (item.profileField && EXPLICIT_FACTS.has(item.profileField)))
    return "sensitive";
  // Every statement (terminated, restrictive agreement, debarment, resume complete) is a legal answer.
  if (/^statement:/.test(item.key ?? "")) return "sensitive";
  if (SENSITIVE.test(words.toLowerCase()) || LEGAL.test(words)) return "sensitive";
  return null;
}

/**
 * A short, stable version of what is on file for one item (the value and when
 * it was set), compared on save. FNV-1a, 2 x 32 bits: not a secret, only a
 * change detector; the same state always gives the same version.
 */
export function versionOf(state: unknown): string {
  const s = JSON.stringify(state ?? null);
  let a = 0x811c9dc5;
  let b = 0x01000193 ^ s.length;
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    a = Math.imul(a ^ c, 0x01000193) >>> 0;
    b = Math.imul(b ^ c ^ (i & 0xff), 0x5bd1e995) >>> 0;
  }
  return `v${a.toString(36)}${b.toString(36)}`;
}

const same = (a: string | null, b: string | null) =>
  (a ?? "").trim().toLowerCase() === (b ?? "").trim().toLowerCase();

export type Decision =
  | { act: "unchanged" }
  | { act: "confirm"; reason: ExplicitReason }
  | { act: "conflict" }
  | { act: "write" };

/**
 * What a click does, given what is on file now:
 *   current      the person's own saved value (null where none is theirs)
 *   version      the version of what is on file now (versionOf)
 *   answer       the cleaned value pressed
 *   seen         the version the panel showed when the person pressed (may be absent for a question never answered)
 *   explicit     explicitReason of the item
 *   confirm      the person confirmed (the second step of a sensitive or consent item)
 * The same answer as saved: unchanged (idempotent, nothing to confirm, nothing written).
 * A sensitive or consent item not confirmed: confirm (nothing written).
 * What is on file changed since it was shown, or a value of the person's would be
 * replaced without saying which version was seen: conflict (nothing written).
 */
export function decide(x: {
  current: string | null;
  version: string;
  answer: string;
  seen?: string | null;
  explicit: ExplicitReason | null;
  confirm?: boolean;
}): Decision {
  if (x.current !== null && same(x.current, x.answer)) return { act: "unchanged" };
  if (x.explicit && x.confirm !== true) return { act: "confirm", reason: x.explicit };
  if (x.seen && x.seen !== x.version) return { act: "conflict" };
  if (!x.seen && x.current !== null) return { act: "conflict" };
  return { act: "write" };
}

/** What the panel gets back from one click. Exactly one state; `saved` only when it was written or already so. */
export type OneClickResult =
  | {
      state: "saved";
      /** The same answer was already saved: nothing was written. */
      unchanged: boolean;
      /** The value now on file and its version (send it with the next click). */
      value: string;
      version: string;
      /** Postings of the person's sent back to the queue by this save. */
      reconsidered: number;
    }
  | {
      state: "confirm";
      reason: ExplicitReason;
      /** The value that would be saved, as it would be saved, to show in the confirmation. */
      value: string;
      version: string;
    }
  | { state: "conflict"; current: string | null; version: string; message: string }
  | { state: "settled"; message: string }
  | { state: "failed"; message: string };

/** The kinds of key a click may save: an item waiting on the person, or one of their confirmed facts, statements or answers. */
export type ClickKey =
  | { kind: "waiting"; key: string }
  | { kind: "fact"; field: string }
  | { kind: "statement"; statement: string }
  | { kind: "answer"; qKey: string };

/**
 * The confirmed-information keys (section B of the Questions page) are
 * "fact:<profile field>", "statement:<statement>" and "answer:<q_key>"; any
 * other key is an item waiting on the person (section A: the review's key).
 * A "statement:" key that is still waiting is tried as waiting first by the server.
 */
export function parseKey(raw: unknown): ClickKey | null {
  const k = String(raw ?? "").slice(0, 600);
  if (!k.trim()) return null;
  const m = /^(fact|answer):(.+)$/.exec(k);
  const rest = m?.[2] ?? "";
  if (m?.[1] === "fact") return /^[a-z_]{2,40}$/.test(rest) ? { kind: "fact", field: rest } : null;
  if (m?.[1] === "answer") return { kind: "answer", qKey: rest };
  if (k.startsWith("statement:"))
    return { kind: "statement", statement: k.slice("statement:".length) };
  return { kind: "waiting", key: k };
}
