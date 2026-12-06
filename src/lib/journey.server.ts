// ============================================================================
// journey.server.ts — the default journey's reads and its one switch, with
// the person's own session only (journey.ts says what they mean).
//
// Every read here goes through the client the request was signed in with:
// row-level security (own_rows) answers with that person's rows and nobody
// else's. No person's id is taken from the caller, the server's all-seeing
// key is never used, and nothing returned is a value of the record beyond
// the person's own posting titles, employers and email subjects.
// ============================================================================

import { phoneProblem } from "@/lib/phone";
import {
  buildFeed,
  BY_HAND,
  BY_HAND_REASONS,
  canStart,
  placeOnFile,
  stillToAdd,
  FOUND_APPLIED,
  HANDOFF_REASONS,
  journeySteps,
  QUESTION_REASONS,
  needsYouTotal,
  START_SAYS,
  startPreconditions,
  STOP_SAYS,
  type AssessmentRow,
  type EmailRow,
  type FeedCounts,
  type FeedItem,
  type JobRow,
  type JourneyFacts,
  type JourneyStep,
  type NoticeRow,
  type OtherCounts,
  type Precondition,
  type Standing,
} from "@/lib/journey";
import { STARTED } from "@/lib/start";

type Err = { message: string; code?: string } | null;
/** The person's own session: tables by name, and the database's functions. */
export type JourneyDb = {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  from: (t: string) => any;
  rpc: (fn: string, args?: Record<string, unknown>) => PromiseLike<{ data: unknown; error: Err }>;
};

const missingThing = (e: Err) =>
  !!e &&
  (/^(42703|42P01|PGRST204|PGRST205)$/.test(String(e.code ?? "")) ||
    /does not exist|schema cache|could not find/i.test(e.message));
const has = (v: unknown) => v !== null && v !== undefined && String(v).trim() !== "";

async function standingOf(db: JourneyDb): Promise<Standing> {
  // The same call the panel's sign-in makes: it says where the person
  // stands, and files nothing new for someone already on the list.
  const { data, error } = await db.rpc("request_access", { p_full_name: "" });
  if (error) return "unknown";
  return data === "owner" || data === "approved" || data === "pending" || data === "denied"
    ? data
    : "unknown";
}

/** Everything the journey is read from, as booleans and counts. */
/**
 * What Home counts as still to confirm before START: a fact on file, a statement, or an answer contradicting another,
 * as the Questions page asks them (questionsbadge.server.ts). Never the relatives statement (the owner's default
 * answers it: No), never a self-identification preference, never the two work-authorization questions (START asks
 * those itself). Pure.
 */
export function toConfirmOf<E extends { key: string; source: string; reason?: string | null; profileField?: string | null; conflicting?: boolean }>(entries: E[]): E[] {
  return entries.filter(
    (e) =>
      e.key !== "statement:relatives" &&
      ((e.source === "fact" &&
        e.reason !== "selfid_preference" &&
        e.profileField !== "work_authorized" &&
        e.profileField !== "needs_sponsorship") ||
        e.source === "statement" ||
        (e.source === "answer" && e.conflicting)),
  );
}

export async function loadFacts(db: JourneyDb): Promise<JourneyFacts> {
  // The review, as the onboarding review card reads it: started with the rest,
  // not after it (P0, 3 Dec). Its failure is still this read's failure.
  const reviewLoad = import("@/lib/review.server").then(({ loadReview }) => loadReview(db));
  reviewLoad.catch(() => undefined);
  // A query starts when it is awaited: Promise.resolve starts it now.
  const marksLoad = Promise.resolve(
    db
      .from("review_marks")
      .select("item,state,value")
      .in("item", ["fact:work_authorized", "fact:needs_sponsorship"]),
  );
  const [standing, profileRes, tokenRes, syncRes, cfgRes, keyRes] = await Promise.all([
    standingOf(db),
    db.from("profile").select("*").eq("id", 1).maybeSingle(),
    db.from("google_tokens").select("refresh_token,email,connected_at").eq("id", 1).maybeSingle(),
    db.from("email_sync").select("last_run_at").eq("id", 1).maybeSingle(),
    db
      .from("search_config")
      // Every column, so remote_only is read where migration 20261203120000 made it and nothing fails where not.
      .select("*")
      .eq("id", 1)
      .maybeSingle(),
    db.from("user_keys").select("gemini_key").limit(1).maybeSingle(),
  ]);
  if (profileRes.error && !missingThing(profileRes.error))
    throw new Error(profileRes.error.message);
  const p = (profileRes.data ?? null) as Record<string, unknown> | null;
  const token = (tokenRes.error ? null : tokenRes.data) as {
    refresh_token?: string | null;
    email?: string | null;
    connected_at?: string | null;
  } | null;
  const cfg = (cfgRes.error ? null : cfgRes.data) as Record<string, unknown> | null;
  const connected = has(token?.refresh_token);
  const sentAs = String(p?.["email"] ?? "")
    .trim()
    .toLowerCase();
  const box = String(token?.email ?? "")
    .trim()
    .toLowerCase();

  // What the review's record holds of the two U.S. questions (provenance.ts).
  const { confirmedFact } = await import("@/lib/provenance");
  const marksRes = await marksLoad;
  const factMarks = (marksRes.error ? [] : (marksRes.data ?? [])) as Array<{
    item: string;
    state: string;
    value: string | null;
  }>;

  // Home and START never wait on a slow or failed review (Linda's report, 5 Dec 2026): without it, nothing is counted
  // as still to confirm (each such fact is one ApplyNow would otherwise assume anyway), and the Questions page reads
  // it on its own.
  const { review, ready } = await reviewLoad.catch(() => ({
    review: { entries: [], requiredToUnblock: 0, waitingPostings: 0 } as unknown as Awaited<typeof reviewLoad>["review"],
    ready: false,
  }));
  // Not the standing choices for voluntary self-identification (selfid.ts):
  // nothing is assumed or sent where none is made, so none is ever a
  // precondition of anything.
  // Work authorization and sponsorship are START's own two questions
  // (journey.ts WORK_AUTH_QUESTIONS), never counted twice as review facts.
  // Linda's report (5 Dec 2026): Home said "1 fact we would otherwise assume for you" and held START on the relatives
  // statement, which the owner's default answers (No) and the Questions page and its badge never show. What Home
  // counts is what those pages ask (questionsbadge.server.ts): never the relatives statement.
  const toConfirm = toConfirmOf(review.entries);

  return {
    standing,
    profile: {
      exists: Boolean(p),
      hasName: has(p?.["full_name"]),
      hasEmail: has(p?.["email"]),
      // A number no U.S. employer's form takes is no number (phone.ts): the member is asked to correct it.
      hasPhone: has(p?.["phone"]) && phoneProblem(p?.["phone"]) === null,
      resumeChars: String(p?.["resume_text"] ?? "").trim().length,
      hasResumeFile: has(p?.["resume_file_path"]),
      hasPlace: placeOnFile(p as Record<string, unknown> | null),
      workAuth: {
        authorized: confirmedFact(
          "work_authorized",
          p as Record<string, unknown> | null,
          factMarks,
        ),
        sponsorship: confirmedFact(
          "needs_sponsorship",
          p as Record<string, unknown> | null,
          factMarks,
        ),
      },
      autopilot: p?.["autopilot"] === true,
      autoReply: p?.["auto_reply"] === true,
    },
    mail: {
      connected,
      mismatch: connected && Boolean(box) && Boolean(sentAs) && box !== sentAs,
      lastReadAt:
        ((syncRes.error ? null : syncRes.data) as { last_run_at?: string | null } | null)
          ?.last_run_at ?? null,
      connectedAt: connected ? (token?.connected_at ?? null) : null,
    },
    prefs: {
      exists: Boolean(cfg),
      titles: Array.isArray(cfg?.["titles"]) ? (cfg["titles"] as unknown[]).filter(has).length : 0,
      remoteOk: cfg?.["remote_ok"] === true,
      // Absent before migration 20261203120000: no such choice, so not remote only.
      remoteOnly: cfg?.["remote_only"] === true,
      employmentTypes: Array.isArray(cfg?.["employment_types"])
        ? (cfg["employment_types"] as string[])
        : null,
      radiusMiles:
        typeof cfg?.["radius_miles"] === "number" ? (cfg["radius_miles"] as number) : null,
      dailyCap: typeof cfg?.["daily_cap"] === "number" ? (cfg["daily_cap"] as number) : null,
    },
    review: {
      ready,
      factsToConfirm: toConfirm.length,
      conflicting: toConfirm.filter((e) => e.conflicting).length,
      questionsWaiting: review.requiredToUnblock,
      postingsWaiting: review.waitingPostings,
    },
    ownKey: keyRes.error
      ? undefined
      : has((keyRes.data as { gemini_key?: unknown } | null)?.gemini_key),
    // Nobody is asked for a key of their own any more (provision.mjs).
    mustHaveOwnKey: false,
  };
}

export type JourneyResult = {
  steps: JourneyStep[];
  complete: number;
  preconditions: Precondition[];
  canStart: boolean;
  running: boolean;
  /** For somebody already running: what to add, without stopping them (journey.ts stillToAdd). */
  stillToAdd: string[];
  startSays: string;
  stopSays: string;
};

export async function readJourney(db: JourneyDb): Promise<JourneyResult> {
  const facts = await loadFacts(db);
  const steps = journeySteps(facts);
  const pre = startPreconditions(facts);
  return {
    steps,
    complete: steps.filter((s) => s.done).length,
    preconditions: pre,
    canStart: canStart(pre),
    running: steps.find((s) => s.key === "start")?.done === true,
    stillToAdd: stillToAdd(facts),
    startSays: START_SAYS,
    stopSays: STOP_SAYS,
  };
}

export type SwitchResult =
  | { ok: true; running: boolean; said: string; backfill?: "started" | "not started" }
  | { ok: false; running: boolean; said: string; unmet: Precondition[] };

/**
 * The one START/STOP. START is refused, with what is missing, until every
 * precondition is met; it then switches on what start.ts's STARTED names,
 * with the person's own session, and asks the scheduler for the first full
 * reading (`backfill`, as the dashboard's START did). STOP switches
 * autopilot and automatic replies off; it is never refused.
 */
export async function setRunning(
  db: JourneyDb,
  on: boolean,
  wake: () => Promise<boolean> = async () => false,
): Promise<SwitchResult> {
  if (!on) {
    // apx/ux: STOP says "stopped" only when a row was written (an update that
    // row-level security filters to nothing is not an error, and is not a STOP).
    const { data, error } = await db
      .from("profile")
      .update({ autopilot: false, auto_reply: false })
      .eq("id", 1)
      .select("id");
    if (error) throw new Error(error.message);
    if (Array.isArray(data) && data.length === 0)
      return {
        ok: false,
        running: false,
        said: "STOP could not be recorded: your profile was not found. Open Settings once and press STOP again.",
        unmet: [],
      };
    // Beta acceptance: STOP also withdraws every application authorized on its own ("Send this application")
    // that has not been taken yet; the engine re-reads that authorization before pressing Submit.
    const { withdrawAllOnStop } = await import("@/lib/sendone.server");
    await withdrawAllOnStop(db);
    return { ok: true, running: false, said: STOP_SAYS };
  }
  const facts = await loadFacts(db);
  const pre = startPreconditions(facts);
  const unmet = pre.filter((p) => !p.met);
  if (unmet.length) {
    return {
      ok: false,
      running: facts.profile.autopilot,
      said: "Not started yet. First:",
      unmet,
    };
  }
  const { data, error } = await db
    .from("profile")
    .update({ ...STARTED })
    .eq("id", 1)
    .select("id");
  if (error) throw new Error(error.message);
  if (!Array.isArray(data) || data.length === 0) {
    return {
      ok: false,
      running: false,
      said: "Your profile could not be found; open Settings once and try again.",
      unmet: [],
    };
  }
  // The first full reading is asked for only when START switches autopilot
  // on, not on every press while it is already on: each one starts every
  // discovery job at once (watch.yml's backfill, itself at most every 30 min).
  const woke = facts.profile.autopilot ? false : await wake().catch(() => false);
  return { ok: true, running: true, said: START_SAYS, backfill: woke ? "started" : "not started" };
}

export type ActivityResult = {
  since: string;
  running: boolean;
  /**
   * `sent` and `confirmed` are ApplyNow's own sends only. An application the
   * person made themselves is in `byYou`, one an employer's page said was
   * already there in `alreadyThere`; neither is ever added to `sent`.
   */
  counts: FeedCounts;
  /** Applied by the person themselves ("I applied", or a job board's own receipt), and of those confirmed by the employer. */
  byYou: { sent: number; confirmed: number };
  /** Found already with the employer when the posting was opened: not sent in that round. */
  alreadyThere: number;
  /** Job-board postings waiting on the "Apply yourself" list (optional for the person; not part of needsYou). */
  applyYourself: number;
  /**
   * Interviews with a time on the calendar, soonest first (profile.interview_holds
   * marked booked, as the mailbox reader settles them): the time is the
   * employer's own, and the posting is named where the hold says which.
   */
  booked: Array<{
    start: string;
    end: string;
    kind: "in_person" | "phone" | "virtual" | null;
    jobId: string | null;
    title: string | null;
    employer: string | null;
  }>;
  /** Of the counts, how many things need the person now. */
  needsYou: number;
  items: FeedItem[];
};

// Postings waiting on the person outside the Questions page: hand-offs, uncertain sends, assessments, and
// applications already SENT and later held for a question ("Submitted — additional information needed").
const WAITING_FILTER = `help_reason.in.(${[...HANDOFF_REASONS, "unconfirmed", "interrupted", "assessment"].join(",")}),and(help_reason.in.(${QUESTION_REASONS.join(",")}),applied_at.not.is.null)`;

const JOB_COLUMNS =
  "id,title,company,status,help_reason,apply_mode,applied_at,confirm_state,confirmed_at,updated_at,url,apply_url";

async function rows<T>(
  q: PromiseLike<{ data: unknown; error: Err }>,
  fallback?: () => PromiseLike<{ data: unknown; error: Err }>,
): Promise<T[]> {
  const r = await q;
  if (r.error && fallback && missingThing(r.error)) return rows<T>(fallback());
  if (r.error) {
    if (missingThing(r.error)) return [];
    throw new Error(r.error.message);
  }
  return (r.data ?? []) as T[];
}

async function count(q: PromiseLike<{ count: number | null; error: Err }>): Promise<number> {
  const r = await q;
  if (r.error) {
    if (missingThing(r.error)) return 0;
    throw new Error(r.error.message);
  }
  return r.count ?? 0;
}

/** Applications on record since `since` whose apply_mode is `mode` (who sent them: journey.ts). */
const sentIn = (db: JourneyDb, since: string, mode: string) =>
  count(
    db
      .from("jobs")
      .select("id", { count: "exact", head: true })
      .eq("apply_mode", mode)
      .gte("applied_at", since),
  );
const confirmedIn = (db: JourneyDb, since: string, mode: string) =>
  count(
    db
      .from("jobs")
      .select("id", { count: "exact", head: true })
      .eq("apply_mode", mode)
      .eq("confirm_state", "confirmed")
      .gte("confirmed_at", since),
  );

/** The essential feed since `days` ago (1 to 90). */
export async function readActivity(db: JourneyDb, days = 14, limit = 50): Promise<ActivityResult> {
  const span = Math.min(90, Math.max(1, Math.round(days)));
  const since = new Date(Date.now() - span * 86_400_000).toISOString();
  const withHold = `${JOB_COLUMNS},send_hold`;
  const [
    sentRows,
    waitingRows,
    movingRows,
    emails,
    assessments,
    sentTotal,
    confirmedTotal,
    sentByYou,
    confirmedByYou,
    sentFound,
    confirmedFound,
    applyYourself,
    profile,
    review,
    notices,
  ] = await Promise.all([
    rows<JobRow>(
      db
        .from("jobs")
        .select(withHold)
        .gte("applied_at", since)
        .order("applied_at", { ascending: false })
        .limit(100),
      () =>
        db
          .from("jobs")
          .select(JOB_COLUMNS)
          .gte("applied_at", since)
          .order("applied_at", { ascending: false })
          .limit(100),
    ),
    rows<JobRow>(
      db
        .from("jobs")
        .select(withHold)
        .eq("status", "needs_help")
        .or(WAITING_FILTER)
        .order("updated_at", { ascending: false })
        .limit(100),
      () =>
        db
          .from("jobs")
          .select(JOB_COLUMNS)
          .eq("status", "needs_help")
          .or(WAITING_FILTER)
          .order("updated_at", { ascending: false })
          .limit(100),
    ),
    rows<JobRow>(
      db
        .from("jobs")
        .select(JOB_COLUMNS)
        .in("status", ["interview", "offer"])
        .order("updated_at", { ascending: false })
        .limit(50),
    ),
    rows<EmailRow>(
      db
        .from("emails")
        .select("id,message_id,subject,category,reply_state,received_at,job_id")
        .eq("direction", "in")
        .in("category", ["action_needed", "interview", "offer"])
        .gte("received_at", since)
        .order("received_at", { ascending: false })
        .limit(100),
    ),
    rows<AssessmentRow>(
      db
        .from("assessments")
        .select("id,status,due_at,due_text,invited_at,link,job_id,provider")
        .in("status", ["invited", "reminded"])
        .order("invited_at", { ascending: false })
        .limit(50),
    ),
    count(db.from("jobs").select("id", { count: "exact", head: true }).gte("applied_at", since)),
    count(
      db
        .from("jobs")
        .select("id", { count: "exact", head: true })
        .eq("confirm_state", "confirmed")
        .gte("confirmed_at", since),
    ),
    // Of those, the ones ApplyNow did not send: the person's own, and the
    // ones found already with the employer. Taken off the totals below.
    sentIn(db, since, BY_HAND),
    confirmedIn(db, since, BY_HAND),
    sentIn(db, since, FOUND_APPLIED),
    confirmedIn(db, since, FOUND_APPLIED),
    count(
      db
        .from("jobs")
        .select("id", { count: "exact", head: true })
        .eq("status", "needs_help")
        .eq("help_reason", "apply_yourself"),
    ),
    db.from("profile").select("autopilot,auto_reply,interview_holds").eq("id", 1).maybeSingle(),
    (async () => {
      // asr/rec4 (REC's hunk): the Questions badge is the Questions page's own count of unique questions in
      // "Needs your attention" (questionspage.server.ts, grouped by questiongroups.ts): the number the page shows,
      // never every wording of every parked posting. The applications answering them sends now (review.ts
      // unlockedByShown), never more.
      const { questionsPage } = await import("@/lib/questionspage.server");
      const { counts } = await questionsPage(db, { section: "A", limit: 1 });
      return {
        waiting: counts?.uniqueQuestions ?? 0,
        postings: counts?.applications.sentWhenShownAnswered ?? 0,
      };
    })(),
    // What cannot wait (urgent_notices), once notices are live: only rows the
    // pass has marked live are shown, so a database that only records shows none.
    rows<NoticeRow>(
      db
        .from("urgent_notices")
        .select("id,message_id,kind,asked,action,link,due_text,due_at,received_at,job_id")
        .eq("state", "open")
        .eq("mode", "live")
        .order("received_at", { ascending: false })
        .limit(30),
    ).catch(() => [] as NoticeRow[]),
  ]);
  const p = (profile.error ? null : profile.data) as {
    autopilot?: boolean;
    auto_reply?: boolean;
    interview_holds?: unknown;
  } | null;
  // Interviews with a time settled, still ahead.
  const { cleanHolds } = await import("@/lib/availability");
  const holds = cleanHolds(p?.interview_holds, new Date())
    .filter((h) => h.state === "booked")
    .sort((a, b) => a.start.localeCompare(b.start))
    .slice(0, 20);
  const heldFor = holds.map((h) => h.ref).filter((r) => /^[0-9a-f-]{36}$/i.test(r));
  // Jobs an email, an assessment or a booked interview names, so each can say whose it is.
  const jobs = [...movingRows, ...waitingRows, ...sentRows];
  const known = new Set(jobs.map((j) => j.id));
  const named = [
    ...new Set(
      [
        ...emails.map((e) => e.job_id),
        ...assessments.map((a) => a.job_id),
        ...heldFor,
        ...notices.map((n) => n.job_id),
      ].filter((id): id is string => !!id && !known.has(id)),
    ),
  ];
  if (named.length) {
    const more = await rows<JobRow>(
      db.from("jobs").select(JOB_COLUMNS).in("id", named.slice(0, 200)),
    );
    // Named only: a posting read for its name is not itself a feed item.
    for (const j of more)
      jobs.push({ ...j, status: "named", applied_at: null, confirm_state: null });
  }
  const feed = buildFeed({ jobs, emails, assessments, questions: review, since, limit, notices });
  const byYou: OtherCounts = {
    sentByYou,
    confirmedByYou,
    alreadyThere: sentFound,
  };
  const counts: FeedCounts = {
    ...feed.counts,
    sent: Math.max(0, sentTotal - byYou.sentByYou - sentFound),
    confirmed: Math.max(0, confirmedTotal - byYou.confirmedByYou - confirmedFound),
  };
  const byId = new Map(jobs.map((j) => [j.id, j]));
  const booked = holds.map((h) => {
    const j = byId.get(h.ref);
    return {
      start: h.start,
      end: h.end,
      kind: h.kind,
      jobId: j ? j.id : null,
      title: j?.title ?? null,
      employer: j?.company ?? null,
    };
  });
  return {
    since,
    running: p?.autopilot === true,
    counts,
    byYou: { sent: byYou.sentByYou, confirmed: byYou.confirmedByYou },
    alreadyThere: byYou.alreadyThere,
    applyYourself,
    booked,
    needsYou: needsYouTotal(counts),
    items: feed.items,
  };
}

export type HandledResult = {
  ok: boolean;
  state: "applied" | "not_applying" | "not_waiting";
  said: string;
};

/**
 * The extension-free end of a hand-off: a posting that waited on a human
 * check or a sign-in only the person can pass, or a job board's posting on
 * the "Apply yourself" list (BY_HAND_REASONS), done by them in their own
 * browser on any device, is recorded as they say. Only a posting of theirs
 * that is waiting for exactly that, never pressed and not held, is changed,
 * in one update whose conditions are the guard. Nothing is sent from here.
 *
 * "Applied" is recorded as the person's own (jobs.apply_mode = BY_HAND): it
 * is on record as applied, held against ever being sent again
 * (submitted_at), matched with the employer's receipt like any other, and
 * never counted as one ApplyNow sent, in the feed or in any report.
 */
export async function recordHandled(
  db: JourneyDb,
  jobId: string,
  outcome: "applied" | "not_applying",
): Promise<HandledResult> {
  const now = new Date().toISOString();
  const patch =
    outcome === "applied"
      ? {
          status: "applied",
          apply_mode: BY_HAND,
          applied_at: now,
          submitted_at: now,
          confirm_state: "pending",
          help_reason: null,
          last_error: "Applied by the person in their own browser.",
          updated_at: now,
        }
      : {
          status: "skipped",
          skip_reason: "the person chose not to apply",
          help_reason: null,
          updated_at: now,
        };
  const run = (withHold: boolean) => {
    const q = db
      .from("jobs")
      .update(patch)
      .eq("id", jobId)
      .eq("status", "needs_help")
      .in("help_reason", [...BY_HAND_REASONS])
      .is("submitted_at", null);
    return (withHold ? q.is("send_hold", null) : q) as {
      select: (c: string) => PromiseLike<{ data: unknown; error: Err }>;
    };
  };
  let r = await run(true).select("id");
  if (r.error && missingThing(r.error)) r = await run(false).select("id");
  if (r.error) throw new Error(r.error.message);
  const changed = Array.isArray(r.data) && r.data.length > 0;
  if (!changed)
    return {
      ok: false,
      state: "not_waiting",
      said: "This posting is not waiting for you to apply by hand (it may have moved on already); nothing was changed.",
    };
  return outcome === "applied"
    ? {
        ok: true,
        state: "applied",
        said: "Recorded as applied by you (counted as yours, not as one ApplyNow sent). The employer's receipt is matched from your mail as usual.",
      }
    : { ok: true, state: "not_applying", said: "Set aside; it is not tried again." };
}

export { QUESTION_REASONS };
