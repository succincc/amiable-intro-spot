// ============================================================================
// resolveall.server.ts: the "Resolve All & Resume Applying" button, read and
// started with the signed-in person's own session (row-level security keeps
// every read and write to them).
//
// The pass itself is the engine's (resolveall.mjs): it settles every
// question the record, a calculation or a standing answer settles, writes
// open-ended answers in-house, checks each answer again, puts back in the
// queue every parked posting whose questions are all settled (never one
// pressed or held; the claim's cap, STOP and radius still apply), and keeps
// what is left as one item per meaning. The same pass runs at the start of
// every round. The button starts it now (the `resolve` event of
// answers.yml) and reads the last result (resolve_passes, migration
// 20261203130000), which the page refreshes until the new one lands.
// Feature-detects the migration: without it, ready is false and nothing is
// started.
// ============================================================================

import { STANDING, STANDING_KEYS, withStanding, type StandingAnswers } from "@/lib/standing";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Db = any;

export type ResolveItem = {
  ask: string;
  kind: string;
  label: string;
  options: string[];
  postings: number;
  freesAlone: number;
  /** apx/ans: answered in this list's order, the postings this one frees, and those freed by then (null: no order reaches it). */
  freesInOrder: number;
  freedSoFar: number | null;
  /** apx/ans: only the start of this question is on record (shown as such, never hidden). */
  cut: boolean;
  /** asr/rec (asklayer.mjs): whose turn it is. A pass kept before this was written says "yours", as the page did. */
  layer: ResolveLayer;
};

export const RESOLVE_LAYERS = ["yours", "researchable", "recognition", "form execution", "external"] as const;
export type ResolveLayer = (typeof RESOLVE_LAYERS)[number];

export type ResolvePassView = {
  source: "round" | "button";
  at: string;
  resolved: number;
  released: number;
  remainingCount: number;
  remaining: ResolveItem[];
};

export type ResolveState = {
  /** False until the database has the place for it (migration 20261203130000). */
  ready: boolean;
  /** The latest pass, the button's or a round's, whichever is newer. */
  last: ResolvePassView | null;
  /** When the button last asked for a pass, and whether its result has landed since. */
  requestedAt: string | null;
  pending: boolean;
  /**
   * apx/ux: the button's pass was asked for over STALE_MS ago and no result
   * has landed (the run failed or never started). Not pending any more, so
   * the button can be pressed again; the page says the last request did not
   * finish. Optional: older callers read only `pending`.
   */
  stalled?: boolean;
  /** Postings parked on a question for the person, now. */
  waitingPostings: number;
};

export type StandingState = {
  ready: boolean;
  questions: {
    key: string;
    label: string;
    kind: string;
    value: string | null;
    at: string | null;
  }[];
};

type PassRow = {
  source?: string;
  at?: string | null;
  resolved?: number;
  released?: number;
  remaining_count?: number;
  remaining?: unknown;
  requested_at?: string | null;
};
type RemainingRow = {
  ask?: string;
  kind?: string;
  label?: string;
  options?: unknown;
  postings?: number;
  frees_alone?: number;
  frees_in_order?: number;
  freed_so_far?: number | null;
  cut?: boolean;
  layer?: string;
};

function view(row: PassRow | null | undefined): ResolvePassView | null {
  if (!row) return null;
  const remaining = Array.isArray(row.remaining) ? (row.remaining as RemainingRow[]) : [];
  return {
    source: row.source === "button" ? "button" : "round",
    at: String(row.at ?? ""),
    resolved: Number(row.resolved) || 0,
    released: Number(row.released) || 0,
    remainingCount: Number(row.remaining_count) || remaining.length,
    remaining: remaining.map((e) => ({
      ask: String(e.ask ?? ""),
      kind: String(e.kind ?? ""),
      label: String(e.label ?? ""),
      options: Array.isArray(e.options) ? (e.options as unknown[]).map(String) : [],
      postings: Number(e.postings) || 0,
      freesAlone: Number(e.frees_alone) || 0,
      freesInOrder: Number(e.frees_in_order) || 0,
      freedSoFar: e.freed_so_far === null || e.freed_so_far === undefined ? null : Number(e.freed_so_far) || 0,
      cut: e.cut === true,
      layer: (RESOLVE_LAYERS as readonly string[]).includes(String(e.layer)) ? (e.layer as ResolveLayer) : "yours",
    })),
  };
}

/**
 * apx/ux: how long a requested pass may take before the request is called
 * stalled (answers.yml resolve runs in minutes). A second press after that
 * cannot run alongside a late first pass: answers.yml has one concurrency
 * group with cancel-in-progress false, so the second waits for the first.
 */
export const STALE_MS = 30 * 60 * 1000;

export async function readResolve(db: Db, now: Date = new Date()): Promise<ResolveState> {
  const { data, error } = await db
    .from("resolve_passes")
    .select("source, at, resolved, released, remaining_count, remaining, requested_at")
    .limit(2);
  const parked = await db
    .from("jobs")
    .select("id", { count: "exact", head: true })
    .eq("status", "needs_help")
    .eq("help_reason", "incomplete")
    .is("applied_at", null);
  const waitingPostings = parked.error ? 0 : (parked.count ?? 0);
  if (error)
    return { ready: false, last: null, requestedAt: null, pending: false, waitingPostings };
  const rows = (data ?? []) as PassRow[];
  const newest = rows
    .filter((r) => r.at && Date.parse(String(r.at)) > 0)
    .sort((a, b) => String(b.at).localeCompare(String(a.at)))[0];
  const button = rows.find((r) => r.source === "button");
  const requestedAt = (button?.requested_at as string | null) ?? null;
  const waiting = Boolean(
    requestedAt && (!button?.at || String(button.at).localeCompare(requestedAt) < 0),
  );
  const age = requestedAt ? now.getTime() - Date.parse(requestedAt) : 0;
  const stalled = waiting && Number.isFinite(age) && age >= STALE_MS;
  const pending = waiting && !stalled;
  return { ready: true, last: view(newest), requestedAt, pending, stalled, waitingPostings };
}

/** Marks the button's request (so the page can tell when its result lands). */
export async function markRequested(db: Db): Promise<boolean> {
  const now = new Date().toISOString();
  const { data } = await db.from("resolve_passes").select("source").eq("source", "button").limit(1);
  if ((data ?? []).length) {
    const { error } = await db
      .from("resolve_passes")
      .update({ requested_at: now })
      .eq("source", "button");
    return !error;
  }
  const { error } = await db
    .from("resolve_passes")
    .insert({ source: "button", requested_at: now, at: new Date(0).toISOString() });
  return !error;
}

export async function readStanding(db: Db): Promise<StandingState> {
  const { data, error } = await db
    .from("profile")
    .select("standing_answers")
    .limit(1)
    .maybeSingle();
  const own: StandingAnswers =
    !error && data?.standing_answers && typeof data.standing_answers === "object"
      ? (data.standing_answers as StandingAnswers)
      : {};
  return {
    ready: !error,
    questions: STANDING_KEYS.map((key) => ({
      key,
      label: STANDING[key].label,
      kind: STANDING[key].kind,
      value: own[key]?.value ?? null,
      at: own[key]?.at ?? null,
    })),
  };
}

/** Saves what the person authorized now (null removes an answer); nothing else on the profile changes. */
export async function saveStanding(
  db: Db,
  input: unknown,
): Promise<{ ok: boolean; error?: string }> {
  const given =
    input && typeof input === "object" && !Array.isArray(input)
      ? ((input as { answers?: unknown }).answers ?? input)
      : null;
  if (!given || typeof given !== "object") return { ok: false, error: "Nothing to save." };
  const { data, error } = await db
    .from("profile")
    .select("standing_answers")
    .limit(1)
    .maybeSingle();
  if (error) return { ok: false, error: "Saving standing answers is not switched on yet." };
  const next = withStanding(data?.standing_answers ?? {}, given as Record<string, unknown>);
  if (!next.ok) return { ok: false, error: next.error };
  const { error: e2 } = await db
    .from("profile")
    .update({ standing_answers: next.answers })
    .eq("id", 1);
  if (e2) return { ok: false, error: "Your standing answers could not be saved." };
  return { ok: true };
}
