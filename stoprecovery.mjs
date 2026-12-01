/**
 * stoprecovery.mjs: every stop on a posting's record, classed by whose it
 * is, with the recovery the code takes for it (Operation Zero Blockers, the
 * blocker-resolution map; docs/completion/fin-run.md "Recovery map").
 *
 * Each class names an action that already exists in the engine, or the
 * person or owner who must act; nothing here moves a posting. The rules:
 *
 *   - Never resent: Submit was or may have been pressed (submitgate.mjs).
 *   - Internal (this program's): requeued once after a code change (apply.mjs
 *     requeueStale with refixed.mjs RETRYABLE_PARKED, keyed on the applier's
 *     commit time: one retry per posting per fix, never a loop), or once at
 *     once for a transient (framegone.mjs, the left-in-hand rule).
 *   - Waits: retried when the wait ends (the emailed-code wait, the free
 *     model allowance, an employer's or a board's rest, a portal's "try
 *     again later").
 *   - External and unchanged: never re-attempted as it stands (a challenge
 *     rendered on the posting, a portal's own unseen check refusing the
 *     step, a board taking signed-in accounts only); handed to the person
 *     or to an owner decision.
 *   - The person's: a question nothing on file answers, an assessment.
 *
 * Pure; the posting's own record only. Counts are printed by holdreport.mjs.
 */
import { ruleOf } from "./ruleheld.mjs";
import { holdClass } from "./humangate.mjs";

/** The note of a portal's first step refused by its own invisible check, nothing shown to solve (apply.mjs: iCIMS and Oracle email steps). */
export const UNSEEN_CHECK_REFUSAL = /showed no human check \(an invisible [a-z/ ]+ check's answer field (was )?on the page, nothing to solve/i;
/** The same, where the program left the notice box it had to tick unticked: then the refusal may be this program's (and where the page asks for cookies, below). */
const BOX_NOT_TICKED = /the notice box not ticked/i;

/** Whether an "error" stop is a portal's own unseen check refusing its first step (external), not a defect. Pure. */
export function unseenCheckRefusal(note) {
  const n = String(note ?? "");
  // iCIMS's refusal often quotes "Please enable cookies": then the browser's own cookies may be the cause (this program's).
  return UNSEEN_CHECK_REFUSAL.test(n) && !BOX_NOT_TICKED.test(n) && !/enable cookies/i.test(n);
}

/** apply.mjs: a frame redrawn mid-read (framegone.mjs), or the database not answering. */
const TRANSIENT = /frame (was )?detached|execution context was destroyed|target (page, context or browser )?(has been )?closed|fetch failed|ECONNRESET|socket hang up|DB 5\d\d/i;
const AI_SPENT = "[waiting on the free model allowance]";

/**
 * { cls, action } for one posting's stop. cls is one of "never resent",
 * "internal", "wait", "external", "owner setting", "owner decision",
 * "person", "none". Pure.
 */
export function stopRecovery(job) {
  const r = String(job?.help_reason ?? "");
  const n = String(job?.last_error ?? "");
  const out = (cls, action) => ({ cls, action });
  if (job?.submitted_at || job?.send_hold || job?.confirm_state || ["unconfirmed", "interrupted", "submitting"].includes(r)) return out("never resent", "held: Submit was or may have been pressed; never resent, the receipt is waited for");
  if (job?.status === "queued") return out("none", "queued: the claim takes it");
  if (job?.status !== "needs_help") return out("none", "not stopped");
  if (r === "captcha") {
    const rule = ruleOf(job);
    if (rule === "handed over at Submit") return out("owner setting", "HANDOFF_SYSTEMS: offered again by the applier once no setting names the system");
    if (rule === "system-wide" || rule === "system-wide probe hold") return out("wait", "system-wide rule: one posting opened as a probe once no challenge was seen for 7 days");
    if (rule === "employer-wide") return out("wait", "employer-wide rule: offered once again while fewer than two challenges were seen in 14 days (ruleEvidenceOffers)");
    const h = holdClass(job)?.cls;
    if (h === "rendered") return out("external", "a challenge rendered on the posting: handed to the person; never re-attempted unchanged");
    if (h === "pressed") return out("never resent", "a check met after the press: never resent");
    if (h === "not a check") return out("wait", "the portal said try again later: retried after the rest");
    return out("internal", "called a check with nothing rendered: offered once more for the capability (humangate.mjs hc2)");
  }
  if (r === "incomplete") {
    if (n.includes(AI_SPENT)) return out("wait", "the free model allowance: offered again after six hours");
    if (/attaching the resume failed: outbound: not typed/i.test(n)) return out("internal", "the resume box on a site off the posting's own (outbound protection): held; requeued once after a code change");
    return out("person", "a required question nothing on file answers: the person's answer, once (then requeued once after a code change)");
  }
  if (r === "login") {
    if (/only from a signed-in account|account already exists|takes applications from it only signed in/i.test(n)) return out("owner decision", "a board taking signed-in accounts only: account creation is the owner's decision (UKG_ACCOUNTS)");
    if (/registration form did not go through/i.test(n)) return out("internal", "registration did not go through: requeued once after a code change");
    return out("wait", "a portal sign-in: retried after the sign-in rest, once per fix (refixed.mjs)");
  }
  if (r === "email_verification") return out("wait", "an emailed code: offered again after 30 minutes while attempts remain");
  if (r === "assessment") return out("person", "an assessment: the person's written permission per test");
  if (r === "apply_yourself") return out("person", "a job board's posting: the person applies there");
  if (r === "owner_signin" || r === "private_detail" || r === "security_questions" || r === "recovery_off" || r === "registered") return out("person", `${r}: the person's own step`);
  if (r === "error" || r === "no_form") {
    if (/\bpage (is |has )?(now )?(loaded|loading)\b/i.test(n)) return out("never resent", "submitted, then the page left the form: never resent");
    if (unseenCheckRefusal(n)) return out("external", "the portal's own unseen check refused its first step (nothing shown to solve): handed to the person; requeued only after a code change");
    if (/try again later/i.test(n)) return out("wait", "the portal said try again later: retried after the rest");
    if (TRANSIENT.test(n)) return out("internal", "transient (a redrawn frame, the database not answering): requeued once at once (framegone.mjs, left-in-hand)");
    return out("internal", "a defect: requeued once after a code change (refixed.mjs, one retry per fix)");
  }
  if (r === "refused") return out("external", "the employer or portal refused: never re-attempted unchanged");
  return out("internal", "no reason recorded: requeued once after a code change");
}
