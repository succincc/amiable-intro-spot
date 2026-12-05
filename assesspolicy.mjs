// cert/assess: "Never show me assessments" (profile.assess_never_show, the
// member's own switch, OFF by default; migration 20261213141500).
//
// When ON:
//   - everything automatable stays automatic (the lane and the form engine);
//   - an application stopped at a test the member must take personally (a
//     portal "Take Assessment" step, or a cognitive, skills, coding,
//     personality, video or proctored assessment) is quietly set aside:
//     jobs.status 'skipped', skip_reason SET_ASIDE. Never pressed, never
//     submitted; reopenable from Applications ("Set aside");
//   - an emailed invitation to such a test is closed on the record
//     (closed_reason 'not_needed', executor_reason 'set_aside_personal'), so no
//     reminder, notice or attention item is made for it; reopenable too;
//   - at claim time, a posting that STATES a required personal assessment is
//     set aside before its form opens; one from an employer or hiring system
//     seen requiring one before is only counted (ranked lower: report only).
//
// Pure: no network, nothing printed.

import { consentAllOn } from "./consentall.mjs";
import { workStyleOf } from "./workstyle.mjs";

export const SET_ASIDE = "set aside: personal assessment required";
export const SET_ASIDE_WHY = "set_aside_personal";

/** Kinds the member must take personally (AI never takes them). */
export const PERSONAL_KINDS = new Set(["cognitive", "skills_test", "coding", "personality", "video_interview", "work_sample", "written_questions"]);
/** A work sample or written exercise stays open (the lane completes it) where the member authorized it: their consent to all, or their own switch (assessexec.mjs delegationAuthorized). */
export function personalKindsFor(profile) {
  const kinds = [...PERSONAL_KINDS];
  const on = profile?.assess_delegate === false ? false : profile?.assess_delegate === true || consentAllOn(profile);
  // A personality questionnaire too, where the member's own work style is on file (workstyle.mjs).
  return on ? kinds.filter((k) => k !== "work_sample" && k !== "written_questions" && !(k === "personality" && workStyleOf(profile))) : kinds;
}

/** The member's switch: on only when their record says exactly true (no column: off). */
export const neverShow = (profile) => profile?.assess_never_show === true;

/** An open assessment record the member would have to take personally. */
export function isPersonalRecord(a, profile = null) {
  if (!a || !["invited", "reminded"].includes(a.status)) return false;
  if (a.submission || a.reopened_at) return false; // pressed once, or reopened by the member: never touched again
  if (a.source === "portal") return true; // inside their account: a test the member takes
  return personalKindsFor(profile).includes(String(a.test_kind ?? a.kind ?? ""));
}

/**
 * Whether a posting STATES that a personal assessment is required, in its
 * own words ("candidates must complete a personality assessment", "a
 * cognitive ability test is required"). "May be asked", "optional" and
 * "preferred" do not count.
 */
// A test or an assessment, never an ordinary interview; of video, only the recorded one-way kind (a live call is an interview).
const TEST = "(?:(?:personality|behaviou?ral|cognitive|aptitude|ability|reasoning|skills?|typing|coding|technical|pre-?employment|online|psychometric)\\s+(?:assessment|test|questionnaire|exam|evaluation)s?|(?:one-way|recorded|asynchronous|on-demand)\\s+video\\s+interviews?)";
const NEED = new RegExp(`\\b(?:must|required to|will be required to|are required to|is required to|need to)\\s+(?:complete|take|pass|undergo|sit)\\b[^.\\n]{0,40}\\b${TEST}|\\b${TEST}\\b[^.\\n]{0,30}\\b(?:is|are)\\s+(?:required|mandatory)\\b|\\brequires?\\b[^.\\n]{0,20}\\b(?:the\\s+)?(?:successful\\s+)?completion of (?:an?\\s+|the\\s+)?${TEST}`, "i");
const SOFT = /\b(may|might|could|optional|preferred|if (?:selected|invited)|in some cases)\b/i;

export function statesPersonalAssessment(text) {
  for (const sentence of String(text ?? "").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").split(/(?<=[.;!?])\s+/)) {
    if (sentence.length > 400) continue;
    if (NEED.test(sentence) && !SOFT.test(sentence)) return true;
  }
  return false;
}

/** Employers and hiring systems recorded as requiring a personal assessment: from set-aside or assessment-parked postings. */
export function learnedRequirers(jobs = []) {
  const employers = new Set();
  const systems = {};
  for (const j of jobs ?? []) {
    if (!(j?.skip_reason === SET_ASIDE || (j?.status === "needs_help" && j?.help_reason === "assessment"))) continue;
    if (j.company) employers.add(String(j.company).toLowerCase().trim());
    if (j.ats) systems[j.ats] = (systems[j.ats] ?? 0) + 1;
  }
  return { employers, systems };
}

/** A claimed posting's verdict under the switch: { setAside, why } or { setAside: false, learned }. */
export function claimVerdict(job, { on = false, learned = null } = {}) {
  if (!on) return { setAside: false, learned: false };
  if (job?.assess_reopened_at) return { setAside: false, learned: false }; // the member reopened it
  if (statesPersonalAssessment(job?.description)) return { setAside: true, why: SET_ASIDE };
  const seen = Boolean(learned?.employers?.has(String(job?.company ?? "").toLowerCase().trim()));
  return { setAside: false, learned: seen };
}
