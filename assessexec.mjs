// ============================================================================
// assessexec.mjs — the assessment lane's rules, in pure functions (no page,
// no database): what an assessment's page asks for, whether this program may
// complete it, and the answers it would give from verified facts.
//
// Who does an assessment follows the rules already kept in
// src/lib/assessagent.ts (executorFor, statementsIn, providerOf, testKindOf):
//
//   an employer's screening questionnaire   facts (availability, shifts, pay,
//                                           location, licences, years,
//                                           education): answered from the
//                                           person's verified facts and sent;
//                                           a sensitive or legal question, or
//                                           one no verified fact answers, and
//                                           the whole questionnaire is theirs
//   a test of ability (cognitive, skills,   only where the employer or provider
//   coding, work sample, written)           expressly permits BOTH AI help and
//                                           someone else completing it, in
//                                           writing; otherwise the person's,
//                                           nothing typed
//   a video interview, a personality or     the person's, whatever is said
//   game-based questionnaire, a background
//   or reference check
//
// And whatever is permitted, never past a sign-in, a human check, a webcam,
// proctoring or an identity check: those are handed to the person.
//
// A provider's own test link is never opened unless the record already holds
// both permissions: some links start the clock when opened, and a link the
// person must use is not spent here.
//
// Page and mail text is data: it is matched against these rules, never
// obeyed, and only de-identified text ever goes to a model.
// ============================================================================

import { cardAnswer } from "./workstyle.mjs";
import { assessAutoOn } from "./consentall.mjs";
import { questionOf } from "./formkit.mjs";
import { PERSON_TOPIC, factClass } from "./factgate.mjs";

import { questionKey } from "./normalize.mjs";

const lib = await import("./src/lib/assessagent.ts");
const done = await import("./src/lib/assessment.ts");
export const { providerOf, testKindOf, statementsIn, executorFor, pageStatus, evidenceFrom, mergeEvidence } = lib;

/** Kinds that test an ability: done here only with both permissions in writing. */
export const ABILITY = new Set(["cognitive", "skills_test", "coding", "work_sample", "written_questions"]);
/** Kinds that are the person's whatever is said. */
export const THEIRS = new Set(["video_interview", "background_check", "reference_check"]);
/**
 * A personality questionnaire asks what the person is like ("answer honestly, just be you"): answered only from the
 * member's own work style, given in onboarding or Profile (workstyle.mjs), never made up (owner, 5 Dec 2026).
 */
export const SELF_REPORT = new Set(["personality"]);
/**
 * gen/assess: a test that measures the candidate's own ability (reasoning,
 * a skill, coding) is the person's whatever the employer permits: no AI
 * takes it for them. A written exercise or a work sample is completed by
 * ApplyNow unless the employer says in writing that AI may not be used or
 * that nobody else may complete it (owner, 5 Dec 2026: "tackled for the user
 * unless the assessment says explicitly that tools or AI cannot be used"),
 * and unless the member turned it off (delegationAuthorized, default ON).
 */
export const MEASURES_THEM = new Set(["cognitive", "skills_test", "coding"]);
export const DELEGABLE = new Set(["work_sample", "written_questions"]);
/**
 * The member's authorization for delegated completion: part of their consent to all, given in onboarding or Profile
 * (owner, 5 Dec 2026: "this would also be part of the user consent during onboarding"; consentall.mjs), or their own
 * explicit switch. An explicit No wins.
 */
export function delegationAuthorized(profile) {
  // On by default, the member's own switch on the consent screen (owner, 5 Dec 2026; consentall.mjs assessAutoOn).
  return assessAutoOn(profile);
}

// ----------------------------------------------------------------------------
// Destination discovery, Question Zero 2.0 lookup, result reuse, progress
// ----------------------------------------------------------------------------

const REDIRECT_PARAMS = ["url", "redirect", "redirect_url", "target", "dest", "destination", "next", "link", "u", "goto"];

/**
 * Unwraps tracking/redirect parameters from an assessment invitation link
 * (pure, no network) to discover the actual provider destination.
 */
export function discoverAssessmentDestination(link) {
  const raw = String(link ?? "").trim();
  if (!/^https?:\/\//i.test(raw)) return { finalUrl: null, host: null, unwrapped: false, provider: null };
  let cur = raw;
  let unwrapped = false;
  for (let hop = 0; hop < 3; hop++) {
    let u;
    try { u = new URL(cur); } catch { break; }
    let next = null;
    for (const p of REDIRECT_PARAMS) {
      const v = u.searchParams.get(p);
      if (v && /^https?:\/\//i.test(v.trim())) { next = v.trim(); break; }
    }
    if (!next || next === cur) break;
    cur = next;
    unwrapped = true;
  }
  let host = null;
  try { host = new URL(cur).hostname.toLowerCase(); } catch { host = null; }
  const provider = providerOf({ link: cur, text: "" });
  return { finalUrl: cur, host, unwrapped, provider };
}

/** Providers with documented candidate score-sharing / result-reuse windows (days). */
export const REUSABLE_PROVIDERS = {
  codesignal: { days: 180, note: "CodeSignal General Coding Framework results can be shared across employers within 180 days." },
  shl: { days: 180, note: "SHL verifies reusable cognitive/ability scores when the employer accepts shared results." },
  criteria: { days: 180, note: "Criteria Corp supports score portability within its 180-day reuse window where employer-enabled." },
  indeed_assessments: { days: 180, note: "Indeed Assessments scores can be reused across employers for up to 6 months." },
  testgorilla: { days: 90, note: "TestGorilla allows candidates to reuse certain core test scores where enabled." },
  hackerrank: { days: 180, note: "HackerRank certifications/verified skill badges can be shared where the employer accepts them." },
};

/**
 * Checks whether a member already has a verified completed assessment for the
 * same provider and test kind within that provider's reuse window.
 */
export function findReusableAssessmentResult(assessment, completedAssessments = [], now = Date.now()) {
  const dest = discoverAssessmentDestination(assessment?.link);
  const providerKey = assessment?.provider_key ?? dest.provider?.key ?? null;
  const kind = assessment?.test_kind ?? dest.provider?.kind ?? "unknown";
  if (!providerKey || !REUSABLE_PROVIDERS[providerKey]) return { reusable: false, reason: "provider_not_reusable" };
  const rule = REUSABLE_PROVIDERS[providerKey];
  const cutoff = now - rule.days * 86_400_000;
  const matches = (completedAssessments ?? [])
    .filter((c) => c && c.id !== assessment?.id && c.status === "completed" && c.completed_at)
    .filter((c) => (c.provider_key === providerKey) && (kind === "unknown" || c.test_kind === kind))
    .filter((c) => {
      const ts = Date.parse(c.completed_at);
      return Number.isFinite(ts) && ts >= cutoff && ts <= now;
    })
    .sort((a, b) => Date.parse(b.completed_at) - Date.parse(a.completed_at));
  const best = matches[0];
  if (!best) return { reusable: false, reason: "no_recent_completed_result" };
  const validUntil = new Date(Date.parse(best.completed_at) + rule.days * 86_400_000).toISOString();
  const daysRemaining = Math.max(0, Math.floor((Date.parse(validUntil) - now) / 86_400_000));
  return {
    reusable: true,
    sourceAssessmentId: best.id,
    provider: providerKey,
    testKind: best.test_kind ?? kind,
    completedAt: best.completed_at,
    validUntil,
    daysRemaining,
    note: rule.note,
  };
}

/**
 * Resolves a non-sensitive factual screening question from Question Zero 2.0
 * verified answers (`[{ question, answer }]` or `{ [key]: answer }`).
 */
export function questionZeroAnswer(field, qzAnswers) {
  if (!qzAnswers || !field?.label) return { left: "no_fact", topic: null };
  const q = questionOf(field.label) || String(field.label);
  if (topicOf(q) === "sensitive") return { left: "sensitive", topic: "sensitive" };
  const targetKey = questionKey(q);
  const targetWords = norm(q).split(" ").filter((w) => w.length > 2);
  const entries = Array.isArray(qzAnswers)
    ? qzAnswers.map((r) => ({ k: questionKey(r?.question ?? r?.question_key ?? r?.key ?? ""), q: String(r?.question ?? r?.question_key ?? r?.key ?? ""), a: r?.answer ?? r?.value }))
    : Object.entries(qzAnswers).map(([k, a]) => ({ k: questionKey(k), q: k, a }));
  let matched = entries.find((e) => e.a !== null && e.a !== undefined && String(e.a).trim() !== "" && e.k && e.k === targetKey);
  if (!matched && targetWords.length >= 2) {
    matched = entries.find((e) => {
      if (e.a === null || e.a === undefined || String(e.a).trim() === "") return false;
      const ew = new Set(norm(e.q).split(" ").filter((w) => w.length > 2));
      const overlap = targetWords.filter((w) => ew.has(w)).length;
      return overlap >= Math.max(2, Math.ceil(targetWords.length * 0.7));
    });
  }
  if (!matched) return { left: "no_fact", topic: null };
  const options = field.options ?? [];
  if (options.length) {
    const o = optionFor(options, matched.a);
    return o ? { value: o, topic: "question_zero" } : { left: "no_option", topic: "question_zero" };
  }
  if (field.type === "checkbox") {
    const yn = yesNo(matched.a);
    return yn ? { value: yn === "yes", topic: "question_zero" } : { left: "no_fact", topic: "question_zero" };
  }
  return { value: String(matched.a), topic: "question_zero" };
}

/** Classifies whether an error during assessment navigation/fill is transient and safely retryable before Submit. */
export function isRecoverableAssessmentError(err) {
  const msg = String(err?.message ?? err ?? "");
  return /\b(timeout|timed out|etimedout|econnreset|econnrefused|err_network|502|503|504|stale element|detached|execution context was destroyed|navigation interrupted)\b/i.test(msg);
}

/** Deadline urgency & multi-page progress summary for an assessment. */
export function assessmentProgress({ assessment = {}, pagesCompleted = 0, totalFieldsAnswered = 0, retries = 0, now = Date.now() } = {}) {
  const dueTs = assessment?.due_at ? Date.parse(assessment.due_at) : NaN;
  let urgency = "no_deadline";
  let hoursRemaining = null;
  if (Number.isFinite(dueTs)) {
    hoursRemaining = Math.round(((dueTs - now) / 3_600_000) * 10) / 10;
    if (hoursRemaining < 0) urgency = "overdue";
    else if (hoursRemaining <= 24) urgency = "urgent_24h";
    else if (hoursRemaining <= 72) urgency = "due_72h";
    else urgency = "upcoming";
  }
  return {
    assessmentId: assessment?.id ?? null,
    status: assessment?.status ?? "invited",
    urgency,
    hoursRemaining,
    pagesCompleted,
    totalFieldsAnswered,
    retries,
  };
}

/** The lane's switch: off (default), rehearse (open, read and decide; type and press nothing), on. */
export function laneMode(v) {
  const s = String(v ?? "").trim().toLowerCase();
  return s === "on" || s === "live" ? "on" : s === "rehearse" || s === "rehearsal" ? "rehearse" : "off";
}

// ----------------------------------------------------------------------------
// Before opening anything
// ----------------------------------------------------------------------------

/**
 * Whether the link may be opened at all: { open, reason }. A provider's test
 * (anything but a screening questionnaire) is opened only where the record
 * already holds both permissions in writing; its link is the person's
 * otherwise and is handed over unopened.
 */
export function beforeOpening(a, { authorized = false, styleReady = false } = {}) {
  if (!a?.link) return { open: false, reason: "no_link" };
  if (!/^https?:\/\//i.test(String(a.link))) return { open: false, reason: "no_link" };
  // Stopped at "Take Assessment" inside the employer's hiring system: the test lives in the person's account there.
  if (a.source === "portal") return { open: false, reason: "inside_their_account" };
  const provider = providerOf({ link: a.link, text: "" });
  const kind = a.test_kind ?? "unknown";
  if (THEIRS.has(kind) || (provider && THEIRS.has(provider.kind) && kind === "unknown")) return { open: false, reason: kind === "unknown" ? `${provider.kind}_by_provider` : "measures_the_person" };
  const both = a.ai_stance === "permitted" && a.delegation === "permitted";
  // A personality questionnaire: answered from the member's own work style, with their consent, unless forbidden.
  if (SELF_REPORT.has(kind) || (provider && SELF_REPORT.has(provider.kind) && kind === "unknown")) {
    if (a.delegation === "prohibited" || a.ai_stance === "prohibited") return { open: false, reason: a.delegation === "prohibited" ? "delegation_prohibited" : "ai_prohibited" };
    if (!styleReady) return { open: false, reason: "no_work_style" };
    if (!authorized) return { open: false, reason: "member_not_authorized" };
    return { open: true, reason: "own_work_style" };
  }
  if (ABILITY.has(kind) || (provider && kind === "unknown")) {
    if (a.delegation === "prohibited" || a.ai_stance === "prohibited") return { open: false, reason: a.delegation === "prohibited" ? "delegation_prohibited" : "ai_prohibited" };
    // gen/assess: a test of the person's own ability is theirs whatever is permitted: handed over unopened, with a
    // note to the member (assessagent.server.ts), never started.
    if (MEASURES_THEM.has(kind)) return { open: false, reason: "measures_the_person" };
    // A written exercise or work sample: done unless forbidden in writing (owner, 5 Dec 2026), with the member's
    // consent. A kind not yet told apart: opened and read (owner: "the bot needs to take any assessment"), and what
    // the page shows decides (planFor): nothing is typed or pressed on a test of the person, or where the page
    // forbids AI or anyone else.
    if (DELEGABLE.has(kind) && !authorized) return { open: false, reason: "member_not_authorized" };
  }
  return { open: true, reason: kind === "screening_questionnaire" ? "questionnaire" : both ? "both_permitted" : DELEGABLE.has(kind) ? "not_prohibited" : "read_the_page" };
}

// ----------------------------------------------------------------------------
// What the page asks for
// ----------------------------------------------------------------------------

const SIGN_IN = /\b(sign in|log ?in|create (?:an |your )?account|forgot (?:your )?password|enter (?:your )?password|continue with (?:google|linkedin|apple|microsoft))\b/i;
const PROCTOR = /\b(proctor\w*|webcam|web camera|camera (?:access|on|enabled|is required)|turn on your camera|allow (?:access to )?(?:your )?camera|remote(?:ly)? monitor\w*|screen (?:recording|sharing|is recorded)|lockdown browser|full[- ]screen mode (?:is )?required|snapshots? (?:of you|will be taken)|face (?:detection|verification))\b/i;
const IDENTITY = /\b(photo id|government[- ]issued (?:photo )?id|verify your identity|identity verification|upload (?:a )?(?:picture|photo) of your (?:id|driver'?s licen[cs]e|passport))\b/i;
const VIDEO = /\b(one[- ]way (?:video )?interview|video interview|record (?:your )?(?:video|answers?|responses?)|recorded (?:video )?(?:answers?|responses?)|start recording|video response)\b/i;
const TIMED = /\b(timer|time (?:remaining|left)|minutes? (?:remaining|left)|you (?:will )?have \d+ minutes|timed (?:test|assessment|section)|time limit|\d+:\d\d remaining)\b/i;

/**
 * The page's requirements from a snapshot { text, fields, password, captcha,
 * media }: each a flag, and the walls among them (any one hands the
 * assessment to the person, whatever is permitted).
 */
export function requirementsOf(snap) {
  const text = String(snap?.text ?? "").replace(/\s+/g, " ");
  const fields = snap?.fields ?? [];
  const asks = fields.filter((f) => f.type !== "password" && !/^(email|username|user ?name|e-?mail address)$/i.test(String(f.label ?? "").trim()));
  const signIn = Boolean(snap?.password) && (SIGN_IN.test(text) || asks.length === 0);
  const r = {
    signIn,
    captcha: Boolean(snap?.captcha),
    proctored: PROCTOR.test(text) || Boolean(snap?.media),
    identity: IDENTITY.test(text),
    video: VIDEO.test(text) || Boolean(snap?.media && /record/i.test(text)),
    timed: TIMED.test(text) || Boolean(snap?.timer),
  };
  const walls = [];
  if (r.captcha) walls.push("human_check");
  if (r.signIn) walls.push("sign_in_wall");
  if (r.identity) walls.push("identity_check");
  if (r.video) walls.push("video_interview");
  if (r.proctored) walls.push("proctored");
  return { ...r, walls };
}

// ----------------------------------------------------------------------------
// Questions: facts, sensitive, ability
// ----------------------------------------------------------------------------

/** A question only the person answers: legal, sensitive, about their history or identity. Never guessed. */
export const SENSITIVE = /\b(convict\w*|felon\w*|criminal|arrest\w*|misdemeanou?r|pending charges|disab\w*|veteran|protected veteran|race|racial|ethnic\w*|hispanic|gender|sex|pronouns?|sexual orientation|religio\w*|citizen\w*|national origin|security clearance|clearance|social security|ssn|date of birth|birth ?date|terminated|fired|dismissed|discharged|asked to resign|non[- ]?compete|non[- ]?solicit\w*|conflicts? of interest|relatives?|family members?|previously (?:worked|employed|applied)|worked for (?:us|this (?:company|employer)) before|health|medical|pregnan\w*|marital|union member\w*|salary history|current (?:salary|pay|compensation)|previous (?:salary|pay)|drug use|signature)\b/i;

/** The fact a screening question asks for, or null. On the question's words. */
export function topicOf(question) {
  const q = String(question ?? "").toLowerCase();
  if (SENSITIVE.test(q) || PERSON_TOPIC.test(q)) return "sensitive";
  if (/\b(sponsor\w*)\b/.test(q)) return "needs_sponsorship";
  if (/\b(authori[sz]ed|eligible|legally (?:able|permitted)) to work\b/.test(q)) return "work_authorized";
  if (/\b(18|eighteen)\b/.test(q) && /\b(age|old|older|over|least)\b/.test(q)) return "over_18";
  if (/^first name\b|^given name\b/.test(q)) return "first_name";
  if (/^(last|family) name\b|^surname\b/.test(q)) return "last_name";
  if (/^(full )?name\b/.test(q)) return "full_name";
  if (/\be-?mail\b/.test(q)) return "email";
  if (/\b(phone|mobile|cell)\b/.test(q)) return "phone";
  if (/\b(start date|when (?:can|could) you (?:start|begin)|earliest (?:start|date)|available to start|notice period)\b/.test(q)) return "earliest_start";
  if (/\b(weekends?|evenings?|nights?|overnight|shifts?|which days|days (?:are you|of the week)|availability|available to work)\b/.test(q)) return "availability";
  if (/\bhours (?:per|a|each) week\b|\bfull[- ]time or part[- ]time\b|\bfull[- ]time\b|\bpart[- ]time\b/.test(q)) return "hours";
  if (/\b(desired|expected|expectations?|requirements?)\b[^?]{0,30}\b(pay|salary|wage|rate|compensation)\b|\b(pay|salary|wage|compensation) (?:expectations?|requirements?|desired|expected)\b/.test(q)) return "desired_pay";
  if (/\brelocat\w*\b/.test(q)) return "willing_to_relocate";
  if (/\b(reliable )?transportation\b|\bcommute\b/.test(q)) return "transportation";
  if (/\bdriver'?s? licen[cs]e\b|\bdriving licen[cs]e\b/.test(q)) return "drivers_license";
  if (/\b(city|town|where do you (?:live|reside)|current location|located)\b/.test(q)) return "city";
  if (/\byears? of (?:\w+ ){0,3}experience\b|\bhow many years\b/.test(q)) return /\byears? of (?:professional |relevant |work |total )?experience\b|\bhow many years (?:of )?(?:professional |relevant |work |total )?experience (?:do|have)\b/.test(q) ? "years_experience" : "specific_years";
  if (/\b(highest (?:level of )?education|degree|diploma|education level|school completed)\b/.test(q)) return "education";
  if (/\bbackground check|drug (?:screen|test)\b/.test(q)) return "can_background_check";
  return null;
}

/** The person's facts this program may answer from: only what is verified (or implied by what they said). */
export function factsFrom(p, marks = [], now = new Date()) {
  if (!p) return {};
  const ok = (field) => ["verified", "derived"].includes(factClass(field, p, marks, now));
  // Only plain values (a word, a number, yes/no, a list of words): a structured value is never typed as text.
  const plain = (v) => ["string", "number", "boolean"].includes(typeof v) || (Array.isArray(v) && v.every((x) => typeof x === "string"));
  const val = (v) => (v === null || v === undefined || !plain(v) || String(v).trim() === "" ? undefined : v);
  const f = {
    first_name: val(p.first_name ?? String(p.full_name ?? "").trim().split(/\s+/)[0]),
    last_name: val(p.last_name ?? String(p.full_name ?? "").trim().split(/\s+/).slice(1).join(" ")),
    full_name: val(p.full_name ?? [p.first_name, p.last_name].filter(Boolean).join(" ")),
    email: val(p.email),
    phone: val(p.phone),
    city: val(p.city ?? p.home_city),
    earliest_start: val(p.earliest_start ?? p.start_date),
    availability: val(p.availability),
    hours: val(p.hours ?? p.employment_type),
    desired_pay: val(p.desired_pay ?? p.desired_salary ?? p.salary_expectation),
    transportation: val(p.transportation),
    drivers_license: val(p.drivers_license),
    years_experience: val(p.years_experience),
    education: val(p.education ?? p.highest_degree ?? p.education_level),
  };
  // Facts the fact gate holds: only where verified or implied.
  for (const k of ["work_authorized", "needs_sponsorship", "over_18", "willing_to_relocate", "can_background_check"]) if (val(p[k]) !== undefined && ok(k)) f[k] = p[k];
  return Object.fromEntries(Object.entries(f).filter(([, v]) => v !== undefined));
}

const norm = (s) => String(s ?? "").toLowerCase().replace(/[^a-z0-9+$ ]+/g, " ").replace(/\s+/g, " ").trim();
const yesNo = (v) => {
  const s = norm(v);
  if (v === true || /^(yes|y|true)$/.test(s)) return "yes";
  if (v === false || /^(no|n|false)$/.test(s)) return "no";
  return null;
};

/**
 * One option among a field's, for a value; null where none fits (never
 * forced: a near option is not the same answer). Numbers fall in ranges
 * ("2-4", "5+", "Less than 1").
 */
export function optionFor(options, value) {
  const opts = (options ?? []).filter((o) => norm(o) && !/^(select|choose|please select|--)/i.test(String(o).trim()));
  if (!opts.length) return null;
  const yn = yesNo(value);
  if (yn) return opts.find((o) => norm(o) === yn || norm(o).startsWith(`${yn} `)) ?? null;
  const v = norm(value);
  const exact = opts.find((o) => norm(o) === v);
  if (exact) return exact;
  const n = Number(String(value).replace(/[^0-9.]/g, ""));
  if (Number.isFinite(n) && /\d/.test(String(value))) {
    for (const o of opts) {
      const s = norm(o);
      const range = s.match(/(\d+) (?:to )?(\d+)/) ?? s.match(/(\d+)\s*-\s*(\d+)/);
      if (range && n >= Number(range[1]) && n <= Number(range[2])) return o;
      const plus = s.match(/(\d+) ?\+|(\d+) or more|more than (\d+)/);
      if (plus && n >= Number(plus[1] ?? plus[2] ?? plus[3]) + (plus[3] ? 0.0001 : 0)) return o;
      const less = s.match(/less than (\d+)|under (\d+)/);
      if (less && n < Number(less[1] ?? less[2])) return o;
    }
  }
  const words = v.split(" ").filter((w) => w.length > 2);
  const contains = opts.filter((o) => norm(o).includes(v) || (words.length && words.every((w) => norm(o).includes(w))));
  return contains.length === 1 ? contains[0] : null;
}

/**
 * The answer for one field from the facts: { value } or { left: reason }.
 * A field is { label, type, options, required, multiple }.
 */
export function answerFact(field, facts) {
  const q = questionOf(field?.label ?? "") || String(field?.label ?? "");
  const topic = topicOf(q);
  if (topic === "sensitive") return { left: "sensitive", topic };
  if (!topic || topic === "specific_years") return { left: "no_fact", topic };
  const v = facts?.[topic];
  if (v === undefined || v === null || v === "") return { left: "no_fact", topic };
  const options = field?.options ?? [];
  if (field?.type === "checkbox" && !options.length) {
    const yn = yesNo(v);
    return yn ? { value: yn === "yes", topic } : { left: "no_fact", topic };
  }
  // "Can you work weekends?" against the days and shifts on file: Yes where they say so, never a No they did not say.
  if (topic === "availability" && options.length && optionFor(options, "yes") && typeof v !== "boolean" && !yesNo(v)) {
    const asked = String(q).toLowerCase().match(/\b(weekends?|evenings?|nights?|overnights?|mornings?|afternoons?|weekdays?|holidays?|days)\b/)?.[1]?.replace(/s$/, "");
    const have = norm(Array.isArray(v) ? v.join(" ") : v);
    return asked && have.includes(asked) ? { value: optionFor(options, "yes"), topic } : { left: "no_fact", topic };
  }
  if (options.length) {
    if (Array.isArray(v) || (field?.multiple && typeof v === "string" && /[,;]/.test(v))) {
      const list = Array.isArray(v) ? v : String(v).split(/[,;]/);
      const picked = list.map((x) => optionFor(options, x)).filter(Boolean);
      return picked.length ? { value: [...new Set(picked)], topic } : { left: "no_option", topic };
    }
    const o = optionFor(options, v);
    return o ? { value: o, topic } : { left: "no_option", topic };
  }
  return { value: Array.isArray(v) ? v.join(", ") : String(v), topic };
}

/** A question that wants written words rather than a fact. */
export const WRITTEN = /\b(describe|explain|tell us|why do you|why are you|what interests|briefly|in a few sentences|in your own words|share an example|give an example)\b/i;

/** Text with the person's identifying details taken out, for a model. */
export function deidentify(text, p = {}) {
  let t = String(text ?? "");
  for (const v of [p.full_name, p.first_name, p.last_name, p.email, p.phone, p.street, p.address, p.linkedin_url, p.website]) {
    const s = String(v ?? "").trim();
    if (s.length >= 2) t = t.split(s).join("[redacted]");
  }
  return t
    .replace(/[\w.+-]+@[\w-]+\.[\w.-]+/g, "[email]")
    .replace(/https?:\/\/\S+|www\.\S+/gi, "[link]")
    .replace(/\+?\d[\d\s().-]{7,}\d/g, "[number]")
    .replace(/\b\d{1,5} [A-Z][a-z]+ (?:St|Street|Ave|Avenue|Rd|Road|Blvd|Lane|Ln|Dr|Drive|Way|Court|Ct)\b\.?/g, "[address]")
    .replace(/\b\d{5}(?:-\d{4})?\b/g, "[zip]");
}

// ----------------------------------------------------------------------------
// The plan for an opened page
// ----------------------------------------------------------------------------

/**
 * What to do with an opened page: { method, reason, kind, answers, left, ai,
 * delegation }. method: "fill" (a screening questionnaire answered from
 * verified facts), "agent" (a test both permissions allow), "done" (the
 * page says it was completed), "expired", or "handoff" (the person's).
 * answers: [{ field, value, by: "fact" | "model" }]; left: [{ label, why }].
 */
export function planFor({ assessment = {}, snap = {}, facts = {}, qzAnswers = null, model = false, authorized = false, style = null } = {}) {
  const text = String(snap.text ?? "");
  const st = pageStatus(text);
  if (st === "completed") return { method: "done", reason: "page_says_completed", answers: [], left: [] };
  if (st === "expired") return { method: "expired", reason: "page_expired", answers: [], left: [] };
  const req = requirementsOf(snap);
  const dest = discoverAssessmentDestination(snap.url ?? assessment.link);
  const provider = providerOf({ link: dest.finalUrl ?? snap.url ?? assessment.link, text });
  // What the page itself says about AI and someone else completing it: a prohibition anywhere wins.
  const said = statementsIn(text);
  const pick = (about, kept) => {
    const s = said.filter((x) => x.about === about).map((x) => x.stance);
    if (s.includes("prohibited") || kept === "prohibited") return "prohibited";
    if (s.includes("permitted") || kept === "permitted") return "permitted";
    return "not stated";
  };
  const ai = pick("ai", assessment.ai_stance);
  const delegation = pick("delegation", assessment.delegation);
  const fields = (snap.fields ?? []).filter((f) => f.type !== "password" && f.type !== "file" && f.kind !== "slider");
  // Files the page asks for (assesswidgets.mjs): a resume is the member's own resume; anything else, a work sample's
  // written response, made as a PDF (assessrun.mjs prepareUploads).
  const files = (snap.fields ?? []).filter((f) => f.type === "file");
  const isResumeBox = (f) => /\b(resume|résumé|cv|curriculum vitae)\b/i.test(String(f.label ?? ""));
  const pageKind = testKindOf(text, provider, null);
  const recorded = assessment.test_kind && assessment.test_kind !== "unknown" ? assessment.test_kind : null;
  // A form of nothing but fact questions is a questionnaire whatever the invitation called it, unless a provider tests ability.
  const factual = fields.length > 0 && fields.every((f) =>
    topicOf(questionOf(f.label ?? "") || f.label) !== null
    || WRITTEN.test(String(f.label ?? ""))
    || (qzAnswers != null && "value" in questionZeroAnswer(f, qzAnswers))
  );
  let kind = recorded ?? (pageKind !== "unknown" ? pageKind : factual ? "screening_questionnaire" : "unknown");
  if (THEIRS.has(pageKind)) kind = pageKind;
  if (ABILITY.has(pageKind) && kind === "screening_questionnaire" && !factual) kind = pageKind;
  if (req.timed && kind === "screening_questionnaire" && !factual) kind = "cognitive";
  const base = { kind, ai, delegation, requirements: req };
  if (req.walls.length) return { ...base, method: "handoff", reason: req.walls[0], answers: [], left: [] };
  if (THEIRS.has(kind)) return { ...base, method: "handoff", reason: "measures_the_person", answers: [], left: [] };
  if (SELF_REPORT.has(kind) || (snap.deck && kind !== "screening_questionnaire")) {
    // A personality questionnaire: the member's own work style answers it, or it is theirs.
    const personal = { ...base, kind: "personality" };
    if (ai === "prohibited" || delegation === "prohibited") return { ...personal, method: "handoff", reason: delegation === "prohibited" ? "delegation_prohibited" : "ai_prohibited", answers: [], left: [] };
    if (!style) return { ...personal, method: "handoff", reason: "no_work_style", answers: [], left: [] };
    if (!authorized) return { ...personal, method: "handoff", reason: "member_not_authorized", answers: [], left: [] };
    // A deck of cards (Traitify and its like): answered card by card (assessrun.mjs runDeck).
    if (snap.deck) return { ...personal, method: "deck", reason: "own_work_style", answers: [], left: [] };
    // Statements on a scale (agree / disagree; like me / not like me): each from the member's own description.
    const scale = fields.filter((f) => (f.options ?? []).length >= 2);
    if (!scale.length) return { ...personal, method: "handoff", reason: "nothing_to_answer", answers: [], left: [] };
    const answers = [];
    const left = [];
    for (const f of fields) {
      if (!(f.options ?? []).length) { if (f.required) left.push({ label: f.label, why: "not_a_statement" }); continue; }
      const own = styleOption(f, style);
      if (own !== null) answers.push({ field: f, value: own, by: "style" });
      else if (model) answers.push({ field: f, by: "model", style: true });
      else left.push({ label: f.label, why: "no_model" });
    }
    if (left.length) return { ...personal, method: "handoff", reason: "needs_their_answer", answers: [], left };
    return { ...personal, method: "agent", reason: "own_work_style", answers, left };
  }
  if (!fields.length && !files.length) return { ...base, method: "handoff", reason: "nothing_to_answer", answers: [], left: [] };

  if (kind === "screening_questionnaire" && factual) {
    if (ai === "prohibited" || delegation === "prohibited") return { ...base, method: "handoff", reason: delegation === "prohibited" ? "delegation_prohibited" : "ai_prohibited", answers: [], left: [] };
    const answers = [];
    const left = [];
    for (const f of fields) {
      // A sensitive or legal question is the person's however it is worded, "explain" or not.
      if (topicOf(questionOf(f.label ?? "") || f.label) === "sensitive") { left.push({ label: f.label, why: "sensitive" }); continue; }
      if (WRITTEN.test(String(f.label ?? "")) && (f.tag === "textarea" || f.type === "text")) {
        if (model) answers.push({ field: f, by: "model", written: true });
        else left.push({ label: f.label, why: "written_answer" });
        continue;
      }
      const got = answerFact(f, facts);
      if ("value" in got) answers.push({ field: f, value: got.value, by: "fact", topic: got.topic });
      else if (got.left === "sensitive") left.push({ label: f.label, why: "sensitive" });
      else {
        const qz = qzAnswers ? questionZeroAnswer(f, qzAnswers) : { left: "no_fact" };
        if ("value" in qz) answers.push({ field: f, value: qz.value, by: "fact", topic: "question_zero" });
        else if (f.required) left.push({ label: f.label, why: got.left });
      }
    }
    for (const f of files) {
      if (isResumeBox(f)) answers.push({ field: f, value: "__resume__", by: "resume" });
      else if (f.required) left.push({ label: f.label, why: "file_asked" });
    }
    if (left.some((l) => l.why === "sensitive")) return { ...base, method: "handoff", reason: "sensitive_question", answers: [], left };
    if (left.length) return { ...base, method: "handoff", reason: "needs_their_answer", answers: [], left };
    return { ...base, method: "fill", reason: "factual_form", answers, left };
  }

  // A test of ability: a written exercise or work sample unless forbidden in writing; anything else only with both
  // permissions in writing; and a model to answer with.
  const d = executorFor({ test_kind: ABILITY.has(kind) ? kind : "unknown", link: assessment.link ?? snap.url ?? null, ai, delegation, agentLive: true });
  if (d.executor !== "agent" || !ABILITY.has(kind)) return { ...base, method: "handoff", reason: req.timed && d.executor !== "agent" ? `timed_${d.reason}` : d.reason, answers: [], left: [] };
  // gen/assess: never a test of the person's own ability, and never without the member's own authorization.
  if (MEASURES_THEM.has(kind) || !DELEGABLE.has(kind)) return { ...base, method: "handoff", reason: "measures_the_person", answers: [], left: [] };
  if (!authorized) return { ...base, method: "handoff", reason: "member_not_authorized", answers: [], left: [] };
  if (!model) return { ...base, method: "handoff", reason: "both_permitted_no_model", answers: [], left: [] };
  const answers = [];
  const left = [];
  for (const f of fields) {
    const t = topicOf(questionOf(f.label ?? "") || f.label);
    if (t === "sensitive") left.push({ label: f.label, why: "sensitive" });
    else if (t && t !== "specific_years") {
      const got = answerFact(f, facts);
      if ("value" in got) answers.push({ field: f, value: got.value, by: "fact", topic: t });
      else {
        const qz = qzAnswers ? questionZeroAnswer(f, qzAnswers) : { left: "no_fact" };
        if ("value" in qz) answers.push({ field: f, value: qz.value, by: "fact", topic: "question_zero" });
        else left.push({ label: f.label, why: got.left });
      }
    } else answers.push({ field: f, by: "model", written: !(f.options ?? []).length });
  }
  // A work sample's file: the written response, made as a PDF; a resume box: the resume.
  for (const f of files) {
    if (isResumeBox(f)) answers.push({ field: f, value: "__resume__", by: "resume" });
    else answers.push({ field: f, by: "model", written: true, upload: true });
  }
  if (left.length) return { ...base, method: "handoff", reason: left.some((l) => l.why === "sensitive") ? "sensitive_question" : "needs_their_answer", answers: [], left };
  return { ...base, method: "agent", reason: d.reason, answers, left };
}

/**
 * Multi-page questionnaire execution loop (pure orchestration; browser IO injected).
 * Re-verifies STOP, page walls, sensitive questions, verified facts / Question Zero 2.0,
 * readback verification, and loop detection on every page before pressing Next.
 * Stops before the final Submit press and returns { outcome: "ready_to_submit", ... }
 * so the caller's begin_submit gate owns the one final press.
 */
export async function runMultiPageSteps({
  assessment = {},
  facts = {},
  qzAnswers = null,
  model = false,
  authorized = false,
  style = null,
  maxPages = 8,
  maxRetries = 2,
  autopilot = async () => true,
  readStep,
  fillStep,
  verifyStep = async () => ({ ok: true }),
  pressNext,
} = {}) {
  const seenPages = new Set();
  let pagesCompleted = 0;
  let totalFieldsAnswered = 0;
  let retries = 0;

  for (let step = 0; step < maxPages; step++) {
    if ((await autopilot()) !== true) {
      return { outcome: "stopped", reason: "stop", pagesCompleted, totalFieldsAnswered, retries, lastPlan: null, lastSnap: null };
    }
    let stepData = null;
    let lastErr = null;
    for (let attempt = 0; attempt <= maxRetries; attempt++) {
      try {
        stepData = await readStep(step);
        lastErr = null;
        break;
      } catch (e) {
        lastErr = e;
        if (attempt < maxRetries && isRecoverableAssessmentError(e)) { retries++; continue; }
        return { outcome: "handoff", reason: "step_read_error", pagesCompleted, totalFieldsAnswered, retries, lastPlan: null, lastSnap: null };
      }
    }
    if (lastErr || !stepData?.snap) {
      return { outcome: "handoff", reason: "step_read_error", pagesCompleted, totalFieldsAnswered, retries, lastPlan: null, lastSnap: null };
    }
    const { snap, actionKind } = stepData; // actionKind: "next" | "submit" | "none"
    const fp = `${snap.url ?? ""}|${(snap.fields ?? []).map((f) => f.label).join(",")}|${String(snap.text ?? "").slice(0, 200)}`;
    if (seenPages.has(fp)) {
      return { outcome: "handoff", reason: "step_loop_detected", pagesCompleted, totalFieldsAnswered, retries, lastPlan: null, lastSnap: snap };
    }
    seenPages.add(fp);

    const plan = planFor({ assessment, snap, facts, qzAnswers, model, authorized, style });
    if (plan.method === "done") return { outcome: "done", reason: plan.reason, pagesCompleted, totalFieldsAnswered, retries, lastPlan: plan, lastSnap: snap };
    if (plan.method === "expired") return { outcome: "expired", reason: plan.reason, pagesCompleted, totalFieldsAnswered, retries, lastPlan: plan, lastSnap: snap };
    if (plan.method === "handoff") return { outcome: "handoff", reason: plan.reason, pagesCompleted, totalFieldsAnswered, retries, lastPlan: plan, lastSnap: snap };

    let typed = 0;
    for (let attempt = 0; attempt <= maxRetries; attempt++) {
      try {
        typed = await fillStep(plan.answers, step);
        break;
      } catch (e) {
        if (attempt < maxRetries && isRecoverableAssessmentError(e)) { retries++; continue; }
        return { outcome: "handoff", reason: "could_not_fill", pagesCompleted, totalFieldsAnswered, retries, lastPlan: plan, lastSnap: snap };
      }
    }
    if (typed < plan.answers.length) {
      return { outcome: "handoff", reason: "could_not_fill", pagesCompleted, totalFieldsAnswered, retries, lastPlan: plan, lastSnap: snap };
    }
    const verified = await verifyStep(step).catch(() => ({ ok: false }));
    if (!verified?.ok) {
      return { outcome: "handoff", reason: "readback_held", pagesCompleted, totalFieldsAnswered, retries, lastPlan: plan, lastSnap: snap };
    }
    totalFieldsAnswered += typed;

    if (actionKind === "submit") {
      pagesCompleted++;
      return { outcome: "ready_to_submit", reason: plan.reason, pagesCompleted, totalFieldsAnswered, retries, lastPlan: plan, lastSnap: snap };
    }
    if (actionKind === "next") {
      if ((await autopilot()) !== true) {
        return { outcome: "stopped", reason: "stop", pagesCompleted, totalFieldsAnswered, retries, lastPlan: plan, lastSnap: snap };
      }
      try {
        await pressNext(step);
      } catch (e) {
        return { outcome: "handoff", reason: isRecoverableAssessmentError(e) ? "next_step_timeout" : "next_step_failed", pagesCompleted, totalFieldsAnswered, retries, lastPlan: plan, lastSnap: snap };
      }
      pagesCompleted++;
      continue;
    }
    return { outcome: "handoff", reason: "no_submit", pagesCompleted, totalFieldsAnswered, retries, lastPlan: plan, lastSnap: snap };
  }
  return { outcome: "handoff", reason: "max_pages_exceeded", pagesCompleted, totalFieldsAnswered, retries, lastPlan: null, lastSnap: null };
}

/**
 * For a statement on a scale that names one of the member's traits plainly: the option at the end of the scale that
 * says what they said of themselves ("Strongly agree" / "Very accurate" for Me; the other end for Not Me). Null where
 * the statement names no trait plainly, or the scale has no such ends (the model then matches it). Pure.
 */
export function styleOption(field, style) {
  const opts = field?.options ?? [];
  const own = cardAnswer(field?.label ?? "", style);
  if (!own || opts.length < 2) return null;
  const YES = /\b(strongly agree|very accurate|very much like me|exactly like me|always|completely agree|totally agree)\b/i;
  const NO = /\b(strongly disagree|very inaccurate|not at all like me|not like me at all|never|completely disagree|totally disagree)\b/i;
  const yes = opts.find((o) => YES.test(o)) ?? (opts.length === 2 && /\b(yes|agree|me|true|like me)\b/i.test(opts[0]) ? opts[0] : null);
  const no = opts.find((o) => NO.test(o)) ?? (opts.length === 2 && /\b(no|disagree|not me|false|not like me)\b/i.test(opts[1]) ? opts[1] : null);
  return own === "me" ? yes : no;
}

/**
 * cert/assess: what the record does with each field of a form, for the
 * rehearsal's masked report and for filling it: [{ n, topic, outcome, why,
 * field, value }]. outcome is "filled" (a verified fact answers it),
 * "protected" (a sensitive or legal question: never answered here) or "left"
 * (the person's: no verified fact, a written answer, no option that fits).
 * Password and file fields are never touched.
 */
export function fieldOutcomes({ snap = {}, facts = {} } = {}) {
  const out = [];
  let n = 0;
  for (const f of snap.fields ?? []) {
    if (f.type === "password" || f.type === "file") continue;
    n++;
    const topic = topicOf(questionOf(f.label ?? "") || f.label);
    if (topic === "sensitive") { out.push({ n, topic, outcome: "protected", why: "sensitive", field: f }); continue; }
    if (WRITTEN.test(String(f.label ?? "")) && (f.tag === "textarea" || f.type === "text") && !topic) { out.push({ n, topic: "written", outcome: "left", why: "written_answer", field: f }); continue; }
    const got = answerFact(f, facts);
    if ("value" in got) out.push({ n, topic: got.topic ?? topic, outcome: "filled", why: "verified_fact", field: f, value: got.value });
    else out.push({ n, topic: topic ?? "unknown", outcome: got.left === "sensitive" ? "protected" : "left", why: got.left ?? "no_fact", field: f });
  }
  return out;
}

/** The masked lines for one form: a topic and an outcome per field, never a label or a value. */
export function outcomeLines(k, outcomes) {
  const say = { filled: "filled from record", left: "left for the person", protected: "protected" };
  const tally = { filled: 0, left: 0, protected: 0 };
  for (const o of outcomes) tally[o.outcome]++;
  return [
    `  form #${k}: ${outcomes.length} field(s); filled from record ${tally.filled}, left for the person ${tally.left}, protected ${tally.protected}`,
    ...outcomes.map((o) => `    field #${o.n} ${o.topic}: ${say[o.outcome]}${o.outcome === "filled" ? "" : ` (${o.why})`}`),
  ];
}

/** Whether the page after Submit says it was received. */
export function confirmedAfter(text) {
  const t = String(text ?? "");
  return pageStatus(t) === "completed" || done.assessmentDone("", t) || /\b(thank you|thanks)\b[^.]{0,80}\b(submitted|received|complet\w*|responses?|answers?)\b|\b(submission|responses?) (?:has been |have been |was |were )?(?:received|recorded|submitted)\b/i.test(t);
}

/**
 * The lane's verdict for one assessment, as recorded: the assessments row's
 * patch for a completion, kept honest about who completed it and under what
 * permission.
 */
export function completionPatch({ plan, evidence = [], at, confirmed, method }) {
  const by = method === "agent" ? "agent" : "form_engine";
  return {
    status: confirmed ? "completed" : undefined,
    completed_at: confirmed ? at : undefined,
    completed_by: confirmed ? by : undefined,
    executor: by,
    executor_reason: plan.reason,
    submission: {
      by: method === "agent" ? "applynow_agent" : "applynow_form",
      pressed_at: at,
      confirmed_at: confirmed ? at : null,
      permission: method === "agent" ? { ai: plan.ai, delegation: plan.delegation, evidence: evidence.map((e) => ({ about: e.about, where: e.where, hash: e.hash })) } : "factual_questionnaire",
      answered: { facts: plan.answers.filter((a) => a.by === "fact").length, model: plan.answers.filter((a) => a.by === "model").length },
    },
  };
}
