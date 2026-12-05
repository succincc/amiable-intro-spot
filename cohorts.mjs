// What became of the applications sent, cohort by cohort, with the
// uncertainty stated: the outcome feedback the ranking and the resumes are
// to be judged on, once there is enough of it.
//
//   node forusers.mjs cohorts.mjs        (COHORT_DAYS, default 365)
//
// Builds on effectiveness.mjs (what each application was when it went, from
// its "sent" event; the outcome of each from the mailbox's categories) and
// adds what it lacked: a response window (an application under 14 or 30 days
// old has not had time to be answered, and is counted as too young rather
// than as silence), 95% Wilson intervals instead of bare percentages, the
// 3-5% interview target band, and the cohorts the employment workstream
// asked for (seniority, industry where known, hour and weekday applied, pay
// against the floor, the qualification-match band).
//
// Below FLOOR applications old enough to judge, a cohort says "too few to
// tell" and prints no rate. Nothing here ranks, penalises or changes
// anything: with a handful of interviews, a difference between cohorts is
// chance until shown otherwise.
//
// Second part: the claim order with and without the fit adjustment
// (fitrank.mjs) over the postings queued now, in counts only.
//
// Reads only. Counts only: no title, name, employer or text is printed.
import { aliasFor } from "./quiet.mjs";
import { familyOf } from "./outcomes.mjs";
import { asSent, outcomeOf } from "./effectiveness.mjs";
import { DAY, ours, sentBy, since, signedIn } from "./reporting.mjs";
import { payPreference, postingPay } from "./pay.mjs";
import { GENERIC, fitOrder, orderChange, personContext, postingLevel } from "./fitrank.mjs";
import { requirementTerms } from "./ats.mjs";
import { textInfo } from "./fitrank.mjs";
import { DescCache, readStamps, readTexts } from "./descache.mjs";
import { arrangeForPosting, renderResume, sourceCarries, structureResume, supportedBy } from "./tailor.mjs";
import { rolesFromResume } from "./resumeread.mjs";

/** The fewest applications old enough to judge before a cohort's rate is printed. */
export const FLOOR = 30;
/** The response windows, in days. */
export const WINDOWS = [14, 30];
/** The interview rate the engine is aiming for. */
export const TARGET = { lo: 0.03, hi: 0.05 };

const SENT = new Set(["applied", "interview", "offer", "rejected"]);
const ts = (iso) => { const x = Date.parse(iso ?? ""); return Number.isFinite(x) ? x : null; };

/** 95% Wilson score interval for k of n: { p, lo, hi }, or null for n = 0. */
export function wilson(k, n, z = 1.96) {
  if (!n) return null;
  const p = k / n;
  const d = 1 + (z * z) / n;
  const c = (p + (z * z) / (2 * n)) / d;
  const h = (z * Math.sqrt((p * (1 - p)) / n + (z * z) / (4 * n * n))) / d;
  return { p, lo: Math.max(0, c - h), hi: Math.min(1, c + h) };
}

const pct = (x) => `${Math.round(x * 1000) / 10}%`;

/** Where an interval lies against the target band. */
export function againstTarget(ci, target = TARGET) {
  if (!ci) return "nothing to judge yet";
  if (ci.hi < target.lo) return "below the target band";
  if (ci.lo > target.hi) return "above the target band";
  if (ci.lo >= target.lo && ci.hi <= target.hi) return "within the target band";
  return "overlaps the target band (cannot tell)";
}

const SENIORITY = ["intern", "entry or junior", "mid", "senior, lead or manager", "director or above"];
// Named here so the printed words are this program's own (quiet.mjs prints nothing else).
const WEEKDAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
const ET = new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", hour: "numeric", hour12: false, weekday: "short" });
const etOf = (iso) => {
  const x = ts(iso);
  if (x === null) return null;
  const parts = Object.fromEntries(ET.formatToParts(new Date(x)).map((p) => [p.type, p.value]));
  return { hour: Number(parts.hour) % 24, day: parts.weekday };
};

/** Each cohort's label for one application. `r` = { j, s, o, detail, perFirm, floor }. */
export const COHORTS = {
  "hiring system": (r) => r.j.ats ?? "own site",
  "kind of job (title family)": (r) => familyOf(r.j.title),
  industry: (r) => (r.j.industry ? String(r.j.industry).toLowerCase().slice(0, 24) : "not recorded"),
  seniority: (r) => SENIORITY[postingLevel(r.j.title)],
  "posting age when applied": (r) => {
    const a = ts(r.j.applied_at), p = ts(r.j.posted_at);
    if (a === null || p === null || a < p) return "not dated";
    const d = (a - p) / DAY;
    return d <= 2 ? "0-2 days" : d <= 7 ? "3-7 days" : d <= 14 ? "8-14 days" : d <= 30 ? "15-30 days" : "over 30 days";
  },
  "hour applied (ET)": (r) => {
    const e = etOf(r.j.applied_at);
    if (!e) return "not recorded";
    return e.hour < 6 ? "00-05" : e.hour < 9 ? "06-08" : e.hour < 12 ? "09-11" : e.hour < 15 ? "12-14" : e.hour < 18 ? "15-17" : "18-23";
  },
  "weekday applied (ET)": (r) => { const d = etOf(r.j.applied_at)?.day; return WEEKDAYS.includes(d) ? d : "not recorded"; },
  resume: (r) => (r.s.resume === "none saved" ? "the general one" : `written for the posting${r.s.resumeAt ? ` (${r.s.resumeAt})` : ""}`),
  "pay against the floor": (r) => {
    const pay = postingPay(r.j);
    if (!r.floor) return "no floor set";
    if (!pay) return "pay not stated";
    if (pay.max !== null && pay.max < r.floor) return "below the floor";
    if (pay.min !== null && pay.min >= r.floor) return "meets the floor";
    return "range spans the floor";
  },
  "score against the bar": (r) => r.s.band,
  "qualification match (resume to requirements)": (r) => (r.j.ats_match == null ? "not measured" : r.j.ats_match >= 80 ? "80%+" : r.j.ats_match >= 60 ? "60-79%" : "under 60%"),
  "applications to the same employer": (r) => { const n = r.perFirm[aliasFor(r.j.company)]; return n === 1 ? "the only one" : n <= 3 ? "2-3" : "4 or more"; },
  "where it was found": (r) => String(r.j.source ?? "not recorded").toLowerCase().slice(0, 24),
  // What the resume sent was (resumemode.mjs, from the run's record): its mode and how it read back.
  "resume mode (as sent)": (r) => (r.rec ? String(r.rec.mode ?? "not recorded") : "not recorded (sent before resume records)"),
  // How it was sent (Workstream 14): the engine alone, or with the person at a human check (the extension).
  "how it was sent": (r) => (sentBy(r.j, r.detail) === "assisted" ? "with the person at a human check" : "the engine alone"),
  "resume file (as sent)": (r) => (r.rec?.exact ? String(r.rec.fileKind ?? "unknown") : "not recorded (before resume versions)"),
  "resume model requests (as sent)": (r) => (r.rec?.exact ? (r.rec.modelRequests > 0 ? "the shared model asked" : "in-house only") : "not recorded (before resume versions)"),
  "resume read-back": (r) => (!r.rec?.read ? "not recorded" : r.rec.read.ok ? "passed" : "did not pass (own resume sent)"),
  "resume coverage of the essential requirements": (r) => {
    const e = r.rec?.ess;
    if (!Array.isArray(e) || !e[1]) return "not measured";
    const p = e[0] / e[1];
    return p >= 0.8 ? "80%+" : p >= 0.5 ? "50-79%" : "under 50%";
  },
};

/**
 * Each application's resume record (resumemode.mjs resumeRecordOf), from the
 * apply runs' detail, newest last; a job on the premium ledger is premium
 * whichever run sent it (written ahead of time by pretailor.mjs). Pure.
 */
export function resumeRecordsFrom(runs = [], usage = []) {
  const out = {};
  for (const run of runs ?? []) for (const [id, rec] of Object.entries(run?.detail?.resumes ?? {})) if (rec && typeof rec === "object") out[id] = rec;
  for (const u of usage ?? []) if (u?.job_id && out[u.job_id]) out[u.job_id] = { ...out[u.job_id], mode: "premium", provider: "openai" };
  return out;
}

/**
 * The exact resume each application went with (resume_submissions, migration
 * 20261204130000, resumesubmit.mjs): the last file put in the application's
 * box (a posting with submitted_at is never attached to again), in the shape
 * of a run's resume record, over what the run's detail said. Pure.
 */
export function resumeRecordsFromSubmissions(rows = [], base = {}) {
  const out = { ...base };
  for (const r of rows ?? []) {
    if (!r?.job_id) continue;
    const c = r.checks && typeof r.checks === "object" ? r.checks : {};
    out[r.job_id] = { ...(base[r.job_id] ?? {}), mode: r.mode ?? base[r.job_id]?.mode, fileKind: r.file_kind ?? null, modelRequests: Number(r.model_requests ?? 0), ...(c.read ? { read: c.read } : {}), ...(c.ess ? { ess: c.ess } : {}), exact: true };
  }
  return out;
}

/** Resume quality, counts only (resume_submissions rows). Never a cause: a count is not an effect. Pure. */
export function resumeQualityLines(rows = []) {
  const list = rows ?? [];
  if (!list.length) return ["resume versions (resume_submissions): none recorded in this window (or no table on this database)"];
  const by = (f) => { const m = {}; for (const r of list) { const k = f(r); m[k] = (m[k] ?? 0) + 1; } return Object.entries(m).sort((a, b) => b[1] - a[1]).map(([k, n]) => `${k} ${n}`).join(", "); };
  const jobs = new Set(list.map((r) => r.job_id)).size;
  const read = list.filter((r) => r.checks?.read);
  const ess = list.filter((r) => Array.isArray(r.checks?.ess) && r.checks.ess[1]);
  const sum = (f) => list.reduce((a, r) => a + (Number(f(r)) || 0), 0);
  return [
    `resume versions (resume_submissions): ${list.length} file(s) attached to ${jobs} application(s); mode: ${by((r) => r.mode ?? "unknown")}; file: ${by((r) => r.file_kind ?? "unknown")}`,
    `resume quality: read back clean ${read.filter((r) => r.checks.read.ok).length}/${read.length}, claims found ${read.reduce((a, r) => a + (Number(r.checks.read.claims) || 0), 0)}; essential requirements shown ${ess.reduce((a, r) => a + r.checks.ess[0], 0)}/${ess.reduce((a, r) => a + r.checks.ess[1], 0)}; shared-model requests for these resumes ${sum((r) => r.model_requests)} (${list.filter((r) => (r.model_requests ?? 0) > 0).length} file(s) asked the model)`,
  ];
}

/** The counts of one cohort. Pure. */
export function tally(list, now = Date.now()) {
  const age = (r) => (now - ts(r.j.applied_at)) / DAY;
  const c = (f) => list.filter(f).length;
  const old14 = list.filter((r) => age(r) >= WINDOWS[0]);
  const iv14 = old14.filter((r) => r.o.interview).length;
  return {
    n: list.length,
    receipts: c((r) => r.o.receipt),
    responses: c((r) => r.o.answered),
    rejections: c((r) => r.o.rejected),
    interviews: c((r) => r.o.interview),
    offers: c((r) => r.o.offer),
    young14: c((r) => age(r) < WINDOWS[0]),
    young30: c((r) => age(r) < WINDOWS[1]),
    judged: old14.length,
    judgedInterviews: iv14,
    ci: old14.length >= FLOOR ? wilson(iv14, old14.length) : null,
    // apx-rec: the employer response rate over the same applications old enough to judge, with its interval.
    judgedResponses: old14.filter((r) => r.o.answered).length,
    rci: old14.length >= FLOOR ? wilson(old14.filter((r) => r.o.answered).length, old14.length) : null,
  };
}

/** One cohort's line. */
export function tallyLine(t) {
  const head = `${t.n} sent: receipt ${t.receipts}, employer response ${t.responses}, rejected ${t.rejections}, interview ${t.interviews}, offer ${t.offers}; too young to judge: ${t.young14} under 14 d, ${t.young30} under 30 d`;
  if (!t.ci) return `${head}; interview rate: too few to tell (${t.judged} old enough, fewer than ${FLOOR}); response rate: too few to tell`;
  const resp = t.rci ? `; response rate ${t.judgedResponses}/${t.judged} = ${pct(t.rci.p)} [95% ${pct(t.rci.lo)}-${pct(t.rci.hi)}]` : "";
  return `${head}; interview rate ${t.judgedInterviews}/${t.judged} = ${pct(t.ci.p)} [95% ${pct(t.ci.lo)}-${pct(t.ci.hi)}]${resp}`;
}

/** apx-rec: the maturity band of an application (its age): no rate is ever drawn from the immature one. */
export function maturityOf(appliedAt, now = Date.now()) {
  const a = ts(appliedAt);
  if (a === null) return "not dated";
  const d = (now - a) / DAY;
  return d < WINDOWS[0] ? `under ${WINDOWS[0]} d (immature)` : d < WINDOWS[1] ? `${WINDOWS[0]}-${WINDOWS[1] - 1} d (judging)` : `${WINDOWS[1]} d and over (settled)`;
}

/** apx-rec: cohorts by maturity, each with response and interview rates and intervals; the immature band prints counts only. */
export function maturityLines(rows, now = Date.now()) {
  const g = {};
  for (const r of rows) (g[maturityOf(r.j.applied_at, now)] ??= []).push(r);
  const order = [`under ${WINDOWS[0]} d (immature)`, `${WINDOWS[0]}-${WINDOWS[1] - 1} d (judging)`, `${WINDOWS[1]} d and over (settled)`, "not dated"];
  const out = ["  by maturity (age of the application; no rate from an immature cohort):"];
  for (const k of order) {
    const list = g[k];
    if (!list?.length) continue;
    if (k.includes("immature") || k === "not dated") {
      const t = tally(list, now);
      out.push(`    ${k}: ${t.n} sent; so far: receipt ${t.receipts}, employer response ${t.responses}, rejected ${t.rejections}, interview ${t.interviews}, offer ${t.offers}; no rate: too young to tell`);
    } else out.push(`    ${k}: ${tallyLine(tally(list, now))}`);
  }
  return out;
}

/** The report's lines. Pure, so it is tested. */
export function cohortReport({ jobs = [], events = [], emails = [], bar = null, floor = null, now = Date.now(), days = 365, resumes = {} }) {
  const detail = new Map();
  for (const e of events ?? []) if (e.kind === "sent" && e.detail) detail.set(e.job_id, e.detail);
  const sent = (jobs ?? []).filter((j) => SENT.has(j.status) && ts(j.applied_at) !== null && now - ts(j.applied_at) <= days * DAY && ours(j, detail.get(j.id)));
  const perFirm = {};
  for (const j of sent) { const k = aliasFor(j.company); perFirm[k] = (perFirm[k] ?? 0) + 1; }
  const rows = sent.map((j) => ({ j, detail: detail.get(j.id), s: asSent(j, detail.get(j.id), bar), o: outcomeOf(j, emails), perFirm, floor, rec: resumes?.[j.id] ?? null }));
  const all = tally(rows, now);
  const lines = [`outcome cohorts, ${days} days, applications ApplyNow sent: ${tallyLine(all)}`];
  const allCi = wilson(all.judgedInterviews, all.judged);
  lines.push(`  overall interview rate (applications at least ${WINDOWS[0]} days old): ${all.judgedInterviews}/${all.judged}${allCi ? ` = ${pct(allCi.p)} [95% ${pct(allCi.lo)}-${pct(allCi.hi)}]` : ""}; target ${pct(TARGET.lo)}-${pct(TARGET.hi)}: ${againstTarget(allCi)}${all.judged < FLOOR ? " (too few to tell)" : ""}`);
  {
    // Before any application is old enough, what has come back so far, with its interval: a floor, not a rate.
    const ci = wilson(all.interviews, all.n);
    const ages = rows.map((r) => (now - ts(r.j.applied_at)) / DAY).sort((a, b) => a - b);
    const med = ages.length ? Math.round(ages[Math.floor(ages.length / 2)] * 10) / 10 : null;
    lines.push(`  so far, at any age (still rising as employers answer): ${all.interviews}/${all.n}${ci ? ` = ${pct(ci.p)} [95% ${pct(ci.lo)}-${pct(ci.hi)}]` : ""}; median age of an application ${med === null ? "none" : `${med} d`}, oldest ${ages.length ? Math.round(ages[ages.length - 1] * 10) / 10 : 0} d`);
  }
  {
    const old30 = rows.filter((r) => (now - ts(r.j.applied_at)) / DAY >= WINDOWS[1]);
    const k = old30.filter((r) => r.o.interview).length;
    const ci = wilson(k, old30.length);
    lines.push(`  at ${WINDOWS[1]} days: ${k}/${old30.length}${ci ? ` = ${pct(ci.p)} [95% ${pct(ci.lo)}-${pct(ci.hi)}]` : ""}; offers ${all.offers}`);
  }
  lines.push(...maturityLines(rows, now));
  for (const [name, of] of Object.entries(COHORTS)) {
    const g = {};
    for (const r of rows) (g[of(r)] ??= []).push(r);
    lines.push(`  by ${name}:`);
    for (const [k, list] of Object.entries(g).sort((a, b) => b[1].length - a[1].length)) lines.push(`    ${k}: ${tallyLine(tally(list, now))}`);
  }
  lines.push(all.interviews < 10
    ? `  conclusion: none drawn. ${all.interviews} interview(s) cannot tell one cohort from another; no industry, title or system is marked down on this. The intervals above narrow as employers answer (an application is judged from ${WINDOWS[0]} days, settled at ${WINDOWS[1]}).`
    : "  conclusion: compare only cohorts whose intervals do not overlap; overlapping intervals are not a difference.");
  return lines;
}

/**
 * The headline figures, for scorecard.mjs: every application ApplyNow sent
 * (and those of the last 30 days), what came back, the share too young to
 * judge, and the interview rate over those old enough with its interval
 * against the target band. Pure, so it is tested.
 */
export function outcomeHeadline({ jobs = [], emails = [], events = [], now = Date.now() }) {
  const detail = new Map();
  for (const e of events ?? []) if (e.kind === "sent" && e.detail) detail.set(e.job_id, e.detail);
  const sent = (jobs ?? []).filter((j) => SENT.has(j.status) && ts(j.applied_at) !== null && ours(j, detail.get(j.id)));
  const line = (label, list) => {
    const rows = list.map((j) => ({ j, o: outcomeOf(j, emails) }));
    const t = tally(rows, now);
    const ci = wilson(t.judgedInterviews, t.judged);
    const young = t.n ? `${pct(t.young14 / t.n)} under 14 d, ${pct(t.young30 / t.n)} under 30 d` : "none";
    const far = wilson(t.interviews, t.n);
    return `${label}: ${t.n} sent; receipt ${t.receipts}, employer response ${t.responses}, rejected ${t.rejections}, interview ${t.interviews}, offer ${t.offers}; too young to judge ${young}; interview rate (at least ${WINDOWS[0]} d old) ${t.judgedInterviews}/${t.judged}${ci ? ` = ${pct(ci.p)} [95% ${pct(ci.lo)}-${pct(ci.hi)}]` : ""}, target ${pct(TARGET.lo)}-${pct(TARGET.hi)}: ${t.judged < FLOOR ? "too few to tell" : againstTarget(ci)}; so far at any age ${t.interviews}/${t.n}${far ? ` = ${pct(far.p)} [95% ${pct(far.lo)}-${pct(far.hi)}]` : ""}`;
  };
  return [
    line("outcomes, every application ApplyNow sent", sent),
    line("outcomes, applications ApplyNow sent in 30 days", sent.filter((j) => now - ts(j.applied_at) <= 30 * DAY)),
  ];
}

/** The ranking measurement's lines. Pure, so it is tested. */
export function rankingLines({ queued = [], person = {}, now = Date.now() }) {
  if (!queued.length) return ["claim order with the fit adjustment: no postings queued now"];
  const ctx = personContext(person, now);
  const res = fitOrder(queued, ctx, now);
  const ch = orderChange(res);
  const lines = [`claim order with the fit adjustment (fitrank.mjs), over the ${ch.total} postings queued now: same postings before and after ${ch.sameSet ? "yes" : "NO"} (ordering only, nothing excluded)`];
  for (const [n, t] of Object.entries(ch.topN)) {
    if (!t) continue;
    lines.push(`  top ${n}: ${t.changed} changed; with an essential gap ${t.gapBefore} before, ${t.gapAfter} after`);
  }
  const m = (x) => `${x.n} postings: moved down ${x.down}, up ${x.up}, unchanged ${x.same}`;
  lines.push(`  with an essential requirement unmet or not on the record: ${m(ch.essentialGap)}`);
  lines.push(`  missing only preferred items: ${m(ch.preferredOnly)}`);
  const fits = [...res.fit.values()];
  const mean = (f) => Math.round((100 * fits.reduce((a, x) => a + f(x), 0)) / Math.max(1, fits.length)) / 100;
  lines.push(`  mean adjustment ${mean((x) => x.adjust)} (essential ${mean((x) => x.parts.essential)}, preferred ${mean((x) => x.parts.preferred)}, skills on record ${mean((x) => x.parts.coverage)}, seniority ${mean((x) => x.parts.seniority)}, pay ${mean((x) => x.parts.pay)}, type ${mean((x) => x.parts.type)}, freshness ${mean((x) => x.parts.freshness)})`);
  lines.push(`  postings with essential lines read ${fits.filter((x) => x.essential.lines > 0).length}, with preferred lines read ${fits.filter((x) => x.preferred.lines > 0).length}`);
  return lines;
}

/**
 * A resume already under headings, read into the arrangement's shape for
 * measuring only: under EXPERIENCE a plain line starts a role and a marked
 * line ("- ", "• ") is one of its bullets; under SKILLS "Kind: a, b".
 *
 * That is the layout this system writes ("Employer - Title (dates)"). A
 * person's own resume with its dates beside the title ("Title | 2023 –
 * Present", then "Company | City, ST") was read as a role called "Edison, NJ"
 * at "Atlantic Business Services" with no dates, and a wrapped bullet's last
 * words ("operational efficiency.") as a role of its own: those roles are
 * read as the experience panel reads them (resumeread.mjs rolesFromResume).
 */
export function laidOut(text) {
  const lines = String(text ?? "").replace(/\r/g, "").split("\n").map((l) => l.trim()).filter(Boolean);
  const experience = [], skills = {};
  let section = "";
  let loose = false;
  for (const l of lines) {
    if (/^[A-Z][A-Z &/]{2,40}$/.test(l)) { section = /EXPERIENCE|EMPLOYMENT|WORK/.test(l) ? "x" : /SKILL/.test(l) ? "s" : "o"; continue; }
    if (section === "x") {
      if (/^[-•*·–]\s*/.test(l)) { experience[experience.length - 1]?.bullets.push(l.replace(/^[-•*·–]\s*/, "")); continue; }
      // Dates written beside the role, not in brackets after it.
      if (/(19|20)\d{2}\s*(?:-|–|—|to|through)\s*(?:present|current|now|[a-z]{3,9}\.?\s+(19|20)\d{2}|\d{1,2}\/(19|20)\d{2}|(19|20)\d{2})/i.test(l.replace(/\([^)]*\)/g, " "))) loose = true;
      const dates = (l.match(/\(([^)]*\d{4}[^)]*)\)/) ?? [])[1] ?? (l.match(/((19|20)\d{2}.*?(present|current|(19|20)\d{2}))/i) ?? [])[1] ?? "";
      const head = l.replace(/\([^)]*\)/, "").trim();
      const [company, ...rest] = head.split(/\s[-–|]\s/);
      experience.push({ company: company.trim(), title: rest.join(" - ").trim(), dates, bullets: [] });
    } else if (section === "s") {
      const m = l.match(/^([^:]{2,30}):\s*(.+)$/);
      if (m) skills[m[1].trim()] = m[2].trim();
      else skills.Skills = [skills.Skills, l].filter(Boolean).join(", ");
    }
  }
  const read = loose ? rolesFromResume(text).map((r) => ({ company: r.company, title: r.title, location: r.location, dates: r.dates, bullets: r.bullets })) : [];
  const roles = read.length ? read : experience.filter((e) => e.bullets.length);
  return roles.length ? { headline: "", summary: "", skills, experience: roles, education: [], certifications: [] } : null;
}

/**
 * Keyword coverage of one posting by the resume arranged for it: of the
 * posting's main skill terms the person's own record carries (resume and
 * experience bank), how many the page shows, with the old arrangement and
 * the new. Terms the record does not carry are never counted as missing:
 * they cannot honestly be on the page. Null where nothing can be arranged.
 */
export function resumeCoverage(profile, job, bankRows = []) {
  const base = structureResume(profile?.resume_text, profile ?? {}) ?? laidOut(profile?.resume_text);
  if (!base) return null;
  const record = [profile?.resume_text, ...(bankRows ?? []).flatMap((r) => [r?.title, r?.details])].map((x) => String(x ?? "")).join(" \n ");
  const terms = [...new Set(requirementTerms(job?.description ?? "", 30, job?.company ?? "").map((t) => String(t.term).toLowerCase()).filter((t) => !GENERIC.has(t)))];
  const supported = terms.filter((t) => supportedBy(record, t));
  if (!supported.length) return null;
  // A term counts as put on the page without support only where not even a near form of it is the person's.
  const near = new Set(terms.filter((t) => supportedBy(record, t) || sourceCarries(record, t)));
  const shown = (spread) => {
    const a = arrangeForPosting(base, job, bankRows, { spread });
    if (!a) return null;
    const text = renderResume(a.data, {});
    // The opening names the role applied for and the employer ("... the
    // Operations Coordinator role at Acme"): that is the target, not a claim.
    const role = String(job?.title ?? "").split(/\s[-–—|]\s|\s*\(|\s*,\s/)[0].trim();
    const claims = [role, String(job?.company ?? "").trim()].filter((x) => x.length > 1).reduce((t, x) => t.split(x).join(" "), text);
    return { covered: supported.filter((t) => sourceCarries(text, t)).length, invented: terms.filter((t) => !near.has(t) && sourceCarries(claims, t)).length };
  };
  const before = shown(false), after = shown(true);
  if (!before || !after) return null;
  return { terms: terms.length, supported: supported.length, before: before.covered, after: after.covered, invented: after.invented };
}

/** The coverage measurement's lines, over postings. Pure, so it is tested. */
export function coverageLines({ queued = [], profile = {}, roles = [] }) {
  const got = queued.map((j) => resumeCoverage(profile, j, roles)).filter(Boolean);
  if (!got.length) return [`resume keyword coverage: nothing to measure (${queued.length} postings; no structured resume or no supported terms)`];
  const sum = (f) => got.reduce((a, x) => a + f(x), 0);
  const share = (a, b) => (b ? `${Math.round((1000 * a) / b) / 10}%` : "n/a");
  return [
    `resume keyword coverage of the posting's terms the person's record carries (arranged resume, no model), ${got.length} postings: before ${sum((x) => x.before)}/${sum((x) => x.supported)} (${share(sum((x) => x.before), sum((x) => x.supported))}), after ${sum((x) => x.after)}/${sum((x) => x.supported)} (${share(sum((x) => x.after), sum((x) => x.supported))}); postings better ${got.filter((x) => x.after > x.before).length}, worse ${got.filter((x) => x.after < x.before).length}, same ${got.filter((x) => x.after === x.before).length}`,
    `  terms the record does not carry that the page names: ${sum((x) => x.invented)} (the arrangement adds no words; this must stay 0)`,
  ];
}

async function main() {
  const days = Math.max(30, Math.min(730, Number(process.env.COHORT_DAYS || 365) || 365));
  const { all, rows, first, headers: dbHeaders } = await signedIn();
  const from = since(days);
  const base = "id,status,company,title,ats,source,score,posted_at,applied_at,confirmed_at,tailored_at,apply_mode,salary_text,salary_min,salary_max";
  const jobs = (await first(
    `jobs?select=${base},ats_match,industry&applied_at=gte.${from}&order=id.asc`,
    `jobs?select=${base},ats_match&applied_at=gte.${from}&order=id.asc`,
    `jobs?select=${base}&applied_at=gte.${from}&order=id.asc`,
  )) ?? [];
  const events = (await first(
    `job_events?select=job_id,kind,detail&kind=eq.sent&at=gte.${from}&order=id.asc`,
    `job_events?select=job_id,kind&kind=eq.sent&at=gte.${from}&order=id.asc`,
  )) ?? [];
  const emails = (await all(`emails?select=job_id,direction,category&job_id=not.is.null&received_at=gte.${from}&order=id.asc`)) ?? [];
  const [search] = (await rows("search_config?select=*&limit=1")) ?? [];
  const [profile] = (await rows("profile?select=*&limit=1")) ?? [];
  const floor = payPreference({ profile: profile ?? {}, search: search ?? null }).floor;
  // The resume each application went with (runs.detail.resumes, from 2 Dec 2026) and the premium ledger, where there is one.
  const runs = ((await first(`runs?select=resumes:detail->resumes&kind=eq.apply&started_at=gte.${from}&order=started_at.asc`)) ?? []).map((r) => ({ detail: { resumes: r?.resumes ?? {} } }));
  const usage = (await first(`resume_usage?select=job_id&job_id=not.is.null&at=gte.${from}`).catch(() => null)) ?? [];
  // The exact version per application where resume_submissions is on this database (feature-detected).
  const submissions = (await all(`resume_submissions?select=job_id,at,file_kind,mode,model_requests,checks&at=gte.${from}&order=id.asc`).catch(() => null)) ?? [];
  const resumes = resumeRecordsFromSubmissions(submissions, resumeRecordsFrom(runs, usage));
  for (const line of resumeQualityLines(submissions)) console.log(line);
  for (const line of cohortReport({ jobs, events, emails, bar: search?.auto_apply_score ?? null, floor, days, resumes })) console.log(line);

  // The posting's own fields first; its text (on the row or in the catalogue,
  // full_description) only where what was read of it before no longer holds
  // (descache.mjs), and for the postings the coverage measurement arranges.
  const light = "id,title,company,score,posted_at,found_at,salary_text,salary_min,salary_max";
  const queued = (await first(
    `jobs?status=eq.queued&select=${light},employment_type&order=id.asc`,
    `jobs?status=eq.queued&select=${light}&order=id.asc`,
  )) ?? [];
  const reader = async (p, init) => {
    const r = init ? await fetch(`${process.env.SUPABASE_URL}/rest/v1/${p}`, { ...init, headers: { ...dbHeaders, "Content-Type": "application/json" } }).then((x) => (x.ok ? x.json() : null)) : await rows(p);
    if (r === null) throw new Error("unread");
    return r;
  };
  const stamps = queued.length ? await readStamps(reader, ["queued"]) : null;
  const stamped = Boolean(stamps);
  for (const j of queued) j.stamp = stamps?.get(j.id) ?? null;
  const cache = DescCache.open(process.env);
  const COVERED = 400;
  const need = queued.filter((j, i) => {
    const kept = stamped ? cache.get(j.id, j.stamp, j.company) : null;
    if (kept?.fit && kept.w !== undefined) { j.textInfo = kept.fit; j.textLength = kept.w; }
    return i < COVERED || !j.textInfo;
  });
  const texts = await readTexts(reader, need.map((j) => j.id));
  for (const j of need) {
    if (!texts.has(j.id)) continue;
    j.description = texts.get(j.id);
    j.textLength = String(j.description ?? "").trim().length;
    if (!j.textInfo) {
      j.textInfo = textInfo(j);
      if (stamped) cache.put(j.id, j.stamp, j.company, { fit: j.textInfo, w: j.textLength });
    }
  }
  if (process.env.APPLY === "true") cache.save();
  console.log(`queued postings read ${queued.length}, with text ${queued.filter((j) => (j.textLength ?? 0) > 200).length}`);
  console.log(`  texts read this time: ${texts.size} of ${queued.length}${stamped ? "" : " (no text stamp on this database: every text read)"}`);
  const roles = (await rows("experience?select=company,title,start_date,end_date,details&order=created_at.desc&limit=40")) ?? [];
  for (const line of rankingLines({ queued, person: { profile: profile ?? {}, roles, search: search ?? null } })) console.log(line);
  for (const line of coverageLines({ queued: queued.slice(0, 400), profile: profile ?? {}, roles })) console.log(line);
}

if (process.argv[1]?.endsWith("cohorts.mjs")) main().catch((e) => { console.error(`cohorts: ${String(e?.message ?? e).slice(0, 120)}`); process.exit(1); });
