// One runner, each person's round in turn.
//
//   node forusers.mjs apply.mjs
//
// Every job here was written for one person: it signs in, reads "the"
// profile, and works. It still is. This runs it once for the owner and then
// once for each person the owner has approved, telling the database each
// time whose round it is (AP_ACT_AS). The database then shows that run that
// person's rows and nobody else's, so the job itself needs to know nothing
// about there being more than one person.
//
// The runner signs in as the owner, as it always has. Only the owner's
// login may name another person, and only an approved one has a workspace.
// Until the database has taken the workspace step, this runs the job once,
// for the owner, exactly as before.
//
// People are counted, never named: this log is public.

import { spawn, spawnSync } from "node:child_process";
import os from "node:os";
// What this prints, and what every job it starts prints, goes through the
// nets in quiet.mjs. The job is started with them already in place, so a
// script that forgot to ask for them has them all the same.
import { secret } from "./quiet.mjs";
import { handoffOf } from "./session.mjs";
import { isTestEmail } from "./testfence.mjs";
// fc-resilience: the database breaker, budgets and timing (docs/RESILIENCE.md).
import fs from "node:fs";
import { signInWithRetry, Unreachable, SUSPENDED_EXIT, suspendedLine, prodFence, breakerOpen } from "./signinretry.mjs";
import { readLedgers, mergeLedgers, timingLine, roundVerdict } from "./budget.mjs";
import { expandLimits } from "./dblimits.mjs";
// fc-resilience: the guard's thresholds from the one repository variable AP_DB_LIMITS, inherited by every job below.
expandLimits(process.env);
/** People whose sign-in address is a test address: their rounds carry AP_TEST_ACCOUNT=1. */
export const TEST_IDS = new Set();
const QUIET = new URL("./quiet.mjs", import.meta.url).href;
// One sign-in per round, handed to each script in memory (session.mjs).
const SESSION_MOD = new URL("./session.mjs", import.meta.url).href;
// What each script asks of the database, counted, under AP_DB_MAX_REQUESTS (dbuse.mjs); before session.mjs, so it counts only real sign-ins.
const DBUSE = new URL("./dbuse.mjs", import.meta.url).href;
// fc-resilience: every job runs under the database guard (budget.mjs), its
// numbers kept in one folder for the round's line, its retries in one file.
const BUDGET = new URL("./budget.mjs", import.meta.url).href;
const RUN_DIR = process.env.FORUSERS_IMPORT_ONLY === "1" ? "" : fs.mkdtempSync(`${process.env.RUNNER_TEMP || "/tmp"}/forusers-`);
const GUARD_ENV = RUN_DIR ? { AP_DB_GUARD: process.env.AP_DB_GUARD ?? "1", AP_DB_LEDGER: `${RUN_DIR}/db`, AP_RETRY_LEDGER: process.env.AP_RETRY_LEDGER || `${RUN_DIR}/retries` } : {};
/** Node's arguments for a job: the nets, the guard, the request count, the session, the script. */
// fc/dbeff and fc-resilience composed: the guard wraps fetch first (fence, read-only, breaker, pacing), dbuse.mjs
// counts and caps what passes it, session.mjs (outermost) answers the script's sign-in from the round's session.
const NODE_ARGS = (script, args) => ["--import", QUIET, ...(GUARD_ENV.AP_DB_GUARD === "1" ? ["--import", BUDGET] : []), "--import", DBUSE, "--import", SESSION_MOD, script, ...args];
/**
 * The round's end (fc-resilience): its database numbers in one line, and a
 * round whose writes could not be persisted, or that found the database
 * unreachable, is never green: it ends "degraded" (exit 75), whatever the
 * job itself said.
 */
export function roundEnd(code) {
  if (!RUN_DIR) return code;
  const m = mergeLedgers(readLedgers(`${RUN_DIR}/db`));
  if (m.processes) console.log(timingLine(m));
  const v = roundVerdict(m);
  if (!v.ok) {
    console.log(`round ${v.word}: ${v.why}`);
    if (process.env.GITHUB_STEP_SUMMARY) { try { fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, `\n**Round ${v.word}:** ${v.why}\n`); } catch { /* the log says it */ } }
    return code === 0 ? SUSPENDED_EXIT : code;
  }
  return code;
}

const SUPABASE_URL = process.env.SUPABASE_URL;
const ANON_KEY = process.env.SUPABASE_ANON_KEY;
const [script, ...args] = process.argv.slice(2);

/** Jobs that build the shared list of employers: run for the owner only. */
export const ONE_LIST = new Set(["resolve.mjs", "indexes.mjs", "crawl.mjs", "nearby.mjs", "feeds.mjs"]);

/** The line, turned so that it starts one place further on each hour. */
export function turnOrder(line, now) {
  if (line.length < 2) return [...line];
  const k = Math.floor(now / 3_600_000) % line.length;
  return [...line.slice(k), ...line.slice(0, k)];
}

/** Minutes each person gets of a job's time: an even part, and never under eight. */
export function shareOfTime(people, whole) {
  if (people <= 1) return whole;
  return Math.max(8, Math.min(whole, Math.floor((whole * 0.9) / people)));
}

/**
 * Minutes each person's pass of the fresh reader (wdfresh.mjs) gets: its one
 * job has about twenty minutes, so the default eight each fits two people;
 * past that, each gets an even part, never under one. Each pass starts at a
 * different employer and looks three days back, so shorter passes still
 * cover every employer, over more runs.
 */
export function freshShare(people, eachMin, roomMin = 20) {
  if (people <= 1) return eachMin;
  return Math.max(1, Math.min(eachMin, Math.floor((roomMin * 0.9) / people)));
}

/** Minutes each person gets when `parallel` people apply at once: an even part per slot. */
export function parallelShare(people, parallel, whole) {
  return shareOfTime(Math.ceil(people / Math.max(1, parallel)), whole);
}

/**
 * Run fn over items, at most `limit` at a time, starting them in order.
 * Resolves to the results in the items' order.
 */
/**
 * How many people side by side, and what decided it: what was asked, under
 * the ceiling (4 unless FORUSERS_PARALLEL_MAX raises it, never above 16),
 * what free memory holds (FORUSERS_MB_EACH a person, 600 MB), half as many
 * when the machine is already loaded (load above twice its processors), no
 * more than there are people, and no more than three at once drawing on the
 * shared free model allowance (a person with their own key does not count
 * against it), so six side by side cannot spend one key's minute three times
 * over. Every signal but memory is optional.
 */
export function parallelLimit(env, freeBytes, signals = {}) {
  const asked = Math.max(1, Number(env.FORUSERS_PARALLEL || 1) || 1);
  const ceiling = Math.max(1, Math.min(16, Number(env.FORUSERS_PARALLEL_MAX || 4) || 4));
  const each = Math.max(100, Number(env.FORUSERS_MB_EACH || 600) || 600);
  const limits = { asked, ceiling, memory: Math.max(1, Math.floor(freeBytes / 1048576 / each)) };
  if (signals.cores && signals.load1 > signals.cores * 2) limits.load = Math.max(1, Math.floor(asked / 2));
  if (signals.people) limits.people = signals.people;
  if (signals.ownKeys !== undefined) limits.allowance = 3 + signals.ownKeys;
  const [by, n] = Object.entries(limits).reduce((lo, kv) => (kv[1] < lo[1] ? kv : lo));
  return { n, by };
}

/** How many people side by side (parallelLimit's number). */
export function parallelFor(env, freeBytes, signals = {}) {
  return parallelLimit(env, freeBytes, signals).n;
}

/** How many of these people (null: the owner) have a model key of their own saved. */
export async function ownKeyCount(ids, fetchImpl = fetch) {
  if (!SUPABASE_URL || !ANON_KEY || !process.env.APPLYPILOT_EMAIL) return 0;
  try {
    const sign = await roundSession(fetchImpl);
    if (!sign) return 0;
    const headers = { apikey: ANON_KEY, Authorization: `Bearer ${sign.access_token}` };
    let n = 0;
    for (const id of ids) {
      const res = await fetchImpl(`${SUPABASE_URL}/rest/v1/user_keys?select=user_id&gemini_key=not.is.null&limit=1`, { headers: id ? { ...headers, "x-act-as": id } : headers });
      if (res.ok && (await res.json()).length) n++;
    }
    return n;
  } catch {
    return 0;
  }
}

export async function pool(items, limit, fn) {
  const out = new Array(items.length);
  let next = 0;
  const lanes = Array.from({ length: Math.max(1, Math.min(limit, items.length)) }, async () => {
    while (next < items.length) {
      const i = next++;
      out[i] = await fn(items[i], i);
    }
  });
  await Promise.all(lanes);
  return out;
}

/**
 * The round's one session (session.mjs): signed in once, refreshed here
 * (and only here: the refresh token never leaves this process) when it has
 * under REFRESH_BEFORE_S left. Null where signing in is not possible.
 */
export const SESSION = { reply: null, signIns: 0, refreshes: 0 };
export const REFRESH_BEFORE_S = 1800;
/** Keeps a session signed in elsewhere (others(): the resilient first sign-in) as the round's. */
export function keepSession(j, now = Date.now()) {
  if (!j?.access_token) return;
  if (!j.expires_at) j.expires_at = Math.floor(now / 1000) + Number(j.expires_in || 3600);
  secret(j.access_token, j.refresh_token);
  SESSION.reply = j;
  SESSION.signIns++;
}
export async function roundSession(fetchImpl = fetch, now = Date.now()) {
  if (!SUPABASE_URL || !ANON_KEY || !process.env.APPLYPILOT_EMAIL || !process.env.APPLYPILOT_PASSWORD) return null;
  const left = SESSION.reply ? Number(SESSION.reply.expires_at) - Math.floor(now / 1000) : -1;
  if (SESSION.reply && left > REFRESH_BEFORE_S) return SESSION.reply;
  const grant = SESSION.reply?.refresh_token && left > 60 ? "refresh_token" : "password";
  const body = grant === "password" ? { email: process.env.APPLYPILOT_EMAIL, password: process.env.APPLYPILOT_PASSWORD } : { refresh_token: SESSION.reply.refresh_token };
  try {
    // fc-resilience: a password sign-in goes through signInWithRetry (the branch fence, the breaker, bounded
    // jittered retries); a refresh is refused from a branch or while the breaker is open, as a sign-in is.
    let j;
    if (grant === "password") {
      j = await signInWithRetry({ fetchImpl, url: `${SUPABASE_URL}/auth/v1/token?grant_type=password`, headers: { apikey: ANON_KEY, "Content-Type": "application/json" }, body: JSON.stringify(body) });
    } else {
      if (prodFence(SUPABASE_URL, process.env) || breakerOpen(process.env)) { SESSION.reply = null; return null; }
      const res = await fetchImpl(`${SUPABASE_URL}/auth/v1/token?grant_type=${grant}`, { method: "POST", headers: { apikey: ANON_KEY, "Content-Type": "application/json" }, body: JSON.stringify(body) });
      if (!res.ok) { SESSION.reply = null; return null; }
      j = await res.json();
    }
    if (!j?.access_token) return null;
    if (!j.expires_at) j.expires_at = Math.floor(now / 1000) + Number(j.expires_in || 3600);
    secret(j.access_token, j.refresh_token);
    SESSION.reply = j;
    SESSION[grant === "password" ? "signIns" : "refreshes"]++;
    return j;
  } catch {
    return null;
  }
}

/** The child's environment with the round's session handed to it (session.mjs), or without when there is none. */
export async function withSession(env) {
  const s = process.env.AP_SESSION_REUSE === "0" ? null : await roundSession();
  if (s) env.AP_SESSION = JSON.stringify(handoffOf(s));
  else delete env.AP_SESSION;
  return env;
}

/** Who to run for, after the owner: approved people whose workspace exists. */
/**
 * provision.mjs: how many of the people in the line have START on (autopilot):
 * only they spend the shared free models (allowance.ts), so only they share
 * them. Set by others(); the owner is counted on top.
 */
export const ACTIVE = { others: 0 };

export async function others(fetchImpl = fetch) {
  ACTIVE.others = 0;
  if (!SUPABASE_URL || !ANON_KEY || !process.env.APPLYPILOT_EMAIL || !process.env.APPLYPILOT_PASSWORD) return [];
  try {
    // fc-resilience: the round's first sign-in, with bounded jittered retries; an unreachable database suspends the round (below).
    let signed;
    try {
      signed = await signInWithRetry({ fetchImpl, url: `${SUPABASE_URL}/auth/v1/token?grant_type=password`, headers: { apikey: ANON_KEY, "Content-Type": "application/json" }, body: JSON.stringify({ email: process.env.APPLYPILOT_EMAIL, password: process.env.APPLYPILOT_PASSWORD }), log: (l) => console.log(l) });
    } catch (e) {
      if (e?.unreachable || /^refused: a run from a branch/.test(String(e?.message))) throw e;
      return [];
    }
    // The round's session (session.mjs) is this one: kept, handed to every script, refreshed by roundSession.
    keepSession(signed);
    const headers = { apikey: ANON_KEY, Authorization: `Bearer ${signed.access_token}`, "Content-Type": "application/json" };
    const ready = await fetchImpl(`${SUPABASE_URL}/rest/v1/rpc/workspaces_ready`, { method: "POST", headers, body: "{}" });
    if (!ready.ok || (await ready.json()) !== true) return [];
    const list = await fetchImpl(`${SUPABASE_URL}/rest/v1/members?status=eq.approved&select=user_id,email&order=created_at.asc&limit=100`, { headers });
    if (!list.ok) return [];
    const out = [];
    for (const m of await list.json()) {
      const id = String(m?.user_id ?? "");
      if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)) continue;
      // Only someone who has come in at least once has a workspace to work in.
      const has = await fetchImpl(`${SUPABASE_URL}/rest/v1/profile?select=id,autopilot&limit=1`, { headers: { ...headers, "x-act-as": id } });
      const rows = has.ok ? await has.json() : [];
      if (rows.length) {
        out.push(id);
        // A sign-in address on a test domain: that round is held to the test sites (testfence.mjs).
        if (isTestEmail(m?.email)) TEST_IDS.add(id);
        if (rows[0]?.autopilot === true) ACTIVE.others++;
      }
    }
    return out;
  } catch (e) {
    if (e?.unreachable || /^refused: a run from a branch/.test(String(e?.message))) throw e;
    return [];
  }
}

if (process.env.FORUSERS_IMPORT_ONLY !== "1") {
  if (!script || !/^[a-z-]+\.mjs$/.test(script)) {
    console.error("usage: node forusers.mjs <script.mjs>");
    process.exit(2);
  }
  // Finding employers and working out which hiring system each is on fills
  // one list that everybody reads. It is done once, not once per person.
  // fc-resilience: a database that cannot be reached suspends the round here, before any job signs in.
  let line = [];
  try {
    line = ONE_LIST.has(script) ? [] : await others();
  } catch (e) {
    if (e?.unreachable) {
      console.log(suspendedLine(e.why));
      if (process.env.GITHUB_STEP_SUMMARY) { try { fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, `\n**Suspended:** database unreachable; ${script} did nothing.\n`); } catch { /* the log says it */ } }
      process.exit(SUSPENDED_EXIT);
    }
    console.log(String(e?.message ?? e).slice(0, 200));
    process.exit(1);
  }
  // Whoever was last in the line an hour ago is first after the owner now.
  // In a fixed order the same people would always be reached last, and on a
  // day with full queues not reached at all.
  const rest = turnOrder(line, Date.now());
  // The time one job has, shared out. Applying is the one script that can
  // fill hours; with a line of people each gets an even part of the job's
  // time, the owner included, so that nobody's full queue is the reason
  // somebody else's is not touched.
  const share = shareOfTime(rest.length + 1, Number(process.env.RUN_BUDGET_MIN || 300));
  const run = async (actAs) => {
    const env = await withSession({ ...process.env, ...GUARD_ENV });
    if (actAs) env.AP_ACT_AS = actAs;
    else delete env.AP_ACT_AS;
    if (actAs && TEST_IDS.has(actAs)) env.AP_TEST_ACCOUNT = "1";
    // provision.mjs: how many people share the free models today (the owner and those with START on).
    env.AP_PEOPLE = String(1 + ACTIVE.others);
    if (script === "apply.mjs" && rest.length) env.RUN_BUDGET_MIN = String(share);
    if (script === "wdfresh.mjs" && rest.length && !process.env.BUDGET_MINUTES) env.BUDGET_MINUTES = String(freshShare(rest.length + 1, 8));
    // Discovery (discover.yml) has about seventy minutes for everyone: six each, or an even part.
    if (script === "discover.mjs" && rest.length && !process.env.BUDGET_MINUTES) env.BUDGET_MINUTES = String(freshShare(rest.length + 1, 6, 70));
    return spawnSync(process.execPath, NODE_ARGS(script, args), { stdio: "inherit", env }).status ?? 1;
  };

  // Applying for several people at once (FORUSERS_PARALLEL, at most 4): a
  // browser mostly waits on the portal, so two or three side by side take
  // the time of one (measured on the form fixtures: two runs together took
  // the 261 s of one, with about 200 MB more memory). Each person's output is
  // held and printed whole when their turn ends, so nothing interleaves.
  //
  // The ceiling is 4 unless FORUSERS_PARALLEL_MAX says otherwise (the
  // end-to-end benchmark measures more; production asks for 3). And never
  // more than the machine's free memory holds at FORUSERS_MB_EACH a person
  // (600 MB: one person's browser measured about 320 MB end to end), so a
  // smaller machine runs fewer at once rather than running out.
  const decided = script === "apply.mjs" && rest.length
    ? parallelLimit(process.env, os.freemem(), {
      load1: os.loadavg()[0],
      cores: os.availableParallelism?.() ?? os.cpus().length,
      people: rest.length + 1,
      // Only where there is a shared key to spend.
      ownKeys: Number(process.env.FORUSERS_PARALLEL || 1) > 3 && process.env.GEMINI_API_KEY ? await ownKeyCount([null, ...rest]) : undefined,
    })
    : { n: 1, by: "one at a time" };
  const PARALLEL = decided.n;
  if (rest.length && script === "apply.mjs") console.log(`side by side: ${PARALLEL} (set by ${decided.by})`);
  if (PARALLEL > 1 && rest.length) {
    const each = parallelShare(rest.length + 1, PARALLEL, Number(process.env.RUN_BUDGET_MIN || 300));
    const people = [null, ...rest];
    console.log(`${people.length} people, ${PARALLEL} at a time, ${each} min each`);
    const codes = await pool(people, PARALLEL, async (actAs, i) => { const env = await withSession({ ...process.env, ...GUARD_ENV, RUN_BUDGET_MIN: String(each) }); return new Promise((resolve) => {
      if (actAs) env.AP_ACT_AS = actAs;
      else delete env.AP_ACT_AS;
      if (actAs && TEST_IDS.has(actAs)) env.AP_TEST_ACCOUNT = "1";
      env.AP_PEOPLE = String(1 + ACTIVE.others);
      const child = spawn(process.execPath, NODE_ARGS(script, args), { stdio: ["ignore", "pipe", "pipe"], env });
      const held = [];
      child.stdout.on("data", (d) => held.push(d));
      child.stderr.on("data", (d) => held.push(d));
      child.on("close", (code) => {
        process.stdout.write(`\n==== person ${i + 1} of ${people.length} ====\n`);
        process.stdout.write(Buffer.concat(held));
        resolve(code ?? 1);
      });
    }); });
    const bad = codes.filter((c) => c !== 0).length;
    console.log(`\n${people.length} people's rounds done; ${bad} ended in an error.`);
    process.exit(roundEnd(codes[0] !== 0 ? codes[0] : bad ? 1 : 0));
  }

  // The owner's round first, as it has always run.
  const first = await run(null);
  let failed = 0;
  for (let i = 0; i < rest.length; i++) {
    console.log(`\n==== person ${i + 2} of ${rest.length + 1} ====`);
    if ((await run(rest[i])) !== 0) failed++;
  }
  if (rest.length) console.log(`\n${rest.length + 1} people's rounds done; ${failed + (first !== 0 ? 1 : 0)} ended in an error.`);
  process.exit(roundEnd(first !== 0 ? first : failed ? 1 : 0));
}
