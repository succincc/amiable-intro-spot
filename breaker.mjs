/**
 * breaker.mjs: the database health circuit breaker (docs/RESILIENCE.md).
 *
 * One health check (dbhealth.mjs: two anonymous requests, no sign-in) gates
 * every production workload. Its state lives in the clock's own chain: each
 * run of watch.yml hands on to the next with `inputs[breaker]=<state>`, and
 * the run's title carries it ("watch [breaker=open.3.1764554520.1764555600]"),
 * so any other run reads it with one REST call to the clock's latest runs.
 * No repository variable, no cache entry, nothing in the database (which is
 * the thing that is down). The state is the stage of restore.mjs, a count
 * (failed probes while open, failed tries of a stage after), when the stage
 * began, and when the next probe is due (exponential backoff, full jitter).
 *
 * A stage only moves forward when a run hands on (so the title of the run
 * acting on a stage always names that stage); it falls back to open the
 * moment a probe says the database is down.
 *
 *   node breaker.mjs clock   the clock's start: read the state, probe when due,
 *                            start the stage's lead run, write breaker.env
 *   node breaker.mjs wait    the clock's wait: probe on backoff while open, judge
 *                            the stage's runs otherwise; hand on early on a change
 *   node breaker.mjs gate <workflow.yml>   any production workflow, first: may it run?
 *   node breaker.mjs read    the state the clock is acting on
 */
import { guardLogs } from "./quiet.mjs";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { rng, jobSeed, backoffDelay, prodFence, SUSPENDED_EXIT } from "./signinretry.mjs";
import { probe, line as healthLine, parseRecord } from "./dbhealth.mjs";
import { STAGES, allowed, mailAt, judge, after, healthyRun, measured, JUDGED_BY, LEADS, HEAVY_QUIET_MIN, HEALTHY_N, PROBE_EVERY_S, HEAVY } from "./restore.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url));
export const CLOSED = Object.freeze({ s: "closed", f: 0, t: 0, n: 0 });
/** Probes while open: the n-th failed probe waits up to min(cap, base * 2^(n-1)), full jitter, never under the floor. */
export const PROBE_BACKOFF = { base: 60, cap: 1200, floor: 30 };

/** stage.f.t.n, and .h (healthy measurements in a row while restoring) where there are any. */
export function encode(st) {
  const base = `${st.s}.${Math.max(0, st.f | 0)}.${Math.max(0, Math.floor(st.t))}.${Math.max(0, Math.floor(st.n))}`;
  return st.h > 0 ? `${base}.${st.h | 0}` : base;
}
export function decode(s) {
  const m = /(?:breaker=)?\b(open|canary|lanes|heavy|closed)\.(\d+)\.(\d+)\.(\d+)(?:\.(\d+))?\b/.exec(String(s ?? ""));
  if (!m) return null;
  const st = { s: m[1], f: Number(m[2]), t: Number(m[3]), n: Number(m[4]) };
  if (m[5] !== undefined && Number(m[5]) > 0) st.h = Number(m[5]);
  return st;
}
/** Seconds to the next probe after `f` failed probes in a row. */
export function probeWait(f, draw, B = PROBE_BACKOFF) {
  return Math.round(backoffDelay(Math.max(0, f - 1), draw, { base: B.base, factor: 2, cap: B.cap, floor: B.floor }));
}

/**
 * The clock's start: what it acts on now. `health` is the probe's verdict,
 * or null where none was due (open, before its next probe).
 * Returns { act, state, handOnNow, why }.
 */
export function atStart(prev, health, now, draw) {
  const st = prev ?? CLOSED;
  if (st.s === "open") {
    if (!health) return { act: "open", state: st, handOnNow: false, why: `suspended: database unreachable; ${st.f} probe(s) failed in a row; the next probe in ${Math.max(0, st.n - now)} s` };
    if (health.state === "down") {
      const f = st.f + 1;
      return { act: "open", state: { s: "open", f, t: st.t || now, n: now + probeWait(f, draw) }, handOnNow: false, why: `suspended: database unreachable (${health.reason}); ${f} probe(s) failed in a row` };
    }
    // It answers: the canary starts with the next run, whose title says so.
    return { act: "open", state: { s: "canary", f: 0, t: now, n: 0 }, handOnNow: true, why: `the database answers again (${health.reason}); restoration starts with a canary round` };
  }
  if (health?.state === "down") {
    return { act: "open", state: { s: "open", f: 1, t: now, n: now + probeWait(1, draw) }, handOnNow: false, why: `suspended: database unreachable (${health.reason}); nothing that needs it is started` };
  }
  if (st.s !== "closed" && health) {
    const h = measured(st.h, health);
    const next = { ...st };
    if (h > 0) next.h = h; else delete next.h;
    return { act: st.s, state: next, handOnNow: false, why: `restoring: stage ${st.s} (${health.reason}); ${h} healthy measurement(s) in a row of ${HEALTHY_N} needed to widen` };
  }
  return { act: st.s, state: st, handOnNow: false, why: st.s === "closed" ? `the database answers (${health?.reason ?? "not asked"})${health?.state === "degraded" ? "; degraded: the heavy readers wait" : ""}` : `restoring: stage ${st.s} (${health?.reason ?? "not asked"})` };
}

/**
 * The clock's wait, once: open → probe when due; a restoring stage → its
 * runs judged. Returns { state, handOnNow, why }.
 */
export function duringWait(st, { health = null, verdict = null, now, draw, startedAt = 0, healthyN = HEALTHY_N }) {
  if (st.s === "open") {
    if (!health) return { state: st, handOnNow: false, why: "" };
    if (health.state === "down") { const f = st.f + 1; return { state: { ...st, f, n: now + probeWait(f, draw) }, handOnNow: false, why: `probe: still unreachable (${health.reason}); ${f} in a row` }; }
    return { state: { s: "canary", f: 0, t: now, n: 0 }, handOnNow: true, why: `probe: the database answers again (${health.reason}); handing on to start the canary` };
  }
  if (health?.state === "down") return { state: { s: "open", f: 1, t: now, n: now + probeWait(1, draw) }, handOnNow: false, why: `probe: unreachable again (${health.reason}); the breaker opens` };
  if (st.s !== "closed" && health) {
    const h = measured(st.h, health);
    st = { ...st };
    if (h > 0) st.h = h; else delete st.h;
  }
  if (st.s === "closed" || !verdict) return { state: st, handOnNow: false, why: health && st.s !== "closed" ? `probe: ${health.state} (${health.reason}); ${st.h ?? 0} healthy in a row` : "" };
  if (verdict === "next") {
    if ((st.h ?? 0) < healthyN) return { state: st, handOnNow: false, why: `stage ${st.s}: its runs finished healthy; ${st.h ?? 0} of ${healthyN} healthy measurements in a row so far, so it does not widen yet` };
    const s = after(st.s);
    return { state: { s, f: 0, t: now, n: 0 }, handOnNow: now - startedAt >= 180, why: `stage ${st.s} finished healthy with ${st.h} healthy measurements in a row; next: ${s}` };
  }
  if (verdict === "again") return { state: { ...st, f: st.f + 1, t: now }, handOnNow: false, why: `stage ${st.s}: a run failed while the database answers (${st.f + 1} time(s)); its round is started again by the next run` };
  if (verdict === "quiet") return { state: { s: "closed", f: 0, t: now, n: 0 }, handOnNow: false, why: `stage heavy: nothing to judge in ${HEAVY_QUIET_MIN} min; the breaker closes` };
  return { state: st, handOnNow: false, why: "" };
}

/** Workflows a stage lets the clock start (null: all). */
export function allowList(stage, files, health = null) {
  if ((stage === "closed" || stage === "heavy") && (!health || health === "up" || health === "unknown")) return null;
  return files.filter((wf) => allowed(wf, stage, { maxJobs: 60, health }).ok);
}

// --- GitHub, by REST only --------------------------------------------------
const REPO = () => process.env.REPO ?? process.env.GITHUB_REPOSITORY;
async function gh(p, init = {}) {
  const res = await fetch(`https://api.github.com/${p}`, {
    ...init,
    headers: { Authorization: `Bearer ${process.env.GH_TOKEN ?? process.env.GITHUB_TOKEN ?? ""}`, Accept: "application/vnd.github+json", "User-Agent": "engine", ...(init.body ? { "Content-Type": "application/json" } : {}) },
    signal: AbortSignal.timeout(20_000),
  });
  if (!res.ok) throw new Error(`GitHub ${res.status}`);
  return res.status === 204 ? null : res.json();
}
/** The state the clock is acting on: the newest watch run whose title carries one. */
export async function readClock() {
  const runs = (await gh(`repos/${REPO()}/actions/workflows/watch.yml/runs?per_page=30`)).workflow_runs ?? [];
  for (const r of runs) { const st = decode(r.display_title); if (st) return { state: st, run: r.id }; }
  return { state: null, run: null };
}
/** A stage's runs, judged: started since the stage began, by the workflows that judge it. */
export async function stageVerdict(st, now) {
  const wfs = JUDGED_BY[st.s];
  if (!wfs) return null;
  const since = new Date((st.t - 5) * 1000).toISOString();
  const list = [];
  for (const wf of wfs) {
    const runs = (await gh(`repos/${REPO()}/actions/workflows/${wf}/runs?per_page=20&created=%3E%3D${encodeURIComponent(since)}`)).workflow_runs ?? [];
    for (const r of runs) {
      if (wf === "apply.yml" && !/\(timed\)/.test(r.display_title ?? "")) continue;
      let healthy = r.conclusion === "success";
      if (!healthy && r.status === "completed" && wf === "apply.yml" && r.conclusion === "failure") healthy = healthyRun(r, (await gh(`repos/${REPO()}/actions/runs/${r.id}/jobs?per_page=30`).catch(() => ({ jobs: [] }))).jobs);
      list.push({ status: r.status, healthy });
    }
  }
  const v = judge(list);
  if (v === "wait" && !list.length && st.s === "heavy" && now - st.t >= HEAVY_QUIET_MIN * 60) return "quiet";
  return v;
}
/**
 * The newest record health.yml kept (dbhealth.mjs record: an annotation on its run), if it is younger than
 * `maxAgeS`: { at, state, dbStatus, dbMs, ... } or null. The clock starts health.yml every run (watch.yml).
 */
export async function latestHealthRecord(now = nowS(), maxAgeS = 45 * 60) {
  const since = new Date((now - maxAgeS) * 1000).toISOString();
  const runs = (await gh(`repos/${REPO()}/actions/workflows/health.yml/runs?branch=main&status=completed&per_page=3&created=%3E%3D${encodeURIComponent(since)}`)).workflow_runs ?? [];
  for (const r of runs) {
    const jobs = (await gh(`repos/${REPO()}/actions/runs/${r.id}/jobs?per_page=5`)).jobs ?? [];
    for (const j of jobs) {
      const ann = await gh(`repos/${REPO()}/check-runs/${j.id}/annotations`).catch(() => []);
      for (const a of ann) { const rec = parseRecord(a.message); if (rec && Date.parse(rec.at) / 1000 >= now - maxAgeS) return rec; }
    }
  }
  return null;
}
const RANK = { up: 0, unknown: 0, degraded: 1, down: 2 };
/** The worse of two verdicts' states (for the heavy readers: either saying slow holds them). */
export function worse(a, b) {
  if (!a) return b ?? null;
  if (!b) return a;
  return (RANK[b] ?? 0) > (RANK[a] ?? 0) ? b : a;
}
/**
 * The health run's record used by the clock: where its own probe was not due (open, before the next probe),
 * a record made after the breaker opened stands in for it; otherwise it only makes the heavy readers' verdict
 * worse, never better.
 */
export function withRecord(st, health, rec) {
  if (!rec) return { health, heavy: health?.state ?? null };
  const after = Date.parse(rec.at) / 1000 > (st?.t ?? 0);
  const stand = !health && st?.s === "open" && after ? { state: rec.state, reason: `health.yml's record of ${rec.at}: data API ${rec.dbStatus} in ${rec.dbMs} ms` } : health;
  return { health: stand, heavy: worse(stand?.state ?? null, rec.state) };
}

async function startRun(wf, give, ref = "main") {
  const inputs = {};
  for (const pair of String(give).split(",").filter(Boolean)) { const [k, v] = pair.split("="); inputs[k] = v; }
  await gh(`repos/${REPO()}/actions/workflows/${wf}/dispatches`, { method: "POST", body: JSON.stringify({ ref, inputs }) });
}
async function leadStarted(st) {
  const lead = LEADS[st.s];
  if (!lead) return true;
  const since = new Date((st.t - 5) * 1000).toISOString();
  const runs = (await gh(`repos/${REPO()}/actions/workflows/${lead.wf}/runs?per_page=10&created=%3E%3D${encodeURIComponent(since)}`)).workflow_runs ?? [];
  return runs.some((r) => /\(timed\)/.test(r.display_title ?? ""));
}

const workflowFiles = () => { try { return fs.readdirSync(path.join(HERE, ".github/workflows")).filter((f) => f.endsWith(".yml")); } catch { return []; } };
const nowS = () => Math.floor(Date.now() / 1000);
const out = (file, kv) => fs.appendFileSync(file, Object.entries(kv).map(([k, v]) => `${k}=${v}\n`).join(""));

async function clock() {
  const now = nowS();
  const draw = rng(jobSeed());
  let prev = decode(process.env.BREAKER_IN);
  let from = "the run before";
  if (!prev) { prev = (await readClock().catch(() => ({ state: null }))).state; from = prev ? "the clock's last titled run" : "nothing (closed)"; }
  const due = !prev || prev.s !== "open" || now >= prev.n;
  const own = due ? await probe() : null;
  if (own) console.log(healthLine(own));
  // health.yml's latest verdict (the clock starts it every run): a second measurement.
  const rec = await latestHealthRecord(now).catch(() => null);
  if (rec) console.log(`breaker: health.yml's latest record: ${rec.state}, data API ${rec.dbStatus} in ${rec.dbMs} ms at ${rec.at}`);
  const { health, heavy } = withRecord(prev ?? CLOSED, own, rec);
  const d = atStart(prev, health, now, draw);
  console.log(`breaker: ${d.act === "open" ? "OPEN" : d.act}: ${d.why} (state read from ${from})`);
  let skip = "";
  if (!d.handOnNow && LEADS[d.act] && !(await leadStarted(d.state).catch(() => true))) {
    const lead = LEADS[d.act];
    try { await startRun(lead.wf, lead.give); skip = lead.wf; console.log(`breaker: stage ${d.act}: its round started (${lead.wf}, ${lead.give})`); } catch (e) { console.log(`breaker: stage ${d.act}: its round could not be started (${String(e?.message ?? e).slice(0, 40)})`); }
  }
  const files = workflowFiles();
  const list = d.handOnNow || d.act === "open" ? files.filter((wf) => allowed(wf, "open").ok) : allowList(d.act, files, heavy);
  const file = process.env.BREAKER_ENV ?? path.join(process.env.RUNNER_TEMP ?? "/tmp", "breaker.env");
  fs.writeFileSync(file, "");
  out(file, {
    BREAKER_ACT: d.act,
    BREAKER_STATE: encode(d.state),
    BREAKER_HANDON_NOW: d.handOnNow ? 1 : 0,
    BREAKER_MAIL: d.handOnNow ? 0 : mailAt(d.act) ? 1 : 0,
    BREAKER_ALLOW: `"${list === null ? "*" : list.join(" ")}"`,
    BREAKER_SKIP: `"${skip}"`,
    // Failed runs are started again only once the breaker is closed, and only those begun after it closed.
    BREAKER_RERUN_AFTER: d.act === "closed" ? d.state.t : 9999999999,
  });
}

async function wait() {
  const started = Number(process.env.STARTED ?? nowS());
  const until = started + Number(process.env.KEEP_S ?? 1500);
  let st = decode(process.env.BREAKER_STATE) ?? CLOSED;
  const draw = rng(`${jobSeed()}|wait`);
  const file = process.env.BREAKER_ENV ?? path.join(process.env.RUNNER_TEMP ?? "/tmp", "breaker.env");
  let early = false;
  let lastProbe = nowS();
  while (nowS() < until && st.s !== "closed") {
    const now = nowS();
    let health = null;
    let verdict = null;
    if (st.s === "open") {
      if (now >= st.n) health = await probe();
    } else {
      // While restoring: one measurement every PROBE_EVERY_S, counted towards the healthy run of HEALTHY_N.
      if (now - lastProbe >= PROBE_EVERY_S) { health = await probe(); lastProbe = now; }
      verdict = await stageVerdict(st, now).catch(() => null);
    }
    if (health) console.log(healthLine(health));
    const d = duringWait(st, { health, verdict, now, draw, startedAt: started });
    if (d.why) console.log(`breaker: ${d.why}`);
    st = d.state;
    if (d.handOnNow) { early = true; break; }
    const nextAt = st.s === "open" ? Math.min(st.n, until) : Math.min(now + 120, until);
    const ms = Math.max(5, nextAt - nowS()) * 1000;
    await new Promise((r) => setTimeout(r, ms));
  }
  out(file, { BREAKER_STATE: encode(st), BREAKER_EARLY: early ? 1 : 0 });
  console.log(`breaker: handing on with ${encode(st)}${early ? " (early: the state changed)" : ""}`);
}

/**
 * The heavy-work budget (5 Dec 2026, owner: "how do we ensure that never happens again ... 30 beta testers"). The
 * database's health probe answers in a fraction of a second right up to the moment heavy work has used up the small
 * instance, so heavy workflows are also held by how many of them began in the last hour, all together: over the
 * budget, a heavy run waits for the next hour whatever the probe says. Normal hours use about half of it.
 */
export const HEAVY_PER_HOUR = 6;
/** Whether one more heavy run may begin, with `others` heavy runs begun in the last hour besides this one. Pure. */
export function heavyRoom(others, cap = HEAVY_PER_HOUR) {
  return Number(others) < cap;
}
async function heavyRunsLastHour() {
  const repo = process.env.REPO || process.env.GITHUB_REPOSITORY;
  const token = process.env.GH_TOKEN || process.env.GITHUB_TOKEN;
  if (!repo || !token) return null;
  const since = new Date(Date.now() - 60 * 60_000).toISOString().slice(0, 19) + "Z";
  let total = 0;
  for (const wf of HEAVY) {
    const res = await fetch(`https://api.github.com/repos/${repo}/actions/workflows/${wf}/runs?per_page=1&created=%3E%3D${since}`, {
      headers: { Authorization: `Bearer ${token}`, Accept: "application/vnd.github+json", "User-Agent": "applynow-breaker" },
      signal: AbortSignal.timeout(8000),
    }).catch(() => null);
    if (!res || !res.ok) continue; // a workflow not on this repository, or GitHub not answering: not counted
    total += Number((await res.json().catch(() => ({}))).total_count ?? 0);
  }
  return total;
}

async function gate(wf) {
  const url = process.env.SUPABASE_URL ?? "";
  const fenced = prodFence(url, process.env);
  if (fenced) {
    console.log(`gate: ${fenced}`);
    console.log(`::error title=refused::${fenced}`);
    process.exit(1);
  }
  const health = await probe();
  console.log(healthLine(health));
  if (health.state === "down") {
    const why = `suspended: database unreachable (${health.reason}); ${wf} did nothing and the clock starts it again once the database answers`;
    console.log(why);
    console.log(`::error title=suspended::${why}`);
    process.exit(SUSPENDED_EXIT);
  }
  const { state } = await readClock().catch(() => ({ state: null }));
  const stage = state?.s ?? "closed";
  const dev = process.env.GITHUB_REF && process.env.GITHUB_REF !== "refs/heads/main" && process.env.GITHUB_ACTIONS === "true";
  if (dev && stage !== "closed") {
    const why = `held: development and certification runs wait until the breaker is closed (stage ${stage})`;
    console.log(why);
    console.log(`::error title=held::${why}`);
    process.exit(SUSPENDED_EXIT);
  }
  const ok = allowed(wf, stage === "open" ? "canary" : stage, { maxJobs: process.env.MAX_JOBS ?? null, freshOnly: process.env.FRESH_ONLY === "true", health: health.state === "unknown" ? null : health.state });
  // An open state with a database that answers now: the clock has not seen it yet. Only a canary may go.
  if (!ok.ok) {
    console.log(`${ok.why} (${wf})`);
    console.log(`::error title=held for restoration::${ok.why}`);
    process.exit(SUSPENDED_EXIT);
  }
  // The heavy-work budget, on main only (a development run is already held above unless the breaker is closed).
  if (HEAVY.has(wf) && !dev) {
    const n = await heavyRunsLastHour().catch(() => null);
    if (n !== null && !heavyRoom(Math.max(0, n - 1))) {
      const why = `held: ${n - 1} other heavy run(s) began in the last hour (at most ${HEAVY_PER_HOUR} together); ${wf} waits for the next hour so the database is never worn down`;
      console.log(why);
      console.log(`::error title=held for the heavy-work budget::${why}`);
      process.exit(SUSPENDED_EXIT);
    }
    if (n !== null) console.log(`gate: heavy-work budget: ${Math.max(0, n - 1)} other heavy run(s) in the last hour (at most ${HEAVY_PER_HOUR})`);
  }
  console.log(`gate: ${wf} may run (breaker ${stage}; ${health.reason})`);
  if (process.env.GITHUB_OUTPUT) out(process.env.GITHUB_OUTPUT, { db: health.state, stage });
}

if (process.argv[1] && import.meta.url === new URL(`file://${process.argv[1]}`).href) {
  guardLogs();
  const [mode, arg] = process.argv.slice(2);
  if (mode === "clock") await clock();
  else if (mode === "wait") await wait();
  else if (mode === "gate") await gate(arg ?? "unknown.yml");
  else if (mode === "read") { const r = await readClock(); console.log(`breaker: ${r.state ? encode(r.state) : "no state on record (closed)"}`); }
  else { console.error("usage: node breaker.mjs clock|wait|gate <workflow.yml>|read"); process.exit(2); }
  process.exit(0);
}
export { STAGES };
