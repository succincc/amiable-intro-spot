// Why each queued posting is or is not taken by the next timed round, by
// the claim's own rules in the order apply.mjs asks them (the radius, the
// freshness rule, attempts, the employer resting after human checks, the
// held systems and own sites, the per-employer day), and for the ones that
// would be taken, what became of their last attempts. Counts and kinds only:
// employers as employer-xxxxx, never a title.
//
//   node forusers.mjs claimtrace.mjs
//
// Read only. Built for the throughput review of 1 Dec: "about forty postings
// are ready, and rounds do not send them".
import { pathToFileURL } from "node:url";
import path from "node:path";
import { aliasFor, hideNames } from "./quiet.mjs";
process.env.LANES_IMPORT_ONLY = "1";
const { laneOf } = await import("./lanes.mjs");
const { FRESH_DAYS } = await import("./fresh.mjs");
const { ruleOf, sightingKind, employerChecks, auditClass, ruleHeld, ruleEvidenceOffers, isSeen } = await import("./ruleheld.mjs");
const { heldByRest } = await import("./signinrest.mjs");

const WALL = /^Signed in at a wall|^Signed in with the saved account|^Account created for this portal|^The page was still being drawn/;

/** An employer as the logs write it (quiet.mjs): a short keyed hash, never the name. */
export const employerTag = (name) => aliasFor(name);

/**
 * The first rule of the claim that passes a queued posting over, or
 * "claimable". ctx: { radius, freshSince (ms), checked: Map(company -> n),
 * sentToday: Map(company -> n), held: Set(systems), perEmployer }. Pure.
 */
export function claimVerdict(j, ctx) {
  const ats = String(j?.ats ?? "").toLowerCase();
  const co = String(j?.company ?? "").toLowerCase().trim();
  if (j?.submitted_at) return "Submit pressed on record";
  if (Number(j?.attempts ?? 0) >= 3) return "tried 3 times (attempts)";
  if (ctx.radius > 0 && j?.remote !== true && !(j?.distance_miles != null && Number(j.distance_miles) <= ctx.radius)) {
    return j?.distance_miles == null ? "no distance measured (and not remote)" : "beyond the radius";
  }
  const posted = Date.parse(j?.posted_at ?? "");
  if (ats === "workday" ? Number.isFinite(posted) && posted < ctx.freshSince : !(Number.isFinite(posted) && posted >= ctx.freshSince)) return "outside the freshness rule";
  if ((ctx.checked.get(co) ?? 0) >= 3 && !((ctx.sentToday.get(co) ?? 0) > 0) && !(ctx.exemptReoffered && j?.reoffered_for)) return "employer resting: three human checks in three days";
  // fc-thru3: as apply.mjs's claim, a board resting after two "signed-in account only" answers (signinrest.mjs).
  if (ctx.signinRested?.size && heldByRest(ctx.exemptReoffered ? j : { ...j, reoffered_for: null }, ctx.signinRested, ctx.sentToday.get(co) ?? 0)) return "employer resting: its board twice took applications only from a signed-in account (three days)";
  if (!ats || ats === "none") return "held: own site or unknown system";
  if (ctx.held.has(ats)) return "held: hiring system held by name";
  if ((ctx.sentToday.get(co) ?? 0) >= ctx.perEmployer) return "employer at its day's limit";
  return "claimable";
}

/** What the last attempt of a claimable posting ended as, by kind. Pure. */
export function lastAttempt(j) {
  const n = String(j?.last_error ?? "");
  if (!n) return Number(j?.attempts ?? 0) ? "tried, nothing on record" : "never tried";
  if (WALL.test(n)) return "requeued after signing in at a wall";
  if (/the same again after a retry/.test(n)) return "marked: the same stop after a retry";
  if (/still being drawn/i.test(n)) return "requeued: page still drawn";
  return "other note";
}

async function main() {
  const SUPABASE_URL = process.env.SUPABASE_URL;
  const ANON_KEY = process.env.SUPABASE_ANON_KEY;
  const ACT_AS = process.env.AP_ACT_AS ? { "x-act-as": process.env.AP_ACT_AS } : {};
  const sign = await fetch(`${SUPABASE_URL}/auth/v1/token?grant_type=password`, {
    method: "POST",
    headers: { apikey: ANON_KEY, ...ACT_AS, "Content-Type": "application/json" },
    body: JSON.stringify({ email: process.env.APPLYPILOT_EMAIL, password: process.env.APPLYPILOT_PASSWORD }),
  });
  if (!sign.ok) throw new Error(`Sign-in failed ${sign.status}`);
  const headers = { apikey: ANON_KEY, ...ACT_AS, Authorization: `Bearer ${(await sign.json()).access_token}` };
  const get = async (q, max = 20000) => {
    const rows = [];
    for (let from = 0; from < max; from += 1000) {
      const res = await fetch(`${SUPABASE_URL}/rest/v1/${q}&offset=${from}&limit=1000`, { headers });
      if (!res.ok) throw new Error(`DB ${res.status}`);
      const page = await res.json();
      rows.push(...page);
      if (page.length < 1000) break;
    }
    return rows;
  };
  const base = "id,ats,company,remote,distance_miles,posted_at,score,attempts,last_error,help_reason,updated_at";
  const queued = await get(`jobs?status=eq.queued&select=${base},submitted_at,reoffered_for&order=id.asc`).catch(() => get(`jobs?status=eq.queued&select=${base}&order=id.asc`));
  hideNames(queued.map((r) => r.company).filter(Boolean));
  const [cfg] = (await get("search_config?id=eq.1&select=radius_miles", 1000).catch(() => [])) ?? [];
  const radius = Number(cfg?.radius_miles ?? 0) > 0 ? Number(cfg.radius_miles) + 3 : 0;
  const since3 = new Date(Date.now() - 3 * 86_400_000).toISOString().slice(0, 19) + "Z";
  const checkedRows = await get(`jobs?help_reason=eq.captcha&updated_at=gte.%22${since3}%22&select=company,help_reason,last_error`, 2000).catch(() => []);
  // As the claim on this branch counts (apply.mjs, ruleheld.mjs isSeen): challenges seen on opened postings only; main counted every row.
  const checked = new Map();
  const checkedMain = new Map();
  for (const r of checkedRows) {
    const k = String(r.company ?? "").toLowerCase().trim();
    if (!k) continue;
    checkedMain.set(k, (checkedMain.get(k) ?? 0) + 1);
    if (isSeen(r)) checked.set(k, (checked.get(k) ?? 0) + 1);
  }
  const today = new Date(); today.setUTCHours(0, 0, 0, 0);
  const sentRows = await get(`jobs?applied_at=gte.${encodeURIComponent(today.toISOString())}&select=company`, 2000).catch(() => []);
  const sentToday = new Map();
  for (const r of sentRows) { const k = String(r.company ?? "").toLowerCase().trim(); if (k) sentToday.set(k, (sentToday.get(k) ?? 0) + 1); }
  const held = new Set(String(process.env.HOLD_SYSTEMS || "ashby,bamboohr,jazzhr").toLowerCase().split(",").map((x) => x.trim()).filter(Boolean));
  const ctx = { radius, freshSince: Date.now() - FRESH_DAYS * 86_400_000, checked, sentToday, held, perEmployer: Number(process.env.PER_EMPLOYER_DAILY || 10), exemptReoffered: true };
  const by = {};
  const lastOf = {};
  const attemptsOf = {};
  const resting = new Map();
  let reoffered = 0;
  for (const j of queued) {
    const v = claimVerdict(j, ctx);
    const sys = `${laneOf(j.ats)} lane / ${j.ats || "none"}`;
    by[sys] ??= {};
    by[sys][v] = (by[sys][v] ?? 0) + 1;
    if (v === "claimable") {
      const l = lastAttempt(j);
      lastOf[`${j.ats || "none"}: ${l}`] = (lastOf[`${j.ats || "none"}: ${l}`] ?? 0) + 1;
      attemptsOf[j.attempts ?? 0] = (attemptsOf[j.attempts ?? 0] ?? 0) + 1;
    }
    if (v.startsWith("employer resting")) {
      const t = employerTag(j.company);
      resting.set(t, (resting.get(t) ?? 0) + 1);
      if (j.reoffered_for) reoffered++;
    }
  }
  console.log(`queued now: ${queued.length}; radius as the claim reads it ${radius || "none"} mi`);
  for (const [sys, v] of Object.entries(by).sort((a, b) => Object.values(b[1]).reduce((x, y) => x + y, 0) - Object.values(a[1]).reduce((x, y) => x + y, 0))) console.log(`  ${sys}: ${JSON.stringify(v)}`);
  console.log(`  claimable, what their last attempt was: ${JSON.stringify(lastOf)}; their attempts so far: ${JSON.stringify(attemptsOf)}`);
  console.log(`  passed over as the employer rests after human checks: ${[...resting.values()].reduce((a, b) => a + b, 0)} at ${resting.size} employer(s) ${JSON.stringify([...resting.entries()].slice(0, 12))}; of them offered once for a fix (reoffered_for) ${reoffered}`);
  console.log(`  employers resting (three or more in three days): as this branch counts, challenges seen ${[...checked.values()].filter((n) => n >= 3).length}; as main counted, every captcha row ${[...checkedMain.values()].filter((n) => n >= 3).length}; captcha rows in three days ${checkedRows.length}`);

  // The postings set out unopened by an employer- or system-wide rule, one by one, in the owner's five classes (ruleheld.mjs).
  const caps = await get("jobs?help_reason=eq.captcha&select=id,company,ats,status,help_reason,last_error,updated_at,applied_at,confirm_state&order=id.asc", 5000).catch(() => []);
  hideNames(caps.map((r) => r.company).filter(Boolean));
  const since14 = Date.now() - 14 * 86_400_000;
  const checks14 = employerChecks(caps.filter((r) => Date.parse(r.updated_at ?? "") >= since14));
  const srSeen = caps.filter((r) => String(r.ats ?? "").toLowerCase() === "smartrecruiters" && sightingKind(r) === "seen");
  let srLatest = null;
  if (srSeen.length) {
    const ev = await get(`job_events?kind=eq.waiting&job_id=in.(${srSeen.slice(0, 80).map((r) => r.id).join(",")})&select=at&order=at.desc`, 1000).catch(() => []);
    const t = ev.map((e) => Date.parse(e.at)).filter(Number.isFinite);
    srLatest = t.length ? Math.max(...t) : null;
  }
  const srDays = srLatest ? Math.round((Date.now() - srLatest) / 86_400_000) : null;
  const ctxA = { checks14, systemEvidence: { smartrecruiters: { seen: srSeen.length, latestDays: srDays } } };
  const set = caps.filter((r) => r.status === "needs_help" && ruleOf(r) && !r.applied_at);
  const byClass = {};
  const byRule = {};
  const byEmployer = new Map();
  let back = 0;
  for (const r of set) {
    const c = auditClass(r, ctxA);
    const rule = ruleOf(r);
    const k = `(${c.cls}) ${rule} / ${r.ats || "none"}`;
    byClass[k] = (byClass[k] ?? 0) + 1;
    byRule[rule] = (byRule[rule] ?? 0) + 1;
    if (rule === "employer-wide") {
      const co = String(r.company ?? "").toLowerCase().trim();
      const e = checks14.get(co) ?? { all: 0, sightings: 0, seen: 0 };
      const t = employerTag(r.company);
      const x = byEmployer.get(t) ?? { setOut: 0, sightings14: e.sightings, seen14: e.seen, onRecord14: e.all, ats: r.ats || "none" };
      x.setOut++;
      byEmployer.set(t, x);
      if (e.sightings < 2 && !r.confirm_state) back++;
    }
  }
  const kinds = {};
  for (const r of caps.filter((x) => x.status === "needs_help")) { const k = `${sightingKind(r)} / ${r.ats || "none"}`; kinds[k] = (kinds[k] ?? 0) + 1; }
  console.log(`set out unopened by a rule: ${set.length}; by rule ${JSON.stringify(byRule)}`);
  console.log(`  in the owner's classes (a seen on the posting, b explicit system-wide with evidence, c generalised without enough evidence, d not a check, e another route): ${JSON.stringify(Object.fromEntries(Object.entries(byClass).sort((a, b) => b[1] - a[1])))}`);
  console.log(`  SmartRecruiters evidence: checks met on opened postings ${srSeen.length}, the latest ${srDays == null ? "not dated by the event log" : `${srDays} day(s) ago`}; the rule sets out while that is within 7 days, then opens one posting as a probe`);
  console.log(`  every captcha row now waiting, by what it is: ${JSON.stringify(kinds)}`);
  {
    // apx/ats: the evidence behind each SmartRecruiters posting not sent (srevidence.mjs; report only).
    const { evidenceReport } = await import("./srevidence.mjs");
    const sr = (r) => String(r.ats ?? "").toLowerCase() === "smartrecruiters";
    const rows = [...queued.filter(sr).map((r) => ({ ...r, status: "queued" })), ...caps.filter((r) => sr(r) && r.status === "needs_help" && !r.applied_at)];
    const rep = evidenceReport(rows, caps, { tag: employerTag });
    console.log(`  SmartRecruiters postings not sent, by the evidence on each (seen on this posting; employer resting: 3+ seen in 3 days; seen at its employer in 14 days; set out by the system rule; none): ${JSON.stringify(rep.byClass)}`);
    console.log(`  SmartRecruiters employers: ${rep.employers}, with a challenge seen in 14 days ${rep.employersWithEvidence}, resting ${rep.employersResting}; per employer (postings/seen 3 days/seen 14 days): ${JSON.stringify(rep.top)}`);
  }
  console.log(`  employer-wide, per employer (set out / checks met on opened postings in 14 days / of them seen / captcha rows on record in 14 days): ${JSON.stringify([...byEmployer.entries()].sort((a, b) => b[1].setOut - a[1].setOut).slice(0, 25).map(([t, x]) => `${t} ${x.ats} ${x.setOut}/${x.sightings14}/${x.seen14}/${x.onRecord14}`))}`);
  console.log(`  employer-wide set-outs resting on fewer than two checks met on opened postings (offered again once by the fixed rule): ${back}`);
  {
    // As apply.mjs on this branch decides it (challenges seen, by trimmed name): what goes back.
    const seenByName = new Map();
    for (const r of caps.filter((x) => Date.parse(x.updated_at ?? "") >= since14 && sightingKind(x) === "seen")) { const k = String(r.company ?? "").trim(); if (k) seenByName.set(k, (seenByName.get(k) ?? 0) + 1); }
    console.log(`  offered again once by the fixed rule (ruleEvidenceOffers): ${ruleEvidenceOffers(set, seenByName).length}`);
  }
  // The overlap with the answer audit (A1): postings parked on questions that a rule would hold the moment they are queued.
  {
    const parked = await get("jobs?status=eq.needs_help&help_reason=eq.incomplete&applied_at=is.null&select=id,company,ats,status,help_reason,last_error&order=id.asc", 5000).catch(() => []);
    const checks3 = employerChecks(caps.filter((r) => Date.parse(r.updated_at ?? "") >= Date.now() - 3 * 86_400_000));
    const base = { checks14, checks3, sentToday, systemRule: { smartrecruiters: srDays != null && srDays <= 7 ? "set out" : "probe" }, handoff: new Set(["ashby", "bamboohr", "jazzhr"]), held };
    const now = {};
    const fixed = {};
    for (const j of parked) {
      const a = ruleHeld(j, { ...base, sightingsOnly: false });
      const b = ruleHeld(j, { ...base, sightingsOnly: true });
      if (a) now[a] = (now[a] ?? 0) + 1;
      if (b) fixed[b] = (fixed[b] ?? 0) + 1;
    }
    console.log(`  parked on questions (${parked.length}) that a rule would hold once queued: as main counts ${JSON.stringify(now)}; as this branch counts ${JSON.stringify(fixed)} (counted once, in the rule audit)`);
  }
}

const isMain = (() => { try { return import.meta.url === pathToFileURL(path.resolve(process.argv[1] ?? "")).href; } catch { return false; } })();
if (isMain && process.env.CLAIMTRACE_IMPORT_ONLY !== "1") main().catch((e) => { console.error(`claimtrace: ${String(e?.message ?? e).slice(0, 120)}`); process.exit(1); });
