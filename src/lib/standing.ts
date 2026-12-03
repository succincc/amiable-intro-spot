// ============================================================================
// standing.ts: the panel's copy of the standing answers' keys, questions and
// kinds (standing.mjs is the engine's; unit.mjs holds the two to the same
// keys, labels and kinds). A standing answer is the person's own one-time
// answer to a screening question every employer asks in its own words; it
// exists only once they give it, with the time they authorized it.
// ============================================================================

export type StandingKind = "yesno" | "ack" | "number" | "text";
export type StandingKey =
  | "drug_screen"
  | "background_check"
  | "reliable_transportation"
  | "drivers_license"
  | "essential_functions"
  | "lift_pounds"
  | "english"
  | "text_messages"
  | "contact_employer"
  | "accuracy_attestation"
  | "age_21"
  | "interview_recording"
  | "ai_screening"
  | "future_roles"
  | "how_heard"
  | "relative_employers"
  | "relative_former_employers"
  | "unlisted_employers"
  | "contact_employers";

export type StandingEntry = { value: string; at: string };
export type StandingAnswers = Partial<Record<StandingKey, StandingEntry>>;

export const STANDING: Record<StandingKey, { label: string; kind: StandingKind; max?: number }> = {
  drug_screen: {
    label: "If an employer offers you a job, will you take its pre-employment drug screen?",
    kind: "yesno",
  },
  background_check: {
    label:
      "If an employer offers you a job, do you consent to its pre-employment background check?",
    kind: "yesno",
  },
  reliable_transportation: {
    label: "Do you have reliable transportation to and from work?",
    kind: "yesno",
  },
  drivers_license: { label: "Do you hold a valid driver's license?", kind: "yesno" },
  essential_functions: {
    label:
      "Can you perform the essential functions of the jobs you apply for, with or without reasonable accommodation?",
    kind: "yesno",
  },
  lift_pounds: {
    label: "The heaviest weight, in pounds, you can lift and carry at work",
    kind: "number",
  },
  english: { label: "Can you read, write and speak English fluently?", kind: "yesno" },
  text_messages: {
    label:
      "May employers text you about your applications (recruiting messages only, never marketing)?",
    kind: "yesno",
  },
  contact_employer: {
    label: "May an employer contact your current employer before an offer?",
    kind: "yesno",
  },
  accuracy_attestation: {
    label:
      "On each application, may ApplyNow certify for you that the information you gave is true and complete?",
    kind: "ack",
  },
  age_21: { label: "Are you 21 or older?", kind: "yesno" },
  interview_recording: {
    label:
      "May ApplyNow agree for you that an employer may record or transcribe your interviews (as part of its own hiring process)?",
    kind: "ack",
  },
  ai_screening: {
    label:
      "May ApplyNow agree for you that an employer may use an AI or automated tool to review your application?",
    kind: "ack",
  },
  future_roles: {
    label:
      "May ApplyNow agree for you that an employer may keep your application details to consider you for its other or future roles?",
    kind: "ack",
  },
  how_heard: {
    label:
      'How do you want "How did you hear about this job?" answered (for example: Company website, Job board)?',
    kind: "text",
  },
  // The engine's key (standing.mjs, affiliations.mjs): what the person knows of relatives at employers, said once.
  relative_employers: {
    label:
      'Where does a relative or a member of your household work, as far as you know? List the employers, or say "none" (none that you know of) or "unsure".',
    kind: "text",
    max: 400,
  },
  // Question Zero 2.0 (contacts.mjs): the past, and friends and contacts, in the same form.
  relative_former_employers: {
    label:
      'Where did a relative or a member of your household WORK IN THE PAST, as far as you know? List the employers, or say "none" (none that you know of) or "unsure".',
    kind: "text",
    max: 400,
  },
  // Question Zero 2.0 (history.mjs): the complete employment history confirmed once, with its exceptions.
  unlisted_employers: {
    label:
      'Your resume plus the employers you list here are every employer you have ever worked for (as an employee, contractor, consultant, temporary or contingent worker, or intern), including the larger company any of them belonged to. List each employer that is NOT on your resume, or say "none" (your resume lists them all), or "unsure".',
    kind: "text",
    max: 400,
  },
  contact_employers: {
    label:
      'Where do your friends or personal or professional contacts work now, as far as you know? List the employers, or say "none" (none that you know of) or "unsure".',
    kind: "text",
    max: 400,
  },
};

export const STANDING_KEYS = Object.keys(STANDING) as StandingKey[];

const yesNo = (v: unknown): string | null =>
  /^(y|yes|true)$/i.test(String(v ?? "").trim())
    ? "Yes"
    : /^(n|no|false)$/i.test(String(v ?? "").trim())
      ? "No"
      : null;

/** One value as saved for its kind, or null where it is not an answer of that kind. */
export function standingValue(key: StandingKey, v: unknown): string | null {
  const kind = STANDING[key].kind;
  if (kind === "yesno" || kind === "ack") return yesNo(v);
  if (kind === "number") {
    const n = Number(v);
    return Number.isFinite(n) && n >= 0 && n <= 500 ? String(Math.round(n)) : null;
  }
  const t = String(v ?? "")
    .trim()
    .slice(0, STANDING[key].max ?? 80);
  return t || null;
}

/**
 * The person's standing answers with `given` applied (null removes one),
 * each set now: { ok, answers } or { ok: false, error }. Pure.
 */
export function withStanding(
  current: unknown,
  given: Record<string, unknown>,
  now = new Date(),
): { ok: true; answers: StandingAnswers } | { ok: false; error: string } {
  const out: StandingAnswers =
    current && typeof current === "object" && !Array.isArray(current)
      ? { ...(current as StandingAnswers) }
      : {};
  for (const [k, v] of Object.entries(given ?? {})) {
    if (!(k in STANDING)) return { ok: false, error: `Not a standing question: ${k}` };
    const key = k as StandingKey;
    if (v === null) {
      delete out[key];
      continue;
    }
    const value = standingValue(key, v);
    if (value === null) return { ok: false, error: `Not an answer to: ${STANDING[key].label}` };
    out[key] = { value, at: now.toISOString() };
  }
  return { ok: true, answers: out };
}
