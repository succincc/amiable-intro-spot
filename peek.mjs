/**
 * peek.mjs: whether a lane has anything it could claim, asked before the
 * lane installs a browser (apx/perf, objective 1b).
 *
 * Most lanes of a timed round found "nothing was waiting" and still spent a
 * runner, a Playwright + Chromium install (one to two minutes; the Ubuntu
 * mirror failing cost lanes on 1 Dec) and ~78 database requests on the
 * applier's start-up. The claim itself (apply.mjs worker) reads
 *
 *   jobs?status=eq.queued&<the lane's systems>&<radius>&<window>
 *       &submitted_at=is.null&attempts=lt.3
 *
 * and then passes over, in the process, a held system (HOLD_SYSTEMS), an
 * employer's own site while OWN_SITE_HOLD is on, and another shard's
 * employer. This asks exactly that query, with the "all" window (every tier
 * the claim tries is inside it; a fresh-only round asks the fresh tier), and
 * the same three pass-overs, so what it finds is a SUPERSET of what the
 * claim could take: never "none" when the claim would have found something.
 * Everything the claim passes over for reasons that can change inside the
 * round (an employer's daily limit, a resting portal, the cap) is left to
 * the claim: it counts as work here.
 *
 * It errs towards running the lane: a read that fails, a person whose
 * answer is not certain, a lane that leads the round (it does the round's
 * once-a-round work), a run started by hand: the lane runs as before.
 * What the applier's start-up puts back in the queue (a posting left in a
 * stopped run's hands, a hand-off whose system is no longer held) is put
 * back by the leading lane, which always runs, and is claimed by this lane
 * in the next round (about 25 minutes later).
 *
 *   node forusers.mjs peek.mjs        one line per person into PEEK_FILE
 *   node peek.mjs decide              "true" (run the lane) or "false"
 *
 * Counts only, never a posting, an employer or a person: the log is public.
 */
import { memberActAs, signInBody } from "./enginecreds.mjs";
import "./quiet.mjs";
import fs from "node:fs";
import { laneWindow, fastSince } from "./fastlane.mjs";
import { FRESH_DAYS } from "./fresh.mjs";
import { trialScope } from "./agent.mjs";
import { isSeen } from "./ruleheld.mjs";
import { sightingsInWindow } from "./sightings.mjs"; // asr/thru

export const NAMED = ["workday", "greenhouse", "oracle", "successfactors", "ashby", "lever", "linkedin", "indeed", "ziprecruiter"];

/** The lane name the workflow gives ("workday@1of3") as { lane, i, n }; the plain name is one shard of one. */
export function laneOfName(name) {
  const s = String(name ?? "").trim();
  const m = s.match(/^(.*)@(\d+)of(\d+)$/);
  if (m && Number(m[3]) > 1 && Number(m[2]) < Number(m[3])) return { lane: m[1].toLowerCase(), i: Number(m[2]), n: Number(m[3]) };
  return { lane: s.toLowerCase(), i: 0, n: 1 };
}

/** apply.mjs shardFor, the same hash: an employer always falls to the same runner. */
export function shardFor(company, n) {
  let h = 5381;
  for (const ch of String(company ?? "").toLowerCase().trim()) h = ((h << 5) + h + ch.charCodeAt(0)) >>> 0;
  return h % n;
}

/** Whether this lane leads the round (apply.mjs LEADS_THE_ROUND): it always runs. */
export function leadsTheRound(name, freshOnly = false) {
  const { lane, i } = laneOfName(name);
  return !freshOnly && (lane === "" || lane === "workday") && i === 0;
}

/** The lane's systems, as the claim's query names them (apply.mjs worker). */
export function systemsFilter(lane) {
  if (lane === "none") return "ats=is.null";
  if (lane === "other") return `ats=not.in.(${NAMED.join(",")})&ats=not.is.null`;
  return `ats=eq.${encodeURIComponent(lane)}`;
}

/**
 * The claim's query for one lane, widened to the "all" tier (or the fresh
 * tier for a fresh-only round), with the columns the pass-overs need.
 * null: nothing can be claimed at all (a fresh-only round with no bar).
 */
export function peekQuery({ lane, radius = 0, bar = null, freshOnly = false, submitColumn = true, now = Date.now(), limit = 200 }) {
  const freshSince = new Date(now - FRESH_DAYS * 86_400_000).toISOString().slice(0, 19) + "Z";
  const b = bar === null || bar === undefined || bar === "" ? null : Number(bar);
  const hasBar = Number.isFinite(b) && b > 0;
  if (freshOnly && !hasBar) return null;
  const win = laneWindow(freshOnly ? "fresh" : "all", { workday: lane === "workday", freshSince, fastFrom: fastSince(now), bar: hasBar ? b : null });
  return (
    `jobs?status=eq.queued&${systemsFilter(lane)}` +
    (radius > 0 ? `&and=(or(remote.is.true,distance_miles.lte.${radius}))` : "") +
    win.filter +
    (submitColumn ? "&submitted_at=is.null" : "") +
    `&attempts=lt.3&select=id,ats,company,url,apply_url&order=id.asc&limit=${limit}`
  );
}

/** Whether the claim would pass this row over whatever happens in the round. */
export function passedOver(row, { holdSystems = new Set(), ownSiteHold = false, shard = { i: 0, n: 1 } } = {}) {
  if (shard.n > 1 && shardFor(String(row?.company ?? row?.id ?? "").toLowerCase().trim(), shard.n) !== shard.i) return true;
  if (ownSiteHold && trialScope(row) === "own") return true;
  if (holdSystems.has(String(row?.ats ?? "").toLowerCase())) return true;
  return false;
}

/**
 * ren/exe: the employers the claim rests this round (apply.mjs: three human checks seen on opened postings in three
 * days, ruleheld.mjs isSeen, and nothing sent to the employer in a day), as lower-cased names. Counted a little
 * narrower than the claim counts them, so the answer stays a superset of what the claim could take: only checks that
 * will still be inside the three days `margin` from now (the lane starts later than this peek), and an employer with
 * any send in the day is never resting. Pure.
 */
export function restingEmployers(checkRows, sentRows, { now = Date.now(), margin = 45 * 60_000, seen = isSeen } = {}) {
  const from = now - 3 * 86_400_000 + margin;
  const n = new Map();
  for (const r of checkRows ?? []) {
    const k = String(r?.company ?? "").toLowerCase().trim();
    if (!k || !seen(r)) continue;
    const at = Date.parse(r?.updated_at ?? "");
    if (!Number.isFinite(at) || at < from) continue;
    n.set(k, (n.get(k) ?? 0) + 1);
  }
  const sent = new Set((sentRows ?? []).map((r) => String(r?.company ?? "").toLowerCase().trim()));
  return new Set([...n].filter(([k, c]) => c >= 3 && !sent.has(k)).map(([k]) => k));
}

/** Whether the claim passes this row over for its employer's rest (never a posting offered again for a fix: the claim takes those). Pure. */
export function restingRow(row, resting) {
  if (!resting || !resting.size || row?.reoffered_for) return false;
  return resting.has(String(row?.company ?? row?.id ?? "").toLowerCase().trim());
}

/**
 * The verdict for one person from the rows the query answered: "work" when
 * any row could be claimed, "none" when none could, "unsure" when the page
 * was full (more rows than were read, all passed over).
 */
export function verdict(rows, opts, limit = 200) {
  if (!Array.isArray(rows)) return "unsure";
  const open = rows.filter((r) => !passedOver(r, opts)).length;
  if (open > 0) return "work";
  return rows.length >= limit ? "unsure" : "none";
}

/**
 * The lane's decision from the lines every person wrote: run it unless every
 * person said "none", and every person expected (the "expect N" each writes,
 * forusers.mjs AP_PEOPLE) said something: a person whose turn was not started
 * (backpressure, a partition) or whose read crashed leaves the lane running.
 */
export function decide(lines) {
  const all = (lines ?? []).map((l) => String(l).trim()).filter(Boolean);
  const expected = Math.max(0, ...all.map((l) => /^expect (\d+)$/.exec(l)).filter(Boolean).map((m) => Number(m[1])));
  const said = all.filter((l) => !/^expect /.test(l));
  if (!said.length || said.length < expected) return true;
  return !said.every((l) => l === "none");
}

async function main() {
  const out = process.env.PEEK_FILE;
  const people = Math.max(0, Math.floor(Number(process.env.AP_PEOPLE) || 0));
  const write = (word) => {
    if (!out) return;
    fs.appendFileSync(out, `${people ? `expect ${people}\n` : ""}${word}\n`);
    // Each person's own answer too (forusers.mjs idleByPeek: a person with "none" is not started in this lane), by
    // a short hash forusers.mjs gives; kept on this runner, never printed.
    const key = String(process.env.AP_PERSON_KEY ?? "");
    if (/^[0-9a-f]{16}$/.test(key)) fs.appendFileSync(`${out}.who`, `${key} ${word}\n`);
  };
  const name = process.env.ATS_ONLY || "";
  const FRESH_ONLY = process.env.FRESH_ONLY === "true";
  const { lane, i, n } = laneOfName(name);
  if (!lane || leadsTheRound(name, FRESH_ONLY)) { console.log("peek: this lane runs whatever is waiting (it leads the round, or was started by hand)"); write("work"); return; }
  const SUPABASE_URL = process.env.SUPABASE_URL, ANON_KEY = process.env.SUPABASE_ANON_KEY;
  const ACT_AS = process.env.AP_ACT_AS ? { "x-act-as": process.env.AP_ACT_AS } : {};
  try {
    const sign = await fetch(`${SUPABASE_URL}/auth/v1/token?grant_type=password`, {
      method: "POST", headers: { apikey: ANON_KEY, ...ACT_AS, "Content-Type": "application/json" },
      body: signInBody(),
    });
    if (!sign.ok) throw new Error(`sign-in ${sign.status}`);
    const headers = { apikey: ANON_KEY, ...ACT_AS, Authorization: `Bearer ${(await sign.json()).access_token}` };
    const get = async (path) => {
      const res = await fetch(`${SUPABASE_URL}/rest/v1/${path}`, { headers });
      if (!res.ok) { const e = new Error(`read ${res.status}`); e.status = res.status; throw e; }
      return res.json();
    };
    // One read for the person's switch and settings: the applier ends at once for a person whose autopilot is off.
    if (memberActAs() || process.env.RESPECT_AUTOPILOT === "true") {
      const [p] = await get("profile?id=eq.1&select=autopilot");
      if (p && p.autopilot !== true) { console.log("peek: nothing claimable for this person (autopilot is switched off)"); write("none"); return; }
    }
    const [cfg] = (await get("search_config?id=eq.1&select=radius_miles,auto_apply_score")) ?? [];
    const set = Number(process.env.RADIUS_MILES || 0) || Number(cfg?.radius_miles ?? 0);
    const radius = set > 0 ? set + 3 : 0;
    const LIMIT = 200;
    // A fresh-only round with no bar can claim nothing: said without a read.
    if (FRESH_ONLY && peekQuery({ lane, bar: cfg?.auto_apply_score ?? null, freshOnly: true }) === null) { console.log("peek: nothing claimable for this person (a fresh-only round, and no bar)"); write("none"); return; }
    let rows;
    try {
      rows = await get(peekQuery({ lane, radius, bar: cfg?.auto_apply_score ?? null, freshOnly: FRESH_ONLY, submitColumn: true, limit: LIMIT }));
    } catch (e) {
      // A record without the press column (before migration 20261129090000): the claim asks without it too.
      if (e?.status !== 400) throw e;
      rows = await get(peekQuery({ lane, radius, bar: cfg?.auto_apply_score ?? null, freshOnly: FRESH_ONLY, submitColumn: false, limit: LIMIT }));
    }
    const holdSystems = new Set(String(process.env.HOLD_SYSTEMS ?? "").toLowerCase().split(",").map((x) => x.trim()).filter(Boolean));
    // asr/un (empwall.mjs): judged per employer, a handed-over system's postings may be opened: not passed over here (a superset of the claim).
    if (String(process.env.HANDOFF_MODE ?? "").trim().toLowerCase() === "employer") for (const s of String(process.env.HANDOFF_SYSTEMS ?? "").toLowerCase().split(",").map((x) => x.trim())) holdSystems.delete(s);
    const v = verdict(rows, { holdSystems, ownSiteHold: process.env.OWN_SITE_HOLD === "1", shard: { i, n } }, LIMIT);
    const openRows = Array.isArray(rows) ? rows.filter((r) => !passedOver(r, { holdSystems, ownSiteHold: process.env.OWN_SITE_HOLD === "1", shard: { i, n } })) : [];
    const open = openRows.length;
    // ren/exe: every open row at an employer the claim rests this round (three human checks seen in three days, nothing
    // sent to it in a day): the lane would start a browser, read the queue and try nothing ("employer resting after
    // three human checks"). Asked only when the page was read whole; any read that fails, or a record without the
    // offered-for-a-fix column, leaves the verdict as it was (the lane runs).
    if (v === "work" && rows.length < LIMIT) {
      try {
        const since = new Date(Date.now() - 3 * 86_400_000).toISOString().slice(0, 19) + "Z";
        const day = new Date(Date.now() - 86_400_000).toISOString().slice(0, 19) + "Z";
        const offered = await get(`jobs?id=in.(${openRows.map((r) => r.id).join(",")})&reoffered_for=not.is.null&select=id`);
        const read = await get(`jobs?help_reason=eq.captcha&updated_at=gte.%22${since}%22&select=id,company,help_reason,last_error,updated_at&limit=1000`);
        // asr/thru (sightings.mjs): dated by the event log as the claim dates them, from 45 minutes later (the margin
        // below), so this stays a superset of what the claim could take.
        const checks = read.length < 1000 ? (await sightingsInWindow(read.filter((r) => isSeen(r)), new Date(Date.now() - 3 * 86_400_000 + 45 * 60_000).toISOString().slice(0, 19) + "Z", get)).rows : read;
        const sent = await get(`jobs?or=(applied_at.gte.%22${day}%22,and(help_reason.eq.unconfirmed,updated_at.gte.%22${day}%22))&select=company&limit=2000`);
        if (read.length < 1000 && sent.length < 2000) {
          const again = new Set(offered.map((r) => r.id));
          const resting = restingEmployers(checks, sent);
          const left = openRows.filter((r) => again.has(r.id) || !restingRow(r, resting)).length;
          if (left === 0) {
            console.log(`peek: nothing claimable for this person (${open} queued in this lane, each at an employer resting after three human checks seen in three days)`);
            write("none");
            return;
          }
        }
      } catch { /* not read: the lane runs */ }
    }
    console.log(`peek: ${v === "work" ? `${open} claimable` : v === "none" ? "nothing claimable" : "unsure"} for this person (${Array.isArray(rows) ? rows.length : 0} queued in this lane read)`);
    write(v);
  } catch (e) {
    console.log(`peek: could not read (${String(e?.message ?? e).slice(0, 60)}): the lane runs`);
    write("unsure");
    process.exitCode = 0;
  }
}

if (process.argv[1]?.endsWith("peek.mjs")) {
  if (process.argv[2] === "decide") {
    let lines = [];
    try { lines = fs.readFileSync(process.env.PEEK_FILE, "utf8").split("\n"); } catch { /* no file: run */ }
    console.log(decide(lines) ? "true" : "false");
  } else {
    await main();
  }
}
