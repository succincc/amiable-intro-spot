/**
 * standingdefaults.mjs: the answers the owner set for every member until they say otherwise (owner's decisions of
 * 5 Dec 2026, after the first beta tester). None is written to the database and none is asked as a question (onboarding,
 * the Questions page, "What we will say for you"); each is shown, and can be changed, in Profile. An answer the person
 * gave always wins. The panel's copy is src/lib/standing.ts (unit.mjs holds the two equal).
 *
 * Employment history statements:
 *   unlisted_employers           "none"    the resume lists every employer (not for a person who said resume_complete
 *                                          "No"); from STANDING_DEFAULT_AT, the time the complete-history wording came to
 *                                          name the larger company (answerpath.mjs GROUP_WORDING_AT), so it settles the
 *                                          group wordings too (history.mjs)
 *   relative_employers           "none"    where relatives or household members work now
 *   relative_former_employers    "none"    where they worked in the past
 *   contact_employers            "none"    where friends and contacts work now
 *   (owner, 5 Dec 2026, second report: "Do your relatives work at XYZ: default to NO on every question like this, or
 *   anything about family", replacing "unsure"; ownerrules.mjs answers the wordings these lists do not reach).
 * Standing answers, disclosed once where the member asks for an account (src/routes/index.tsx):
 *   accuracy_attestation, ai_screening, future_roles, interview_recording   "Yes" (formintel.mjs termsAuthorized)
 *   how_heard                    "Company website" where the posting's record does not say how it was found
 * Derived, never asked while a date of birth is on file: age_21 (and every age threshold), from the date of birth at
 * the time of answering (eligibility.mjs); without one, asked as before.
 * No imports: standing.mjs and formintel.mjs both read it. Pure.
 */
export const STANDING_DEFAULT_AT = "2026-11-30T14:00:00Z";
export const STANDING_DEFAULTS = Object.freeze({
  unlisted_employers: "none",
  relative_employers: "none",
  relative_former_employers: "none",
  contact_employers: "none",
  accuracy_attestation: "Yes",
  ai_screening: "Yes",
  future_roles: "Yes",
  interview_recording: "Yes",
  how_heard: "Company website",
});
/** Answered from the date of birth on file, never asked while one is there. */
export const DOB_DERIVED_KEYS = Object.freeze(["age_21"]);

/** The default for one key where the person said nothing ({ value, at, assumed: true }), or null (none, or they said otherwise). */
export function standingDefault(key, profile = {}) {
  if (!Object.hasOwn(STANDING_DEFAULTS, key)) return null;
  if (key === "unlisted_employers" && profile?.statements?.resume_complete === "No") return null;
  return { value: STANDING_DEFAULTS[key], at: STANDING_DEFAULT_AT, assumed: true };
}

/**
 * The owner's statements for every member who said nothing (owner, 6 Dec 2026: "not on the résumé is No"): the résumé
 * lists every employer (resume_complete) and every licence (licences_complete) they hold. A member's own answer,
 * "No" included, always wins. Pure.
 */
export const STATEMENT_DEFAULTS = Object.freeze({ resume_complete: "Yes", licences_complete: "Yes" });
export function withOwnerStatements(profile) {
  if (!profile || typeof profile !== "object") return profile;
  const own = profile.statements && typeof profile.statements === "object" ? profile.statements : {};
  const statements = { ...own };
  for (const [k, v] of Object.entries(STATEMENT_DEFAULTS)) if (statements[k] == null || statements[k] === "") statements[k] = v;
  return { ...profile, statements };
}
