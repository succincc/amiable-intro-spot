/**
 * dbhealth.mjs: one health check of the production database, cheap enough
 * to ask before every workload (docs/RESILIENCE.md).
 *
 * The same questions as health.mjs, fewer of them and no sign-in: the data
 * API asked for one id (as anon: the database itself must answer, an empty
 * list or a refusal in its own words; the edge answers 522 when it cannot
 * reach it) and the sign-in service's health page. Two requests, a second
 * try after a short jittered wait only if the first said "down". Status
 * codes and timings only.
 *
 *   up        the database answered, in under AP_DB_SLOW_PROBE_MS (4 s)
 *   degraded  it answered, slowly, or the sign-in service is unwell
 *   down      no answer, or a 5xx, from the database (both tries)
 *
 *   node dbhealth.mjs           one check; one line; state=… in GITHUB_OUTPUT
 *   node dbhealth.mjs record    the same, kept as an annotation (health.yml): the record over time
 *   node dbhealth.mjs trend [n] the last n health runs' records (GH_TOKEN, REPO): latency over time
 */
import { guardLogs } from "./quiet.mjs";
import fs from "node:fs";
import { rng, jobSeed, backoffDelay } from "./signinretry.mjs";

export const PROBE = { timeoutMs: 8_000, slowMs: 4_000 };

async function timed(fetchImpl, url, init, timeoutMs) {
  const t0 = Date.now();
  try {
    const res = await fetchImpl(url, { ...init, signal: AbortSignal.timeout(timeoutMs) });
    await res.body?.cancel?.().catch(() => {});
    return { status: res.status, ms: Date.now() - t0 };
  } catch (e) {
    return { status: 0, ms: Date.now() - t0, why: String(e?.cause?.code ?? e?.name ?? "error") };
  }
}

/** One check. Pure but for the requests (fetchImpl) and the wait (sleep). */
export async function probe({ url = process.env.SUPABASE_URL, key = process.env.SUPABASE_ANON_KEY, fetchImpl = fetch, sleep = (ms) => new Promise((r) => setTimeout(r, ms)), seed = jobSeed(), timeoutMs = PROBE.timeoutMs, slowMs = Number(process.env.AP_DB_SLOW_PROBE_MS) || PROBE.slowMs, tries = 2 } = {}) {
  const base = String(url ?? "").replace(/\/+$/, "");
  if (!base) return { state: "unknown", reason: "no database address", requests: 0 };
  const headers = { apikey: key ?? "" };
  let db; let auth; let requests = 0;
  const draw = rng(`${seed}|probe`);
  for (let t = 0; t < tries; t++) {
    if (t > 0) await sleep(backoffDelay(0, draw, { base: 3_000, floor: 500 }));
    db = await timed(fetchImpl, `${base}/rest/v1/companies?select=id&limit=1`, { headers }, timeoutMs);
    requests++;
    if (db.status && db.status < 500) break;
  }
  auth = await timed(fetchImpl, `${base}/auth/v1/health`, { headers }, timeoutMs);
  requests++;
  return { ...verdictOf(db, auth, slowMs), dbStatus: db.status, dbMs: db.ms, authStatus: auth.status, authMs: auth.ms, requests };
}

/** The verdict from the two answers. */
export function verdictOf(db, auth, slowMs = PROBE.slowMs) {
  if (!db.status) return { state: "down", reason: `the database did not answer in ${(db.ms / 1000).toFixed(1)} s (${db.why ?? "no answer"})` };
  if (db.status >= 500) return { state: "down", reason: `the database's edge answered ${db.status}${db.status === 522 ? " (it could not reach the database)" : ""}` };
  if (db.ms > slowMs) return { state: "degraded", reason: `the database answered in ${(db.ms / 1000).toFixed(1)} s` };
  if (auth.status !== 200) return { state: "degraded", reason: `the sign-in service answered ${auth.status || "nothing"}` };
  return { state: "up", reason: `the database answered in ${db.ms} ms` };
}

export function line(v) {
  return `database health: ${v.state}: ${v.reason}; data API ${v.dbStatus ?? "-"} in ${v.dbMs ?? "-"} ms, sign-in service ${v.authStatus ?? "-"} in ${v.authMs ?? "-"} ms (${v.requests ?? 0} request(s))`;
}

/** An annotation's words, and back: the record kept over time. */
export function recordText(v, at = new Date()) {
  return `at=${at.toISOString()} state=${v.state} db=${v.dbStatus ?? 0}/${v.dbMs ?? 0} auth=${v.authStatus ?? 0}/${v.authMs ?? 0}`;
}
export function parseRecord(s) {
  const m = /at=(\S+) state=(\w+) db=(\d+)\/(\d+) auth=(\d+)\/(\d+)/.exec(String(s ?? ""));
  return m ? { at: m[1], state: m[2], dbStatus: Number(m[3]), dbMs: Number(m[4]), authStatus: Number(m[5]), authMs: Number(m[6]) } : null;
}

/** p50/p95 of a list of numbers. */
export function spread(ms) {
  const s = ms.filter((x) => Number.isFinite(x)).sort((a, b) => a - b);
  const at = (p) => (s.length ? s[Math.min(s.length - 1, Math.ceil((p / 100) * s.length) - 1)] : 0);
  return { n: s.length, p50: at(50), p95: at(95) };
}

/**
 * The trend's verdict: "red" if the newest record is down or a third of the window was; "amber" if the
 * answering p95 is over the degraded threshold or the newest record is degraded; else "green".
 */
export function trendVerdict(recs, slowMs = PROBE.slowMs) {
  if (!recs.length) return { state: "unknown", why: "no records yet" };
  const newest = recs[recs.length - 1];
  const down = recs.filter((r) => r.state === "down").length;
  const s = spread(recs.filter((r) => r.state !== "down").map((r) => r.dbMs));
  if (newest.state === "down" || down * 3 >= recs.length) return { state: "red", why: `${down} of ${recs.length} records down${newest.state === "down" ? ", the newest among them" : ""}` };
  if (s.p95 > slowMs || newest.state === "degraded") return { state: "amber", why: `p95 ${s.p95} ms (threshold ${slowMs} ms)${newest.state === "degraded" ? "; the newest record degraded" : ""}` };
  return { state: "green", why: `p95 ${s.p95} ms under ${slowMs} ms; ${down} down` };
}

async function gh(p) {
  const res = await fetch(`https://api.github.com/${p}`, { headers: { Authorization: `Bearer ${process.env.GH_TOKEN ?? process.env.GITHUB_TOKEN ?? ""}`, Accept: "application/vnd.github+json", "User-Agent": "engine" }, signal: AbortSignal.timeout(20_000) });
  if (!res.ok) throw new Error(`GitHub ${res.status}`);
  return res.json();
}

if (process.argv[1] && import.meta.url === new URL(`file://${process.argv[1]}`).href) {
  guardLogs();
  const mode = process.argv[2] ?? "check";
  if (mode === "trend") {
    const repo = process.env.REPO ?? process.env.GITHUB_REPOSITORY;
    const n = Math.min(48, Number(process.argv[3] ?? 24));
    const runs = (await gh(`repos/${repo}/actions/workflows/health.yml/runs?per_page=${n}`)).workflow_runs ?? [];
    const recs = [];
    for (const r of runs) {
      const jobs = (await gh(`repos/${repo}/actions/runs/${r.id}/jobs`).catch(() => ({ jobs: [] }))).jobs ?? [];
      for (const j of jobs) {
        const ann = await gh(`repos/${repo}/check-runs/${j.id}/annotations`).catch(() => []);
        for (const a of ann) { const rec = parseRecord(a.message); if (rec) recs.push(rec); }
      }
    }
    recs.sort((a, b) => a.at.localeCompare(b.at));
    const up = recs.filter((r) => r.state !== "down");
    const s = spread(up.map((r) => r.dbMs));
    console.log(`database health over the last ${recs.length} record(s): down ${recs.length - up.length}, degraded ${recs.filter((r) => r.state === "degraded").length}; data API when answering p50 ${s.p50} ms, p95 ${s.p95} ms`);
    // Query-latency monitoring: the probe's p95 against the degraded threshold (AP_DB_SLOW_PROBE_MS, 4 s).
    const v = trendVerdict(recs, Number(process.env.AP_DB_SLOW_PROBE_MS) || PROBE.slowMs);
    console.log(`latency verdict: ${v.state}: ${v.why}`);
    if (v.state !== "green") console.log(`::warning title=database latency::${v.why}`);
    for (const r of recs) console.log(`  ${r.at} ${r.state} data API ${r.dbStatus} in ${r.dbMs} ms, sign-in service ${r.authStatus} in ${r.authMs} ms`);
    process.exit(0);
  }
  const v = await probe();
  console.log(line(v));
  if (mode === "record") console.log(`::notice title=database latency::${recordText(v)}`);
  if (process.env.GITHUB_OUTPUT) fs.appendFileSync(process.env.GITHUB_OUTPUT, `state=${v.state}\n`);
  process.exit(0);
}
