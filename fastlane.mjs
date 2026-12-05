// The fast lane: a genuinely fresh, strongly qualified posting is applied to
// within about an hour of being qualified, not after the backlog.
//
// Measured before it (scorecard, 7 days): fresh postings (put up at most 72 h
// before they were found) went from discovery to submission in a median 5 h,
// 14 of 38 within an hour; the backlog in 9 h.
//
// "Fresh and qualified" is one rule everywhere: posted within the last 48
// hours, and scored at or above the person's own auto_apply_score (read,
// never changed). Three places follow it:
//
//   - the claim (migration 20261129060000 for claim_next_job, and the portal
//     lanes of apply.mjs through laneTiers/laneWindow below): the fast lane
//     first, then everything else, each newest posted first and the score
//     only between postings put up at the same time (owner, 5 Dec 2026:
//     "applications should be in the order that the position was posted").
//     The portal lanes no longer give one claim in four to the backlog first;
//     claim_next_job (used only off the lanes) still does;
//   - the hand-on after scoring (measure.yml): where fresh qualified postings
//     wait, a round of those alone is started at once (freshRound below) —
//     never while another round is waiting its turn, at most once in thirty
//     minutes, in the same concurrency group as every timed round so two
//     never overlap, and under the same daily cap;
//   - resumes written ahead (pretailor.mjs): the fast lane's first.
//
//   node forusers.mjs fastlane.mjs        each person's fast lane, counted (FASTLANE_FILE)
//   node fastlane.mjs decide < runs.json  whether to start a fresh round
//
// Counts only: this log is public.
import { signInBody } from "./enginecreds.mjs";
import "./quiet.mjs";
import fs from "node:fs";

export const FAST_HOURS = 48;
/** One claim in this many goes to the backlog first (claim_next_job: done % 4 = 3). */
export const BACKLOG_EVERY = 4;
/** A fresh round is started at most once in this many minutes. */
export const FRESH_ROUND_GAP_MIN = 30;

const HOUR = 3_600_000;
const stamp = (ms) => new Date(ms).toISOString().slice(0, 19) + "Z";

/** The start of the fast lane's window, as the queries write a time. */
export const fastSince = (now = Date.now()) => stamp(now - FAST_HOURS * HOUR);

/** A score bar that can be compared with: a finite number, or null. */
const barOf = (bar) => (bar === null || bar === undefined || bar === "" || !Number.isFinite(Number(bar)) ? null : Number(bar));

/** Fresh and qualified: posted within 48 h and scored at or above the bar. */
export function isFastLane(job, bar, now = Date.now()) {
  const b = barOf(bar);
  const t = Date.parse(job?.posted_at ?? "");
  const s = job?.score;
  return b !== null && Number.isFinite(t) && t >= now - FAST_HOURS * HOUR && s !== null && s !== undefined && Number.isFinite(Number(s)) && Number(s) >= b;
}

/** Whether this claim is the backlog's turn, from the sends today (as claim_next_job decides it). */
export function backlogTurn(sentToday) {
  const n = Number(sentToday);
  return Number.isInteger(n) && n >= 0 && n % BACKLOG_EVERY === BACKLOG_EVERY - 1;
}

/**
 * The queries a portal lane asks, in order, for one claim. "all" is the
 * lane's query as it always was (newest first), and comes last: whatever
 * the tiers before it did not hand out, it still finds. A fresh-only round
 * asks the fast lane alone. With no bar to compare with, the lane is as it
 * was.
 */
export function laneTiers({ bar, freshOnly = false } = {}) {
  if (barOf(bar) === null) return freshOnly ? [] : ["all"];
  if (freshOnly) return ["fresh"];
  // Newest first, always (owner, 5 Dec 2026): no turn for the backlog ahead of newer postings.
  return ["fresh", "all"];
}

/**
 * The window and order of one tier of a lane's query, for PostgREST.
 * freshSince is the owner's freshness rule (fresh.mjs, FRESH_DAYS); a Workday
 * posting with no date is kept by it, as before.
 */
export function laneWindow(tier, { workday = false, freshSince, fastFrom, bar } = {}) {
  const b = barOf(bar);
  const newest = "posted_at.desc.nullslast,score.desc.nullslast";
  if (tier === "fresh" && b !== null) {
    // Inside the window implies inside the freshness rule; no undated posting is fresh.
    return { filter: `&posted_at=gte.${encodeURIComponent(fastFrom)}&score=gte.${b}`, order: newest };
  }
  if (tier === "backlog" && b !== null) {
    // Everything the rule keeps that is not in the fast lane.
    const notFast = `or(posted_at.lt.%22${fastFrom}%22,score.lt.${b},score.is.null)`;
    return workday
      ? { filter: `&or=(posted_at.is.null,and(posted_at.gte.%22${freshSince}%22,${notFast}))`, order: newest }
      : { filter: `&posted_at=gte.${encodeURIComponent(freshSince)}&${notFast.replace(/^or\(/, "or=(")}`, order: newest };
  }
  // The lane's query as it always was.
  return workday
    ? { filter: `&or=(posted_at.gte.${freshSince},posted_at.is.null)`, order: newest }
    : { filter: `&posted_at=gte.${encodeURIComponent(freshSince)}`, order: newest };
}

/** The fast lane's postings first, newest posted first among them (the score between equals); the rest in the order given. */
export function freshFirst(jobs, bar, now = Date.now()) {
  const list = [...(jobs ?? [])];
  const t = (j) => Date.parse(j?.posted_at ?? "") || 0;
  const fast = list.filter((j) => isFastLane(j, bar, now)).sort((a, b) => t(b) - t(a) || Number(b.score) - Number(a.score));
  return [...fast, ...list.filter((j) => !isFastLane(j, bar, now))];
}

/** One list from several, each posting once, in the order first met. */
export function uniqueById(...lists) {
  const seen = new Set();
  const out = [];
  for (const j of lists.flat()) {
    if (!j || seen.has(j.id)) continue;
    seen.add(j.id);
    out.push(j);
  }
  return out;
}

/**
 * Whether the hand-on after scoring starts a round, and which.
 *
 *   fresh  a round of the fast lane alone (apply.yml fresh_only)
 *   full   the round as it was always handed on
 *   none   a round is already waiting its turn; it takes the fast lane
 *          first, and starting another would only replace it (GitHub keeps
 *          one waiting run per concurrency group)
 *
 * runs: the applier's recent runs as GitHub lists them (status,
 * display_title, created_at). Anything unreadable: the round as before.
 */
export function freshRound({ fresh, runs, now = Date.now(), gapMin = FRESH_ROUND_GAP_MIN } = {}) {
  if (!Array.isArray(runs)) return { start: "full", why: "the applier's runs could not be read; the round as before" };
  const rounds = runs.filter((r) => r && (r.display_title === "apply (timed)" || r.display_title === "apply (fresh)"));
  if (rounds.some((r) => r.status !== "completed" && r.status !== "in_progress")) {
    return { start: "none", why: "a round is already waiting its turn, and it takes the fast lane first" };
  }
  if (!(Number(fresh) > 0)) return { start: "full", why: "no fresh qualified posting waiting; the round as before" };
  const last = rounds
    .filter((r) => r.display_title === "apply (fresh)")
    .map((r) => Date.parse(r.created_at))
    .filter(Number.isFinite)
    .sort((a, b) => b - a)[0];
  if (last !== undefined && now - last < gapMin * 60_000) {
    return { start: "full", why: `a fresh round was started ${Math.max(0, Math.round((now - last) / 60_000))} min ago; the round as before` };
  }
  const busy = rounds.some((r) => r.status === "in_progress");
  return { start: "fresh", why: `${Number(fresh)} fresh qualified posting(s) waiting; a fresh round${busy ? ", after the round now running" : " now"}` };
}

/** The fast lane's count from the file the people's passes wrote; null when any was unsure. */
export function freshCount(lines) {
  let n = 0;
  for (const l of lines) {
    if (l === "unsure") return null;
    const m = /^fresh (\d+)$/.exec(l);
    if (m) n += Number(m[1]);
  }
  return n;
}

async function count() {
  const out = process.env.FASTLANE_FILE;
  const SUPABASE_URL = process.env.SUPABASE_URL, ANON_KEY = process.env.SUPABASE_ANON_KEY;
  const ACT_AS = process.env.AP_ACT_AS ? { "x-act-as": process.env.AP_ACT_AS } : {};
  const say = (line) => { if (out) fs.appendFileSync(out, `${line}\n`); };
  try {
    const sign = await fetch(`${SUPABASE_URL}/auth/v1/token?grant_type=password`, {
      method: "POST", headers: { apikey: ANON_KEY, ...ACT_AS, "Content-Type": "application/json" },
      body: signInBody(),
    });
    if (!sign.ok) throw new Error(`sign-in ${sign.status}`);
    const headers = { apikey: ANON_KEY, ...ACT_AS, Authorization: `Bearer ${(await sign.json()).access_token}`, "Content-Type": "application/json" };
    const get = async (path) => {
      const res = await fetch(`${SUPABASE_URL}/rest/v1/${path}`, { headers });
      if (!res.ok) throw new Error(`read ${res.status}`);
      return res.json();
    };
    // Only somebody the round would apply for: autopilot on (read, never changed).
    const [who] = await get("profile?select=autopilot&limit=1");
    if (who?.autopilot !== true) { console.log("fast lane for this person: none counted (autopilot is switched off)"); say("fresh 0"); return; }
    const [cfg] = await get("search_config?select=auto_apply_score,daily_cap,radius_miles&limit=1");
    const bar = barOf(cfg?.auto_apply_score);
    if (bar === null) { console.log("fast lane for this person: none counted (no bar to compare with)"); say("fresh 0"); return; }
    // Under the cap only: a round for somebody whose day is done sends nothing.
    const res = await fetch(`${SUPABASE_URL}/rest/v1/rpc/applications_today`, { method: "POST", headers, body: "{}" });
    const sent = res.ok ? Number(await res.json()) : NaN;
    if (Number.isFinite(sent) && sent >= (cfg?.daily_cap == null ? Infinity : Number(cfg.daily_cap))) { console.log("fast lane for this person: none counted (the daily cap is reached)"); say("fresh 0"); return; }
    const radius = Number(cfg?.radius_miles ?? 0);
    const rows = await get(
      `jobs?status=eq.queued&attempts=lt.3&posted_at=gte.${encodeURIComponent(fastSince())}&score=gte.${bar}` +
        (radius > 0 ? `&or=(remote.is.true,distance_miles.lte.${radius})` : "") +
        "&select=id&limit=200",
    );
    console.log(`fast lane for this person: ${rows.length} fresh qualified posting(s) waiting`);
    say(`fresh ${rows.length}`);
  } catch (e) {
    console.log(`fast lane could not be counted (${String(e?.message ?? e).slice(0, 60)})`);
    say("unsure");
  }
}

if (process.argv[1]?.endsWith("fastlane.mjs")) {
  if (process.argv[2] === "decide") {
    let lines = [];
    try { lines = fs.readFileSync(process.env.FASTLANE_FILE, "utf8").split("\n").map((l) => l.trim()).filter(Boolean); } catch { /* no file: none counted */ }
    let runs = null;
    try { runs = JSON.parse(fs.readFileSync(0, "utf8")); } catch { /* unreadable: the round as before */ }
    const n = freshCount(lines);
    const d = freshRound({ fresh: n ?? 0, runs });
    console.log(`${d.start}: ${d.why}`);
  } else {
    await count();
  }
}
