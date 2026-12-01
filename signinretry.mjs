/**
 * signinretry.mjs: the engine's sign-in to the database, and every other
 * request that matters, with bounded retries (docs/RESILIENCE.md).
 *
 * Only an answer that says the database could not be reached is tried again:
 * no answer at all (DNS, TLS, timeout, reset) or a 5xx from the edge in front
 * of it (522: the edge could not reach the database in time; 520, 502, 503,
 * 504). A 4xx (a wrong password, a refused account, a rate limit) is never
 * retried: it is not going to change by asking again.
 *
 * Waits grow exponentially and are drawn with full jitter: the n-th wait is
 * anywhere between a floor and min(cap, base * factor^n), drawn from a
 * generator seeded by the job (run, attempt, job, lane, person, process). So
 * fourteen lanes that met the same outage at the same second do not come
 * back at the same second: no retry storm. The defaults keep the old
 * envelope (at most 10 s, then at most 30 s; three tries).
 *
 * A run has a retry budget (AP_RETRY_CAP, 4 by default) shared by every
 * request of the process, and by every process of a lane where
 * AP_RETRY_LEDGER names a file (forusers.mjs sets one). Spent, nothing is
 * retried again in that run: the caller is told at once.
 *
 * While the database breaker is open (AP_DB_BREAKER=open, or the guard in
 * budget.mjs has seen the database unreachable in this process) no sign-in
 * is tried at all: the caller gets "suspended: database unreachable" at once.
 *
 * A run from a branch never signs in to production unless it was started
 * with an explicit input saying so (AP_PROD_FROM_BRANCH=1, set by the
 * workflow from its prod_from_branch input, and only inside the dev group).
 */
import fs from "node:fs";

/** The old fixed waits, kept as the envelope's upper bounds (and for callers that pass their own). */
export const SIGNIN_WAITS = [10_000, 30_000];
export const BACKOFF = { base: 10_000, factor: 3, cap: 60_000, floor: 250, retries: 2 };
/** The exit code of a run that did nothing because the database could not be reached (EX_TEMPFAIL). */
export const SUSPENDED_EXIT = 75;
/** The production project's host; every other host (the e2e stand-in, a local Postgres) is not fenced. */
export const PROD_HOST = "inqhfkshqndkxyztzita.supabase.co";

/** FNV-1a of a string: a seed. */
export function hash32(s) {
  let h = 0x811c9dc5;
  for (const c of String(s)) { h ^= c.codePointAt(0); h = Math.imul(h, 0x01000193) >>> 0; }
  return h >>> 0;
}
/** mulberry32: a small generator, the same numbers for the same seed. */
export function rng(seed) {
  let a = typeof seed === "number" ? seed >>> 0 : hash32(seed);
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
/** This job's seed: run, attempt, job, lane, person and process, so no two lanes draw alike. */
export function jobSeed(env = process.env, pid = process.pid) {
  return [env.GITHUB_RUN_ID, env.GITHUB_RUN_ATTEMPT, env.GITHUB_JOB, env.ATS_ONLY, env.AP_ACT_AS, env.AP_LANE_SEED, pid].map((v) => v ?? "").join("|");
}
/** The n-th wait (0-based), full jitter between the floor and min(cap, base * factor^n). */
export function backoffDelay(n, draw, { base = BACKOFF.base, factor = BACKOFF.factor, cap = BACKOFF.cap, floor = BACKOFF.floor } = {}) {
  const top = Math.min(cap, base * factor ** n);
  return Math.round(floor + draw() * Math.max(0, top - floor));
}
/** The first `count` waits for a seed. */
export function backoffDelays(seed, count = BACKOFF.retries, opts = {}) {
  const draw = rng(seed);
  return Array.from({ length: count }, (_, n) => backoffDelay(n, draw, opts));
}

/** Whether an answer (a status, or a thrown error) says the database could not be reached: no answer, or a 5xx. Never a 4xx. */
export function unreachable(x) {
  if (typeof x === "number") return x === 0 || x >= 500;
  const m = String(x?.message ?? x ?? "");
  if (/\b(DB|Sign-in failed) 4\d\d\b/.test(m)) return false;
  return /fetch failed|network|socket|ECONNRESET|ECONNREFUSED|ETIMEDOUT|EAI_AGAIN|ENOTFOUND|UND_ERR|terminated|aborted|timeout|TimeoutError|AbortError|DB_SUSPENDED/i.test(m) || /\b(DB|Sign-in failed) 5\d\d\b/.test(m);
}

/**
 * The run's retry budgets: sign-ins (AP_RETRY_CAP, 4: per process, and per
 * lane where AP_RETRY_LEDGER names a file), and other requests
 * (AP_REST_RETRY_CAP, 40 a process).
 */
export const RETRIES = { spent: 0, rest: 0 };
export function retryCap(env = process.env, kind = "signin") {
  const v = kind === "rest" ? env.AP_REST_RETRY_CAP : env.AP_RETRY_CAP;
  const n = Number(v);
  return v !== undefined && v !== "" && Number.isFinite(n) && n >= 0 ? n : kind === "rest" ? 40 : 4;
}
export function takeRetry(env = process.env, kind = "signin") {
  const cap = retryCap(env, kind);
  if (kind === "rest") {
    if (RETRIES.rest >= cap) return false;
    RETRIES.rest++;
    return true;
  }
  const ledger = env.AP_RETRY_LEDGER;
  if (ledger) {
    let used = 0;
    try { used = fs.statSync(ledger).size; } catch { /* none yet */ }
    if (used >= cap) return false;
    try { fs.appendFileSync(ledger, "r"); } catch { /* the in-process count still holds */ }
  }
  if (RETRIES.spent >= cap) return false;
  RETRIES.spent++;
  return true;
}

/** Why a branch run may not sign in to this database, or null where it may. */
export function prodFence(url, env = process.env) {
  let host = "";
  try { host = new URL(url).host; } catch { return null; }
  if (host !== PROD_HOST) return null;
  const ref = env.GITHUB_REF ?? "";
  if (env.GITHUB_ACTIONS !== "true" || ref === "refs/heads/main") return null;
  if (env.AP_PROD_FROM_BRANCH === "1") return null;
  return "refused: a run from a branch never signs in to production unless started with prod_from_branch (and then only in the dev group)";
}

/** Whether this process already knows the database is unreachable (the breaker, or the guard in budget.mjs). */
export function breakerOpen(env = process.env) {
  if (env.AP_DB_BREAKER === "open") return "the breaker is open";
  const g = globalThis.__apDbGuard;
  if (g?.open?.()) return "this run has seen the database unreachable";
  return null;
}

/** The one line a run says when it stops because the database could not be reached. */
export function suspendedLine(why = "") {
  return `suspended: database unreachable${why ? ` (${why})` : ""}; nothing was claimed or changed, and the clock starts the work again once it answers`;
}
export class Unreachable extends Error {
  constructor(why) {
    super(suspendedLine(why));
    this.unreachable = true;
    this.why = why;
  }
}

/**
 * Sign in, trying again only while the database cannot be reached.
 * `waits` (fixed waits) is kept for callers and checks that pass their own;
 * without it the waits are drawn as above from `seed` (the job's own).
 */
export async function signInWithRetry({ fetchImpl = fetch, url, headers, body, waits = null, sleep = (ms) => new Promise((r) => setTimeout(r, ms)), log = () => {}, timeoutMs = 45_000, seed = jobSeed(), retries = BACKOFF.retries, env = process.env } = {}) {
  const fenced = prodFence(url, env);
  if (fenced) throw new Error(fenced);
  const open = breakerOpen(env);
  if (open) throw new Unreachable(open);
  const draw = rng(seed);
  const most = waits ? waits.length : retries;
  for (let i = 0; ; i++) {
    let res = null;
    let why = "";
    try {
      res = await fetchImpl(url, { method: "POST", headers, body, signal: AbortSignal.timeout(timeoutMs) });
    } catch (e) {
      why = `no answer (${String(e?.cause?.code ?? e?.name ?? "error")})`;
    }
    if (res?.ok) return res.json();
    if (res && res.status < 500) {
      const text = (await res.text().catch(() => "")).slice(0, 200);
      throw new Error(`Sign-in failed ${res.status}: ${text}`);
    }
    if (res) {
      why = `${res.status} from the database's edge`;
      await res.body?.cancel?.().catch(() => {});
    }
    // AP_BACKOFF_BASE_MS: a shorter envelope for the isolated tests only.
    const wait = waits ? waits[i] : backoffDelay(i, draw, Number(env.AP_BACKOFF_BASE_MS) > 0 ? { base: Number(env.AP_BACKOFF_BASE_MS), floor: 10 } : {});
    if (i < most && !breakerOpen(env) && takeRetry(env)) {
      log(`database sign-in: ${why}; trying again in ${Math.round(wait / 1000)} s (${i + 1} of ${most} retries)`);
      await sleep(wait);
      continue;
    }
    const e = new Unreachable(`sign-in ${res ? res.status : "had no answer"} after ${i + 1} tries`);
    e.message = `Sign-in failed ${res ? res.status : "with no answer"} after ${i + 1} tries: the database could not be reached; nothing was claimed or changed, and the next round tries again (${suspendedLine()})`;
    throw e;
  }
}

/**
 * Any request that matters, asked again on the same terms: `ask` is a
 * function that makes the request and throws on failure (as the engine's
 * own db() does: "DB 522: ..."). For reads, or a write the caller knows is
 * safe to send twice; never for the press of a Submit.
 */
export async function retrying(ask, { what = "request", sleep = (ms) => new Promise((r) => setTimeout(r, ms)), log = () => {}, seed = jobSeed(), retries = BACKOFF.retries, env = process.env, opts = {} } = {}) {
  const draw = rng(`${seed}|${what}`);
  for (let i = 0; ; i++) {
    try {
      return await ask();
    } catch (e) {
      if (!unreachable(e) || i >= retries || breakerOpen(env) || !takeRetry(env, "rest")) throw e;
      const wait = backoffDelay(i, draw, { base: 1_000, factor: 3, cap: 15_000, floor: 100, ...opts });
      log(`${what}: the database did not answer; asked again in ${(wait / 1000).toFixed(1)} s`);
      await sleep(wait);
    }
  }
}
