// ============================================================================
// startprogress.server.ts — the counts behind Home's "what ApplyNow is doing"
// stages (startprogress.ts), with the signed-in member's own session only:
// row-level security answers with their rows and nobody else's. No person's
// id is taken from the caller and the service key is never used.
//
// Kept small for Home: two one-row reads of `runs` (the latest catch-up
// reading and the latest application round, each bounded in time), then
// counts of `jobs` only (head requests, no rows), at most eight of them, in
// two rounds run side by side. Nothing returned names a posting or employer.
// ============================================================================
import type { JourneyDb } from "@/lib/journey.server";
import {
  DAY,
  progressWindow,
  type ApplyRound,
  type CatchUpRun,
  type ProgressCounts,
} from "@/lib/startprogress";

type Err = { message: string; code?: string } | null;
const missingThing = (e: Err) =>
  !!e &&
  (/^(42703|42P01|PGRST204|PGRST205)$/.test(String(e.code ?? "")) ||
    /does not exist|schema cache|could not find/i.test(e.message));

/** A catch-up older than this is never the one under way. */
const CATCH_UP_LOOKBACK = 3 * DAY;

const int = (v: unknown): number | null => {
  const x = typeof v === "string" && v.trim() !== "" ? Number(v) : v;
  return typeof x === "number" && Number.isFinite(x) ? Math.max(0, Math.round(x)) : null;
};

async function countOf(q: PromiseLike<{ count: number | null; error: Err }>): Promise<number> {
  const r = await q;
  if (r.error) {
    // A column or table not there yet counts as nothing, never as a failure of Home.
    if (missingThing(r.error)) return 0;
    throw new Error(r.error.message);
  }
  return r.count ?? 0;
}

async function oneRow(
  q: PromiseLike<{ data: unknown; error: Err }>,
): Promise<Record<string, unknown> | null> {
  const r = await q;
  if (r.error) {
    if (missingThing(r.error)) return null;
    throw new Error(r.error.message);
  }
  return (r.data ?? null) as Record<string, unknown> | null;
}

function catchUpOf(row: Record<string, unknown> | null): CatchUpRun | null {
  const startedAt = typeof row?.["started_at"] === "string" ? (row["started_at"] as string) : null;
  if (!row || !startedAt) return null;
  const detail = (
    row["detail"] && typeof row["detail"] === "object" ? row["detail"] : {}
  ) as Record<string, unknown>;
  return {
    status: String(row["status"] ?? "running"),
    read: int(row["processed"]) ?? 0,
    total: int(detail["total"]),
    left: int(detail["left"]),
    found: int(row["found"]) ?? 0,
    startedAt,
    endedAt: typeof row["ended_at"] === "string" ? (row["ended_at"] as string) : null,
  };
}

function roundOf(row: Record<string, unknown> | null): ApplyRound | null {
  const startedAt = typeof row?.["started_at"] === "string" ? (row["started_at"] as string) : null;
  if (!row || !startedAt) return null;
  return {
    status: String(row["status"] ?? ""),
    processed: int(row["processed"]) ?? 0,
    startedAt,
    endedAt: typeof row["ended_at"] === "string" ? (row["ended_at"] as string) : null,
  };
}

/** The member's own counts for the three stages, since the catch-up began (within a day) or since their midnight. */
export async function readStartProgress(
  db: JourneyDb,
  opts: { now?: number; tzOffsetMinutes?: number } = {},
): Promise<ProgressCounts> {
  const now = opts.now ?? Date.now();
  const tz = opts.tzOffsetMinutes ?? 0;
  const iso = (t: number) => new Date(t).toISOString();
  // A count of the member's postings: no rows, only the number.
  const jobs = () => db.from("jobs").select("id", { count: "exact", head: true });

  // 1. The clock (the latest catch-up) and the latest round, with what is happening whatever the clock says.
  const [catchRow, roundRow, queued, applying] = await Promise.all([
    oneRow(
      db
        .from("runs")
        .select("status,found,processed,detail,started_at,ended_at")
        .eq("kind", "catch_up")
        .gte("started_at", iso(now - CATCH_UP_LOOKBACK))
        .order("started_at", { ascending: false })
        .limit(1)
        .maybeSingle(),
    ),
    oneRow(
      db
        .from("runs")
        .select("status,processed,started_at,ended_at")
        .eq("kind", "apply")
        .gte("started_at", iso(now - DAY))
        .order("started_at", { ascending: false })
        .limit(1)
        .maybeSingle(),
    ),
    countOf(jobs().eq("status", "queued")),
    countOf(jobs().eq("status", "applying")),
  ]);
  const catchUp = catchUpOf(catchRow);
  const { window, since } = progressWindow(catchUp, now, tz);

  // 2. What came of the postings found in the window, and what was sent and parked in it.
  const [found, unscored, review, skipped, sent, needsYou] = await Promise.all([
    countOf(jobs().gte("found_at", since)),
    countOf(jobs().eq("status", "new").gte("found_at", since)),
    countOf(jobs().eq("status", "review").gte("found_at", since)),
    countOf(jobs().eq("status", "skipped").gte("found_at", since)),
    // ApplyNow's own sends (homestats.ts): never the member's own (by_hand) nor one found already there.
    countOf(
      jobs()
        .in("status", ["applied", "interview", "offer", "rejected", "needs_help"])
        .gte("applied_at", since)
        .or("apply_mode.is.null,apply_mode.not.in.(by_hand,found_applied)"),
    ),
    // Parked for the member in the window; one already sent is counted as sent, and the optional
    // apply-yourself list of job-board postings is not waiting on them.
    countOf(
      jobs()
        .eq("status", "needs_help")
        .is("applied_at", null)
        .gte("updated_at", since)
        .or("help_reason.is.null,help_reason.neq.apply_yourself"),
    ),
  ]);

  return {
    asOf: iso(now),
    window,
    since,
    catchUp,
    applyRound: roundOf(roundRow),
    jobs: { found, unscored, review, skipped, queued, applying, sent, needsYou },
  };
}
