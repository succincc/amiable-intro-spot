/**
 * queuewatch.mjs: the queue watchdog (Workstream 24). For each of a
 * person's postings that is not sent and not finished, why it is not moving,
 * and which existing, validated mechanism moves it on (or that nothing may).
 * Read only: it changes nothing, never re-queues, never resends.
 *
 *   node forusers.mjs queuewatch.mjs          counts per class and lane
 *   QUEUEWATCH_WHY=<posting id> ...           that one posting's class
 *
 * Classes (progressOf):
 *   held_uncertain        Submit pressed or may have been: never resent
 *   stale_claim           in hand ("applying") past the 90-minute rule, not
 *                         pressed: the next apply round sets it back out
 *                         (apply.mjs, interrupted rule) — overdue when older
 *                         than 3 h (no round ran the rule)
 *   in_hand               in hand, inside the 90 minutes
 *   out_of_attempts       queued with 3 attempts: never claimed again
 *                         (claim_next_job attempts < 3); a person decides
 *   repeatedly_requeued   queued after 2 attempts (one more, then out)
 *   not_measured          not remote and no distance: waits on measure.yml
 *   outside_radius        farther than the person's radius: never claimed
 *   outside_window        posted before the freshness window, or undated
 *                         outside Workday: the lanes never read it
 *   employer_paused       its employer asked for a human check 3 times in
 *                         3 days and nothing was sent there in 24 h: the
 *                         applier passes it over (apply.mjs); it clears itself
 *   eligible_waiting      claimable now; "unprocessed" past 24 h
 *   resume_pending        claimable, no resume written for it yet (pretailor)
 *   ai_spent_overdue      parked while every free model was spent, past the
 *                         6-hour re-offer plus one round: the re-offer did
 *                         not run (apply.mjs, AI_SPENT_MARK)
 *   repeated_answer_failure  set out for an answer, and the same again after
 *                         a retry: the person's answer, or a defect
 *   needs_person          any other needs_help: stuck.mjs / unsent.mjs
 *
 * Lanes: per hiring system, the claimable postings and the oldest wait;
 * "starved" when some are claimable and the oldest has waited past 6 h.
 *
 * Prints counts, classes, lanes (hiring systems) and hours only: no employer,
 * no title, no person.
 */
import { pathToFileURL } from "node:url";
import { hideNames } from "./quiet.mjs";
import { FRESH_DAYS } from "./fresh.mjs";
import { allRows } from "./pages.mjs";
import { signInWithRetry } from "./signinretry.mjs";

const H = 3_600_000;
export const WATCH = Object.freeze({ staleMin: 90, staleOverdueH: 3, unprocessedH: 24, starvedH: 6, aiSpentH: 6, aiSpentGraceH: 2, pauseChecks: 3, pauseDays: 3 });
export const AI_SPENT = "every free model was at its limit";
const LANES = new Set(["workday", "greenhouse", "oracle", "successfactors", "ashby", "lever", "linkedin", "indeed", "ziprecruiter"]);
export const laneOf = (ats) => (ats ? (LANES.has(String(ats)) ? String(ats) : "other") : "none");
const t = (s) => (s ? Date.parse(s) : NaN);

/** Context for progressOf from the person's rows: employers paused by the human-check rule. Pure. */
export function contextOf(rows, { now = Date.now(), radius = 0, freshDays = FRESH_DAYS } = {}) {
  const checked = new Map();
  const sent = new Map();
  for (const r of rows) {
    const c = String(r.company ?? "").trim().toLowerCase();
    if (!c) continue;
    if (r.status === "needs_help" && r.help_reason === "captcha" && t(r.updated_at) >= now - WATCH.pauseDays * 24 * H) checked.set(c, (checked.get(c) ?? 0) + 1);
    if (r.status === "applied" && t(r.applied_at) >= now - 24 * H) sent.set(c, (sent.get(c) ?? 0) + 1);
  }
  return { now, radius, freshSince: now - freshDays * 24 * H, checked, sent };
}

/** Why one posting is not moving: { cls, recover }. Pure. */
export function progressOf(j, ctx) {
  const now = ctx.now;
  const r = String(j.help_reason ?? "");
  const note = String(j.last_error ?? "");
  if (j.send_hold || j.submitted_at || r === "unconfirmed" || r === "interrupted" || r === "submitting") return { cls: "held_uncertain", recover: "never resent (the person may reconsider it themselves)" };
  if (j.status === "applying") {
    const age = now - t(j.updated_at);
    if (age > WATCH.staleOverdueH * H) return { cls: "stale_claim", recover: "overdue: no apply round has run the 90-minute rule since" };
    if (age > WATCH.staleMin * 60_000) return { cls: "stale_claim", recover: "the next apply round's interrupted rule (apply.mjs)" };
    return { cls: "in_hand", recover: "the round holding it" };
  }
  if (j.status === "needs_help") {
    if (note.includes(AI_SPENT) && now - t(j.updated_at) > (WATCH.aiSpentH + WATCH.aiSpentGraceH) * H && Number(j.attempts ?? 0) < 3) return { cls: "ai_spent_overdue", recover: "overdue: the applier's six-hourly re-offer (AI_SPENT_MARK) has not run" };
    if (r === "incomplete" && /the same again after a retry/.test(note)) return { cls: "repeated_answer_failure", recover: "the person's answer, or a defect (unsent.mjs kinds)" };
    return { cls: "needs_person", recover: "stuck.mjs / unsent.mjs classes" };
  }
  if (j.status !== "queued") return { cls: "not_waiting", recover: "-" };
  const attempts = Number(j.attempts ?? 0);
  if (attempts >= 3) return { cls: "out_of_attempts", recover: "nothing claims it again (claim_next_job attempts < 3); a person decides" };
  if (j.remote !== true && j.distance_miles == null) return { cls: "not_measured", recover: "measure.yml (distance)" };
  if (ctx.radius > 0 && j.remote !== true && Number(j.distance_miles) > ctx.radius) return { cls: "outside_radius", recover: "never: outside the person's radius" };
  const posted = t(j.posted_at);
  if (Number.isFinite(posted) ? posted < ctx.freshSince : laneOf(j.ats) !== "workday") return { cls: "outside_window", recover: "never claimed: outside the lanes' freshness window" };
  const c = String(j.company ?? "").trim().toLowerCase();
  if (c && (ctx.checked.get(c) ?? 0) >= WATCH.pauseChecks && !((ctx.sent.get(c) ?? 0) > 0) && !j.reoffered_for) return { cls: "employer_paused", recover: "clears itself as the human checks age past 3 days" };
  if (attempts === 2) return { cls: "repeatedly_requeued", recover: "one more attempt, then out" };
  if (j.has_resume === false) return { cls: "resume_pending", recover: "pretailor (tailor.yml), hourly" };
  const waited = now - (Number.isFinite(t(j.updated_at)) ? t(j.updated_at) : t(j.found_at));
  return { cls: "eligible_waiting", recover: waited > WATCH.unprocessedH * H ? "unprocessed past 24 h: the lanes are not reaching it" : "the next apply round" };
}

/** Counts per class, per lane, and the starved lanes. Pure. */
export function summarize(rows, ctx) {
  const byClass = {};
  const lanes = {};
  for (const j of rows) {
    const p = progressOf(j, ctx);
    if (p.cls === "not_waiting") continue;
    const k = p.recover.startsWith("overdue") || p.recover.startsWith("unprocessed") ? `${p.cls} (overdue)` : p.cls;
    byClass[k] = (byClass[k] ?? 0) + 1;
    if (p.cls === "eligible_waiting" || p.cls === "resume_pending" || p.cls === "repeatedly_requeued") {
      const l = laneOf(j.ats);
      const w = (ctx.now - (Number.isFinite(t(j.updated_at)) ? t(j.updated_at) : t(j.found_at))) / H;
      const cur = lanes[l] ?? { claimable: 0, oldestH: 0 };
      lanes[l] = { claimable: cur.claimable + 1, oldestH: Math.max(cur.oldestH, Math.round(w * 10) / 10) };
    }
  }
  const starved = Object.entries(lanes).filter(([, v]) => v.claimable > 0 && v.oldestH > WATCH.starvedH).map(([l]) => l).sort();
  return { byClass, lanes, starved };
}

async function main() {
  const url = process.env.SUPABASE_URL;
  const key = process.env.SUPABASE_ANON_KEY;
  const session = await signInWithRetry({ url: `${url}/auth/v1/token?grant_type=password`, headers: { apikey: key, "Content-Type": "application/json" }, body: JSON.stringify({ email: process.env.APPLYPILOT_EMAIL, password: process.env.APPLYPILOT_PASSWORD }) });
  const headers = { apikey: key, Authorization: `Bearer ${session.access_token}`, ...(process.env.AP_ACT_AS ? { "x-act-as": process.env.AP_ACT_AS } : {}) };
  const db = async (path) => {
    const res = await fetch(`${url}/rest/v1/${path}`, { headers, signal: AbortSignal.timeout(60_000) });
    if (!res.ok) throw new Error(`DB ${res.status}`);
    return res.json();
  };
  const cols = "id,status,help_reason,ats,company,attempts,updated_at,found_at,posted_at,applied_at,distance_miles,remote,submitted_at,send_hold,reoffered_for";
  const sel = async (c) => allRows(db, `jobs?status=in.(queued,applying,needs_help)&select=${c}`).catch(async (e) => {
    // A database without one of the newer columns: the same read without it.
    if (!/DB 400/.test(String(e?.message))) throw e;
    return allRows(db, `jobs?status=in.(queued,applying,needs_help)&select=${c.replace(/,send_hold|,reoffered_for|,submitted_at/g, "")}`);
  });
  const rows = await sel(cols);
  hideNames(rows.map((r) => r.company).filter(Boolean)); // never printed; aliased should any line carry one
  // Notes only where they decide the class (parked postings), and which queued ones have no resume yet.
  const notes = new Map((await allRows(db, "jobs?status=eq.needs_help&help_reason=eq.incomplete&select=id,last_error")).map((r) => [r.id, r.last_error]));
  const noResume = new Set((await allRows(db, "jobs?status=eq.queued&tailored_resume=is.null&select=id")).map((r) => r.id));
  const recent = await allRows(db, `jobs?or=(status.eq.applied,and(status.eq.needs_help,help_reason.eq.captcha))&updated_at=gte.${encodeURIComponent(new Date(Date.now() - 3 * 24 * H).toISOString())}&select=status,help_reason,company,updated_at,applied_at`);
  const cfg = (await db("search_config?select=radius_miles&limit=1").catch(() => []))?.[0];
  const radiusSet = Number(process.env.RADIUS_MILES || 0) || Number(cfg?.radius_miles ?? 0);
  const ctx = contextOf(recent, { radius: radiusSet > 0 ? radiusSet + 3 : 0 });
  for (const r of rows) {
    if (notes.has(r.id)) r.last_error = notes.get(r.id);
    if (r.status === "queued") r.has_resume = !noResume.has(r.id);
  }
  const why = process.env.QUEUEWATCH_WHY;
  if (why) {
    const j = rows.find((r) => r.id === why);
    console.log(j ? `queuewatch: posting ${why}: ${progressOf(j, ctx).cls}: ${progressOf(j, ctx).recover} (lane ${laneOf(j.ats)})` : `queuewatch: posting ${why} is not waiting (sent, finished or not this person's)`);
    return;
  }
  const s = summarize(rows, ctx);
  console.log(`queuewatch: ${rows.length} posting(s) not sent and not finished; by class ${JSON.stringify(s.byClass)}`);
  console.log(`queuewatch: claimable by lane (count, oldest wait in hours) ${JSON.stringify(s.lanes)}; starved (claimable, oldest past ${WATCH.starvedH} h): ${s.starved.length ? s.starved.join(", ") : "none"}`);
  const overdue = Object.entries(s.byClass).filter(([k]) => k.endsWith("(overdue)")).reduce((a, [, v]) => a + v, 0);
  console.log(`queuewatch: overdue for an existing mechanism: ${overdue}. Read only: nothing was changed, re-queued or sent.`);
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  main().catch((e) => { console.error(`queuewatch: ${String(e?.message ?? e).slice(0, 160)}`); process.exit(1); });
}
