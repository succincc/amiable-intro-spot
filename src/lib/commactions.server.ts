/* eslint-disable @typescript-eslint/no-explicit-any */
// commactions.server.ts — the communication record Phone 2.0 and the representative keep per application
// (public.communication_actions, migration 20261214100500).
//
// Vanguard wrote these to job_events, whose `kind` admits only the eight application stages and which has no
// `detail` column: every such write failed silently, so a sent follow-up was never recorded (a repeat could send it
// again) and a scheduled callback was never seen by anything. Here:
//   * reserve() claims an action before it happens: one row per (job, kind, key), so two workers, or a repeat of
//     the same call's outcome, cannot both send. A failed or refused claim is treated as "not yours": nothing is sent.
//   * settle() records how it ended: done, failed (the provider refused before anything left) or uncertain (it may
//     have left: never retried automatically).
//   * log() files an event that reserves nothing.
//   * read() returns this application's record, or null when it cannot be read: callers then hold (fail closed).

export type ActionState = "reserved" | "done" | "failed" | "uncertain" | "cancelled";
export type ActionRow = {
  id: number;
  kind: string;
  key: string;
  state: ActionState;
  due_at: string | null;
  detail: Record<string, unknown>;
  created_at?: string;
};

const TABLE = "communication_actions";
const KIND = /^[a-z_]{3,40}$/;

export async function reserve(
  sb: any,
  jobId: string,
  kind: string,
  key: string,
  detail: Record<string, unknown> = {},
  dueAt: string | null = null,
): Promise<{ ok: true; id: number } | { ok: false; reason: "taken" | "error" }> {
  if (!KIND.test(kind)) return { ok: false, reason: "error" };
  try {
    const { data, error } = await sb
      .from(TABLE)
      .insert({ job_id: jobId, kind, key: String(key ?? "").toLowerCase().slice(0, 320), state: "reserved", due_at: dueAt, detail })
      .select("id")
      .maybeSingle();
    if (error) return { ok: false, reason: error.code === "23505" ? "taken" : "error" };
    if (!data?.id) return { ok: false, reason: "error" };
    return { ok: true, id: Number(data.id) };
  } catch {
    return { ok: false, reason: "error" };
  }
}

export async function settle(sb: any, id: number, state: Exclude<ActionState, "reserved">, detail?: Record<string, unknown>): Promise<boolean> {
  try {
    const patch: Record<string, unknown> = { state, updated_at: new Date().toISOString() };
    if (detail) patch["detail"] = detail;
    const { error } = await sb.from(TABLE).update(patch).eq("id", id);
    return !error;
  } catch {
    return false;
  }
}

/** Claim a reserved action for execution exactly once (reserved → done); false when another worker has it. */
export async function claimReserved(sb: any, id: number): Promise<boolean> {
  try {
    const { data, error } = await sb
      .from(TABLE)
      .update({ state: "done", updated_at: new Date().toISOString() })
      .eq("id", id)
      .eq("state", "reserved")
      .select("id");
    return !error && Array.isArray(data) && data.length === 1;
  } catch {
    return false;
  }
}

export async function log(sb: any, jobId: string, kind: string, detail: Record<string, unknown> = {}): Promise<void> {
  if (!KIND.test(kind)) return;
  try {
    const key = `${new Date().toISOString()}#${Math.random().toString(36).slice(2, 10)}`;
    await sb.from(TABLE).insert({ job_id: jobId, kind, key, state: "done", detail });
  } catch {
    /* an event log: never blocks the action it describes */
  }
}

export async function read(sb: any, jobId: string): Promise<ActionRow[] | null> {
  try {
    const { data, error } = await sb
      .from(TABLE)
      .select("id, kind, key, state, due_at, detail, created_at")
      .eq("job_id", jobId)
      .order("created_at", { ascending: true })
      .limit(200);
    if (error || !Array.isArray(data)) return null;
    return data as ActionRow[];
  } catch {
    return null;
  }
}

/** Callbacks whose time has come, for this person (the client is already scoped to them). */
export async function dueCallbacks(sb: any, now: Date): Promise<ActionRow[] & { job_id?: string }[]> {
  try {
    const { data, error } = await sb
      .from(TABLE)
      .select("id, job_id, kind, key, state, due_at, detail")
      .eq("kind", "callback")
      .eq("state", "reserved")
      .lte("due_at", now.toISOString())
      .limit(20);
    if (error || !Array.isArray(data)) return [] as any;
    return data as any;
  } catch {
    return [] as any;
  }
}
