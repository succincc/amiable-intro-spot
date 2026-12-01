/**
 * maintreg.mjs: the maintenance registry (Workstream 16) and the day's
 * operations report (Workstream 27), fc/ops.
 *
 * The registry classifies what is failing, from three sources this program
 * already has: GitHub's record of the workflows' runs (public), each
 * person's stored outcomes (exact counts by HEAD request, and a column or
 * two of small row sets: never a note, a name, an address or a value), and
 * the per-person summaries other steps keep in panel_summary (watchdog.mjs,
 * catsummary.mjs). Each entry: severity, cause, recoverability, how many
 * people it touches, the counts it rests on, and the engineering
 * recommendation. It performs nothing: where an existing automatic path
 * already recovers a class it is named, and that path runs where it always
 * has (no new recovery action).
 *
 * The day's report (--daily) is built from the same counts and the kept
 * summaries: no new heavy query. Each figure is labelled "production" (a
 * count in the production database or GitHub's record), "estimate", or
 * "not measured" where no source exists; nothing synthetic is mixed in.
 *
 *   node --import ./quiet.mjs --import ./dbuse.mjs maintreg.mjs [--daily]
 *
 * Signs in once as the owner and acts for each approved member through
 * x-act-as (as forusers.mjs does), so every count is that person's own
 * rows under row-level security. With APPLY=true and MAINT_SAVE=1 the
 * registry (owner's row) and the day's figures (each person's row) are kept
 * in panel_summary beside the parts already there. Writes the registry as
 * JSON and the report as Markdown to the run's summary
 * (GITHUB_STEP_SUMMARY). Prints counts only.
 */
import { actAsFor, signInBody } from "./enginecreds.mjs";
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { guardLogs } from "./quiet.mjs";
guardLogs();

const H = 3_600_000;

// ---------------------------------------------------------------------------
// Schedules: did each timed workflow's cron fire?
// ---------------------------------------------------------------------------

/** One cron field's allowed values, or null for "*". Handles a, a-b, a,b, * /n and a-b/n. Pure. */
export function cronField(f, lo, hi) {
  if (f === "*") return null;
  const out = new Set();
  for (const part of String(f).split(",")) {
    const [range, stepS] = part.split("/");
    const step = Number(stepS ?? 1) || 1;
    let a = lo, b = hi;
    if (range !== "*") { const [x, y] = range.split("-"); a = Number(x); b = y != null ? Number(y) : stepS ? hi : a; }
    for (let v = a; v <= b; v += step) out.add(v);
  }
  return out;
}

/** Whether a five-field cron (UTC) fires at a minute: day-of-week 7 is Sunday; with both day fields restricted, either matches (cron's rule). Pure. */
export function cronMatches(expr, d) {
  const [mi, ho, dom, mo, dow] = String(expr).trim().split(/\s+/);
  const ok = (set, v) => set == null || set.has(v);
  const days = cronField(dom, 1, 31);
  const wd = cronField(dow, 0, 7);
  if (wd?.has(7)) wd.add(0);
  const dayOk = days && wd ? days.has(d.getUTCDate()) || wd.has(d.getUTCDay()) : ok(days, d.getUTCDate()) && ok(wd, d.getUTCDay());
  return ok(cronField(mi, 0, 59), d.getUTCMinutes()) && ok(cronField(ho, 0, 23), d.getUTCHours()) && dayOk && ok(cronField(mo, 1, 12), d.getUTCMonth() + 1);
}

/** How many times a cron fires in [from, to). Pure. */
export function expectedFirings(expr, from, to) {
  let n = 0;
  const start = Math.ceil(from / 60_000) * 60_000;
  for (let t = start; t < to; t += 60_000) if (cronMatches(expr, new Date(t))) n++;
  return n;
}

/** The live crons of a workflow file (commented-out lines are not schedules). Pure. */
export function schedulesIn(yml) {
  const out = [];
  for (const line of String(yml ?? "").split("\n")) {
    const m = /^\s*-\s*cron:\s*["']([^"']+)["']/.exec(line);
    if (m) out.push(m[1]);
  }
  return out;
}

/**
 * Per workflow over a window: runs by event and conclusion, and for a timed
 * one how many firings its crons call for against how many timed runs
 * GitHub started. runs: GitHub's run objects ({ name, path, event,
 * status, conclusion, created_at, run_started_at, updated_at }); crons: Map
 * file -> [cron]. Pure.
 */
export function workflowStats(runs, crons, { from, to }) {
  const out = {};
  for (const r of runs ?? []) {
    const t = Date.parse(r.created_at ?? "");
    if (!(t >= from && t < to)) continue;
    const file = path.basename(String(r.path ?? r.name ?? "unknown"));
    const w = (out[file] ??= { runs: 0, byEvent: {}, byConclusion: {}, minutes: 0, expected: 0, timed: 0 });
    w.runs++;
    w.byEvent[r.event] = (w.byEvent[r.event] ?? 0) + 1;
    const c = r.status === "completed" ? r.conclusion ?? "none" : r.status;
    w.byConclusion[c] = (w.byConclusion[c] ?? 0) + 1;
    if (r.event === "schedule") w.timed++;
    const a = Date.parse(r.run_started_at ?? r.created_at ?? ""), b = Date.parse(r.updated_at ?? "");
    if (r.status === "completed" && b > a) w.minutes += (b - a) / 60_000;
  }
  for (const [file, list] of crons ?? []) {
    const w = (out[file] ??= { runs: 0, byEvent: {}, byConclusion: {}, minutes: 0, expected: 0, timed: 0 });
    w.expected = list.reduce((n, c) => n + expectedFirings(c, from, to), 0);
  }
  for (const w of Object.values(out)) w.minutes = Math.round(w.minutes);
  return out;
}

// ---------------------------------------------------------------------------
// The registry.
// ---------------------------------------------------------------------------

/** Thresholds, each a documented default (docs/MAINTENANCE.md) and configurable by environment. */
export function thresholds(env = {}) {
  const n = (k, d) => (Number.isFinite(Number(env[k])) && env[k] !== "" && env[k] != null ? Number(env[k]) : d);
  return {
    failRateHigh: n("MAINT_FAIL_RATE_HIGH", 0.25),
    scheduleFloor: n("MAINT_SCHEDULE_FLOOR", 0.5),
    adapterStops: n("MAINT_ADAPTER_STOPS", 5),
    loginStops: n("MAINT_LOGIN_STOPS", 3),
    staleQueueH: n("MAINT_STALE_QUEUE_H", 72),
    mailStaleH: n("MAINT_MAIL_STALE_H", 6),
    cacheRisk: n("MAINT_CACHE_RISK", 0.8),
  };
}

const SEV = ["critical", "high", "medium", "low"];

/**
 * The registry's entries from the signals. sig: { window_h, workflows
 * (workflowStats), people: [{ stale_claims, interrupted, login_stops,
 * stops_by_ats, sent_by_ats, companies, companies_failing, mail, google_error,
 * accounts_by_status, queued, queued_untouched, watchdog }], cache: { used,
 * limit } }. Pure.
 */
export function registryEntries(sig, env = {}) {
  const t = thresholds(env);
  const people = sig.people ?? [];
  const wf = sig.workflows ?? {};
  const out = [];
  const add = (e) => out.push({ affected_people: 0, auto: "none", ...e });
  const who = (f) => people.filter(f).length;

  // Scheduler interruptions: a timed workflow whose cron called for runs GitHub did not start.
  for (const [file, w] of Object.entries(wf)) {
    if (!w.expected) continue;
    const ratio = w.timed / w.expected;
    if (ratio >= t.scheduleFloor) continue;
    add({
      id: `scheduler:${file}`, area: "scheduler", severity: w.timed === 0 && w.expected >= 2 ? "high" : "medium",
      cause: w.timed === 0 ? "the cron never fired in the window: every run was started some other way" : "the cron fired less than its schedule calls for",
      recoverability: "engineering", evidence: { expected: w.expected, timed: w.timed, by_event: w.byEvent },
      recommendation: "GitHub drops or delays timed runs under load and disables a public repository's schedules after 60 days without a commit to the default branch; confirm the workflow is enabled, move the minute off busy marks, and keep a dispatch fallback from a workflow that does fire (watch.yml).",
    });
  }
  // Stalled or failing workflows.
  for (const [file, w] of Object.entries(wf)) {
    const done = Object.entries(w.byConclusion).filter(([c]) => !["in_progress", "queued", "waiting", "pending", "requested"].includes(c)).reduce((a, [, n]) => a + n, 0);
    const bad = (w.byConclusion.failure ?? 0) + (w.byConclusion.timed_out ?? 0) + (w.byConclusion.startup_failure ?? 0);
    const cancelled = w.byConclusion.cancelled ?? 0;
    if (done >= 2 && bad / done >= t.failRateHigh) {
      add({
        id: `workflow-failing:${file}`, area: "workflow", severity: /^(apply|mail|measure)\.yml$/.test(file) ? "high" : "medium",
        cause: "a large share of its runs failed or timed out", recoverability: "engineering",
        evidence: { completed: done, failed_or_timed_out: bad, by_conclusion: w.byConclusion },
        recommendation: "Read the failing step of the latest failed run (gh api .../actions/jobs/<id>/logs); a step that fails every run is a defect, a step that fails sometimes is usually the database or a portal (see the database and adapter entries).",
      });
    }
    if (file === "apply.yml" && cancelled > 0) {
      add({
        id: "workflow-interrupted:apply.yml", area: "workflow", severity: "medium",
        cause: "application rounds cancelled before they ended: a posting in hand may be left without an outcome", recoverability: "automatic (existing path)",
        auto: "apply.mjs round start: a claim left over 90 minutes is offered again with no press on record, or set out as sent-unconfirmed with one (never resent)",
        evidence: { cancelled, completed: done },
        recommendation: "Cancelled rounds are usually a newer round superseding (concurrency) or a person stopping one; if they recur, check the round's time budget against the job's timeout.",
      });
    }
  }
  // Stale claims (stalled workflows inside the database).
  const stale = people.reduce((a, p) => a + (p.stale_claims ?? 0), 0);
  if (stale) add({ id: "queue:stale-claims", area: "queue", severity: "medium", cause: "postings claimed over 90 minutes ago with no outcome written", recoverability: "automatic (existing path)", auto: "apply.mjs round start (leftInHand): no press on record, offered again; a press on record, set out as sent-unconfirmed and never resent", affected_people: who((p) => p.stale_claims > 0), evidence: { postings: stale }, recommendation: "If they persist across rounds, the leading lane is not running (watch.yml hold, or LEADS_THE_ROUND off): only that lane releases them." });
  const interrupted = people.reduce((a, p) => a + (p.interrupted ?? 0), 0);
  if (interrupted) add({ id: "queue:interrupted", area: "queue", severity: "low", cause: "runs stopped mid-application in the window (whether sent is unknown)", recoverability: "person", affected_people: who((p) => p.interrupted > 0), evidence: { postings: interrupted }, recommendation: "Never resent from here; the person checks for a receipt. Reduce by keeping rounds inside their time budget." });
  // Stale queues.
  const untouched = people.reduce((a, p) => a + (p.queued_untouched ?? 0), 0);
  if (untouched) add({ id: "queue:stale", area: "queue", severity: untouched >= 50 ? "high" : "medium", cause: `queued postings untouched for over ${t.staleQueueH} hours`, recoverability: "engineering", affected_people: who((p) => p.queued_untouched > 0), evidence: { postings: untouched, queued: people.reduce((a, p) => a + (p.queued ?? 0), 0) }, recommendation: "The watchdog's never_claimed classes say which: autopilot off (the person's switch), cap reached, lane starved, or no round running (the temporary hold). Fix the cause; never widen the cap." });
  // Broken adapters / changed forms: many stops of one system and nothing sent on it.
  const byAts = {}, sentAts = {};
  for (const p of people) {
    for (const [a, n] of Object.entries(p.stops_by_ats ?? {})) byAts[a] = (byAts[a] ?? 0) + n;
    for (const [a, n] of Object.entries(p.sent_by_ats ?? {})) sentAts[a] = (sentAts[a] ?? 0) + n;
  }
  for (const [a, n] of Object.entries(byAts)) {
    if (n < t.adapterStops) continue;
    const s = sentAts[a] ?? 0;
    add({ id: `adapter:${a}`, area: "adapter", severity: s === 0 ? "high" : "medium", cause: s === 0 ? "no form found or an error on many postings of one hiring system, nothing sent on it: a broken adapter or a changed form" : "many no-form or error stops on one hiring system while some still go", recoverability: "engineering", affected_people: who((p) => (p.stops_by_ats?.[a] ?? 0) > 0), evidence: { stops: n, sent: s }, recommendation: "Rehearse one posting of the system (apply.yml dry run, ATS_ONLY) and compare its page with the adapter's selectors; refixed.mjs offers the parked ones again once the fix lands." });
  }
  // Repeated sign-in failures; credentials (counts only).
  const login = people.reduce((a, p) => a + (p.login_stops ?? 0), 0);
  if (login >= t.loginStops) add({ id: "signin:repeated", area: "sign-in", severity: "medium", cause: "postings parked at a portal's sign-in in the window", recoverability: "engineering", affected_people: who((p) => p.login_stops > 0), evidence: { postings: login }, recommendation: "signinagain.mjs bounds the second pass; a portal that refuses a saved account repeatedly needs the account-page reader checked, never more attempts." });
  const failedAcc = people.reduce((a, p) => a + Object.entries(p.accounts_by_status ?? {}).filter(([s]) => s !== "active").reduce((x, [, n]) => x + n, 0), 0);
  if (failedAcc) add({ id: "signin:accounts", area: "sign-in", severity: "low", cause: "portal accounts on record not active", recoverability: "engineering", affected_people: who((p) => Object.keys(p.accounts_by_status ?? {}).some((s) => s !== "active")), evidence: { accounts: failedAcc }, recommendation: "Counts only; the applier resets or recreates where its rules allow. Never print an address or a password." });
  const expired = who((p) => p.google_error);
  if (expired) add({ id: "credentials:mailbox", area: "credentials", severity: "high", cause: "a mailbox grant with an error on record (expired or revoked)", recoverability: "person", affected_people: expired, evidence: { people: expired }, recommendation: "The person reconnects Gmail in Settings; receipts and replies are not read until then. Count only: no token or address is read." });
  // Mail processing.
  const mailBad = who((p) => p.mail && (p.mail.status === "error" || (p.mail.hours_since != null && p.mail.hours_since > t.mailStaleH)));
  if (mailBad) add({ id: "mail:processing", area: "mail", severity: "high", cause: `the mailbox pass ended in error or has not run for over ${t.mailStaleH} hours`, recoverability: "engineering", affected_people: mailBad, evidence: { people: mailBad, workflow: wf["mail.yml"] ? { runs: wf["mail.yml"].runs, by_conclusion: wf["mail.yml"].byConclusion } : null }, recommendation: "Check mail.yml's latest run and email_sync.last_status; a failing grant shows under credentials." });
  // Discovery sources failing.
  const comp = people.reduce((a, p) => a + (p.companies ?? 0), 0), compBad = people.reduce((a, p) => a + (p.companies_failing ?? 0), 0);
  if (comp && compBad / comp >= 0.2) add({ id: "discovery:sources", area: "discovery", severity: compBad / comp >= 0.5 ? "high" : "medium", cause: "a large share of monitored employers' sources answered with an error on their last read", recoverability: "engineering", affected_people: who((p) => p.companies_failing > 0), evidence: { employers: comp, failing: compBad }, recommendation: "failclass.mjs classes the failures; a class that grows after a release is a reader defect, a scattered one is the employers' own sites." });
  // Database pressure and storage.
  const health = wf["health.yml"];
  if (health) {
    const done = Object.entries(health.byConclusion).filter(([c]) => c !== "in_progress" && c !== "queued").reduce((a, [, n]) => a + n, 0);
    const bad = (health.byConclusion.failure ?? 0) + (health.byConclusion.timed_out ?? 0);
    if (bad) add({ id: "db:reachability", area: "database", severity: bad / Math.max(1, done) >= 0.25 ? "critical" : "high", cause: "health probes that failed (the database or its edge did not answer)", recoverability: "engineering", evidence: { probes: done, failed: bad }, recommendation: "Hold timed rounds (the coordinator's hold) and read the database's own diagnostics; the engine's ceilings (AP_DB_MAX_REQUESTS) bound what each run asks." });
  }
  if (sig.cache?.limit && sig.cache.used / sig.cache.limit >= t.cacheRisk) add({ id: "storage:actions-cache", area: "storage", severity: "medium", cause: "the repository's Actions cache near its limit (older entries are evicted)", recoverability: "automatic (existing path)", auto: "measure.yml lets go of older kept texts each run", evidence: { used_mb: Math.round(sig.cache.used / 1048576), limit_mb: Math.round(sig.cache.limit / 1048576) }, recommendation: "Keep fewer description-cache entries or smaller ones." });
  return out.sort((a, b) => SEV.indexOf(a.severity) - SEV.indexOf(b.severity) || b.affected_people - a.affected_people);
}

// ---------------------------------------------------------------------------
// The day's operations report.
// ---------------------------------------------------------------------------

const fmt = (v) => (v == null ? "not measured" : v);

/**
 * The day's report as Markdown from the counts. d: { date, window_h,
 * people: [{ sent, confirmed, queued, parked, summary (panel_summary body) }],
 * workflows, entries, health, prev (yesterday's totals or null) }. Pure.
 */
export function dailyMarkdown(d) {
  const P = d.people ?? [];
  const sum = (f) => P.reduce((a, p) => a + (Number(f(p)) || 0), 0);
  const anyOf = (f) => P.some((p) => f(p) != null);
  // A count nobody's round took is not measured, never a zero.
  const measured = (f) => (anyOf(f) ? sum(f) : null);
  const label = (v) => (v == null ? "not measured" : "production");
  const sent = measured((p) => p.sent), confirmed = measured((p) => p.confirmed), queued = measured((p) => p.queued);
  const blocked = {};
  for (const p of P) for (const [k, n] of Object.entries(p.summary?.watchdog?.by_class ?? {})) blocked[k] = (blocked[k] ?? 0) + n;
  const person = sum((p) => p.summary?.watchdog?.by_class?.answer_wait) + sum((p) => p.summary?.watchdog?.by_class?.held_may_be_sent);
  const loops = sum((p) => p.summary?.watchdog?.answer_loops?.questions);
  const resumePending = anyOf((p) => p.summary?.watchdog?.resume_pending) ? sum((p) => p.summary?.watchdog?.resume_pending) : null;
  const employers = anyOf((p) => p.summary?.mine?.employer_records) ? sum((p) => p.summary?.mine?.employer_records) : null;
  const wf = d.workflows ?? {};
  const rate = (f) => { const w = wf[f]; if (!w) return "no runs"; const done = Object.entries(w.byConclusion).filter(([c]) => !["in_progress", "queued"].includes(c)).reduce((a, [, n]) => a + n, 0); const bad = (w.byConclusion.failure ?? 0) + (w.byConclusion.timed_out ?? 0); return `${bad} of ${done} failed`; };
  const h = wf["health.yml"];
  const hDone = h ? Object.entries(h.byConclusion).filter(([c]) => !["in_progress", "queued"].includes(c)).reduce((a, [, n]) => a + n, 0) : 0;
  const hOk = h?.byConclusion?.success ?? 0;
  const lines = [
    `# Operations, ${d.date} (the last ${d.window_h} hours)`,
    "",
    "Counts only. Labels: **production** (counted in the production database or GitHub's record of runs), **estimate**, **not measured** (no source yet). Nothing synthetic is included.",
    "",
    "| Figure | Value | Label |",
    "|---|---|---|",
    `| People in the round | ${P.length} | production |`,
    `| Applications submitted by ApplyNow | ${fmt(sent)} | ${label(sent)} |`,
    `| Employer-confirmed (receipts matched) | ${fmt(confirmed)} | ${label(confirmed)} |`,
    `| Qualified opportunities queued | ${fmt(queued)} | ${label(queued)} |`,
    `| Not progressing, by watchdog class | ${Object.keys(blocked).length ? Object.entries(blocked).sort((a, b) => b[1] - a[1]).map(([k, n]) => `${k} ${n}`).join(", ") : "watchdog summary not kept yet"} | ${Object.keys(blocked).length ? "production" : "not measured"} |`,
    `| Candidate interventions needed (answers, held sends) | ${Object.keys(blocked).length ? person : "not measured"} | ${Object.keys(blocked).length ? "production" : "not measured"} |`,
    `| Repeated answer-resolution failures (questions) | ${Object.keys(blocked).length ? loops : "not measured"} | ${Object.keys(blocked).length ? "production" : "not measured"} |`,
    `| Queued without a tailored resume | ${fmt(resumePending)} | ${resumePending == null ? "not measured" : "production"} |`,
    d.github === false ? "| Workflow failures | not measured (GitHub's record not read this time) | not measured |" : `| Workflow failures: apply / mail / measure / discover | ${rate("apply.yml")} / ${rate("mail.yml")} / ${rate("measure.yml")} / ${rate("discover.yml")} | production |`,
    `| Mail accuracy | not measured (no labelled sample in this report's sources) | not measured |`,
    `| Employer records (discovery) | ${fmt(employers)}${d.prev?.employers != null && employers != null ? ` (${employers - d.prev.employers >= 0 ? "+" : ""}${employers - d.prev.employers} since the last report)` : ""} | ${employers == null ? "not measured" : "production"} |`,
    d.github === false ? "| Database health (health.yml probes passed) | not measured (GitHub's record not read this time) | not measured |" : `| Database health (health.yml probes passed) | ${h ? `${hOk} of ${hDone}` : "no probes in the window"} | production |`,
    `| Database answering, share of probes (estimate: probes passed / probes) | ${hDone ? `${Math.round((hOk / hDone) * 1000) / 10}%` : "not measured"} | ${hDone ? "estimate" : "not measured"} |`,
    `| AI use and cost | $0 (free providers; premium resume calls ${fmt(d.premiumCalls)}) | ${d.premiumCalls == null ? "estimate" : "production"} |`,
    `| Security incidents | not measured (no incident source wired into this report) | not measured |`,
    "",
    `Applications are few: with counts this small, no cause is claimed for a change from one day to the next (too few to tell).`,
    "",
    "## Maintenance registry",
    "",
    d.entries?.length ? "| Severity | Area | Cause | People | Recoverability |\n|---|---|---|---|---|\n" + d.entries.map((e) => `| ${e.severity} | ${e.area} | ${e.cause} | ${e.affected_people} | ${e.recoverability} |`).join("\n") : "Nothing registered in the window.",
  ];
  return lines.join("\n");
}

// ---------------------------------------------------------------------------

async function main() {
  const env = process.env;
  const DAILY = process.argv.includes("--daily");
  const SAVE = env.MAINT_SAVE === "1" && env.APPLY === "true";
  const WINDOW_H = Math.max(1, Math.min(72, Number(env.MAINT_WINDOW_H || (DAILY ? 24 : 48))));
  const now = Date.now(), from = now - WINDOW_H * H;
  const { SUPABASE_URL, SUPABASE_ANON_KEY: ANON } = env;
  const repo = env.GITHUB_REPOSITORY || "succincc/amiable-intro-spot";
  const gh = { Accept: "application/vnd.github+json", "User-Agent": "applynow-engine", ...(env.GH_TOKEN ? { Authorization: `Bearer ${env.GH_TOKEN}` } : {}) };

  // GitHub's record of production's runs (public; the default branch only: a branch's checks are not production), at most ten pages of 100.
  const runs = [];
  let ghTotal = null;
  try {
    const since = new Date(from).toISOString().slice(0, 19);
    for (let page = 1; page <= 10; page++) {
      const r = await fetch(`https://api.github.com/repos/${repo}/actions/runs?per_page=100&page=${page}&created=%3E%3D${since}`, { headers: gh });
      if (!r.ok) break;
      const j = await r.json();
      ghTotal = j.total_count ?? ghTotal;
      runs.push(...(j.workflow_runs ?? []).map((x) => ({ path: x.path, name: x.name, event: x.event, status: x.status, conclusion: x.conclusion, created_at: x.created_at, run_started_at: x.run_started_at, updated_at: x.updated_at, head_branch: x.head_branch })));
      if ((j.workflow_runs ?? []).length < 100) break;
    }
  } catch { /* not read this time */ }
  const crons = new Map();
  try {
    for (const f of fs.readdirSync(".github/workflows").filter((x) => x.endsWith(".yml"))) {
      const c = schedulesIn(fs.readFileSync(path.join(".github/workflows", f), "utf8"));
      if (c.length) crons.set(f, c);
    }
  } catch { /* no checkout */ }
  // Where the pages did not reach the window's start, the window is what was read (its schedules counted over the same span).
  const readFrom = runs.length && ghTotal != null && runs.length < ghTotal ? Math.max(from, Math.min(...runs.map((r) => Date.parse(r.created_at)))) : from;
  // Without GitHub's record (not read this time) no schedule is judged: no evidence is not a missed run.
  const workflows = workflowStats(runs.filter((r) => (r.head_branch ?? "main") === "main"), ghTotal == null ? new Map() : crons, { from: readFrom, to: now });
  let cache = null;
  try {
    const u = await (await fetch(`https://api.github.com/repos/${repo}/actions/cache/usage`, { headers: gh })).json();
    if (Number.isFinite(u?.active_caches_size_in_bytes)) cache = { used: u.active_caches_size_in_bytes, limit: 10 * 1024 ** 3 };
  } catch { cache = null; }

  // The database: one sign-in, each person through x-act-as.
  const sign = await fetch(`${SUPABASE_URL}/auth/v1/token?grant_type=password`, { method: "POST", headers: { apikey: ANON, "Content-Type": "application/json" }, body: signInBody(env) });
  if (!sign.ok) throw new Error(`Sign-in failed ${sign.status}`);
  const token = (await sign.json()).access_token;
  const base = { apikey: ANON, Authorization: `Bearer ${token}`, "Content-Type": "application/json" };
  const db = async (p, actAs, init = {}) => {
    const r = await fetch(`${SUPABASE_URL}/rest/v1/${p}`, { ...init, headers: { ...base, ...(actAsFor(actAs) ? { "x-act-as": actAsFor(actAs) } : {}), ...(init.headers || {}) } });
    if (!r.ok) throw new Error(`DB ${r.status}`);
    const t = await r.text();
    return t ? JSON.parse(t) : null;
  };
  const count = async (p, actAs) => {
    try {
      const r = await fetch(`${SUPABASE_URL}/rest/v1/${p}`, { method: "HEAD", headers: { ...base, ...(actAsFor(actAs) ? { "x-act-as": actAsFor(actAs) } : {}), Prefer: "count=exact" } });
      return r.ok ? Number(String(r.headers.get("content-range") ?? "").split("/")[1]) : null;
    } catch { return null; }
  };
  // The people forusers.mjs would run (workspaces ready, a profile under x-act-as, a valid id), the owner's own id left out.
  process.env.FORUSERS_IMPORT_ONLY = "1";
  const { others } = await import("./forusers.mjs");
  const ownId = await db("profile?id=eq.1&select=user_id", null).then((r) => r?.[0]?.user_id ?? null).catch(() => null);
  const members = (await others().catch(() => [])).filter((m) => m && m !== ownId);
  const line = [null, ...members.filter((m, i) => members.indexOf(m) === i)];
  const iso = (t) => encodeURIComponent(new Date(t).toISOString());
  const SENT = "submitted_at=not.is.null&or=(apply_mode.is.null,apply_mode.not.in.(by_hand,found_applied))";
  const tally = (rows, k) => { const o = {}; for (const r of rows ?? []) { const v = String(r?.[k] ?? "none"); o[v] = (o[v] ?? 0) + 1; } return o; };
  const people = [];
  for (const who of line) {
    const p = {};
    p.stale_claims = await count(`jobs?status=eq.applying&updated_at=lt.${iso(now - 90 * 60_000)}&select=id`, who);
    p.interrupted = await count(`jobs?help_reason=eq.interrupted&updated_at=gte.${iso(from)}&select=id`, who);
    p.login_stops = await count(`jobs?status=eq.needs_help&help_reason=eq.login&updated_at=gte.${iso(from)}&select=id`, who);
    p.stops_by_ats = tally(await db(`jobs?status=eq.needs_help&help_reason=in.(no_form,error)&updated_at=gte.${iso(from)}&select=ats&limit=1000`, who).catch(() => []), "ats");
    p.sent_by_ats = tally(await db(`jobs?submitted_at=gte.${iso(from)}&select=ats&limit=1000`, who).catch(() => []), "ats");
    p.queued = await count("jobs?status=eq.queued&select=id", who);
    p.queued_untouched = await count(`jobs?status=eq.queued&updated_at=lt.${iso(now - thresholds(env).staleQueueH * H)}&select=id`, who);
    p.companies = await count("companies?select=id&enabled=is.true", who);
    p.companies_failing = await count("companies?select=id&enabled=is.true&last_error=not.is.null", who);
    const [mail] = (await db("email_sync?select=last_status,last_run_at&limit=1", who).catch(() => null)) ?? [];
    p.mail = mail ? { status: mail.last_status ?? null, hours_since: mail.last_run_at ? Math.round((now - Date.parse(mail.last_run_at)) / H) : null } : null;
    p.google_error = ((await count("google_tokens?last_error=not.is.null&select=id", who)) ?? 0) > 0;
    p.accounts_by_status = tally(await db("site_accounts?select=status&limit=1000", who).catch(() => []), "status");
    if (DAILY) {
      p.sent = await count(`jobs?${SENT}&submitted_at=gte.${iso(from)}&select=id`, who);
      p.confirmed = await count(`jobs?confirmed_at=gte.${iso(from)}&select=id`, who);
      const [s] = (await db("panel_summary?select=body,as_of", who).catch(() => null)) ?? [];
      p.summary = s?.body ?? null;
      p.premium = await count(`resume_usage?at=gte.${iso(from)}&select=id`, who);
    }
    people.push(p);
  }
  const sig = { window_h: WINDOW_H, workflows, people, cache };
  const entries = registryEntries(sig, env);
  const runsHours = Math.round(((now - readFrom) / H) * 10) / 10;
  const registry = { v: 1, as_of: new Date(now).toISOString(), source: "production measurement", window_h: WINDOW_H, github_read: ghTotal != null, runs_window_h: runsHours, people: line.length, entries, auto_performed: [] };
  console.log(`maintenance registry: ${entries.length} entr${entries.length === 1 ? "y" : "ies"} over ${WINDOW_H} hours for ${line.length} people; GitHub runs read ${runs.length} of ${ghTotal ?? "?"} (covering ${runsHours} hours)`);
  for (const e of entries) console.log(`  [${e.severity}] ${e.id}: ${e.cause} (people ${e.affected_people}; ${e.recoverability}) ${JSON.stringify(e.evidence)}`);
  console.log("  recovery performed by the registry: none (existing automatic paths named per entry run where they always do)");
  const out = env.GITHUB_STEP_SUMMARY;
  const write = (s) => { if (out) { try { fs.appendFileSync(out, `${s}\n`); } catch { /* no summary file */ } } };
  write(`## Maintenance registry (machine-readable)\n\n\`\`\`json\n${JSON.stringify(registry, null, 1)}\n\`\`\`\n`);

  let report = null;
  if (DAILY) {
    const [own] = (await db("panel_summary?select=body", null).catch(() => null)) ?? [];
    const prev = own?.body?.daily?.all ?? null;
    const premium = people.some((p) => p.premium != null) ? people.reduce((a, p) => a + (p.premium ?? 0), 0) : null;
    report = dailyMarkdown({ date: new Date(now).toISOString().slice(0, 10), window_h: WINDOW_H, people, workflows, entries, prev, premiumCalls: premium, github: ghTotal != null });
    console.log(report.split("\n").filter((l) => l.startsWith("|") && !l.startsWith("|---")).join("\n"));
    write(report);
  }
  if (SAVE) {
    const keep = async (who, key, part) => {
      try {
        const [prev] = (await db("panel_summary?select=body", who)) ?? [];
        return (await db("rpc/save_panel_summary", who, { method: "POST", body: JSON.stringify({ p_body: { ...(prev?.body ?? {}), [key]: part } }) })) === true;
      } catch { return false; }
    };
    const ok = await keep(null, "maintenance", registry);
    let daily = 0;
    if (DAILY) {
      for (const [i, who] of line.entries()) {
        const p = people[i];
        const employers = p.summary?.mine?.employer_records ?? null;
        const part = { v: 1, as_of: registry.as_of, source: "production measurement", totals: { sent: p.sent, confirmed: p.confirmed, queued: p.queued, employers } };
        // The owner's row also keeps everyone's totals: the next report's "since the last report".
        if (i === 0) part.all = { sent: people.reduce((a, x) => a + (x.sent ?? 0), 0), confirmed: people.reduce((a, x) => a + (x.confirmed ?? 0), 0), queued: people.reduce((a, x) => a + (x.queued ?? 0), 0), employers: people.some((x) => x.summary?.mine?.employer_records != null) ? people.reduce((a, x) => a + (x.summary?.mine?.employer_records ?? 0), 0) : null };
        if (await keep(who, "daily", part)) daily++;
      }
    }
    console.log(`  kept: registry ${ok ? "yes" : "no (panel_summary or save_panel_summary not on this database)"}${DAILY ? `; the day's figures for ${daily} of ${line.length} people` : ""}`);
  } else {
    console.log("  nothing kept (MAINT_SAVE=1 with APPLY=true keeps the registry and the day's figures in panel_summary)");
  }
}

const isMain = (() => { try { return import.meta.url === pathToFileURL(path.resolve(process.argv[1] ?? "")).href; } catch { return false; } })();
if (isMain && process.env.MAINTREG_IMPORT_ONLY !== "1") main().catch((e) => { console.error(`maintreg: ${String(e?.message ?? e).slice(0, 120)}`); process.exit(1); });
