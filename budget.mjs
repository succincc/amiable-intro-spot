/**
 * budget.mjs: shared database budgets, per-worker limits, query timing and
 * backpressure, and the guard every engine process runs under
 * (docs/RESILIENCE.md).
 *
 * The guard is installed when this file is preloaded with AP_DB_GUARD=1
 * (forusers.mjs starts every job so: `node --import ./budget.mjs`). It
 * wraps fetch for requests to the database (SUPABASE_URL) and nothing else:
 *
 *   fence     a branch run's sign-in to production is refused (signinretry.mjs prodFence)
 *   breaker   after AP_DB_TRIP (5) answers in a row that say the database is
 *             unreachable (no answer, 5xx), every further request of the
 *             process fails at once ("DB_SUSPENDED") instead of hammering an
 *             edge that is down; one trial request is let through every
 *             AP_DB_COOL_MS (60 s), and an answer closes it again
 *   pace      at most AP_DB_PER_MIN requests a minute (600), a token bucket;
 *             after a full page (1,000 rows), a pause of AP_DB_PAGE_PAUSE_MS (250)
 *   timing    every request's time and outcome: p50/p95, slow (over
 *             AP_DB_SLOW_MS, 2 s), 5xx, timeouts, no answer, failed writes
 *   ledger    at exit, the counts go to AP_DB_LEDGER/<pid>.json, so the
 *             runner (forusers.mjs) can say the round's numbers and refuse to
 *             call a round green when a write could not be persisted
 *
 * Counts only, never a path's values or a body: the log is public.
 */
import fs from "node:fs";
import path from "node:path";
import { prodFence, PROD_HOST } from "./signinretry.mjs";
import { expandLimits } from "./dblimits.mjs";

export const LIMITS = {
  perMinute: 600,
  burst: 60,
  pagePauseMs: 250,
  slowMs: 2_000,
  trip: 5,
  coolMs: 60_000,
  // Backpressure (apply.mjs claimGate): slow down past p95 slowP95, stop
  // claiming past stopP95 or an error share above stopErr, once minCalls
  // requests have been seen in the window.
  slowP95: 2_500,
  stopP95: 8_000,
  stopErr: 0.25,
  slowErr: 0.08,
  minCalls: 20,
  window: 200,
  // The disk-I/O budget (the free plan's, not shown to the engine): rows read
  // a minute per process, a token bucket; a heavy sequential read is paced
  // to it instead of pulling a whole table at once.
  rowsPerMin: 30_000,
  // Connections: requests in flight at once per process (each holds one of
  // the data API's pooled connections while it runs).
  inFlight: 6,
};
export function limitsFrom(env = process.env) {
  const n = (k, d) => (Number(env[k]) > 0 ? Number(env[k]) : d);
  // The degraded/failed thresholds (docs/RESILIENCE.md, "Thresholds"): repository variables where set.
  const f = (k, d) => (Number(env[k]) > 0 && Number(env[k]) < 1 ? Number(env[k]) : d);
  const own = { ...LIMITS, slowP95: n("AP_DB_SLOW_P95_MS", LIMITS.slowP95), stopP95: n("AP_DB_STOP_P95_MS", LIMITS.stopP95), slowErr: f("AP_DB_SLOW_ERR", LIMITS.slowErr), stopErr: f("AP_DB_STOP_ERR", LIMITS.stopErr), perMinute: n("AP_DB_PER_MIN", LIMITS.perMinute), pagePauseMs: env.AP_DB_PAGE_PAUSE_MS === "0" ? 0 : n("AP_DB_PAGE_PAUSE_MS", LIMITS.pagePauseMs), slowMs: n("AP_DB_SLOW_MS", LIMITS.slowMs), trip: n("AP_DB_TRIP", LIMITS.trip), coolMs: n("AP_DB_COOL_MS", LIMITS.coolMs), rowsPerMin: n("AP_DB_ROWS_PER_MIN", LIMITS.rowsPerMin), inFlight: n("AP_DB_IN_FLIGHT", LIMITS.inFlight) };
  return shareOfWhole(own, env);
}

/**
 * One ceiling for the whole round, not one per worker (6 Dec 2026: the database fell over with every limit above
 * set per process; a round runs a worker per lane, up to fourteen lanes, each with up to six people side by side,
 * so 600 requests a minute and six at once each came to thousands a minute and hundreds at once, and every tester
 * added raised it). The round's workers split TOTAL between them: AP_DB_LANES (the round's lanes, apply.yml) times
 * AP_SIDE_BY_SIDE (people at once in a lane, forusers.mjs). More testers make a round longer, never the database's
 * load higher. Each worker keeps a floor so none stands still; a worker alone keeps its own limits.
 */
export const TOTAL = { perMinute: 720, inFlight: 12, rowsPerMin: 90_000 };
export const FLOOR = { perMinute: 8, inFlight: 1, rowsPerMin: 1_500 };
export function shareOfWhole(own, env = process.env) {
  const k = (v) => Math.max(1, Math.floor(Number(v) || 1));
  const share = k(env.AP_DB_LANES) * k(env.AP_SIDE_BY_SIDE);
  // A workflow's own slice (its AP_DB_TOTAL_* set in its file) holds even for a single worker.
  const sliced = ["AP_DB_TOTAL_PER_MIN", "AP_DB_TOTAL_IN_FLIGHT", "AP_DB_TOTAL_ROWS_PER_MIN"].some((key) => Number(env[key]) > 0);
  if (share <= 1 && !sliced) return { ...own, share: 1 };
  const total = (key, d) => (Number(env[key]) > 0 ? Number(env[key]) : d);
  const part = (key, envKey) => Math.max(FLOOR[key], Math.min(own[key], Math.floor(total(envKey, TOTAL[key]) / share)));
  const perMinute = part("perMinute", "AP_DB_TOTAL_PER_MIN");
  // The bucket's burst shrinks with the part (sixty at once from each of eighty workers is thousands at once), to
  // three minutes' worth: a worker's start-up reads go at once, its steady work keeps to its part.
  return { ...own, share, perMinute, burst: Math.max(5, Math.min(own.burst, perMinute * 3)), inFlight: part("inFlight", "AP_DB_TOTAL_IN_FLIGHT"), rowsPerMin: part("rowsPerMin", "AP_DB_TOTAL_ROWS_PER_MIN") };
}

/** A token bucket: `take()` resolves when a request may go. */
export class Bucket {
  constructor(perMinute, burst = LIMITS.burst, now = () => Date.now(), sleep = (ms) => new Promise((r) => setTimeout(r, ms))) {
    this.rate = perMinute / 60_000;
    this.burst = Math.max(1, burst);
    this.tokens = this.burst;
    this.at = now();
    this.now = now;
    this.sleep = sleep;
    this.waited = 0;
  }
  refill() {
    const t = this.now();
    this.tokens = Math.min(this.burst, this.tokens + (t - this.at) * this.rate);
    this.at = t;
  }
  /** One request (or `n` rows): waits while the bucket is short. A take larger than the burst runs it into debt, paid by waiting. */
  async take(n = 1) {
    this.refill();
    const need = Math.min(n, this.burst);
    while (this.tokens < need) {
      const ms = Math.ceil((need - this.tokens) / this.rate);
      this.waited += ms;
      await this.sleep(ms);
      this.refill();
    }
    this.tokens -= n;
  }
}

/** At most `limit` at once (connections held per process). */
export class Gate {
  constructor(limit) { this.limit = Math.max(1, limit); this.busy = 0; this.queue = []; this.most = 0; this.queued = 0; }
  async enter() {
    if (this.busy >= this.limit) { this.queued++; await new Promise((r) => this.queue.push(r)); }
    this.busy++;
    if (this.busy > this.most) this.most = this.busy;
  }
  leave() { this.busy--; const next = this.queue.shift(); if (next) next(); }
}

export function percentile(sorted, p) {
  if (!sorted.length) return 0;
  return sorted[Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1))];
}

/** The timing of database calls: counts only. */
export class DbStats {
  constructor(slowMs = LIMITS.slowMs, keep = 5000) {
    this.slowMs = slowMs;
    this.keep = keep;
    this.ms = [];
    this.recent = [];
    this.calls = 0;
    this.slow = 0;
    this.e5xx = 0;
    this.timeouts = 0;
    this.noAnswer = 0;
    this.writesFailed = 0;
    this.suspended = 0;
    this.e4xx = 0;
    this.rows = 0;
    this.stmtTimeouts = 0;
    this.trouble = {};
  }
  /**
   * outcome: a status number, or "timeout" / "none" (no answer) / "suspended"
   * (the breaker refused it) / "statement" (the database answered that it
   * cancelled this one statement as too long: alive, so never a reason to
   * call it unreachable; a write so cancelled was still not persisted).
   * `kind` is the method and the table or function asked ("PATCH answers"),
   * never a value: what was slow or failed is counted by it.
   */
  record(ms, outcome, write = false, kind = "") {
    this.calls++;
    if (outcome === "suspended") { this.suspended++; if (write) this.writesFailed++; this.push(0, false); return; }
    if (this.ms.length < this.keep) this.ms.push(ms);
    if (ms > this.slowMs) this.slow++;
    if (kind && (ms > this.slowMs || outcome === "statement" || outcome === "timeout" || outcome === "none" || outcome >= 500)) {
      const t = (this.trouble[kind] ??= { n: 0, most: 0 });
      t.n++; t.most = Math.max(t.most, Math.round(ms));
    }
    if (outcome === "statement") { this.stmtTimeouts++; if (write) this.writesFailed++; this.push(ms, false); return; }
    let bad = false;
    if (outcome === "timeout") { this.timeouts++; bad = true; }
    else if (outcome === "none") { this.noAnswer++; bad = true; }
    else if (outcome >= 500) { this.e5xx++; bad = true; }
    else if (outcome >= 400) this.e4xx++;
    if (bad && write) this.writesFailed++;
    this.push(ms, bad);
  }
  push(ms, bad) {
    this.recent.push([ms, bad]);
    if (this.recent.length > LIMITS.window) this.recent.shift();
  }
  window() {
    const ms = this.recent.map((r) => r[0]).sort((a, b) => a - b);
    const bad = this.recent.filter((r) => r[1]).length;
    return { calls: this.recent.length, p95: percentile(ms, 95), errRate: this.recent.length ? bad / this.recent.length : 0 };
  }
  summary() {
    const s = [...this.ms].sort((a, b) => a - b);
    return { calls: this.calls, p50: percentile(s, 50), p95: percentile(s, 95), slow: this.slow, e5xx: this.e5xx, timeouts: this.timeouts, noAnswer: this.noAnswer, writesFailed: this.writesFailed, suspended: this.suspended, e4xx: this.e4xx, rows: this.rows, stmtTimeouts: this.stmtTimeouts, trouble: this.trouble, samples: s.length <= 2000 ? s : s.filter((_, i) => i % Math.ceil(s.length / 2000) === 0) };
  }
}

/** Merged numbers of several processes' ledgers. */
export function mergeLedgers(list) {
  const out = { calls: 0, slow: 0, e5xx: 0, timeouts: 0, noAnswer: 0, writesFailed: 0, suspended: 0, e4xx: 0, rows: 0, rowsPacedMs: 0, stmtTimeouts: 0, inFlightMost: 0, tripped: 0, unreachable: 0, trouble: {}, processes: list.length };
  const ms = [];
  for (const l of list) {
    for (const k of ["calls", "slow", "e5xx", "timeouts", "noAnswer", "writesFailed", "suspended", "e4xx", "rows", "rowsPacedMs", "stmtTimeouts"]) out[k] += Number(l?.[k] ?? 0);
    for (const [k, t] of Object.entries(l?.trouble ?? {})) { const o = (out.trouble[k] ??= { n: 0, most: 0 }); o.n += Number(t?.n ?? 0); o.most = Math.max(o.most, Number(t?.most ?? 0)); }
    out.inFlightMost = Math.max(out.inFlightMost, Number(l?.inFlightMost ?? 0));
    if (l?.tripped) out.tripped++;
    if (l?.unreachable) out.unreachable++;
    ms.push(...(l?.samples ?? []));
  }
  ms.sort((a, b) => a - b);
  out.p50 = percentile(ms, 50);
  out.p95 = percentile(ms, 95);
  return out;
}
export function readLedgers(dir) {
  try {
    return fs.readdirSync(dir).filter((f) => f.endsWith(".json")).map((f) => { try { return JSON.parse(fs.readFileSync(path.join(dir, f), "utf8")); } catch { return null; } }).filter(Boolean);
  } catch { return []; }
}
/** The round's one line of database timing, counts only. */
export function timingLine(m) {
  return `database this round: ${m.calls} call(s), p50 ${m.p50} ms, p95 ${m.p95} ms, slow ${m.slow}, 5xx ${m.e5xx}, timeouts ${m.timeouts}, no answer ${m.noAnswer}, refused while the breaker was open ${m.suspended}; rows read ${m.rows ?? 0} (paced ${Math.round((m.rowsPacedMs ?? 0) / 1000)} s for the read budget), most in flight at once ${m.inFlightMost ?? 0}; writes that could not be persisted ${m.writesFailed}${m.stmtTimeouts ? `; statements the database cancelled as too long ${m.stmtTimeouts}` : ""}${troubleWords(m.trouble)}`;
}
/** What was slow or failed, by method and table or function, the five most; names of tables only. */
export function troubleWords(trouble) {
  const top = Object.entries(trouble ?? {}).sort((a, b) => b[1].n - a[1].n || b[1].most - a[1].most).slice(0, 5);
  return top.length ? `; slow or failed, by what was asked: ${top.map(([k, t]) => `${k} ${t.n} (longest ${t.most} ms)`).join(", ")}` : "";
}
/** The method and the table or function of a database request: "PATCH answers", "POST rpc/claim_next_job". Never a filter or a value. */
export function kindOf(url, method, base = "") {
  const m = /\/rest\/v1\/((?:rpc\/)?[A-Za-z_][A-Za-z0-9_]*)/.exec(String(url).slice(String(base).length));
  return m ? `${method} ${m[1]}` : "";
}
/** Whether a 5xx answer's body says the database cancelled one statement as too long (SQLSTATE 57014). The database answered: it is alive. */
export function statementCancelled(body) {
  return /"code"\s*:\s*"57014"|canceling statement due to statement timeout/i.test(String(body ?? "").slice(0, 2000));
}
/**
 * Whether a round may be called a success: not when a write could not be
 * persisted, nor when the database was found unreachable. "degraded" (exit
 * 75) is never green.
 */
export function roundVerdict(m) {
  if (m.writesFailed > 0) return { ok: false, word: "degraded", why: `${m.writesFailed} write(s) could not be persisted (${m.stmtTimeouts && m.stmtTimeouts >= m.writesFailed ? "the database cancelled them as too long" : "the database did not answer"}); nothing pressed was lost: every press is written before it is made` };
  if (m.tripped > 0 || m.unreachable > 0) return { ok: false, word: "degraded", why: "the database became unreachable during the round; work stopped early and the rest waits for the next round" };
  return { ok: true, word: "ok", why: "" };
}

/** Backpressure from recent timing: "ok", "slow" (claim less, pause first) or "stop" (claim nothing more). */
export function pressure(win, L = LIMITS) {
  if (win.calls < L.minCalls) return { level: "ok", why: "" };
  if (win.errRate >= L.stopErr) return { level: "stop", why: `${Math.round(win.errRate * 100)}% of recent database calls failed` };
  if (win.p95 >= L.stopP95) return { level: "stop", why: `recent database p95 ${win.p95} ms` };
  if (win.errRate >= L.slowErr || win.p95 >= L.slowP95) return { level: "slow", why: win.errRate >= L.slowErr ? `${Math.round(win.errRate * 100)}% of recent database calls failed` : `recent database p95 ${win.p95} ms` };
  return { level: "ok", why: "" };
}

/** The in-process breaker: trips after `trip` unreachable answers in a row; a trial every `coolMs`. */
export class Breaker {
  constructor(trip = LIMITS.trip, coolMs = LIMITS.coolMs, now = () => Date.now()) {
    this.trip = trip; this.coolMs = coolMs; this.now = now;
    this.row = 0; this.openedAt = 0; this.tripped = 0; this.trialAt = 0;
  }
  isOpen() { return this.openedAt > 0; }
  /** Whether a request may go now (when open: one trial per cool period). */
  allow() {
    if (!this.openedAt) return true;
    if (this.now() - this.trialAt >= this.coolMs) { this.trialAt = this.now(); return true; }
    return false;
  }
  result(bad) {
    if (!bad) { this.row = 0; this.openedAt = 0; return; }
    this.row++;
    if (!this.openedAt && this.row >= this.trip) { this.openedAt = this.now(); this.trialAt = this.now(); this.tripped++; }
  }
}

/** Rows in a PostgREST answer, from its Content-Range ("0-999/*"). */
export function rowsInRange(h) {
  const m = /^(\d+)-(\d+)\//.exec(String(h ?? ""));
  return m ? Number(m[2]) - Number(m[1]) + 1 : 0;
}

/**
 * The read-only path (verify.yml from a branch: AP_PROD_READONLY=1): a table
 * write (POST, PATCH, PUT, DELETE on /rest/v1/<table>) to production is
 * refused before it leaves the process. Sign-in and database functions
 * (/rest/v1/rpc/, which the reports call to count) still go; a function that
 * writes is not told apart by its method, so the read-only path runs only
 * report scripts (docs/RESILIENCE.md, "Development isolation").
 */
export function readOnlyRefusal(url, method, base, env = process.env) {
  if (env.AP_PROD_READONLY !== "1") return null;
  if (["GET", "HEAD", "OPTIONS"].includes(method)) return null;
  let host = "";
  try { host = new URL(url).host; } catch { return null; }
  if (host !== PROD_HOST) return null;
  if (url.startsWith(base + "/auth/") || url.startsWith(base + "/rest/v1/rpc/")) return null;
  return "refused: this run is read-only (AP_PROD_READONLY=1); it writes nothing to production";
}

/** Install the guard on globalThis.fetch for the database's host. Returns its state. */
export function installGuard({ env = process.env, target = globalThis } = {}) {
  if (target.__apDbGuard) return target.__apDbGuard;
  const base = String(env.SUPABASE_URL ?? "").replace(/\/+$/, "");
  const L = limitsFrom(env);
  const real = target.fetch;
  const stats = new DbStats(L.slowMs);
  const breaker = new Breaker(L.trip, L.coolMs);
  const bucket = new Bucket(L.perMinute, L.burst);
  const rowBucket = new Bucket(L.rowsPerMin, Math.max(1000, Math.round(L.rowsPerMin / 6)));
  const gate = new Gate(L.inFlight);
  const state = { stats, breaker, bucket, rowBucket, gate, limits: L, open: () => breaker.isOpen(), unreachable: false };
  if (!base || typeof real !== "function") { target.__apDbGuard = state; return state; }
  target.fetch = async function guardedFetch(input, init = {}) {
    const url = typeof input === "string" ? input : input?.url ?? String(input);
    if (!url.startsWith(base + "/rest/") && !url.startsWith(base + "/auth/")) return real(input, init);
    const method = String(init?.method ?? (typeof input === "object" ? input?.method : undefined) ?? "GET").toUpperCase();
    const signIn = url.startsWith(base + "/auth/v1/token");
    if (signIn) {
      const fenced = prodFence(url, env);
      if (fenced) throw new Error(fenced);
    }
    const write = !signIn && !["GET", "HEAD"].includes(method);
    const kind = kindOf(url, method, base);
    const ro = readOnlyRefusal(url, method, base, env);
    if (ro) {
      state.readOnlyRefused = (state.readOnlyRefused ?? 0) + 1;
      throw new Error(ro);
    }
    if (!breaker.allow()) {
      stats.record(0, "suspended", write, kind);
      state.unreachable = true;
      throw new TypeError("fetch failed", { cause: { code: "DB_SUSPENDED", message: "suspended: database unreachable (this run's breaker is open)" } });
    }
    await bucket.take();
    await gate.enter();
    const t0 = Date.now();
    let res;
    try {
      res = await real(input, init);
    } catch (e) {
      gate.leave();
      const timedOut = /timeout|abort/i.test(String(e?.name ?? "") + String(e?.cause?.code ?? ""));
      stats.record(Date.now() - t0, timedOut ? "timeout" : "none", write, kind);
      breaker.result(true);
      if (breaker.isOpen()) state.unreachable = true;
      throw e;
    }
    gate.leave();
    // One statement the database cancelled as too long (57014) is an answer from a live database:
    // counted and named, the write not persisted, but never a step towards "unreachable".
    let cancelled = false;
    if (res.status >= 500 && typeof res.clone === "function") cancelled = statementCancelled(await res.clone().text().catch(() => ""));
    stats.record(Date.now() - t0, cancelled ? "statement" : res.status, write, kind);
    if (!cancelled) breaker.result(res.status >= 500);
    if (breaker.isOpen()) state.unreachable = true;
    const rows = method === "GET" ? rowsInRange(res.headers?.get?.("content-range")) : 0;
    if (rows) {
      stats.rows += rows;
      // The read budget: rows a minute, paid after the read (the next request waits).
      const before = rowBucket.waited;
      await rowBucket.take(rows);
      stats.rowsPaced = (stats.rowsPaced ?? 0) + rowBucket.waited - before;
      if (L.pagePauseMs && rows >= 1000) await new Promise((r) => setTimeout(r, L.pagePauseMs));
    }
    return res;
  };
  target.__apDbGuard = state;
  if (env.AP_DB_LEDGER) {
    process.on("exit", () => {
      try {
        fs.mkdirSync(env.AP_DB_LEDGER, { recursive: true });
        fs.writeFileSync(path.join(env.AP_DB_LEDGER, `${process.pid}.json`), JSON.stringify({ ...stats.summary(), tripped: breaker.tripped, unreachable: state.unreachable, paced: bucket.waited, rowsPacedMs: stats.rowsPaced ?? 0, inFlightMost: gate.most }));
      } catch { /* the round's line misses one process; never a reason to fail it */ }
    });
  }
  return state;
}

/**
 * For the applier's claim loop: whether to claim another posting now. Slow
 * database: wait a moment first (claim less). Failing or very slow, or the
 * breaker open: claim nothing more this round (stop early).
 */
export async function claimGate({ sleep = (ms) => new Promise((r) => setTimeout(r, ms)), log = () => {} } = {}) {
  const g = globalThis.__apDbGuard;
  if (!g) return { stop: false };
  if (g.open()) return { stop: true, why: "suspended: database unreachable (this run's breaker is open); nothing more is claimed this round" };
  const p = pressure(g.stats.window(), g.limits);
  if (p.level === "stop") return { stop: true, why: `backpressure: ${p.why}; nothing more is claimed this round` };
  if (p.level === "slow") {
    g.slowed = (g.slowed ?? 0) + 1;
    if (g.slowed === 1) log(`backpressure: ${p.why}; claiming more slowly`);
    await sleep(5_000);
  }
  return { stop: false };
}

// Preloaded on its own (not through forusers.mjs): the thresholds from AP_DB_LIMITS first (dblimits.mjs).
if (process.env.AP_DB_GUARD === "1") { expandLimits(process.env); installGuard(); }
