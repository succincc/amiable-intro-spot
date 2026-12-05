// ============================================================================
// workavailability.server.ts: read and save the signed-in person's work
// availability on their own profile row (row-level security as it stands),
// with their own session. Feature-detects migration 20261203100000: without
// its columns, nothing is saved and the page is told so.
// ============================================================================

import {
  availabilityComplete,
  normalizeAvailability,
  waitsOnAvailability,
  type WorkAvailability,
} from "@/lib/workavailability";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Db = any;

export type WorkAvailabilityState = {
  /** False until the database has the place for it (migration 20261203100000). */
  ready: boolean;
  availability: WorkAvailability | null;
  /** When the person confirmed it; null: not confirmed, and forms that ask wait for them. */
  confirmedAt: string | null;
  complete: boolean;
  /** Parked postings whose stop names a question about when the person can work. */
  waitingPostings: number;
  /** What the applier does with it, for the page to say. */
  does: string[];
  never: string[];
};

const DOES = [
  "Answers a form's questions about the days, times of day, shifts, hours a week, overtime, travel and full- or part-time work from what you confirm here, on every hiring system.",
  'Ticks on an availability list only the days and times you said, and "Any day" or "Any time" only where you said every day or every time.',
];
const NEVER = [
  "Never assumes you are available: until you confirm this, an application that asks waits for you.",
  "Never answers when you can start from this (that stays your earliest start on your profile).",
];

export async function readWorkAvailability(db: Db): Promise<WorkAvailabilityState> {
  const { data, error } = await db
    .from("profile")
    .select("work_availability, work_availability_at")
    .limit(1)
    .maybeSingle();
  const ready = !error;
  const availability =
    ready && data?.work_availability ? normalizeAvailability(data.work_availability) : null;
  const confirmedAt = ready ? (data?.work_availability_at ?? null) : null;
  let waitingPostings = 0;
  const jobs = await db
    .from("jobs")
    .select("last_error")
    .eq("status", "needs_help")
    .eq("help_reason", "incomplete")
    .is("applied_at", null)
    .limit(1000);
  if (!jobs.error)
    waitingPostings = (jobs.data ?? []).filter((j: { last_error: string | null }) =>
      waitsOnAvailability(j.last_error),
    ).length;
  return {
    ready,
    availability,
    confirmedAt,
    complete: availabilityComplete(availability),
    waitingPostings,
    does: DOES,
    never: NEVER,
  };
}

/**
 * Saves what the person said and marks it confirmed now. Days and times of
 * day are required: the rest is optional.
 *
 * `draft: true` (the card's autosave before the person has ever confirmed):
 * what they have ticked so far is kept on their profile and confirmed
 * stays null, so the applier reads none of it (availprofile.mjs
 * workAvailability) until they press Confirm. Once confirmed, a draft is
 * saved and confirmed like any other change (the applier already reads it).
 */
export async function saveWorkAvailability(
  db: Db,
  input: unknown,
): Promise<{ ok: boolean; error?: string; confirmed?: boolean }> {
  const draft = Boolean(
    input && typeof input === "object" && (input as Record<string, unknown>)["draft"] === true,
  );
  const a = normalizeAvailability(input);
  const probe = await db.from("profile").select("work_availability, work_availability_at").limit(1);
  if (probe.error) return { ok: false, error: "Saving availability is not switched on yet." };
  const confirmed = Boolean(Array.isArray(probe.data) && probe.data[0]?.work_availability_at);
  if (draft && !confirmed) {
    const { error } = await db.from("profile").update({ work_availability: a }).eq("id", 1);
    if (error) return { ok: false, error: "Your availability could not be saved." };
    return { ok: true, confirmed: false };
  }
  if (!availabilityComplete(a))
    return { ok: false, error: "Choose at least one day and one time of day you can work." };
  const { error } = await db
    .from("profile")
    .update({ work_availability: a, work_availability_at: new Date().toISOString() })
    .eq("id", 1);
  if (error) return { ok: false, error: "Your availability could not be saved." };
  return { ok: true, confirmed: true };
}
