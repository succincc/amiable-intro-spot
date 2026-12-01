// How well one queued posting fits the person, as a small adjustment to the
// scorer's 1-10 rating, so that among postings already cleared to apply the
// ones the person is most likely to be invited for go first.
//
// Deterministic and cheap: no model, no network. It reads the posting's own
// words (requirements.mjs for the minimum section, a plain reading of the
// preferred one) against the person's verified record (knowledge.mjs: dated
// work history, education, licences, skills on the resume and in the
// experience bank), their pay floor (pay.mjs), the employment types they
// chose (employment.mjs) and how fresh the posting is.
//
//   essential (required / must / minimum) not met on the record: lowers a lot
//   preferred (preferred / nice to have / a plus) not on the record: a little
//   skills the posting asks for that the record carries: raises a little
//   seniority far above the record: lowers; pay under the floor: lowers;
//   a type the person did not choose: lowers; fresh: raises a little
//
// It ORDERS ONLY. Nothing here queues, skips or suppresses a posting: what
// is applied to is still decided by the existing rules (the bar, distance,
// the qualification gate). `rankKey` is the scorer's rating plus this
// adjustment; the claim order would sort on it (see docs/completion/mx-outcome.md).
//
// Reads nothing itself and prints nothing: callers pass rows in.
import { readRequirements } from "./requirements.mjs";
import { requirementTerms } from "./ats.mjs";
import { buildKnowledge, resumeRoles, weighRequirement } from "./knowledge.mjs";
import { payPreference, postingPay } from "./pay.mjs";
import { normalizeEmployment } from "./employment.mjs";

/** The weights, in points of the scorer's 1-10 rating. */
export const WEIGHTS = {
  essentialUnmet: -1.5, // a stated minimum the record verifiably does not meet
  essentialUnsupported: -0.75, // a required skill no word of the record carries
  essentialCap: -3,
  preferredMissing: -0.2,
  preferredCap: -0.6,
  coverage: 0.6, // times the share of the posting's main terms the record carries
  overreach2: -0.75, // posting two or more levels above the record
  overreach1: -0.2,
  underreach2: -0.3,
  payBelow: -0.5,
  payMeets: 0.1,
  typeUnwanted: -0.5,
  fresh2d: 0.4,
  fresh7d: 0.2,
  stale30d: -0.3,
};

// Words a requirement line uses that say nothing about a skill.
// "customer" and "service" alone are generic words (an answer may say "customers");
// the two-word skill "customer service" is still screened (integration, 30 Nov 2026).
export const GENERIC = new Set(["customer", "customers", "service", "services", "experience", "years", "year", "ability", "skills", "skill", "management", "knowledge", "strong", "excellent", "work", "working", "team", "communication", "related", "field", "degree", "preferred", "required", "plus", "bonus", "minimum", "must", "including", "proficiency", "understanding", "environment"]);

const clean = (description) =>
  String(description ?? "")
    .replace(/\r/g, "")
    .replace(/<(br|\/p|\/li|\/div|\/h\d|\/ul|\/ol)\s*\/?>/gi, "\n")
    .replace(/<li[^>]*>/gi, "\n• ")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .split("\n")
    .map((raw) => ({ bullet: /^\s*[•*·\-–]\s*/.test(raw), line: raw.replace(/^\s*[•*·\-–]\s*/, "").replace(/\s+/g, " ").trim() }))
    .filter((x) => x.line);

const PREF_WORDS = /\b(preferred|preferably|nice[\s-]to[\s-]have|(is |would be )?a plus|bonus( points)?|desired|desirable|ideally|advantageous|an asset)\b/i;
const MUST_WORDS = /\b(required|requires?|must( have| be| possess)?|minimum|at least|mandatory|essential)\b/i;
const HEAD_PREF = /\b(preferred|nice[\s-]to[\s-]have|bonus|desired|desirable|pluses|extra credit|ideal(ly)?)\b/i;
const HEAD_ANY = /\b(qualifications|requirements|responsibilities|duties|about|benefits|what you|who you|skills|experience|education|compensation|pay|perks|why|our|the role|the team|you will|you'll)\b/i;
// A heading: ends in a colon, or is short and set in capitals or Title Case.
const isHead = (l) => {
  if (l.length > 70) return false;
  if (/:\s*$/.test(l)) return true;
  const words = l.split(" ");
  if (/[.;,!?]$/.test(l) || words.length > 6) return false;
  return l === l.toUpperCase() || words.every((w) => /^[A-Z0-9(&/]/.test(w) || /^(a|an|and|at|for|in|of|or|the|to|with|you|we)$/.test(w));
};

const entities = (t) => String(t ?? "").replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n))).replace(/&(rsquo|lsquo|apos);/g, "'").replace(/&(rdquo|ldquo|quot);/g, '"').replace(/&(ndash|mdash);/g, "-");
// Education and credentials are the record's to weigh (knowledge.mjs), never a word to look for.
const SCHOOLING = /\b(degree|diploma|bachelor'?s?|master'?s?|associate'?s? degree|ged|high school|phd|doctorate|or equivalent)\b/i;

/**
 * The posting's lines sorted into essential and preferred.
 * Essential: the minimum section (requirements.mjs) and any line that says
 * required / must / minimum. Preferred: lines under a preferred heading and
 * any line that says preferred / nice to have / a plus. A line that says
 * both ("required; X preferred") is preferred: the softer word governs.
 */
export function postingSections(rawDescription) {
  const description = entities(rawDescription);
  const read = readRequirements(description);
  const essential = new Set(read.lines ?? []);
  const preferred = new Set(read.preferred ?? []);
  let inPref = false;
  for (const { line: l, bullet } of clean(description)) {
    if (!bullet && isHead(l)) {
      inPref = HEAD_PREF.test(l) && !/\b(minimum|basic|required)\b/i.test(l);
      if (inPref || HEAD_ANY.test(l)) continue;
    }
    if (inPref || PREF_WORDS.test(l)) {
      essential.delete(l);
      preferred.add(l);
    } else if (MUST_WORDS.test(l) && l.length <= 300) essential.add(l);
  }
  // One line once, however each reader tidied it.
  const key = (l) => String(l).toLowerCase().replace(/[^a-z0-9]+/g, "");
  const pref = new Map([...preferred].map((l) => [key(l), l]));
  const ess = new Map();
  for (const l of essential) if (!pref.has(key(l)) && !ess.has(key(l))) ess.set(key(l), l);
  return { essential: [...ess.values()], preferred: [...pref.values()], read };
}

const esc = (t) => t.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
/** Whether the person's own words carry a term: whole word for short ones. */
export function carries(source, term) {
  const t = String(term ?? "").toLowerCase().trim();
  if (!t) return false;
  if (t.length <= 4 || /[^a-z ]/.test(t)) return new RegExp(`(^|[^a-z0-9])${esc(t)}([^a-z0-9]|$)`).test(source);
  return t.split(" ").every((w) => w.length <= 3 || source.includes(w.slice(0, Math.max(4, w.length - 2))));
}

/** The skill terms of one line (ats.mjs requirementTerms), without the words that name no skill. */
const termsOf = (line, company) => requirementTerms(line, 8, company).map((t) => String(t.term).toLowerCase()).filter((t) => !GENERIC.has(t) && t.length > 1);

/** Everything the person's own record says, lower-cased, for term look-ups. */
export function personSource({ profile = {}, roles = [] } = {}) {
  return [profile?.resume_text, profile?.skills, profile?.headline, ...(roles ?? []).flatMap((r) => [r?.title, r?.details])]
    .map((x) => (Array.isArray(x) ? x.join(", ") : String(x ?? "")))
    .join(" \n ")
    .toLowerCase();
}

/** Seniority the title asks for: 0 intern .. 4 director and above. */
export function postingLevel(title) {
  const t = String(title ?? "").toLowerCase();
  if (/\b(intern|internship|co-?op)\b/.test(t)) return 0;
  if (/\b(director|head of|vp|vice president|chief|cfo|cto|ceo|coo|partner)\b/.test(t)) return 4;
  if (/\b(senior|sr\.?|lead|principal|staff|manager|supervisor)\b/.test(t)) return 3;
  if (/\b(entry|junior|jr\.?|trainee|apprentice|assistant|associate|clerk|i)\b/.test(t)) return 1;
  return 2;
}

/** Seniority the record supports: from years of dated work and the titles held. */
export function personLevel(kb, roles = []) {
  const months = kb?.history?.loMonths ?? null;
  let level = months === null ? 2 : months < 24 ? 1 : months < 60 ? 2 : months < 120 ? 3 : 4;
  const fromResume = (() => { try { return resumeRoles(String(kb?.resume ?? ""), kb?.now ?? new Date()); } catch { return []; } })();
  const held = [...(roles ?? []), ...(Array.isArray(fromResume) ? fromResume : [])].map((r) => String(r?.title ?? "").toLowerCase());
  if (held.some((t) => /\b(director|head of|vp|vice president|chief)\b/.test(t))) level = Math.max(level, 4);
  else if (held.some((t) => /\b(manager|supervisor|lead|senior)\b/.test(t))) level = Math.max(level, 3);
  return level;
}

const wantedTypes = (search) => {
  const w = search?.employment_types;
  if (!w) return [];
  if (Array.isArray(w)) return w.map(String);
  if (typeof w === "object") return Object.entries(w).filter(([, v]) => v).map(([k]) => k);
  return [];
};

/**
 * The fit of one posting: { adjust, parts, essential, preferred }.
 * `person`: { profile, roles, search, kb?, source?, level? } (kb, source and
 * level are worked out once by `personContext`).
 */
export function fitOf(job, person, now = Date.now()) {
  const p = person?.kb ? person : personContext(person ?? {}, now);
  // job.textInfo: what was read of its text before (descache.mjs); the same as reading it now.
  return fitFromText(job, p, fitTextParts(job?.textInfo ?? textInfo(job), p, job?.company), now);
}

/**
 * What the ranking reads of a posting's text, and nothing of the person:
 * its essential and preferred lines, its stated minimums (requirements.mjs)
 * and its main terms. Pure and plain data (it survives JSON), so it can be
 * kept with a stamp of the text and the text need not be read again while
 * the stamp holds (descache.mjs). Depends on the text and the employer only.
 */
export function textInfo(job) {
  const company = String(job?.company ?? "");
  const sec = postingSections(job?.description ?? "");
  const main = requirementTerms(job?.description ?? "", 15, company).map((t) => String(t.term).toLowerCase()).filter((t) => !GENERIC.has(t));
  return { essential: sec.essential, preferred: sec.preferred, requirements: sec.read.requirements ?? [], main };
}

/** The text's three parts of the fit for this person, from textInfo. Exactly what fitOf adds up. */
export function fitTextParts(info, p, companyText) {
  const company = String(companyText ?? "");
  let essentialUnmet = 0, essentialUnsupported = 0;
  const weighed = new Set();
  for (const r of info.requirements ?? []) {
    let w = null;
    try { w = weighRequirement(p.kb, r, { company }); } catch { w = null; }
    if (w?.answer === "No") { essentialUnmet++; weighed.add(r.line); }
    else if (w?.answer === "Yes" || w?.answer == null) weighed.add(r.line);
  }
  for (const line of info.essential ?? []) {
    if (weighed.has(line) || SCHOOLING.test(line)) continue;
    const terms = termsOf(line, company);
    if (terms.length && !terms.some((t) => carries(p.source, t))) essentialUnsupported++;
  }
  let preferredMissing = 0;
  for (const line of info.preferred ?? []) {
    if (SCHOOLING.test(line)) continue;
    const terms = termsOf(line, company);
    if (terms.length && !terms.some((t) => carries(p.source, t))) preferredMissing++;
  }
  const main = info.main ?? [];
  const covered = main.filter((t) => carries(p.source, t)).length;
  return {
    essential: Math.max(WEIGHTS.essentialCap, essentialUnmet * WEIGHTS.essentialUnmet + essentialUnsupported * WEIGHTS.essentialUnsupported),
    preferred: Math.max(WEIGHTS.preferredCap, preferredMissing * WEIGHTS.preferredMissing),
    coverage: main.length ? Math.round(WEIGHTS.coverage * (covered / main.length) * 100) / 100 : 0,
    counts: { essentialLines: (info.essential ?? []).length, unmet: essentialUnmet, unsupported: essentialUnsupported, preferredLines: (info.preferred ?? []).length, missing: preferredMissing },
  };
}

/** The fit from the text's parts and the posting's own fields (title, pay, type, age). */
export function fitFromText(job, p, text, now = Date.now()) {
  const parts = { essential: text.essential, preferred: text.preferred, coverage: text.coverage };

  const gap = postingLevel(job?.title) - p.level;
  parts.seniority = gap >= 2 ? WEIGHTS.overreach2 : gap === 1 ? WEIGHTS.overreach1 : gap <= -2 ? WEIGHTS.underreach2 : 0;

  const pay = postingPay(job ?? {});
  const floor = p.pay?.floor ?? null;
  parts.pay = !pay || !floor ? 0 : pay.max !== null && pay.max < floor ? WEIGHTS.payBelow : pay.min !== null && pay.min >= floor ? WEIGHTS.payMeets : 0;

  const wanted = wantedTypes(p.search);
  const offered = Array.isArray(job?.employment_type) && job.employment_type.length ? job.employment_type : normalizeEmployment(job?.employment_type ?? "");
  parts.type = wanted.length && offered.length && !offered.some((t) => wanted.includes(t)) ? WEIGHTS.typeUnwanted : 0;

  const posted = Date.parse(job?.posted_at ?? "");
  const ageH = Number.isFinite(posted) ? (now - posted) / 3_600_000 : null;
  parts.freshness = ageH === null || ageH < 0 ? 0 : ageH <= 48 ? WEIGHTS.fresh2d : ageH <= 168 ? WEIGHTS.fresh7d : ageH > 720 ? WEIGHTS.stale30d : 0;

  const adjust = Math.round(Object.values(parts).reduce((a, b) => a + b, 0) * 100) / 100;
  return {
    adjust,
    parts,
    essential: { lines: text.counts.essentialLines, unmet: text.counts.unmet, unsupported: text.counts.unsupported },
    preferred: { lines: text.counts.preferredLines, missing: text.counts.missing },
  };
}

/** What is worked out about the person once for a whole list. */
export function personContext({ profile = {}, roles = [], search = null } = {}, now = Date.now()) {
  let kb = null;
  try { kb = buildKnowledge({ profile, roles, search, now: new Date(now) }); } catch { kb = { history: { loMonths: null } }; }
  return { profile, roles, search, kb, source: personSource({ profile, roles }), level: personLevel(kb, roles), pay: payPreference({ profile, search }) };
}

/** The claim's order before: rating, then oldest found first. */
export function scoreOrder(jobs) {
  return [...(jobs ?? [])].sort((a, b) => (b.score ?? -1) - (a.score ?? -1) || String(a.found_at ?? "").localeCompare(String(b.found_at ?? "")) || String(a.id).localeCompare(String(b.id)));
}

/** The rating plus the fit adjustment; null rating sorts last as before. */
export const rankKey = (job, fit) => (job?.score == null ? -100 + (fit?.adjust ?? 0) : job.score + (fit?.adjust ?? 0));

/** The order with fit: same postings, rank key first, then the old order. */
export function fitOrder(jobs, person, now = Date.now()) {
  const p = person?.kb ? person : personContext(person ?? {}, now);
  const before = scoreOrder(jobs);
  const pos = new Map(before.map((j, i) => [j.id, i]));
  const fit = new Map(before.map((j) => [j.id, fitOf(j, p, now)]));
  const after = [...before].sort((a, b) => rankKey(b, fit.get(b.id)) - rankKey(a, fit.get(a.id)) || pos.get(a.id) - pos.get(b.id));
  return { before, after, fit };
}

/**
 * Before against after, in counts: how many of the top N changed, and where
 * postings with an essential gap went. The two lists hold the same postings.
 */
export function orderChange({ before, after, fit }, tops = [10, 25, 50]) {
  const at = new Map(after.map((j, i) => [j.id, i]));
  const gapped = before.filter((j) => { const f = fit.get(j.id); return f && f.essential.unmet + f.essential.unsupported > 0; });
  const prefOnly = before.filter((j) => { const f = fit.get(j.id); return f && f.essential.unmet + f.essential.unsupported === 0 && f.preferred.missing > 0; });
  const moved = (list) => {
    let down = 0, up = 0, same = 0;
    for (const j of list) { const d = at.get(j.id) - before.indexOf(j); if (d > 0) down++; else if (d < 0) up++; else same++; }
    return { n: list.length, down, up, same };
  };
  const topN = {};
  for (const n of tops) {
    if (before.length <= n) { topN[n] = null; continue; }
    const b = new Set(before.slice(0, n).map((j) => j.id));
    const a = after.slice(0, n);
    const isGap = (j) => { const f = fit.get(j.id); return f && f.essential.unmet + f.essential.unsupported > 0; };
    topN[n] = { changed: a.filter((j) => !b.has(j.id)).length, gapBefore: before.slice(0, n).filter(isGap).length, gapAfter: a.filter(isGap).length };
  }
  return { total: before.length, sameSet: before.length === after.length && before.every((j) => at.has(j.id)), topN, essentialGap: moved(gapped), preferredOnly: moved(prefOnly) };
}
