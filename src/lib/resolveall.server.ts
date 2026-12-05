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

import {
  age21FromBirth,
  effectiveStanding,
  STANDING,
  STANDING_KEYS,
  standingAskable,
  withStanding,
  type StandingAnswers,
} from "@/lib/standing";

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
  /**
   * The person has answered this since the pass that listed it (P0, 3 Dec):
   * no longer theirs to answer; ApplyNow applies it on the next pass, which
   * a save starts (requestPass). Never dropped from the list: a question the
   * pass still asks after the answer is a different one and returns as theirs.
   */
  answeredSincePass?: boolean;
};

export const RESOLVE_LAYERS = [
  "yours",
  "researchable",
  "recognition",
  "form execution",
  "external",
] as const;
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
    /** The person's own answer (null: none given). */
    value: string | null;
    at: string | null;
    /** The answer that stands: theirs, else the owner's default (owner's decisions of 5 Dec 2026), else the age read from the date of birth. */
    effective?: string | null;
    /** `effective` is the owner's default ("default") or read from the date of birth ("birth"), not the person's own words. */
    from?: "own" | "default" | "birth" | null;
    /** Whether it is asked as a question at all (never a default, nor the age with a date of birth on file). */
    askable?: boolean;
  }[];
  /** Whether a date of birth is on file (it answers every age question; never shown here). */
  dobOnFile?: boolean;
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
      freedSoFar:
        e.freed_so_far === null || e.freed_so_far === undefined
          ? null
          : Number(e.freed_so_far) || 0,
      cut: e.cut === true,
      layer: (RESOLVE_LAYERS as readonly string[]).includes(String(e.layer))
        ? (e.layer as ResolveLayer)
        : "yours",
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
    .in("help_reason", ["incomplete", "unknown_question", "private_detail"])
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
  const last = view(newest);
  if (last && last.remaining.length) {
    const answered = await answeredAt(db);
    const passAt = Date.parse(last.at);
    for (const item of last.remaining) {
      const at = answered.get(item.ask);
      if (at !== undefined && (!Number.isFinite(passAt) || at > passAt)) {
        item.answeredSincePass = true;
        item.layer = "recognition";
      }
    }
  }
  return { ready: true, last, requestedAt, pending, stalled, waitingPostings };
}

/**
 * When the person last answered each thing a pass can ask of them, as the
 * pass names it: "fact:<field>", "statement:<id>" and "selfid:<category>"
 * from their confirmed review marks, "standing:<key>" from their standing answers. A read that
 * fails gives nothing (the list then stays as the pass left it).
 */
export async function answeredAt(db: Db): Promise<Map<string, number>> {
  const out = new Map<string, number>();
  const put = (ask: string, at: unknown) => {
    const t = Date.parse(String(at ?? ""));
    if (ask && Number.isFinite(t) && t > (out.get(ask) ?? -Infinity)) out.set(ask, t);
  };
  const [marks, standing] = await Promise.all([
    Promise.resolve(
      db.from("review_marks").select("item,state,value,at").eq("state", "confirmed").limit(5000),
    ).catch(() => ({ data: null, error: true })),
    Promise.resolve(db.from("profile").select("standing_answers").limit(1).maybeSingle()).catch(
      () => ({ data: null, error: true }),
    ),
  ]);
  if (!marks.error)
    for (const m of (marks.data ?? []) as Array<{ item?: string; value?: unknown; at?: unknown }>)
      if (String(m.value ?? "").trim() && /^(fact|statement|selfid):/.test(String(m.item ?? "")))
        put(String(m.item), m.at);
  const own = (standing.data as { standing_answers?: unknown } | null)?.standing_answers;
  if (!standing.error && own && typeof own === "object")
    for (const [key, v] of Object.entries(own as Record<string, { value?: unknown; at?: unknown }>))
      if (v && String(v.value ?? "").trim()) put(`standing:${key}`, v.at);
  return out;
}

/** The engine's resolve pass is asked for at most this often by saves (the button is never throttled). */
export const SAVE_PASS_EVERY_MS = 5 * 60 * 1000;
/** At most one pass a minute per person from one server instance (asr/life3). */
export const PASS_MIN_GAP_MS = 60 * 1000;
const DISPATCHED = new Map<string, number>();
/** For tests only: forget the instance's record of who started a pass when. */
export const forgetDispatches = () => DISPATCHED.clear();

/**
 * Start the engine's resolve pass (answers.yml, event `resolve`), as the
 * Resolve All button does. With `fromSave`, a pass already asked for in the
 * last few minutes and not yet landed is enough: the newest waiting run
 * reads every answer saved by then. A test account never starts one.
 */
export async function requestPass(
  db: Db,
  claims: unknown,
  opts: { fromSave?: boolean; now?: Date; fetchFn?: typeof fetch } = {},
): Promise<boolean> {
  // Never throws: it runs after a save, and a pass that could not be started must not turn a kept answer into
  // "Couldn't save" (cert/ui2). The round's own pass applies every saved answer anyway.
  try {
    return await requestPassInner(db, claims, opts);
  } catch {
    return false;
  }
}

async function requestPassInner(
  db: Db,
  claims: unknown,
  opts: { fromSave?: boolean; now?: Date; fetchFn?: typeof fetch },
): Promise<boolean> {
  const { testClaims } = await import("@/lib/testfence");
  const env = typeof process === "undefined" ? ({} as Record<string, string | undefined>) : process.env;
  const token = env["GITHUB_TOKEN"];
  const repo = env["GITHUB_REPO"];
  if (!token || !repo || testClaims(claims)) return false;
  // asr/life3 (security assessment, 3 Dec): the dispatch uses the owner's repository token, so only an active
  // person (the owner or an approved member, asked of the database as that person) may start one; a held or
  // revoked login starts nothing. And one person starts at most one pass a minute from this server instance,
  // and none while their last one is still on its way: a script pressing Resolve All cannot spend the token's
  // API allowance (the workflow's concurrency group already holds the runners to one running, one waiting).
  const { isActivePerson } = await import("@/lib/activeperson.server");
  if (!(await isActivePerson(db))) return false;
  const now = (opts.now ?? new Date()).getTime();
  const who = String((claims as { sub?: unknown } | null)?.sub ?? "");
  const lastHere = who ? DISPATCHED.get(who) : undefined;
  if (lastHere !== undefined && now - lastHere < PASS_MIN_GAP_MS) return true;
  {
    const { data } = await db
      .from("resolve_passes")
      .select("at,requested_at")
      .eq("source", "button")
      .limit(1);
    const row = ((data ?? []) as Array<{ at?: string | null; requested_at?: string | null }>)[0];
    const asked = Date.parse(String(row?.requested_at ?? ""));
    const landed = Date.parse(String(row?.at ?? ""));
    if (Number.isFinite(asked) && now - asked < SAVE_PASS_EVERY_MS && !(landed >= asked))
      return true;
  }
  try {
    const res = await (opts.fetchFn ?? fetch)(`https://api.github.com/repos/${repo}/dispatches`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
        Accept: "application/vnd.github+json",
        "X-GitHub-Api-Version": "2022-11-28",
        "Content-Type": "application/json",
        "User-Agent": "ApplyNow",
      },
      body: JSON.stringify({ event_type: "resolve" }),
      signal: AbortSignal.timeout(15_000),
    });
    const started = res.status === 204;
    // Marked only once the pass is on its way, so the page never waits on one that never started.
    if (started) {
      if (who) DISPATCHED.set(who, now);
      if (DISPATCHED.size > 5000) DISPATCHED.clear();
      await markRequested(db);
    }
    return started;
  } catch {
    return false;
  }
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

export async function readStanding(db: Db, now = new Date()): Promise<StandingState> {
  let { data, error } = await db
    .from("profile")
    .select("standing_answers, date_of_birth")
    .limit(1)
    .maybeSingle();
  // An older database without the date of birth: the standing answers alone, as before.
  if (error)
    ({ data, error } = await db.from("profile").select("standing_answers").limit(1).maybeSingle());
  const own: StandingAnswers =
    !error && data?.standing_answers && typeof data.standing_answers === "object"
      ? (data.standing_answers as StandingAnswers)
      : {};
  // The complete-history statement, where the person answered it: a "No" there means "none" is not assumed.
  let statements: Record<string, string> = {};
  try {
    const { data: marks } = await db
      .from("review_marks")
      .select("item, state, value")
      .eq("item", "statement:resume_complete")
      .eq("state", "confirmed")
      .limit(1);
    const said = String((marks as { value?: unknown }[] | null)?.[0]?.value ?? "").trim();
    statements = /^n/i.test(said) ? { resume_complete: "No" } : /^y/i.test(said) ? { resume_complete: "Yes" } : {};
  } catch {
    statements = {};
  }
  const dob = (data as { date_of_birth?: unknown } | null)?.date_of_birth ?? null;
  const dobOnFile = Boolean(String(dob ?? "").trim());
  const age21 = age21FromBirth(dob, now);
  return {
    ready: !error,
    dobOnFile,
    questions: STANDING_KEYS.map((key) => {
      const e = effectiveStanding(own, key, statements);
      // The age is read from the date of birth whenever one is on file, as the engine reads it (eligibility.mjs).
      const birth = key === "age_21" && age21 ? age21 : null;
      return {
        key,
        label: STANDING[key].label,
        kind: STANDING[key].kind,
        value: own[key]?.value ?? null,
        at: own[key]?.at ?? null,
        effective: birth ?? e?.value ?? null,
        from: birth ? "birth" : e ? (e.assumed ? "default" : "own") : null,
        askable: standingAskable(key, { dobOnFile }),
      };
    }),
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
