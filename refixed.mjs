// Postings marked "the same again after a retry: not retried again" whose
// stop a later change was made for, each offered once more.
//
// A posting that stops twice the same way is not offered again
// (apply.mjs, sameStopAgain), so a portal is not visited round after round
// for nothing. The cost: a stop fixed after its posting was marked never
// reaches that posting. The rounds of 28 Nov marked, among others, the six
// SuccessFactors registrations the password rule was later fixed for, the
// Oracle postings whose APPLY NOW was later pressed, the board pages whose
// Apply link was later followed, and five Workday postings that had met only
// Workday's maintenance page.
//
// Each entry is one fix: the stop it answers (the note's own words, and the
// portal where that is part of it) and when it was made. A marked posting
// whose last word is older than the fix is offered once; offered and
// stopping the same way again, it is marked again after the fix and never
// matches that entry again. One retry per posting per fix, never a loop.
//
// Each offer is written on the posting itself where the database has the
// place for it (jobs.reoffered_for and reoffered_at, migration
// 20261129130000): which fix it was offered for, and when. A posting is
// never offered twice for one fix, whatever its dates say, and what became
// of each offer can be counted afterwards (recovered.mjs) — attempted,
// pressed, sent, confirmed by the employer, or stopped again and how.
//
// Pure, so it has its own checks (unit.mjs).
import { mayOfferAgain, sentPerhaps } from "./submitgate.mjs";

export const MARK = "the same again after a retry";

/** The stops a parked posting may be offered again from, after a change (apply.mjs requeueStaleParked). */
export const RETRYABLE_PARKED = ["incomplete", "error", "no_form", "login"];

export const REFIXED = [
  {
    key: "sf-registration",
    why: "SuccessFactors registration made within the portal's own password rules, its profile visibility chosen privately (selftest: successfactors)",
    note: /the SuccessFactors registration form did not go through/,
    ats: /^successfactors$/i,
    at: "2026-11-29T02:12:05Z",
  },
  {
    key: "sf-walled",
    why: "the same SuccessFactors portals, where the first registration's refusal had stopped the rest of a run",
    note: /this portal's sign-in already refused an earlier job in this run/,
    ats: /^successfactors$/i,
    at: "2026-11-29T02:12:05Z",
  },
  {
    key: "oracle-apply-now",
    why: "Oracle: a posting's own page taken for the form is entered by its APPLY NOW (selftest: oracle)",
    note: /^No submit button found after filling \d+ fields\./,
    ats: /^oracle$/i,
    at: "2026-11-29T02:02:33Z",
  },
  {
    key: "oracle-email-first",
    why: "Oracle: an email-first step that does not move after Next is said as what it is",
    note: /^The page has a form with only 0 fillable field/,
    ats: /^oracle$/i,
    at: "2026-11-29T02:02:33Z",
  },
  {
    key: "board-apply-link",
    why: "a job board's own Apply link that hands on to the employer's site is followed there (selftest: board page)",
    note: /^No submit button found after filling \d+ fields\./,
    ats: /^(none|)$/i,
    at: "2026-11-29T01:50:31Z",
  },
  {
    key: "security-questions",
    why: "an account form that asks for security questions is set out for the person's answers (selftest: security questions)",
    note: /^Could not get past the sign-in wall: no Create Account button on the page/,
    ats: /./,
    at: "2026-11-29T07:00:00Z",
  },
  {
    key: "workday-maintenance",
    why: "a portal's own maintenance page is put back for a later run, not filed as a page with no form (selftest: portal down)",
    note: /^Never reached an application form/,
    ats: /^workday$/i,
    at: "2026-11-29T07:00:00Z",
  },
  {
    key: "board-signup-wall",
    why: "an Apply that opens a job board's sign-up page is handed to the person as that board's wall, nothing typed into it (selftest: own site sign-up)",
    note: /^No submit button found after filling \d+ fields\. The page offered: (?=[^;]*\bPost a job\b)(?=[^;]*\bLog in\b)[^;]*; [1-4] box\(es\)\./,
    ats: /^(none|)$/i,
    at: "2026-11-30T14:00:00Z",
  },
  {
    key: "workday-account-step",
    why: "Workday's Create Account/Sign In step drawn as a chooser (its boxes behind Sign in with email, a language picker its one control) is taken as the wall it is (selftest: workday sign-in step)",
    note: /^No submit button found after filling 0 fields\./,
    ats: /^workday$/i,
    at: "2026-11-30T19:40:17Z",
  },
  {
    key: "walled-not-tried",
    why: "a posting never tried because its portal refused an earlier posting's sign-in that run is no longer filed as its own repeat stop, and its attempt is given back (signinrest.mjs notTriedHere)",
    note: /this portal's sign-in already refused an earlier job in this run/,
    ats: /./,
    at: "2026-12-01T08:00:00Z",
  },
];

/**
 * Stops filed as a human check nobody saw — an invisible check's answer
 * field on the page and the step refused, its cause not shown (review.mjs:
 * "unproven") — where a later fix was for a cause of this program's that
 * looks the same. Human checks are never retried as such (RETRYABLE_PARKED),
 * so these are offered once each, by their own words, never one whose
 * Submit was or may have been pressed (none of them reached a Submit).
 */
export const UNPROVEN = [
  {
    key: "icims-door",
    why: "iCIMS: its email step's Next is no longer pressed with the email box empty before its own door fills it and accepts its notice (selftest: icims)",
    // Both wordings the door has used: production's six iCIMS stops carry
    // the older one ("…ran its own human check on the visit and did not let
    // the email through."; verify 46423677814 attempts, and the 16:00 round
    // of 30 Nov offered the eleven Eightfold ones and none of these).
    note: /^The portal's first step ran its own (?:invisible human check \(|human check on the visit and did not let the email through\.)/,
    ats: /^icims$/i,
    at: "2026-11-30T14:00:00Z",
  },
  {
    key: "door-email-step",
    why: "Eightfold portals met by the same email-first door (icimsDoor, its older words): the door now watches ten seconds after Next, so a challenge drawn late is seen and said, not guessed (selftest: icims)",
    note: /^The portal's first step ran its own human check on the visit and did not let the email through\./,
    ats: /^eightfold$/i,
    at: "2026-11-30T14:00:00Z",
  },
];

/** The fix an unproven human-check stop is to be offered once more for, or null. */
export function unprovenOffer(row, fixes = UNPROVEN) {
  if (!row || row.status !== "needs_help" || row.help_reason !== "captcha") return null;
  if (row.applied_at || row.confirm_state || row.confirmed_at || row.submitted_at) return null;
  if (sentPerhaps(row) || !mayOfferAgain(row)) return null;
  const at = Date.parse(row.updated_at ?? "");
  if (!Number.isFinite(at)) return null;
  const note = String(row.last_error ?? "");
  const ats = String(row.ats ?? "none");
  return fixes.find((f) => f.note.test(note) && f.ats.test(ats) && at < Date.parse(f.at) && row.reoffered_for !== f.key) ?? null;
}

/** The words the employer-wide human-check rule (apply.mjs) sets a queued posting out with. */
export const SET_OUT_MARK = "This employer's portal asked for a human check on";

/**
 * A posting offered once after a fix for an unseen human check that the
 * employer-wide human-check rule then set out again before any attempt:
 * its employer's "established" checks were the very stops the fix answered
 * (30 Nov, 16:00 round: the eleven Eightfold postings offered for
 * door-email-step, all set back out unopened within the same round). Put
 * back once more under the same fix, never one attempted since its offer,
 * one with a press on record, or one set out long after it was offered.
 * Returns the fix, or null.
 */
export function setOutAfterOffer(row, fixes = UNPROVEN) {
  if (!row || row.status !== "needs_help" || row.help_reason !== "captcha") return null;
  if (!String(row.last_error ?? "").startsWith(SET_OUT_MARK)) return null;
  if ((row.attempts ?? 0) !== 0) return null;
  if (row.applied_at || row.confirm_state || row.confirmed_at || row.submitted_at) return null;
  if (sentPerhaps(row) || !mayOfferAgain(row)) return null;
  const fix = fixes.find((f) => f.key === row.reoffered_for);
  if (!fix) return null;
  const off = Date.parse(row.reoffered_at ?? "");
  const up = Date.parse(row.updated_at ?? "");
  if (!Number.isFinite(off) || !Number.isFinite(up) || up < off || up - off > 2 * 86_400_000) return null;
  return fix;
}

/** The fix whose stop a marked posting's note is, by its words and portal alone (no date), or null. */
export function fixFor(job, fixes = REFIXED) {
  const note = String(job?.last_error ?? "");
  if (!note.includes(MARK)) return null;
  const ats = String(job?.ats ?? "none");
  return fixes.find((f) => f.note.test(note) && f.ats.test(ats)) ?? null;
}

/** The fix a marked posting is to be offered once more for, or null. Never one it was offered for already. */
export function refixedStop(job, fixes = REFIXED) {
  const note = String(job?.last_error ?? "");
  if (!note.includes(MARK)) return null;
  const at = Date.parse(job?.updated_at ?? "");
  if (!Number.isFinite(at)) return null;
  const ats = String(job?.ats ?? "none");
  return fixes.find((f) => f.note.test(note) && f.ats.test(ats) && at < Date.parse(f.at) && job?.reoffered_for !== f.key) ?? null;
}

/**
 * Whether a marked posting's record allows it to be offered again at all:
 * parked for one of the stops retried after a change, and nothing on it
 * saying its Submit was, or may have been, pressed (no send, no receipt
 * state, no press written down, nothing in its note: submitgate.mjs). The
 * same conditions apply.mjs asks of the database, asked again of each row.
 */
export function markedOfferable(row) {
  if (!row || (row.status !== undefined && row.status !== "needs_help")) return false;
  if (!RETRYABLE_PARKED.includes(String(row.help_reason ?? ""))) return false;
  if (!String(row.last_error ?? "").includes(MARK)) return false;
  if (row.applied_at || row.confirm_state || row.confirmed_at || row.submitted_at) return false;
  return !sentPerhaps(row) && mayOfferAgain(row);
}

/**
 * A stop by its kind only, for the reports: never its words, which can
 * name an employer. `fix` given: whether it is the very stop that fix was
 * made for.
 */
export function stopClass(row, fix = null) {
  const note = String(row?.last_error ?? "");
  const why = String(row?.help_reason ?? "");
  if (fix && fix.note.test(note)) return "the same stop as before";
  if (why === "unconfirmed") return "Submit pressed, no confirmation (held)";
  if (why === "interrupted") return "run stopped while in hand (held)";
  if (/^Gave up after \d+s/.test(note)) return "time budget";
  if (/unavailable for the moment|maintenance/i.test(note)) return "portal down";
  if (why === "captcha") return "human check";
  if (why === "email_verification") return "emailed code or link";
  if (/security question/i.test(note)) return "security questions";
  if (why === "login" || /sign-in|sign in|registration|create account|password/i.test(note)) return "sign-in or registration";
  if (why === "no_form" || /^Never reached an application form/.test(note)) return "no form";
  if (/^No submit button found/.test(note)) return "no submit button";
  if (why === "incomplete") return "questions without an answer on file";
  if (why === "validation_error" || why === "error") return "error";
  return why || "other";
}
