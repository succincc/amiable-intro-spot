// The ApplyNow scorecard, per person, from their own rows: every figure is a
// count or a ratio of counts over a stated window, or "not measured" with
// what would measure it. The criteria and targets are docs/SCORECARD.md.
//
//   node forusers.mjs scorecard.mjs
//
// Counts only: no employer, title, address or text.
import "./quiet.mjs";
import { autonomous, engineEvents, ours, sentBy, share, whoSent } from "./reporting.mjs";

const SUPABASE_URL = process.env.SUPABASE_URL;
const ANON_KEY = process.env.SUPABASE_ANON_KEY;
const ACT_AS = process.env.AP_ACT_AS ? { "x-act-as": process.env.AP_ACT_AS } : {};
const DAY = 86_400_000;

/** Median of numbers, or null. */
export function median(xs) {
  const s = xs.filter((x) => Number.isFinite(x)).sort((a, b) => a - b);
  if (!s.length) return null;
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

/** The reply drafter's rule for whether an address can be answered at all. */
export function replyable(from) {
  const a = String(from ?? "").toLowerCase().trim();
  if (!a.includes("@")) return false;
  const local = a.split("@")[0] ?? "";
  if (/(^|[._-])(no-?reply|donotreply|do-not-reply|notifications?|automated|auto|mailer|bounce|postmaster|system|alerts?)([._-]|$)/.test(local)) return false;
  return !/^(mailer-daemon|nobody)$/.test(local);
}

const pct = (a, b) => (b ? `${Math.round((100 * a) / b)}% (${a} of ${b})` : "no cases yet");

/**
 * The funnel from the event log (job_events): each step counted by when it
 * happened, which no later recheck can move. Null before the log exists.
 */
export function funnel(events, now = Date.now(), days = 7, jobs = []) {
  if (!Array.isArray(events)) return null;
  const n = {};
  const seen = new Set();
  const mode = new Map((jobs ?? []).filter((j) => j?.id).map((j) => [j.id, j]));
  for (const e of events) {
    if (now - Date.parse(e.at) > days * DAY) continue;
    // A "sent" event is ApplyNow's only where the application was: the
    // person's own, and one found already with the employer, are counted
    // under their own names (reporting.mjs sentBy).
    const by = e.kind === "sent" ? sentBy(mode.get(e.job_id), e.detail) : null;
    const kind = by === "person" ? "sent by the person" : by === "found" ? "found already sent" : by === "assisted" ? "sent with the person" : e.kind;
    const k = `${kind}:${e.job_id}`;
    if (seen.has(k)) continue;
    seen.add(k);
    n[kind] = (n[kind] ?? 0) + 1;
  }
  const get = (k) => n[k] ?? 0;
  const apart = [
    get("sent with the person") ? `sent with the person at a human check (extension) ${get("sent with the person")}` : "",
    get("sent by the person") ? `applied by the person themselves ${get("sent by the person")}` : "",
    get("found already sent") ? `found already with the employer ${get("found already sent")}` : "",
  ].filter(Boolean);
  return {
    line: `funnel, ${days} days, by when each step happened: qualified ${get("qualified")}, attempted ${get("attempted")}, sent ${get("sent")}, set out for the person ${get("waiting")}, confirmed by the employer ${get("confirmed")}, interviews ${get("interview")}, offers ${get("offer")}, rejections ${get("rejected")}${apart.length ? `; not counted as sent: ${apart.join(", ")}` : ""}`,
    coverage: `automation coverage (events): sent ${pct(get("sent"), get("sent") + get("waiting"))} of postings that ended a step either sent or set out, ${days} days`,
  };
}

/** Since when the event log holds events, so a week not yet whole is said as such. */
export function logSpan(events, now = Date.now()) {
  const first = (events ?? []).map((e) => Date.parse(e.at)).filter(Number.isFinite).sort((a, b) => a - b)[0];
  if (first === undefined) return "event log: no events yet (figures above are the historical baseline, from the postings)";
  const h = (now - first) / 3_600_000;
  return h >= 7 * 24
    ? "event log: a whole week and more recorded"
    : `event log: began ${h < 48 ? `${Math.max(1, Math.round(h))} h` : `${Math.round(h / 24)} days`} ago, so its week is not whole yet; the figures above are the historical baseline, from the postings`;
}

/** From the event log: qualified to taken in hand, and taken in hand to sent, medians in hours. */
export function stages(events) {
  const at = {};
  for (const e of events ?? []) ((at[e.job_id] ??= {})[e.kind] ??= Date.parse(e.at));
  const gap = (a, b) => Object.values(at).filter((x) => x[a] && x[b] && x[b] >= x[a]).map((x) => (x[b] - x[a]) / 3_600_000);
  const say = (xs) => (xs.length ? `${median(xs).toFixed(1)} h over ${xs.length}` : "none yet");
  return `stages (event log): queued to taken in hand ${say(gap("qualified", "attempted"))}; taken in hand to sent ${say(gap("attempted", "sent"))}; queued to sent ${say(gap("qualified", "sent"))}`;
}

/**
 * The fast lane's own figure (fastlane.mjs): of postings qualified within
 * 48 h of being put up, how long from qualified to sent, from the event log.
 * The target is within about an hour.
 */
export function fastLane(events, jobs, now = Date.now(), days = 7) {
  const posted = new Map((jobs ?? []).filter((j) => j.id && j.posted_at).map((j) => [j.id, Date.parse(j.posted_at)]));
  const at = {};
  for (const e of events ?? []) ((at[e.job_id] ??= {})[e.kind] ??= Date.parse(e.at));
  const hours = [];
  let waiting = 0;
  for (const [id, x] of Object.entries(at)) {
    const p = posted.get(id);
    if (!x.qualified || !Number.isFinite(p) || now - x.qualified > days * DAY || x.qualified - p > 48 * 3_600_000 || x.qualified < p) continue;
    if (x.sent && x.sent >= x.qualified) hours.push((x.sent - x.qualified) / 3_600_000);
    else if (!x.sent && !x.waiting) waiting++;
  }
  return `fast lane (event log, ${days} days; qualified within 48 h of being put up): ${hours.length ? `qualified to sent median ${median(hours).toFixed(1)} h over ${hours.length}, within an hour ${hours.filter((h) => h <= 1).length}` : "none sent yet"}; not yet sent or set out ${waiting}`;
}

/** The scorecard's lines from a person's rows. Pure, so it is tested. */
// What an error said, in a few fixed words: never the text itself (it can
// carry an address or an employer's words). First match wins.
const CAUSES = [
  ["the day's time budget or a form's own budget", /gave up after|time budget|budget/i],
  ["a page or wait timed out", /timeout|timed out|exceeded|aborted|etimedout/i],
  ["the page, window or browser closed under it", /target (page, context or browser )?(has been )?closed|browser has been closed|context closed|page closed|has been disconnected/i],
  ["a frame went away mid-step", /frame (was )?detached|execution context was destroyed|navigat(ed|ion) .*(interrupted|aborted)/i],
  ["the address would not open", /net::err_|err_name_not_resolved|err_connection|dns|enotfound|econnrefused|econnreset|socket hang up|fetch failed/i],
  ["an element would not take the action", /not attached|not visible|not enabled|intercepts pointer|element is outside|strict mode violation|waiting for (locator|selector)/i],
  ["the database or sign-in", /postgrest|supabase|jwt|401|403|sign-?in failed|pgrst|database/i],
  ["a model's limit or a source's rate limit", /429|rate limit|too many requests|quota|resource exhausted/i],
  ["the board or feed is gone (404/410)", /\b(404|410)\b|not found|gone/i],
  ["the source refused (401/403)", /\b(401|403)\b|forbidden|unauthori[sz]ed/i],
  ["the source failed on its side (5xx)", /\b5\d\d\b|bad gateway|service unavailable|internal server error/i],
  ["an answer that was not what was expected (parse)", /json|unexpected token|parse|invalid|malformed/i],
  ["a defect in this program's own code", /typeerror|referenceerror|cannot read propert|is not a function|is not defined|is not iterable/i],
];
/** A source's kind from a discovery problem ("greenhouse:token — why", "Source — why"): the system word, never the token. */
export function sourceKind(problem) {
  const head = String(problem ?? "").split(" — ")[0];
  const m = head.match(/^([a-z][a-z0-9_-]{1,24}):/);
  if (m) return m[1];
  if (/^insert:/.test(head)) return "saving";
  // A whole-market source is named in the code (discover.server.ts globals: remotive, remoteok, usajobs).
  const word = head.trim().match(/^[a-z][a-z0-9_-]{1,24}$/)?.[0];
  return word ? `${word} (whole-market)` : "a whole-market source";
}
/** The cause of an error, as one of a few fixed phrases. Pure. */
export function causeOf(text) {
  const t = String(text ?? "");
  if (!t.trim()) return "nothing said";
  const found = CAUSES.find(([, re]) => re.test(t))?.[0];
  if (found) return found;
  // Otherwise a status code where one is said (a number names no one), then the error's own type word.
  const code = t.match(/\b(?:HTTP|status)\s*:?\s*(\d{3})\b/i)?.[1];
  if (code) return `HTTP ${code}`;
  const type = t.match(/^\s*([A-Z][a-z]+Error)\b/)?.[1];
  return type ? `a ${type}` : "something else";
}

/**
 * The rounds with an error in a window, broken down: by kind of round, by
 * how it ended (failed outright, or done with applications that threw), and
 * by cause (the round's own message where it failed; the postings filed
 * with help_reason "error" in the window, where applications threw). Counts
 * only. Pure.
 */
export function roundErrors({ runs, errored = [] }, now = Date.now(), days = 7) {
  const within = (iso) => { const t = Date.parse(iso ?? ""); return Number.isFinite(t) && now - t <= days * 86_400_000 && t <= now; };
  const rounds = (runs ?? []).filter((r) => within(r.started_at));
  const bad = rounds.filter((r) => r.status === "failed" || r.status === "error" || Number(r.errors) > 0);
  const kinds = {};
  for (const r of rounds) {
    const k = String(r.kind ?? "?");
    kinds[k] ??= { rounds: 0, failed: 0, threw: 0, applications: 0 };
    kinds[k].rounds++;
    if (r.status === "failed" || r.status === "error") kinds[k].failed++;
    else if (Number(r.errors) > 0) { kinds[k].threw++; kinds[k].applications += Number(r.errors); }
  }
  const failedWhy = {};
  for (const r of bad.filter((x) => x.status === "failed" || x.status === "error")) { const c = causeOf(r.message); failedWhy[c] = (failedWhy[c] ?? 0) + 1; }
  const threwWhy = {};
  for (const j of (errored ?? []).filter((x) => within(x.updated_at))) { const c = causeOf(j.last_error); threwWhy[c] = (threwWhy[c] ?? 0) + 1; }
  const byKind = Object.entries(kinds).filter(([, v]) => v.failed || v.threw).map(([k, v]) => `${k} ${v.failed + v.threw} of ${v.rounds} (ended failed ${v.failed}; ended done with errors counted ${v.threw}, ${v.applications} error(s) in all)`);
  const sorted = (o) => JSON.stringify(Object.fromEntries(Object.entries(o).sort((a, b) => b[1] - a[1]).slice(0, 10)));
  // A discovery round counts a source it could not read (an employer's board
  // or a whole-market feed) as an error and still ends done: what it said is
  // in detail.problems (discover.server.ts), read here by kind and cause.
  const sources = {};
  const sourceWhy = {};
  for (const r of bad.filter((x) => x.status !== "failed" && x.status !== "error" && Array.isArray(x.problems))) {
    for (const p of r.problems) {
      const k = sourceKind(p);
      sources[k] = (sources[k] ?? 0) + 1;
      const c = causeOf(String(p).split(" — ").slice(1).join(" — ") || p);
      sourceWhy[c] = (sourceWhy[c] ?? 0) + 1;
    }
  }
  const crashed = rounds.filter((r) => r.status === "failed" || r.status === "error");
  const appThrew = rounds.filter((r) => r.kind === "apply" && r.status !== "failed" && r.status !== "error" && Number(r.errors) > 0);
  const sourceOnly = bad.filter((r) => r.kind !== "apply" && r.status !== "failed" && r.status !== "error");
  return [
    `  rounds with an error, ${days} days: ${bad.length} of ${rounds.length}; by kind: ${byKind.join("; ") || "none"}`,
    `    of them: rounds that stopped with an error ${share(crashed.length, rounds.length)}; application rounds where an application threw ${share(appThrew.length, rounds.length)}; rounds that finished but could not read some source ${share(sourceOnly.length, rounds.length)}`,
    `    rounds that stopped with an error, by what they said: ${sorted(failedWhy)}`,
    `    sources a finished round could not read, by kind: ${sorted(sources)}; by cause: ${sorted(sourceWhy)}`,
    `    postings set out as an error in the window, by what was said: ${sorted(threwWhy)}`,
  ];
}

export function scorecard({ jobs, emails, runs, accounts }, now = Date.now()) {
  const within = (iso, days) => iso && now - Date.parse(iso) <= days * DAY;
  const out = [];
  // Discovery speed: how old a posting was when it was found.
  const ages = jobs.filter((j) => within(j.found_at, 7) && j.posted_at).map((j) => (Date.parse(j.found_at) - Date.parse(j.posted_at)) / 3_600_000).filter((h) => h >= 0);
  const age = median(ages);
  out.push(`discovery speed: median posting age when found ${age === null ? "not measured (no dated postings)" : `${Math.round(age)} h`} over ${ages.length} postings found in 7 days`);
  // The same, split: an employer read for the first time brings its whole
  // standing list (backfill, old by nature); at an employer already read
  // three days before, a posting's age when found is how fast discovery is.
  const firstSeen = new Map();
  for (const j of jobs) {
    const k = String(j.company ?? "").trim().toLowerCase();
    const t = Date.parse(j.found_at ?? "");
    if (!k || !Number.isFinite(t)) continue;
    if (!firstSeen.has(k) || t < firstSeen.get(k)) firstSeen.set(k, t);
  }
  const split = { ongoing: [], backfill: [] };
  for (const j of jobs) {
    if (!within(j.found_at, 7) || !j.posted_at) continue;
    const h = (Date.parse(j.found_at) - Date.parse(j.posted_at)) / 3_600_000;
    if (!(h >= 0)) continue;
    const first = firstSeen.get(String(j.company ?? "").trim().toLowerCase());
    (first !== undefined && Date.parse(j.found_at) - first >= 3 * DAY ? split.ongoing : split.backfill).push(h);
  }
  const say = (xs) => (xs.length ? `${Math.round(median(xs))} h over ${xs.length}` : "no postings");
  out.push(`discovery speed, employers already read 3 days before: median age when found ${say(split.ongoing)}; employers newly read (backfill): ${say(split.backfill)}`);
  // Who sent each (jobs.apply_mode, reporting.mjs): the times, the coverage
  // and the conversions below are of what ApplyNow sent. An application the
  // person made themselves, or one found already with the employer, is said
  // on its own line and never counted as sent by ApplyNow.
  const engine = jobs.filter((j) => ours(j));
  const toSend = engine.filter((j) => within(j.applied_at, 7) && j.found_at).map((j) => (Date.parse(j.applied_at) - Date.parse(j.found_at)) / 3_600_000).filter((h) => h >= 0);
  // Set aside for employment type (employment.mjs), in 7 days, by type.
  const byType = {};
  for (const j of jobs) {
    if (j.status !== "skipped" || !within(j.updated_at, 7) || !/^employment type/.test(String(j.skip_reason ?? ""))) continue;
    const k = String(j.skip_reason).replace(/^employment type:?\s*/, "").replace(/\s*\(.*$/, "") || "not stated";
    byType[k] = (byType[k] ?? 0) + 1;
  }
  const typed = Object.values(byType).reduce((a, n) => a + n, 0);
  out.push(`employment type: ${typed ? `${typed} set aside as not chosen in 7 days ${JSON.stringify(byType)}` : "none set aside in 7 days (no types chosen, or none excluded)"}`);
  // Fresh postings only (put up at most 72 h before they were found), apart
  // from the backlog: how long from being found to being sent.
  const fresh = engine.filter((j) => within(j.applied_at, 7) && j.found_at && j.posted_at && Date.parse(j.found_at) - Date.parse(j.posted_at) <= 72 * 3_600_000);
  const freshH = fresh.map((j) => (Date.parse(j.applied_at) - Date.parse(j.found_at)) / 3_600_000).filter((h) => h >= 0);
  const backH = engine.filter((j) => within(j.applied_at, 7) && j.found_at && !fresh.includes(j)).map((j) => (Date.parse(j.applied_at) - Date.parse(j.found_at)) / 3_600_000).filter((h) => h >= 0);
  out.push(`discovery to submission, fresh postings: ${freshH.length ? `median ${Math.round(median(freshH))} h over ${freshH.length}, within an hour ${freshH.filter((h) => h <= 1).length}` : "none sent in 7 days"}; backlog: ${backH.length ? `median ${Math.round(median(backH))} h over ${backH.length}` : "none"}`);
  out.push(`discovery to submission: median ${toSend.length ? `${Math.round(median(toSend))} h over ${toSend.length} applications` : "not measured (no applications)"} sent in 7 days`);
  // Automation coverage: of what was worked on, how much went without the person.
  const worked = jobs.filter((j) => within(j.updated_at, 7) && (j.applied_at || j.status === "needs_help"));
  const all7 = jobs.filter((j) => within(j.applied_at, 7));
  const applied7 = all7.filter((j) => ours(j));
  // "Without the person" is exactly that: the engine's own sends. One the
  // person finished (by hand, or at a human check with the extension) was
  // worked on and did need them.
  const alone7 = all7.filter((j) => autonomous(j));
  out.push(`automation coverage: sent without the person ${pct(alone7.length, worked.length)} of postings worked on in 7 days`);
  out.push(`who sent, 7 days: ${whoSent(all7).line}`);
  // Application success: sent and then confirmed by the employer.
  const confirmed = applied7.filter((j) => j.confirmed_at || j.confirm_state === "confirmed");
  out.push(`application success: confirmed by the employer ${pct(confirmed.length, applied7.length)} of applications ApplyNow sent in 7 days`);
  // Resume quality: the match to the posting the engine measured before sending.
  const matches = applied7.map((j) => Number(j.ats_match)).filter((x) => Number.isFinite(x) && x > 0);
  out.push(`resume quality: median match to the posting ${matches.length ? `${Math.round(median(matches))} over ${matches.length} applications` : "not measured (no match recorded)"}`);
  // Communication: messages that ask for an answer, and how they were met.
  // Only from a person who can receive an answer: the reply drafter's own
  // rule (classify.server.ts isReplyable). No-reply senders are never answered.
  const asks = emails.filter((e) => e.direction === "in" && within(e.received_at, 30) && ["interview", "action_needed", "offer"].includes(e.category) && replyable(e.from_addr));
  const answered = asks.filter((e) => ["draft", "approved", "sent"].includes(e.reply_state));
  const replyHours = asks.filter((e) => e.replied_at).map((e) => (Date.parse(e.replied_at) - Date.parse(e.received_at)) / 3_600_000);
  const rh = median(replyHours);
  out.push(`communication: a reply drafted or sent for ${pct(answered.length, asks.length)} of messages asking for one in 30 days; median time to a sent reply ${rh === null ? "no reply sent yet" : `${rh.toFixed(1)} h`}`);
  // Conversion, over 30 days of applications.
  const all30 = jobs.filter((j) => within(j.applied_at, 30));
  const applied30 = all30.filter((j) => ours(j));
  const interviews = applied30.filter((j) => ["interview", "offer"].includes(j.status));
  const offers = applied30.filter((j) => j.status === "offer");
  out.push(`interview conversion: ${pct(interviews.length, applied30.length)} of applications ApplyNow sent in 30 days`);
  out.push(`offer conversion: ${pct(offers.length, applied30.length)} of applications ApplyNow sent in 30 days`);
  // The person's own applications, apart: never part of the conversions above.
  const own30 = all30.filter((j) => sentBy(j) === "person");
  if (own30.length) out.push(`the person's own applications (recorded, not sent by ApplyNow), 30 days: ${own30.length}; interviews or offers among them ${own30.filter((j) => ["interview", "offer"].includes(j.status)).length}`);
  // Reliability: rounds that ended with an error.
  const rounds = runs.filter((r) => within(r.started_at, 7));
  const failed = rounds.filter((r) => r.status === "failed" || Number(r.errors) > 0);
  out.push(`reliability: rounds with an error ${pct(failed.length, rounds.length)} in 7 days`);
  // Security: stored sign-ins sealed.
  const sealed = (v) => typeof v === "string" && v.startsWith("sealed:v1:");
  const withPw = accounts.filter((a) => a.password);
  out.push(`security: portal passwords sealed ${pct(withPw.filter((a) => sealed(a.password)).length, withPw.length)}`);
  out.push("time savings: not measured (needs timed manual applications to compare against; counted instead: applications sent without the person, above)");
  out.push("cost: no paid service is called by default (optional calls off unless switched on per person); measured by the absence of any paid key in the workflows");
  return out;
}

async function main() {
  const sign = await fetch(`${SUPABASE_URL}/auth/v1/token?grant_type=password`, {
    method: "POST",
    headers: { apikey: ANON_KEY, "Content-Type": "application/json" },
    body: JSON.stringify({ email: process.env.APPLYPILOT_EMAIL, password: process.env.APPLYPILOT_PASSWORD }),
  });
  if (!sign.ok) throw new Error(`Sign-in failed ${sign.status}`);
  const headers = { apikey: ANON_KEY, ...ACT_AS, Authorization: `Bearer ${(await sign.json()).access_token}` };
  const all = async (path) => {
    const out = [];
    for (let from = 0; from < 50000; from += 1000) {
      const res = await fetch(`${SUPABASE_URL}/rest/v1/${path}&offset=${from}&limit=1000`, { headers });
      if (!res.ok) break;
      const page = await res.json();
      out.push(...page);
      if (page.length < 1000) break;
    }
    return out;
  };
  const month = encodeURIComponent(new Date(Date.now() - 31 * DAY).toISOString());
  const jobs = await all(`jobs?select=id,status,skip_reason,company,found_at,posted_at,updated_at,applied_at,confirmed_at,confirm_state,ats_match,apply_mode&or=(found_at.gte.${month},applied_at.gte.${month},updated_at.gte.${month})&order=id.asc`);
  const emails = await all(`emails?select=direction,category,from_addr,received_at,reply_state,replied_at&received_at=gte.${month}&order=id.asc`);
  let runs = await all(`runs?select=kind,status,errors,message,started_at,problems:detail->problems&started_at=gte.${month}&order=id.asc`);
  if (!runs.length) runs = await all(`runs?select=status,errors,started_at&started_at=gte.${month}&order=id.asc`);
  const accounts = await all("site_accounts?select=password&order=id.asc");
  for (const line of scorecard({ jobs, emails, runs, accounts })) console.log(line);
  // Outcomes with their uncertainty (cohorts.mjs; the cohort tables are there).
  {
    const { outcomeHeadline } = await import("./cohorts.mjs");
    const sentJobs = await all("jobs?select=id,status,company,applied_at,confirmed_at,apply_mode&applied_at=not.is.null&order=id.asc");
    const mail = await all("emails?select=job_id,direction,category&job_id=not.is.null&order=id.asc");
    for (const line of outcomeHeadline({ jobs: sentJobs, emails: mail })) console.log(line);
  }
  // The rounds with an error, by kind and cause (counts and fixed words only).
  const week = encodeURIComponent(new Date(Date.now() - 8 * DAY).toISOString());
  const errored = await all(`jobs?select=last_error,updated_at&status=eq.needs_help&help_reason=eq.error&updated_at=gte.${week}&order=id.asc`);
  for (const line of roundErrors({ runs, errored })) console.log(line);
  // The event log, where it exists (migration 20261128090000): figures that a
  // recheck cannot move. Two windows, so a week can be set against the last.
  // The detail (20261129150000) says who sent each; without the column the
  // postings' own apply_mode does.
  let res = await fetch(`${SUPABASE_URL}/rest/v1/job_events?select=job_id,kind,at,detail&at=gte.${month}&order=id.asc&limit=50000`, { headers });
  if (!res.ok) res = await fetch(`${SUPABASE_URL}/rest/v1/job_events?select=job_id,kind,at&at=gte.${month}&order=id.asc&limit=50000`, { headers });
  if (res.ok) {
    const logged = await res.json();
    // The stages and the fast lane are the engine's: a "sent" that was the
    // person's own is not one of its steps.
    const events = engineEvents(logged, jobs);
    // What came before the log is the historical baseline (the figures
    // above, from the postings); the log's figures are only from when it began.
    console.log(logSpan(logged));
    const week = funnel(logged, Date.now(), 7, jobs);
    const prior = funnel(logged.filter((e) => Date.now() - Date.parse(e.at) > 7 * DAY), Date.now() - 7 * DAY, 7, jobs);
    console.log(week.line);
    console.log(stages(events));
    console.log(fastLane(events, jobs));
    console.log(week.coverage);
    console.log(`the week before: ${prior.line.replace(/^funnel, 7 days, by when each step happened: /, "")}`);
  } else console.log("funnel: the event log is not there yet (migration 20261128090000)");
}

if (process.env.SCORECARD_IMPORT_ONLY !== "1") main().catch((e) => { console.error(`scorecard: ${String(e?.message ?? e).slice(0, 120)}`); process.exit(1); });
