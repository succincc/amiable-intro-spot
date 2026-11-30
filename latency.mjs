// How long each step between a posting going up and the employer's receipt
// takes, stage by stage, fresh postings apart from the backlog: the evidence
// for where the hour a fresh posting should take is actually spent.
//
//   node forusers.mjs latency.mjs          (LATENCY_DAYS, default 14)
//
// Stages, each as a median and a 90th percentile with how many it is over:
//
//   posted -> found         found_at - posted_at
//   found -> qualified      the first "qualified" event, else scored_at for a
//                           posting at or above the person's bar
//   qualified -> claimed    the queue's wait, from the event log ("attempted"),
//                           split into waiting for a round to start (the
//                           person's own "apply" runs) and waiting inside one
//   resume                  written ahead of the claim, at the claim, or not
//                           saved; and how long the claim took either way
//   claimed -> sent         the application itself (the last "attempted"
//                           before the send)
//   submit -> sent          Submit pressed to recorded sent, where recorded
//   sent -> confirmed       the employer's receipt
//
// "Fresh" is the fast lane's own window (fastlane.mjs FAST_HOURS): found
// within 48 h of being put up. Everything else, undated included, is the
// backlog. The fast lane is then followed over the whole window: every
// posting qualified within 48 h of going up and at or above the bar, and what
// became of each, so its figure is over every fresh posting, not over the
// few the event log saw sent.
//
// Reads only; counts and durations only. No employer, title or text.
import "./quiet.mjs";
import { FAST_HOURS, isFastLane } from "./fastlane.mjs";
import { DAY, eventTimes, gapH, ours, sentBy, share, since, signedIn, spread } from "./reporting.mjs";
import { heldFromRounds } from "./agent.mjs";
import { FRESH_DAYS } from "./fresh.mjs";

const HOUR = 3_600_000;

const t = (iso) => {
  const x = Date.parse(iso ?? "");
  return Number.isFinite(x) ? x : null;
};
const barOf = (bar) => (bar === null || bar === undefined || bar === "" || !Number.isFinite(Number(bar)) ? null : Number(bar));

/** One posting's times, from its row and its events. */
export function timeline(job, ev = {}, bar = null) {
  const b = barOf(bar);
  const posted = t(job.posted_at);
  const found = t(job.found_at);
  const scored = t(job.scored_at);
  const qualified = ev.qualified?.[0] ?? (scored !== null && b !== null && Number(job.score) >= b ? scored : null);
  // Sent by ApplyNow, or not at all for these stages: an application the
  // person made themselves, or one found already with the employer, has no
  // claim, press or send of the engine's to time (reporting.mjs sentBy).
  const by = sentBy(job);
  const sent = ours(job) ? t(job.applied_at) ?? ev.sent?.[0] ?? null : null;
  const claimed = qualified !== null ? (ev.attempted ?? []).find((x) => x >= qualified) ?? null : null;
  const lastClaim = sent !== null ? [...(ev.attempted ?? [])].reverse().find((x) => x <= sent) ?? null : null;
  const submitting = sent !== null ? [...(ev.submitting ?? [])].reverse().find((x) => x <= sent) ?? null : t(job.submitted_at);
  return {
    posted, found, scored, qualified, claimed, lastClaim, sent, submitting,
    by,
    /** When the person's own application, or one found already there, was put on record. */
    recorded: ours(job) ? null : t(job.applied_at),
    tailored: t(job.tailored_at),
    confirmed: t(job.confirmed_at) ?? ev.confirmed?.[0] ?? null,
    fresh: posted !== null && found !== null && found >= posted - HOUR && found - posted <= FAST_HOURS * HOUR,
    fastLane: posted !== null && qualified !== null && b !== null && Number(job.score) >= b && qualified >= posted - HOUR && qualified - posted <= FAST_HOURS * HOUR,
  };
}

/** Where the resume of a sent application came from: "ahead", "at the claim", or "none saved". */
export function resumeTiming(x) {
  if (x.sent === null) return null;
  if (x.tailored === null || x.tailored > x.sent + 5 * 60_000) return "none saved";
  const claim = x.lastClaim;
  // Without the event log, a resume saved in the half hour before the send
  // is taken as written at the claim; one saved earlier, as written ahead.
  if (claim === null) return x.sent - x.tailored <= 30 * 60_000 ? "at the claim" : "ahead";
  return x.tailored < claim ? "ahead" : "at the claim";
}

/** The start of the round a claim was made in: the latest of the person's apply runs begun at or before it. */
export function roundOf(starts, at) {
  let best = null;
  for (const s of starts) {
    if (s > at) break;
    if (at - s <= 6 * HOUR) best = s;
  }
  return best;
}

/** The report's lines. Pure, so it is tested. */
export function latency({ jobs, events, runs, bar, now = Date.now(), days = 14, env = {} }) {
  const ev = eventTimes(events);
  const inWin = (x) => x !== null && now - x <= days * DAY && x <= now;
  const starts = (runs ?? []).filter((r) => (r.kind ?? "apply") === "apply").map((r) => t(r.started_at)).filter((x) => x !== null).sort((a, b) => a - b);
  const lines = [];
  const all = (jobs ?? []).map((j) => ({ j, x: timeline(j, ev.get(j.id) ?? {}, bar) }));
  const classes = { fresh: all.filter((a) => a.x.fresh), backlog: all.filter((a) => !a.x.fresh) };
  const undated = all.filter((a) => a.x.posted === null).length;
  lines.push(`latency, ${days} days; fresh = found within ${FAST_HOURS} h of being put up; backlog = the rest (${undated} undated among them); the person's bar ${barOf(bar) ?? "not set"}`);
  lines.push(`  event log: ${events?.length ?? 0} events over ${ev.size} postings${events === null ? " (cannot be read)" : ""}; apply rounds recorded: ${starts.length}`);
  const stage = (name, pick) => {
    const say = Object.entries(classes).map(([k, list]) => `${k} ${spread(list.map(({ x }) => pick(x)).filter((h) => Number.isFinite(h) && h >= 0))}`);
    lines.push(`  ${name}: ${say.join("; ")}`);
  };
  stage("posted -> found", (x) => (inWin(x.found) && x.posted !== null ? gapH(x.posted, x.found) : NaN));
  stage("found -> qualified", (x) => (inWin(x.qualified) && x.found !== null ? gapH(x.found, x.qualified) : NaN));
  stage("qualified -> claimed (queue wait, event log)", (x) => (inWin(x.claimed) ? gapH(x.qualified, x.claimed) : NaN));
  // The queue's wait, split by the rounds: was it waiting for a round to
  // start, or inside a round for its turn?
  const forRound = { fresh: [], backlog: [] };
  const inRound = { fresh: [], backlog: [] };
  let noRound = 0;
  for (const { x } of all) {
    if (!inWin(x.claimed)) continue;
    const r = roundOf(starts, x.claimed);
    if (r === null) { noRound++; continue; }
    const k = x.fresh ? "fresh" : "backlog";
    forRound[k].push(Math.max(0, gapH(x.qualified, r)));
    inRound[k].push(gapH(Math.max(r, x.qualified), x.claimed));
  }
  lines.push(`    of which waiting for a round to start: fresh ${spread(forRound.fresh)}; backlog ${spread(forRound.backlog)}`);
  lines.push(`    of which inside the round before its turn: fresh ${spread(inRound.fresh)}; backlog ${spread(inRound.backlog)}${noRound ? `; claims with no round on record ${noRound}` : ""}`);
  stage("claimed -> sent (the application itself)", (x) => (inWin(x.sent) && x.lastClaim !== null ? gapH(x.lastClaim, x.sent) : NaN));
  stage("Submit pressed -> recorded sent", (x) => (inWin(x.sent) && x.submitting !== null ? gapH(x.submitting, x.sent) : NaN));
  stage("sent -> confirmed by the employer", (x) => (inWin(x.sent) && x.confirmed !== null ? gapH(x.sent, x.confirmed) : NaN));
  stage("found -> sent (whole)", (x) => (inWin(x.sent) && x.found !== null ? gapH(x.found, x.sent) : NaN));
  stage("posted -> sent (whole)", (x) => (inWin(x.sent) && x.posted !== null ? gapH(x.posted, x.sent) : NaN));
  // The resume: written ahead (pretailor.mjs), at the claim, or not saved;
  // and what the claim took in each case, which is the cost of writing it then.
  {
    const sent = all.filter(({ x }) => inWin(x.sent));
    const by = {};
    for (const { x } of sent) {
      const k = resumeTiming(x);
      (by[k] ??= { n: 0, fresh: 0, took: [] }).n++;
      if (x.fresh) by[k].fresh++;
      if (x.lastClaim !== null) by[k].took.push(gapH(x.lastClaim, x.sent));
    }
    lines.push(`  resume of the sent applications: ${Object.entries(by).map(([k, v]) => `${k} ${v.n} (fresh ${v.fresh})`).join(", ") || "none sent"}`);
    for (const [k, v] of Object.entries(by)) if (v.took.length) lines.push(`    claimed -> sent when the resume was ${k}: ${spread(v.took)}`);
    const confirmed = sent.filter(({ x }) => x.confirmed !== null).length;
    lines.push(`  confirmed by the employer: ${share(confirmed, sent.length)} of applications ApplyNow sent in ${days} days`);
    const apart = all.filter(({ x }) => inWin(x.recorded));
    if (apart.length) lines.push(`  in no stage above (not sent by ApplyNow): applied by the person themselves ${apart.filter(({ x }) => x.by === "person").length}; found already with the employer ${apart.filter(({ x }) => x.by === "found").length}`);
  }
  // The fast lane over the whole window.
  {
    if (barOf(bar) === null) lines.push("  fast lane: not measured (no bar to compare with)");
    else {
      const lane = all.filter(({ x }) => x.fastLane && inWin(x.qualified));
      const out = { "sent within 1 h": 0, "sent in 1-3 h": 0, "sent after 3 h": 0, "set out for the person": 0, "applied by the person themselves": 0, "still queued, still fresh": 0, "still queued, no longer fresh": 0, "in hand now": 0, "closed otherwise": 0 };
      const toSent = [];
      const postedToSent = [];
      for (const { j, x } of lane) {
        if (x.sent !== null && x.sent >= x.qualified) {
          const h = gapH(x.qualified, x.sent);
          toSent.push(h);
          if (x.posted !== null) postedToSent.push(gapH(x.posted, x.sent));
          out[h <= 1 ? "sent within 1 h" : h <= 3 ? "sent in 1-3 h" : "sent after 3 h"]++;
        } else if (x.by === "person" && x.recorded !== null) out["applied by the person themselves"]++;
        else if (j.status === "needs_help") out["set out for the person"]++;
        else if (j.status === "queued") out[now - x.posted <= FAST_HOURS * HOUR ? "still queued, still fresh" : "still queued, no longer fresh"]++;
        else if (j.status === "applying") out["in hand now"]++;
        else out["closed otherwise"]++;
      }
      lines.push(`  fast lane, ${days} days (qualified within ${FAST_HOURS} h of going up, at or above the bar): ${lane.length} posting(s) ${JSON.stringify(out)}`);
      lines.push(`    qualified -> sent: ${spread(toSent)}; within an hour ${share(out["sent within 1 h"], lane.length)} of the lane`);
      lines.push(`    posted -> sent: ${spread(postedToSent)}`);
      // Actionable: what a timed round may open and has not closed: not held
      // from timed rounds (apply.yml OWN_SITE_HOLD, HOLD_SYSTEMS), and not
      // set out for the person or closed. Sent, queued or in hand.
      const act = lane.filter(({ j, x }) => actionable(j, x, env));
      const actFast = act.filter(({ x }) => x.sent !== null && x.sent >= x.qualified && gapH(x.qualified, x.sent) <= 1).length;
      lines.push(`    actionable (not held from timed rounds, not set out or closed): ${act.length}; sent within 1 h of qualification ${share(actFast, act.length)}; held from timed rounds ${lane.filter(({ j }) => heldFromRounds(j, env)).length}`);
    }
  }
  lines.push(...bySystem(all, { inWin, env }));
  return lines;
}

/** A posting's hiring system as a word: its ats, or "own site" where none is named. */
export const systemOf = (j) => {
  const k = String(j?.ats ?? "").toLowerCase().trim();
  // A system's own word, never anything longer a row might hold.
  return !k ? "own site" : /^[a-z0-9_-]{1,24}$/.test(k) ? k : "other";
};

/** Whether a fast-lane posting is one a timed round may still act on, or acted on. Pure. */
export function actionable(j, x, env = {}) {
  if (heldFromRounds(j, env)) return false;
  if (x.sent !== null) return true;
  return j.status === "queued" || j.status === "applying";
}

/** The stages again, one line per hiring system with anything in the window: where each system's time goes. Pure. */
export function bySystem(all, { inWin, env = {} } = {}) {
  const groups = new Map();
  for (const a of all) {
    const k = systemOf(a.j);
    if (!groups.has(k)) groups.set(k, []);
    groups.get(k).push(a);
  }
  const rows = [...groups.entries()]
    .map(([k, list]) => {
      const sent = list.filter(({ x }) => inWin(x.sent));
      const qualified = list.filter(({ x }) => inWin(x.qualified));
      return { k, list, sent, qualified };
    })
    .filter((r) => r.sent.length || r.qualified.length)
    .sort((a, b) => b.sent.length - a.sent.length || b.qualified.length - a.qualified.length);
  const out = [`  by hiring system (${rows.length}; each stage median, p90, n): qualified -> claimed | claimed -> sent | sent -> confirmed | qualified -> sent; sent within 1 h of qualification`];
  for (const r of rows.slice(0, 14)) {
    const pick = (f) => spread(r.list.map(({ x }) => f(x)).filter((h) => Number.isFinite(h) && h >= 0)).replace(/^median /, "").replace(/ \(small sample\)/, "*");
    const qc = pick((x) => (inWin(x.claimed) ? gapH(x.qualified, x.claimed) : NaN));
    const cs = pick((x) => (inWin(x.sent) && x.lastClaim !== null ? gapH(x.lastClaim, x.sent) : NaN));
    const sc = pick((x) => (inWin(x.sent) && x.confirmed !== null ? gapH(x.sent, x.confirmed) : NaN));
    const qs = pick((x) => (inWin(x.sent) && x.qualified !== null && x.sent >= x.qualified ? gapH(x.qualified, x.sent) : NaN));
    const withinHour = r.sent.filter(({ x }) => x.qualified !== null && x.sent >= x.qualified && gapH(x.qualified, x.sent) <= 1).length;
    const held = r.list.some(({ j }) => heldFromRounds(j, env)) ? " [held from timed rounds]" : "";
    out.push(`    ${r.k}${held}: qualified ${r.qualified.length}, sent ${r.sent.length}; ${qc} | ${cs} | ${sc} | ${qs}; within 1 h ${share(withinHour, r.sent.length)}`);
  }
  if (rows.length > 14) out.push(`    and ${rows.length - 14} more system(s), each with less`);
  out.push("    (* small sample)");
  return out;
}

/**
 * Why a queued posting is not opened by the next timed round: the first
 * reason that applies, in the order the round asks (apply.mjs, the lane's
 * claim query and its holds). "claimable" is what the round would take,
 * subject to the day's cap and one employer at a time. Pure.
 */
export function queueReason(j, { env = {}, now = Date.now(), radius = 0 } = {}) {
  if (j.submitted_at) return "Submit pressed before (never claimed again)";
  if (j.send_hold) return "held as possibly sent";
  if (heldFromRounds(j, env)) return String(env.HOLD_SYSTEMS ?? "").toLowerCase().split(",").map((x) => x.trim()).includes(systemOf(j)) ? "held: hiring system held by name" : "held: own site or unknown system";
  if (Number(j.attempts) >= 3) return "tried 3 times";
  // The person's radius, with apply.mjs's three miles of give: a posting
  // not remote and not yet measured is left by the claim's own filter.
  const r = Number(radius) > 0 ? Number(radius) + 3 : 0;
  if (r > 0 && j.remote !== true) {
    if (j.distance_miles === null || j.distance_miles === undefined) return "no distance measured yet (the radius filter leaves it)";
    if (Number(j.distance_miles) > r) return "beyond the radius";
  }
  const posted = Date.parse(j.posted_at ?? "");
  if (!Number.isFinite(posted)) return systemOf(j) === "workday" ? "claimable" : "no posted date (outside the freshness rule)";
  if (posted < now - FRESH_DAYS * DAY) return `posted more than ${FRESH_DAYS} days ago`;
  return "claimable";
}

/** The queue now, by reason and by system. Pure. */
export function queueNow(rows, { env = {}, now = Date.now(), bar = null, radius = 0 } = {}) {
  const why = {};
  const sys = {};
  let fresh = 0;
  for (const j of rows ?? []) {
    const r = queueReason(j, { env, now, radius });
    why[r] = (why[r] ?? 0) + 1;
    const k = systemOf(j);
    (sys[k] ??= { queued: 0, claimable: 0 }).queued++;
    if (r === "claimable") {
      sys[k].claimable++;
      if (isFastLane(j, bar, now)) fresh++;
    }
  }
  const top = Object.entries(sys).sort((a, b) => b[1].queued - a[1].queued).slice(0, 12).map(([k, v]) => `${k} ${v.queued}/${v.claimable}`).join(", ");
  return [
    `  queued now: ${(rows ?? []).length}; why a timed round would not open each: ${JSON.stringify(why)}; claimable in the fast lane ${fresh}`,
    `    by hiring system (queued/claimable): ${top || "none"}`,
  ];
}

async function main() {
  const days = Math.max(1, Math.min(60, Number(process.env.LATENCY_DAYS || 14) || 14));
  const { all, rows, first } = await signedIn();
  const from = since(days + 3);
  const base = "id,status,score,ats,url,apply_url,posted_at,found_at,scored_at,tailored_at,applied_at,confirmed_at,attempts,apply_mode";
  const window = `&or=(found_at.gte.${from},scored_at.gte.${from},applied_at.gte.${from},updated_at.gte.${from})&order=id.asc`;
  // submitted_at is newer (20261129090000); without it the rest still reads.
  const jobs = await first(`jobs?select=${base},submitted_at${window}`, `jobs?select=${base}${window}`);
  if (!jobs) throw new Error("the postings cannot be read");
  const events = await all(`job_events?select=job_id,kind,at&at=gte.${from}&order=id.asc`);
  const runs = (await all(`runs?select=kind,started_at&kind=eq.apply&started_at=gte.${from}&order=started_at.asc`)) ?? [];
  const [cfg] = (await rows("search_config?select=auto_apply_score,radius_miles&limit=1")) ?? (await rows("search_config?select=auto_apply_score&limit=1")) ?? [];
  // The holds a timed round runs under (apply.yml; verify.yml passes the same).
  const env = { OWN_SITE_HOLD: process.env.OWN_SITE_HOLD ?? "", HOLD_SYSTEMS: process.env.HOLD_SYSTEMS ?? "" };
  for (const line of latency({ jobs, events, runs, bar: cfg?.auto_apply_score, days, env })) console.log(line);
  const qbase = "id,ats,url,apply_url,posted_at,score,attempts,remote,distance_miles";
  const queued = await first(`jobs?select=${qbase},submitted_at,send_hold&status=eq.queued&order=id.asc`, `jobs?select=${qbase}&status=eq.queued&order=id.asc`);
  const radius = Number(process.env.RADIUS_MILES || 0) || Number(cfg?.radius_miles ?? 0);
  if (queued) for (const line of queueNow(queued, { env, bar: cfg?.auto_apply_score, radius })) console.log(line);
  else console.log("  queued now: cannot be read");
}

if (process.argv[1]?.endsWith("latency.mjs")) main().catch((e) => { console.error(`latency: ${String(e?.message ?? e).slice(0, 120)}`); process.exit(1); });
