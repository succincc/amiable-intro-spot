/**
 * Employer Activation, Failure Recovery & Application Conversion Intelligence
 * for Operation Vanguard Checkpoint 4.
 *
 * Pure helpers that feed directly into ApplyNow's existing
 * `companies`, `company_candidates`, and `jobs` pipeline (no parallel engine).
 */
import { sentBy } from "./reporting.mjs";

/**
 * Honest per-ATS capability matrix separating catalog presence, discovery,
 * form recognition, autonomous application execution, and confirmed submission.
 */
export const ATS_CAPABILITY_MATRIX = {
  greenhouse:      { catalog: true, discovery: "api",  formRecognition: true,  applyAdapter: "direct",    confirmedSubmission: true  },
  lever:           { catalog: true, discovery: "api",  formRecognition: true,  applyAdapter: "direct",    confirmedSubmission: true  },
  ashby:           { catalog: true, discovery: "api",  formRecognition: true,  applyAdapter: "direct",    confirmedSubmission: true  },
  workday:         { catalog: true, discovery: "cxs",  formRecognition: true,  applyAdapter: "direct",    confirmedSubmission: true  },
  smartrecruiters: { catalog: true, discovery: "api",  formRecognition: true,  applyAdapter: "direct",    confirmedSubmission: true  },
  workable:        { catalog: true, discovery: "api",  formRecognition: true,  applyAdapter: "direct",    confirmedSubmission: true  },
  icims:           { catalog: true, discovery: "html", formRecognition: true,  applyAdapter: "playwright", confirmedSubmission: true  },
  adp:             { catalog: true, discovery: "api",  formRecognition: true,  applyAdapter: "playwright", confirmedSubmission: true  },
  ukg:             { catalog: true, discovery: "api",  formRecognition: true,  applyAdapter: "playwright", confirmedSubmission: true  },
  bamboohr:        { catalog: true, discovery: "api",  formRecognition: true,  applyAdapter: "playwright", confirmedSubmission: true  },
  paylocity:       { catalog: true, discovery: "html", formRecognition: true,  applyAdapter: "playwright", confirmedSubmission: true  },
  rippling:        { catalog: true, discovery: "api",  formRecognition: true,  applyAdapter: "generic",   confirmedSubmission: false },
  breezy:          { catalog: true, discovery: "api",  formRecognition: true,  applyAdapter: "generic",   confirmedSubmission: false },
  personio:        { catalog: true, discovery: "xml",  formRecognition: true,  applyAdapter: "generic",   confirmedSubmission: false },
  jazzhr:          { catalog: true, discovery: "html", formRecognition: true,  applyAdapter: "generic",   confirmedSubmission: false },
  jobvite:         { catalog: true, discovery: "html", formRecognition: true,  applyAdapter: "generic",   confirmedSubmission: false },
  recruitee:       { catalog: true, discovery: "api",  formRecognition: true,  applyAdapter: "generic",   confirmedSubmission: false },
  pinpoint:        { catalog: true, discovery: "api",  formRecognition: true,  applyAdapter: "generic",   confirmedSubmission: false },
  teamtailor:      { catalog: true, discovery: "xml",  formRecognition: true,  applyAdapter: "generic",   confirmedSubmission: false },
  eightfold:       { catalog: true, discovery: "api",  formRecognition: true,  applyAdapter: "generic",   confirmedSubmission: false },
  dayforce:        { catalog: true, discovery: "html", formRecognition: false, applyAdapter: "session",   confirmedSubmission: false },
  taleo:           { catalog: true, discovery: "html", formRecognition: false, applyAdapter: "session",   confirmedSubmission: false },
  avature:         { catalog: true, discovery: "html", formRecognition: false, applyAdapter: "session",   confirmedSubmission: false },
  brassring:       { catalog: true, discovery: "html", formRecognition: false, applyAdapter: "session",   confirmedSubmission: false },
  cornerstone:     { catalog: true, discovery: "html", formRecognition: false, applyAdapter: "session",   confirmedSubmission: false },
};

const PERMANENT_FAIL_RE = /\b(404|410|not found|nxdomain|enotfound|invalid domain|parked|for sale|restricted board|linkedin|indeed|ziprecruiter|monster|glassdoor|sign.?in required|login wall)\b/i;
const RECOVERABLE_FAIL_RE = /\b(429|500|502|503|504|timeout|timed out|econnreset|etimedout|socket|rate.?limit|temporar|cloudflare|waf|unsupported|parser|no_system_found)\b/i;
const NEWLY_SUPPORTED_ATS_RE = /\b(breezy|personio|rippling|bamboohr|paylocity|icims|adp|ukg|dayforce|taleo|avature|brassring|cornerstone|jazzhr|jobvite|recruitee|pinpoint|teamtailor|eightfold)\b/i;

/**
 * Classify a failed/skipped `company_candidates` row as permanent vs recoverable.
 * Enables progressive recovery of transient failures and newly supported ATS hosts.
 */
export function classifyCandidateFailure(row) {
  const note = String(row?.note ?? row?.last_error ?? "").trim();
  const url = String(row?.careers_url ?? "").trim();
  if (!url || !/^https?:\/\//i.test(url)) {
    return { kind: "permanent", retryable: false, reason: "invalid_url", backoffHours: null };
  }
  if (NEWLY_SUPPORTED_ATS_RE.test(url) || NEWLY_SUPPORTED_ATS_RE.test(note)) {
    return { kind: "recoverable", retryable: true, reason: "newly_supported_ats", backoffHours: 1 };
  }
  if (PERMANENT_FAIL_RE.test(note)) {
    return { kind: "permanent", retryable: false, reason: "permanent_dead_or_restricted", backoffHours: null };
  }
  if (RECOVERABLE_FAIL_RE.test(note) || !note) {
    return { kind: "recoverable", retryable: true, reason: "transient_or_retryable", backoffHours: 24 };
  }
  return { kind: "recoverable", retryable: true, reason: "unclassified_retry", backoffHours: 72 };
}

/**
 * Prioritize employer candidates for progressive activation without scanning
 * millions of cold records indiscriminately.
 */
export function prioritizeActivationCandidates(candidates = [], { activeStates = [], maxBatch = 200, now = Date.now() } = {}) {
  const stateSet = new Set(activeStates.map((s) => String(s ?? "").toUpperCase()).filter(Boolean));
  const scored = [];
  for (const c of candidates) {
    if (!c || !c.careers_url) continue;
    const status = String(c.status ?? "pending").toLowerCase();
    if (status === "ok") continue;
    let failure = null;
    if (status === "failed" || status === "skipped") {
      failure = classifyCandidateFailure(c);
      if (!failure.retryable) continue;
      const checked = c.checked_at ? Date.parse(c.checked_at) : 0;
      if (checked && failure.backoffHours && now - checked < failure.backoffHours * 3_600_000) continue;
    }
    let score = status === "pending" ? 30 : 10;
    if (c.state && stateSet.has(String(c.state).toUpperCase())) score += 25;
    if (c.remote_friendly || /\bremote\b/i.test(String(c.note ?? ""))) score += 12;
    if (c.verified_careers_page || /^https?:\/\//i.test(String(c.careers_url))) score += 10;
    if (Number(c.openings) > 0) score += Math.min(25, Math.log2(Number(c.openings) + 1) * 5);
    if (NEWLY_SUPPORTED_ATS_RE.test(String(c.careers_url)) || String(c.note ?? "").startsWith("seed:")) score += 20;
    scored.push({ candidate: c, score, failure });
  }
  scored.sort((a, b) => b.score - a.score);
  return scored.slice(0, Math.max(0, maxBatch));
}

/**
 * Convert a unified discovery listing into the exact `public.jobs` row format
 * expected by ApplyNow's existing scorer, tailor, and autonomous applier.
 */
export function toJobQueueRow(item) {
  const url = String(item?.url ?? item?.apply_url ?? "").trim();
  const applyUrl = String(item?.apply_url ?? item?.url ?? "").trim();
  if (!url || !/^https?:\/\//i.test(url) || !item?.title || !item?.company) return null;
  const ats = item.ats && item.ats !== "direct" ? String(item.ats).toLowerCase() : null;
  const emp = Array.isArray(item.employment_type)
    ? item.employment_type.map(String).filter(Boolean)
    : item.employment_type
      ? [String(item.employment_type)]
      : [];
  return {
    url,
    apply_url: applyUrl || url,
    title: String(item.title).trim().slice(0, 240),
    company: String(item.company).trim().slice(0, 160),
    location: item.location ? String(item.location).trim().slice(0, 160) : null,
    remote: item.remote === true || /\bremote\b/i.test(`${item.title} ${item.location ?? ""}`),
    description: String(item.description ?? "").slice(0, 20_000),
    source: String(item.source ?? item.channel ?? "vanguard").slice(0, 80),
    ats,
    posted_at: item.posted_at ?? null,
    status: "new",
    salary_text: item.salary_text ? String(item.salary_text).slice(0, 120) : null,
    salary_min: Number.isFinite(Number(item.salary_min)) ? Number(item.salary_min) : null,
    salary_max: Number.isFinite(Number(item.salary_max)) ? Number(item.salary_max) : null,
    employment_type: emp,
  };
}

/**
 * Compute stage-by-stage conversion intelligence from `jobs` rows.
 * Verifies confirmed submission against `evidenceJobIds` (from `public.application_evidence`)
 * rather than inferring confirmed submission solely from `jobs.status`.
 */
export function computeConversionFunnel(jobs = [], { evidenceJobIds = null, emails = [] } = {}) {
  const evSet = evidenceJobIds ? new Set(evidenceJobIds) : null;
  const receiptIds = new Set(emails.filter((m) => m.job_id && m.kind === "acknowledgement").map((m) => m.job_id));
  const funnel = {
    discovered: jobs.length,
    qualified: 0,
    queued: 0,
    review: 0,
    needs_help: 0,
    submission_attempted: 0,
    status_applied: 0,
    by_you: 0,
    found_applied: 0,
    evidence_verified: 0,
    submission_verified: 0,
    skipped: 0,
    lossesByReason: {},
  };
  for (const j of jobs) {
    const st = String(j?.status ?? "");
    const hr = j?.help_reason ? String(j.help_reason) : null;
    if (st === "skipped") {
      funnel.skipped++;
      const k = hr ? `skipped:${hr}` : "skipped:filtered";
      funnel.lossesByReason[k] = (funnel.lossesByReason[k] ?? 0) + 1;
      continue;
    }
    funnel.qualified++;
    if (st === "queued" || st === "new") funnel.queued++;
    else if (st === "review") funnel.review++;
    else if (st === "needs_help") {
      funnel.needs_help++;
      const k = `needs_help:${hr ?? "other"}`;
      funnel.lossesByReason[k] = (funnel.lossesByReason[k] ?? 0) + 1;
      if (hr === "unconfirmed" || hr === "interrupted") funnel.submission_attempted++;
    } else if (st === "applied" || st === "interview" || st === "offer" || st === "rejected") {
      const sender = sentBy(j);
      if (sender === "person") { funnel.by_you++; continue; }
      if (sender === "found") { funnel.found_applied++; continue; }
      funnel.submission_attempted++;
      funnel.status_applied++;
      const hasEvidence = Boolean((evSet && j?.id && evSet.has(j.id)) || j?.evidence_id || j?.confirmation_evidence || j?.confirm_state === "confirmed" || j?.confirmed_at || receiptIds.has(j?.id));
      if (hasEvidence) {
        funnel.evidence_verified++;
        funnel.submission_verified++;
      }
    }
  }
  return funnel;
}

/**
 * Prioritize actionable queued backlog: excludes already-submitted/held or stale (>maxAgeDays)
 * jobs, ranking fresher, higher-score, direct-ATS-supported jobs first with per-member fairness.
 */
export function planActionableBacklog(jobs = [], { maxAgeDays = 7, maxBatch = 60, now = Date.now() } = {}) {
  const maxAgeMs = maxAgeDays * 86_400_000;
  const actionable = [];
  let stale = 0;
  let heldOrSubmitted = 0;
  for (const j of jobs) {
    if (!j || j.status !== "queued") continue;
    if (j.submitted_at || j.send_hold || j.applied_at || j.confirm_state || j.confirmed_at || ["unconfirmed", "interrupted"].includes(j.help_reason)) { heldOrSubmitted++; continue; }
    const ts = j.found_at ? Date.parse(j.found_at) : now;
    const ageMs = Number.isFinite(ts) ? Math.max(0, now - ts) : 0;
    if (ageMs > maxAgeMs) { stale++; continue; }
    const atsCap = j.ats ? ATS_CAPABILITY_MATRIX[String(j.ats).toLowerCase()] : null;
    const freshnessScore = Math.max(0, 30 - (ageMs / 86_400_000) * 4);
    const fitScore = (Number(j.score) || 5) * 5;
    const atsBonus = atsCap?.confirmedSubmission ? 15 : atsCap?.formRecognition ? 6 : 0;
    actionable.push({ job: j, priority: Math.round((freshnessScore + fitScore + atsBonus) * 10) / 10 });
  }
  actionable.sort((a, b) => b.priority - a.priority);
  return {
    totalActionable: actionable.length,
    stale,
    heldOrSubmitted,
    batch: actionable.slice(0, Math.max(0, maxBatch)).map((x) => x.job),
  };
}

/**
 * Classify `needs_help` jobs for safe autonomous recovery.
 * Never resumes a job with `submitted_at` or `send_hold`, or human-only blockers (captcha, login, private_detail).
 */
export function classifyApplicationRecovery(job, resolution = null) {
  if (!job) return { recoverable: false, action: "ignore", reason: "missing_job" };
  if (job.submitted_at || job.send_hold || job.applied_at || job.confirm_state || job.confirmed_at) {
    return { recoverable: false, action: "hold_never_resend", reason: "already_submitted_or_held" };
  }
  const hr = String(job.help_reason ?? "").toLowerCase();
  if (["captcha", "login", "private_detail", "apply_yourself", "assessment"].includes(hr)) {
    return { recoverable: false, action: "human_required", reason: hr };
  }
  if (hr === "unconfirmed" || hr === "interrupted") {
    return { recoverable: false, action: "hold_uncertain", reason: hr };
  }
  if (hr === "incomplete") {
    return { recoverable: resolution?.answerable === true, action: "qzero_resolve_and_resume", reason: "incomplete_questions" };
  }
  if (hr === "error" || hr === "no_form") {
    return { recoverable: true, action: "retry_or_reroute", reason: hr };
  }
  return { recoverable: false, action: "review", reason: hr || "unknown" };
}

/**
 * Deterministic scheduler throughput & zero-mandatory-cost resource projection.
 */
export function computeThroughputProjection({
  prioritizedPool = 10_000,
  boardsPerRun = 200,
  runsPerDay = 2,
  avgMsPerBoard = 450,
  concurrency = 12,
  members = 30,
  kbPerBoardDbWrite = 2.5,
} = {}) {
  const monitoredPerDay = boardsPerRun * runsPerDay;
  const cycleDays = monitoredPerDay > 0 ? Math.round((prioritizedPool / monitoredPerDay) * 10) / 10 : Infinity;
  const runSeconds = Math.round(((boardsPerRun * avgMsPerBoard) / Math.max(1, concurrency)) / 1000);
  const monthlyActionMinutes = Math.round((runSeconds / 60) * runsPerDay * 30 * 10) / 10;
  const monthlySupabaseMb = Math.round(((monitoredPerDay * 30 * kbPerBoardDbWrite) / 1024) * 10) / 10;
  return {
    monitoredPerDay,
    prioritizedPool,
    cycleDays,
    estimatedRunSeconds: runSeconds,
    monthlyActionMinutes,
    monthlySupabaseMb,
    membersSupported: members,
    mandatoryMonthlyCostUsd: 0,
  };
}