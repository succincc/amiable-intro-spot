// "Send this application" (sendone.ts): authorize one application to go out while autopilot is off, or withdraw
// that. Always with the person's own session, so row-level security keeps every read and write to their own rows;
// the job's id is the only thing taken from the caller. Never activates any other application, and never touches
// the autopilot switch. The engine (apply.mjs ONE_OFF) sends it in its next round and re-reads the authorization
// right before pressing Submit.
import {
  ONE_OFF_KEY,
  ONE_OFF_HOURS,
  sendOneVerdict,
  isPending,
  type SendOneRow,
} from "@/lib/sendone";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Db = { from: (t: string) => any };
const COLS =
  "id, status, ats, help_reason, applied_at, submitted_at, confirm_state, send_hold, reoffered_for, reoffered_at";

export type SendOneResult = { ok: boolean; pending: boolean; said: string };

async function readRow(db: Db, jobId: string): Promise<SendOneRow | null> {
  const { data, error } = await db.from("jobs").select(COLS).eq("id", jobId).maybeSingle();
  if (error) throw new Error(error.message);
  return (data as SendOneRow | null) ?? null;
}

/** Authorize this one application. */
export async function authorizeOne(
  db: Db,
  jobId: string,
  now = new Date(),
): Promise<SendOneResult> {
  const row = await readRow(db, jobId);
  const v = sendOneVerdict(row, now.getTime());
  if (!v.may) return { ok: false, pending: false, said: v.why };
  if (v.pending)
    return { ok: true, pending: true, said: "Already authorized: it goes out in the next round." };
  // Conditional on the row being as it was read (still open, nothing pressed), so two clicks or a running round
  // cannot turn one application into two.
  const { data, error } = await db
    .from("jobs")
    .update({
      status: "queued",
      help_reason: null,
      attempts: 0,
      reoffered_for: ONE_OFF_KEY,
      reoffered_at: now.toISOString(),
      updated_at: now.toISOString(),
    })
    .eq("id", jobId)
    .in("status", ["needs_help", "review", "queued"])
    .is("applied_at", null)
    .is("submitted_at", null)
    .select("id");
  if (error) throw new Error(error.message);
  if (!Array.isArray(data) || data.length === 0)
    return {
      ok: false,
      pending: false,
      said: "This application changed just now. Refresh and try again.",
    };
  return {
    ok: true,
    pending: true,
    said: `Authorized. It goes out in the next round, usually within an hour, even with ApplyNow stopped. Nothing else is sent. STOP or Cancel withdraws it; it lapses after ${ONE_OFF_HOURS} hours.`,
  };
}

/** Withdraw the authorization, while it has not been sent. */
export async function cancelOne(db: Db, jobId: string, now = new Date()): Promise<SendOneResult> {
  const row = await readRow(db, jobId);
  if (!row) return { ok: false, pending: false, said: "That application was not found." };
  if (row.reoffered_for !== ONE_OFF_KEY)
    return { ok: true, pending: false, said: "Nothing to cancel." };
  if (row.applied_at || row.submitted_at)
    return { ok: false, pending: false, said: "Too late to cancel: it has been sent." };
  if (row.status === "applying") {
    // Being filled in now: the engine owns the row, so only the go-ahead is taken back. The engine reads it again
    // right before pressing Submit (apply.mjs ONE_OFF), and without it the button is not pressed.
    const { data, error } = await db
      .from("jobs")
      .update({ reoffered_for: null })
      .eq("id", jobId)
      .eq("reoffered_for", ONE_OFF_KEY)
      .eq("status", "applying")
      .is("submitted_at", null)
      .select("id");
    if (error) throw new Error(error.message);
    if (!Array.isArray(data) || data.length === 0)
      return { ok: false, pending: false, said: "Too late to cancel: it has been sent." };
    return {
      ok: true,
      pending: false,
      said: "Withdrawn while it was being filled in. Submit will not be pressed unless it already was in the last moment; check back in a few minutes.",
    };
  }
  const { data, error } = await db
    .from("jobs")
    .update({ reoffered_for: null, status: "review", updated_at: now.toISOString() })
    .eq("id", jobId)
    .eq("reoffered_for", ONE_OFF_KEY)
    .eq("status", "queued")
    .select("id");
  if (error) throw new Error(error.message);
  if (!Array.isArray(data) || data.length === 0)
    return {
      ok: false,
      pending: false,
      said: "This application changed just now. Refresh and try again.",
    };
  return { ok: true, pending: false, said: "Cancelled. This application will not be sent." };
}

/**
 * STOP's part: every application authorized on its own is withdrawn. One waiting in the queue goes back to the
 * person; one being filled in right now keeps its status (the engine owns it) and loses its go-ahead, so the engine's
 * re-read before Submit holds the button. Never throws.
 */
export async function withdrawAllOnStop(db: Db): Promise<void> {
  await Promise.resolve(
    db
      .from("jobs")
      .update({ reoffered_for: null, status: "review" })
      .eq("reoffered_for", ONE_OFF_KEY)
      .eq("status", "queued"),
  ).catch(() => undefined);
  await Promise.resolve(
    db
      .from("jobs")
      .update({ reoffered_for: null })
      .eq("reoffered_for", ONE_OFF_KEY)
      .eq("status", "applying")
      .is("submitted_at", null),
  ).catch(() => undefined);
}
