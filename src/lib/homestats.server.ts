// ============================================================================
// homestats.server.ts: the Home dashboard's reads (GENESIS, GEN-PANEL), with
// the signed-in member's own session only: row-level security (own_rows,
// app_uid) answers with their rows and nobody else's. No person's id is taken
// from the caller and the service key is never used. homestats.ts says what
// each number means.
// ============================================================================
import { computeHomeStats, rangeStart, type HomeStats, type Range, type StatEvent, type StatJob } from "@/lib/homestats";
import type { JourneyDb } from "@/lib/journey.server";

type Err = { message: string; code?: string } | null;
const missingThing = (e: Err) =>
  !!e && (/^(42703|42P01|PGRST204|PGRST205)$/.test(String(e.code ?? "")) || /does not exist|schema cache|could not find/i.test(e.message));

const PAGE = 1000;
const MAX_ROWS = 20_000;

/** Every row of a query, a page at a time, up to MAX_ROWS; null where the table or a column is not there. */
async function allRows<T>(make: () => { range: (a: number, b: number) => PromiseLike<{ data: unknown; error: Err }> }, notes: string[], what: string): Promise<T[] | null> {
  const out: T[] = [];
  for (let at = 0; at < MAX_ROWS; at += PAGE) {
    const r = await make().range(at, at + PAGE - 1);
    if (r.error) {
      if (missingThing(r.error)) return null;
      throw new Error(r.error.message);
    }
    const got = (r.data ?? []) as T[];
    out.push(...got);
    if (got.length < PAGE) return out;
  }
  notes.push(`${what}: the first ${MAX_ROWS} rows only`);
  return out;
}

async function countOf(q: PromiseLike<{ count: number | null; error: Err }>): Promise<number | null> {
  const r = await q;
  if (r.error) {
    if (missingThing(r.error)) return null;
    throw new Error(r.error.message);
  }
  return r.count ?? 0;
}

export async function readHomeStats(db: JourneyDb, range: Range, opts: { now?: number; tzOffsetMinutes?: number; questions?: () => Promise<number> } = {}): Promise<HomeStats> {
  const now = opts.now ?? Date.now();
  const tz = opts.tzOffsetMinutes ?? 0;
  const start = rangeStart(range, now, tz);
  // The range before this one, of the same length, for the trend.
  const from = start === null ? null : new Date(start - (now - start)).toISOString();
  const since = start === null ? null : new Date(start).toISOString();
  const notes: string[] = [];
  const SENT = ["applied", "interview", "offer", "rejected", "needs_help"];
  const JOB = "id,status,apply_mode,applied_at,confirm_state,confirmed_at";

  const sentJobs = allRows<StatJob>(
    () => {
      let q = db.from("jobs").select(JOB).in("status", SENT).not("applied_at", "is", null);
      // Quoted: a timestamp holds reserved characters of the filter syntax.
      if (from && since) q = q.or(`applied_at.gte."${from}",confirmed_at.gte."${since}"`);
      return q.order("id");
    },
    notes,
    "applications",
  );
  const uncertainJobs = (async () => {
    const withHold = await allRows<StatJob>(
      () =>
        db
          .from("jobs")
          .select("id,status,applied_at,confirm_state,confirmed_at,help_reason,send_hold")
          .eq("status", "needs_help")
          .is("applied_at", null)
          .or("help_reason.in.(unconfirmed,interrupted),send_hold.eq.uncertain")
          .order("id"),
      notes,
      "uncertain sends",
    );
    if (withHold) return withHold;
    // A database without send_hold: the reasons alone.
    return (
      (await allRows<StatJob>(
        () =>
          db
            .from("jobs")
            .select("id,status,applied_at,confirm_state,confirmed_at,help_reason")
            .eq("status", "needs_help")
            .is("applied_at", null)
            .in("help_reason", ["unconfirmed", "interrupted"])
            .order("id"),
        notes,
        "uncertain sends",
      )) ?? []
    );
  })();
  const events = allRows<StatEvent>(
    () => {
      let q = db.from("job_events").select("job_id,kind,at").in("kind", ["interview", "offer", "rejected"]);
      if (since) q = q.gte("at", since);
      return q.order("id");
    },
    notes,
    "employer answers",
  );
  const attempts = (() => {
    let q = db.from("job_events").select("id", { count: "exact", head: true }).eq("kind", "attempted");
    if (since) q = q.gte("at", since);
    return countOf(q);
  })();
  const waitingOn = (reason: string) =>
    countOf(db.from("jobs").select("id", { count: "exact", head: true }).eq("status", "needs_help").eq("help_reason", reason).is("applied_at", null));
  const assessments = countOf(db.from("assessments").select("id", { count: "exact", head: true }).in("status", ["invited", "reminded"]));
  const questions = opts.questions ? opts.questions() : (async () => {
    // The Questions page's own count of unique questions (as the activity feed's badge).
    const { questionsPage } = await import("@/lib/questionspage.server");
    const { counts } = await questionsPage(db, { section: "A", limit: 1 });
    return counts?.uniqueQuestions ?? 0;
  })();
  const profile = Promise.resolve(db.from("profile").select("autopilot").eq("id", 1).maybeSingle());

  const [sj, uj, ev, at, signIns, checks, as, qs, pr] = await Promise.all([sentJobs, uncertainJobs, events, attempts, waitingOn("login"), waitingOn("captcha"), assessments, questions, profile]);
  if (ev === null) notes.push("employer answers: the status history is not readable, so each is the posting's current status");
  const p = pr as { data: { autopilot?: boolean } | null; error: Err };
  return computeHomeStats({
    range,
    now,
    tzOffsetMinutes: tz,
    jobs: [...(sj ?? []), ...uj],
    events: ev,
    attempts: at,
    running: p.error ? null : p.data ? p.data.autopilot === true : null,
    needs: { questions: qs, assessments: as ?? 0, signIns: signIns ?? 0, humanChecks: checks ?? 0 },
    notes,
  });
}
