import { consentAllOn } from "./standing";
import { ratingsOf, WORK_STYLE_MIN } from "./workstyle";
// ============================================================================
// assesspolicy.ts — cert/assess: "Never show me assessments"
// (profile.assess_never_show, migration 20261213141500). The panel's words and
// the pure rules; the engine's twin is assesspolicy.mjs (the same reason text).
// ============================================================================

/** The status reason of an application set aside at a personal assessment (jobs.skip_reason). */
export const SET_ASIDE = "set aside: personal assessment required";
/** The reason on an emailed invitation set aside the same way (assessments.executor_reason). */
export const SET_ASIDE_WHY = "set_aside_personal";
/** Kinds a member takes personally; AI never takes them. */
export const PERSONAL_TEST_KINDS = [
  "cognitive",
  "skills_test",
  "coding",
  "personality",
  "video_interview",
  "work_sample",
  "written_questions",
];
/** A work sample or written exercise stays open (the lane completes it) where the member authorized it: their consent to all, or their own switch. */
export function personalKindsFor(
  profile: { assess_delegate?: unknown; standing_answers?: unknown } | null | undefined,
): string[] {
  const on =
    profile?.assess_delegate === false
      ? false
      : profile?.assess_delegate === true || consentAllOn((profile ?? {}) as Record<string, unknown>);
  const styled = Object.keys(ratingsOf((profile ?? {}) as Record<string, unknown>)).length >= WORK_STYLE_MIN;
  return on
    ? PERSONAL_TEST_KINDS.filter((k) => k !== "work_sample" && k !== "written_questions" && !(k === "personality" && styled))
    : PERSONAL_TEST_KINDS;
}

/** The settings copy, in plain words. */
export const NEVER_SHOW_COPY = {
  label: "Never show me assessments",
  body: "ApplyNow completes questionnaires and forms for you. If an employer requires a test you must take personally, ApplyNow sets that application aside instead of asking you.",
};

/** The summary's monthly line, counts only; null when there is nothing to say. */
export function setAsideLine(n: number): string | null {
  if (!Number.isFinite(n) || n <= 0) return null;
  return `${n} application${n === 1 ? "" : "s"} set aside: personal assessment required`;
}
