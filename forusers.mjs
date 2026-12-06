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

import { actAsFor, hasLogin, loginKind, signInBody } from "./enginecreds.mjs";
import { spawn, spawnSync } from "node:child_process";
import os from "node:os";
import { createHash } from "node:crypto";
// What this prints, and what every job it starts prints, goes through the
// nets in quiet.mjs. The job is started with them already in place, so a
// script that forgot to ask for them has them all the same.
import { secret } from "./quiet.mjs";
import { exitFlushed } from "./flushexit.mjs";
import { handoffOf } from "./session.mjs";
import { isTestEmail } from "./testfence.mjs";
// fc-resilience: the database breaker, budgets and timing (docs/RESILIENCE.md).
import fs from "node:fs";
import { signInWithRetry, Unreachable, SUSPENDED_EXIT, suspendedLine, prodFence, breakerOpen } from "./signinretry.mjs";
import { readLedgers, mergeLedgers, timingLine, roundVerdict } from "./budget.mjs";
import { expandLimits } from "./dblimits.mjs";
// fc-resilience: the guard's thresholds from the one repository variable AP_DB_LIMITS, inherited by every job below.
expandLimits(process.env);
// Scale (docs/SCALE.md): each off unless its switch is set.
import { inPartition, parsePartition } from "./partition.mjs";
import { decide, sayStop, LIMITS } from "./backpressure.mjs";
import { fairOrder } from "./fairshare.mjs";
import { servable, configFromEnv } from "./capacity.mjs";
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
// The save gate (savegate.mjs, owner 6 Dec 2026): nothing abroad, and no employment type the member did not choose, is
// saved to the queue by any discovery script.
const SAVEGATE = new URL("./savegate.mjs", import.meta.url).href;
const RUN_DIR = process.env.FORUSERS_IMPORT_ONLY === "1" ? "" : fs.mkdtempSync(`${process.env.RUNNER_TEMP || "/tmp"}/forusers-`);
const GUARD_ENV = RUN_DIR ? { AP_DB_GUARD: process.env.AP_DB_GUARD ?? "1", AP_DB_LEDGER: `${RUN_DIR}/db`, AP_RETRY_LEDGER: process.env.AP_RETRY_LEDGER || `${RUN_DIR}/retries` } : {};
/** Node's arguments for a job: the nets, the guard, the request count, the session, the script. */
// fc/dbeff and fc-resilience composed: the guard wraps fetch first (fence, read-only, breaker, pacing), dbuse.mjs
// counts and caps what passes it, session.mjs (outermost) answers the script's sign-in from the round's session.
const NODE_ARGS = (script, args) => ["--import", QUIET, ...(GUARD_ENV.AP_DB_GUARD === "1" ? ["--import", BUDGET] : []), "--import", DBUSE, "--import", SAVEGATE, "--import", SESSION_MOD, script, ...args];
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

/** The owner's round names the owner by id (the engine login is in use: enginecreds.mjs), not by sending no header. */
export const ownerByIdEnv = (env = process.env) => loginKind(env, script) === "engine" && Boolean(env.AP_OWNER_ID);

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

/** A person's key for peek.mjs's answers: a short hash, never the id itself (the owner is "owner"). */
export function personKey(actAs) {
  return createHash("sha256").update(String(actAs ?? "owner")).digest("hex").slice(0, 16);
}
/** The people peek.mjs found with nothing this lane could claim ("none"), by key; empty where there is no answer. */
export function idleByPeek(peekFile) {
  const idle = new Set();
  if (!peekFile) return idle;
  let lines = [];
  try { lines = fs.readFileSync(`${peekFile}.who`, "utf8").split("\n"); } catch { return idle; }
  const last = new Map();
  for (const l of lines) { const m = /^([0-9a-f]{16}) (work|none|unsure)$/.exec(l.trim()); if (m) last.set(m[1], m[2]); }
  for (const [k, v] of last) if (v === "none") idle.add(k);
  return idle;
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
/** Requests a minute one person's applying turn needs from the database (budget.mjs shares). */
export const DB_RATE_EACH = 8;
export function parallelLimit(env, freeBytes, signals = {}) {
  const asked = Math.max(1, Number(env.FORUSERS_PARALLEL || 1) || 1);
  const ceiling = Math.max(1, Math.min(16, Number(env.FORUSERS_PARALLEL_MAX || 4) || 4));
  const each = Math.max(100, Number(env.FORUSERS_MB_EACH || 600) || 600);
  const limits = { asked, ceiling, memory: Math.max(1, Math.floor(freeBytes / 1048576 / each)) };
  if (signals.cores && signals.load1 > signals.cores * 2) limits.load = Math.max(1, Math.floor(asked / 2));
  if (signals.people) limits.people = signals.people;
  if (signals.ownKeys !== undefined) limits.allowance = 3 + signals.ownKeys;
  // The database's slice (6 Dec 2026): never more people side by side than the round's share of it serves, about
  // DB_RATE_EACH requests a minute each, across every lane (AP_DB_TOTAL_PER_MIN over AP_DB_LANES). More people
  // take turns, not more of the database.
  const dbTotal = Number(env.AP_DB_TOTAL_PER_MIN) || 0;
  const lanes = Math.max(1, Math.floor(Number(env.AP_DB_LANES) || 1));
  if (dbTotal > 0) limits.database = Math.max(1, Math.floor(dbTotal / lanes / DB_RATE_EACH));
  const [by, n] = Object.entries(limits).reduce((lo, kv) => (kv[1] < lo[1] ? kv : lo));
  return { n, by };
}

/** How many people side by side (parallelLimit's number). */
export function parallelFor(env, freeBytes, signals = {}) {
  return parallelLimit(env, freeBytes, signals).n;
}

/** How many of these people (null: the owner) have a model key of their own saved. */
export async function ownKeyCount(ids, fetchImpl = fetch) {
  if (!SUPABASE_URL || !ANON_KEY || !hasLogin(process.env, { password: false })) return 0;
  try {
    const sign = await roundSession(fetchImpl);
    if (!sign) return 0;
    const headers = { apikey: ANON_KEY, Authorization: `Bearer ${sign.access_token}` };
    let n = 0;
    for (const id of ids) {
      const res = await fetchImpl(`${SUPABASE_URL}/rest/v1/user_keys?select=user_id&gemini_key=not.is.null&limit=1`, { headers: actAsFor(id) ? { ...headers, "x-act-as": actAsFor(id) } : headers });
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
 * Every approved member, a page at a time ({ user_id, email } rows, in
 * approval order), or null when the first page cannot be read. A later page
 * that cannot be read ends the list there.
 */
export async function approvedMembers(fetchImpl, headers, { page = 100, most = 10_000 } = {}) {
  const out = [];
  for (let from = 0; from < most; from += page) {
    // The engine login reads the list through engine_members() (migration 20261208110000), never the table.
    const res = loginKind() === "engine"
      ? await fetchImpl(`${SUPABASE_URL}/rest/v1/rpc/engine_members`, { method: "POST", headers: { ...headers, "Content-Type": "application/json" }, body: JSON.stringify({ p_limit: page, p_offset: from }) })
      : await fetchImpl(`${SUPABASE_URL}/rest/v1/members?status=eq.approved&select=user_id,email&order=created_at.asc&limit=${page}${from ? `&offset=${from}` : ""}`, { headers });
    if (!res.ok) return from ? out : null;
    const rows = await res.json();
    if (!Array.isArray(rows)) return from ? out : null;
    out.push(...rows);
    if (rows.length < page) break;
  }
  return out;
}

/**
 * How many approved people (not counting the owner) this run serves:
 * FORUSERS_CAPACITY unset, everybody; a number, that many people in all
 * (the owner is one of them); "auto", what capacity.mjs works out for this
 * configuration. { served, over, by }.
 */
export function capacityRoom(env, approved) {
  const asked = String(env.FORUSERS_CAPACITY ?? "").trim();
  if (!asked) return { served: approved, over: 0, by: "no capacity limit set" };
  let total = Number(asked);
  let by = `FORUSERS_CAPACITY=${asked}`;
  if (asked === "auto") {
    total = servable(configFromEnv(env)).people;
    by = "capacity.mjs for this configuration";
  }
  if (!Number.isFinite(total) || total < 1) return { served: approved, over: 0, by: "capacity not understood; no limit applied" };
  const served = Math.max(0, Math.min(approved, Math.floor(total) - 1));
  return { served, over: approved - served, by };
}

/** Today's applications and own daily cap for each person (null: the owner), for the fair order. */
export async function servedToday(ids, fetchImpl = fetch) {
  const out = new Map();
  if (!SUPABASE_URL || !ANON_KEY || !hasLogin(process.env, { password: false })) return out;
  try {
    const sign = await fetchImpl(`${SUPABASE_URL}/auth/v1/token?grant_type=password`, {
      method: "POST",
      headers: { apikey: ANON_KEY, "Content-Type": "application/json" },
      body: signInBody(),
    });
    if (!sign.ok) return out;
    const headers = { apikey: ANON_KEY, Authorization: `Bearer ${(await sign.json()).access_token}`, "Content-Type": "application/json" };
    for (const id of ids) {
      const as = actAsFor(id) ? { ...headers, "x-act-as": actAsFor(id) } : headers;
      const n = await fetchImpl(`${SUPABASE_URL}/rest/v1/rpc/applications_today`, { method: "POST", headers: as, body: "{}" });
      const c = await fetchImpl(`${SUPABASE_URL}/rest/v1/search_config?select=daily_cap&limit=1`, { headers: as });
      const done = n.ok ? Number(await n.json()) : 0;
      const rows = c.ok ? await c.json() : [];
      out.set(id, { id, servedToday: Number.isFinite(done) ? done : 0, cap: rows?.[0]?.daily_cap ?? null });
    }
  } catch {
    /* the line stays in the hour's turn */
  }
  return out;
}

/**
 * The database lines for backpressure when the plan is not the free 500 MB
 * (SCALE_DB_BYTES: a larger plan the owner has chosen): stop at 85% of it,
 * say so from 70%. Unset: backpressure.mjs's free-plan lines.
 */
export function dbLines(bytes) {
  const b = Number(bytes);
  return Number.isFinite(b) && b > 0 ? { dbLimitBytes: b, dbStopBytes: Math.floor(b * 0.85), dbWarnBytes: Math.floor(b * 0.7) } : {};
}

/** The database's size (storage_report, the owner's, read only), or null. */
export async function databaseBytes(fetchImpl = fetch) {
  if (!SUPABASE_URL || !ANON_KEY || !hasLogin(process.env, { password: false })) return null;
  try {
    const sign = await fetchImpl(`${SUPABASE_URL}/auth/v1/token?grant_type=password`, {
      method: "POST",
      headers: { apikey: ANON_KEY, "Content-Type": "application/json" },
      body: signInBody(),
    });
    if (!sign.ok) return null;
    const res = await fetchImpl(`${SUPABASE_URL}/rest/v1/rpc/storage_report`, { method: "POST", headers: { apikey: ANON_KEY, Authorization: `Bearer ${(await sign.json()).access_token}`, "Content-Type": "application/json" }, body: "{}" });
    if (!res.ok) return null;
    const n = Number((await res.json())?.database_bytes);
    return Number.isFinite(n) && n > 0 ? n : null;
  } catch {
    return null;
  }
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
  if (!SUPABASE_URL || !ANON_KEY || !hasLogin()) return null;
  const left = SESSION.reply ? Number(SESSION.reply.expires_at) - Math.floor(now / 1000) : -1;
  if (SESSION.reply && left > REFRESH_BEFORE_S) return SESSION.reply;
  const grant = SESSION.reply?.refresh_token && left > 60 ? "refresh_token" : "password";
  const body = grant === "password" ? JSON.parse(signInBody()) : { refresh_token: SESSION.reply.refresh_token };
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
  if (!SUPABASE_URL || !ANON_KEY || !hasLogin()) return [];
  try {
    // fc-resilience: the round's first sign-in, with bounded jittered retries; an unreachable database suspends the round (below).
    let signed;
    try {
      signed = await signInWithRetry({ fetchImpl, url: `${SUPABASE_URL}/auth/v1/token?grant_type=password`, headers: { apikey: ANON_KEY, "Content-Type": "application/json" }, body: signInBody(), log: (l) => console.log(l) });
    } catch (e) {
      if (e?.unreachable || /^refused: a run from a branch/.test(String(e?.message))) throw e;
      return [];
    }
    // The round's session (session.mjs) is this one: kept, handed to every script, refreshed by roundSession.
    keepSession(signed);
    const headers = { apikey: ANON_KEY, Authorization: `Bearer ${signed.access_token}`, "Content-Type": "application/json" };
    const ready = await fetchImpl(`${SUPABASE_URL}/rest/v1/rpc/workspaces_ready`, { method: "POST", headers, body: "{}" });
    if (!ready.ok || (await ready.json()) !== true) return [];
    // Every approved person, a page of 100 at a time, in the order they were
    // approved (a single page of 100 used to be the whole line, so a 101st
    // person was never reached; with 100 or fewer this is the same one read).
    const members = await approvedMembers(fetchImpl, headers);
    if (!members) return [];
    // Capacity (FORUSERS_CAPACITY, off when unset): the people this
    // configuration can serve, in the order they were approved; the rest
    // are counted and not started (docs/SCALE.md). The cut comes before the
    // partition, so every part makes the same cut.
    const room = capacityRoom(process.env, members.length);
    if (room.over > 0) console.log(`capacity: ${room.served} of ${members.length} approved people served by this configuration (${room.by}); ${room.over} not started until capacity is raised (docs/SCALE.md)`);
    // Partition (FORUSERS_SHARD=i/n, off when unset): only this part's
    // people, by a stable hash of their id (partition.mjs). The owner is in part 0.
    const shard = process.env.FORUSERS_SHARD || "";
    const mine = members.slice(0, room.served).filter((m) => inPartition(String(m?.user_id ?? ""), shard));
    if (parsePartition(shard)?.n > 1) console.log(`partition ${shard}: ${mine.length} of ${room.served} people in this part${inPartition(null, shard) ? ", and the owner" : "; the owner is served by part 0"}`);
    const out = [];
    for (const m of mine) {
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
  let rest = turnOrder(line, Date.now());
  // Fair order (FORUSERS_FAIR=1, off when unset): after the owner, whoever
  // has been served least today goes first, and a person already at their
  // own daily cap is not started (they would claim nothing). fairshare.mjs.
  if (process.env.FORUSERS_FAIR === "1" && script === "apply.mjs" && rest.length) {
    const seen = await servedToday(rest);
    if (seen.size === rest.length) {
      const ordered = fairOrder(rest.map((id) => seen.get(id)));
      const atCap = rest.length - ordered.length;
      rest = ordered.map((p) => p.id);
      console.log(`fair order: ${rest.length} people, least served today first${atCap ? `; ${atCap} already at their own daily cap, not started` : ""}`);
    } else console.log("fair order: today's counts could not be read; the hour's turn as before");
  }
  // The owner's round is part 0's (partition.mjs); every part when unpartitioned.
  let ownerHere = inPartition(null, process.env.FORUSERS_SHARD || "");
  // A person peek.mjs found with nothing this lane could claim is not started in it (6 Dec 2026: each person's
  // start in a lane costs about a hundred database requests, idle or not, and every person was started in every
  // lane any one person had work in: at thirty people, some 38,000 requests a round before anything was applied).
  // Only "none" holds a person back; "work", "unsure", no answer or no file: they run, as before.
  if (script === "apply.mjs") {
    const idle = idleByPeek(process.env.PEEK_FILE);
    if (idle.size) {
      const before = rest.length + (ownerHere ? 1 : 0);
      rest = rest.filter((id) => !idle.has(personKey(id)));
      if (ownerHere && idle.has(personKey(null))) ownerHere = false;
      const skipped = before - rest.length - (ownerHere ? 1 : 0);
      if (skipped) console.log(`peek: ${skipped} of ${before} people have nothing this lane could claim and are not started in it`);
    }
  }
  // Backpressure (FORUSERS_BACKPRESSURE=1, off when unset): before each
  // person's turn, whether the job's time, the database's size and (when
  // told) the shared model pool leave room for it; if not, no more turns
  // are started and the reason is said once. backpressure.mjs.
  const T0 = Number(process.env.ROUND_STARTED_AT) > 0 ? Number(process.env.ROUND_STARTED_AT) * 1000 : Date.now();
  const pressure = { on: process.env.FORUSERS_BACKPRESSURE === "1", db: null, stopped: 0, said: false, noted: false };
  if (pressure.on) pressure.db = await databaseBytes();
  const roomFor = (turnMin, served, lineLength) => {
    if (!pressure.on) return true;
    const d = decide({
      elapsedMin: (Date.now() - T0) / 60_000,
      budgetMin: Number(process.env.FORUSERS_JOB_MIN || process.env.RUN_BUDGET_MIN || 300),
      turnMin,
      modelLeft: process.env.MODEL_POOL_LEFT,
      modelPolicy: process.env.BACKPRESSURE_MODEL,
      dbBytes: pressure.db,
    }, { ...LIMITS, minTurnMin: script === "apply.mjs" ? LIMITS.minTurnMin : 1, ...dbLines(process.env.SCALE_DB_BYTES) });
    if (!pressure.noted && d.notes.length) console.log(`backpressure: ${d.notes.join("; ")}`);
    pressure.noted = pressure.noted || d.notes.length > 0;
    if (d.claim) return true;
    pressure.stopped++;
    if (!pressure.said) console.log(sayStop(d, served, lineLength));
    pressure.said = true;
    return false;
  };
  // The time one job has, shared out. Applying is the one script that can
  // fill hours; with a line of people each gets an even part of the job's
  // time, the owner included, so that nobody's full queue is the reason
  // somebody else's is not touched.
  const share = shareOfTime(rest.length + (ownerHere ? 1 : 0), Number(process.env.RUN_BUDGET_MIN || 300));
  const run = async (actAs) => {
    const env = await withSession({ ...process.env, ...GUARD_ENV });
    if (actAs) env.AP_ACT_AS = actAs;
    else if (ownerByIdEnv()) env.AP_ACT_AS = process.env.AP_OWNER_ID;
    else delete env.AP_ACT_AS;
    if (actAs && TEST_IDS.has(actAs)) env.AP_TEST_ACCOUNT = "1";
    // provision.mjs: how many people share the free models today (the owner and those with START on).
    env.AP_PEOPLE = String(1 + ACTIVE.others);
    env.AP_PERSON_KEY = personKey(actAs); // peek.mjs: whose answer is whose, on this runner only
    if (script === "apply.mjs" && rest.length) env.RUN_BUDGET_MIN = String(share);
    if (script === "wdfresh.mjs" && rest.length && !process.env.BUDGET_MINUTES) env.BUDGET_MINUTES = String(freshShare(rest.length + 1, 8));
    // Discovery (discover.yml) has about seventy minutes for everyone: six each, or an even part.
    if (script === "discover.mjs" && rest.length && !process.env.BUDGET_MINUTES) env.BUDGET_MINUTES = String(freshShare(rest.length + 1, 6, 70));
    // asr/exe: previous employers' addresses (apply.yml, eight minutes for everyone): six minutes shared, 30 to 150 s each.
    if (script === "employerprep.mjs" && rest.length && !process.env.EMPLOYERPREP_SECONDS) env.EMPLOYERPREP_SECONDS = String(Math.max(30, Math.min(150, Math.floor(360 / (rest.length + 1)))));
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
      people: rest.length + (ownerHere ? 1 : 0),
      // Only where there is a shared key to spend.
      ownKeys: Number(process.env.FORUSERS_PARALLEL || 1) > 3 && process.env.GEMINI_API_KEY ? await ownKeyCount([null, ...rest]) : undefined,
    })
    : { n: 1, by: "one at a time" };
  const PARALLEL = decided.n;
  if (rest.length && script === "apply.mjs") console.log(`side by side: ${PARALLEL} (set by ${decided.by})`);
  if (PARALLEL > 1 && rest.length) {
    const people = ownerHere ? [null, ...rest] : [...rest];
    const each = parallelShare(people.length, PARALLEL, Number(process.env.RUN_BUDGET_MIN || 300));
    console.log(`${people.length} people, ${PARALLEL} at a time, ${each} min each`);
    let begun = 0;
    const codes = await pool(people, PARALLEL, async (actAs, i) => { if (!roomFor(each, begun, people.length)) return 0; begun++; const env = await withSession({ ...process.env, ...GUARD_ENV, RUN_BUDGET_MIN: String(each) }); return new Promise((resolve) => {
      if (actAs) env.AP_ACT_AS = actAs;
      else if (ownerByIdEnv()) env.AP_ACT_AS = process.env.AP_OWNER_ID;
      else delete env.AP_ACT_AS;
      if (actAs && TEST_IDS.has(actAs)) env.AP_TEST_ACCOUNT = "1";
      env.AP_PEOPLE = String(1 + ACTIVE.others);
      env.AP_PERSON_KEY = personKey(actAs); // peek.mjs: whose answer is whose, on this runner only
      env.AP_SIDE_BY_SIDE = String(PARALLEL); // apx/perf modelpace.mjs: how many share a model's minute in this lane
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
    console.log(`\n${people.length} people's rounds done; ${bad} ended in an error.${pressure.stopped ? ` ${pressure.stopped} not started (backpressure).` : ""}`);
    // asr/thru (flushexit.mjs): the round's last lines reach the log before the exit; past 64 KiB they were lost.
    await exitFlushed(roundEnd(ownerHere && codes[0] !== 0 ? codes[0] : bad ? 1 : 0));
  }

  // The owner's round first, as it has always run.
  // (In a part other than 0 the owner's round is another part's.)
  const first = ownerHere ? await run(null) : 0;
  const before = ownerHere ? 1 : 0;
  let failed = 0;
  for (let i = 0; i < rest.length; i++) {
    // A turn of applying is the person's share of the job's time; any other
    // script's turn is short (FORUSERS_TURN_MIN, a minute unless said).
    if (!roomFor(script === "apply.mjs" ? share : Number(process.env.FORUSERS_TURN_MIN || 1), i + before, rest.length + before)) continue;
    console.log(`\n==== person ${i + 1 + before} of ${rest.length + before} ====`);
    if ((await run(rest[i])) !== 0) failed++;
  }
  if (rest.length) console.log(`\n${rest.length + before} people's rounds done; ${failed + (first !== 0 ? 1 : 0)} ended in an error.${pressure.stopped ? ` ${pressure.stopped} not started (backpressure).` : ""}`);
  await exitFlushed(roundEnd(first !== 0 ? first : failed ? 1 : 0));
}
