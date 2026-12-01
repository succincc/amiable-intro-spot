/**
 * watchdog.mjs: the queue watchdog (Workstream 24, fc/ops). For every
 * otherwise-eligible posting of a person (queued, in hand, or set out and
 * never sent), WHY it is not progressing, and per person in aggregate.
 * Report first: it reads, classifies and prints counts. It changes nothing
 * unless started with --apply, and then only through recovery paths the
 * applier already runs every round and that are already validated:
 *
 *   rule-evidence      ruleheld.mjs ruleEvidenceOffers (apply.mjs ruleEvidenceBack)
 *   wall-second-pass   apply.mjs wallSpentBack (WALL_SPENT, attempts 3 -> 2, once)
 *   left-in-hand       apply.mjs's round start: a claim left by a stopped run with
 *                      no press on record goes back (submitgate.mjs leftInHand)
 *   mail-wait          apply.mjs requeueAwaitingMail (30 minutes, attempts < 3)
 *   model-allowance    apply.mjs requeueStaleParked's six-hour model-allowance wait
 *
 * Each PATCH is the applier's own, with its guards (sentPerhaps, mayOfferAgain,
 * submitted_at is null, no receipt state). Never anything whose Submit was or
 * may have been pressed (begin_submit, send_hold, unconfirmed, interrupted):
 * those are reported, never moved. The workflows never pass --apply.
 *
 *   node forusers.mjs watchdog.mjs                    (report; counts only)
 *   WATCHDOG_SAVE=1 APPLY=true node forusers.mjs watchdog.mjs
 *                                                     (also keeps the per-person
 *                                                      summary in panel_summary)
 *   node forusers.mjs watchdog.mjs --apply            (by hand only: recovery)
 *
 * Reads, per person: the profile's switches, the search settings, the
 * eligible postings (paged by id; the columns below only, never the
 * description or a resume), today's sends, and one exact count. About eight
 * requests a person; the workflow's AP_DB_MAX_REQUESTS (dbuse.mjs) bounds it.
 * Prints counts, classes and kinds only: employers as employer-xxxxx, never a
 * title, a question's words, an answer or a person.
 */
import { pathToFileURL } from "node:url";
import path from "node:path";
import { hideNames } from "./quiet.mjs";
process.env.LANES_IMPORT_ONLY = "1";
process.env.CLAIMTRACE_IMPORT_ONLY = "1";
process.env.STUCK_IMPORT_ONLY = "1";
const { laneOf } = await import("./lanes.mjs");
const { FRESH_DAYS } = await import("./fresh.mjs");
const { ruleOf, sightingKind, ruleEvidenceOffers, isSeen } = await import("./ruleheld.mjs");
const { claimVerdict, lastAttempt } = await import("./claimtrace.mjs");
const { signInRested } = await import("./signinrest.mjs");
const { waitingClass } = await import("./stuck.mjs");
const { stopsOf, leftKind, machineStop } = await import("./answerpath.mjs");
const { questionKey } = await import("./normalize.mjs");
const { sentPerhaps, mayOfferAgain, mayRetryMail, leftInHand, PRESSING } = await import("./submitgate.mjs");

/** A claim older than this with no outcome is stale: apply.mjs's own threshold at the start of every round. */
export const STALE_CLAIM_MIN = 90;
/** apply.mjs requeueAwaitingMail: an emailed link or code is waited for this long. */
export const MAIL_WAIT_MIN = 30;
/** apply.mjs requeueStaleParked: a question that waited on the free model allowance waits this long. */
export const MODEL_WAIT_H = 6;
/** apply.mjs: the mark on a posting parked while every free model was at its limit. */
export const AI_SPENT_MARK = "[waiting on the free model allowance]";
/** apply.mjs WALL_SPENT: the notes of a pass that met a sign-in wall and was put back. */
export const WALL_SPENT = /^(Signed in at a wall|Signed in with the saved account|Account created for this portal)/;
/** A question key holding at least this many of a person's postings is a repeated answer-resolution failure. */
export const REPEAT_N = 3;
/** Hours without any claim before claimable postings count as starved. */
export const STARVED_H = 24;

/** The classes, in the order a posting is tested (the first that fits is its class). */
export const CLASSES = [
  "stale_claim",
  "in_hand",
  "held_may_be_sent",
  "wrongly_blocked",
  "cooldown_overdue",
  "cooldown_unwarranted",
  "cooldown_warranted",
  "requeue_loop",
  "answer_wait",
  "never_claimed",
  "claimable",
  "waiting_external",
];

/** What may recover a class's postings: an existing path's key, or who must act. */
export const RECOVERY = {
  "rule-evidence": "ruleEvidenceOffers (apply.mjs ruleEvidenceBack)",
  "wall-second-pass": "wallSpentBack (apply.mjs)",
  "left-in-hand": "a stopped run's claim with no press on record, offered again (apply.mjs round start, leftInHand)",
  "mail-wait": "requeueAwaitingMail (apply.mjs)",
  "model-allowance": "the six-hour model-allowance wait (apply.mjs requeueStaleParked)",
};

const H = 3_600_000;
const ts = (v) => { const t = Date.parse(v ?? ""); return Number.isFinite(t) ? t : null; };
const lc = (v) => String(v ?? "").toLowerCase().trim();

/**
 * The context the classes need, from a person's rows. rows: the eligible
 * postings; sent: today's pressed or sent postings ({ company, ats,
 * applied_at, submitted_at, apply_mode }); profile ({ autopilot }); config
 * ({ daily_cap, radius_miles }); env (HOLD_SYSTEMS, PER_EMPLOYER_DAILY). Pure.
 */
export function contextFor({ rows = [], sent = [], profile = {}, config = {}, now = Date.now(), env = {}, reofferColumn = true } = {}) {
  const since3 = now - 3 * 86_400_000;
  const since14 = now - 14 * 86_400_000;
  const caps = rows.filter((r) => r.help_reason === "captcha");
  const seen3 = new Map();
  for (const r of caps) {
    if ((ts(r.updated_at) ?? 0) < since3 || !isSeen(r)) continue;
    const k = lc(r.company);
    if (k) seen3.set(k, (seen3.get(k) ?? 0) + 1);
  }
  // As apply.mjs counts for ruleEvidenceBack: challenges seen on opened postings, by trimmed name, over two weeks.
  const seen14 = new Map();
  for (const r of caps) {
    if ((ts(r.updated_at) ?? now) < since14 || !isSeen(r)) continue;
    const k = String(r.company ?? "").trim();
    if (k) seen14.set(k, (seen14.get(k) ?? 0) + 1);
  }
  const sentToday = new Map();
  let pressedToday = 0;
  const day = new Date(now); day.setUTCHours(0, 0, 0, 0);
  for (const r of sent) {
    if (r.apply_mode === "by_hand") continue;
    const a = ts(r.applied_at), s = ts(r.submitted_at);
    if ((a ?? 0) >= day.getTime()) { const k = lc(r.company); if (k) sentToday.set(k, (sentToday.get(k) ?? 0) + 1); }
    if ((a ?? 0) >= day.getTime() || (s ?? 0) >= day.getTime()) pressedToday++;
  }
  const inHand = rows.filter((r) => r.status === "applying").length;
  const stoppedDay = new Map();
  for (const r of rows) {
    if (r.status !== "needs_help" || ruleOf(r) || (ts(r.updated_at) ?? 0) < now - 86_400_000 || !(Number(r.attempts ?? 0) > 0)) continue;
    const k = lc(r.company);
    if (k) stoppedDay.set(k, (stoppedDay.get(k) ?? 0) + 1);
  }
  // Activity: when a claim last happened, by lane (a posting tried, in hand, or pressed).
  const laneLast = new Map();
  let lastClaim = null;
  const touch = (ats, t) => {
    if (t == null) return;
    const l = laneOf(ats);
    if (!laneLast.has(l) || laneLast.get(l) < t) laneLast.set(l, t);
    if (lastClaim == null || lastClaim < t) lastClaim = t;
  };
  for (const r of rows) if (Number(r.attempts ?? 0) > 0 || r.status === "applying") touch(r.ats, ts(r.updated_at));
  for (const r of sent) touch(r.ats, ts(r.submitted_at) ?? ts(r.applied_at));
  const srSeen = caps.filter((r) => lc(r.ats) === "smartrecruiters" && sightingKind(r) === "seen").map((r) => ts(r.updated_at)).filter((t) => t != null);
  const radius = Number(config?.radius_miles ?? 0) > 0 ? Number(config.radius_miles) + 3 : 0;
  return {
    now,
    autopilot: profile?.autopilot === true,
    cap: Number(config?.daily_cap ?? 0) || 0,
    pressedToday,
    capReached: (Number(config?.daily_cap ?? 0) || 0) > 0 && pressedToday + inHand >= Number(config.daily_cap),
    radius,
    freshSince: now - FRESH_DAYS * 86_400_000,
    checked: seen3,
    seen14,
    sentToday,
    held: new Set(String(env.HOLD_SYSTEMS || "ashby,bamboohr,jazzhr").toLowerCase().split(",").map((x) => x.trim()).filter(Boolean)),
    perEmployer: Number(env.PER_EMPLOYER_DAILY || 10),
    exemptReoffered: true,
    laneLast,
    lastClaim,
    srLatestDays: srSeen.length ? Math.floor((now - Math.max(...srSeen)) / 86_400_000) : null,
    // Boards resting after two "signed-in account only" answers in three days, as apply.mjs reads them (signinrest.mjs).
    signinRested: signInRested(rows, { now }),
    // Employers one of whose postings an attempt stopped within a day (not a rule's set-out, never a press).
    stoppedDay,
    // Whether the database has jobs.reoffered_for (fc-thru): without it, as apply.mjs, no wall-second-pass and no reoffer marks.
    reofferColumn: reofferColumn !== false,
  };
}

/** Whether a posting's record says Submit was or may have been pressed: never moved by anything here. Pure. */
export function pastBeginSubmit(j) {
  const r = String(j?.help_reason ?? "");
  return Boolean(j?.submitted_at || j?.send_hold || j?.applied_at || j?.confirm_state || j?.confirmed_at || r === PRESSING || r === "unconfirmed" || r === "interrupted");
}

/**
 * One posting's class: { cls, sub, recover } where recover is an existing
 * path's key (RECOVERY), or "person", "never", "next round", "none". The
 * first class that fits, in CLASSES order. Pure.
 */
export function postingClass(j, ctx) {
  const now = ctx.now ?? Date.now();
  const r = String(j?.help_reason ?? "");
  const n = String(j?.last_error ?? "");
  const age = (now - (ts(j?.updated_at) ?? now)) / 60_000;
  const out = (cls, sub, recover = "none") => ({ cls, sub, recover });

  if (j?.status === "applying") {
    if (age < STALE_CLAIM_MIN) return out("in_hand", "claimed by a running round", "next round");
    // Never moved here once a press or a hold is on record: the applier's own round start sets it out as sent and unconfirmed.
    if (j.submitted_at || r === PRESSING || j.send_hold || j.confirm_state || j.confirmed_at) return out("stale_claim", "claimed, no outcome; Submit pressed (never resent)", "never");
    return out("stale_claim", "claimed, no outcome; no press on record", "left-in-hand");
  }
  if (pastBeginSubmit(j)) return out("held_may_be_sent", r === "interrupted" ? "a run stopped mid-application" : "Submit was or may have been pressed", "never");

  if (j?.status === "needs_help") {
    const rule = ruleOf(j);
    if (rule === "employer-wide") {
      const offer = ruleEvidenceOffers([j], ctx.seen14, { sentPerhaps, mayOfferAgain, reofferColumn: ctx.reofferColumn !== false }).length > 0;
      if (offer) return out("wrongly_blocked", "employer-wide rule, fewer than two challenges seen on opened postings", "rule-evidence");
      if (j.reoffered_for === "rule-evidence") return out("wrongly_blocked", "employer-wide rule, evidence gone, already offered once", "none");
      return out("cooldown_warranted", "employer-wide rule on two or more challenges seen", "none");
    }
    if (rule === "system-wide" || rule === "system-wide probe hold") {
      if (ctx.srLatestDays == null || ctx.srLatestDays > 7) return out("cooldown_unwarranted", "system-wide rule, its evidence older than a week (the next round opens one as a probe)", "next round");
      return out("cooldown_warranted", "system-wide rule, a challenge seen within the week", "none");
    }
    if (rule === "handed over at Submit") return out("waiting_external", "handed over at Submit (the owner's setting)", "person");
    if (r === "email_verification") {
      if (Number(j.attempts ?? 0) >= 3) return out("requeue_loop", "emailed code: 3 attempts spent", "none");
      if (age >= MAIL_WAIT_MIN && mayRetryMail(j)) return out("cooldown_overdue", `emailed code: waited over ${MAIL_WAIT_MIN} minutes`, "mail-wait");
      return out("cooldown_warranted", "emailed code: within its wait", "next round");
    }
    if (r === "incomplete" && n.includes(AI_SPENT_MARK)) {
      if (age >= MODEL_WAIT_H * 60 && !sentPerhaps(j) && mayOfferAgain(j)) return out("cooldown_overdue", `model allowance: waited over ${MODEL_WAIT_H} hours`, "model-allowance");
      return out("cooldown_warranted", "model allowance: within its wait", "next round");
    }
    if (/the same again after a retry/.test(n)) return out("requeue_loop", r === "incomplete" ? "the same questions after a retry" : `the same stop after a retry (${r || "none"})`, r === "incomplete" ? "person" : "none");
    if (r === "incomplete") return out("answer_wait", "a required question has no answer on file", "person");
    const w = waitingClass(j);
    const rec = w.recover === "not to be resent" ? "never" : w.recover === "this program" ? "none" : "person";
    return out("waiting_external", w.group, rec);
  }

  // Queued: the claim's own rules, in its order (claimtrace.mjs claimVerdict).
  const v = claimVerdict(j, ctx);
  if (v === "tried 3 times (attempts)") {
    // As apply.mjs wallSpentBack: only where the database can mark it offered once (jobs.reoffered_for).
    if (WALL_SPENT.test(n) && ctx.reofferColumn !== false && j.reoffered_for !== "wall-second-pass" && !sentPerhaps(j) && mayOfferAgain(j)) return out("requeue_loop", "attempts spent on a sign-in wall", "wall-second-pass");
    return out("requeue_loop", `3 attempts spent (${lastAttempt(j)})`, "none");
  }
  if (v.startsWith("employer resting")) return out("cooldown_warranted", /signed-in account/.test(v) ? "employer resting: its board twice took applications only from a signed-in account" : "employer resting: three challenges seen in three days", "next round");
  if (v !== "claimable") return out("never_claimed", `claim rule: ${v}`, v.startsWith("no distance") ? "next round" : "none");
  if (Number(j.attempts ?? 0) > 0 && /^requeued/.test(lastAttempt(j))) return out("requeue_loop", `requeued ${Number(j.attempts)} time(s): ${lastAttempt(j).replace(/^requeued:? ?/, "")}`, "next round");
  // Claimable by the rules: is anything claiming?
  if (!ctx.autopilot) return out("never_claimed", "autopilot off (the person's switch)", "person");
  if (ctx.capReached) return out("never_claimed", "the day's cap reached", "next round");
  const queuedFor = (now - (ts(j.found_at) ?? ts(j.updated_at) ?? now)) / H;
  if (ctx.lastClaim == null || now - ctx.lastClaim > STARVED_H * H) return out("never_claimed", `no claim for this person in ${STARVED_H} hours (rounds not running or held)`, "none");
  const lane = laneOf(j.ats);
  const laneAt = ctx.laneLast?.get(lane) ?? null;
  if (queuedFor > 6 && (laneAt == null || now - laneAt > STARVED_H * H)) return out("never_claimed", `lane starved: nothing claimed in the ${lane} lane in ${STARVED_H} hours while other lanes claimed`, "none");
  // fc-thru3: an employer one of whose postings stopped within a day is taken one posting a round
  // (apply.mjs: one application per employer at a time; an employer whose form stopped one is not taken again that run).
  if (Number(j.attempts ?? 0) === 0 && queuedFor > 48 && (ctx.stoppedDay?.get(lc(j.company)) ?? 0) > 0) return out("never_claimed", "one at a time: its employer's postings stop each round (one is tried a round)", "next round");
  if (Number(j.attempts ?? 0) === 0 && queuedFor > 48) return out("never_claimed", "queue order: claimable for over 48 hours, others taken first", "next round");
  return out("claimable", "waiting for the next round", "next round");
}

/**
 * Parked postings' questions that come back: per question key, how many of
 * the person's postings stop on it. Keys holding REPEAT_N or more are
 * repeated answer-resolution failures, reported by kind (leftKind) only. Pure.
 */
export function answerLoops(rows, n = REPEAT_N) {
  const byKey = new Map();
  for (const j of rows ?? []) {
    if (j?.status !== "needs_help" || j?.help_reason !== "incomplete") continue;
    const seenHere = new Set();
    for (const s of stopsOf(j.last_error)) {
      const item = machineStop(s.item);
      let k;
      try { k = questionKey(item, String(j.company ?? "")); } catch { k = item.toLowerCase(); }
      if (!k || seenHere.has(k)) continue;
      seenHere.add(k);
      const e = byKey.get(k) ?? { postings: 0, kind: leftKind(item, String(j.company ?? ""), s.cut) };
      e.postings++;
      byKey.set(k, e);
    }
  }
  const loops = [...byKey.values()].filter((e) => e.postings >= n).sort((a, b) => b.postings - a.postings);
  const byKind = {};
  for (const e of loops) { byKind[e.kind] ??= { questions: 0, postings: 0 }; byKind[e.kind].questions++; byKind[e.kind].postings += e.postings; }
  return { questions: loops.length, stops: loops.reduce((a, e) => a + e.postings, 0), byKind, top: loops.slice(0, 10).map((e) => ({ kind: e.kind, postings: e.postings })) };
}

/** The headline for one person: the largest class that is not progressing, with its count. Pure. */
export function headline(byClass, total) {
  const stalled = Object.entries(byClass).filter(([c]) => c !== "claimable" && c !== "in_hand").sort((a, b) => b[1] - a[1]);
  if (!total) return "nothing eligible waiting";
  if (!stalled.length) return "every eligible posting is claimable or in hand";
  return `${stalled[0][0]}: ${stalled[0][1]} of ${total}`;
}

/**
 * One person's watchdog summary, small enough for panel_summary (well under
 * its 64 KB): counts by class and by class/sub, what each existing path
 * would recover now, the answer loops by kind, and the ids each path would
 * take (kept out of the saved body). Pure.
 */
export function summarize(rows, ctx, extra = {}) {
  const byClass = {}, bySub = {}, recoverable = {}, ids = {}, byLane = {};
  for (const j of rows ?? []) {
    const c = postingClass(j, ctx);
    byClass[c.cls] = (byClass[c.cls] ?? 0) + 1;
    const k = `${c.cls} | ${c.sub}`;
    bySub[k] = (bySub[k] ?? 0) + 1;
    if (RECOVERY[c.recover]) { recoverable[c.recover] = (recoverable[c.recover] ?? 0) + 1; (ids[c.recover] ??= []).push(j.id); }
    if (c.cls === "never_claimed" || c.cls === "claimable") { const l = laneOf(j.ats); byLane[l] ??= {}; byLane[l][c.cls] = (byLane[l][c.cls] ?? 0) + 1; }
  }
  const total = (rows ?? []).length;
  return {
    v: 1,
    as_of: new Date(ctx.now ?? Date.now()).toISOString(),
    source: "production measurement",
    eligible: total,
    headline: headline(byClass, total),
    switches: { autopilot: ctx.autopilot, cap: ctx.cap, pressed_today: ctx.pressedToday, cap_reached: ctx.capReached, hours_since_last_claim: ctx.lastClaim == null ? null : Math.round((ctx.now - ctx.lastClaim) / H) },
    by_class: byClass,
    by_reason: Object.fromEntries(Object.entries(bySub).sort((a, b) => b[1] - a[1]).slice(0, 30)),
    by_lane: byLane,
    recoverable_now: recoverable,
    answer_loops: answerLoops(rows),
    ...extra,
    ids,
  };
}

/** The body kept in panel_summary: everything but the ids. Pure. */
export function savedPart(s) {
  const { ids: _ids, ...rest } = s;
  return rest;
}

/** The panel_summary body with this part merged in, the other parts kept as they were. Pure. */
export const mergedBody = (prev, key, part) => ({ ...(prev && typeof prev === "object" && !Array.isArray(prev) ? prev : {}), [key]: part });

/**
 * The PATCHes the applier's own paths would make for the ids a summary
 * marked, each with the applier's own filter: [{ path, body, n }]. Never an
 * id whose record shows a press. Pure (now passed in).
 */
export function recoveryPatches(ids, { now = new Date().toISOString(), staleBefore, reofferColumn = true } = {}) {
  const out = [];
  const chunks = (list) => { const c = []; for (let i = 0; i < list.length; i += 50) c.push(list.slice(i, i + 50)); return c; };
  const guard = "&submitted_at=is.null&send_hold=is.null&applied_at=is.null&confirm_state=is.null";
  const mark = (key) => (reofferColumn ? { reoffered_for: key, reoffered_at: now } : {});
  for (const part of chunks(ids["rule-evidence"] ?? [])) out.push({ key: "rule-evidence", path: `jobs?id=in.(${part.join(",")})&status=eq.needs_help&help_reason=eq.captcha${guard}`, body: { status: "queued", help_reason: null, last_error: null, attempts: 0, updated_at: now, ...mark("rule-evidence") }, n: part.length });
  for (const part of chunks(reofferColumn ? ids["wall-second-pass"] ?? [] : [])) out.push({ key: "wall-second-pass", path: `jobs?id=in.(${part.join(",")})&status=eq.queued&attempts=gte.3${guard}`, body: { attempts: 2, reoffered_for: "wall-second-pass", reoffered_at: now, updated_at: now }, n: part.length });
  for (const part of chunks(ids["left-in-hand"] ?? [])) out.push({ key: "left-in-hand", path: `jobs?id=in.(${part.join(",")})&status=eq.applying&updated_at=lt.${encodeURIComponent(staleBefore)}&submitted_at=is.null&send_hold=is.null&confirm_state=is.null&confirmed_at=is.null&or=(help_reason.is.null,help_reason.neq.${PRESSING})`, body: { ...leftInHand({}, { markKept: true }), updated_at: now }, n: part.length });
  for (const part of chunks(ids["mail-wait"] ?? [])) out.push({ key: "mail-wait", path: `jobs?id=in.(${part.join(",")})&status=eq.needs_help&help_reason=eq.email_verification&attempts=lt.3${guard}`, body: { status: "queued", help_reason: null, updated_at: now }, n: part.length });
  for (const part of chunks(ids["model-allowance"] ?? [])) out.push({ key: "model-allowance", path: `jobs?id=in.(${part.join(",")})&status=eq.needs_help&help_reason=eq.incomplete${guard}`, body: { status: "queued", help_reason: null, updated_at: now }, n: part.length });
  return out;
}

const sorted = (o, n = 30) => Object.fromEntries(Object.entries(o ?? {}).sort((a, b) => b[1] - a[1]).slice(0, n));

/** The log lines for one person's summary: counts, classes and kinds only. Pure. */
export function reportLines(s) {
  const out = [];
  out.push(`watchdog: ${s.eligible} eligible posting(s) not sent; ${s.headline}`);
  out.push(`  switches: autopilot ${s.switches.autopilot ? "on" : "off"}; cap ${s.switches.cap}, pressed today ${s.switches.pressed_today}${s.switches.cap_reached ? " (reached)" : ""}; hours since the last claim ${s.switches.hours_since_last_claim ?? "none on record"}`);
  out.push(`  by class: ${JSON.stringify(sorted(s.by_class))}`);
  for (const [k, n] of Object.entries(s.by_reason)) out.push(`    ${String(n).padStart(4)} ${k}`);
  if (Object.keys(s.by_lane).length) out.push(`  claimable or never claimed, by lane: ${JSON.stringify(s.by_lane)}`);
  out.push(`  recoverable now by an existing path: ${JSON.stringify(s.recoverable_now)}`);
  const a = s.answer_loops;
  out.push(`  repeated answer-resolution failures (a question holding ${REPEAT_N} or more postings): ${a.questions} question(s) over ${a.stops} stop(s); by kind ${JSON.stringify(a.byKind)}`);
  if (s.resume_pending != null) out.push(`  queued without a tailored resume (applied with the person's own resume until one is written): ${s.resume_pending}`);
  return out;
}

async function main() {
  const env = process.env;
  const APPLY_RECOVERY = process.argv.includes("--apply");
  const SAVE = env.WATCHDOG_SAVE === "1" && env.APPLY === "true";
  const { SUPABASE_URL, SUPABASE_ANON_KEY: ANON } = env;
  const ACT_AS = env.AP_ACT_AS ? { "x-act-as": env.AP_ACT_AS } : {};
  const sign = await fetch(`${SUPABASE_URL}/auth/v1/token?grant_type=password`, { method: "POST", headers: { apikey: ANON, "Content-Type": "application/json" }, body: JSON.stringify({ email: env.APPLYPILOT_EMAIL, password: env.APPLYPILOT_PASSWORD }) });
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
    return r.ok ? Number(String(r.headers.get("content-range") ?? "").split("/")[1]) : null;
  };
  // Keyset pages by id: a page of 1,000 at most, ten pages at most.
  let capped = false;
  const pages = async (q, max = Math.max(1, Math.min(20, Number(env.WATCHDOG_MAX_PAGES || 10)))) => {
    const rows = [];
    let after = null;
    for (let i = 0; i < max; i++) {
      const page = (await db(`${q}${after ? `&id=gt.${after}` : ""}&order=id.asc&limit=1000`)) ?? [];
      rows.push(...page);
      if (page.length < 1000) { capped = false; break; }
      after = page[page.length - 1].id;
      capped = true;
    }
    return rows;
  };
  const now = Date.now();
  const [profile] = (await db("profile?id=eq.1&select=autopilot,tailor_resumes").catch(() => db("profile?id=eq.1&select=autopilot").catch(() => []))) ?? [];
  const [config] = (await db("search_config?id=eq.1&select=daily_cap,radius_miles").catch(() => [])) ?? [];
  const base = "id,ats,company,status,help_reason,last_error,attempts,remote,distance_miles,posted_at,found_at,updated_at,applied_at,confirm_state";
  const where = "jobs?status=in.(queued,applying,needs_help)&applied_at=is.null";
  // submitted_at, send_hold and reoffered_for where the database has them (migrations 20261129090000, 20261129171000, fc-thru).
  // Only a column the database does not have (400) moves to a narrower read; any other failure ends the run.
  const narrower = (next) => (e) => { if (/DB 400/.test(String(e?.message))) return next(); throw e; };
  let cols = "full";
  const rows = (await pages(`${where}&select=${base},submitted_at,send_hold,reoffered_for`)
    .catch(narrower(() => { cols = "no reoffer column"; return pages(`${where}&select=${base},submitted_at,send_hold`); }))
    .catch(narrower(() => { cols = "no press columns"; return pages(`${where}&select=${base}`); })))
    .filter((r) => r.help_reason !== "apply_yourself");
  hideNames(rows.map((r) => r.company).filter(Boolean));
  const day = new Date(now); day.setUTCHours(0, 0, 0, 0);
  const d = encodeURIComponent(day.toISOString());
  const sent = (await db(`jobs?or=(applied_at.gte.${d},submitted_at.gte.${d})&select=company,ats,applied_at,submitted_at,apply_mode&limit=1000`).catch(() => db(`jobs?applied_at=gte.${d}&select=company,ats,applied_at&limit=1000`).catch(() => []))) ?? [];
  const ctx = contextFor({ rows, sent, profile, config, now, env, reofferColumn: cols === "full" });
  const resumePending = profile?.tailor_resumes === true ? await count("jobs?status=eq.queued&tailored_resume=is.null&select=id").catch(() => null) : null;
  const s = summarize(rows, ctx, { resume_pending: resumePending });
  for (const l of reportLines(s)) console.log(l);
  console.log(`  rows read: ${rows.length} eligible (${cols}${capped ? "; the page limit was reached: the rest not read this time, WATCHDOG_MAX_PAGES raises it" : ""}), ${sent.length} pressed or sent today`);

  if (APPLY_RECOVERY && cols === "no press columns") {
    console.log("  recovery refused: this database does not say whether Submit was pressed (jobs.submitted_at, send_hold); nothing moved");
  } else if (APPLY_RECOVERY) {
    // By hand only. The applier's own PATCHes, each with its own filter; the database refuses a pressed one in any case.
    const patches = recoveryPatches(s.ids, { staleBefore: new Date(now - STALE_CLAIM_MIN * 60_000).toISOString(), reofferColumn: cols === "full" });
    const done = {}, refused = {};
    for (const p of patches) {
      const back = await db(p.path, { method: "PATCH", headers: { Prefer: "return=representation" }, body: JSON.stringify(p.body) }).catch((e) => { refused[p.key] = `${String(e?.message ?? "error").slice(0, 12)}`; return null; });
      done[p.key] = (done[p.key] ?? 0) + (Array.isArray(back) ? back.length : 0);
    }
    console.log(`  recovery (--apply), through the existing paths only: ${JSON.stringify(done)}${Object.keys(refused).length ? `; refused by the database: ${JSON.stringify(refused)}` : ""}`);
  } else {
    console.log("  recovery: report only (--apply not given)");
  }

  let saved = "summary not kept (WATCHDOG_SAVE=1 with APPLY=true keeps it)";
  if (SAVE) {
    try {
      const [prev] = (await db("panel_summary?select=body")) ?? [];
      const ok = await db("rpc/save_panel_summary", { method: "POST", body: JSON.stringify({ p_body: mergedBody(prev?.body, "watchdog", savedPart(s)) }) });
      saved = ok === true ? "summary kept (panel_summary.body.watchdog)" : "summary not kept (refused)";
    } catch (e) {
      saved = /DB 404/.test(String(e?.message)) ? "summary not kept (panel_summary not on this database: migration 20261204101000)" : "summary not kept (the database refused)";
    }
  }
  console.log(`  ${saved}`);
}

const isMain = (() => { try { return import.meta.url === pathToFileURL(path.resolve(process.argv[1] ?? "")).href; } catch { return false; } })();
if (isMain && process.env.WATCHDOG_IMPORT_ONLY !== "1") main().catch((e) => { console.error(`watchdog: ${String(e?.message ?? e).slice(0, 120)}`); process.exit(1); });
