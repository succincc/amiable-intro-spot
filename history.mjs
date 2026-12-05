/**
 * history.mjs: "my resume plus the employers I list here are every employer I have ever worked for" (Question Zero
 * 2.0, owner's request of 3 Dec 2026: confirm the complete employment history once, WITH EXCEPTIONS).
 *
 * One standing answer, `unlisted_employers` (standing.mjs; the existing standing_answers column, no migration), in the
 * people-at-employers list form (affiliations.mjs):
 *   "none"                     the resume lists every employer: the history is complete
 *   "none other: A; B"         the resume plus A and B are every employer: complete, with these exceptions
 *   "unsure" / "unsure other"  not confirmed: every prior-employment question stays the person's, as before
 * Confirmed, it stands for the statement resume_complete (from the time it was given) with the listed employers read
 * as part of the work history, so the engine's own prior-employment rules decide (deducePrior, the family wordings,
 * the time windows): "ever worked for X or its companies" Yes where X or its known family is on the resume or the
 * list, No where none is and the family data knows X; an unknown family stays unknown. A listed employer has no
 * dates: a question about NOW or within a time window, about an employer related to one listed, stays the person's.
 * Owner's decision of 5 Dec 2026 (standing.mjs STANDING_DEFAULTS): a member who gave no answer is taken to have said
 * "none" from STANDING_DEFAULT_AT, unless they said their resume does NOT list every employer (resume_complete "No");
 * their own answer, whatever it is, always wins.
 * Pure.
 */
import { affiliationsOf } from "./affiliations.mjs";
import { standingWithDefaults } from "./standing.mjs";

export const UNLISTED_KEY = "unlisted_employers";

/** { employers, at, assumed } where the person confirmed the history (with exceptions), or the owner's default stands; else null. */
export function historyWithExceptions(p = {}) {
  const e = standingWithDefaults(p)[UNLISTED_KEY];
  const aff = affiliationsOf(e?.value);
  if (!aff || aff.others !== "none") return null;
  return { employers: aff.employers, at: e?.at ?? null, assumed: e?.assumed === true };
}

/**
 * The record the prior-employment rules read, with the confirmed exceptions in it: { p, roles, at } or null (nothing
 * confirmed: the record as it is). `related(listedProfile, listedRoles)` says whether the posting's employer is, or
 * may be, one listed (the caller's deducePrior on the listed employers alone: anything but a clear "No").
 * `nowOrWindow` whether the question asks about now or a time window: then a related listed employer is the person's.
 */
export function withExceptions(p = {}, roles = [], at = {}, { nowOrWindow = false, related = () => true } = {}) {
  const h = historyWithExceptions(p);
  if (!h) return null;
  const listedRoles = h.employers.map((company) => ({ company, title: "", start_date: "", end_date: "" }));
  if (h.employers.length && nowOrWindow) {
    const pL = { ...p, resume_text: h.employers.join("\n"), statements: { resume_complete: "Yes" } };
    if (related(pL, listedRoles)) return { person: true };
  }
  return {
    p: { ...p, resume_text: [String(p?.resume_text ?? ""), ...h.employers].join("\n"), statements: { ...(p?.statements ?? {}), resume_complete: "Yes" } },
    roles: [...(roles ?? []), ...listedRoles],
    at: { ...(at ?? {}), resume_complete: h.at },
  };
}
