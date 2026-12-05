// ============================================================================
// onboardflow.server.ts — onboarding progress with the person's own client,
// saved on every step in member_setup (migration 20261213140000) so closing
// the browser or switching devices resumes on the same step. A member who
// had already finished setting up gets the short "a few new things" path and
// is never sent through the whole flow again. Feature-detected: without the
// table, getFlow answers { ready: false } and nothing is written.
// ============================================================================

import {
  alreadySetUp,
  move,
  ONBOARDING_VERSION,
  patchFor,
  prefill,
  RETIRED_STEPS,
  stepOf,
  STEPS,
  stepsFor,
  type FlowAction,
  type FlowState,
  type Path,
  type StepId,
} from "@/lib/onboardflow";
import { readSetup } from "@/lib/eligible.server";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Db = any;

type Row = {
  onboarding_path?: string | null;
  onboarding_step?: string | null;
  onboarding_done?: string[] | null;
  onboarding_skipped?: string[] | null;
  onboarding_completed_at?: string | null;
  onboarding_version?: number | null;
  intro_seen_at?: string | null;
  search_mode?: string | null;
};

export type PrefillValue = string | number | boolean | string[] | null;

export type FlowView = {
  ready: boolean;
  version: number;
  path: Path;
  steps: Array<{
    id: StepId;
    title: string;
    optional: boolean;
    done: boolean;
    skipped: boolean;
    uses: string[];
  }>;
  current: StepId;
  completedAt: string | null;
  introSeen: boolean;
  prefill: Record<string, Record<string, PrefillValue>>;
  /** Open foundational items (the review's facts and statements not yet the person's own), by name only. */
  foundationOpen: string[];
};

async function facts(db: Db) {
  const { data: profile } = await db.from("profile").select("*").eq("id", 1).maybeSingle();
  const { data: search } = await db
    .from("search_config")
    .select("titles,employment_types,radius_miles,include_remote,remote_only")
    .eq("id", 1)
    .maybeSingle();
  // The work history's start dates, for the years of experience where the person has not said (prefill).
  // Never in the way: without the table (or the read), there is simply no suggestion.
  let history: unknown[] = [];
  try {
    const r = await db.from("experience").select("start_date").limit(60);
    history = (r?.data ?? []) as unknown[];
  } catch {
    history = [];
  }
  return {
    profile: (profile ?? null) as Record<string, unknown> | null,
    search: (search ?? null) as Record<string, unknown> | null,
    history: (history ?? []) as Array<{ start_date?: unknown }>,
  };
}

/** The foundational items still open, from the existing review (names only); [] when it cannot be read. */
async function openFoundation(db: Db | null): Promise<string[]> {
  if (!db) return [];
  try {
    // The facts only (profile and marks): the same classes as the whole review's, without reading every parked
    // posting, answer and employer on each step (Tim, 5 Dec: Continue was slow).
    const [{ loadProfile, loadMarks }, { openFactNames }] = await Promise.all([
      import("@/lib/review.server"),
      import("@/lib/review"),
    ]);
    const [profile, marks] = await Promise.all([loadProfile(db), loadMarks(db)]);
    const out: string[] = openFactNames(profile, marks.marks);
    // Question Zero 2.0: the same one-time facts as "Confirm these once" (the pass's, and the universal ones a new
    // member confirms before any pass), by their ask, most applications released first.
    try {
      const { readFoundation } = await import("@/lib/foundation.server");
      const f = await readFoundation(db);
      for (const i of f.items) if (!i.answeredSincePass && !out.includes(i.ask)) out.push(i.ask);
    } catch {
      /* the review's facts alone, as before */
    }
    return out.slice(0, 40);
  } catch {
    return [];
  }
}

/**
 * How many of the two U.S. questions START asks (journey.ts WORK_AUTH_QUESTIONS)
 * the person has not answered as their own, read as START reads them
 * (journey.server.ts: the profile's column confirmed in review_marks); null
 * where that cannot be read.
 */
async function openWorkAuth(db: Db): Promise<number | null> {
  try {
    const [{ data: profile, error }, marks] = await Promise.all([
      db.from("profile").select("work_authorized,needs_sponsorship").eq("id", 1).maybeSingle(),
      db
        .from("review_marks")
        .select("item,state,value")
        .in("item", ["fact:work_authorized", "fact:needs_sponsorship"])
        .limit(10),
    ]);
    if (error || marks?.error) return null;
    const { confirmedFact } = await import("@/lib/provenance");
    const rows = (marks?.data ?? []) as Array<{
      item: string;
      state: string;
      value: string | null;
    }>;
    return ["work_authorized", "needs_sponsorship"].filter(
      (f) => !confirmedFact(f, (profile ?? null) as Record<string, unknown> | null, rows),
    ).length;
  } catch {
    return null;
  }
}

function stateOf(row: Row | null, path: Path, steps: StepId[]): FlowState {
  const saved = String(row?.onboarding_step ?? "");
  // A step no longer asked resumes on the one that took its place, never on the first.
  const retired = RETIRED_STEPS[saved];
  const step = steps.includes(saved as StepId)
    ? (saved as StepId)
    : retired && steps.includes(retired)
      ? retired
      : (steps[0] as StepId);
  return {
    path,
    step,
    done: ((row?.onboarding_done ?? []) as StepId[]).filter((s) => steps.includes(s)),
    skipped: ((row?.onboarding_skipped ?? []) as StepId[]).filter((s) => steps.includes(s)),
    completedAt: row?.onboarding_completed_at ?? null,
  };
}

async function where(db: Db, reviewDb: Db | null) {
  const setup = await readSetup(db);
  if (!setup.ready) return null;
  const row = (setup.row ?? null) as Row | null;
  const f = await facts(db);
  const [open, workAuthOpen] = await Promise.all([openFoundation(reviewDb), openWorkAuth(db)]);
  let path: Path =
    row?.onboarding_path === "full" || row?.onboarding_path === "new_things"
      ? row.onboarding_path
      : "full";
  if (!row?.onboarding_path) {
    const titles = Array.isArray(f.search?.["titles"])
      ? (f.search?.["titles"] as unknown[]).length
      : 0;
    const resume =
      String(f.profile?.["resume_text"] ?? "").trim().length >= 200 ||
      !!f.profile?.["resume_file_path"];
    if (alreadySetUp({ resume, titles, name: !!String(f.profile?.["full_name"] ?? "").trim() }))
      path = "new_things";
  }
  // Once the short path has reached the foundation (or work authorization)
  // step it keeps it, even after the last open item is answered there.
  const seen = [
    row?.onboarding_step,
    ...(row?.onboarding_done ?? []),
    ...(row?.onboarding_skipped ?? []),
  ];
  const steps = stepsFor(path, {
    foundationOpen: open.length || (seen.includes("foundation") ? 1 : 0),
    workAuthOpen: workAuthOpen || (seen.includes("work_auth") ? 1 : 0),
  });
  return { row, f, open, workAuthOpen, path, steps, state: stateOf(row, path, steps) };
}

function view(
  w: NonNullable<Awaited<ReturnType<typeof where>>>,
  state: FlowState,
  introSeen: boolean,
): FlowView {
  return {
    ready: true,
    version: ONBOARDING_VERSION,
    path: w.path,
    steps: w.steps.map((id) => {
      const s = stepOf(id) ?? STEPS[0]!;
      return {
        id,
        title: s.title,
        optional: s.optional,
        done: state.done.includes(id),
        skipped: state.skipped.includes(id),
        uses: s.uses,
      };
    }),
    current: state.step,
    completedAt: state.completedAt,
    introSeen,
    prefill: prefill(w.f.profile, w.f.search, w.f.history) as Record<string, Record<string, PrefillValue>>,
    foundationOpen: w.open,
  };
}

const NOT_READY: FlowView = {
  ready: false,
  version: ONBOARDING_VERSION,
  path: "full",
  steps: [],
  current: "welcome",
  completedAt: null,
  introSeen: false,
  prefill: {},
  foundationOpen: [],
};

/** `reviewDb`: the session-bound client the review reads with (review.functions.ts), for the open foundational items. */
export async function getFlow(db: Db, reviewDb: Db | null = null): Promise<FlowView> {
  const w = await where(db, reviewDb);
  if (!w) return NOT_READY;
  return view(w, w.state, !!w.row?.intro_seen_at);
}

async function saveRow(db: Db, fields: Record<string, unknown>) {
  const { error } = await db
    .from("member_setup")
    .upsert({ ...fields, updated_at: new Date().toISOString() }, { onConflict: "user_id" });
  if (error) throw new Error(error.message);
}

/**
 * One step's Continue, Back, Skip, Save and Exit (or a jump back to a step
 * reached): writes that step's own fields (when continuing or saving), then
 * the progress, both before answering, so another device resumes here.
 */
export async function saveStep(
  db: Db,
  input: {
    step: string;
    action: FlowAction;
    values?: Record<string, unknown> | null;
    target?: string;
  },
  reviewDb: Db | null = null,
): Promise<{ ok: true; flow: FlowView } | { ok: false; message: string }> {
  const w = await where(db, reviewDb);
  if (!w) return { ok: false, message: "Onboarding is not set up on this database yet." };
  if (input.step !== w.state.step && input.action !== "goto") {
    return {
      ok: false,
      message:
        "This step was already moved on from another device. Reload to continue where you are.",
    };
  }
  if (
    (input.action === "continue" || input.action === "exit") &&
    input.values &&
    Object.keys(input.values).length
  ) {
    const p = patchFor(input.step, input.values);
    if (!p.ok) return p;
    if (Object.keys(p.patch.profile).length) {
      const { error } = await db.from("profile").update(p.patch.profile).eq("id", 1);
      if (error) return { ok: false, message: error.message };
    }
    if (Object.keys(p.patch.search).length) {
      const { error } = await db
        .from("search_config")
        .update({ ...p.patch.search, updated_at: new Date().toISOString() })
        .eq("id", 1);
      if (error) return { ok: false, message: error.message };
    }
  }
  if (input.action === "continue" && input.step === "resume") {
    const { data } = await db
      .from("profile")
      .select("resume_text,resume_file_path")
      .eq("id", 1)
      .maybeSingle();
    if (String(data?.resume_text ?? "").trim().length < 200 && !data?.resume_file_path) {
      return {
        ok: false,
        message: "Upload your resume first; it is read for your work history and roles.",
      };
    }
  }
  // The owner's rule (5 Dec 2026): work experience and education are required in onboarding (a resume that filled
  // them in has already met it). At least one job (part-time, seasonal, babysitting and volunteering count); the
  // highest level of education and the years of work (0 is an answer).
  if (input.action === "continue" && input.step === "history") {
    const { count, error } = await db.from("experience").select("id", { count: "exact", head: true });
    if (!error && !count) {
      return {
        ok: false,
        message:
          "Add at least one job first. Part-time, seasonal, babysitting and volunteering all count, and Expand this job writes it up for you.",
      };
    }
  }
  if (input.action === "continue" && input.step === "background") {
    const { data, error } = await db.from("profile").select("education_level,years_experience").eq("id", 1).maybeSingle();
    if (!error && !String(data?.education_level ?? "").trim()) {
      return { ok: false, message: "Choose your highest level of education first (high school counts)." };
    }
    if (!error && (data?.years_experience === null || data?.years_experience === undefined)) {
      return { ok: false, message: "Enter your years of work experience first (0 is fine)." };
    }
  }
  if (input.action === "continue" && input.step === "search_mode") {
    const mode = String(input.values?.["mode"] ?? w.row?.search_mode ?? "targeted");
    const { setMode } = await import("@/lib/eligible.server");
    const r = await setMode(db, mode as "targeted" | "eligible" | "both");
    if (!r.ok) return { ok: false, message: r.message ?? "The search mode was not saved." };
  }
  // The two U.S. questions are answered on their own screen (confirmWorkAuthorization),
  // each as the person's own Yes or No; Continue waits for both (START does too).
  if (input.action === "continue" && input.step === "work_auth" && w.workAuthOpen) {
    return {
      ok: false,
      message:
        "Answer both questions with Yes or No first. Nothing is assumed for you, and applications that ask wait for your answer.",
    };
  }
  if (
    input.action === "continue" &&
    input.step === "review" &&
    input.values?.["authorize"] !== true
  ) {
    return { ok: false, message: "Confirm that ApplyNow may apply for you before continuing." };
  }
  const moved = move(w.state, input.action, w.steps, input.target);
  if (!moved.ok) return moved;
  const s = moved.state;
  await saveRow(db, {
    onboarding_version: ONBOARDING_VERSION,
    onboarding_path: w.path,
    onboarding_step: s.step,
    onboarding_done: s.done,
    onboarding_skipped: s.skipped,
    onboarding_completed_at: s.completedAt,
  });
  return {
    ok: true,
    flow: view({ ...w, row: { ...w.row, onboarding_path: w.path } }, s, !!w.row?.intro_seen_at),
  };
}

/** The one-time product introduction: seen (true) or shown again from Settings (false). */
export async function setIntro(db: Db, seen: boolean): Promise<{ ok: boolean; message?: string }> {
  const setup = await readSetup(db);
  if (!setup.ready) return { ok: false, message: "Onboarding is not set up on this database yet." };
  await saveRow(db, { intro_seen_at: seen ? new Date().toISOString() : null });
  return { ok: true };
}
