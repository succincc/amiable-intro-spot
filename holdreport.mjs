/**
 * holdreport.mjs: every internal hold, one posting at a time, for the owner
 * and each member (fin/run, Final Remediation; Operation Zero Blockers).
 *
 *   node forusers.mjs holdreport.mjs          (audit.yml only=holds)
 *
 * Read only: it reads the person's postings (no description, no resume, no
 * answer) and prints, per person:
 *
 *   1. every posting classed "programming defect" (stuck.mjs waitingClass):
 *      its system, the help note normalised (digits as N, addresses, links
 *      and employer names masked), its attempts and the date it was last
 *      tried, and the recovery action the code now takes for that note
 *      (recoveryFor);
 *   2. every posting the claim's own rules call claimable (claimtrace.mjs
 *      claimVerdict), with each lane-side reason the claim checks in apply.mjs
 *      that is not a rule of the row: the runner (shard) its employer falls
 *      to, the sign-in rest, the employer stopped within a day, attempts,
 *      the freshness rule, the fit bar (ordering only), the cap and the
 *      autopilot switch, and its place in the lane's claim order;
 *   3. the employers resting after human checks: per employer the checks on
 *      record in three days by what each is (humangate.mjs holdClass:
 *      rendered on an opened posting, or not), and when the rest ends;
 *      and the "genuine human check" postings by holdClass;
 *   4. the postings set out unopened by a rule, by rule and system, against
 *      the settings this run carries (HOLD_SYSTEMS, HANDOFF_SYSTEMS, the
 *      SmartRecruiters evidence rule): a hold with no setting behind it is
 *      named "stale";
 *   5. UKG "signed-in account only": counted, an owner decision (UKG_ACCOUNTS).
 *
 * Counts, kinds and employer-xxxxx tags only: never a title, a question's
 * words, an answer, an address or a person. The log is public.
 */
import { pathToFileURL } from "node:url";
import path from "node:path";
import { aliasFor, hideNames } from "./quiet.mjs";
import { signInBody } from "./enginecreds.mjs";
process.env.LANES_IMPORT_ONLY = "1";
process.env.CLAIMTRACE_IMPORT_ONLY = "1";
process.env.STUCK_IMPORT_ONLY = "1";
process.env.WATCHDOG_IMPORT_ONLY = "1";
const { laneOf } = await import("./lanes.mjs");
const { claimVerdict, lastAttempt } = await import("./claimtrace.mjs");
const { contextFor, postingClass } = await import("./watchdog.mjs");
const { waitingClass } = await import("./stuck.mjs");
const { ruleOf, isSeen } = await import("./ruleheld.mjs");
const { holdClass } = await import("./humangate.mjs");
const { shardFor } = await import("./peek.mjs");
const { FRESH_DAYS } = await import("./fresh.mjs");
const { CLAIM_PAGES_DEFAULT } = await import("./claimpage.mjs");
const { stopRecovery } = await import("./stoprecovery.mjs");
const { stoppedOn } = await import("./stuck.mjs");
const { discoveryOf } = await import("./formintel.mjs");

const DAY = 86_400_000;
/** The runners a lane is split into (apply.yml's matrix, lanes.mjs ALL). */
export const SHARDS = { workday: 3, greenhouse: 2 };

/**
 * A help note as it may be printed: links, addresses, long ids and digits
 * masked, cut to 110 characters. Employer names are struck by quiet.mjs's
 * nets (hideNames) as the line is written. Pure.
 */
export function noteShape(note) {
  return String(note ?? "")
    .replace(/\s*\[hc2\]/g, "")
    .replace(/https?:\/\/\S+/gi, "<link>")
    .replace(/\b[\w.+-]+@[\w-]+(\.[\w-]+)+\b/g, "<address>")
    .replace(/\b[0-9a-f]{8,}\b/gi, "<id>")
    .replace(/\d+/g, "N")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 110) || "(no note)";
}

const day = (v) => { const t = Date.parse(v ?? ""); return Number.isFinite(t) ? new Date(t).toISOString().slice(0, 10) : "never"; };

/** The "programming defect" postings of a person's rows, one line each, oldest first. Pure. */
export function defectLines(rows, tag = aliasFor) {
  const out = [];
  for (const j of rows ?? []) {
    if (j?.status !== "needs_help") continue;
    const w = waitingClass(j);
    if (w.group !== "programming defect") continue;
    const rec = stopRecovery(j);
    out.push({ ats: String(j.ats || "none"), employer: tag(j.company), note: noteShape(j.last_error), reason: String(j.help_reason ?? ""), attempts: Number(j.attempts ?? 0), last: day(j.updated_at), recovery: rec.action, cls: rec.cls });
  }
  return out.sort((a, b) => a.ats.localeCompare(b.ats) || a.note.localeCompare(b.note));
}

/**
 * For one claimable posting, the claim's lane-side reasons in apply.mjs's
 * order: { lane, runner, reasons[] } where each reason is one the claim
 * checks that this posting meets (empty: nothing in the claim holds it; it
 * waits on queue order or a lane not running). ctx: watchdog.mjs contextFor
 * plus { ownSiteHold, maxJobs, pages, laneRank: Map(id -> [rank, of]) }.
 * Pure.
 */
export function claimWhy(j, ctx) {
  const lane = laneOf(j.ats);
  const co = String(j.company ?? j.id ?? "").toLowerCase().trim();
  const n = SHARDS[lane] ?? 1;
  const runner = n > 1 ? `${lane}@${shardFor(co, n)}of${n}` : lane;
  const reasons = [];
  if (!ctx.autopilot) reasons.push("autopilot off (the person's switch)");
  if (ctx.capReached) reasons.push(`the day's cap reached (${ctx.pressedToday} of ${ctx.cap})`);
  if ((ctx.stoppedDay?.get(co) ?? 0) > 0) reasons.push("employer busy: one of its postings stopped within a day (one a round)");
  if (Number(j.attempts ?? 0) > 0) reasons.push(`attempts ${j.attempts} of 3 (${lastAttempt(j)})`);
  const posted = Date.parse(j.posted_at ?? "");
  if (Number.isFinite(posted) && ctx.now - posted > (FRESH_DAYS - 2) * DAY) reasons.push("freshness: ages out within two days");
  if (!Number.isFinite(posted)) reasons.push("freshness: no posting date (a non-Workday lane leaves it out)");
  const bar = Number(ctx.bar);
  if (Number.isFinite(bar) && ctx.bar != null && !(Number(j.score) >= bar)) reasons.push("fit bar: below the person's bar (asked after the fast tier; ordering only)");
  const rank = ctx.laneRank?.get(j.id);
  if (rank) {
    const window = (ctx.pages ?? CLAIM_PAGES_DEFAULT) * (n > 1 ? 40 * n : 30);
    if (rank[0] > window) reasons.push(`claim order: place ${rank[0]} of ${rank[1]} in its lane's query, beyond the ${window} rows the claim pages through`);
    else reasons.push(`claim order: place ${rank[0]} of ${rank[1]} in its lane's query`);
  }
  const at = ctx.laneLast?.get(lane);
  reasons.push(at == null ? `lane ${lane}: nothing claimed on record` : `lane ${lane}: last claim ${Math.round((ctx.now - at) / 3_600_000)} h ago`);
  return { lane, runner, reasons };
}

/**
 * Per employer resting after human checks: { employer, ats, postings,
 * seen3, rendered, notRendered, restEnds } from the queued rows the claim
 * passes over and the captcha rows on record. Pure.
 */
export function restLines(queued, caps, ctx, tag = aliasFor) {
  const byCo = new Map();
  for (const j of queued ?? []) {
    const v = claimVerdict(j, ctx);
    if (!v.startsWith("employer resting: three")) continue;
    const co = String(j.company ?? "").toLowerCase().trim();
    const e = byCo.get(co) ?? { employer: tag(j.company), ats: String(j.ats || "none"), postings: 0, seen3: 0, rendered: 0, notRendered: 0, restEnds: null };
    e.postings++;
    byCo.set(co, e);
  }
  for (const [co, e] of byCo) {
    const seen = (caps ?? []).filter((r) => String(r.company ?? "").toLowerCase().trim() === co && isSeen(r) && Date.parse(r.updated_at ?? "") >= ctx.now - 3 * DAY);
    e.seen3 = seen.length;
    for (const r of seen) { if (holdClass(r)?.cls === "rendered") e.rendered++; else e.notRendered++; }
    const ts = seen.map((r) => Date.parse(r.updated_at)).sort((a, b) => b - a);
    e.restEnds = ts.length >= 3 ? new Date(ts[2] + 3 * DAY).toISOString().slice(0, 16) + "Z" : "now (fewer than three)";
  }
  return [...byCo.values()].sort((a, b) => b.postings - a.postings);
}

/**
 * The postings set out unopened by a rule, against the settings this run
 * carries: { rule, ats, n, setting } where setting names what keeps it, or
 * "stale: no setting names it". Pure.
 */
export function ruleAudit(rows, { hold = new Set(), handoff = new Set(), srDays = null, systemWalls = false } = {}) {
  const out = new Map();
  for (const j of rows ?? []) {
    if (j?.status !== "needs_help" || j?.applied_at) continue;
    const rule = ruleOf(j);
    if (!rule) continue;
    const ats = String(j.ats || "none").toLowerCase();
    let setting;
    if (rule === "handed over at Submit") setting = handoff.has(ats) ? (hold.has(ats) ? "HANDOFF_SYSTEMS and HOLD_SYSTEMS name it (owner setting)" : "HANDOFF_SYSTEMS names it (owner setting)") : hold.has(ats) ? "stale: HOLD_SYSTEMS only (the next round offers it again)" : "stale: no setting names it (the next round offers it again)";
    else if (rule.startsWith("system-wide") && !systemWalls) setting = "stale: SYSTEM_WALLS is off (owner decision I6); offered once more by humangate.mjs hc2-rules";
    else if (rule.startsWith("system-wide")) setting = srDays != null && srDays <= 7 ? `SmartRecruiters evidence rule: a challenge seen ${srDays} day(s) ago (within 7)` : "stale: evidence older than 7 days (the next round opens one as a probe)";
    else setting = "employer-wide rule (two or more challenges seen in 14 days; ruleEvidenceOffers re-offers below that)";
    const k = `${rule} | ${ats} | ${setting}`;
    out.set(k, (out.get(k) ?? 0) + 1);
  }
  return [...out.entries()].map(([k, n]) => { const [rule, ats, setting] = k.split(" | "); return { rule, ats, setting, n }; }).sort((a, b) => b.n - a.n);
}

/**
 * The form-parsing stops where the record may hold the answer (verify
 * 46743168142, 1 Dec): a name, a degree, an end date, a state or country
 * list, a search box, "how did you hear", the resume refused by outbound
 * protection. Returns the shape's kind, or null. Pure.
 */
export function pageStopKind(shape) {
  const q = String(shape ?? "");
  if (/^how did you (hear|learn|find)|^where did you (hear|find)|referral source/.test(q)) return "how did you hear (the posting's discovery source)";
  if (/search query|^keywords?\b|^search\b/.test(q)) return "a search box (never an application question)";
  if (/^(first|last|middle|given|family|legal) name\b|^middle initial/.test(q)) return "a name";
  if (/^degree\b|^(highest )?(level of )?education\b|^school\b|^discipline\b/.test(q)) return "education (degree, school)";
  if (/^(start|end) date (month|year)\b|date-month|date-year/.test(q)) return "an education or work date";
  if (/\bstate\b|\bprovince\b|^country\b|country-?region/.test(q)) return "a state or country list";
  if (/^attaching the resume failed/.test(q)) return "the resume box";
  return null;
}

/** Each lane's claimable postings in the claim's own order (posted_at desc, score desc, id asc): Map(id -> [place, of]). Pure. */
export function laneRanks(queued, ctx) {
  const byLane = new Map();
  for (const j of queued ?? []) {
    if (Number(j.attempts ?? 0) >= 3) continue;
    if (j.submitted_at) continue;
    const lane = laneOf(j.ats);
    const n = SHARDS[lane] ?? 1;
    const key = n > 1 ? `${lane}@${shardFor(String(j.company ?? j.id ?? "").toLowerCase().trim(), n)}` : lane;
    if (ctx.radius > 0 && j.remote !== true && !(j.distance_miles != null && Number(j.distance_miles) <= ctx.radius)) continue;
    (byLane.get(key) ?? byLane.set(key, []).get(key)).push(j);
  }
  const out = new Map();
  for (const list of byLane.values()) {
    list.sort((a, b) => (Date.parse(b.posted_at ?? "") || -Infinity) - (Date.parse(a.posted_at ?? "") || -Infinity) || (Number(b.score ?? -Infinity) - Number(a.score ?? -Infinity)) || String(a.id).localeCompare(String(b.id), undefined, { numeric: true }));
    list.forEach((j, i) => out.set(j.id, [i + 1, list.length]));
  }
  return out;
}

/**
 * ren/night: applications sent per UTC day and system, and each day's stops, from rows
 * { applied_at, ats } and { updated_at, help_reason }: counts only. Pure.
 */
export function sentByDay(sent = [], stops = [], days = 30, now = Date.now()) {
  const since = now - days * 86400000;
  const out = new Map();
  const at = (d) => out.get(d) ?? out.set(d, { day: d, sent: 0, bySystem: {}, stops: 0, byReason: {} }).get(d);
  for (const r of sent) {
    const t = Date.parse(r?.applied_at ?? "");
    if (!Number.isFinite(t) || t < since) continue;
    const e = at(new Date(t).toISOString().slice(0, 10));
    e.sent++;
    const sys = String(r.ats || "none");
    e.bySystem[sys] = (e.bySystem[sys] ?? 0) + 1;
  }
  for (const r of stops) {
    const t = Date.parse(r?.updated_at ?? "");
    if (!Number.isFinite(t) || t < since) continue;
    const e = at(new Date(t).toISOString().slice(0, 10));
    e.stops++;
    const why = String(r.help_reason || "none");
    e.byReason[why] = (e.byReason[why] ?? 0) + 1;
  }
  return [...out.values()].sort((a, b) => a.day.localeCompare(b.day));
}

export async function main() {
  const env = process.env;
  const { SUPABASE_URL, SUPABASE_ANON_KEY: ANON } = env;
  const ACT_AS = env.AP_ACT_AS ? { "x-act-as": env.AP_ACT_AS } : {};
  const sign = await fetch(`${SUPABASE_URL}/auth/v1/token?grant_type=password`, { method: "POST", headers: { apikey: ANON, "Content-Type": "application/json" }, body: signInBody(env) });
  if (!sign.ok) throw new Error(`Sign-in failed ${sign.status}`);
  const headers = { apikey: ANON, ...ACT_AS, Authorization: `Bearer ${(await sign.json()).access_token}` };
  const db = async (p) => {
    const r = await fetch(`${SUPABASE_URL}/rest/v1/${p}`, { headers });
    if (!r.ok) throw new Error(`DB ${r.status}`);
    return r.json();
  };
  const pages = async (q, max = 10) => {
    const rows = [];
    let after = null;
    for (let i = 0; i < max; i++) {
      const page = (await db(`${q}${after ? `&id=gt.${after}` : ""}&order=id.asc&limit=1000`)) ?? [];
      rows.push(...page);
      if (page.length < 1000) break;
      after = page[page.length - 1].id;
    }
    return rows;
  };
  const now = Date.now();
  const [profile] = (await db("profile?id=eq.1&select=autopilot").catch(() => [])) ?? [];
  const [config] = (await db("search_config?id=eq.1&select=daily_cap,radius_miles,auto_apply_score").catch(() => db("search_config?id=eq.1&select=daily_cap,radius_miles").catch(() => []))) ?? [];
  const base = "id,ats,company,status,help_reason,last_error,attempts,remote,distance_miles,posted_at,found_at,updated_at,applied_at,score,source,url";
  const where = "jobs?status=in.(queued,applying,needs_help)&applied_at=is.null";
  const narrower = (next) => (e) => { if (/DB 400/.test(String(e?.message))) return next(); throw e; };
  const rows = (await pages(`${where}&select=${base},submitted_at,send_hold,reoffered_for`)
    .catch(narrower(() => pages(`${where}&select=${base},submitted_at,send_hold`)))
    .catch(narrower(() => pages(`${where}&select=${base}`)))
    .catch(narrower(() => pages(`${where}&select=${base.replace(",source,url", "")}`))))
    .filter((r) => r.help_reason !== "apply_yourself");
  hideNames(rows.map((r) => r.company).filter(Boolean));
  const d = encodeURIComponent(new Date(new Date(now).setUTCHours(0, 0, 0, 0)).toISOString());
  const sent = (await db(`jobs?or=(applied_at.gte.${d},submitted_at.gte.${d})&select=company,ats,applied_at,submitted_at,apply_mode&limit=1000`).catch(() => db(`jobs?applied_at=gte.${d}&select=company,ats,applied_at&limit=1000`).catch(() => []))) ?? [];
  const ctx = contextFor({ rows, sent, profile, config, now, env });
  ctx.bar = config?.auto_apply_score ?? null;
  ctx.pages = Number(env.CLAIM_PAGES) || CLAIM_PAGES_DEFAULT;
  const queued = rows.filter((r) => r.status === "queued");
  ctx.laneRank = laneRanks(queued, ctx);

  console.log(`hold report: ${rows.length} posting(s) queued, in hand or set out, never sent`);
  // 1. Programming defects.
  const defects = defectLines(rows);
  const byRec = {};
  for (const x of defects) byRec[x.recovery] = (byRec[x.recovery] ?? 0) + 1;
  console.log(`1. programming defect: ${defects.length}; by the recovery the code now takes: ${JSON.stringify(byRec)}`);
  {
    // Classed "programming defect" before fin/run: a portal's own unseen check refusing its first step (now external).
    const moved = rows.filter((r) => r.status === "needs_help" && /^human check: the portal's unseen check/.test(waitingClass(r).group));
    const by = {};
    for (const r of moved) by[r.ats || "none"] = (by[r.ats || "none"] ?? 0) + 1;
    console.log(`  no longer a programming defect: the portal's own unseen check refused its first step, nothing shown to solve (external): ${moved.length} ${JSON.stringify(by)}`);
  }
  defects.forEach((x, i) => console.log(`  ${String(i + 1).padStart(3)}. ${x.ats} | ${x.employer} | ${x.reason} | ${x.note} | attempts ${x.attempts} | last tried ${x.last} | ${x.cls} -> ${x.recovery}`));

  // 2. Claimable.
  const claimable = queued.filter((j) => claimVerdict(j, ctx) === "claimable");
  console.log(`2. queued and claimable by the claim's rules: ${claimable.length}; autopilot ${ctx.autopilot ? "on" : "off"}, cap ${ctx.cap || "none"}, pressed today ${ctx.pressedToday}${ctx.capReached ? " (reached)" : ""}, radius as the claim reads it ${ctx.radius || "none"} mi, claim pages ${ctx.pages}`);
  const byVerdict = {};
  claimable.forEach((j, i) => {
    const w = claimWhy(j, ctx);
    const pc = postingClass(j, ctx);
    byVerdict[`${w.runner} | ${pc.sub}`] = (byVerdict[`${w.runner} | ${pc.sub}`] ?? 0) + 1;
    console.log(`  ${String(i + 1).padStart(3)}. ${j.ats || "none"} | runner ${w.runner} | ${aliasFor(j.company)} | posted ${day(j.posted_at)} | watchdog: ${pc.sub} | ${w.reasons.join("; ")}`);
  });
  console.log(`  claimable by runner and the watchdog's verdict: ${JSON.stringify(byVerdict)}`);
  const held = {};
  for (const j of queued) { const v = claimVerdict(j, ctx); if (v !== "claimable") held[`${laneOf(j.ats)} / ${v}`] = (held[`${laneOf(j.ats)} / ${v}`] ?? 0) + 1; }
  console.log(`  queued and passed over by a claim rule (lane / rule): ${JSON.stringify(held)}`);

  // 3. Human checks: the rests and the genuine ones.
  const caps = rows.filter((r) => r.help_reason === "captcha");
  const rests = restLines(queued, caps, ctx);
  console.log(`3. employers resting after three human checks in three days: ${rests.length}, holding ${rests.reduce((a, e) => a + e.postings, 0)} queued posting(s); each counts only challenges seen on opened postings (ruleheld.mjs isSeen)`);
  for (const e of rests) console.log(`    ${e.employer} ${e.ats}: ${e.postings} queued; seen in 3 days ${e.seen3} (rendered on the posting ${e.rendered}, not shown rendered ${e.notRendered}); rest ends ${e.restEnds}`);
  const genuine = {};
  for (const r of caps.filter((x) => x.status === "needs_help" && waitingClass(x).group === "genuine human check")) {
    const h = holdClass(r);
    const k = `${r.ats || "none"} | ${h?.cls ?? "none"}: ${h?.why ?? ""} | ${noteShape(r.last_error).slice(0, 60)}`;
    genuine[k] = (genuine[k] ?? 0) + 1;
  }
  console.log(`  genuine human check, by system | humangate class | note shape: ${Object.values(genuine).reduce((a, b) => a + b, 0)}`);
  for (const [k, n] of Object.entries(genuine).sort((a, b) => b[1] - a[1])) console.log(`    ${String(n).padStart(3)} ${k}`);

  // 4. Rule holds against the settings.
  const list = (v, dflt) => new Set(String(v ?? dflt).toLowerCase().split(",").map((x) => x.trim()).filter(Boolean));
  const audit = ruleAudit(rows, { hold: list(env.HOLD_SYSTEMS, ""), handoff: list(env.HANDOFF_SYSTEMS, ""), srDays: ctx.srLatestDays, systemWalls: env.SYSTEM_WALLS === "1" });
  console.log(`4. set out unopened by a rule: ${audit.reduce((a, x) => a + x.n, 0)}; settings this run carries HOLD_SYSTEMS=${env.HOLD_SYSTEMS ?? "(unset)"} HANDOFF_SYSTEMS=${env.HANDOFF_SYSTEMS ?? "(unset)"}`);
  for (const x of audit) console.log(`    ${String(x.n).padStart(3)} ${x.rule} / ${x.ats}: ${x.setting}`);

  // 5. UKG signed-in only.
  const ukg = rows.filter((r) => r.status === "needs_help" && waitingClass(r).group === "unsupported workflow: the board takes only a signed-in account");
  const byAts = {};
  for (const r of ukg) byAts[r.ats || "none"] = (byAts[r.ats || "none"] ?? 0) + 1;
  console.log(`5. a board taking applications only from a signed-in account: ${ukg.length} ${JSON.stringify(byAts)}; an owner decision (UKG_ACCOUNTS off; the one authorised controlled test first), never automated around`);

  // 6. The form-parsing stops where the record may hold the answer: each one, with its system and when it was last tried.
  {
    const lines = [];
    for (const r of rows.filter((x) => x.status === "needs_help" && x.help_reason === "incomplete")) {
      const n = String(r.last_error ?? "");
      const q = /attaching the resume failed/i.test(n) ? "attaching the resume failed" : stoppedOn(n);
      const kind = pageStopKind(q);
      if (!kind) continue;
      const d = kind.startsWith("how did you hear") ? discoveryOf(r) : null;
      const src = /^[a-z0-9:_-]{1,30}$/i.test(String(r.source ?? "")) ? String(r.source) : r.source ? "(a source word not printed)" : "(none)";
      lines.push(`${kind} | ${r.ats || "none"} | ${aliasFor(r.company)} | ${noteShape(q)} | attempts ${Number(r.attempts ?? 0)} | last tried ${day(r.updated_at)}${kind.startsWith("how did you hear") ? ` | source ${src}, discovery ${d ? `${d.kind}${d.name ? ` ${d.name}` : ""}` : "unknown (the person's, never guessed)"}` : ""}`);
    }
    console.log(`6. form-parsing stops where the record may hold the answer: ${lines.length}`);
    lines.sort().forEach((l, i) => console.log(`  ${String(i + 1).padStart(3)}. ${l}`));
  }
  // The recovery map over every stop on record (stoprecovery.mjs).
  const map = {};
  for (const r of rows.filter((x) => x.status === "needs_help")) { const s = stopRecovery(r); const k = `${s.cls} -> ${s.action}`; map[k] = (map[k] ?? 0) + 1; }
  console.log(`7. every stop by its class and recovery action: ${JSON.stringify(Object.fromEntries(Object.entries(map).sort((a, b) => b[1] - a[1])))}`);
  // 8. ren/night: when sending fell, day by day (UTC), and what each day's parked postings stopped on. Reads only.
  try {
    const since = new Date(Date.now() - 30 * 86400000).toISOString();
    const sent = await pages(`jobs?select=id,applied_at,ats&applied_at=gte.${since}`, 10);
    const parked = await pages(`jobs?select=id,updated_at,help_reason&status=eq.needs_help&updated_at=gte.${since}`, 10);
    const daysOut = sentByDay(sent, parked);
    console.log(`8. sent per day, 30 days (UTC): ${daysOut.reduce((a, d) => a + d.sent, 0)} sent; parked postings last touched in the window ${parked.length}`);
    for (const d of daysOut) console.log(`    ${d.day}: sent ${d.sent} ${JSON.stringify(d.bySystem)}; parked that day ${d.stops} ${JSON.stringify(d.byReason)}`);
  } catch (e) {
    console.log(`8. sent per day: not read (${String(e?.message ?? e).slice(0, 60)})`);
  }
}

const isMain = (() => { try { return import.meta.url === pathToFileURL(path.resolve(process.argv[1] ?? "")).href; } catch { return false; } })();
if (isMain && process.env.HOLDREPORT_IMPORT_ONLY !== "1") main().catch((e) => { console.error(`holdreport: ${String(e?.message ?? e).slice(0, 120)}`); process.exit(1); });
