// ============================================================================
// onboardflow.ts — the 17-step onboarding (docs/genesis/roles.md): the steps,
// which are optional, the path a person takes (the full flow for a new
// member; "a few new things" for a member who already finished setting up),
// how Continue / Back / Skip / Save and Exit move through them, what each
// step may write, and what is prefilled from the record.
//
// Pure: no imports, nothing read or written.
//
// Protected answers (work authorization, sponsorship, citizenship, age,
// background check, relocation, restrictive agreements, self-identification)
// are NEVER written here: the work authorization step uses the existing
// U.S. questions (workauth.functions.ts confirmWorkAuthorization /
// workAuthState), and the foundation step the existing review
// (review.functions.ts listReview / saveReview); both keep who said what.
// Nothing is assumed for the person; a blank stays blank.
//
// The first beta tester's pass (5 Dec 2026): the product introduction is shown
// before sign-up (routes/index.tsx), not as a step here; Calendar and calls
// stay in Settings only; the two U.S. questions START asks are a step of their
// own, so Home is ready for START when the flow ends.
// ============================================================================

export const ONBOARDING_VERSION = 1;

export type StepId =
  | "welcome"
  | "contact"
  | "home"
  | "resume"
  | "history"
  | "background"
  | "pay"
  | "employment_types"
  | "distance"
  | "search_mode"
  | "work_auth"
  | "foundation"
  | "gmail"
  | "boards"
  | "ai"
  | "review"
  | "enter";

export type Step = {
  id: StepId;
  title: string;
  optional: boolean;
  /** Profile columns this step may write (plain, unprotected). */
  profile?: string[];
  /** search_config columns this step may write. */
  search?: string[];
  /** Values the server acts on itself rather than storing as fields (the mode, the authorization). */
  handled?: string[];
  /** The existing server functions the screen uses. */
  uses: string[];
};

/**
 * A LinkedIn profile link (linkedin.com/in/<name>) in canonical form, or "" where the text holds none: what the
 * person typed, or their own resume's (linkedinlink.mjs is the engine's copy). Many application forms require it
 * (5 Dec 2026: ~300 stopped in one night). Pure.
 */
export function linkedinFrom(text: string): string {
  const m = String(text ?? "").match(
    /(?:https?:\/\/)?(?:[a-z]{2,3}\.)?linkedin\.com\/in\/([A-Za-z0-9\-_%]{3,100})\/?/i,
  );
  return m ? `https://www.linkedin.com/in/${m[1]}` : "";
}

export const STEPS: Step[] = [
  { id: "welcome", title: "Welcome to ApplyNow", optional: false, uses: [] },
  {
    id: "contact",
    title: "Your name and contact details",
    optional: false,
    profile: ["full_name", "preferred_name", "email", "phone", "linkedin_url"],
    uses: [],
  },
  {
    id: "home",
    title: "Where you live",
    optional: false,
    profile: ["address", "city", "state", "postal_code", "country"],
    uses: [],
  },
  { id: "resume", title: "Your resume", optional: false, uses: ["afterResume"] },
  { id: "history", title: "Your work history", optional: false, uses: ["listReview"] },
  {
    id: "background",
    title: "Education, experience, certifications and skills",
    optional: false,
    profile: ["education_level", "years_experience"],
    uses: [],
  },
  { id: "pay", title: "Your minimum pay", optional: false, profile: ["salary_min"], uses: [] },
  {
    id: "employment_types",
    title: "The kinds of work you want",
    optional: false,
    search: ["employment_types"],
    uses: [],
  },
  {
    id: "distance",
    title: "How far you will travel, and remote work",
    optional: false,
    search: ["radius_miles", "include_remote", "remote_only"],
    uses: [],
  },
  {
    id: "search_mode",
    title: "Targeted, Eligible, or Both",
    optional: false,
    handled: ["mode"],
    uses: ["getEligibleRoles", "setSearchMode", "setEligibleRole", "addEligibleRole"],
  },
  {
    id: "work_auth",
    title: "Your work authorization",
    optional: false,
    uses: ["workAuthState", "confirmWorkAuthorization"],
  },
  {
    id: "foundation",
    title: "The questions every application asks",
    optional: false,
    uses: ["listReview", "saveReview", "getFoundation"],
  },
  { id: "gmail", title: "Connect Gmail", optional: false, uses: [] },
  { id: "boards", title: "Job board accounts", optional: true, uses: [] },
  { id: "ai", title: "Your own AI", optional: true, uses: ["aiKeyStatus", "saveAiKey"] },
  {
    id: "review",
    title: "Review and authorize",
    optional: false,
    handled: ["authorize"],
    uses: ["getJourney"],
  },
  { id: "enter", title: "Enter ApplyNow", optional: false, uses: [] },
];

export const STEP_IDS = STEPS.map((s) => s.id);
export const stepOf = (id: string) => STEPS.find((s) => s.id === id) ?? null;

/**
 * Steps a saved record may still name that are no longer asked, each with the
 * step it resumes on: "Calendar and calls" (Settings only now) and the
 * introduction (shown before sign-up now). Never back to the first step.
 */
export const RETIRED_STEPS: Readonly<Record<string, StepId>> = {
  calendar: "review",
  intro: "enter",
};

/** The step after `id` on a path, or null (the last, or not on it). */
export function stepAfter(id: string, steps: readonly StepId[] = STEP_IDS): StepId | null {
  const i = steps.indexOf(id as StepId);
  return i >= 0 && i < steps.length - 1 ? (steps[i + 1] as StepId) : null;
}

export type Path = "full" | "new_things";

/** A member who finished setting up before this flow: resume, titles and name on file. */
export function alreadySetUp(f: { resume: boolean; titles: number; name: boolean }): boolean {
  return f.resume && f.titles > 0 && f.name;
}

/**
 * The steps on a person's path. A member who already finished is never sent
 * through the full flow again: only what is new (the search mode), the two
 * U.S. questions where either is unanswered, and the foundational questions
 * still open, then in.
 */
export function stepsFor(path: Path, { foundationOpen = 0, workAuthOpen = 0 } = {}): StepId[] {
  if (path === "full") return STEP_IDS;
  return [
    "search_mode",
    ...(workAuthOpen > 0 ? (["work_auth"] as StepId[]) : []),
    ...(foundationOpen > 0 ? (["foundation"] as StepId[]) : []),
    "enter",
  ];
}

/**
 * The step that collects one thing START still needs (journey.ts
 * startPreconditions: a precondition's key and one of its missing phrases),
 * or null where no step can (the owner's approval). The review step offers
 * it, so the flow does not end with Home asking for something it could have.
 */
export function stepForMissing(key: string, missing: string): StepId | null {
  switch (key) {
    case "resume":
      return "resume";
    case "email":
      return "gmail";
    case "preferences":
      return /job title/i.test(missing) ? "search_mode" : "home";
    case "confirm":
      if (/united states|sponsorship/i.test(missing)) return "work_auth";
      if (/full name|email address|phone/i.test(missing)) return "contact";
      return "foundation";
    default:
      return null;
  }
}

export type FlowState = {
  path: Path;
  step: StepId;
  done: StepId[];
  skipped: StepId[];
  completedAt: string | null;
};

export type FlowAction = "continue" | "back" | "skip" | "exit" | "goto";

export type Moved = { ok: true; state: FlowState } | { ok: false; message: string };

/** Continue, Back, Skip (optional steps only), Save and Exit, or go to a step already reached. */
export function move(
  state: FlowState,
  action: FlowAction,
  steps: StepId[],
  target?: string,
  now = new Date(),
): Moved {
  const at = steps.indexOf(state.step);
  const here = at < 0 ? 0 : at;
  const current = steps[here] as StepId;
  const uniq = (a: StepId[]) => [...new Set(a)];
  switch (action) {
    case "exit":
      return { ok: true, state: { ...state, step: current } };
    case "back":
      return { ok: true, state: { ...state, step: steps[Math.max(0, here - 1)] as StepId } };
    case "goto": {
      const i = steps.indexOf(target as StepId);
      if (i < 0) return { ok: false, message: "That step is not on your path." };
      const reached =
        i <= here ||
        steps.slice(0, i).every((s) => state.done.includes(s) || state.skipped.includes(s));
      if (!reached) return { ok: false, message: "Finish the steps before it first." };
      return { ok: true, state: { ...state, step: steps[i] as StepId } };
    }
    case "skip": {
      if (!stepOf(current)?.optional) return { ok: false, message: "This step cannot be skipped." };
      const next = steps[Math.min(steps.length - 1, here + 1)] as StepId;
      return {
        ok: true,
        state: {
          ...state,
          step: next,
          skipped: uniq([...state.skipped, current]),
          done: state.done.filter((d) => d !== current),
        },
      };
    }
    case "continue": {
      const done = uniq([...state.done, current]);
      const skipped = state.skipped.filter((s) => s !== current);
      const last = here >= steps.length - 1;
      const next = last ? current : (steps[here + 1] as StepId);
      return {
        ok: true,
        state: {
          ...state,
          step: next,
          done,
          skipped,
          completedAt: last ? (state.completedAt ?? now.toISOString()) : state.completedAt,
        },
      };
    }
    default:
      return { ok: false, message: "Unknown action." };
  }
}

// ---------------------------------------------------------------------------
// What a step may write.
// ---------------------------------------------------------------------------
const PROTECTED = new Set([
  "work_authorized",
  "needs_sponsorship",
  "citizenship",
  "over_18",
  "date_of_birth",
  "can_background_check",
  "willing_to_relocate",
  "veteran_status",
  "disability_status",
  "gender",
  "race_ethnicity",
  "hispanic_latino",
  "standing_answers",
  "autopilot",
  "daily_cap",
]);

const EMPLOYMENT = new Set([
  "seasonal",
  "contract_to_hire",
  "full_time",
  "part_time",
  "contract",
  "temporary",
  "internship",
  "per_diem",
]);

export type Patch = { profile: Record<string, unknown>; search: Record<string, unknown> };

/**
 * The values a step's screen sent, as the writes it may make: only that
 * step's own fields, typed and bounded. A protected answer is refused here
 * (it goes through the review, which records it as the person's own).
 * A field left out or blank is not written: nothing is cleared or assumed.
 */
export function patchFor(
  id: string,
  values: Record<string, unknown> | null | undefined,
): { ok: true; patch: Patch } | { ok: false; message: string } {
  const step = stepOf(id);
  if (!step) return { ok: false, message: "Unknown step." };
  const patch: Patch = { profile: {}, search: {} };
  for (const [k, v] of Object.entries(values ?? {})) {
    if (PROTECTED.has(k))
      return {
        ok: false,
        message: `"${k}" is answered in the review step, where it is kept as your own answer.`,
      };
    if (v === undefined || v === null || (typeof v === "string" && !v.trim())) continue;
    if (step.handled?.includes(k)) continue;
    if (step.profile?.includes(k)) {
      if (k === "years_experience") {
        const n = Number(v);
        if (!Number.isFinite(n) || n < 0 || n > 70)
          return { ok: false, message: "Years of experience must be between 0 and 70." };
        patch.profile[k] = Math.round(n);
      } else if (k === "linkedin_url") {
        const link = linkedinFrom(String(v));
        if (!link)
          return { ok: false, message: "Enter your LinkedIn profile link, like linkedin.com/in/your-name." };
        patch.profile[k] = link;
      } else if (k === "salary_min") {
        const n = Number(String(v).replace(/[$,\s]/g, ""));
        if (!Number.isFinite(n) || n < 0 || n > 2_000_000)
          return { ok: false, message: "Enter your minimum pay as a yearly amount." };
        patch.profile[k] = Math.round(n);
      } else {
        patch.profile[k] = String(v).replace(/\s+/g, " ").trim().slice(0, 200);
      }
    } else if (step.search?.includes(k)) {
      if (k === "employment_types") {
        const list = (Array.isArray(v) ? v : [v])
          .map((x) =>
            String(x)
              .toLowerCase()
              .replace(/[\s-]+/g, "_"),
          )
          .filter((x) => EMPLOYMENT.has(x));
        if (!list.length) return { ok: false, message: "Choose at least one kind of work." };
        patch.search[k] = [...new Set(list)];
      } else if (k === "radius_miles") {
        const n = Number(v);
        if (!Number.isFinite(n) || n < 0 || n > 500)
          return { ok: false, message: "Travel distance must be between 0 and 500 miles." };
        patch.search[k] = Math.round(n);
      } else {
        if (typeof v !== "boolean") return { ok: false, message: `"${k}" is yes or no.` };
        patch.search[k] = v;
      }
    } else {
      return { ok: false, message: `"${k}" is not saved on this step.` };
    }
  }
  return { ok: true, patch };
}

/** What a step shows already filled in, from what is on the record (never a protected answer). */
/**
 * Years of work from the work history (Tim, 5 Dec: "first job 2020 to now 2026, even in different roles, is 6
 * years"): from the earliest start year on record to this year; null without a dated role. Pure.
 */
export function yearsFromHistory(
  roles: Array<{ start_date?: unknown }> | null | undefined,
  now: Date = new Date(),
): number | null {
  const years = (roles ?? [])
    .map((r) => Number((String(r?.start_date ?? "").match(/\b(19[5-9]\d|20\d\d)\b/) ?? [])[1]))
    .filter((y) => Number.isFinite(y) && y <= now.getFullYear());
  if (!years.length) return null;
  return Math.max(0, now.getFullYear() - Math.min(...years));
}

export function prefill(
  profile: Record<string, unknown> | null,
  search: Record<string, unknown> | null,
  history: Array<{ start_date?: unknown }> | null = null,
  now: Date = new Date(),
): Partial<Record<StepId, Record<string, unknown>>> {
  const pick = (src: Record<string, unknown> | null, keys: string[] = []) =>
    Object.fromEntries(
      keys
        .filter(
          (k) => src?.[k] !== null && src?.[k] !== undefined && String(src?.[k]).trim() !== "",
        )
        .map((k) => [k, src?.[k]]),
    );
  const out: Partial<Record<StepId, Record<string, unknown>>> = {};
  for (const s of STEPS) {
    const v: Record<string, unknown> = { ...pick(profile, s.profile), ...pick(search, s.search) };
    // Their LinkedIn link as their own resume writes it, where they have not saved one.
    if (s.profile?.includes("linkedin_url") && v["linkedin_url"] === undefined) {
      const link = linkedinFrom(String(profile?.["resume_text"] ?? ""));
      if (link) v["linkedin_url"] = link;
    }
    // Years of experience from the work history where the person has not said.
    if (s.profile?.includes("years_experience") && v["years_experience"] === undefined) {
      const y = yearsFromHistory(history, now);
      if (y !== null) v["years_experience"] = y;
    }
    if (Object.keys(v).length) out[s.id] = v;
  }
  return out;
}
