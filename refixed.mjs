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
// Pure, so it has its own checks (unit.mjs).

export const MARK = "the same again after a retry";

export const REFIXED = [
  {
    why: "SuccessFactors registration made within the portal's own password rules, its profile visibility chosen privately (selftest: successfactors)",
    note: /the SuccessFactors registration form did not go through/,
    ats: /^successfactors$/i,
    at: "2026-11-29T02:12:05Z",
  },
  {
    why: "the same SuccessFactors portals, where the first registration's refusal had stopped the rest of a run",
    note: /this portal's sign-in already refused an earlier job in this run/,
    ats: /^successfactors$/i,
    at: "2026-11-29T02:12:05Z",
  },
  {
    why: "Oracle: a posting's own page taken for the form is entered by its APPLY NOW (selftest: oracle)",
    note: /^No submit button found after filling \d+ fields\./,
    ats: /^oracle$/i,
    at: "2026-11-29T02:02:33Z",
  },
  {
    why: "Oracle: an email-first step that does not move after Next is said as what it is",
    note: /^The page has a form with only 0 fillable field/,
    ats: /^oracle$/i,
    at: "2026-11-29T02:02:33Z",
  },
  {
    why: "a job board's own Apply link that hands on to the employer's site is followed there (selftest: board page)",
    note: /^No submit button found after filling \d+ fields\./,
    ats: /^(none|)$/i,
    at: "2026-11-29T01:50:31Z",
  },
  {
    why: "an account form that asks for security questions is set out for the person's answers (selftest: security questions)",
    note: /^Could not get past the sign-in wall: no Create Account button on the page/,
    ats: /./,
    at: "2026-11-29T07:00:00Z",
  },
  {
    why: "a portal's own maintenance page is put back for a later run, not filed as a page with no form (selftest: portal down)",
    note: /^Never reached an application form/,
    ats: /^workday$/i,
    at: "2026-11-29T07:00:00Z",
  },
];

/** The fix a marked posting is to be offered once more for, or null. */
export function refixedStop(job, fixes = REFIXED) {
  const note = String(job?.last_error ?? "");
  if (!note.includes(MARK)) return null;
  const at = Date.parse(job?.updated_at ?? "");
  if (!Number.isFinite(at)) return null;
  const ats = String(job?.ats ?? "none");
  return fixes.find((f) => f.note.test(note) && f.ats.test(ats) && at < Date.parse(f.at)) ?? null;
}
