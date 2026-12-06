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
  | "contact_employers"
  | "gender_if_required"
  | "school_dates";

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
  },  // The engine's key (standing.mjs, selfid.mjs): the member's own pick for a form that requires a gender and gives no
  // way to decline. Asked once at setup (foundation.server.ts) only of a member who declines or never chose.
  gender_if_required: {
    label:
      'If a form requires a gender and gives no way to decline, which should we pick: Male, Female or Non-binary? (Optional. Used only on those forms; wherever a form lets you decline, you still decline.)',
    kind: "text",
    max: 40,
  },
  // The engine's key (standing.mjs, edublock.mjs): the school dates a form's education block requires, where the
  // resume does not state them. Asked once at setup (foundation.server.ts), never typed anywhere else.
  school_dates: {
    label:
      'When did you start and finish school (your highest degree or diploma)? Month and year, for example "Sep 2006 to May 2010". Used only where a form requires those dates.',
    kind: "text",
    max: 80,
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

// ============================================================================
// The owner's defaults (owner's decisions of 5 Dec 2026), as the engine's standingdefaults.mjs (unit.mjs holds the two
// equal). Every member is taken to have given these answers until they change them in Profile; none is written to the
// database and none is asked as a question (onboarding, the Questions page, "What we will say for you"). An answer the
// person gave always wins.
// ============================================================================

/** From when a default counts: the time the complete-history wording came to name the larger company (answerpath.ts GROUP_WORDING_AT). */
export const STANDING_DEFAULT_AT = "2026-11-30T14:00:00Z";

export const STANDING_DEFAULTS: Partial<Record<StandingKey, string>> = {
  unlisted_employers: "none",
  relative_employers: "none",
  relative_former_employers: "none",
  contact_employers: "none",
  accuracy_attestation: "Yes",
  ai_screening: "Yes",
  future_roles: "Yes",
  interview_recording: "Yes",
  how_heard: "Company website",
};

/** Profile, "Employment history statements": the four lists, in the order they are shown. */
export const EMPLOYMENT_STATEMENT_KEYS: StandingKey[] = [
  "unlisted_employers",
  "relative_employers",
  "relative_former_employers",
  "contact_employers",
];

/** Profile, "Standing answers": the consents given at sign-up and how-heard, then the age read from the date of birth. */
export const DEFAULT_STANDING_KEYS: StandingKey[] = [
  "ai_screening",
  "future_roles",
  "interview_recording",
  "accuracy_attestation",
  "how_heard",
];

/** Answered from the date of birth on file, never asked while one is there (the engine's DOB_DERIVED_KEYS). */
export const DOB_DERIVED_KEYS: StandingKey[] = ["age_21"];

/** The one line where a member asks for an account (src/routes/index.tsx): the consents given on their behalf. */
export const SIGNUP_CONSENT_LINE =
  "By requesting access you authorize ApplyNow to agree on your behalf that employers may use automated tools to review your application, keep your details for other roles and record your interviews, and to certify that the information you provide is true. You can change these in Profile.";

/** Profile's note above the employment history statements. */
export const EMPLOYMENT_DEFAULTS_NOTE =
  "ApplyNow assumes your résumé lists every employer you have worked for, and answers 'unsure' about where relatives and contacts work. Change these if they are not right for you.";

/** The default for one key where the person said nothing, or null (none, or they said otherwise). As standingdefaults.mjs. */
export function standingDefault(
  key: StandingKey,
  statements?: Record<string, string> | null,
): (StandingEntry & { assumed: true }) | null {
  const value = STANDING_DEFAULTS[key];
  if (value === undefined) return null;
  if (key === "unlisted_employers" && statements?.["resume_complete"] === "No") return null;
  return { value, at: STANDING_DEFAULT_AT, assumed: true };
}

/** One answer as given: a value and a time that reads (as the engine's standingOf), else null. */
export function givenStanding(raw: unknown, key: StandingKey): StandingEntry | null {
  const all = raw && typeof raw === "object" && !Array.isArray(raw) ? (raw as Record<string, unknown>) : {};
  const e = all[key] as { value?: unknown; at?: unknown } | undefined;
  if (!e || typeof e !== "object") return null;
  const value = standingValue(key, e.value);
  const at = String(e.at ?? "").trim();
  if (value === null || !at || !Number.isFinite(Date.parse(at))) return null;
  return { value, at };
}

/** The answer that stands for one key: the person's own, else the owner's default (`assumed`), else null. */
export function effectiveStanding(
  raw: unknown,
  key: StandingKey,
  statements?: Record<string, string> | null,
): (StandingEntry & { assumed: boolean }) | null {
  const own = givenStanding(raw, key);
  if (own) return { ...own, assumed: false };
  return standingDefault(key, statements);
}

/** Whether a standing key may be asked as a question: never one the owner's default answers, nor the age while a date of birth is on file. */
export function standingAskable(key: string, { dobOnFile = false }: { dobOnFile?: boolean } = {}): boolean {
  if (key in STANDING_DEFAULTS) return false;
  if (dobOnFile && (DOB_DERIVED_KEYS as string[]).includes(key)) return false;
  return true;
}

/** "Are you 21 or older?" from a date of birth (MM/DD/YYYY or YYYY-MM-DD) at `now`: "Yes", "No", or null without one. */
export function age21FromBirth(dob: unknown, now = new Date()): "Yes" | "No" | null {
  const m = String(dob ?? "")
    .trim()
    .match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$|^(\d{4})-(\d{1,2})-(\d{1,2})$/);
  if (!m) return null;
  const [y, mo, d] = m[3]
    ? [Number(m[3]), Number(m[1]), Number(m[2])]
    : [Number(m[4]), Number(m[5]), Number(m[6])];
  if (y < 1900 || mo < 1 || mo > 12 || d < 1 || d > 31) return null;
  const born = new Date(Date.UTC(y, mo - 1, d));
  if (born.getUTCMonth() !== mo - 1 || born.getTime() > now.getTime()) return null;
  let age = now.getUTCFullYear() - y;
  if (now.getUTCMonth() + 1 < mo || (now.getUTCMonth() + 1 === mo && now.getUTCDate() < d)) age--;
  return age >= 21 ? "Yes" : "No";
}

/**
 * Owner (5 Dec 2026, a major bug): employer accounts are made, and a portal's password may be reset through the
 * member's own mailbox (at most once a week per portal), for every member, existing ones included, unless they turned
 * it off in Settings, as the engine (standing.mjs accountsOn, recoveryOn). The columns' old default (false) no longer
 * means off: turning a switch off records standing_answers.<key> = "Yes"; turning it on writes the column true and
 * removes it.
 */
export const ACCOUNTS_OPT_OUT = "accounts_opt_out";
export const RECOVERY_OPT_OUT = "recovery_opt_out";
type Row = Record<string, unknown> | null | undefined;
export function optedOut(profile: Row, key: string): boolean {
  const raw = profile?.["standing_answers"] as Record<string, unknown> | null | undefined;
  const o = raw && typeof raw === "object" ? raw[key] : undefined;
  const v = o && typeof o === "object" ? (o as { value?: unknown }).value : o;
  return v !== undefined && v !== null && String(v).trim().toLowerCase() === "yes";
}
export function accountsOn(profile: Row): boolean {
  return profile?.["create_accounts"] === true || !optedOut(profile, ACCOUNTS_OPT_OUT);
}
export function recoveryOn(profile: Row): boolean {
  return profile?.["account_recovery"] === true || !optedOut(profile, RECOVERY_OPT_OUT);
}
/** standing_answers with a switch's opt-out set (off) or removed (on); every other answer kept. */
export function withOptOut(standing: unknown, key: string, on: boolean, at = new Date().toISOString()): Record<string, unknown> {
  const base = standing && typeof standing === "object" && !Array.isArray(standing) ? { ...(standing as Record<string, unknown>) } : {};
  if (on) delete base[key];
  else base[key] = { value: "Yes", at };
  return base;
}
export function withAccountsChoice(standing: unknown, on: boolean, at = new Date().toISOString()): Record<string, unknown> {
  return withOptOut(standing, ACCOUNTS_OPT_OUT, on, at);
}

/**
 * "Consent to all options on my behalf" (owner, 5 Dec 2026; consentall.mjs is the engine's copy). The member's dated
 * choice, kept as their standing answer `consent_all`: with it, every consent an application asks for is given for
 * them, except anything that costs money or asks for payment details; their own No to one consent still wins.
 */
export const CONSENT_ALL = "consent_all";
export function consentAllOn(profile: Row): boolean {
  const raw = profile?.["standing_answers"] as Record<string, unknown> | null | undefined;
  const o = raw && typeof raw === "object" ? (raw[CONSENT_ALL] as { value?: unknown; at?: unknown } | undefined) : undefined;
  const v = o && typeof o === "object" ? o.value : o;
  const at = o && typeof o === "object" ? Date.parse(String(o.at ?? "")) : NaN;
  return String(v ?? "").trim().toLowerCase() === "yes" && Number.isFinite(at);
}
export function withConsentAll(standing: unknown, on: boolean, at = new Date().toISOString()): Record<string, unknown> {
  const base = standing && typeof standing === "object" && !Array.isArray(standing) ? { ...(standing as Record<string, unknown>) } : {};
  base[CONSENT_ALL] = { value: on ? "Yes" : "No", at };
  return base;
}

// "Complete assessments for me" (owner, 5 Dec 2026): on by default, on the consent screen; consentall.mjs assessAutoOn.
export const ASSESS_AUTO = "assess_auto";
export function assessAutoOn(profile: Row): boolean {
  if ((profile as Record<string, unknown> | null)?.["assess_delegate"] === false) return false;
  const raw = profile?.["standing_answers"] as Record<string, unknown> | null | undefined;
  const o = raw && typeof raw === "object" ? (raw[ASSESS_AUTO] as { value?: unknown } | undefined) : undefined;
  const v = o && typeof o === "object" ? o.value : o;
  return String(v ?? "").trim().toLowerCase() !== "no";
}
export function withAssessAuto(standing: unknown, on: boolean, at = new Date().toISOString()): Record<string, unknown> {
  const base = standing && typeof standing === "object" && !Array.isArray(standing) ? { ...(standing as Record<string, unknown>) } : {};
  base[ASSESS_AUTO] = { value: on ? "Yes" : "No", at };
  return base;
}
