/**
 * prodalarm.mjs: the production alarm (Renaissance; handover 9.8 items 4 and
 * 5, pre-flight P2-B and P2-D). Counts only. It reads; it moves no posting.
 *
 * On 29 Nov sending fell from about thirty a day to two and nothing said so:
 * the health check asked only "anything in 72 hours?", and the logs that
 * would have dated the fall were gone within days. Four signs, each from
 * counts this program already keeps:
 *
 *   low-sending   sent in the last 24 h is under a share (half) of the daily
 *                 mean of the seven days before, while postings were tried
 *   starved       no lane tried anything in the last three finished rounds
 *                 while postings are queued ("nothing was waiting" everywhere)
 *   no-rounds     autopilot is on, postings are queued, and no round ran in 24 h
 *   late-job      a job the clock starts has not run within twice its period
 *
 * and, beside them, the top stop reason of the last 24 h (the round's own
 * record, runs.detail.lanes[].stops: fixed words, counts).
 *
 *   node forusers.mjs prodalarm.mjs     each person's counts (their own rows),
 *                                       one line each in $ALARM_FILE; with
 *                                       APPLY=true the day's line is kept in
 *                                       panel_summary.body.days (120 days), so
 *                                       the history survives the logs
 *   node prodalarm.mjs --tell           the signs over everyone, GitHub's own
 *                                       record of each clock job, and ONE
 *                                       issue (label production-alarm): opened
 *                                       when a sign appears, commented when
 *                                       the set of signs changes, closed when
 *                                       it clears. The owner is told once a
 *                                       change, never once a run.
 *
 * Feature-detected: without panel_summary (migration 20261204101000) nothing
 * is kept and the alarm still works; without jobs.apply_mode every send is
 * counted. Prints counts and this file's own words only; people are counted,
 * never named; an issue carries totals over everyone, never one person's.
 */
import { signInBody } from "./enginecreds.mjs";
import { guardLogs } from "./quiet.mjs";
import { clockJobs, holdList, overdue } from "./clockjobs.mjs";
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";

guardLogs();

const H = 3_600_000;
const DAY = 24 * H;
export const LIMITS = { share: 0.5, minMean: 2, minTried: 5, starvedRounds: 3, keepDays: 120 };
export const LABEL = "production-alarm";
export const SIGNS = ["low-sending", "starved", "no-rounds", "late-job"];

/** A stop's word as the round kept it, held to this program's own short vocabulary (letters, digits, spaces, a few marks). Pure. */
export const stopWord = (k) => { const s = String(k ?? "").slice(0, 60); return /^[a-z0-9 ,:;()'/_-]+$/i.test(s) ? s : "another reason"; };

/**
 * One person's figures from their rounds' records. `runs` newest first:
 * [{ started_at, status, lanes: { key: { sent, tried, rehearsal, stops } } }].
 * { rounds24, tried24, stops: { word: n }, starved } where starved is whether
 * the newest LIMITS.starvedRounds finished rounds each had lanes and none
 * tried anything. Pure.
 */
export function roundFigures(runs, now, L = LIMITS) {
  const real = (runs ?? []).filter((r) => r && r.lanes && typeof r.lanes === "object" && Object.values(r.lanes).some((l) => l && l.rehearsal !== true));
  const in24 = real.filter((r) => now - Date.parse(r.started_at) <= DAY);
  let tried24 = 0;
  const stops = {};
  for (const r of in24) for (const l of Object.values(r.lanes)) {
    if (!l || l.rehearsal === true) continue;
    tried24 += Number(l.tried ?? 0) || 0;
    for (const [k, n] of Object.entries(l.stops ?? {})) { const w = stopWord(k); stops[w] = (stops[w] ?? 0) + (Number(n) || 0); }
  }
  const finished = real.filter((r) => r.status !== "running").slice(0, L.starvedRounds);
  const starved = finished.length >= L.starvedRounds && finished.every((r) => Object.values(r.lanes).every((l) => !(Number(l?.tried ?? 0) > 0)));
  return { rounds24: (runs ?? []).filter((r) => now - Date.parse(r.started_at) <= DAY).length, tried24, stops, starved };
}

/** The top stop over a map of word → count: { word, n } or null. Pure. */
export function topStop(stops) {
  const e = Object.entries(stops ?? {}).filter(([, n]) => n > 0).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
  return e.length ? { word: e[0][0], n: e[0][1] } : null;
}

/**
 * The signs over everyone. `people`: [{ autopilot, sent24, sent7 (the seven
 * days before the last 24 h), tried24, queued, rounds24, starved, stops }];
 * `late`: clockjobs.overdue(...). Returns { signs: [word], totals, top,
 * lines: [text] }. A mean under LIMITS.minMean a day, or fewer than
 * LIMITS.minTried tried, is too few to tell and raises nothing. Pure.
 */
export function signsOf(people, late = { late: [], never: [] }, L = LIMITS) {
  const on = (people ?? []).filter((p) => p && p.autopilot === true);
  const sum = (k) => on.reduce((a, p) => a + (Number(p[k]) || 0), 0);
  const totals = { people: (people ?? []).length, running: on.length, sent24: sum("sent24"), mean7: Math.round((sum("sent7") / 7) * 10) / 10, tried24: sum("tried24"), queued: sum("queued") };
  const stops = {};
  for (const p of on) for (const [k, n] of Object.entries(p.stops ?? {})) stops[k] = (stops[k] ?? 0) + n;
  const top = topStop(stops);
  const signs = [];
  const lines = [];
  if (totals.mean7 >= L.minMean && totals.tried24 >= L.minTried && totals.sent24 < L.share * totals.mean7) {
    signs.push("low-sending");
    lines.push(`low-sending: ${totals.sent24} sent in the last 24 h against a daily mean of ${totals.mean7} over the seven days before, with ${totals.tried24} tried${top ? `; the top stop: ${top.word} (${top.n})` : ""}`);
  }
  const starved = on.filter((p) => p.starved && p.queued > 0);
  if (starved.length) {
    signs.push("starved");
    lines.push(`starved: for ${starved.length} of ${on.length} people no lane tried anything in the last ${L.starvedRounds} finished rounds while ${starved.reduce((a, p) => a + p.queued, 0)} postings are queued (a posting a rule holds is still queued: audit.yml only=holds says which)`);
  }
  const idle = on.filter((p) => p.queued > 0 && p.rounds24 === 0);
  if (idle.length) {
    signs.push("no-rounds");
    lines.push(`no-rounds: for ${idle.length} of ${on.length} people autopilot is on and postings are queued, and no round ran in 24 h`);
  }
  if (late?.late?.length) {
    signs.push("late-job");
    lines.push(`late-job: ${late.late.length} job(s) the clock starts have not run within twice their period: ${late.late.map((x) => `${x.wf} (${x.hours} h, every ${Math.round(x.period * 100) / 100} h)`).join(", ")}`);
  }
  return { signs, totals, top, lines };
}

/**
 * GitHub's record of runs, said in one line: how many runs are on record and how many of them are
 * older than `hours`. A repository whose clock starts a run every 25 minutes and that is older
 * than a week should hold hundreds older than three days; next to none means runs are being
 * deleted (SYSTEM-MAP B1), which this line dates from the outside. Not a sign: the cause is the
 * owner's to find, and the alarm stays about sending. Pure.
 */
export function recordLine({ total, older, repoDays, hours = 72 }) {
  if (![total, older].every((n) => Number.isInteger(n) && n >= 0)) return "run record: not read this time";
  const short = Number(repoDays) >= 7 && older <= 5;
  return `run record: ${total} run(s) on GitHub's record, ${older} older than ${hours} h${short ? "; runs older than that are being removed from the record by something outside this repository (nothing here deletes a run)" : ""}`;
}

/** The issue's title for a set of signs: the fingerprint the next run compares. Pure. */
export const TITLE = "ApplyNow: production alarm";
export const titleFor = (signs) => `${TITLE} (${[...signs].sort().join(", ")})`;

/**
 * What to do with the one issue: { act: "none" | "open" | "change" | "close",
 * title }. `open` is the open issue ({ number, title }) or null. Told once a
 * change: the same signs as the open issue's title do nothing. Pure.
 */
export function issuePlan(open, signs) {
  if (!signs.length) return open ? { act: "close", title: open.title } : { act: "none", title: "" };
  const title = titleFor(signs);
  if (!open) return { act: "open", title };
  return open.title === title ? { act: "none", title } : { act: "change", title };
}

/** The day (UTC) a moment falls on. Pure. */
export const dayOf = (t) => new Date(t).toISOString().slice(0, 10);

/**
 * The kept history with today's line merged in and nothing older than
 * `keep` days: { "YYYY-MM-DD": { sent, tried, queued, top } }. A day's sent
 * count never goes down (the figure is a count so far; a later reading of
 * the same day is at least it). Pure.
 */
export function mergeDays(prev, lines, now, keep = LIMITS.keepDays) {
  const out = {};
  const floor = dayOf(now - keep * DAY);
  for (const [d, v] of Object.entries(prev && typeof prev === "object" && !Array.isArray(prev) ? prev : {})) if (/^\d{4}-\d{2}-\d{2}$/.test(d) && d >= floor && v && typeof v === "object") out[d] = v;
  for (const [d, v] of Object.entries(lines ?? {})) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(d) || d < floor) continue;
    const was = out[d] ?? {};
    out[d] = { ...was, ...v, sent: Math.max(Number(was.sent ?? 0), Number(v.sent ?? 0)) };
  }
  return Object.fromEntries(Object.entries(out).sort());
}

/** Sent per UTC day from rows of { applied_at }: { day: { sent } }. Pure. */
export function sentDays(rows) {
  const out = {};
  for (const r of rows ?? []) { const t = Date.parse(r?.applied_at); if (Number.isFinite(t)) { const d = dayOf(t); out[d] = { sent: (out[d]?.sent ?? 0) + 1 }; } }
  return out;
}

// ---------------------------------------------------------------------------

async function person() {
  const env = process.env;
  const { SUPABASE_URL, SUPABASE_ANON_KEY: ANON } = env;
  const ACT_AS = env.AP_ACT_AS ? { "x-act-as": env.AP_ACT_AS } : {};
  const sign = await fetch(`${SUPABASE_URL}/auth/v1/token?grant_type=password`, { method: "POST", headers: { apikey: ANON, "Content-Type": "application/json" }, body: signInBody(env) });
  if (!sign.ok) throw new Error(`Sign-in failed ${sign.status}`);
  const headers = { apikey: ANON, ...ACT_AS, Authorization: `Bearer ${(await sign.json()).access_token}`, "Content-Type": "application/json" };
  const db = async (p, init = {}) => {
    const r = await fetch(`${SUPABASE_URL}/rest/v1/${p}`, { ...init, headers: { ...headers, ...(init.headers || {}) } });
    if (!r.ok) throw new Error(`DB ${r.status}`);
    const t = await r.text();
    return t ? JSON.parse(t) : null;
  };
  const count = async (p) => {
    const r = await fetch(`${SUPABASE_URL}/rest/v1/${p}`, { method: "HEAD", headers: { ...headers, Prefer: "count=exact" } });
    if (!r.ok) throw new Error(`DB ${r.status}`);
    return Number(String(r.headers.get("content-range") ?? "").split("/")[1]);
  };
  const now = Date.now();
  const iso = (t) => encodeURIComponent(new Date(t).toISOString());
  // The engine's own sends: not what the person sent themselves, nor what an employer's page already held (jobs.apply_mode).
  const mine = "&or=(apply_mode.is.null,apply_mode.not.in.(by_hand,found_applied))";
  const sentIn = async (a, b) => count(`jobs?select=id&applied_at=gte.${iso(a)}&applied_at=lt.${iso(b)}${mine}`)
    .catch((e) => { if (/DB 400/.test(String(e?.message))) return count(`jobs?select=id&applied_at=gte.${iso(a)}&applied_at=lt.${iso(b)}`); throw e; });
  const [profile] = (await db("profile?id=eq.1&select=autopilot").catch(() => [])) ?? [];
  const sent24 = await sentIn(now - DAY, now + H);
  const sent7 = await sentIn(now - 8 * DAY, now - DAY);
  const queued = await count("jobs?select=id&status=eq.queued");
  const runs = (await db(`runs?kind=eq.apply&started_at=gte.${iso(now - 2 * DAY)}&select=started_at,status,lanes:detail->lanes&order=started_at.desc&limit=80`).catch(() => [])) ?? [];
  const f = roundFigures(runs, now);
  const line = { autopilot: profile?.autopilot === true, sent24, sent7, tried24: f.tried24, queued, rounds24: f.rounds24, starved: f.starved, stops: f.stops };
  const top = topStop(f.stops);
  console.log(`alarm: autopilot ${line.autopilot ? "on" : "off"}; sent ${sent24} in 24 h, ${sent7} in the seven days before (mean ${Math.round((sent7 / 7) * 10) / 10} a day); tried ${f.tried24} in ${f.rounds24} round(s); queued ${queued}; last ${LIMITS.starvedRounds} rounds all empty: ${f.starved ? "yes" : "no"}; top stop: ${top ? `${top.word} (${top.n})` : "none"}`);
  if (env.ALARM_FILE) fs.appendFileSync(env.ALARM_FILE, `${JSON.stringify(line)}\n`);

  // The day's line, kept beside the other parts of the person's summary row; the first time, thirty days read back.
  if (env.APPLY !== "true") { console.log("  history: not kept (APPLY=true keeps the day's line)"); return; }
  try {
    const [prev] = (await db("panel_summary?select=body")) ?? [];
    const body = prev?.body && typeof prev.body === "object" ? prev.body : {};
    let lines = {};
    if (!body.days || !Object.keys(body.days).length) {
      const back = (await db(`jobs?select=applied_at&applied_at=gte.${iso(now - 30 * DAY)}${mine}&order=applied_at.asc&limit=1000`).catch(() => [])) ?? [];
      lines = sentDays(back);
    }
    const today = dayOf(now);
    const start = Date.parse(`${today}T00:00:00Z`);
    const sentToday = await sentIn(start, now + H);
    lines[today] = { sent: sentToday, tried: f.tried24, queued, top: top?.word ?? null, at: new Date(now).toISOString().slice(11, 16) };
    const days = mergeDays(body.days, lines, now);
    const ok = await db("rpc/save_panel_summary", { method: "POST", body: JSON.stringify({ p_body: { ...body, days } }) });
    console.log(`  history: ${ok === true ? `kept (${Object.keys(days).length} day(s) in panel_summary.body.days)` : "not kept (refused)"}`);
  } catch (e) {
    console.log(`  history: not kept (${/DB 404/.test(String(e?.message)) ? "panel_summary not on this database: migration 20261204101000" : "the database refused"})`);
  }
}

async function tell() {
  const env = process.env;
  const REPO = env.REPO ?? env.GITHUB_REPOSITORY ?? "";
  const TOKEN = env.GH_TOKEN ?? env.GITHUB_TOKEN ?? "";
  const gh = async (p, init = {}) => {
    const res = await fetch(`https://api.github.com/${p}`, { ...init, headers: { Authorization: `Bearer ${TOKEN}`, Accept: "application/vnd.github+json", "User-Agent": "engine", ...(init.body ? { "Content-Type": "application/json" } : {}) }, signal: AbortSignal.timeout(20_000) });
    if (!res.ok) throw new Error(`GitHub ${res.status}`);
    return res.status === 204 ? null : res.json();
  };
  const people = [];
  try { for (const l of fs.readFileSync(env.ALARM_FILE ?? "", "utf8").split("\n")) if (l.trim()) people.push(JSON.parse(l)); } catch { /* nobody was counted this run */ }
  // Each clock job's newest run on main, from GitHub's own record.
  const here = path.dirname(new URL(import.meta.url).pathname);
  const watch = fs.readFileSync(path.join(here, ".github/workflows/watch.yml"), "utf8");
  const jobs = clockJobs(watch);
  const held = holdList(watch).held;
  const last = {};
  let read = 0;
  if (REPO && TOKEN) {
    for (const j of jobs) {
      try {
        const runs = (await gh(`repos/${REPO}/actions/workflows/${j.wf}/runs?per_page=20`)).workflow_runs ?? [];
        last[j.wf] = runs.find((r) => r.head_branch === "main")?.created_at ?? null;
        read++;
      } catch { /* not read: left out below, never called late */ }
    }
  }
  const late = overdue(jobs.filter((j) => j.wf in last), last, Date.now(), held);
  const s = signsOf(people, late);
  console.log(`alarm: ${people.length} person(s) counted, ${read} of ${jobs.length} clock jobs read; held on purpose: ${held.length ? held.join(", ") : "none"}; never run: ${late.never.length ? late.never.join(", ") : "none"}`);
  console.log(`alarm: sent ${s.totals.sent24} in 24 h; daily mean of the seven days before ${s.totals.mean7}; tried ${s.totals.tried24}; queued ${s.totals.queued}; top stop: ${s.top ? `${s.top.word} (${s.top.n})` : "none"}`);
  console.log(s.signs.length ? `alarm: SIGNS ${s.signs.join(", ")}` : (people.length ? "alarm: no sign" : "alarm: no sign from the clock's jobs; nobody's counts were read this run"));
  for (const l of s.lines) console.log(`  ${l}`);
  // The record itself, dated from outside (two requests; never fails the alarm).
  try {
    const before = new Date(Date.now() - 72 * H).toISOString().slice(0, 19) + "Z";
    const [all, old, repo] = [await gh(`repos/${REPO}/actions/runs?per_page=1`), await gh(`repos/${REPO}/actions/runs?per_page=1&created=${encodeURIComponent(`<${before}`)}`), await gh(`repos/${REPO}`)];
    console.log(`alarm: ${recordLine({ total: all?.total_count, older: old?.total_count, repoDays: (Date.now() - Date.parse(repo?.created_at)) / DAY })}`);
  } catch { console.log(`alarm: ${recordLine({})}`); }
  if (env.GITHUB_STEP_SUMMARY) fs.appendFileSync(env.GITHUB_STEP_SUMMARY, `## Production alarm\n\n${s.signs.length ? s.lines.map((l) => `- ${l}`).join("\n") : "No sign."}\n`);
  if (env.ALARM_TELL !== "true" || !REPO || !TOKEN) { console.log("alarm: nobody told from this run (ALARM_TELL=true on main tells the owner, once a change)"); return; }
  // With nobody counted, the sending signs are unknown, not clear: an open issue is left as it is.
  if (!people.length && !s.signs.length) { console.log("alarm: the issue is left as it is (no counts this run)"); return; }
  // Found by its title, not by its label: a label GitHub did not keep would open one issue an hour.
  const open = ((await gh(`repos/${REPO}/issues?state=open&per_page=100`)) ?? []).filter((i) => !i.pull_request && String(i.title ?? "").startsWith(TITLE))[0] ?? null;
  const plan = issuePlan(open ? { number: open.number, title: open.title } : null, s.signs);
  const body = `${s.lines.map((l) => `- ${l}`).join("\n")}\n\nCounts over everyone, from the rounds' own records and GitHub's record of each job. Sent ${s.totals.sent24} in 24 h; daily mean of the seven days before ${s.totals.mean7}; tried ${s.totals.tried24}; queued ${s.totals.queued}.\n\nThis issue is written to when the set of signs changes and closed when they clear; not once a run.`;
  if (plan.act === "open") await gh(`repos/${REPO}/issues`, { method: "POST", body: JSON.stringify({ title: plan.title, body, labels: [LABEL] }) });
  else if (plan.act === "change") {
    await gh(`repos/${REPO}/issues/${open.number}`, { method: "PATCH", body: JSON.stringify({ title: plan.title }) });
    await gh(`repos/${REPO}/issues/${open.number}/comments`, { method: "POST", body: JSON.stringify({ body: `The signs changed.\n\n${body}` }) });
  } else if (plan.act === "close") {
    await gh(`repos/${REPO}/issues/${open.number}/comments`, { method: "POST", body: JSON.stringify({ body: "The signs have cleared. Nothing is needed." }) });
    await gh(`repos/${REPO}/issues/${open.number}`, { method: "PATCH", body: JSON.stringify({ state: "closed" }) });
  }
  console.log(`alarm: the owner ${plan.act === "none" ? "was not told again (nothing changed)" : plan.act === "open" ? "is told (issue opened)" : plan.act === "change" ? "is told of the change (one comment)" : "is told it cleared (issue closed)"}`);
}

const isMain = (() => { try { return import.meta.url === pathToFileURL(path.resolve(process.argv[1] ?? "")).href; } catch { return false; } })();
if (isMain && process.env.PRODALARM_IMPORT_ONLY !== "1") {
  (process.argv.includes("--tell") ? tell() : person()).catch((e) => { console.error(`prodalarm: ${String(e?.message ?? e).slice(0, 120)}`); process.exit(1); });
}
