/**
 * A hiring system whose Submit is answered by a human check for this
 * program's browser, handed to the person before anything is opened.
 *
 * Ashby, 29–30 Nov: 7 presses of 7 were answered by reCAPTCHA's picture
 * challenge (apply.yml runs 46344928532, 46350529657, 46424084263). Every
 * Ashby form carries the same invisible reCAPTCHA (its badge's anchor frame
 * at size=invisible, the challenge frame loaded with the page and parked
 * unseen, the answer field g-recaptcha-response-100000), on the posting
 * that went through as on those that did not: whether the challenge comes
 * is Google's decision at the press, from the visitor, and the page says
 * nothing of it beforehand. A press that meets it is held as perhaps sent
 * (never sent again), so the system is held by name (apply.yml
 * HOLD_SYSTEMS) and, where HANDOFF_SYSTEMS names it too, its queued
 * postings go to the person as a human check, unopened, nothing typed,
 * nothing pressed. The check is never got round.
 *
 * Pure, so it has its own checks (unit.mjs).
 */

const NAMES = { ashby: "Ashby", bamboohr: "BambooHR", jazzhr: "JazzHR", lever: "Lever", smartrecruiters: "SmartRecruiters" };

/**
 * Systems ever handed over this way (apply.yml HANDOFF_SYSTEMS): when one
 * is named in neither HANDOFF_SYSTEMS nor HOLD_SYSTEMS any more, its
 * postings handed over unopened are offered again (none was ever opened).
 * BambooHR and JazzHR from 30 Nov: BambooHR 7 of 9 attempts answered at
 * Submit by a captcha challenge, JazzHR 3 of 3 stopped on a human check.
 */
export const HANDED_BEFORE = ["ashby", "bamboohr", "jazzhr"];

/** The systems named in a comma list (apply.yml HANDOFF_SYSTEMS), lower case, known names only. */
export function handoffSystems(list) {
  return [...new Set(String(list ?? "").toLowerCase().split(",").map((x) => x.trim()).filter((x) => /^[a-z0-9_-]{2,30}$/.test(x)))];
}

/** The note a posting handed over this way carries (jobs.last_error); it begins with the system's name and "handed to you". */
export function handoffNote(system) {
  const name = NAMES[system] ?? system;
  return `${name}: handed to you unopened. Its Submit is answered by its own human check for this program's browser, and a press that meets it may or may not have sent the application, so it is not pressed from here. Nothing was typed or sent. Open the posting and apply by hand.`;
}

/** Whether a posting's note says it was handed over this way (so a lifted hold can offer it again: nothing was ever sent). */
export function handedOver(row, system) {
  const name = NAMES[system] ?? system;
  return String(row?.last_error ?? "").startsWith(`${name}: handed to you unopened.`) && !row?.submitted_at && !row?.applied_at;
}
