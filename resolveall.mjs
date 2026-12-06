/**
 * Resolve everything the record can settle, then send back what is fully
 * answered: the one pass behind the "Resolve All & Resume Applying" button
 * and the same pass every round, before the claims (answerback.mjs).
 *
 * For each question a parked posting stopped on, in this order, and the
 * first that settles it:
 *  1. the answer path (answerpath.mjs planAnswer): the person's own answer,
 *     the record (knowledge.mjs: years over dated, merged employment
 *     periods; a degree; a licence; pay from their own floor), their
 *     confirmed availability (availprofile.mjs), a confirmed profile fact,
 *     a statement they answered, a deduction (prior employment from a
 *     history they confirmed complete), the option rules, a written answer
 *     from the resume and the posting;
 *  2. a standing answer the person authorized once (standing.mjs), only
 *     where the question genuinely asks the same thing;
 *  3. voluntary self-identification nobody chose: the form's own way of
 *     declining where the list has one (the owner's rule of 1 Dec), else
 *     the posting waits;
 *  4. open-ended prose written in-house (prose.mjs writeAnswer, agent A2;
 *     no model in this pass), checked with writtenSound;
 *  5. each answer then checked again, independently, against the record
 *     (verifyAnswer): a list's own line, never a protected topic from a
 *     preference or prose, a standing answer read again, years read again;
 *     an answer that fails is no answer, and the person is asked.
 * What is left becomes one item per meaning for the person (askOf), each
 * with the postings it holds and the postings answering it alone frees.
 *
 * Every fact carries a class: confirmed (the person said it), derived (a
 * logical or arithmetic step from what they said), preference (a standing
 * answer they authorized), generated (prose), unknown.
 *
 * Released: a posting parked "incomplete" whose every question is settled,
 * with the same guards as every other offer (never pressed, sent,
 * receipted, held as uncertain, or marked as stopping twice; read again by
 * the update itself), and never one a human-check rule would hold the
 * moment it is queued (agent T's ruleheld.mjs, where present). Back in the
 * queue it meets the claim's own rules: the day's cap, STOP, the radius.
 *
 *   node forusers.mjs resolveall.mjs audit      the backlog, in counts (reads only)
 *   node forusers.mjs resolveall.mjs capacity   shared model requests by consumer (reads only)
 *   node forusers.mjs resolveall.mjs pass       the pass itself (writes; the button's job)
 *
 * Counts only in the log: never a question, an answer or an employer.
 */
import { ownerRuleAnswer } from "./ownerrules.mjs";
import { basisAnswer, basisFamily } from "./basis.mjs";
import { signInBody } from "./enginecreds.mjs";
import "./quiet.mjs";
import { planAnswer, planPosting, writtenQuestion, writtenSound, askOf, leftKind, stopsOf, statementsWithTimes, BACK_KEY, GROUP_WORDING_AT } from "./answerpath.mjs";
import { standingAnswer, standingAsked, standingOf, standingWithDefaults, standingAssumed, howHeardDiscovery, STANDING } from "./standing.mjs";
import { selfIdCategory, selfIdPrefs, SELFID, maskSelfId, declines, ownLine } from "./selfid.mjs";
import { asksAvailability, workAvailability } from "./availprofile.mjs";
import { topicOf, fitAnswer, rangeOf, readOption, statusList, authorizedLine } from "./options.mjs";
import { isCompound, conditionsOf, postingCountry } from "./screening.mjs";
import { abroadAsked } from "./jobabroad.mjs";
import { stretch } from "./knowledge.mjs";
import { classifyApplicationRecovery } from "./activation.mjs";
import { intelOn } from "./intel.mjs";
import { questionKey } from "./normalize.mjs";
import { knowledgeAnswer, resumeSkills, resumeEducation } from "./knowledge.mjs";
import { heldFacts, confirmedBlankFacts, asVerified, statementsFrom, factOfQuestion } from "./factgate.mjs";
import { SENSITIVE_FACTS, confirmedFact, provenanceOf } from "./provenance.mjs";
import { wordingRows } from "./wording.mjs";
import { allRows } from "./pages.mjs";
import { ageAnswer as eligibilityAge, ageFrom } from "./eligibility.mjs";
import { legalTopic, legalTopicAboutThem, workAuthFromFacts, factAsked, permitHeldAsked } from "./legaltopic.mjs";
import { protectedAsk } from "./legalguard.mjs";
import { plainAnswer } from "./plainrules.mjs";
import { bestFitAnswer } from "./bestfit.mjs";
import { intelKind } from "./knowledge.mjs";
import { fieldAnswer, workHistoryAddressAsked, historyAddressesReady } from "./fieldanswer.mjs";
import { historyAddressHeld } from "./historyaddress.mjs"; // asr/exe4: a previous employer's address control, any system
import { recordAnswer } from "./recordanswer.mjs";
import { withoutMachineTail } from "./labeltail.mjs";
import { onceAsked } from "./labelagain.mjs";
import { fillBlankFirm, blankFirmOn } from "./blankfirm.mjs";
import { i9Ability, i9AbilityOn } from "./i9ability.mjs";
import { jobCountryUS, jobCountryElsewhere, postingElsewhere } from "./jobcountry.mjs";
import { foundationKept } from "./foundation.mjs";
import { workWritten } from "./workwritten.mjs";
import { ageRangePick } from "./agerange.mjs";
import { AGE_GROUP, DOB_FIELD } from "./factkeys.mjs";
import { mustRead, notThere, RecordReadError, readFailedLine } from "./recordread.mjs";
import { usableAnswers } from "./recordanswers.mjs";
import { workFactAsk } from "./workask.mjs";
import { workCore } from "./workcore.mjs";
import { layerOfAsk } from "./asklayer.mjs";
import { addressFor, rolesFrom, loadStored } from "./employerhistory.mjs";
import { refusedIntoPass, REFUSED_KEY } from "./refusedback.mjs";
import { cleanLabel, notApplicationField, howHeardAnswer, discoveryOf, ageThreshold, ageAnswer, hoursAsked, hoursAnswer, citizenshipBare, citizenshipGroupAsked, citizenshipOtherAsked, citizenshipAnswer, licenceLettersAsked, licenceLettersAnswer, priorPhraseQuestion, termsAuthorized, gpaAsked, gpaAnswer, middleNameAnswer, timeZoneAnswer, contactMethodAnswer } from "./formintel.mjs";
import { withOwnerStatements } from "./standingdefaults.mjs";

// ---------------------------------------------------------------------------
// Open-ended prose (agent A2, prose.mjs): in-house first, loaded once.
// ---------------------------------------------------------------------------
export const PROSE = { write: null, loaded: false };
/** Load A2's writer where it is on this branch; without it, prose stays the answer path's own. */
export async function loadProse() {
  if (PROSE.loaded) return PROSE.write;
  PROSE.loaded = true;
  try {
    const m = await import("./prose.mjs");
    if (typeof m.writeAnswer === "function") PROSE.write = m.writeAnswer;
  } catch { PROSE.write = null; }
  return PROSE.write;
}

/**
 * Voluntary self-identification nobody chose: the form's own decline, where
 * it has one (the owner's rule of 1 Dec). It reverses the standing rule of
 * 30 Nov ("never a decline nobody chose", selfid.mjs, docs/DEFAULTS.md).
 * GRANTED by the owner in the Overdrive message (1 Dec, 11 PM ET: "optional
 * demographic (self-ID) questions with no authorized answer: choose the
 * decline-to-answer option"), so it is on by default, in this pass and in
 * the applier alike; the repository variable SELFID_DECLINE_UNCHOSEN=0 turns
 * it off. Never a substantive answer: only the form's own decline line, and
 * never over the person's own choice (an "ask me each time" stays theirs).
 */
export const declineUnchosen = (env = process.env) => String(env?.SELFID_DECLINE_UNCHOSEN ?? "").trim() !== "0";

const PROTECTED = new Set(["selfid", "citizenship", "clearance", "criminal", "prior", "termination", "conflict", "restrictive", "workauth", "sponsorship", "age"]);
const YES_NO_START = /^(have|has|had|were|was|are|is|do|does|did|will|would|can|could|may) (you|there|we)\b/;
const DATED = /\byears?\b|\bdated\b|\bwork history\b|\bemployment\b|\bmonths?\b/i;
const DECLINE_LINE = /\b(decline|do not wish|don ?t wish|prefer not|choose not|not to (answer|disclose|say|self identify)|i do not want to answer|rather not)\b/i;

// ---------------------------------------------------------------------------
// Sensitive facts: only where the person said them (agent M's provenance.mjs)
// ---------------------------------------------------------------------------

/**
 * Each sensitive fact (work authorization, sponsorship, citizenship and the
 * self-identification columns) as the person said it, and null where its
 * provenance is unknown (nothing on file, or a former default nobody
 * confirmed): M's `confirmedFact`, over the review's marks and the person's
 * own answers. Never inferred from another fact. Pure.
 */
export function sensitiveFacts(raw = {}, marks = [], answers = []) {
  const own = (answers ?? []).filter((a) => a?.provenance === "person");
  return Object.fromEntries(Object.keys(SENSITIVE_FACTS).map((f) => [f, confirmedFact(f, raw ?? {}, marks ?? [], own, factOfQuestion)]));
}

/**
 * The profile the pass answers from: the held default facts as factgate.mjs
 * holds them, and every sensitive fact only where the person said it (a
 * veteran status nobody chose is no answer here, not a decline). Pure.
 */
export function answeringProfile(raw = {}, held = [], marks = [], answers = []) {
  return { ...asVerified(raw ?? {}, held ?? []), ...sensitiveFacts(raw, marks, answers) };
}

/**
 * The facts a work-rights or citizenship answer stands on, by what it
 * says: work authorization; sponsorship; both for "authorized to work
 * without sponsorship" answered Yes; citizenship. Pure.
 */
export function factsUnder(topic, question, answer = "", company = "") {
  const k = questionKey(question, company);
  if (topic === "citizenship") return ["citizenship"];
  if (topic === "sponsorship") return ["needs_sponsorship"];
  if (topic === "workauth") return /sponsor/.test(k) && /^(y|true)/i.test(String(answer).trim()) ? ["work_authorized", "needs_sponsorship"] : ["work_authorized"];
  return [];
}

/** The class and the backlog category of what the answer path returned. Pure. */
export function classOfPlan(r) {
  const why = String(r?.why ?? "");
  if (!r || r.source === "person") return { cls: "unknown", category: "needs the person" };
  if (r.source === "verified") {
    if (/own answer|your own answer/i.test(why)) return { cls: "confirmed", category: "already answered" };
    if (/profile fact|confirmed availability|confirmed profile/i.test(why)) return { cls: "confirmed", category: "confirmed profile" };
    return { cls: "confirmed", category: "resume" };
  }
  if (r.source === "derived") {
    if (DATED.test(why)) return { cls: "derived", category: "calculation" };
    if (/radius|option rules/i.test(why)) return { cls: "derived", category: "confirmed profile" };
    return { cls: "derived", category: "resume" };
  }
  if (r.source === "deduced") {
    if (/work history|resume lists every|lists every employer/i.test(why)) return { cls: "derived", category: "complete history" };
    return { cls: "derived", category: "confirmed profile" };
  }
  if (r.source === "generated") return r.answer ? { cls: "generated", category: "prose" } : { cls: "unknown", category: "needs the person" };
  if (r.source === "preference") return { cls: "preference", category: "preference" };
  if (r.source === "declined") return { cls: "derived", category: "optional declined" };
  return { cls: "unknown", category: "needs the person" };
}

/** The knowledge handed to the prose writer: the person's record as this pass holds it. */
function proseKnowledge(ctx) {
  const p = ctx.profile ?? {};
  const resume = String(p.resume_text ?? "");
  let skills = [];
  let education = [];
  try { skills = resumeSkills(resume); } catch { skills = []; }
  try { education = resumeEducation(resume); } catch { education = []; }
  return { profile: p, roles: ctx.roles ?? [], resume_text: resume, skills, education, search: ctx.search ?? null };
}

/**
 * The one item the person is asked for a question the record leaves open:
 * askOf's, with a standing answer, the availability profile and an
 * unchosen self-identification named as what they are.
 */
export function askFor(question, company = "", p = {}, base = null) {
  const keys = standingAsked(question, company);
  // A key the owner's default answers (standingdefaults.mjs) is never asked as the standing question: where it did not
  // settle this question (no line of the list says it), the question itself is the person's.
  if (keys.length === 1 && !standingAssumed(p, keys[0])) return `standing:${keys[0]}`;
  if (asksAvailability(question) && !workAvailability(p)) return "availability:profile";
  // asr/rec3 (workask.mjs): a U.S. work-authorization or sponsorship question, however worded or joined, is its fact.
  const work = workFactAsk(question, company, p);
  if (work) return work;
  return base ?? askOf(question, company, p);
}

/** "Do you NOT require ...", "Are you not ...": the question asked the other way round. */
const NOT_FORM = /^(do|does|are|is|will|would|can|could|have|has|did) you not\b/;
export function negatedForm(question) {
  return NOT_FORM.test(questionKey(question));
}

/**
 * Prose about one kind of experience the record must show before it is
 * written for the person ("describe your experience leading a team"), and
 * prose only the person can give (a time they failed, a conflict, a gap):
 * { supported, why }. The in-house writer (A2) decides for itself where it
 * is present; this holds the answer path's own template to the same line.
 */
const ONLY_THEIRS_PROSE = /\b(a time (when )?you|tell us about a time|weakness\w*|failure|failed|mistake|conflict|gaps? in (your )?(employment|work)|employment gaps?|why did you leave|reason for leaving|terminated|fired)\b/;
const PROSE_NEEDS = [
  [/\b(lead|leading|led|leadership|supervis\w*|managing (a |the )?(team|staff|people|employees)|manage (a |the )?(team|staff|people))\b/, /\b(led|lead (a|the)|leader\w*|supervis\w*|managed (a |the )?(team|staff|crew|\d+)|manager|team of|mentor\w*|trained \d+|direct reports?)\b/i],
  [/\b(budget\w*|p and l|profit and loss)\b/, /\b(budget\w*|p&l|profit)\b/i],
  [/\b(sales|quota|revenue)\b/, /\b(sales|sold|quota|revenue|seller|upsell\w*)\b/i],
];
export function proseSupported(question, resume = "") {
  const k = questionKey(question);
  if (ONLY_THEIRS_PROSE.test(k)) return { supported: false, why: "prose only the person can give" };
  for (const [asks, shows] of PROSE_NEEDS) if (asks.test(k) && !shows.test(String(resume ?? ""))) return { supported: false, why: "the record shows none of what it asks about" };
  return { supported: true, why: null };
}

// ---------------------------------------------------------------------------
// Years in a kind of role, over the dated jobs on record (merged, never
// counted twice): management, and "as a <title>"
// ---------------------------------------------------------------------------
const MGMT_ASKS = /\b(management|managerial|supervisory|people management|managing (people|staff|a team|teams|employees|others)|supervising (people|staff|a team|teams|employees|others)|as an? (manager|supervisor))\b/;
const MGMT_TITLE = /\b(manager|supervisor|director|head of|superintendent|foreman|forewoman|chief|vice president|vp|president|general manager|business owner|owner|co-?founder|founder|proprietor|managing partner)\b/i;
const MGMT_MAYBE = /\b(assistant|associate|deputy|lead|team lead|coordinator|shift lead|crew lead)\b/i;
const MGMT_DUTIES = /\b(supervis(?:ed|ing|ion)\s+(?:a\s+)?(?:team|staff|employees|associates|crew|\d+)|managed\s+(?:a\s+)?(?:team|staff|employees|associates|crew)|led\s+(?:a\s+)?(?:team|staff|employees|associates)|direct reports|performance reviews?\s+(?:for|of)\s+(?:staff|employees|associates))\b/i;
const NOT_A_TITLE = /\b(experience|role|position|capacity|field|industry|setting|environment|similar|related|relevant|equivalent)\b/;
/** What kind of role a question asks years of: { kind: "management" } | { kind: "title", words } | null. On a questionKey. */
export function roleYearsAsked(k) {
  if (!/\byears?\b/.test(k)) return null;
  if (MGMT_ASKS.test(k) && !/\b(project|product|property|case|account|program|risk|data|records?|inventory|time|vendor|change|quality)\s+management\b/.test(k)) return { kind: "management" };
  const m = k.match(/\b(?:as an?|working as an?|employed as an?)\s+([a-z][a-z ]{2,40}?)(?:\s+(?:in|at|for|with|role|position)\b.*)?$/);
  if (m && !NOT_A_TITLE.test(m[1])) return { kind: "title", words: m[1].trim().split(" ").filter((w) => w.length > 1 && !["a", "an", "the"].includes(w)) };
  return null;
}
const months = (spans) => { const set = new Set(); for (const [a, b] of spans) for (let x = a; x < b && set.size < 1200; x++) set.add(x); return set.size; };
/**
 * Years in the kind of role asked, from the person's dated jobs: { lo, hi,
 * evidence } (hi Infinity unless the person said their resume lists every
 * employer and every job is dated). Overlapping jobs count once. Pure.
 */
export function roleYears(asked, roles = [], p = {}, now = new Date()) {
  const rows = (roles ?? []).filter((r) => r && r.title).map((r) => ({ r, st: stretch(r.start_date, r.end_date, now) }));
  const dated = rows.filter((x) => x.st);
  const hasUndated = rows.some((x) => !x.st);
  if (!dated.length) return null;
  const title = (r) => questionKey(r.title ?? "");
  const dutiesOf = (r) => [r.details, r.description, r.summary, Array.isArray(r.bullets) ? r.bullets.join(" ") : r.bullets, Array.isArray(r.responsibilities) ? r.responsibilities.join(" ") : r.responsibilities].filter(Boolean).join(" ");
  const hasSupervisoryDuties = (r) => MGMT_DUTIES.test(dutiesOf(r));
  const sure = (r) => {
    if (asked.kind === "management") {
      if (MGMT_TITLE.test(r.title) && !MGMT_MAYBE.test(r.title)) return true;
      if (hasSupervisoryDuties(r)) return true;
      return false;
    }
    return asked.words.every((w) => title(r).split(" ").includes(w));
  };
  const maybe = (r) => asked.kind === "management" ? MGMT_TITLE.test(r.title) || MGMT_MAYBE.test(r.title) : sure(r);
  const yes = dated.filter((x) => sure(x.r));
  const lo = months(yes.map((x) => x.st.lo)) / 12;
  const complete = p?.statements?.resume_complete === "Yes";
  // An upper bound only for a job title ("as a nurse") over a history the
  // person confirmed complete; management can be part of any job's duties,
  // so its titles never prove a No.
  const hi = complete && !hasUndated && asked.kind === "title" ? months(dated.filter((x) => maybe(x.r)).map((x) => x.st.hi)) / 12 : Infinity;
  if (!yes.length && hi === Infinity) return null;
  return { lo, hi, evidence: yes.map((x) => `${x.r.title}, ${x.r.company ?? ""} (${x.r.start_date} - ${x.r.end_date || "Present"})`) };
}
/** The answer the years settle, in the list's words where there is a list: string or null. Pure. */
export function yearsAnswer(question, lines, iv) {
  const k = questionKey(question);
  const lo = Math.floor(iv.lo + 1e-9);
  const hi = iv.hi === Infinity ? Infinity : Math.floor(iv.hi + 1e-9);
  const th = k.match(/\b(?:at least|minimum of|a minimum of|more than|over|in excess of)\s+(\d{1,2})\b|\b(\d{1,2})\s*(?:\+|or more)\s*years?\b/);
  if (th && /^(do|have|are|did|would|is)\b/.test(k)) {
    const n = Number(th[1] ?? th[2]);
    const strict = /\b(more than|over|in excess of)\b/.test(k);
    const v = (strict ? iv.lo > n : iv.lo >= n) ? "Yes" : (strict ? iv.hi <= n : iv.hi < n) ? "No" : null;
    return v && lines.length ? fitAnswer(v, lines, question) : v;
  }
  if (lines.length >= 2) {
    const holds = lines.filter((o) => { const r = rangeOf(o); if (!r) return false; const top = r.hi === null ? Infinity : r.hi; return (r.loOpen ? iv.lo > r.lo : lo >= r.lo) && (r.hiOpen ? iv.hi < top : hi <= top); });
    return holds.length === 1 ? holds[0] : null;
  }
  if (!lines.length && /\bhow many\b|^(years|number of years)\b/.test(k) && lo === hi) return String(lo);
  return null;
}

// ---------------------------------------------------------------------------
// A language the person's own resume says they speak (never a No from absence)
// ---------------------------------------------------------------------------
const LANGS = ["spanish", "french", "mandarin", "cantonese", "chinese", "vietnamese", "korean", "german", "portuguese", "tagalog", "arabic", "russian", "japanese", "hindi", "italian", "polish", "haitian creole", "creole", "urdu", "bengali", "gujarati", "punjabi"];
export function languageAnswer(question, resume = "") {
  const k = questionKey(question);
  if (!/^(are|do|can|is) you\b/.test(k) || !/\b(bilingual|fluent\w*|speak|proficien\w*|conversational)\b/.test(k)) return null;
  const asked = LANGS.filter((l) => new RegExp(`\\b${l}\\b`).test(k));
  if (asked.length !== 1) return null;
  const l = asked[0];
  const text = String(resume ?? "").toLowerCase();
  const says = new RegExp(`\\b(bilingual[^.\\n]{0,30}\\b${l}\\b|\\b${l}\\b[^.\\n]{0,20}\\b(bilingual|fluent|native)|fluent (in )?[a-z ,/]{0,30}\\b${l}\\b|\\b${l}\\b \\((fluent|native|bilingual)\\))`).test(text);
  if (!says) return null;
  if (/\bconversational|basic|some\b/.test(k) && !/\bfluent|bilingual|native\b/.test(k)) return "Yes";
  return "Yes";
}

/**
 * Checked again, independently of what produced it, against the record and
 * the form: { ok, why }. Pure.
 */
/** "How did you hear about this job?" and its wordings (after questionKey). */
export const HOW_HEARD_Q = /\b(how|where) (did|do) you (first )?(hear|learn|find out|find|come across|see)\b|\b(referral|recruiting|application|candidate|lead) source\b|\bhow were you referred\b|^source$|^(how|where) (heard|found)\b/;
/**
 * The line of a "How did you hear about us?" list that says the answer: the same words; an employer's own site in
 * any wording ("Company Career Site", "Careers page", "Corporate website"); a board by its name; else the internet
 * or an online search; else "Other". Null where the list has none of these. Pure.
 */
export function howHeardLine(lines = [], answer = "") {
  const k = (x) => questionKey(String(x ?? ""));
  const want = k(answer);
  const ls = lines.map((l) => ({ l, k: k(l) })).filter((x) => x.k);
  const same = ls.find((x) => x.k === want);
  if (same) return same.l;
  const company = /\b(company|employer|corporate|career|careers|our) ?(web ?site|site|page|portal|careers?)?\b|\bweb ?site\b/;
  const board = /\b(indeed|linkedin|ziprecruiter|glassdoor|monster|careerbuilder|dice|handshake|simplyhired|google)\b/;
  if (company.test(want) || !board.test(want)) {
    const c = ls.find((x) => /\b(company|employer|corporate|career|careers)\b/.test(x.k) && /\b(web ?site|site|page|portal|careers?)\b/.test(x.k)) ?? ls.find((x) => /\bweb ?site\b/.test(x.k) && !board.test(x.k));
    if (c) return c.l;
  }
  const named = want.match(board)?.[1];
  if (named) { const b = ls.find((x) => x.k.includes(named)); if (b) return b.l; }
  const net = ls.find((x) => /\b(internet|online|web search|search engine|google)\b/.test(x.k));
  if (net) return net.l;
  const other = ls.find((x) => /^other\b/.test(x.k));
  return other ? other.l : null;
}

export function verifyAnswer(question, options = [], r = {}, ctx = {}) {
  const lines = (options ?? []).map((o) => String(o ?? "").trim()).filter(Boolean);
  const a = String(r?.answer ?? "").trim();
  if (!a) return { ok: false, why: "no answer" };
  if (lines.length && !lines.includes(a) && !a.split(", ").every((x) => lines.includes(x))) return { ok: false, why: "not a line of the form's own list" };
  const company = String(ctx.profile?.posting_company ?? ctx.posting?.company ?? "");
  let t = "other";
  try { t = topicOf(question, company); } catch { t = "other"; }
  if (PROTECTED.has(t) && (r.source === "preference" || r.source === "generated")) return { ok: false, why: `a protected topic (${t}) from a preference or prose` };
  // Operation Zero Blockers (held-out, agent ENG): the meaning, not only the topic's usual wording (legaltopic.mjs).
  const lt = legalTopic(question, company);
  if (lt && !PROTECTED.has(t)) {
    if (r.source === "generated" || (r.source === "preference" && lt !== "age")) return { ok: false, why: `a legally significant matter (${lt}) from a preference or prose` };
    // What a policy says of consequences ("falsification may result in termination") is not a statement about the person (legaltopic.mjs legalTopicAboutThem).
    if (/\b(terms|acknowledg\w*|within applying|authori[sz]ation to apply)\b/i.test(String(r.why ?? "")) && legalTopicAboutThem(question, company)) return { ok: false, why: `a legally significant matter (${lt}) read as an acknowledgement` };
    const need = { workauth: ["work_authorized"], sponsorship: ["needs_sponsorship"], citizenship: ["citizenship"] }[lt] ?? [];
    if (ctx.facts && need.length && !/own answer/i.test(String(r.why ?? "")) && need.some((f) => !String(ctx.facts[f] ?? "").trim())) return { ok: false, why: "a work-rights or citizenship fact the person has not said" };
  }
  // Work rights and citizenship stand only on the person's word (M's
  // provenance.mjs): the person's own answer to this meaning, or every fact
  // the answer rests on said by them. ctx.facts is sensitiveFacts().
  if (ctx.facts && ["workauth", "sponsorship", "citizenship"].includes(t) && !/own answer/i.test(String(r.why ?? ""))) {
    if (factsUnder(t, question, a, company).some((f) => !String(ctx.facts[f] ?? "").trim())) return { ok: false, why: "a work-rights or citizenship fact the person has not said" };
  }
  // A General Educational Development line only where the record says GED.
  if (/\bged\b/i.test(a) && !/\b(high school|diploma)\b/i.test(a) && !/\b(ged|general (educational|education) (development|diploma)|equivalency)\b/i.test(`${ctx.profile?.education_level ?? ""} ${ctx.profile?.resume_text ?? ""}`)) return { ok: false, why: "a GED line for a record that says no GED" };
  if (r.source === "generated") {
    if (lines.length) return { ok: false, why: "prose for a list" };
    const sup = proseSupported(question, ctx.profile?.resume_text ?? "");
    if (!sup.supported && !r.sources) return { ok: false, why: sup.why };
    if (YES_NO_START.test(questionKey(question, company)) && !writtenQuestion(question)) return { ok: false, why: "prose for a yes or no" };
    // The record is the resume and the person's own work history (titles, employers, dates, lines).
    const record = [ctx.profile?.resume_text ?? "", ...(ctx.roles ?? []).map((x) => [x?.title, x?.company, x?.start_date, x?.end_date, x?.details].filter(Boolean).join(" "))].join("\n");
    if (!writtenSound(a, { resume: record, job: ctx.posting ?? { company } })) return { ok: false, why: "the prose says what the record does not" };
  }
  if (r.source === "preference" && !r.compound) {
    const heard = lines.length && HOW_HEARD_Q.test(questionKey(question, company));
    // "How did you hear about us?" with no words of the member's own: the owner's default ("Company website",
    // formIntelAnswer), read again the same way (6 Dec 2026: refused on every list, then handed to the member).
    let again = standingAnswer(question, lines, ctx.profile ?? {}, company);
    if (!again && heard) { const f = formIntelAnswer(question, lines, { profile: ctx.profile ?? {}, posting: ctx.posting ?? null, company }); again = f?.answer ? { answer: f.answer } : null; }
    // "How did you hear about us?": read again in the list's own words, as the answer was put (howHeardLine).
    const back = again ? (again.pick ?? again.answer) : null;
    const same = back === a || (heard && howHeardLine(lines, back) === a);
    if (!again || !same) return { ok: false, why: "the standing answer does not read the same again" };
  }
  // The owner's rules (ownerrules.mjs): read again from the question and the record; another reading, or none, refuses it.
  if (/^resolve:owner-/.test(String(r.path ?? ""))) {
    const again = ownerRuleAnswer(question, { profile: ctx.profile ?? {}, roles: ctx.roles ?? [], company, lines, posting: ctx.posting ?? null, applier: ctx.applier === true });
    if (!again || again.answer !== a) return { ok: false, why: "the owner's rule does not read the same again" };
  }
  // Best fit (bestfit.mjs): read again from the member's own settings; another reading, or none, refuses it.
  if (r.path === "resolve:bestfit") {
    const again = bestFitAnswer(question, { profile: ctx.profile ?? {}, search: ctx.search ?? null, posting: ctx.posting ?? null, company, lines });
    const v = again ? (again.pick ?? (lines.length ? fitAnswer(again.answer, lines, question) : again.answer)) : null;
    if (!v || v !== a) return { ok: false, why: "the member's settings do not read the same again" };
  }
  if (r.source === "declined") {
    if (!selfIdCategory(question) || !lines.length || !(DECLINE_LINE.test(a) || declines(a)) || !lines.includes(a)) return { ok: false, why: "a decline that is not a self-identification list's own" };
  }
  if ((r.source === "derived" || r.source === "verified") && /\byears?\b/i.test(String(r.why ?? "")) && /\byears?\b/i.test(question)) {
    try {
      const k = knowledgeAnswer(question, lines, { profile: ctx.profile ?? {}, roles: ctx.roles ?? [], answers: ctx.answers ?? [], search: ctx.search ?? null, company });
      const v = lines.length ? k?.pick : k?.answer;
      if (v && String(v) !== a) return { ok: false, why: "the years read again say otherwise" };
    } catch { /* the answer path's own reading stands */ }
  }
  return { ok: true, why: null };
}

/**
 * fc-int2 (formintel.mjs): the questions on the owner's 1 Dec list that the
 * record and the posting settle: how the posting was found (its actual
 * discovery source; owner decision), an age threshold above 18 (the
 * person's standing answer), hours a week inside the form's range (the
 * confirmed availability), citizenship asked bare or of a group of
 * countries (only what the person said), a licence named by its letters,
 * and an agreement of a kind the person authorized once. { source, answer,
 * why } or { ask, why } (the one item to ask), with `override` where the
 * answer path's own reading (a configured default) gives way. Null: not one
 * of these. Pure.
 */
export function formIntelAnswer(question, lines = [], { profile = {}, posting = null, company = "" } = {}) {
  const p = profile ?? {};
  const k = questionKey(question, company);
  let t = "other";
  try { t = topicOf(question, company); } catch { t = "other"; }
  if (t === "source" || standingAsked(question, company).includes("how_heard")) {
    // Owner (5 Dec 2026): always "Company website" unless the person chose otherwise: their own words, or the default,
    // come before how the posting was found.
    const mine = howHeardAnswer(lines, posting ?? {}, howHeardDiscovery(p));
    if (mine && howHeardDiscovery(p)) return { source: "preference", answer: mine.answer, why: mine.why, override: true };
    const h = howHeardAnswer(lines, posting ?? {});
    if (h) return { source: "verified", answer: h.answer, why: h.why, override: true };
    // Owner's decision of 5 Dec 2026: how_heard is "Company website" until the person says otherwise, so it is never
    // asked as the standing question; a list it does not fit leaves this question itself to the person.
    const askHow = standingWithDefaults(p).how_heard ? `q:${k}` : "standing:how_heard";
    // Not known how it was found: the person's own standing words, read as the applier reads them (the same lines as a
    // discovery: standing.mjs howHeardDiscovery), else as written; never a guess.
    if (!discoveryOf(posting ?? {})) {
      const said = howHeardAnswer(lines, posting ?? {}, howHeardDiscovery(p));
      if (said) return { source: "preference", answer: said.answer, why: said.why, override: true };
      const s = standingAnswer(question, lines, p, company);
      return s ? { source: "preference", answer: s.pick ?? s.answer, why: s.rule, override: true } : { ask: askHow, why: "how the posting was found is not on its record", override: true };
    }
    return { ask: askHow, why: "no line in this list is how the posting was found", override: true };
  }
  // Question Zero 2.0: a date of birth on file settles every age threshold, 18 and "under 18" included, yes or no only
  // (never typed); the held over-18 default then agrees with it or gives way to it.
  if (ageFrom(p.date_of_birth) !== null && !isCompound(question) && !secondCondition(k)) {
    const v = eligibilityAge(question, p);
    const pick = v && lines.length ? fitAnswer(v, lines, question) : v;
    if (pick) return { source: "verified", answer: pick, why: "the person's date of birth on file, against the age asked (yes or no only; never typed)", override: true };
  }
  if (ageThreshold(question) > 18) {
    // The date of birth on file settles every threshold (eligibility.mjs, never typed); else the person's standing answer.
    const byBirth = eligibilityAge(question, p);
    const a = byBirth ? { answer: byBirth, why: "the person's date of birth on file, against the age asked" } : ageAnswer(question, { standing: standingOf(p), over18: p.over_18 ?? null });
    const pick = a && lines.length ? fitAnswer(a.answer, lines, question) : a?.answer;
    return pick ? { source: a.why.startsWith("the person's standing") ? "preference" : "verified", answer: pick, why: a.why, override: true } : { ask: "standing:age_21", why: "an age the person has not said" };
  }
  // Question Zero 2.0 (agerange.mjs): an age group from a form's own list, by the date of birth on file (never typed);
  // a date-of-birth field or any part of it is never answered (the owner's standing rule): the person's.
  if (DOB_FIELD.test(k)) return { ask: `q:${k}`, why: "a date of birth is never typed into a form: the person's own", override: true };
  if (AGE_GROUP.test(k) && !/\b(experience|years of|children|dependents)\b/.test(k) && !ageThreshold(question)) {
    const pick = lines.length ? ageRangePick(lines, p.date_of_birth) : null;
    if (pick) return { source: "verified", answer: pick, why: "the one age range on the form's list that holds the age from the date of birth on file (never typed)", override: true };
    return { ask: "profile:date_of_birth", why: "an age range: the date of birth on file settles it, and none is on file (or no one line of the list holds the age)", override: true };
  }
  if (hoursAsked(question) && !lines.length) {
    const h = hoursAnswer(question, workAvailability(p));
    if (h) return { source: "verified", answer: h.answer, why: h.why, override: true };
    return { ask: "availability:profile", why: "weekly hours the person has not confirmed, or outside the form's range", override: true };
  }
  {
    // The time zone of the state on the profile; email as the way to be contacted (canary run 46579476108).
    const z = timeZoneAnswer(question, lines, p) ?? contactMethodAnswer(question, lines);
    if (z) return { source: "verified", answer: z.answer, why: z.why };
  }
  {
    // The middle name from the profile's name record; none on record: an optional box stays blank (the applier), a required one is the person's.
    const m = middleNameAnswer(question, p);
    if (m) return { source: "verified", answer: m.answer, why: m.why };
  }
  if (gpaAsked(question)) {
    const g = gpaAnswer(question, p.resume_text ?? "");
    if (g) return { source: "verified", answer: g.answer, why: g.why };
    return { ask: "q:grade point average", why: "a grade average the education record does not show" };
  }
  if (citizenshipBare(question) || citizenshipGroupAsked(question) || citizenshipOtherAsked(question)) {
    const c = citizenshipAnswer(question, lines, { confirmed: String(p.citizenship ?? "").trim() || null, statements: p.statements ?? {} });
    if (c) return { source: "verified", answer: c.answer, why: c.why };
    return { ask: String(p.citizenship ?? "").trim() && (citizenshipGroupAsked(question) || citizenshipOtherAsked(question)) ? "statement:other_citizenship" : "profile:citizenship", why: "a citizenship the person has not said" };
  }
  if (licenceLettersAsked(question)) {
    const l = licenceLettersAnswer(question, p);
    const pick = l && lines.length ? fitAnswer(l.answer, lines, question) : l?.answer;
    return pick ? { source: l.answer === "Yes" ? "verified" : "deduced", answer: pick, why: l.why } : { ask: "statement:licences_complete", why: "a licence the resume does not name, and the person has not said it lists every one" };
  }
  // An acceptance box ("I agree to the terms", "acceptTermsAndAgreements", a bare "Privacy Policy"), never a question
  // about an agreement the person may be party to ("Are you bound by a non-compete agreement?": the answer path's).
  // (with every phrase the applier's own terms rule read until 2 Dec, so nothing it ticked is now left: the kind of terms still decides, termsAuthorized)
  const accepts = /^(process(ing)? (of )?(my |personal )?(information|data)|terms and agreements)$|\b(privacy policy|privacy notice|candidate privacy|terms of use|attestation|i confirm|read and understood|code of conduct|data processing|transcription|record the interview|recording|ai notetaker|interview process|how we interview)\b|\bprocess(ing)? (of )?(my |personal |the )?(application )?(information|data)\b|\b(agree|accept|consent|acknowledge|certify|attest)\b|\bi have read\b|\bhave you read\b|\byou have read\b|\bread and (understood|understand|agree)\b|^(terms|privacy|terms and (conditions|agreements)|privacy (policy|notice|statement)|terms of (use|service)|candidate privacy (policy|notice))$/.test(k)
    && !/^(are|have|has|were|was|do|did|is|will|would) you\b.*\b(bound|signed|subject|party|entered|restricted)\b/.test(k)
    // A figure asked for ("What is the minimum acceptable base salary you would accept?", 6 Dec 2026) is no acceptance box.
    && !/^(what|how much|how many|which|when|where)\b/.test(k)
    // A legally significant matter is never an acknowledgement, whatever word it uses ("lawfully accept employment").
    && !factAsked(question, company)
    // Nor is pay or a qualification ("Would you accept an hourly rate of $22?", "I certify that I meet the minimum
    // qualifications"): those are the record's alone (intel.mjs), never ticked as terms.
    && !["pay", "qualifications"].includes(intelKind(question));
  // A question one of the standing answers owns ("do you agree to a drug screening?") is theirs, not an acknowledgement.
  // The accuracy attestation is within applying (acknowledged), unless the person said No to it as a standing answer.
  const owned = standingAsked(question, company).filter((key) => key !== "accuracy_attestation" || standingOf(p).accuracy_attestation?.value === "No");
  const terms = accepts && !owned.length ? termsAuthorized(p, question) : null;
  if (terms) {
    if (terms.ok) {
      // Acknowledged: within applying under the person's authorization to apply, or beyond it on their standing answer.
      const ack = lines.length ? ackLine(lines, question) : "Yes";
      if (ack) return { source: terms.key ? "preference" : "derived", answer: ack, why: `${terms.kind.replace("_", " ")}: ${terms.basis} (terms ${terms.evidence})`, override: true };
      return { ask: `q:${k}`, why: "no line of this list acknowledges it" };
    }
    if (terms.key) return { ask: `standing:${terms.key}`, why: `${terms.kind.replace("_", " ")}: ${terms.basis}` };
    return { ask: `q:${k}`, why: `${terms.kind}: ${terms.basis}` };
  }
  return null;
}

/**
 * Whether a question's key joins a second condition to its first ("... and are you at least 18", "... with reliable
 * transportation"): something after "and", "with", "plus" or "as well as" that says more than how the first is meant
 * ("18 and older", "with or without sponsorship", "now and in the future", "authorized and eligible"). Pure.
 */
const VERB_LIST = /\b(?:file|transfer|sponsor|process|submit|support|renew|extend|obtain|maintain)(?: (?:file|transfer|sponsor|process|submit|support|renew|extend|obtain|maintain))* (?:and|or) (?:file|transfer|sponsor|process|submit|support|renew|extend|obtain|maintain)\b(?= (?:an? |the |your |my )?(?:employment based |employment |immigration |work |h ?1 ?b |visa )*(?:visa|petition|immigration case|case|sponsorship|work authorization|status|green card)\b)/g;
export function secondCondition(k) {
  const t = ` ${String(k ?? "")} `
    .replace(/\b(\d{2}) (years? )?(of age )?(and|or) (older|over|above|up)\b/g, "$1 or older")
    .replace(/\bwith or without\b[^?]*$/g, " ")
    .replace(/\bnow (and|or) (in the future|later)\b|\b(now|currently) and (in the|going) (future|forward)\b/g, " ")
    .replace(/\b(authorized|eligible|permitted|entitled|able) and (authorized|eligible|permitted|entitled|able)\b/g, "$1")
    .replace(/\bterms and conditions\b|\band or\b|\bus and (its|us) territories\b|\band without (any )?(restrictions?|limitations?|sponsorship)\b/g, " ")
    // asr/rec8: one act said by a list of verbs ("file, transfer, and sponsor a visa petition"): one condition.
    .replace(VERB_LIST, "sponsor");
  const segs = t.split(/\b(?:and|with|plus|as well as)\b/).map((x) => x.trim()).filter(Boolean);
  const content = (x) => x.split(" ").filter((w) => w.length >= 2 && !/^(the|this|that|your|you|are|do|is|for|any|all|its|our|their|an|to|of|in|on)$/.test(w)).length;
  return segs.length >= 2 && segs.slice(1).some((x) => content(x) >= 2) ? segs.filter((x) => content(x) >= 2) : null;
}

/** The one line of a list that acknowledges ("I agree", "I acknowledge", a Yes): the list's own, or null where none or two do. Pure. */
export function ackLine(lines = [], question = "") {
  const fit = fitAnswer("Yes", lines, question);
  if (fit) return fit;
  const yes = lines.filter((o) => /\b(i )?(agree|accept|acknowledge|consent|certify|confirm|understand|have read|yes)\b/i.test(o) && !/\b(do not|don'?t|disagree|decline|not)\b/i.test(o));
  return yes.length === 1 ? yes[0] : null;
}

/**
 * The line of a form's own list that the applier's plain answer lands on (a live form hands the applier a label, and
 * its control maps the answer onto the list): the line itself, the same answer under another spelling (options.mjs
 * fitAnswer), the list's own decline line for a category's words of declining, the one acknowledging line for a Yes.
 * Null where no line takes it: the control leaves the box, and the posting waits. No list: the answer as it is. Pure.
 */
export function fillFor(answer, lines = [], question = "", facts = null) {
  const a = String(answer ?? "").trim();
  if (!a) return null;
  const list = (lines ?? []).map((o) => String(o ?? "").trim()).filter(Boolean);
  if (!list.length) return a;
  if (list.includes(a)) return a;
  // Words of declining land only on a self-identification list's own decline line, never on a "Decline" of anything else.
  // cert/qz3: on a self-identification list, the person's stated words land on this form's own line ("Male" on "Man"
  // or "M"), and any words of declining on its own decline line ("I don't wish to answer", "Prefer not to say").
  {
    const cat = selfIdCategory(question);
    if (cat && (declines(a) || DECLINE_LINE.test(a))) { const d = list.filter((o) => declines(o) || DECLINE_LINE.test(o)); return d.length ? d[0] : null; }
    if (cat) { const own = ownLine(cat, a, list); if (own) return own; }
  }
  if (DECLINE_LINE.test(a)) { const d = selfIdCategory(question) ? list.filter((o) => DECLINE_LINE.test(o)) : []; return d.length ? d[0] : null; }
  let fit = null;
  try { fit = fitAnswer(a, list, question) ?? null; } catch { fit = null; }
  if (fit) return fit;
  // asr/rec6: authorization Yes on a list whose Yes lines add what the sponsorship fact says (where it is given).
  if (/^yes$/i.test(a) && facts) { const line = authorizedLine(list, question, facts.needs_sponsorship); if (line) return line; }
  if (/^yes$/i.test(a)) return ackLine(list, question);
  return null;
}

/**
 * The release rule (Operation Renaissance, handover 9.3): whether the applier's own call reproduces an answer of the
 * pass's. The pass reads a parked posting with whatever list its note kept; the applier meets the live form, asks
 * the same engine with its own context and a bare label (applierResolve), and its control maps the answer onto the
 * list (fillFor). Reproduced: that lands on the pass's answer; or, for a list, the engine asked again with the
 * applier's context and the list gives the same line (the applier's list controls hand the engine every list). A
 * written answer is typed by the page loop's prose path and the previous employers' addresses block by block: both
 * the applier's own, not this call's. { ok, applier } where applier is what the bare-label call gave. Pure.
 */
export function applierReproduces(question, options = [], r = {}, ctx = {}) {
  if (r.source === "person" || !String(r.answer ?? "").trim()) return { ok: true, applier: null };
  if (r.source === "generated" || r.typedByApplier) return { ok: true, applier: null };
  const lines = (options ?? []).map((o) => String(o ?? "").trim()).filter(Boolean);
  const p = ctx.profile ?? {};
  const more = { answers: ctx.answers ?? [], search: ctx.search ?? null, said: p.statements ?? {}, at: ctx.at ?? {}, posting: ctx.posting ?? null };
  let bare = null;
  try { bare = applierAnswer(question, p, ctx.selfid ?? p.selfid ?? {}, ctx.roles ?? [], more); } catch { bare = null; }
  if (fillFor(bare, lines, question) === r.answer) return { ok: true, applier: bare };
  if (lines.length) {
    try {
      const again = resolveQuestion(question, lines, { ...applierContext(p, ctx.selfid ?? p.selfid ?? {}, ctx.roles ?? [], more), fieldRelease: ctx.fieldRelease, intel: ctx.intel, declineUnchosen: ctx.declineUnchosen });
      if (again.source !== "person" && again.answer === r.answer) return { ok: true, applier: bare };
    } catch { /* not reproduced */ }
  }
  return { ok: false, applier: bare };
}

/**
 * One question through every layer: { source, cls, category, answer, ask,
 * why, modelCalls, verified }. `ctx` as planAnswer's, with `selfid` (the
 * person's standing self-identification choices, selfid.mjs selfIdPrefs).
 * No model: a free model only ever enhances, in the applier.
 */
export function resolveQuestion(question0, options = [], ctx0 = {}) {
  return contractOf(resolveLayers(question0, options, ctx0), question0, options, ctx0);
}

/** Who stands behind an answer of each source: the answer contract's `authorized`. */
const AUTHORIZED = {
  verified: "the person's own word or record", deduced: "the person's statements over their record", derived: "the record",
  preference: "a standing answer the person authorized", declined: "the owner's decision for self-identification nobody chose", generated: "written from the record",
};

/**
 * The answer contract (Operation Renaissance): every answer of the one engine, to the pass and to the applier alike,
 * says what was asked, what it rests on and whether a person is needed. Added to the layers' own shape, nothing
 * taken away:
 *   question        the question as it was read (normalized: normalize.mjs questionKey, employer masked)
 *   answer, source  as before (source "person": no answer)
 *   facts           what the answer rests on: profile facts ("work_authorized"), "statement:<key>", "standing:<key>",
 *                   "answers" (the person's own answer on file), "resume", "roles", "availability", "posting"
 *   polarity        "reversed" where the question was asked the other way round and the answer turned, else "plain"
 *   optionsMatched  the lines of the form's own list the answer is ([] with no list)
 *   validated       read again by verifyAnswer and upheld
 *   authorized      who stands behind it (AUTHORIZED), or null where the person is needed
 *   needsPerson     true where only the person may say; `ask` then names the one item to ask
 * Pure.
 */
export function contractOf(r, question0, options = [], ctx0 = {}) {
  const lines = (options ?? []).map((o) => String(o ?? "").trim()).filter(Boolean);
  const p = ctx0.profile ?? {};
  const company = String(p.posting_company ?? ctx0.posting?.company ?? "");
  question0 = asAsked(question0);
  const question = cleanLabel(question0) || String(question0 ?? "");
  const needsPerson = r.source === "person" || !String(r.answer ?? "").trim();
  const why = String(r.why ?? "");
  const facts = new Set();
  if (!needsPerson) {
    let t = "other";
    try { t = topicOf(question, company); } catch { t = "other"; }
    for (const f of factsUnder(t, question, r.answer, company)) facts.add(f);
    const lt = legalTopic(question, company);
    for (const f of { workauth: ["work_authorized"], sponsorship: ["needs_sponsorship"], citizenship: ["citizenship"] }[lt] ?? []) facts.add(f);
    if (/own answer/i.test(why)) facts.add("answers");
    if (r.source === "preference") for (const k of standingAsked(question, company)) facts.add(`standing:${k}`);
    if (r.source === "deduced" && protectedAsk(question, company) === "prior") { facts.add("statement:resume_complete"); facts.add("roles"); }
    else if (r.source === "deduced") facts.add(/relative/i.test(why) ? "statement:relatives" : /citizen/i.test(why) ? "statement:other_citizenship" : /work history|lists every|resume_complete|complete/i.test(why) ? "statement:resume_complete" : "statements");
    if (/work history|dated jobs|roles?\b/i.test(why)) facts.add("roles");
    if (/resume/i.test(why)) facts.add("resume");
    if (/availability/i.test(why)) facts.add("availability");
    if (/posting|radius|discover|found/i.test(why)) facts.add("posting");
    if (/profile fact|citizenship on file|the profile/i.test(why) && !facts.size) facts.add("profile");
  }
  const a = String(r.answer ?? "").trim();
  return {
    ...r,
    question: questionKey(question, company),
    facts: [...facts],
    polarity: /^asked the other way round/.test(why) ? "reversed" : "plain",
    optionsMatched: needsPerson || !lines.length ? [] : lines.includes(a) ? [a] : a.split(", ").filter((x) => lines.includes(x)),
    validated: !needsPerson && r.verified === true,
    authorized: needsPerson ? null : AUTHORIZED[r.source] ?? null,
    needsPerson,
  };
}

/**
 * The label as the engine reads it: the control's machine names off (labeltail.mjs) and a question said again read
 * once (labelagain.mjs). Pure.
 */
export function asAsked(question0) {
  return onceAsked(withoutMachineTail(question0));
}

/**
 * The person's own answers to a label as it was stored (said twice and all), filed under the question read once as
 * well: the same question, so their answer to it stands. The rows unchanged where the label says nothing twice. Pure.
 */
export function answersAsAsked(question0, ctx0 = {}) {
  const answers = ctx0?.answers ?? [];
  const bare = String(withoutMachineTail(question0) ?? "").replace(/\s+/g, " ").trim();
  const once = onceAsked(bare);
  if (once === bare || !answers.length) return answers;
  const company = String(ctx0?.profile?.posting_company ?? ctx0?.posting?.company ?? "");
  const keys = new Set([questionKey(bare, company), questionKey(bare)]);
  const own = answers.filter((a) => String(a?.answer ?? "").trim() && (keys.has(String(a?.q_key ?? "")) || keys.has(questionKey(a?.question ?? "", company))));
  return own.length ? [...answers, ...own.map((a) => ({ ...a, q_key: questionKey(once, company), question: once }))] : answers;
}

function resolveLayers(question0, options = [], ctx0 = {}) {
  // fc-int2: the question as a person reads it (formintel.mjs): machine names off; "previous employment with X" as the question it is.
  // ren/exe's labeltail.mjs, once at the engine's entry so every reader benefits: the control's own machine names
  // after the question ("...affiliates? prior prior") are not part of what is asked.
  // asr/rec (labelagain.mjs): the question once, where the stored label says it again (its validation message, its
  // accessible name with the emphasised words left out): never weighed as a second question.
  ctx0 = { ...ctx0, answers: answersAsAsked(question0, ctx0) };
  question0 = asAsked(question0);
  // asr/qz (blankfirm.mjs): a prior-employment label the form printed without its employer's name reads as the
  // posting's employer's; the engine's own prior-employment rules then decide, every guard kept.
  // Built, OFF until the owner decides (the benchmark's hand labels call these the person's): QZ_BLANK_FIRM=1 turns it on.
  if (blankFirmOn()) question0 = fillBlankFirm(question0, String(ctx0.profile?.posting_company ?? ctx0.posting?.company ?? ""));
  // asr/rec6 (workcore.mjs; production passes 47050250840, 47054551193): a U.S. work question without the examples,
  // the purpose and the answering instructions forms put round it, which were read as second questions.
  {
    const co = String(ctx0.profile?.posting_company ?? ctx0.posting?.company ?? "");
    let lt = null;
    try { lt = legalTopic(question0, co); } catch { lt = null; }
    if (lt === "sponsorship" || lt === "workauth") {
      const core = workCore(question0);
      let lt2 = null;
      try { lt2 = core ? legalTopic(core, co) : null; } catch { lt2 = null; }
      if (core && lt2 === lt) question0 = core;
    }
  }
  const question = priorPhraseQuestion(cleanLabel(question0) || question0) ?? (cleanLabel(question0) || String(question0 ?? ""));
  const ctx = { ...ctx0, intel: ctx0.intel ?? intelOn(), profile: { ...(ctx0.profile ?? {}), selfid: ctx0.profile?.selfid ?? ctx0.selfid ?? {} } };
  const p = ctx.profile;
  const company = String(p.posting_company ?? ctx.posting?.company ?? "");
  const lines = (options ?? []).map((o) => String(o ?? "").trim()).filter(Boolean);
  const t0 = Date.now();
  // Asked the other way round ("Do you NOT require sponsorship?"): the
  // question as it is meant, answered, then turned round; a yes or a no only.
  // "less than 3 years" is "at least 3 years" turned round.
  const less = /^(do|have|are|is|did) you\b/.test(questionKey(question)) && /\b(less than|fewer than|under) \d{1,2} years?\b/.test(questionKey(question)) && !/\bage|old\b/.test(questionKey(question));
  if ((negatedForm(question) || less) && !ctx.positive) {
    const positive = less ? String(question).replace(/\b(less than|fewer than|under)\s+(\d{1,2})\s+years?/i, "at least $2 years") : String(question).replace(/\b(you)\s+not\b/i, "$1");
    const r0 = resolveQuestion(positive, ["Yes", "No"], { ...ctx0, positive: true });
    const v = r0.answer === "Yes" ? "No" : r0.answer === "No" ? "Yes" : null;
    const pick = v && lines.length ? fitAnswer(v, lines, positive) : v;
    if (r0.source !== "person" && pick) {
      const c = classOfPlan(r0);
      return { ...r0, answer: pick, why: `asked the other way round: ${r0.why ?? ""}`.trim(), cls: c.cls, category: c.category, ms: Date.now() - t0, verified: true };
    }
    return { path: "resolve:negated", source: "person", answer: null, ask: askFor(question, company, p, null), modelCalls: 0, why: "asked the other way round, and the question as meant is not settled", verified: false, cls: "unknown", category: "needs the person", ms: Date.now() - t0 };
  }
  let r = planAnswer(question, lines, { ...ctx, model: false });
  let base = r.ask ?? null;
  // Whether the person holds a permit or a visa is never read off the sponsorship fact (legaltopic.mjs permitHeldAsked):
  // their own answer to these words stands; otherwise it is theirs to say.
  if (permitHeldAsked(question, company) && r.source !== "person" && !/own answer|already answered/i.test(String(r.why ?? ""))) {
    return { path: "resolve:permit-held", source: "person", answer: null, ask: `q:${questionKey(question, company)}`, modelCalls: 0, why: "whether the person holds a permit or a visa: theirs to say, never read off the sponsorship fact", verified: false, cls: "unknown", category: "needs the person", ms: Date.now() - t0 };
  }
  // A profile fact answers only the question it is about: joined to a second condition the splitter does not read as
  // one ("Do you live in New Jersey and are you at least 18?", "over 18 with reliable transportation"), the fact alone
  // said Yes to both. The person's, unless every condition is weighed (the compound step below, where it splits).
  if (r.source === "verified" && /profile fact/i.test(String(r.why ?? "")) && !isCompound(question)
    // (Two names of the one fact are one condition: "a background check and drug screen".)
    && (secondCondition(questionKey(question, company)) ?? []).some((x) => { const f = factOfQuestion(question); return !f || (factOfQuestion(x) !== f && factOfQuestion(`are you willing to ${x}`) !== f); })) {
    r = { path: "resolve:fact-joined-condition", source: "person", answer: null, ask: workFactAsk(question, company, p) ?? `q:${questionKey(question, company)}`, modelCalls: 0, why: "a fact on file, joined to a second condition it does not speak to" };
    base = r.ask;
  }
  // fc-int2: what the record and the posting settle that the answer path did not (formintel.mjs; owner decisions of 1 Dec).
  const fi = formIntelAnswer(question, lines, { profile: p, posting: ctx.posting ?? null, company });
  if (fi && (fi.override || r.source === "person" || (r.source === "generated" && !r.answer))) {
    if (fi.answer) r = { source: fi.source, answer: fi.answer, ask: null, modelCalls: 0, why: fi.why };
    else { r = { path: "resolve:formintel", source: "person", answer: null, ask: fi.ask ?? base, modelCalls: 0, why: fi.why }; base = fi.ask ?? base; }
  }
  // Operation Zero Blockers (held-out, agent ENG): work authorization in any wording ("lawfully accept employment ...
  // without restriction", "legally entitled", "right to work") goes to the person's confirmed facts, with its polarity;
  // U.S. only; none said: the person. Never an acknowledgement or a configured default.
  {
    let t0 = "other";
    try { t0 = topicOf(question, company); } catch { t0 = "other"; }
    if (legalTopic(question, company) === "workauth" && !["workauth", "sponsorship", "citizenship"].includes(t0) && !(r.source === "verified" && /own answer/i.test(String(r.why ?? "")))) {
      const facts = ctx.facts ?? { work_authorized: p.work_authorized ?? null, needs_sponsorship: p.needs_sponsorship ?? null };
      // asr/qz (jobcountry.mjs): "the country where this job is based" of a posting plainly in the U.S. is the United States.
      const w = workAuthFromFacts(jobCountryUS(question, ctx.posting ?? null), facts, company);
      // asr/rec6: a Yes line that says no more than the two U.S. facts ("... for any employer") where none is a bare Yes.
      const pick = w ? (lines.length ? fitAnswer(w.answer, lines, question) ?? (w.answer === "Yes" ? authorizedLine(lines, question, facts.needs_sponsorship) : null) : w.answer) : null;
      // asr/rec3: the fact is the item only while the person has not said it; said and still open (another country,
      // documents to show, a condition), the item is the question's own, never a fact already answered.
      const said = /^(yes|no)$/i.test(String(facts.work_authorized ?? "").trim());
      // asr/qz (i9ability.mjs): "can you provide verification of identity and right to work" (U.S.), both facts confirmed: Yes.
      if (!pick && i9AbilityOn()) { const i9 = i9Ability(question, facts, company, ctx.posting ?? null); const l9 = i9 ? (lines.length ? fitAnswer("Yes", lines, question) : "Yes") : null; if (l9) { r = { source: "verified", answer: l9, ask: null, modelCalls: 0, why: i9.why }; base = null; } }
      if (r.source === "verified" && /Form I-9/.test(String(r.why ?? ""))) { /* settled above */ } else r = pick ? { source: "verified", answer: pick, ask: null, modelCalls: 0, why: `${w.why} (the person's profile fact)` } : { path: `resolve:workauth/${workAuthSub(question, company, said)}`, source: "person", answer: null, ask: said ? askFor(question, company, p, `q:${questionKey(question, company)}`) : "fact:work_authorized", modelCalls: 0, why: workAuthWhy(question, company, said) };
      base = r.ask ?? base;
    }
  }
  // Operation Zero Blockers (agent 1): a profile field asked as a question (a name, the address, where the person
  // lives, the confirmed work authorization asked as eligibility): the profile's own value (fieldanswer.mjs).
  // On in the pass by default since Assurance (agent EXE's hunk; ZB_FIELD_RELEASE=0 withholds it again): the applier
  // has read these same answers through applierAnswer all along (applierContext: fieldRelease true), and a released
  // posting the applier does not fill is read back before the press and never pressed with the box empty
  // (formverify.mjs; e2e released-unfilled). Before: withheld unless ZB_FIELD_RELEASE=1 (e2e 46764767219).
  const fieldRelease = ctx.fieldRelease ?? String(process.env.ZB_FIELD_RELEASE ?? "") !== "0";
  if (fieldRelease && (r.source === "person" || (r.source === "generated" && !r.answer))) {
    // Then what the rest of the record answers (recordanswer.mjs): residence in one state, the street, the current or
    // latest employer and title and how long, the education level; never one of the three questions the record's own
    // reading answers (qualifications, pay, self-identification), never a legally significant fact.
    const f = fieldAnswer(question, lines, p, ctx.facts ?? {})
      ?? (!intelKind(question) && !protectedAsk(question, company) ? recordAnswer(question, lines, p, ctx.roles ?? [], ctx.now ? new Date(ctx.now) : new Date()) : null);
    // (An employer or a title of the work history is typed by the applier's own section path: never from this call.)
    if (f) r = { source: "verified", answer: f.answer, ask: null, modelCalls: 0, why: f.why, ...(f.block ? { typedByApplier: true } : {}) };
  }
  // A previous employer's address box: settled where the applier types every block from the person's stored rows.
  // asr/rec: on Paylocity the applier types every previous employer's block from the stored rows (selftest "paylocity:
  // work history", confirmed and resolved rows alike), so there the box is settled without the field-release switch;
  // asr/exe4: on any other system, a control the applier types by its machine id (historyaddress.mjs) likewise; any
  // other wording of the question stays the person's as before.
  // asr/exe4: on every system, a box named by its own machine id as a previous employer's address control, or the stop
  // note's item for one (historyaddress.mjs): the applier types those from the same stored rows (historyControlHere).
  const typesHistory = [ctx.posting?.url, ctx.posting?.apply_url].some((u) => { try { return /(^|\.)paylocity\.com$/i.test(new URL(String(u)).hostname); } catch { return false; } })
    || historyAddressHeld(question0) || historyAddressHeld(question);
  // (Never on the field-release switch's DEFAULT alone: it is on by default since 3 Dec, and a block the applier does
  // not type would be released by the pass and parked again. A caller that asks for field release itself, as the
  // applier's own call does, has it as before.)
  if ((typesHistory || ctx0.fieldRelease === true) && (r.source === "person" || (r.source === "generated" && !r.answer)) && (workHistoryAddressAsked(question0) || workHistoryAddressAsked(question))) {
    const h = historyAddressesReady(ctx.employerAddresses, ctx.roles, { addressFor, rolesFrom }, p.street || p.address ? { street: p.street ?? p.address, city: p.city, zip: p.postal_code } : null);
    if (h) r = { source: "verified", answer: "the previous employers' addresses on file", ask: null, modelCalls: 0, why: h.why, typedByApplier: true };
  }
  // One engine: the plain readings the applier's older rules held alone (plainrules.mjs): U.S. citizenship from the
  // confirmed citizenship, a referral, marketing, commuting, working on site. Never one of the three questions the
  // record alone answers (qualifications, pay, self-identification: intel.mjs), and never over a standing answer.
  if ((r.source === "person" || (r.source === "generated" && !r.answer)) && !intelKind(question) && !standingAsked(question, company).length) {
    const pl = plainAnswer(question, p, company);
    const pick = pl ? (lines.length ? fitAnswer(pl.answer, lines, question) : pl.answer) : null;
    if (pick) r = { source: pl.source, answer: pick, ask: null, modelCalls: 0, why: pl.why };
  }
  // Best fit (bestfit.mjs; owner's authorization of 4 Dec 2026): routine screening questions from the member's own
  // established preferences (search radius, employment kinds, remote setting) and the state on their profile; the
  // same guards as the plain readings, and only once everything above has left the question to the person.
  if ((r.source === "person" || (r.source === "generated" && !r.answer)) && !intelKind(question) && !standingAsked(question, company).length) {
    const bf = bestFitAnswer(question, { profile: p, search: ctx.search ?? null, posting: ctx.posting ?? null, company, lines });
    const pick = bf ? (bf.pick ?? (lines.length ? fitAnswer(bf.answer, lines, question) : bf.answer)) : null;
    if (pick) r = { source: bf.source, answer: pick, ask: null, modelCalls: 0, why: bf.why, path: "resolve:bestfit" };
  }
  // The person's own standing answer outranks a configured default of the
  // applier's option rules; where it does not fit this list, the person.
  if (r.source === "derived" && /option rules/.test(String(r.why ?? ""))) {
    const keys = standingAsked(question, company);
    const own = standingWithDefaults(p);
    if (keys.length && keys.every((k) => own[k])) {
      const s = standingAnswer(question, lines, p, company);
      r = s ? { source: "preference", answer: s.pick ?? s.answer, ask: null, modelCalls: 0, why: s.rule } : { path: "resolve:standing-no-line", source: "person", answer: null, ask: keys.some((key) => standingAssumed(p, key)) ? askFor(question, company, p, null) : `standing:${keys[0]}`, modelCalls: 0, why: "the person's standing answer is not a line of this list" };
    }
  }
  // Open-ended prose is the in-house writer's (A2, prose.mjs) where it is
  // here: it answers, or it says the record cannot, and the person is asked.
  if (r.source === "generated" && PROSE.write && !lines.length) r = { path: "resolve:written-blank", source: "person", answer: null, ask: base, modelCalls: 0, why: null };
  const done = (x) => {
    const c = classOfPlan(x);
    return { ...x, cls: c.cls, category: c.category, ms: Date.now() - t0 };
  };
  const open = (x) => x.source === "person" || (x.source === "generated" && !x.answer);
  if (open(r)) {
    // 2: a standing answer the person authorized.
    const s = standingAnswer(question, lines, p, company);
    if (s) r = { source: "preference", answer: s.pick ?? s.answer, ask: null, modelCalls: 0, why: s.rule };
  }
  if (open(r)) {
    // Years in a kind of role (management, "as a nurse") over the dated jobs, merged.
    const asked = roleYearsAsked(questionKey(question, company));
    const iv = asked ? roleYears(asked, ctx.roles ?? [], p) : null;
    const v = iv ? yearsAnswer(question, lines, iv) : null;
    if (v && (!lines.length || lines.includes(v))) r = { source: "derived", answer: v, ask: null, modelCalls: 0, why: `years in the role asked, over the dated jobs on record, overlaps counted once: ${iv.evidence.slice(0, 3).join("; ")}` };
  }
  if (open(r)) {
    // A language the person's own resume says they speak.
    const v = languageAnswer(question, p.resume_text ?? "");
    const pick = v && lines.length ? fitAnswer(v, lines, question) : v;
    if (pick) r = { source: "verified", answer: pick, ask: null, modelCalls: 0, why: "the language on the person's own resume" };
  }
  if (open(r) && isCompound(question) && !ctx.part) {
    // Two conditions in one: each settled on its own; Yes only where every
    // part is Yes, No where one is a settled No and every other is settled.
    const parts = conditionsOf(questionKey(question, company)) ?? [];
    const each = parts.map((part) => resolveQuestion(/^(are|do|does|can|could|will|would|have|has|is|did) you\b/.test(part) ? part : `are you ${part}`, ["Yes", "No"], { ...ctx0, part: true }));
    // A legally significant condition among them (legalguard.mjs) is one answer only where every part says the same:
    // "authorized, and will you need sponsorship?" answered No says nothing an employer can read, so it is the person's.
    const legal = parts.some((part) => protectedAsk(part, company) || protectedAsk(`are you ${part}`, company)) || Boolean(protectedAsk(question, company));
    const settled = (e) => e.source !== "person" && (e.answer === "Yes" || e.answer === "No");
    const mixed = new Set(each.map((e) => (settled(e) ? e.answer : "open"))).size > 1;
    // A condition asked the other way round ("under 18", "not") is never weighed here (as screening.mjs compoundAnswer).
    const against = parts.some((part) => /\b(under|younger than|below|less than|not|never|without)\b/.test(part));
    // Every part a settled Yes: Yes. One part a settled No: the whole is a No whatever the others are ("18 or older and
    // able to lift 50 lbs" for a person not 18), as the applier's compound rule always read it.
    // A label read twice (the field's name and its label) is one question said twice, never two conditions: the
    // applier reads it again as the one question (apply.mjs, the label said once).
    // (Told by its words: the two parts open alike and nearly every word of the shorter is in the longer; label cleaning may have thinned the second.)
    const words = (x) => x.trim().split(" ").filter(Boolean);
    const twice = parts.some((a, i) => parts.some((b, j) => {
      if (i >= j) return false;
      const [wa, wb] = [words(a), words(b)];
      const [small, large] = wa.length <= wb.length ? [wa, new Set(wb)] : [wb, new Set(wa)];
      return small.length >= 4 && wa.slice(0, 3).join(" ") === wb.slice(0, 3).join(" ") && small.filter((w) => large.has(w)).length / small.length >= 0.8;
    }));
    if (parts.length >= 2 && !twice && !against && !(legal && mixed) && (each.every(settled) || each.some((e) => settled(e) && e.answer === "No"))) {
      const v = each.every((e) => e.answer === "Yes") ? "Yes" : "No";
      const pick = lines.length ? fitAnswer(v, lines, question) : v;
      if (pick) r = { source: each.some((e) => e.cls === "preference") ? "preference" : "derived", answer: pick, ask: null, modelCalls: 0, why: `each condition on its own: ${each.map((e) => e.why ?? "").join(" | ").slice(0, 200)}`, compound: true };
    }
  }
  if (open(r) && (ctx.declineUnchosen ?? declineUnchosen()) && lines.length) {
    // 3: self-identification nobody chose, where the form offers a decline.
    const cat = selfIdCategory(question);
    const pref = cat ? ctx.selfid?.[cat] ?? { choice: null } : null;
    if (cat && !pref.choice) {
      const d = lines.filter((o) => DECLINE_LINE.test(o) || declines(o));
      if (d.length >= 1) r = { source: "declined", answer: d[0], ask: null, modelCalls: 0, why: `voluntary ${SELFID[cat]?.label ?? cat}: not chosen by the person, the form's own decline` };
    }
  }
  if (open(r) && !lines.length && ctx.written !== false && writtenQuestion(question) && PROSE.write) {
    // 4: open-ended prose, in-house (A2).
    try {
      const w = PROSE.write({ question, options: [], posting: ctx.posting ?? { company }, knowledge: proseKnowledge(ctx), limits: { maxLength: ctx.maxLength ?? null, model: false } });
      if (w && typeof w === "object" && !(w instanceof Promise) && String(w.text ?? "").trim()) r = { source: "generated", answer: String(w.text).trim(), ask: null, modelCalls: Number(w.modelCalls) || 0, why: "written in-house from the record and the posting (prose.mjs)", sources: w.sources ?? [] };
    } catch { /* the person, below */ }
  }
  if (open(r) && !lines.length && ctx.written !== false) {
    // 4b. The owner's base answer (basis.mjs, 5 Dec 2026), tailored to the posting: a question asked in words that
    // the in-house writer did not take (6 Dec 2026: "Why WHOOP?" sat on a member's Questions page, "supposed to be a
    // tailored answer not in inbox"). Never a fact (basis.mjs NOT_BASIS), never a yes or a no.
    const asked = String(question ?? "").replace(/\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/gi, " ").replace(/\btype here\.*/gi, " ").replace(/\s+/g, " ").trim();
    if ((/^\s*why\b/i.test(asked) || writtenQuestion(asked)) && basisFamily(asked, { multiline: true })) {
      const b = basisAnswer({ question: asked, role: ctx.posting?.title ?? "", company, tailored: "", maxChars: ctx.maxLength ?? null, multiline: true, seed: `${p?.full_name ?? ""}|${company}|${ctx.posting?.title ?? ""}` });
      if (b?.text) r = { path: "resolve:basis", source: "generated", answer: b.text, ask: null, modelCalls: 0, why: `the owner's base answer (${b.family}), tailored to the posting (basis.mjs)` };
    }
  }
  if (open(r) && !lines.length) {
    // asr/qz (workwritten.mjs): a written U.S. work-status question in the words of the two confirmed facts, only where
    // the person is authorized and needs no sponsorship; a posting plainly elsewhere never (below).
    const f2 = ctx.facts ?? { work_authorized: p.work_authorized ?? null, needs_sponsorship: p.needs_sponsorship ?? null };
    const w = postingElsewhere(ctx.posting ?? null) ? null : workWritten(question, f2, company);
    if (w) r = { source: "verified", answer: w.answer, ask: null, modelCalls: 0, why: w.why };
  }
  if (open(r)) {
    // The owner's two rules for every member (ownerrules.mjs, 5 Dec 2026): earlier employment at an employer the
    // résumé does not name, and relatives or family at the employer, are "No"; never asked. Reached only where
    // nothing the person said, and none of the engine's own rules, answered.
    const own = ownerRuleAnswer(question, { profile: p, roles: ctx.roles ?? [], company, lines, posting: ctx.posting ?? null, applier: ctx.applier === true });
    // "deduced": the owner's standing statement for every member (the résumé names every employer; no relatives at
    // any employer) over the person's record, read again by verifyAnswer below.
    if (own) r = { path: `resolve:owner-${own.rule}`, source: "deduced", answer: own.answer, ask: null, modelCalls: 0, why: own.why };
  }
  if (open(r)) return done({ path: r.path ?? "resolve:open", source: "person", answer: null, ask: askFor(question, company, p, base), modelCalls: 0, why: r.why ?? null, verified: false });
  // asr/qz (jobcountry.mjs): the person's U.S. work facts never answer for "the country where this job is based" when the
  // posting is plainly in another country.
  {
    let lt = null;
    try { lt = legalTopic(question, company); } catch { lt = null; }
    if ((lt === "workauth" || lt === "sponsorship") && jobCountryElsewhere(question, ctx.posting ?? null)) return done({ path: "resolve:workauth/job-country-elsewhere", source: "person", answer: null, ask: askFor(question, company, p, base), modelCalls: 0, why: "work authorization asked of the posting's country, which is not the United States", verified: false });
  }
  // "How did you hear about us?" (6 Dec 2026: refused on 15 postings, then handed to the member): the answer put in
  // the list's own words (howHeardLine), never left as a line the list does not have.
  if (Array.isArray(lines) && lines.length && r.answer && HOW_HEARD_Q.test(questionKey(question, company))) {
    const line = howHeardLine(lines, r.answer);
    if (line && line !== r.answer) r = { ...r, answer: line, why: `${r.why ?? ""}; in the list's own words`.replace(/^; /, "") };
  }
  // 5: checked again.
  const v = verifyAnswer(question, lines, r, { ...ctx, profile: p });
  if (!v.ok) return done({ path: "resolve:verify-refused", source: "person", answer: null, ask: askFor(question, company, p, base), modelCalls: 0, why: `verification refused: ${v.why}`, verified: false, refused: true });
  return done({ ...r, verified: true });
}

/**
 * The follow-up boxes a parked posting's note names ("If yes, please give
 * the relative's name"): the answer path leaves them out of the person's
 * questions, since a follow-up is filled or left by its parent's answer.
 * Each { item, when: "yes" | "no" | "other" }. Pure.
 */
export function followUpsOf(note) {
  const whole = String(note ?? "").replace(/\s*\[the same again after a retry[^\]]*\]\s*$/i, "");
  const m = whole.match(/(?:stopped before clicking|refused to move past this screen over|stopped on):\s*(.*)$/is);
  if (!m) return [];
  return String(m[1] ?? "").split(";").map((x) => x.trim().replace(/ \[[^\][]*\]?$/, "")).filter((x) => /^if (yes|no|so|applicable)\b/i.test(x))
    .map((item) => ({ item, when: /^if (yes|so)\b/i.test(item) ? "yes" : /^if no\b/i.test(item) ? "no" : "other" }));
}

/**
 * Whether a follow-up the form required is left empty rightly on this
 * reading: an "if yes" box only where no answer on the posting is a yes and
 * one is a no (and the other way round for "if no"); "if applicable" never.
 * Otherwise the posting waits for the person: its parent may be the yes. Pure.
 */
export function followUpSettled(fu, items = []) {
  const said = items.filter((i) => i.source !== "person" && i.answer).map((i) => String(i.answer).trim());
  const yes = said.some((a) => /^(yes|true|i (agree|consent|am|do|have|will|can))\b/i.test(a));
  const no = said.some((a) => /^(no|false|i (do not|don't|am not|have not|will not|cannot))\b/i.test(a));
  if (fu.when === "yes") return no && !yes;
  if (fu.when === "no") return yes && !no;
  return false;
}

/**
 * One parked posting through every layer: { answerable, items, asks,
 * modelCalls }. The stops and their whole wordings as the answer path reads
 * them (planPosting); every question not cut short through resolveQuestion;
 * a follow-up box the form required, settled only where followUpSettled.
 */
export function resolvePosting(job, ctx = {}) {
  const plan = planPosting(job, { ...ctx, model: false });
  const p = { ...(ctx.profile ?? {}), posting_company: job?.company ?? "" };
  const items = plan.items.map((i) => {
    if (i.cut) {
      const c = i.source === "person" ? { cls: "unknown", category: "cut short" } : { cls: "derived", category: "complete history" };
      return { ...i, cls: c.cls, category: c.category, answer: null };
    }
    const r0 = resolveQuestion(i.question, i.options ?? [], { ...ctx, profile: p, posting: job });
    // The release rule: only an answer the applier's own call reproduces releases a posting; otherwise the answer is
    // kept for the report and the posting waits (layer: release), never offered to a form the applier would leave empty.
    const rep = ctx.releaseRule === false ? { ok: true } : applierReproduces(i.question, i.options ?? [], r0, { ...ctx, profile: p, posting: job });
    const r = rep.ok ? r0 : { ...r0, path: "pass:release-withheld", source: "person", answer: null, ask: `q:${questionKey(i.question, job?.company ?? "")}`, cls: "unknown", category: "needs the person", why: `release withheld: the pass settled it (${r0.category ?? r0.source}), the applier's own call does not reproduce it`, withheld: "release" };
    return { ...i, withheld: r.withheld ?? null, source: r.source, ask: r.ask, cls: r.cls, category: r.category, answer: r.answer, why: r.why, path: r.path ?? null, refused: Boolean(r.refused), modelCalls: r.modelCalls ?? 0, ms: r.ms, kind: r.source === "person" ? leftKind(i.question, job?.company ?? "", false) : null };
  });
  for (const fu of followUpsOf(job?.last_error)) {
    if (followUpSettled(fu, items)) continue;
    items.push({ question: fu.item, options: [], path: "pass:follow-up", source: "person", ask: `q:${questionKey(fu.item, job?.company ?? "")}`, cls: "unknown", category: "needs the person", answer: null, why: "a follow-up the form required, and its parent may be a yes on this posting", refused: false, modelCalls: 0, kind: "follow-up" });
  }
  const asks = [...new Set(items.filter((i) => i.source === "person").map((i) => i.ask))];
  return { answerable: items.length > 0 && asks.length === 0, items, asks, modelCalls: items.reduce((t, i) => t + (i.modelCalls || 0), 0) };
}

/**
 * Whether a posting may be released at all (before its questions are
 * read): parked "incomplete", never pressed, sent, receipted or held, not
 * waiting on the model allowance, not marked as stopping the same way twice
 * (unless the re-offer can be written on it once), and no human-check rule
 * holding it (ctx.ruleHeld). As answerpath.mjs answerableNow's guards.
 */
export function mayRelease(job, ctx = {}) {
  const recovery = classifyApplicationRecovery(job);
  if (["hold_never_resend", "hold_uncertain", "human_required"].includes(recovery.action)) return false;
  // cl/ans: refused by the form over its own required questions and filed "error" (refusedback.mjs): read into the
  // pass, released once only, and only where the re-offer can be written on it.
  const refused = job?.refusedForm === true && job?.help_reason === "error";
  if (!job || job.status !== "needs_help" || (job.help_reason !== "incomplete" && !refused)) return false;
  if (refused && (!ctx.reoffer || job.reoffered_for === REFUSED_KEY)) return false;
  if (job.applied_at || job.confirm_state || job.confirmed_at || job.submitted_at || job.send_hold) return false;
  const note = String(job.last_error ?? "");
  if (/Submit was pressed|was pressed|\[waiting on the free model allowance\]/i.test(note)) return false;
  if (note.includes("the same again after a retry") && !(ctx.reoffer && job.reoffered_for !== BACK_KEY)) return false;
  if (ctx.ruleHeld && ctx.ruleHeld(job)) return false;
  return true;
}

/** Whether a parked posting goes back to the queue now: its guards, and every question settled. */
export function releasableNow(job, ctx = {}) {
  if (!mayRelease(job, ctx)) return false;
  return resolvePosting(job, ctx).answerable;
}

/** The label the person reads for an item: the one-time question where there is one; never printed. */
export function itemLabel(ask, sample = "") {
  const a = String(ask ?? "");
  if (a.startsWith("standing:")) return STANDING[a.slice(9)]?.label ?? sample;
  if (a === "availability:profile") return "When can you work? (days, times of day, hours a week, weekends, overtime, travel): confirmed once, used for every application";
  return sample;
}

/** The kind of an ask for the logs, never its words. */
export function askKind(ask) {
  const a = String(ask ?? "");
  if (/^(statement|fact|selfid|profile|standing):[a-z_0-9]+$/.test(a) || a === "availability:profile") return a;
  if (a.startsWith("k:")) return `knowledge ${a.slice(2).split(":")[0]}`;
  if (/ @/.test(a)) return "a question about one employer";
  return "a question in its own words";
}

/**
 * The consolidated questions left: one per meaning, each with the postings
 * it is on and those answering it alone frees, most freeing first; and the
 * greedy order (each next answer frees most). Pure.
 */
export function consolidate(plans) {
  const on = new Map();
  const needs = new Map();
  for (const { job, plan } of plans) {
    if (!plan.asks.length) continue;
    needs.set(job.id, new Set(plan.asks));
    for (const i of plan.items) {
      if (i.source !== "person") continue;
      const e = on.get(i.ask) ?? { ask: i.ask, kind: askKind(i.ask), postings: new Set(), sample: i.question ?? "", options: i.options ?? [], cut: Boolean(i.cut), layer: layerOfAsk({ ask: i.ask, cut: i.cut, sample: i.question ?? "", why: i.why, withheld: i.withheld }, job?.company ?? "") };
      e.postings.add(job.id);
      on.set(i.ask, e);
    }
  }
  const alone = (ask) => [...needs.values()].filter((s) => s.size === 1 && s.has(ask)).length;
  const items = [...on.values()].map((e) => ({ ask: e.ask, kind: e.kind, layer: e.layer, label: itemLabel(e.ask, e.sample), options: e.options, cut: e.cut, postings: e.postings.size, jobIds: [...e.postings], freesAlone: alone(e.ask) }))
    .sort((a, b) => b.freesAlone - a.freesAlone || b.postings - a.postings);
  // Greedy: the ask that completes most postings next.
  const left = new Map([...needs].map(([k, v]) => [k, new Set(v)]));
  const order = [];
  let freed = 0;
  const done = new Set();
  while (left.size) {
    let best = null;
    let score = -1;
    for (const e of items) {
      if (done.has(e.ask)) continue;
      let s = 0;
      for (const set of left.values()) if (set.has(e.ask)) s += 1 / set.size;
      if (s > score) { best = e.ask; score = s; }
    }
    if (!best || score <= 0) break;
    done.add(best);
    let now = 0;
    for (const [id, set] of left) { set.delete(best); if (!set.size) { left.delete(id); now++; } }
    freed += now;
    order.push({ ask: best, frees: now, freedSoFar: freed });
  }
  return { items, order };
}

// ---------------------------------------------------------------------------
// The pass, with a database (the person's own session)
// ---------------------------------------------------------------------------

/**
 * Read what the pass needs from the person's own rows: { profile, marks,
 * jobs, answers, waiting, wordings, roles, search, at, selfid }.
 */
export async function readRecord(db, { submitColumn = true, reofferColumn = true, withJobs = true } = {}) {
  // asr/rec2 (recordread.mjs): a read that FAILS is never an empty record. Only a table or column this database does
  // not have yet reads as nothing; anything else stops the pass (RecordReadError) before a question is called the
  // person's, a posting is released, or the last pass on record is written over.
  const need = async (what, read) => { const r = await mustRead(read); if (r.failed) throw new RecordReadError(what, r.why); return r.rows ?? []; };
  // The owner's statements for a member who said nothing (standingdefaults.mjs withOwnerStatements, 6 Dec 2026).
  const profileRow0 = withOwnerStatements((await need("profile", () => db("profile?id=eq.1&select=*")))?.[0]);
  if (!profileRow0) return null;
  const marks = await need("review_marks", () => allRows(db, "review_marks?select=item,state,value,at&order=item.asc", 5000).catch((e) => { if (notThere(e)) return allRows(db, "review_marks?select=item,state,value&order=item.asc", 5000); throw e; }));
  // Columns a database may not have yet (each migration feature-detected): asked only where they answer.
  const has = async (c) => db(`jobs?select=${c}&limit=1`).then(() => true, () => false);
  const cols = ["id", "company", "title", "location", "status", "help_reason", "last_error", "applied_at", "confirm_state", "url", "apply_url", "source"];
  const opt = {};
  for (const c of withJobs ? ["confirmed_at", "send_hold", "submitted_at", "reoffered_for", "ats", "distance_miles", "remote", "updated_at"] : []) {
    if ((c === "submitted_at" && !submitColumn) || (c === "reoffered_for" && !reofferColumn)) continue;
    opt[c] = await has(c);
    if (opt[c]) cols.push(c);
  }
  // asr/rec3: `withJobs: false` reads the record without the postings (the round's own step reads its postings itself).
  const parked = withJobs ? await need("jobs", () => allRows(db, `jobs?status=eq.needs_help&help_reason=eq.incomplete&applied_at=is.null&select=${cols.join(",")}&order=score.desc.nullslast`, 20000)) : [];
  // cl/ans: postings the form refused over its own required questions, filed "error": read into the pass with their
  // questions as the note the pass reads (refusedback.mjs); any other "error" posting stays where it is.
  const refusedRows = withJobs ? await need("jobs", () => allRows(db, `jobs?status=eq.needs_help&help_reason=eq.error&applied_at=is.null&confirm_state=is.null&select=${cols.join(",")}&order=score.desc.nullslast`, 2000)) : [];
  const jobs = [...parked, ...refusedRows.map(refusedIntoPass).filter(Boolean)];
  const orOlder = (e, older) => { if (notThere(e)) return older(); throw e; };
  const every = await need("answers", () => allRows(db, "answers?select=q_key,question,answer,confirmed,options,generated,provenance", 20000).catch((e) => orOlder(e, () => allRows(db, "answers?select=q_key,question,answer,confirmed,options,generated", 20000))));
  const roles = await need("experience", () => db("experience?select=company,title,start_date,end_date,details,location&limit=60").catch((e) => orOlder(e, () => db("experience?select=company,title,start_date,end_date,details&limit=60").catch((e2) => orOlder(e2, () => db("experience?select=company,title,start_date,end_date&limit=60"))))));
  // A work fact confirmed in the review whose column is empty is read from the person's own mark, or their own answer to the fact's own question (factgate.mjs confirmedBlankFacts).
  const profileRow = { ...profileRow0, ...confirmedBlankFacts(profileRow0, marks, every) };
  // The person's previous employers' addresses (employerhistory.mjs; null where the table is not there).
  const employerAddresses = await loadStored(db).catch(() => null);
  const [search] = (await db("search_config?select=*&limit=1").catch(() => [])) ?? [];
  const held = heldFacts(profileRow, marks);
  // Sensitive facts only where the person said them (M's provenance.mjs).
  // (A fact read from the person's own mark or answer where the column is empty is theirs as read: never dropped again as a former default.)
  const facts = sensitiveFacts(profileRow, marks, every);
  Object.assign(facts, confirmedBlankFacts(profileRow0, marks, every));
  const provenance = provenanceOf(profileRow, marks, every.filter((a) => a?.provenance === "person"), factOfQuestion);
  const { said: said0, at } = statementsWithTimes(marks);
  const said = { ...said0, ...statementsFrom(marks) };
  const waiting = every.filter((a) => !String(a.answer ?? "").trim());
  // asr/rec3 (recordanswers.mjs): the confirmed answers the round itself uses, never an assumed or unsaid answer to a
  // question only the person answers: the pass releases only what the applier would answer.
  const confirmed = usableAnswers(every, held);
  const wordings = wordingRows({ answers: every, notes: jobs.map((j) => j.last_error) }, stopsOf);
  return {
    profileRow, marks, jobs, every, held, at, said, columns: opt, provenance,
    ctx: { profile: { ...asVerified(profileRow, held), ...facts, statements: said }, facts, roles: roles ?? [], answers: confirmed, waiting, wordings, search: search ?? null, at, employerAddresses, selfid: selfIdPrefs(profileRow, marks, every), intel: intelOn(), reoffer: Boolean(opt.reoffered_for) },
  };
}

/**
 * The pass: { resolved, released, remaining, postings, items, byCategory,
 * byClass }. `o`: { db, record (readRecord's, or it is read), ruleHeld,
 * sentPerhaps, mayOfferAgain, dryRun, submitColumn, reofferColumn, keep }.
 * Writes only the release (and, with `keep`, the pass's own record).
 */
export async function resolvePass(o) {
  await loadProse();
  const rec = o.record ?? (await readRecord(o.db, o));
  if (!rec) return { resolved: 0, released: 0, remaining: [], postings: 0, items: 0, byCategory: {}, byClass: {} };
  const ctx = { ...rec.ctx, ruleHeld: o.ruleHeld ?? null };
  const plans = [];
  const byCategory = {};
  const byClass = {};
  let items = 0;
  let resolvedItems = 0;
  const workLeft = {};
  const workHeld = { postings: 0, onlyWork: 0, others: {} };
  // The owner (6 Dec 2026, a question about China on a member's page: "this is US based"): a parked posting plainly
  // outside the United States is set aside, never released, its questions never the member's.
  // And one whose place says nothing of the U.S. ("Remote", none) but whose form asked the right to work, live or be
  // sponsored in another country (jobabroad.mjs; the applier sets these aside as it meets them; this clears those
  // already parked on a member's Questions page).
  const abroad = rec.jobs.filter((job) => !job.refusedForm && (postingCountry(job.location) || abroadAsked(job.last_error, job.location)));
  if (abroad.length && !o.dryRun && o.db) {
    for (let i = 0; i < abroad.length; i += 50) {
      const ids = abroad.slice(i, i + 50).map((job) => job.id);
      await o.db(`jobs?id=in.(${ids.join(",")})&status=eq.needs_help&help_reason=eq.incomplete&applied_at=is.null&confirm_state=is.null`, {
        method: "PATCH",
        headers: { Prefer: "return=minimal" },
        body: JSON.stringify({ status: "skipped", skip_reason: "outside the United States", help_reason: null, updated_at: new Date().toISOString() }),
      }).catch(() => {});
    }
  }
  const abroadIds = new Set(abroad.map((job) => job.id));
  for (const job of rec.jobs) {
    if (o.sentPerhaps?.(job)) continue;
    if (abroadIds.has(job.id)) continue;
    let plan;
    try { plan = resolvePosting(job, ctx); } catch { continue; }
    plans.push({ job, plan });
    // asr/rec5: what else holds a posting that a U.S. work question holds (kinds of the other open items, counts only).
    {
      const isWork = (i) => { try { const lt = legalTopic(i.question ?? "", job?.company ?? ""); return lt === "workauth" || lt === "sponsorship"; } catch { return false; } };
      const open = plan.items.filter((i) => i.source === "person");
      if (open.some(isWork)) {
        const others = open.filter((i) => !isWork(i));
        workHeld.postings++;
        if (!others.length) workHeld.onlyWork++;
        for (const i of others) { const k = i.cut ? "cut short" : String(i.kind ?? "other"); workHeld.others[k] = (workHeld.others[k] ?? 0) + 1; }
      }
    }
    for (const i of plan.items) {
      // asr/rec5: why a U.S. work question was left to the person (the engine's own words, counts only).
      if (i.source === "person") { let lt = null; try { lt = legalTopic(i.question ?? "", job?.company ?? ""); } catch { lt = null; } if (lt === "workauth" || lt === "sponsorship") { const w = `${lt} ${i.cut ? "cut" : i.path ?? (i.why ? "reasoned-unpathed" : "unpathed")}${(i.options ?? []).length ? ` [${(i.options ?? []).length} lines]` : ""}`; workLeft[w] = (workLeft[w] ?? 0) + 1; } }
      items++;
      byCategory[i.category] = (byCategory[i.category] ?? 0) + 1;
      byClass[i.cls] = (byClass[i.cls] ?? 0) + 1;
      if (i.source !== "person") resolvedItems++;
    }
  }
  const ready = plans.filter(({ job, plan }) => plan.answerable && mayRelease(job, ctx) && (o.mayOfferAgain?.(job) ?? true));
  let released = 0;
  if (!o.dryRun && o.db) {
    // cl/ans: the refused-over-questions ones (help_reason "error", refusedback.mjs) are released apart, guarded on that.
    const refusedReady = ready.filter(({ job }) => job.refusedForm === true);
    for (let i = 0; i < refusedReady.length; i += 50) {
      const ids = refusedReady.slice(i, i + 50).map(({ job }) => job.id);
      const c = rec.columns ?? {};
      const guard = `${c.confirmed_at === false ? "" : "&confirmed_at=is.null"}${c.send_hold === false ? "" : "&send_hold=is.null"}${c.submitted_at === false || o.submitColumn === false ? "" : "&submitted_at=is.null"}`;
      const ok = await o.db(`jobs?id=in.(${ids.join(",")})&status=eq.needs_help&help_reason=eq.error&applied_at=is.null&confirm_state=is.null${guard}&or=(reoffered_for.is.null,reoffered_for.neq.${REFUSED_KEY})`, {
        method: "PATCH",
        headers: { Prefer: "return=minimal" },
        body: JSON.stringify({ status: "queued", help_reason: null, attempts: 0, updated_at: new Date().toISOString(), reoffered_for: REFUSED_KEY, reoffered_at: new Date().toISOString() }),
      }).then(() => true).catch(() => false);
      if (!ok) break;
      released += ids.length;
    }
    const plainReady = ready.filter(({ job }) => job.refusedForm !== true);
    for (let i = 0; i < plainReady.length; i += 50) {
      const ids = plainReady.slice(i, i + 50).map(({ job }) => job.id);
      const c = rec.columns ?? {};
      const guard = `${c.confirmed_at === false ? "" : "&confirmed_at=is.null"}${c.send_hold === false ? "" : "&send_hold=is.null"}${c.submitted_at === false || o.submitColumn === false ? "" : "&submitted_at=is.null"}`;
      const ok = await o.db(`jobs?id=in.(${ids.join(",")})&status=eq.needs_help&help_reason=eq.incomplete&applied_at=is.null&confirm_state=is.null${guard}`, {
        method: "PATCH",
        headers: { Prefer: "return=minimal" },
        body: JSON.stringify({ status: "queued", help_reason: null, attempts: 0, updated_at: new Date().toISOString(), ...(o.reofferColumn !== false && c.reoffered_for !== false ? { reoffered_for: BACK_KEY, reoffered_at: new Date().toISOString() } : {}) }),
      }).then(() => true).catch(() => false);
      if (!ok) break;
      released += ids.length;
    }
  }
  const { items: remaining, order } = consolidate(plans.filter(({ job }) => !ready.some((r) => r.job.id === job.id)));
  const out = { resolved: resolvedItems, released, releasable: ready.length, remaining, order, postings: plans.length, items, byCategory, byClass, releasedIds: ready.map(({ job }) => job.id), workLeft, workHeld };
  // asr/qz (foundation.mjs): the one-time items this person's pass waits on, each tried without asking (counted only,
  // never written), for the log and the panel's "confirm these once" list. Only where asked for (the pass's own run).
  if (o.foundation) {
    try {
      const { foundation } = await import("./foundation.mjs");
      const readyIds = new Set(ready.map(({ job }) => job.id));
      out.foundation = foundation(remaining, order, { plans: plans.filter(({ job }) => !readyIds.has(job.id)), ctx, resolvePosting, mayRelease, budgetMs: o.foundationBudgetMs ?? 120_000 });
    } catch { out.foundation = null; }
  }
  // asr/qz (qzero.mjs): the plans and the context, for the diagnostic only; not enumerable, so never kept or serialized.
  Object.defineProperty(out, "plans", { value: plans, enumerable: false });
  Object.defineProperty(out, "ctx", { value: ctx, enumerable: false });
  if (o.keep && o.db) await keepPass(o.db, out, o.source ?? "round").catch(() => false);
  return out;
}

/**
 * apx/ans: the one-time list in the order that frees the most postings soonest (consolidate's greedy
 * `order`), each with what answering it frees in that order (`freesInOrder`) and the postings freed by
 * then (`freedSoFar`); the items no order reaches (each waits on others too) after, as before. Pure.
 */
export function orderedRemaining(remaining = [], order = []) {
  const at = new Map((order ?? []).map((o, i) => [o.ask, { i, frees: o.frees, so: o.freedSoFar }]));
  return [...(remaining ?? [])]
    .sort((a, b) => (at.get(a.ask)?.i ?? 1e9) - (at.get(b.ask)?.i ?? 1e9) || b.freesAlone - a.freesAlone || b.postings - a.postings)
    .map((e) => ({ ...e, freesInOrder: at.get(e.ask)?.frees ?? 0, freedSoFar: at.get(e.ask)?.so ?? null }));
}

/** The pass's own record for the panel (migration 20261203130000): counts and the consolidated items; feature-detected. */
export async function keepPass(db, r, source = "round") {
  // asr/qz: the foundational list rides in detail; a row the database refuses with it is kept without it, never lost.
  if (Array.isArray(r?.foundation)) { const ok = await keepPass0(db, r, source); return ok ? ok : keepPass0(db, { ...r, foundation: null }, source); }
  return keepPass0(db, r, source);
}
async function keepPass0(db, r, source = "round") {
  const remaining = orderedRemaining(r.remaining, r.order).slice(0, 60).map((e) => ({ ask: e.ask, kind: e.kind, layer: e.layer ?? "yours", label: String(e.label ?? "").slice(0, 300), options: (e.options ?? []).slice(0, 30), postings: e.postings, frees_alone: e.freesAlone, frees_in_order: e.freesInOrder, freed_so_far: e.freedSoFar, cut: Boolean(e.cut), job_ids: e.jobIds.slice(0, 200) }));
  return db("resolve_passes?on_conflict=user_id,source", {
    method: "POST",
    headers: { Prefer: "resolution=merge-duplicates,return=minimal" },
    body: JSON.stringify([{ source, at: new Date().toISOString(), resolved: r.resolved, released: r.released, remaining_count: r.remaining.length, remaining, detail: { byLayer: (r.remaining ?? []).reduce((t, e) => { const k = e.layer ?? "yours"; t[k] = (t[k] ?? 0) + 1; return t; }, {}), postings: r.postings, items: r.items, releasable: r.releasable, byCategory: r.byCategory, byClass: r.byClass, ...(Array.isArray(r.foundation) ? { foundation: foundationKept(r.foundation), foundationAt: new Date().toISOString() } : {}) } }]),
  }).then(() => true, () => false);
}

// ---------------------------------------------------------------------------
// The backlog audit and the model requests, in counts (reads only)
// ---------------------------------------------------------------------------
const bump = (o, k, n = 1) => { o[k] = (o[k] ?? 0) + n; };
const list = (o) => Object.entries(o).sort((a, b) => b[1] - a[1]).map(([k, n]) => `${k} ${n}`).join("; ") || "none";

/** What one-time items, once authorized, would release: { ask -> postings it alone frees, postings it is on }. Pure. */
export function unlockTable(plans) {
  const { items, order } = consolidate(plans);
  return { items, order };
}

export async function signedIn() {
  const URL0 = process.env.SUPABASE_URL;
  const KEY = process.env.SUPABASE_ANON_KEY;
  let sign = null;
  // The sign-in is asked again on a gateway's timeout (5xx), waiting longer each time.
  for (let i = 0; i < 2; i++) {
    sign = await fetch(`${URL0}/auth/v1/token?grant_type=password`, { method: "POST", headers: { apikey: KEY, "Content-Type": "application/json" }, body: signInBody(), signal: AbortSignal.timeout(60_000) }).catch(() => null);
    if (sign?.ok || (sign && sign.status < 500)) break;
    if (i < 1) await new Promise((r) => setTimeout(r, 15_000));
  }
  if (!sign?.ok) throw new Error(`Sign-in failed ${sign?.status ?? "no answer"}`);
  const headers = { apikey: KEY, ...(process.env.AP_ACT_AS ? { "x-act-as": process.env.AP_ACT_AS } : {}), Authorization: `Bearer ${(await sign.json()).access_token}` };
  return async (path, init = {}) => {
    const res = await fetch(`${URL0}/rest/v1/${path}`, { ...init, headers: { ...headers, "Content-Type": "application/json", ...(init.headers ?? {}) } });
    if (!res.ok) throw new Error(`DB ${res.status}`);
    const t = await res.text();
    return t ? JSON.parse(t) : null;
  };
}

/** T's human-check rules (ruleheld.mjs, fc/thru2), where present: (job) -> rule or null, for today's and the fixed behaviour. */
export async function ruleHeldOf(db) {
  let m = null;
  try {
    const p = process.env.RULEHELD_PATH;
    m = p ? await import(new URL(`file://${p}`).href) : await import("./ruleheld.mjs");
  } catch { m = null; }
  if (!m?.ruleHeld) return null;
  const since = (d) => new Date(Date.now() - d * 86_400_000).toISOString();
  const caps = (await allRows(db, `jobs?help_reason=eq.captcha&updated_at=gte.${since(14)}&select=company,ats,help_reason,last_error,updated_at`, 20000).catch(() => [])) ?? [];
  const caps3 = caps.filter((r) => Date.parse(r.updated_at) >= Date.now() - 3 * 86_400_000);
  const sent = (await allRows(db, `jobs?applied_at=gte.${since(1)}&select=company`, 5000).catch(() => [])) ?? [];
  const sentToday = new Map();
  for (const r of sent) { const k = String(r.company ?? "").toLowerCase().trim(); sentToday.set(k, (sentToday.get(k) ?? 0) + 1); }
  const srSeen = caps.some((r) => String(r.ats ?? "").toLowerCase() === "smartrecruiters" && m.isSighting?.(r) && Date.parse(r.updated_at) >= Date.now() - 7 * 86_400_000);
  const base = { checks14: m.employerChecks(caps), checks3: m.employerChecks(caps3), sentToday, systemRule: { smartrecruiters: srSeen ? "set out" : "probe" }, handoff: new Set(["ashby", "bamboohr", "jazzhr"]), held: new Set(String(process.env.HOLD_SYSTEMS ?? "").toLowerCase().split(",").map((x) => x.trim()).filter(Boolean)) };
  return { today: (job) => m.ruleHeld(job, { ...base, sightingsOnly: false }), fixed: (job) => m.ruleHeld(job, { ...base, sightingsOnly: true }) };
}

/** The production backlog audit (part 7): counts only. */
export async function audit(db0 = null) {
  const db = db0 ?? (await signedIn());
  const rec = await readRecord(db, {});
  if (!rec) { console.log("resolve audit: no profile yet"); return; }
  await loadProse();
  const rules = await ruleHeldOf(db);
  const jobs = rec.jobs;
  console.log(`resolve audit: answer-blocked postings (parked, a question for the person) ${jobs.length}; human-check rules read ${rules ? "yes" : "no (ruleheld.mjs not on this branch)"}; in-house prose ${PROSE.write ? "yes" : "no (prose.mjs not on this branch)"}`);
  // Mis-parked: nothing in the note the person could answer.
  const noStops = jobs.filter((j) => !stopsOf(j.last_error).length);
  const t0 = Date.now();
  const plans = [];
  for (const job of jobs) {
    if (!stopsOf(job.last_error).length) continue;
    try { plans.push({ job, plan: resolvePosting(job, rec.ctx) }); } catch { /* counted below */ }
  }
  const ms = Date.now() - t0;
  const byCategory = {};
  const byClass = {};
  const refused = {};
  let items = 0;
  for (const { plan } of plans) for (const i of plan.items) {
    items++;
    bump(byCategory, i.category);
    bump(byClass, i.cls);
    if (i.refused) bump(refused, String(i.why ?? "").replace(/^verification refused: /, "").replace(/\(.*\)/, "").trim());
  }
  console.log(`resolve audit: postings with questions read ${plans.length}; parked with no question for the person in the note (incorrectly classified) ${noStops.length}; questions ${items}; ${ms} ms in all, ${items ? (ms / items).toFixed(1) : 0} ms a question; model calls 0`);
  console.log(`resolve audit: questions by how they settle: ${list(byCategory)}`);
  console.log(`resolve audit: questions by class: ${list(byClass)}`);
  console.log(`resolve audit: answers refused by the independent check: ${list(refused)}`);
  {
    // Open-ended prose (A2's writer, in-house): written now, and still left for the person.
    let written = 0, open = 0, openPostings = new Set();
    for (const { job, plan } of plans) for (const i of plan.items) {
      if (i.cut || (i.options ?? []).length || !writtenQuestion(i.question ?? "")) continue;
      if (i.source === "generated") written++;
      else if (i.source === "person") { open++; openPostings.add(job.id); }
    }
    console.log(`resolve audit: open-ended questions (professional response): written in-house now ${written}; left for the person ${open} on ${openPostings.size} posting(s)`);
  }
  // Postings: every question settled now; and by rule-held.
  const ready = plans.filter(({ job, plan }) => plan.answerable && mayRelease(job, rec.ctx));
  const guardOut = plans.filter(({ job, plan }) => plan.answerable && !mayRelease(job, rec.ctx)).length;
  const heldToday = rules ? ready.filter(({ job }) => rules.today(job)).length : 0;
  const heldFixed = rules ? ready.filter(({ job }) => rules.fixed(job)).length : 0;
  console.log(`resolve audit: every question settled now ${plans.filter((x) => x.plan.answerable).length}; of them kept by the release guards (pressed, held, stopped twice) ${guardOut}; releasable ${ready.length}; of those a human-check rule would hold once queued (counted by T) today ${heldToday}, after T's fix ${heldFixed}; would be released today ${ready.length - heldToday}, after T's fix ${ready.length - heldFixed}`);
  // By the posting's last open category: what each posting waits on.
  const postingBy = {};
  for (const { plan } of plans) {
    if (plan.answerable) { bump(postingBy, "every question settled"); continue; }
    const kinds = new Set(plan.items.filter((i) => i.source === "person").map((i) => (i.cut ? "cut short" : String(i.ask).startsWith("standing:") || i.ask === "availability:profile" ? "a standing preference" : /^(statement|fact|selfid|profile):/.test(String(i.ask)) ? "a one-time statement or fact" : String(i.ask).startsWith("k:") ? "a knowledge item" : "a question in its own words")));
    bump(postingBy, kinds.size === 1 ? `only ${[...kinds][0]}` : `several kinds (${[...kinds].sort().join(" + ")})`);
  }
  console.log(`resolve audit: postings by what they still wait on: ${list(postingBy)}`);
  // What each one-time item would release, once the person answers or authorizes it.
  const open = plans.filter(({ plan }) => !plan.answerable);
  const { items: remaining, order } = consolidate(open);
  const byKind = {};
  for (const e of remaining) bump(byKind, e.kind.startsWith("a question") ? e.kind : e.kind.split(":")[0]);
  console.log(`resolve audit: distinct items left for the person ${remaining.length} (${list(byKind)}); cut short with no whole wording ${remaining.filter((e) => e.cut).length}`);
  for (let i = 0; i < remaining.length && i < 40; i += 10) console.log(`resolve audit: items by postings freed alone (${i + 1}-${Math.min(i + 10, remaining.length)} of ${remaining.length}): ${remaining.slice(i, i + 10).map((e) => `${e.kind} on ${e.postings}, frees ${e.freesAlone}`).join("; ")}`);
  console.log(`resolve audit: greedy order: ${order.slice(0, 20).map((o, i) => `${i + 1}. ${askKind(o.ask)} frees ${o.frees} (${o.freedSoFar})`).join("; ")}`);
  const prefs = remaining.filter((e) => /^(standing:|availability:|fact:|statement:|selfid:)/.test(e.ask));
  console.log(`resolve audit: one-time preferences, statements and facts: ${prefs.length} item(s) on ${new Set(prefs.flatMap((e) => e.jobIds)).size} posting(s); answering all of them frees ${(() => { const s = new Set(prefs.map((e) => e.ask)); return open.filter(({ plan }) => plan.asks.every((a) => s.has(a))).length; })()}`);
  // Counterfactual: every standing preference authorized "Yes" (the person may say otherwise): the questions they reach.
  const demand = {};
  for (const { job, plan } of open) for (const i of plan.items) if (i.source === "person") for (const k of standingAsked(i.question ?? "", job.company ?? "")) bump(demand, k);
  console.log(`resolve audit: questions each standing preference would reach once authorized: ${list(demand)}`);
  {
    // The owner's switch (declineUnchosen): self-identification nobody chose, on a list with a decline line.
    let q = 0;
    const would = new Set();
    for (const { job, plan } of open) {
      const left = plan.items.filter((i) => i.source === "person");
      const declinable = left.filter((i) => selfIdCategory(i.question ?? "") && (i.options ?? []).some((o) => DECLINE_LINE.test(o)));
      q += declinable.length;
      if (declinable.length && declinable.length === left.length) would.add(job.id);
    }
    console.log(`resolve audit: unchosen self-identification on a list with a decline line ${q}; postings the owner's switch alone would free ${would.size}`);
  }
  // Statements already answered (the review's four and three more).
  const st = Object.keys(rec.said);
  console.log(`resolve audit: statements answered ${st.length} (${st.sort().join(", ") || "none"}); resume_complete ${rec.said.resume_complete ? `answered${rec.at.resume_complete && Date.parse(rec.at.resume_complete) >= Date.parse(GROUP_WORDING_AT) ? " in the group wording" : " before the group wording"}` : "not answered"}; availability profile ${workAvailability(rec.profileRow) ? "confirmed" : "not confirmed"}; standing answers authorized ${Object.keys(standingOf(rec.profileRow)).length}; held facts ${rec.held.length} (${rec.held.join(", ") || "none"}); sensitive facts by who said them (provenance.mjs) ${list(Object.values(rec.provenance ?? {}).reduce((o, v) => (bump(o, v), o), {}))}; work authorization ${rec.provenance?.work_authorized ?? "unknown"}, sponsorship ${rec.provenance?.needs_sponsorship ?? "unknown"}`);
}

/** Shared model requests per application, by consumer, from the rounds' own records (counts only). */
export async function capacity(db0 = null) {
  const db = db0 ?? (await signedIn());
  const since = new Date(Date.now() - 7 * 86_400_000).toISOString();
  const runs = (await allRows(db, `runs?select=kind,detail,started_at&started_at=gte.${since}&order=started_at.desc`, 5000).catch(() => [])) ?? [];
  const kinds = {};
  for (const r of runs) bump(kinds, String(r.kind ?? "none"));
  const n = (o, k) => Number(o?.[k]) || 0;
  const t = { tried: 0, sent: 0, requests: 0, written: 0, picked: 0, pickCalls: 0, record: 0, saved: 0, model: 0, person: 0, cover: 0, tailor: 0, lanes: 0 };
  const parts = {};
  for (const r of runs.filter((x) => x.kind === "apply")) {
    for (const l of r.detail?.lanes ?? []) {
      if (!l || l.rehearsal) continue;
      t.lanes++;
      t.tried += n(l, "tried");
      t.sent += n(l, "sent");
      for (const [k, v] of Object.entries(l.parts ?? {})) parts[k] = (parts[k] ?? 0) + (Number(v) || 0);
    }
  }
  const p = (k) => parts[k] ?? 0;
  const modelParts = Object.entries(parts).filter(([k]) => /\bmodel\b|cover letter|tailor|written|free model|gemini|groq/i.test(k)).sort((a, b) => b[1] - a[1]);
  console.log(`resolve capacity: rounds in 7 days by kind: ${list(kinds)}; apply lanes ${t.lanes}; applications tried ${t.tried}, sent ${t.sent}`);
  console.log(`resolve capacity: model requests ${p("model request")}; answered ${p("model request answered")}; refused at the free limit ${p("model request refused: free limit reached (429)")}; to another provider ${p("model request to another free provider")}`);
  console.log(`resolve capacity: questions: model asked for a written answer ${p("model asked for an answer")}; model asked to pick from a list ${p("model asked to pick from a list")} (${p("model call for list picks")} calls); settled by the record ${p("question settled by the record, no model")}; by a saved answer ${p("question settled by a saved answer")}; by the model ${p("question settled by the model")}; left for the person ${p("question left for the person")}`);
  console.log(`resolve capacity: every part naming a model, a cover letter or tailoring (top 25): ${modelParts.slice(0, 25).map(([k, v]) => `${k} = ${v}`).join(" | ") || "none"}`);
  // Scoring rounds (src/lib/score.server.ts writes its stats as the detail).
  const score = runs.filter((x) => x.kind === "score");
  const sk = {};
  for (const r of score) for (const [k, v] of Object.entries(r.detail ?? {})) if (typeof v === "number") sk[k] = (sk[k] ?? 0) + v;
  console.log(`resolve capacity: scoring rounds ${score.length}; their numbers summed: ${Object.entries(sk).map(([k, v]) => `${k} ${v}`).join("; ") || "none"}`);
  const other = runs.filter((x) => !["apply", "score"].includes(String(x.kind)));
  const ok = {};
  for (const r of other) for (const [k, v] of Object.entries(r.detail ?? {})) if (typeof v === "number" && /model|gemini|groq|ai|llm|tailor|cover|request/i.test(k)) ok[`${r.kind}.${k}`] = (ok[`${r.kind}.${k}`] ?? 0) + v;
  console.log(`resolve capacity: other rounds' model-related numbers: ${Object.entries(ok).map(([k, v]) => `${k} ${v}`).join("; ") || "none"}`);
  if (t.tried) console.log(`resolve capacity: per application tried: model requests ${(p("model request") / t.tried).toFixed(2)}; written-answer requests ${(p("model asked for an answer") / t.tried).toFixed(2)}; list-pick calls ${(p("model call for list picks") / t.tried).toFixed(2)}`);
}

/** The pass itself, for each person (forusers.mjs): the button's job. Writes the release and the pass's record. */
async function pass() {
  const db = await signedIn();
  const rules = await ruleHeldOf(db);
  let r;
  try {
    r = await resolvePass({ db, ruleHeld: rules?.fixed ?? null, keep: true, foundation: true, source: process.env.RESOLVE_SOURCE === "button" ? "button" : "round" });
  } catch (e) {
    // A failed read: nothing released, nothing called the person's, and the last pass on record left as it is.
    if (e instanceof RecordReadError) { console.log(readFailedLine(e.what, "nothing is released and the last pass on record is kept")); return; }
    throw e;
  }
  console.log(`resolve all: postings read ${r.postings}; questions ${r.items}, settled ${r.resolved}; released ${r.released} of ${r.releasable} releasable; items left for the person ${r.remaining.length}`);
  // asr/rec5: counts only: what kind each item left is, and why a U.S. work question was left (the engine's own words).
  console.log(`resolve all: items left by layer ${JSON.stringify((r.remaining ?? []).reduce((t, e) => ((t[e.layer ?? "yours"] = (t[e.layer ?? "yours"] ?? 0) + 1), t), {}))}; U.S. work questions left to the person, why (counts): ${JSON.stringify(r.workLeft ?? {})}; postings a U.S. work question holds ${r.workHeld?.postings ?? 0}, of them held on nothing else ${r.workHeld?.onlyWork ?? 0}; what else holds them (kinds, counts) ${JSON.stringify(r.workHeld?.others ?? {})}`);
  // asr/qz: Question Zero, why each item is still open (qzero.mjs; counts and masked wordings only). A failure here never fails the pass.
  try {
    const { diagnose, diagnosticLines } = await import("./qzero.mjs");
    const plans = r.plans ?? [];
    const d = diagnose(plans, r.ctx ?? {}, { hasResume: Boolean(String(r.ctx?.profile?.resume_text ?? "").trim()) });
    for (const l of diagnosticLines(d, [...new Set(plans.map(({ job }) => String(job?.company ?? "")).filter(Boolean))])) console.log(l);
    // The one-time items (foundation.mjs, computed in the pass and kept for the panel): each person's list, counts only.
    const said = r.ctx?.profile?.statements?.resume_complete ?? null;
    console.log(`question zero: employment history confirmed complete (statement:resume_complete) ${said ? `answered ${said}` : "not answered"}${r.ctx?.at?.resume_complete ? ` at ${String(r.ctx.at.resume_complete).slice(0, 10)}` : ""}; statements answered ${Object.keys(r.ctx?.profile?.statements ?? {}).sort().join(", ") || "none"}`);
    // The Answers page's waiting U.S. work rows the engine still leaves to the person, as stored (masked): the exact text.
    {
      const { waitingWorkRows, scrubWording } = await import("./qzero.mjs");
      const all = [...new Set(plans.map(({ job }) => String(job?.company ?? "")).filter(Boolean))];
      const rows = waitingWorkRows(r.ctx?.waiting ?? [], plans.map(({ job }) => job), (q, options, job) => resolveQuestion(q, options, { ...(r.ctx ?? {}), profile: { ...(r.ctx?.profile ?? {}), posting_company: job?.company ?? "" }, posting: job }), legalTopic);
      rows.forEach((w, n) => console.log(`question zero waiting work row ${n + 1}: on ${w.stops} stopped posting(s); path ${w.path}; ${w.options.length} line(s)${w.options.length ? ` [${w.options.slice(0, 6).map((o) => scrubWording(o, [...all, ...w.companies], 60)).join(" | ")}]` : ""}; "${scrubWording(w.q, [...all, ...w.companies], 500)}" (${w.q.length} characters)`));
    }
    // Question Zero 2.0 (factkeys.mjs): every question of the pass grouped by the underlying fact it needs (counts only).
    {
      const { factInventory } = await import("./factkeys.mjs");
      const { aliasFor } = await import("./quiet.mjs");
      const inv = factInventory(plans, (c) => aliasFor(c));
      console.log(`question zero facts: question instances ${inv.instances} (settled ${inv.settled}, open ${inv.open}); distinct underlying facts ${inv.distinctFacts}; open ${inv.openFacts} (one for every employer ${inv.universalOpen}, about one employer ${inv.employerOpen})`);
      console.log(`question zero facts by family: ${Object.entries(inv.byFamily).sort((a, b) => b[1].open - a[1].open).map(([k, v]) => `${k} ${v.instances} (settled ${v.settled}, open ${v.open}, open facts ${v.facts})`).join("; ")}`);
    }
    const { foundationLines } = await import("./foundation.mjs");
    for (const l of foundationLines(r.foundation ?? [])) console.log(l);
  } catch (e) { console.log(`question zero: not measured (${String(e?.name ?? "error")})`); }
}

const mode = process.argv[2];
if (process.env.RESOLVEALL_IMPORT_ONLY !== "1" && /resolveall\.mjs$/.test(process.argv[1] ?? "") && mode) {
  const run = { audit, capacity, pass }[mode];
  if (!run) { console.error("resolveall: audit | capacity | pass"); process.exit(2); }
  run().catch((err) => { console.error(`resolveall: ${String(err?.message ?? err).slice(0, 120)}`); process.exit(1); });
}

/**
 * The applier's one hook (apply.mjs answerQuestion): the same call the pass
 * makes, resolveQuestion, with the applier's context. One engine: what the
 * pass settles for a posting it releases is what the applier types, because
 * both ask here. `more`: { answers (the confirmed answers on file), search,
 * said and at (the person's statements and when each was confirmed), posting }.
 * A live form hands a label and no list, so the answer comes back in its
 * plain words ("Yes", a town) and the control maps it onto its own lines.
 * Never from here: a written answer (the page loop's prose path types those)
 * and the previous employers' address blocks (typed block by block). For
 * voluntary self-identification nobody chose, the category's own words of
 * declining (a list then takes its own decline line; one with none is left,
 * and the posting waits). Null otherwise: the person's. Pure.
 */
export function applierContext(p = {}, prefs = null, roles = [], more = {}) {
  // Self-identification is answered from the person's standing choices only (selfid.mjs maskSelfId, as the applier's
  // own record reads it): a column's default ("I am not a protected veteran") is never a fact they confirmed.
  const own = intelOn() ? maskSelfId(p ?? {}, prefs ?? p?.selfid ?? {}) : (p ?? {});
  const profile = { ...own, statements: { ...(more?.said ?? {}), ...(p?.statements ?? {}) } };
  return {
    profile, roles: roles?.length ? roles : (Array.isArray(p?.role_rows) ? p.role_rows : []), answers: more?.answers ?? [], search: more?.search ?? null,
    selfid: prefs ?? p?.selfid ?? {}, at: { ...(more?.at ?? {}), ...(p?.statements_at ?? {}) },
    // The facts as the applier's own profile holds them (held ones are blank there: factgate.mjs).
    facts: { work_authorized: p?.work_authorized ?? null, needs_sponsorship: p?.needs_sponsorship ?? null, citizenship: p?.citizenship ?? null },
    posting: more?.posting ?? { source: p?.posting_source ?? null, url: p?.posting_url ?? null, company: p?.posting_company ?? "" },
    fieldRelease: true, written: false,
    // The applier's own call (everyday.mjs: without the form's lines, only what is typed into a box).
    applier: true,
  };
}
export function applierResolve(label, p = {}, prefs = null, roles = [], more = {}) {
  return resolveQuestion(label, [], applierContext(p, prefs, roles, more));
}
/**
 * asr/rec5: why the one engine leaves a question open on the Answers page, in the program's own words and counts only
 * (never the question): the person's (and the engine's reason), or answered plainly with no line of the form's list
 * to say it (and the shape of the list's lines: yes / no / other). For the public log's diagnosis of a row the
 * person's confirmed facts should settle. Pure.
 */
export function whyLeft(label, options = [], p = {}, prefs = null, roles = [], more = {}) {
  try {
    const ctx = applierContext(p, prefs, roles, more);
    const plain = resolveQuestion(label, [], ctx);
    if (plain.source === "person") return `person ${plain.path ?? "unpathed"}`;
    const lines = (options ?? []).map((o) => String(o ?? "").trim()).filter(Boolean);
    if (!lines.length) return `answered ${/^(yes|no)$/i.test(String(plain.answer)) ? plain.answer : "plainly"} with no list`;
    const r = resolveQuestion(label, lines, ctx);
    if (r.source !== "person") return `answered with the list (${r.source})`;
    const via = r.path ?? "unpathed";
    // Each line's shape, privacy-safe: its leading yes or no (or other), its number of words, and how many of them the
    // question did not ask (a claim of the line's own).
    const shapes = lines.map((o) => { const r0 = readOption(o, label); return `${r0.polarity ?? "other"} ${String(o).split(/\s+/).filter(Boolean).length}w${r0.extra.length ? ` +${r0.extra.length}` : ""}`; }).join("/");
    if (statusList(lines)) return `a list of immigration statuses [${lines.length} lines]: the person's to choose`;
    return `answered ${/^(yes|no)$/i.test(String(plain.answer)) ? plain.answer : "plainly"}, list left by ${via} [${lines.length} lines: ${shapes}]`;
  } catch (e) {
    return `the engine failed: ${String(e?.message ?? e).replace(/[^a-z ]/gi, " ").slice(0, 40)}`;
  }
}

/** asr/rec5: why a work-authorization question is left to the person, in true words (production pass 47050250840). Pure. */
export function workAuthWhy(question, company = "", said = false) {
  const k = questionKey(question, company);
  if (/\b(verif\w*|documents?|documentation|proof|prove|i 9|e verify|everify|identity)\b/.test(k)) return "documents of identity and work authorization to show (an I-9 question): the person's";
  if (!said) return "work authorization the person has not said";
  if (OTHER_COUNTRY_KEY.test(k)) return "work authorization asked of another country";
  return "work authorization asked with a condition the fact does not settle";
}
/** asr/rec7: workAuthWhy as a short id for the counts-only diagnosis. */
export function workAuthSub(question, company = "", said = false) {
  const w = workAuthWhy(question, company, said);
  return /I-9/.test(w) ? "i9-documents" : /has not said/.test(w) ? "not-said" : /another country/.test(w) ? "other-country" : "condition";
}
const OTHER_COUNTRY_KEY = /\b(canada|canadian|united kingdom|uk|britain|european union|eu|eea|australia|india|mexico|germany|france|ireland|singapore|another country|other countr(y|ies)|outside (of )?(the )?us)\b/;

/** asr/rec6: the one engine's line of a form's own list for the applier's context (the Answers page's rows): a line of `options`, or null. Pure. */
export function applierPick(label, options = [], p = {}, prefs = null, roles = [], more = {}) {
  const lines = (options ?? []).map((o) => String(o ?? "").trim()).filter(Boolean);
  if (lines.length < 2) return null;
  try {
    const r = resolveQuestion(label, lines, applierContext(p, prefs, roles, more));
    return r.source !== "person" && r.source !== "generated" && !r.typedByApplier && lines.includes(String(r.answer ?? "")) ? r.answer : null;
  } catch { return null; }
}

export function applierAnswer(label, p = {}, prefs = null, roles = [], more = {}) {
  try {
    const r = applierResolve(label, p, prefs, roles, more);
    if (r.source !== "person" && r.source !== "generated" && !r.typedByApplier && String(r.answer ?? "").trim()) return r.answer;
  } catch { /* the person's */ }
  return unchosenDecline(label, prefs ?? p?.selfid ?? {});
}

/**
 * Voluntary self-identification the person made no choice for (no standing
 * choice, not "ask me each time"): the category's decline wording, which the
 * applier maps onto the form's own decline line; null where the owner's
 * switch is off, the question is not self-identification, or the person
 * chose. Never a substantive answer. Pure.
 */
export function unchosenDecline(label, prefs = {}) {
  if (!declineUnchosen()) return null;
  const cat = selfIdCategory(label);
  if (!cat) return null;
  const pref = (prefs ?? {})[cat];
  if (pref?.choice) return null;
  return SELFID[cat]?.declined ?? null;
}
