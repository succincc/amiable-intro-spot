/**
 * What the record knows about one candidate, and what a screening question
 * asks of it: one module, shared by the applier (apply.mjs) and anything
 * else that answers a form for a person (the universal application agent).
 *
 * The single entry point is
 *
 *     knowledgeAnswer(question, options, context)
 *       -> { answer, pick, class, evidence, query, meaning, ask, blocks, rule }
 *
 * where `class` is one of
 *   verified           the person said it: a profile fact they set, a
 *                      statement or an answer of theirs, a number their own
 *                      resume writes ("5+ years of SQL");
 *   derived            worked out from what they said by a safe logical step
 *                      only: date arithmetic over the jobs on their record, a
 *                      degree on their resume, a licence whose expiry is
 *                      still ahead, the start they gave against a deadline;
 *   employer-specific  their own answer for this very employer;
 *   unknown            nothing on file settles it: `answer` is null, and
 *                      `ask` (where one answer of theirs would settle every
 *                      wording of it) is the one question to put to them.
 * `evidence` is what the answer rests on, in the person's own words where
 * there are any; `blocks` marks a question the record speaks against
 * answering from anything weaker (a licence the resume shows as expired, two
 * conditions in one that no rule may answer from one of them).
 *
 * Nothing is guessed. A lower bound is never read as an upper one: jobs on a
 * resume prove at least so many years, and prove no more than that unless
 * the person said their resume lists every employer (the statement
 * resume_complete). A skill named in a job's lines proves the skill, not how
 * long it was used. Years "in a relevant field", "in a similar role", "with
 * our products" are a judgment, or this employer's: never derived, never
 * reused across employers. A date of birth is read for an age and never
 * returned. Citizenship, sponsorship, clearance, criminal history, prior
 * employment, termination and conflicts stay with the rules that already
 * decline to guess them (screening.mjs, factgate.mjs, options.mjs): this
 * module answers none of them.
 *
 * Three questions that were answered for everybody are answered here where
 * the caller asks for that (context.intel, with context.posting and
 * context.selfid; docs/DEFAULTS.md): whether the person meets the
 * posting's own minimum qualifications (requirements.mjs: Yes only where
 * every stated one is met, No only where one is verifiably unmet), whether
 * stated pay is acceptable (pay.mjs: from their own stated preference),
 * and voluntary self-identification (selfid.mjs: their standing choice,
 * never a decline chosen for them). The result then also carries `asks`
 * (what the person is asked where the record does not settle it), `skip`
 * (a verified No that stops the application before it is sent) and `hold`
 * (they asked to be asked each time). A caller that does not ask is
 * answered exactly as before.
 *
 * Also knowledgeSummary(kb): the person's own summary (what is verified,
 * derived, unknown, and the few missing items worth one answer each), which
 * the applier keeps in candidate_knowledge (migration 20261130140000) for
 * the panel's onboarding review to show them.
 *
 * Pure: no model, no network, nothing printed. Held to the written corpus
 * (loadtest/option-corpus.json, optioneval.mjs) and loadtest/knowledge-keys.json
 * (the panel's mirror, src/lib/knowledge.ts).
 */
import { placeAnswer } from "./placeq.mjs";
import { questionKey } from "./normalize.mjs";
import { conditionsOf, conditionAnswer, OTHER_COUNTRY, CONDITION } from "./screening.mjs";
import { ageFrom } from "./eligibility.mjs";
import { fitAnswer, rangeOf, readOption, degreeLevel, chooseByMeaning, aboutEmployer } from "./options.mjs";
import { ageAnswer } from "./eligibility.mjs";
import { sponsorshipAnswer, aboutUS, postingCountry } from "./screening.mjs";
import { asksQualifications, readRequirements, postingQuestion, addUp } from "./requirements.mjs";
import { asksPayAcceptable, asksDesiredPay, payAcceptable, payDesired, payInQuestion, PAY_FLOOR_QUESTION, PAY_FLOOR_MEANING } from "./pay.mjs";
import { selfIdCategory, selfIdSay, selfIdPostingQuestion, SELFID_ITEM } from "./selfid.mjs";

export const KNOWLEDGE_VERSION = 1;
const LEVELS = ["highschool", "associate", "bachelor", "master", "doctorate"];
const LEVEL_WORD = { highschool: "High school diploma", associate: "Associate's degree", bachelor: "Bachelor's degree", master: "Master's degree", doctorate: "Doctorate" };
const blank = (v) => v === null || v === undefined || String(v).trim() === "";
const yesNo = (v) => (/^(y|yes|true)\b/i.test(String(v ?? "").trim()) ? "Yes" : /^(n|no|false)\b/i.test(String(v ?? "").trim()) ? "No" : null);

// ---------------------------------------------------------------------------
// Dates, to the month, with what a year alone leaves open
// ---------------------------------------------------------------------------
const MON = { jan: 0, feb: 1, mar: 2, apr: 3, may: 4, jun: 5, jul: 6, aug: 7, sep: 8, sept: 8, oct: 9, nov: 10, dec: 11 };
const SEASON = { spring: [2, 4], summer: [5, 7], fall: [8, 10], autumn: [8, 10] };
const monthOf = (d) => d.getUTCFullYear() * 12 + d.getUTCMonth();
const NOW_WORDS = /^(present|current|currently|now|today|ongoing|to date|till date|still employed)$/i;

/**
 * A point in time as a resume or the experience bank writes it: { min, max }
 * in months (year * 12 + month), the earliest and the latest month it can
 * mean ("2019" is January to December), or { current: true } for "Present".
 * Null where it cannot be read.
 */
export function readPoint(text, now = new Date()) {
  const t = String(text ?? "").trim().toLowerCase().replace(/[.,]/g, " ").replace(/\s+/g, " ").trim();
  if (!t) return null;
  if (NOW_WORDS.test(t)) return { current: true, min: monthOf(now), max: monthOf(now) };
  let m;
  const yr = (y) => Number(y) >= 1950 && Number(y) <= now.getUTCFullYear() + 10;
  if ((m = t.match(/^([a-z]{3,9}) (\d{4})$/)) && MON[m[1].slice(0, 3)] !== undefined && yr(m[2])) {
    const mo = MON[m[1].slice(0, m[1].startsWith("sept") ? 4 : 3)] ?? MON[m[1].slice(0, 3)];
    return { min: Number(m[2]) * 12 + mo, max: Number(m[2]) * 12 + mo };
  }
  if ((m = t.match(/^(spring|summer|fall|autumn) (\d{4})$/)) && yr(m[2])) return { min: Number(m[2]) * 12 + SEASON[m[1]][0], max: Number(m[2]) * 12 + SEASON[m[1]][1] };
  if ((m = t.match(/^(\d{1,2})[/-](\d{4})$/)) && Number(m[1]) >= 1 && Number(m[1]) <= 12 && yr(m[2])) return { min: Number(m[2]) * 12 + Number(m[1]) - 1, max: Number(m[2]) * 12 + Number(m[1]) - 1 };
  if ((m = t.match(/^(\d{4})[/-](\d{1,2})(?:[/-]\d{1,2})?$/)) && Number(m[2]) >= 1 && Number(m[2]) <= 12 && yr(m[1])) return { min: Number(m[1]) * 12 + Number(m[2]) - 1, max: Number(m[1]) * 12 + Number(m[2]) - 1 };
  if ((m = t.match(/^(\d{1,2})[/-]\d{1,2}[/-](\d{4})$/)) && Number(m[1]) >= 1 && Number(m[1]) <= 12 && yr(m[2])) return { min: Number(m[2]) * 12 + Number(m[1]) - 1, max: Number(m[2]) * 12 + Number(m[1]) - 1 };
  if ((m = t.match(/^(\d{4})$/)) && yr(m[1])) return { min: Number(m[1]) * 12, max: Number(m[1]) * 12 + 11 };
  return null;
}

const POINT_SRC = "(?:(?:jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec)[a-z]*\\.?,?\\s+\\d{4}|(?:spring|summer|fall|autumn)\\s+\\d{4}|\\d{1,2}/\\d{4}|\\d{4}-\\d{1,2}|\\d{4})";
const RANGE = new RegExp(`(${POINT_SRC})\\s*(?:-|–|—|to|through|until)\\s*(present|current|currently|now|today|${POINT_SRC})`, "i");

/**
 * One job's stretch of time: what it surely covers (lo: the latest start to
 * the earliest end) and what it may cover (hi: the earliest start to the
 * latest end), as sets of months. Null where the dates cannot be read or
 * run backwards.
 */
export function stretch(startText, endText, now = new Date()) {
  const s = readPoint(startText, now);
  const e = blank(endText) ? { current: true, min: monthOf(now), max: monthOf(now) } : readPoint(endText, now);
  if (!s || s.current || !e) return null;
  const nowM = monthOf(now);
  if (s.min > nowM) return null;
  const endMax = Math.min(e.max, nowM);
  const endMin = Math.min(e.min, nowM);
  if (endMax < s.min) return null;
  return { lo: [s.max, endMin], hi: [s.min, endMax + 1], current: Boolean(e.current) };
}

/** Months covered by a union of half-open [from, to) month spans. */
function covered(spans) {
  const set = new Set();
  for (const [a, b] of spans) for (let m = a; m < b && set.size < 1200; m++) set.add(m);
  return set.size;
}

// ---------------------------------------------------------------------------
// Words, as a job title and a question both write them
// ---------------------------------------------------------------------------
const SUFFIXES = ["izations", "ization", "ations", "ation", "ments", "ment", "ions", "ion", "ings", "ing", "ory", "ants", "ant", "ors", "or", "ers", "er", "ies", "es", "s"];
/** A word's stem, the same for "supervisor", "supervisory" and "supervising". */
export function stem(word) {
  let w = String(word ?? "").toLowerCase().replace(/[^a-z0-9+#]/g, "");
  if (w.length <= 3) return w;
  for (const s of SUFFIXES) {
    if (w.length - s.length >= 3 && w.endsWith(s)) { w = w.slice(0, -s.length); break; }
  }
  if (w.length > 3 && w.endsWith("e")) w = w.slice(0, -1);
  return w;
}
const STOP = new Set(["a", "an", "the", "of", "in", "with", "and", "or", "for", "to", "as", "at", "on", "using", "working", "work", "within", "your", "any", "some", "prior", "previous", "professional", "paid", "hands", "practical", "direct", "total", "overall", "full", "time", "experience", "experiences", "years", "year", "field", "industry", "area"]);
const stems = (text) => questionKey(text).split(" ").filter((w) => w && !STOP.has(w)).map(stem);
/** Whether every stem of `need` is among the stems of `text`. */
const allIn = (need, text) => {
  const have = new Set(stems(text));
  return need.length > 0 && need.every((s) => have.has(s));
};
// Terms a title can carry without the work being that kind: an "Account
// Manager" has not managed anyone, a "Lead Generation Specialist" led
// nobody. Years of these are never read off a title: the person says.
const TITLE_UNSAFE = new Set(["manag", "lead", "leadership", "head", "senior", "junior", "associat", "assistant", "general", "executive", "principal", "staff", "chief", "director", "supervisory?", "people", "team"]);
// Words that make a number of years a judgment about this job, or this
// employer's own: never derived, never reused for another question.
const JUDGMENT = /\b(relevant|related|similar|comparable|equivalent|applicable|this|that|such|same|these|those|our|your current|the above|following|described|listed|mentioned|required|preferred|desired|specific|post ?graduate|postgraduate|progressive|increasing|responsible|demonstrated|proven)\b/;

// ---------------------------------------------------------------------------
// The record, read
// ---------------------------------------------------------------------------
const HEADING = /^(summary|profile|professional summary|objective|education|education and training|academic background|skills?|technical skills|core skills|soft skills|key skills|certifications?|certifications and licenses|licenses( and certifications)?|licences?( and certifications)?|credentials|projects?|awards?|honors|volunteer.*|references?|languages?|interests?|activities|publications?|core competencies|competencies|additional information|training)\b[\s:]*$/i;
const WORK_HEAD = /^((work|professional|relevant|employment|career)\s+)?(experience|history|employment)\b[\s:]*$/i;
const EDU_HEAD = /^(education|education and training|academic background|academics)\b[\s:]*$/i;
const CERT_HEAD = /^(certifications?|certifications and licen[cs]es|licen[cs]es( and certifications)?|credentials)\b[\s:]*$/i;
const SKILL_HEAD = /^(skills?|technical skills|core skills|key skills|core competencies|competencies|tools)\b[\s:]*$/i;
const BULLET = /^\s*[•●▪◦·\-*–]\s+/;
const tidy = (s) => String(s ?? "").replace(/\s+/g, " ").replace(/^[\s|,·•–—-]+|[\s|,·•–—-]+$/g, "").trim();

function sections(lines) {
  const out = [];
  let cur = { head: "", from: 0, lines: [] };
  lines.forEach((l, i) => {
    const t = l.trim();
    if (t.length < 50 && (WORK_HEAD.test(t) || HEADING.test(t))) {
      out.push(cur);
      cur = { head: t.toLowerCase(), from: i + 1, lines: [] };
    } else cur.lines.push(l);
  });
  out.push(cur);
  return out;
}

/** The jobs a resume shows, where each has dates: as the panel's roles.ts reads them, simplified. */
/**
 * A line as some PDF readers give it, every run of text between bars ("Director | 08/2021 | - | Present", 6 Dec 2026):
 * a dash or "to" between bars joins its dates again; a bar alone at either end goes (src/lib/roles.ts unpipe). Pure.
 */
export function unpipe(line) {
  return String(line ?? "")
    .replace(/\s*\|\s*(-|–|—|to|through)\s*\|\s*/gi, " $1 ")
    .replace(/(\d{4}|\d{1,2}\/\d{4})\s*\|\s*(-|–|—)\s*/g, "$1 $2 ")
    .replace(/\s*(-|–|—)\s*\|\s*(present|current|now|\d)/gi, " $1 $2")
    .replace(/^\s*\|\s*|\s*\|\s*$/g, "");
}

export function resumeRoles(text, now = new Date()) {
  const lines = String(text ?? "").replace(/\r/g, "").split("\n").map((l) => unpipe(l.replace(/\t/g, "   ")).trimEnd());
  const secs = sections(lines);
  const work = secs.filter((s) => WORK_HEAD.test(s.head));
  const body = work.length ? work.flatMap((s) => s.lines) : secs.filter((s) => !s.head || !(EDU_HEAD.test(s.head) || CERT_HEAD.test(s.head) || SKILL_HEAD.test(s.head))).flatMap((s) => s.lines);
  const starts = [];
  body.forEach((l, i) => {
    if (!BULLET.test(l) && RANGE.test(l) && l.trim().length < 160) starts.push(i);
  });
  const roles = [];
  for (let k = 0; k < starts.length; k++) {
    const i = starts[k];
    const m = body[i].match(RANGE);
    const here = tidy(body[i].replace(m[0], " ").replace(/[()]/g, " "));
    const above = i > 0 ? body[i - 1].trim() : "";
    const prev = k > 0 ? starts[k - 1] : -1;
    const head = !here && above && !BULLET.test(above) && i - 1 > prev && above.length < 120 && !RANGE.test(above) ? above : "";
    const name = tidy(here || head);
    if (!name || /\b(degree|bachelor|master|diploma|university|college|school|certif|licen[cs]e)\b/i.test(name)) continue;
    const end = k + 1 < starts.length ? starts[k + 1] - (head ? 1 : 0) : body.length;
    const detail = body.slice(i + 1, end).map((l) => l.trim()).filter((l) => l.length > 2 && !RANGE.test(l));
    const parts = name.split(/\s*\|\s*|\s+[–—-]\s+|\s{3,}|,\s+|\s+at\s+|\s+@\s+/).map(tidy).filter(Boolean);
    roles.push({ title: parts[0] ?? name, company: parts[1] ?? "", start_date: m[1], end_date: m[2], details: detail.join("\n"), line: tidy(body[i]) });
  }
  return roles;
}

/** Lines of the resume's work section, not bullets, that carry a year and were not read as a job. */
function unreadWorkLines(text, roles) {
  const lines = String(text ?? "").replace(/\r/g, "").split("\n").map((l) => l.trim());
  const work = sections(lines).filter((s) => WORK_HEAD.test(s.head));
  const body = work.length ? work.flatMap((s) => s.lines) : [];
  const read = new Set((roles ?? []).map((r) => r.line));
  return body.filter((l) => l && !BULLET.test(l) && /\b(19[5-9]\d|20\d\d)\b/.test(l) && !read.has(tidy(l)) && l.length < 160 && !/[.!?]$/.test(l)).length;
}

/** A level of education a resume line names (stricter than a form's: "Sales Associate" is a job). */
export function lineLevel(line) {
  const t = String(line ?? "");
  if (/\bph\.?\s?d\b|\bdoctor(ate| of)\b|\bjuris doctor\b|\bed\.d\b/i.test(t)) return "doctorate";
  if (/\bmaster'?s?\b(?! (electrician|plumber|technician|carpenter|mechanic|barber|stylist|key|data|class|schedule))|\bm\.b\.a\.?|\bm\.s\.|\bm\.a\.|\bm\.eng\b/i.test(t) || /\b(MBA|MSc|MEng)\b|\b(MS|MA) (in|of)\b/.test(t)) return "master";
  if (/\bbachelor'?s?\b|\bb\.s\.|\bb\.a\.|\bb\.sc\b|\bb\.b\.a\b|\bb\.eng\b/i.test(t) || /\b(BSc|BBA|BSN|BEng)\b|\b(BA|BS) (in|of)\b|\b(BA|BS),/.test(t)) return "bachelor";
  if (/\bassociate'?s? (degree|of|in)\b|\ba\.a\.s?\.|\ba\.s\.(?= |,|$)/i.test(t) || /\bAAS\b/.test(t)) return "associate";
  if (/\bhigh school\b|\bsecondary school\b/i.test(t) || /\bGED\b/.test(t)) return "highschool";
  return null;
}
const IN_PROGRESS = /\b(expected|anticipated|in progress|candidate|pursuing|currently enrolled|enrolled|ongoing|current student|to be completed)\b/i;

/** The schooling a resume shows: a level, the field, the dates, and whether it is finished. */
export function resumeEducation(text, now = new Date()) {
  const lines = String(text ?? "").replace(/\r/g, "").split("\n").map((l) => l.trim());
  const secs = sections(lines);
  const edu = secs.filter((s) => EDU_HEAD.test(s.head));
  const pool = edu.length ? edu.flatMap((s) => s.lines) : lines;
  const out = [];
  pool.forEach((line, i) => {
    if (!line || line.length > 160 || BULLET.test(line)) return;
    const level = lineLevel(line);
    if (!level) return;
    // Outside an education heading, only a line that is plainly a degree.
    if (!edu.length && !/\b(degree|bachelor|master|associate'?s? (degree|of)|diploma|ph\.?\s?d|doctorate|b\.s\.|b\.a\.|m\.s\.|m\.a\.|mba|ged)\b/i.test(line)) return;
    if (!edu.length && /\b(pursue|seeking|looking|plan to|would like)\b/i.test(line)) return;
    const next = pool[i + 1] ?? "";
    const near = [line, next && !lineLevel(next) && next.length < 90 && !BULLET.test(next) ? next : ""].join(" ");
    const r = near.match(RANGE);
    const years = [...near.matchAll(new RegExp(POINT_SRC, "gi"))].map((x) => x[0]);
    const endText = r ? r[2] : years[years.length - 1] ?? "";
    const end = endText ? readPoint(endText, now) : null;
    const nowM = monthOf(now);
    const progress = IN_PROGRESS.test(near) || Boolean(end?.current) || Boolean(end && end.min > nowM);
    const finished = !progress && Boolean(end && end.max <= nowM);
    const field = (line.match(/\b(?:in|of science in|of arts in|major(?:ed)?(?: in)?:?)\s+([A-Z][A-Za-z&/ ]{2,50})/) ?? line.match(/\b(?:bachelor|master|associate)(?:'?s)? of (?:science|arts|business administration|fine arts|applied science)\s*[,-]?\s*([A-Z][A-Za-z&/ ]{2,50})?/i))?.[1] ?? "";
    out.push({ level, line: tidy(line), field: tidy(field).replace(/\b(19|20)\d{2}\b.*$/, "").trim(), end: endText || null, inProgress: progress, finished: finished || (!progress && !end), dated: Boolean(end) });
  });
  return out;
}

/** The certifications and licences a resume shows, with the expiry where it writes one. */
export function resumeCertifications(text, now = new Date()) {
  const lines = String(text ?? "").replace(/\r/g, "").split("\n").map((l) => l.trim());
  const secs = sections(lines);
  const out = [];
  const seen = new Set();
  const nowM = monthOf(now);
  for (const s of secs) {
    const inCert = CERT_HEAD.test(s.head);
    if (WORK_HEAD.test(s.head)) continue;
    for (const raw of s.lines) {
      const line = raw.replace(BULLET, "").trim();
      if (!line || line.length > 140) continue;
      if (!inCert && !/\b(certified|certification|certificate|licen[cs]e[ds]?|CPR|first aid|registered nurse)\b/i.test(line)) continue;
      if (!inCert && /[.!?]$/.test(line) && line.split(" ").length > 10) continue;
      const exp = line.match(new RegExp(`\\b(?:expires?|expiration|exp\\.?|valid (?:through|thru|until|to)|good through|renew(?:s|al)? (?:by|due))\\s*:?\\s*(${POINT_SRC})`, "i"));
      const range = line.match(RANGE);
      const expText = exp ? exp[1] : range && !NOW_WORDS.test(range[2]) ? range[2] : null;
      const issued = line.match(new RegExp(`\\b(?:issued|obtained|earned|since|awarded|certified)\\s*:?\\s*(${POINT_SRC})`, "i"))?.[1] ?? (range ? range[1] : null);
      const expiry = expText ? readPoint(expText, now) : null;
      const name = tidy(line.replace(new RegExp(`\\(?\\b(?:expires?|expiration|exp\\.?|valid (?:through|thru|until|to)|good through|issued|obtained|earned|since|awarded)\\s*:?\\s*${POINT_SRC}\\)?`, "gi"), " ").replace(RANGE, " ").replace(/[()]/g, " "));
      const key = questionKey(name);
      if (!key || seen.has(key)) continue;
      seen.add(key);
      // Current only where the expiry written is still ahead (its last
      // possible month counted whole); expired only where its latest
      // possible month has passed.
      const current = expiry ? (expiry.min >= nowM ? true : expiry.max < nowM ? false : null) : null;
      out.push({ name, line: tidy(line), issued, expires: expText, current });
    }
  }
  return out;
}

/** The skills a resume lists under its own heading, each with the line it is on. */
export function resumeSkills(text) {
  const lines = String(text ?? "").replace(/\r/g, "").split("\n").map((l) => l.trim());
  const out = [];
  const seen = new Set();
  for (const s of sections(lines)) {
    if (!SKILL_HEAD.test(s.head)) continue;
    for (const raw of s.lines) {
      const line = raw.replace(BULLET, "").trim();
      for (const item of line.replace(/^[A-Za-z ]{2,30}:\s*/, "").split(/\s*[,;|•·]\s*/)) {
        const name = tidy(item);
        const k = questionKey(name);
        if (!name || name.length > 40 || seen.has(k)) continue;
        seen.add(k);
        out.push({ name, line: tidy(line) });
      }
    }
  }
  return out;
}

/** Numbers of years the person's own resume writes: "6+ years of retail experience", "SQL (5 years)". */
export function statedYears(text) {
  const out = [];
  const t = String(text ?? "").replace(/\r/g, "");
  const add = (n, term, line) => {
    const name = tidy(String(term).replace(/\b(experience|professional|work|working|hands-on|of|in|with|using)\b/gi, " "));
    if (!name || name.split(" ").length > 4 || JUDGMENT.test(questionKey(name)) || !stems(name).length) return;
    out.push({ term: name, n: Number(n), line: tidy(line).slice(0, 160) });
  };
  for (const line of t.split("\n")) {
    for (const m of line.matchAll(/\b(\d{1,2})\s*\+?\s*(?:years?|yrs?)'?\s+(?:of\s+)?([A-Za-z][\w+#/ -]{1,40}?)\s+experience\b/gi)) add(m[1], m[2], line);
    for (const m of line.matchAll(/\b(\d{1,2})\s*\+?\s*(?:years?|yrs?)'?\s+(?:of\s+)?(?:professional\s+|hands-on\s+)?experience\s+(?:in|with|using|as an?)\s+([A-Za-z][\w+#/ -]{1,40}?)(?=[,.;:)]|\s+and\b|$)/gi)) add(m[1], m[2], line);
    for (const m of line.matchAll(/\b([A-Za-z][\w+#/ .-]{1,30}?)\s*[(:–—-]\s*(\d{1,2})\s*\+?\s*(?:years?|yrs?)\)?/gi)) if (!/\b(experience|over|than|for|of)\s*$/i.test(m[1])) add(m[2], m[1], line);
  }
  return out;
}

/**
 * The fact base for one person, from their own record:
 *   profile    the profile row (as the applier may answer from it: a held
 *              default fact already blank);
 *   roles      the experience bank (experience rows), or [] (the resume is
 *              then read for its jobs);
 *   answers    their saved answers, each with provenance (only what the
 *              person said is used: provenance "person", or an "About you:"
 *              row of theirs from before provenance was recorded);
 *   statements their answers to the review's statements (factgate.mjs), or
 *              profile.statements;
 *   search     search_config, for preferences;
 *   now        today.
 */
export function buildKnowledge({ profile = {}, roles = [], answers = [], statements = null, search = null, now = new Date() } = {}) {
  const p = profile ?? {};
  const resume = String(p.resume_text ?? "");
  const nowM = monthOf(now);
  const said = statements ?? p.statements ?? {};
  // Work history: the bank where the person has one, else the resume's own.
  const bank = (roles ?? []).filter((r) => r && (r.title || r.company));
  const source = bank.length ? "experience" : "resume";
  const rows = bank.length ? bank : resumeRoles(resume, now);

  const employment = rows.map((r) => {
    const st = stretch(r.start_date, r.end_date, now);
    return {
      title: tidy(r.title), employer: tidy(r.company), start: r.start_date ?? null, end: blank(r.end_date) ? "Present" : r.end_date,
      current: st ? st.current : NOW_WORDS.test(String(r.end_date ?? "").trim()) || (bank.length > 0 && blank(r.end_date) && !blank(r.start_date)),
      span: st, lines: String(r.details ?? "").split("\n").map((l) => l.replace(BULLET, "").trim()).filter(Boolean),
      evidence: `${tidy(r.title)}${r.company ? `, ${tidy(r.company)}` : ""} (${r.start_date ?? "?"} – ${blank(r.end_date) ? "Present" : r.end_date})`,
      source,
    };
  });
  const dated = employment.filter((e) => e.span);
  // The person's word that the resume lists every employer bounds the total
  // only where every job is on the record with dates that count: the bank
  // holds no fewer jobs than the resume shows, and no dated line of the
  // resume's work section was left unread.
  const fromResume = resumeRoles(resume, now);
  const unread = unreadWorkLines(resume, fromResume);
  const complete = said?.resume_complete === "Yes" && employment.length > 0 && dated.length === employment.length && (bank.length ? bank.length >= fromResume.length : true) && unread === 0;
  const history = {
    roles: employment.length, dated: dated.length, complete,
    loMonths: covered(dated.map((e) => e.span.lo)), hiMonths: covered(dated.map((e) => e.span.hi)),
    current: employment.some((e) => e.current),
  };

  // Schooling: the level the person gave (verified), and the resume's (derived).
  const education = resumeEducation(resume, now);
  const own = String(p.education_level ?? "").trim();
  const ownLevel = own ? degreeLevel(own) : null;
  const ownProgress = own ? /\b(in progress|pursuing|currently enrolled|enrolled|expected|some|incomplete|not completed|candidate|working towards?|studying)\b/i.test(own) : false;

  const certifications = resumeCertifications(resume, now);
  const skills = resumeSkills(resume);
  const stated = statedYears(resume);

  // What the person said, by question key (and employer, where it names one).
  const person = (answers ?? []).filter((a) => a && !blank(a.answer) && a.confirmed !== false && (a.provenance === "person" || (a.provenance == null && /^about you:/i.test(String(a.question ?? "").trim()))));

  const years = blank(p.years_experience) || !Number.isFinite(Number(String(p.years_experience).replace(/\+$/, ""))) ? null : Number(String(p.years_experience).replace(/\+$/, ""));
  const age = ageFrom(p.date_of_birth, now);
  const competencies = inferCompetencies(rows, resume);
  return {
    version: KNOWLEDGE_VERSION, now, nowM, profile: p, statements: said, search: search ?? null,
    employment, history, education, own: { level: ownLevel && LEVELS.includes(ownLevel) ? ownLevel : null, text: own || null, inProgress: ownProgress },
    certifications, skills, stated, person, years, age, resume, competencies,
  };
}

const COMPETENCY_RULES = [
  {
    key: "leadership",
    asks: /\b(leadership|leading (?:a )?(?:team|teams|staff|employees|others)|people management|supervisory|supervising (?:a )?(?:team|staff|employees))\b/i,
    evidence: /\b(supervis(?:ed|ing|ion)\s+(?:staff|team|employees|associates|\d+)|managed\s+(?:a\s+)?(?:team|staff|employees|associates|store|shift|crew)|led\s+(?:a\s+)?(?:team|staff|employees|associates)|direct reports|store manager|assistant store manager|general manager|business owner|founder)\b/i,
    label: "documented staff supervision / leadership",
  },
  {
    key: "business_development",
    asks: /\b(business development|client acquisition|new business|account growth|partnerships?)\b/i,
    evidence: /\b(business owner|founder|co-?founder|client acquisition|customer acquisition|new business|prospecting|partnerships?|grew\s+(?:client|customer|revenue|accounts?)|b2b\s+sales)\b/i,
    label: "documented business ownership / client acquisition",
  },
  {
    key: "operations",
    asks: /\b(operations?|store operations?|retail operations?|day-to-day operations?|inventory management|logistics)\b/i,
    evidence: /\b(store operations?|retail operations?|daily operations?|inventory|opening\s*(?:and|&|\/)\s*closing|merchandising|warehouse|logistics|supply chain|p&l|scheduling|vendor management)\b/i,
    label: "documented store / business operations",
  },
  {
    key: "coaching",
    asks: /\b(coaching|mentoring|employee training|training (?:staff|employees|new hires|team members)|onboarding)\b/i,
    evidence: /\b(train(?:ed|ing)\s+(?:staff|employees|new hires|associates|team)|employee training|onboard(?:ed|ing)|coach(?:ed|ing)|mentor(?:ed|ing))\b/i,
    label: "documented employee training / coaching",
  },
  {
    key: "sales",
    asks: /\b(sales|customer acquisition|revenue generation|upselling|closing deals|inside sales|outside sales)\b/i,
    evidence: /\b(customer acquisition|client acquisition|sales\s+(?:targets?|goals?|quota|revenue|growth|rep|representative|manager)|upsell(?:ed|ing)|cross-?sell|closed\s+deals|generated\s+revenue)\b/i,
    label: "documented customer acquisition / sales",
  },
  {
    key: "analytics",
    asks: /\b(analytical|data analysis|reporting|business intelligence|bi\s+tools?|power\s*bi|kpi\s+reporting|dashboards?)\b/i,
    evidence: /\b(power\s*bi|tableau|sql|kpi\s+(?:reporting|dashboards?|tracking)|data analysis|analytical\s+reporting|financial\s+reporting|weekly\s+reporting|monthly\s+reporting|dashboards?|pivot\s+tables?)\b/i,
    label: "documented reporting / analytical tools",
  },
];

/**
 * Extract evidence-backed professional competencies from documented roles & resume text.
 * Computed once per profile/resume revision inside `buildKnowledge`. Never fabricates duties.
 */
export function inferCompetencies(roles = [], resumeText = "") {
  const corpus = [
    ...(roles ?? []).map((r) => [r?.title, r?.details, r?.description, r?.summary, Array.isArray(r?.responsibilities) ? r.responsibilities.join(" ") : r?.responsibilities, Array.isArray(r?.bullets) ? r.bullets.join(" ") : r?.bullets].filter(Boolean).join(" ")),
    String(resumeText ?? ""),
  ].join("\n");
  const found = {};
  if (!corpus.trim()) return found;
  for (const rule of COMPETENCY_RULES) {
    const m = corpus.match(rule.evidence);
    if (m) {
      found[rule.key] = { supported: true, matched: m[0], label: rule.label };
    }
  }
  return found;
}

function competencyAnswer(kb, question, lines) {
  const q = String(question ?? "");
  // Only answer genuine Yes/No competency questions — never open-ended prose prompts or numeric thresholds.
  if (!/^(?:do you have|have you|are you)\b/i.test(q.trim())) return null;
  if (/\b(describe|explain|tell us|provide|elaborate|share|detail|how many|years of|how long|number of|\d+|at least|or more|more than)\b/i.test(q)) return null;
  if (/\b(not|never|without|lack|no experience)\b/i.test(q)) return null;
  if (lines && lines.length > 0 && !lines.some((l) => /^yes\b/i.test(String(l).trim()))) return null;
  const comps = kb?.competencies ?? {};
  const hits = [];
  let remainder = q;
  for (const rule of COMPETENCY_RULES) {
    if (!rule.asks.test(q)) continue;
    const hit = comps[rule.key];
    if (!hit?.supported) return null;
    hits.push(hit);
    // Specific tools and qualifiers are not erased with the broad competency.
    const generic = rule.key === "analytics" ? /\b(analytical|data analysis|reporting|business intelligence|bi\s+tools?|kpi\s+reporting|dashboards?)\b/gi : new RegExp(rule.asks.source, "gi");
    remainder = remainder.replace(generic, " ");
  }
  if (!hits.length) return null;
  remainder = remainder.replace(/\b(do|you|have|has|are|with|in|and|or|experience|experienced|professional|of|a|an|the|any|working|using)\b/gi, " ").replace(/[^a-z0-9+#]+/gi, " ").trim();
  // Every remaining technology/industry must be explicit in the person's own record.
  const corpus = [kb.resume, ...kb.employment.flatMap((r) => r.lines)].join("\n");
  if (remainder && !remainder.split(/\s+(?:and|or)\s+/i).every((term) => new RegExp(`(?<![a-z])${term.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/\s+/g, "\\s+")}(?![a-z])`, "i").test(corpus))) return null;
  const val = (lines ?? []).find((l) => /^yes\b/i.test(String(l).trim())) ?? "Yes";
  return out(val, "derived", hits.map((hit) => `${hit.label} ("${hit.matched}")`), "evidence-backed professional competency inference");
}

/** The highest finished level of education: { level, class, evidence } or null. */
function highestDegree(kb) {
  const fromResume = kb.education.filter((e) => e.finished).sort((a, b) => LEVELS.indexOf(b.level) - LEVELS.indexOf(a.level))[0] ?? null;
  if (kb.own.level && !kb.own.inProgress) {
    const r = fromResume && LEVELS.indexOf(fromResume.level) > LEVELS.indexOf(kb.own.level) ? fromResume : null;
    return { level: kb.own.level, class: "verified", evidence: [`Highest education level on your profile: ${kb.own.text}`], higherOnResume: r };
  }
  if (fromResume) return { level: fromResume.level, class: "derived", evidence: [`On your resume: ${fromResume.line}`] };
  return null;
}

// ---------------------------------------------------------------------------
// The person's own answers, as facts
// ---------------------------------------------------------------------------
/** The canonical question for a meaning, asked once and saved as the person's ("About you: ..."). */
export function canonicalQuestion(meaning, label) {
  if (meaning === "years:total") return "How many years of work experience do you have in total?";
  if (meaning.startsWith("years:term:")) return `About you: how many years of experience do you have with ${label}?`;
  if (meaning.startsWith("licence:")) return `About you: do you hold a current, valid ${label}?`;
  if (meaning === PAY_FLOOR_MEANING) return PAY_FLOOR_QUESTION;
  if (meaning.startsWith("degree:")) {
    const level = meaning.split(":")[1];
    return DEGREE_ASK[level] ? `About you: have you finished ${DEGREE_ASK[level]}${label ? ` in ${label}` : ""}?` : null;
  }
  return null;
}
// A level of education as the person is asked about it, once: a minimum, so
// a higher one says yes. Worded without "degree" or "education level", which
// the panel and the database read as the profile's own education field
// (questionnaire.ts profileFieldFor): this is a question of its own.
const DEGREE_ASK = { highschool: "high school (a diploma or a GED) or anything higher", associate: "an associate's or anything higher", bachelor: "a bachelor's or anything higher", master: "a master's or a doctorate", doctorate: "a doctorate" };
const DEGREE_ASKED = /^about you:\s*have you finished (high school \(a diploma or a ged\) or anything higher|an associate[’']?s or anything higher|a bachelor[’']?s or anything higher|a master[’']?s or a doctorate|a doctorate)(?: in ([a-z][a-z &/+-]{1,60}?))?\s*\??\s*$/i;
const DEGREE_OF = { "high school": "highschool", "an associate": "associate", "a bachelor": "bachelor", "a master": "master", "a doctorate": "doctorate" };
/** One of this module's own questions about pay or schooling, read back: { meaning, label, question, kind } or null. */
function ownAsk(question) {
  const q = String(question ?? "").replace(/\s+/g, " ").trim();
  if (questionKey(q) === questionKey(PAY_FLOOR_QUESTION)) return { meaning: PAY_FLOOR_MEANING, label: "", question: PAY_FLOOR_QUESTION, kind: "number" };
  const m = q.match(DEGREE_ASKED);
  if (!m) return null;
  const level = DEGREE_OF[Object.keys(DEGREE_OF).find((k) => m[1].toLowerCase().startsWith(k))];
  const field = (m[2] ?? "").trim().toLowerCase();
  const meaning = `degree:${level}${field ? `:${stems(field).join(" ")}` : ""}`;
  return { meaning, label: field, question: canonicalQuestion(meaning, field), kind: "yesno" };
}

/** An interval of years the person's own answers put a meaning in, or null; null too where they said two things that cannot both be true. */
function personYears(kb, meaning) {
  let lo = 0, hi = Infinity, seen = false;
  const evidence = [];
  for (const a of kb.person) {
    const q = String(a.question || a.q_key || "");
    if (aboutEmployer(q, "")) continue;
    const query = queryOf(q, "");
    if (!query || query.type !== "years" || meaningOf(query) !== meaning) continue;
    const v = String(a.answer).trim();
    if (query.op === "count") {
      const r = rangeOf(v);
      if (!r) continue;
      seen = true;
      lo = Math.max(lo, r.lo + (r.loOpen ? 0.001 : 0));
      hi = Math.min(hi, r.hi === Infinity ? Infinity : r.hi);
    } else {
      const yn = yesNo(v);
      if (!yn) continue;
      seen = true;
      const n = query.n;
      if (yn === "Yes") lo = Math.max(lo, query.op === "morethan" ? n + 0.001 : n);
      else hi = Math.min(hi, query.op === "morethan" ? n : n - 0.001);
    }
    evidence.push(`Your answer to "${q.replace(/^about you:\s*/i, "").slice(0, 120)}": ${v.slice(0, 40)}`);
  }
  if (!seen) return null;
  if (lo > hi) return { clash: true };
  return { lo, hi, evidence };
}

/** The person's own yes or no to a licence meaning, or null (two different ones answer nothing). */
function personFact(kb, meaning) {
  const said = new Set();
  const evidence = [];
  for (const a of kb.person) {
    const q = String(a.question || a.q_key || "");
    if (aboutEmployer(q, "")) continue;
    const query = queryOf(q, "");
    if (!query || meaningOf(query) !== meaning) continue;
    const yn = yesNo(a.answer);
    if (!yn) continue;
    said.add(yn);
    evidence.push(`Your answer to "${q.replace(/^about you:\s*/i, "").slice(0, 120)}": ${yn}`);
  }
  return said.size === 1 ? { answer: [...said][0], evidence } : null;
}

// ---------------------------------------------------------------------------
// What a question asks
// ---------------------------------------------------------------------------
const LEAD = /^(do you (currently )?(have|hold|possess)|have you (had|got|completed|earned|obtained)|are you|can you|could you|will you|would you|did you|is your|have you)\b/;
const YEARS_WORDS = (k) => k.replace(/\b(\d+) \1\b/g, "$1").replace(/\byrs?\b/g, "years").replace(/\bexp\b/g, "experience").replace(/\b(\d+) plus\b/g, "$1+").replace(/\b(\d+)\+ /g, "$1 + ").replace(/\s+/g, " ").trim();

/** The subject of a number of years, as words: { kind: "total" } | { kind: "term", term } | { kind: "judgment" }. */
function yearsSubject(before, after) {
  const words = (t) => String(t ?? "").replace(/\b(a|an|the)\b/g, " ").replace(/\b(\w+) (role|capacity|position|setting|environment)\b/g, "$1").replace(/\s+/g, " ").trim();
  const b = words(before), a = words(after);
  const both = `${b} ${a}`.trim();
  if (JUDGMENT.test(both) || /\bthis employer\b/.test(both)) return { kind: "judgment" };
  const sb = stems(b), sa = stems(a);
  if (!sb.length && !sa.length) return { kind: "total" };
  if (sb.length && sa.length) return { kind: "judgment" };
  const term = (sb.length ? b : a).replace(/\b(professional|prior|previous|paid|direct|hands on|practical|working|work|total|overall|full time)\b/g, " ").replace(/\s+/g, " ").trim();
  if (!term || term.split(" ").length > 4 || /\b\d+\b/.test(term)) return { kind: "judgment" };
  return { kind: "term", term };
}

/**
 * A question as a query of the record, or null where it asks nothing this
 * module knows. On the question as written; `company` is the employer
 * asking, whose name reads as "this employer".
 */
export function queryOf(question, company = "") {
  const q = queryOfKey(question, company);
  if (q?.type === "years" && q.subject.kind === "term") q.subject.label = asWritten(question, q.subject.term);
  if (q?.type === "licence") {
    const name = /\bdrivers?\b/.test(q.name) ? "driver's" : asWritten(question, q.name);
    const noun = /\bcertifi/i.test(String(question)) ? "certification" : "license";
    q.label = /\b(license|licence|certification|certificate)\b/i.test(name) ? name : `${name} ${noun}`;
  }
  return q;
}

function queryOfKey(question, company) {
  const k0 = questionKey(question, company);
  if (!k0) return null;
  if (/social security|\bssn\b|date of birth|birth ?date|birthday|\bdob\b/.test(k0)) return { type: "never" };
  if (OTHER_COUNTRY.test(k0)) return null;
  const k = YEARS_WORDS(k0.replace(/^(about you )/, ""));
  let m;
  // Years: a threshold ("at least 3 years of SQL experience"), or a number ("how many years of ...").
  const AFTER = "(?: (?:in|with|using|as an?|as|working (?:with|in|as)|doing|on|of) (.+?))?";
  const THRESH = new RegExp(`^(?:do you have|have you had|have you got|do you possess|have you|you have|do you bring)? ?(?:(a minimum of|minimum of|at least|more than|over|greater than|in excess of) )?(\\d{1,2})( \\+| or more| plus|\\+)? years? (?:of )?(.*?) ?experience${AFTER}(?: do you have)?$`);
  if ((m = k.match(THRESH))) {
    const n = Number(m[2]);
    const subject = yearsSubject(m[4], m[5]);
    const op = /more than|over|greater than|in excess of/.test(m[1] ?? "") ? "morethan" : "atleast";
    return { type: "years", op, n, subject };
  }
  const COUNT = new RegExp(`^(?:how many|number of|total|please (?:enter|indicate) (?:the )?(?:number of )?)? ?years (?:of )?(.*?) ?experience${AFTER}(?: do you have| have you had)?(?: in total| total| overall)?$`);
  if ((m = k.match(COUNT)) && !/^(do|are|have|can|will|would|did|is)\b/.test(k)) {
    return { type: "years", op: "count", subject: yearsSubject(m[1], m[2]) };
  }
  if ((m = k.match(/^(?:how many|number of) years (?:of )?(?:(.*?) )?experience (?:do you have|have you had) (?:in|with|using|as an?|as|working (?:with|in|as)|doing) (.+)$/))) {
    return { type: "years", op: "count", subject: yearsSubject(m[1], m[2]) };
  }
  if ((m = k.match(/^how many years (?:have you (?:worked|been working)|did you work) (?:as an?|in|with) (.+)$/))) {
    return { type: "years", op: "count", subject: yearsSubject("", m[1]) };
  }
  if ((m = k.match(/^about you how many years of experience do you have with (.+)$/)) || (m = String(question ?? "").match(/^about you:\s*how many years of experience do you have with (.+?)\??$/i))) {
    return { type: "years", op: "count", subject: yearsSubject("", questionKey(m[1])) };
  }
  // Schooling.
  if (/^(are you )?(currently )?(enrolled|pursuing|working towards?|studying for|in the process of completing) (in )?(a |an )?(college |university )?(degree|diploma|program|bachelors|masters|associates)( program)?$/.test(k) || /^are you (currently )?(a )?(student|enrolled)$/.test(k) || /^are you currently (enrolled in|pursuing|attending) (a |an )?(degree|college|university|school|program)/.test(k)) {
    return { type: "degree", op: "inProgress" };
  }
  if ((m = k.match(/^(?:do you (?:have|hold|possess)|have you (?:completed|earned|obtained|received)|did you (?:complete|earn|obtain|receive))(?: a| an)? (.+?)$/))) {
    const rest = m[1];
    const lvl = /\b(bachelors?|bachelor s)\b/.test(rest) ? "bachelor" : /\b(masters?|master s)\b/.test(rest) ? "master" : /\b(associates?|associate s)\b/.test(rest) ? "associate" : /\b(doctorate|doctoral|phd|ph d)\b/.test(rest) ? "doctorate" : /\b(high school diploma|ged)\b/.test(rest) ? "highschool" : null;
    const field = rest.match(/\b(?:degree|diploma)? ?in (?:the field of )?([a-z][a-z ]{2,50})$/)?.[1] ?? null;
    // "A Bachelor of Science", "an MBA": one kind of degree, not a level (options.mjs degreeAsked).
    // Read as a degree in a field, which only the resume's own line can show.
    {
      const kind = rest.match(/\b(?:bachelors?|masters?|associates?|bachelor s|master s|associate s) of ((?:applied )?(?:science|arts|fine arts|business administration|engineering|education|social work|laws?))(?: degree)?(?: in ([a-z ]{2,50}))?$/);
      if (lvl && kind) return { type: "degree", op: "has", level: lvl, orHigher: false, orExperience: false, field: `${kind[1]} ${kind[2] ?? ""}`.trim() };
      if (lvl && /\b(bachelors?|masters?|associates?|bachelor s|master s|associate s) of\b/.test(rest)) return null;
    }
    if (lvl && /\b(degree|diploma|bachelors?|masters?|associates?|bachelor s|master s|associate s|phd|doctorate)\b/.test(rest)) {
      if (/\b(or|and)\b/.test(rest.replace(/\bor (higher|above|greater|equivalent)\b/, "")) && !field) return null;
      const orHigher = /\bor (higher|above|greater|more)\b|\bat least\b|\bminimum\b/.test(rest);
      const orExperience = /\bexperience\b/.test(rest);
      if (field) {
        const f = field.replace(/\b(or|and) .*$/, "").trim();
        if (JUDGMENT.test(f) || /\b(field|area|discipline)\b/.test(f)) return { type: "degree", op: "has", level: lvl, orHigher, orExperience, field: null, judgment: true };
        return { type: "degree", op: "has", level: lvl, orHigher, orExperience, field: f };
      }
      return { type: "degree", op: "has", level: lvl, orHigher, orExperience, field: null };
    }
  }
  if (/^(what is |please (select|indicate) )?(your )?(highest|level of) (level of )?(education|degree|schooling)( completed| attained| achieved| obtained)?$|^(highest )?education(al)? level$|^highest degree( (completed|earned|obtained))?$/.test(k)) {
    return { type: "degree", op: "highest" };
  }
  // A licence or a certification held now.
  if (/\b(licen[cs]e[ds]?|certifi(ed|cation|cate)s?|credential(ed|s)?)\b/.test(k) && /^(do you (currently )?(have|hold|possess|maintain)|are you (currently )?(certified|licensed)|is your|have you (obtained|earned))\b/.test(k) && !/\b(and|or)\b/.test(k.replace(/\b(and|or) (current|valid|active|unexpired|in good standing)\b/g, ""))) {
    const name = k
      .replace(/^(do you (currently )?(have|hold|possess|maintain)|are you (currently )?|is your|have you (obtained|earned))\s*/, "")
      .replace(/\b(a|an|the|your|current|currently|valid|active|unexpired|up to date|in good standing|good standing|state|us|issued|license|licensed|licenses|certification|certifications|certified|certificate|certificates|credential|credentialed|credentials|in|with|to|that|is|be|which)\b/g, " ")
      .replace(/\s+/g, " ").trim();
    if (!name || name.split(" ").length > 5 || JUDGMENT.test(name)) return null;
    return { type: "licence", name, key: stems(name).join(" ") };
  }
  // Employed now.
  if (/^are you (currently|presently) (employed|working)$/.test(k)) return { type: "employed" };
  // When the person can start.
  if ((m = k.match(/^(?:can you|could you|are you able to|would you be able to|are you available to|will you be able to|able to) (?:start|begin|commence|join)(?: work| working)?(?: (?:with )?(?:us|this employer))? within (\d{1,3}) (day|week|month)s?(?: of (?:an |receiving an |accepting an )?offer(?: of employment)?)?$/))) {
    return { type: "start", op: "within", days: Number(m[1]) * (m[2] === "day" ? 1 : m[2] === "week" ? 7 : 30) };
  }
  if (/^(?:can you|could you|are you able to|would you be able to|are you available to|will you be able to|able to) (?:start|begin|commence)\b.*\b(?:on or before|by|no later than|before)\b/.test(k)) {
    const raw = String(question ?? "");
    const d = dateIn(raw);
    if (d) return { type: "start", op: "by", date: d };
  }
  return null;
}

/** A calendar date written in a question ("January 5, 2027", "01/05/2027", "2027-01-05"), or null. */
function dateIn(text) {
  const t = String(text ?? "");
  let m;
  if ((m = t.match(/\b(\d{4})-(\d{1,2})-(\d{1,2})\b/))) return new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]));
  if ((m = t.match(/\b(\d{1,2})\/(\d{1,2})\/(\d{4})\b/))) return new Date(Date.UTC(+m[3], +m[1] - 1, +m[2]));
  if ((m = t.match(/\b(jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec)[a-z]*\.? (\d{1,2})(?:st|nd|rd|th)?,? (\d{4})\b/i))) return new Date(Date.UTC(+m[3], MON[m[1].toLowerCase().slice(0, 3)], +m[2]));
  return null;
}

/** A term as the question writes it ("SQL", not "sql"), where it can be found there. */
function asWritten(raw, term) {
  const words = String(term ?? "").split(" ").filter(Boolean).map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
  if (!words.length) return term;
  const m = String(raw ?? "").match(new RegExp(`(?<![A-Za-z0-9])${words.join("[^A-Za-z0-9+#]+")}(?![A-Za-z0-9])`, "i"));
  return m ? m[0] : term;
}

/** The meaning a query shares with every wording of it, where one answer of the person's settles them all; null otherwise. */
export function meaningOf(query) {
  if (!query) return null;
  if (query.type === "years" && query.subject.kind === "total") return "years:total";
  if (query.type === "years" && query.subject.kind === "term") return `years:term:${stems(query.subject.term).join(" ")}`;
  if (query.type === "licence") return `licence:${query.key}`;
  return null;
}
const labelOf = (query) => (query?.type === "years" && query.subject.kind === "term" ? query.subject.label ?? query.subject.term : query?.type === "licence" ? query.label ?? query.name : "");

// ---------------------------------------------------------------------------
// The record against a query
// ---------------------------------------------------------------------------
const out = (answer, cls, evidence, rule, extra = {}) => ({ answer, class: answer === null ? "unknown" : cls, evidence: evidence ?? [], rule, blocks: false, ...extra });
const unknown = (rule, extra = {}) => ({ answer: null, class: "unknown", evidence: [], rule, blocks: false, ...extra });
const yrs = (months) => months / 12;

/** The interval of years the record puts a subject in: { lo, hi, class, evidence } (hi Infinity where nothing caps it). */
function yearsOf(kb, subject) {
  if (subject.kind === "judgment") return null;
  // The total: the person's own number, else their answers, else the jobs.
  const totalCap = () => {
    if (kb.years !== null) return { hi: kb.years, why: `Years of work experience on your profile: ${kb.years}` };
    const t = personYears(kb, "years:total");
    if (t && !t.clash && t.hi !== Infinity) return { hi: t.hi, why: t.evidence[0] };
    if (kb.history.complete) return { hi: yrs(kb.history.hiMonths), why: "your resume lists every employer (your statement), so its dates bound the total" };
    return { hi: Infinity, why: null };
  };
  if (subject.kind === "total") {
    if (kb.years !== null) {
      // The dated jobs on file show clearly more than the number the person
      // gave (more than a year over): only what both allow is answered.
      const jobs = yrs(kb.history.loMonths);
      if (kb.history.dated && jobs > kb.years + 1) return { lo: kb.years, hi: jobs, clash: true, class: "derived", evidence: [`Years of work experience on your profile: ${kb.years}`, `your dated jobs add up to at least ${Math.floor(jobs)}`, "these disagree: only what both allow is answered"] };
      return { lo: kb.years, hi: kb.years, exact: true, class: "verified", evidence: [`Years of work experience on your profile: ${kb.years}`] };
    }
    const t = personYears(kb, "years:total");
    if (t?.clash) return null;
    if (t) return { lo: t.lo, hi: t.hi, class: "verified", evidence: t.evidence };
    if (!kb.history.dated) return null;
    const ev = kb.employment.filter((e) => e.span).map((e) => e.evidence);
    return { lo: yrs(kb.history.loMonths), hi: kb.history.complete ? yrs(kb.history.hiMonths) : Infinity, class: "derived", evidence: [`${ev.length} dated job(s) on your ${kb.employment[0]?.source === "experience" ? "work history" : "resume"}, overlaps counted once`, ...ev.slice(0, 6), ...(kb.history.complete ? ["your statement that your resume lists every employer"] : [])] };
  }
  const meaning = `years:term:${stems(subject.term).join(" ")}`;
  const own = personYears(kb, meaning);
  if (own?.clash) return null;
  const cap = totalCap();
  if (own) return { lo: own.lo, hi: Math.min(own.hi, cap.hi), class: "verified", evidence: [...own.evidence, ...(cap.why && cap.hi < own.hi ? [cap.why] : [])] };
  const need = stems(subject.term);
  let lo = 0;
  let cls = "derived";
  const evidence = [];
  // The person's own resume writes a number for it.
  for (const s of kb.stated) {
    const have = stems(s.term);
    if (need.length === have.length && need.every((w) => have.includes(w)) && s.n > lo) {
      lo = s.n; cls = "verified"; evidence.unshift(`On your resume: "${s.line}"`);
    }
  }
  // Jobs whose title names it (never for a word a title carries loosely).
  if (!need.some((w) => TITLE_UNSAFE.has(w))) {
    const jobs = kb.employment.filter((e) => e.span && allIn(need, e.title));
    if (jobs.length) {
      const months = covered(jobs.map((e) => e.span.lo));
      if (yrs(months) > lo) { lo = yrs(months); cls = evidence.length ? cls : "derived"; }
      evidence.push(...jobs.map((e) => `Job title names it: ${e.evidence}`));
    }
  }
  if (!evidence.length && cap.hi === Infinity) return null;
  // The jobs say more than the total the person gave: two things on file
  // that cannot both be true, and neither answers.
  if (lo > cap.hi) return { lo: cap.hi, hi: lo, class: "derived", clash: true, evidence: [...evidence, cap.why, "these disagree: only what both allow is answered"] };
  return { lo, hi: cap.hi, class: lo > 0 ? cls : "derived", evidence: [...evidence, ...(cap.why && cap.hi !== Infinity ? [cap.why] : [])] };
}

function answerYears(kb, query, options) {
  const iv = yearsOf(kb, query.subject);
  const meaning = meaningOf(query);
  const ask = meaning ? { meaning, question: canonicalQuestion(meaning, labelOf(query)), kind: "number" } : null;
  if (query.subject.kind === "judgment") return unknown("a number of years only the person can weigh for this job", { ask: null });
  if (!iv) return unknown("nothing on file says how many years", { ask });

  const lines = realLines(options);
  if (query.op === "count") {
    // A list of ranges: the one line that holds the whole of what is known.
    if (lines.length >= 2) {
      const lo = Math.floor(iv.lo + 1e-9), hi = iv.hi === Infinity ? Infinity : Math.floor(iv.hi + 1e-9);
      const ranged = lines.map((o) => [o, rangeOf(o)]).filter(([, r]) => r);
      // Whole years against a closed end ("1-3 years" holds 3.5), the exact
      // value against an open one ("more than 10" holds 10.3, not 10.0).
      const holds = ranged.filter(([, r]) => (r.loOpen ? iv.lo > r.lo : lo >= r.lo) && (r.hiOpen ? iv.hi < r.hi : hi <= r.hi));
      if ((iv.exact && Number.isInteger(iv.lo)) || lo === hi) {
        // A number the person gave: on an edge, the line that starts there (options.mjs bucketOption).
        const at = holds.length === 2 ? holds.filter(([, r]) => r.lo === iv.lo) : holds;
        if (at.length === 1) return out(at[0][0], iv.class, iv.evidence, "years on file, in this list's ranges", { pick: at[0][0], ask });
      } else if (holds.length === 1) return out(holds[0][0], iv.class, iv.evidence, "every value the record allows is in this one range", { pick: holds[0][0], ask });
      return unknown("no one line of this list holds what the record says", { ask });
    }
    if (iv.exact) return out(String(iv.lo), iv.class, iv.evidence, "years on file");
    if (iv.hi !== Infinity && Math.floor(iv.lo + 1e-9) === Math.floor(iv.hi + 1e-9)) return out(String(Math.floor(iv.lo + 1e-9)), iv.class, iv.evidence, "whole years, the same at both ends of what the record allows");
    return unknown("the record gives a range of years, not one number", { ask });
  }
  const n = query.n;
  let v = null;
  if (query.op === "atleast") v = iv.lo >= n ? "Yes" : iv.hi < n ? "No" : null;
  else v = iv.lo > n ? "Yes" : iv.hi <= n ? "No" : null;
  if (!v) return unknown("the record neither reaches nor rules out the number asked", { ask });
  const cls = v === "No" && iv.class === "derived" ? "derived" : iv.class;
  // A list of ranges under a threshold ("Yes, 3-5 years" / "No").
  if (lines.length >= 2 && lines.some((o) => rangeOf(o) && readOption(o).polarity !== "no")) {
    const lo = Math.floor(iv.lo + 1e-9), hi = iv.hi === Infinity ? Infinity : Math.floor(iv.hi + 1e-9);
    const fits = lines.filter((o) => {
      const r = rangeOf(o);
      const pol = readOption(o).polarity;
      if (v === "No") return pol === "no" && (!r || r.hi <= n);
      return r && pol !== "no" && (r.loOpen ? iv.lo > r.lo : lo >= r.lo) && (r.hiOpen ? iv.hi < r.hi : hi <= r.hi);
    });
    if (fits.length === 1) return out(v, cls, iv.evidence, "the record against the number asked", { pick: fits[0], ask });
    return unknown("the record settles the threshold but no one line of this list says it", { ask, settled: v });
  }
  return out(v, cls, iv.evidence, "the record against the number asked", { ask });
}

function answerDegree(kb, query) {
  if (query.op === "inProgress") {
    const e = kb.education.find((x) => x.inProgress);
    if (e) return out("Yes", "derived", [`On your resume: ${e.line}`], "a degree under way on the resume");
    if (kb.own.text && kb.own.inProgress) return out("Yes", "verified", [`Highest education level on your profile: ${kb.own.text}`], "the education level on file is in progress");
    return unknown("nothing on file says whether a degree is under way");
  }
  const top = highestDegree(kb);
  if (query.op === "highest") {
    if (!top || (kb.own.inProgress && top.class === "verified")) return unknown("no finished level of education on file");
    // For a list only: a box is the profile's own words (apply.mjs fieldValue), never a level's name in place of them.
    return out(LEVEL_WORD[top.level], top.class, top.evidence, "the highest finished level on file", { level: top.level, optionsOnly: true });
  }
  const want = LEVELS.indexOf(query.level);
  if (query.judgment) return unknown("a degree in a related field is the employer's judgment to make");
  if (query.field) {
    const need = stems(query.field);
    const hit = kb.education.find((e) => e.finished && (LEVELS.indexOf(e.level) === want || (query.orHigher && LEVELS.indexOf(e.level) > want)) && allIn(need, `${e.field} ${e.line}`));
    if (hit) return out("Yes", "derived", [`On your resume: ${hit.line}`], "a finished degree at that level in that field on the resume");
    return unknown("no degree at that level in that field on the resume");
  }
  if (!top) return unknown("no level of education on file");
  const resumeTop = kb.education.filter((e) => e.finished).reduce((m, e) => Math.max(m, LEVELS.indexOf(e.level)), -1);
  // A finished degree on the resume counts as well as the level the person gave.
  const have = Math.max(LEVELS.indexOf(top.level), resumeTop);
  const by = resumeTop > LEVELS.indexOf(top.level) ? { class: "derived", evidence: [`On your resume: ${kb.education.find((e) => e.finished && LEVELS.indexOf(e.level) === resumeTop)?.line}`] } : top;
  if (query.level === "highschool") {
    // A diploma is not a GED: either only as "a diploma or GED", "or higher".
    if (!/\b(or|and)\b/.test(String(query.raw ?? "")) && !query.orHigher) return unknown("a diploma and a GED are two things, and either may be the one held");
  }
  const holds = have === want || (have > want && (query.orHigher || query.level === "bachelor" || query.level === "highschool"));
  if (holds) return out("Yes", by.class, by.evidence, "the highest level on file reaches the one asked");
  if (have > want) return unknown("a level above the one asked need not include it");
  if (top.class === "verified" && !query.orExperience && resumeTop < want && !kb.own.inProgress) return out("No", "verified", top.evidence, "the highest level on file is below the one asked");
  return unknown("the record does not show the level asked, and a resume may leave one out");
}

function answerLicence(kb, query) {
  const meaning = meaningOf(query);
  const ask = { meaning, question: canonicalQuestion(meaning, labelOf(query)), kind: "yesno" };
  const own = personFact(kb, meaning);
  if (own) return out(own.answer, "verified", own.evidence, "the person's own answer, for this licence", { ask });
  const need = query.key.split(" ").filter(Boolean);
  const hits = kb.certifications.filter((c) => allIn(need, c.name));
  const live = hits.find((c) => c.current === true);
  if (live) return out("Yes", "derived", [`On your resume: ${live.line} (expires ${live.expires}, still ahead)`], "a licence whose written expiry is still ahead");
  const gone = hits.find((c) => c.current === false);
  if (gone) return unknown("the resume shows it expired: only the person can say it was renewed", { ask, blocks: true, evidence: [`On your resume: ${gone.line}`] });
  // Not on the resume at all, and the person said it lists every licence,
  // registration and certification they hold (the answer path's statement,
  // answerpath.mjs licences_complete): not held. Never a driving licence,
  // which no resume is expected to list.
  if (!hits.length && kb.statements?.licences_complete === "Yes" && !/\b(driv\w*|cdl|vehicle|motor)\b/.test(query.key) && need.length > 0 && !need.some((w) => ` ${questionKey(kb.resume)} `.includes(` ${w}`))) {
    return out("No", "derived", ["Your statement that your resume lists every licence and certification you hold; it names none like this"], "a licence the resume does not name, which the person said lists every one", { ask });
  }
  return unknown(hits.length ? "the resume names it without an expiry: whether it is current is the person's to say" : "nothing on file names it", { ask });
}

function answerStart(kb, query) {
  const raw = String(kb.profile.earliest_start ?? "").trim();
  if (!raw) return unknown("no start on file");
  const t = raw.toLowerCase();
  const DAY = 86_400_000;
  const NUM = { a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, eight: 8 };
  let rel = null, abs = null;
  const r = t.match(/^(\d{1,2}|a|an|one|two|three|four|five|six|eight)\s*-?\s*(day|week|month)s?( notice)?$/);
  if (r) rel = (Number(r[1]) || NUM[r[1]] || 0) * (r[2] === "day" ? 1 : r[2] === "week" ? 7 : 30);
  else if (/^(immediate(ly)?|asap|right away|now|any ?time)$/.test(t)) rel = 0;
  else {
    const d = /^\d{4}-\d{1,2}-\d{1,2}$/.test(raw) || /^\d{1,2}\/\d{1,2}\/\d{4}$/.test(raw) || /^[a-z]+ \d{1,2},? \d{4}$/i.test(raw) ? dateIn(raw) ?? new Date(raw) : null;
    if (d && !Number.isNaN(d.getTime())) abs = d;
  }
  if (rel === null && !abs) return unknown("the start on file is not one that can be counted");
  const ev = [`When you could start, on your profile: ${raw}`];
  const now = kb.now.getTime();
  if (query.op === "within") {
    if (rel !== null) return out(rel <= query.days ? "Yes" : "No", "derived", ev, "the notice the person needs against the time asked");
    return abs.getTime() <= now + query.days * DAY ? out("Yes", "derived", ev, "the date the person can start is inside the time asked") : unknown("an offer's date decides it");
  }
  const by = query.date.getTime();
  const start = rel !== null ? now + rel * DAY : abs.getTime();
  return out(start <= by ? "Yes" : "No", "derived", ev, "the earliest start against the date asked");
}

// ---------------------------------------------------------------------------
// Questions of two conditions, one at a time
// ---------------------------------------------------------------------------
/**
 * The parts of a question that sets two conditions this module or the
 * screening rules can each read ("a bachelor's degree and at least 3 years
 * of experience"), joined by "and" or by "or"; null for a question of one.
 */
function splitConditions(question, company) {
  const k = questionKey(question, company);
  const lead = k.match(LEAD)?.[0] ?? "";
  for (const op of ["and", "or"]) {
    const parts = k.split(new RegExp(`(?:,? ${op} | ?, ?)(?=(?:have |are |can |do |will |hold |possess |a |an |at least |minimum |more than |\\d|valid |current |the ability|the legal|willing|able|authorized|eligible|18|over|bachelors?|masters?|associates?))`)).map((s) => s.trim()).filter(Boolean);
    if (parts.length < 2 || parts.length > 4) continue;
    const queries = parts.map((s, i) => {
      const text = i === 0 || LEAD.test(s) ? s : `${lead} ${s}`.trim();
      return { text, query: queryOf(text, "") };
    });
    // Each part is one condition (a degree level alone, "a bachelor's or master's", is one question of its own).
    if (queries.some((q) => q.query && q.query.type !== "never")) return { op, parts: queries };
  }
  return null;
}

function answerCompound(kb, question, ctx) {
  const k = questionKey(question, ctx.company ?? "");
  const split = splitConditions(question, ctx.company ?? "");
  const screeningParts = split ? null : conditionsOf(k);
  if (!split && !screeningParts) return null;
  const op = split?.op ?? "and";
  const parts = split ? split.parts : screeningParts.map((t) => ({ text: t, query: queryOf(t, "") }));
  const said = parts.map(({ text, query }) => {
    // A condition this module reads (never a number of years only the person can weigh).
    if (query && query.type !== "never" && !(query.type === "years" && query.subject.kind === "judgment")) {
      const r = single(kb, text, query, [], ctx);
      return { answer: r.answer, against: false, evidence: r.evidence, cls: r.class, read: true };
    }
    // A condition the screening rules read (age, work rights, sponsorship...).
    const s = conditionAnswer(text, { ...kb.profile, statements: kb.statements }, question);
    return { answer: s.answer, against: s.against, evidence: s.answer ? ["the record, for this condition (screening rules)"] : [], cls: s.answer ? "verified" : "unknown", read: Boolean(s.answer) || s.against || CONDITION_READ.test(text) };
  });
  // A part nothing here reads: the question is the other rules' (a split of
  // this module's own), or the person's (two conditions the screening rules found).
  if (said.some((s) => !s.read)) return split ? null : { compound: true, ...unknown("two questions in one, not every condition read") };
  if (said.some((s) => s.against)) return { compound: true, ...unknown("a condition asked the other way round, which one Yes or No cannot carry") };
  const ev = said.flatMap((s) => s.evidence);
  const cls = said.some((s) => s.cls === "derived") ? "derived" : "verified";
  if (op === "and") {
    if (said.every((s) => s.answer === "Yes")) return { compound: true, ...out("Yes", cls, ev, "every condition met on the record") };
    if (said.some((s) => s.answer === "No")) return { compound: true, ...out("No", said.find((s) => s.answer === "No").cls, said.filter((s) => s.answer === "No").flatMap((s) => s.evidence), "one condition is not met on the record") };
  } else {
    if (said.some((s) => s.answer === "Yes")) return { compound: true, ...out("Yes", said.find((s) => s.answer === "Yes").cls, said.filter((s) => s.answer === "Yes").flatMap((s) => s.evidence), "one of the conditions met on the record") };
    if (said.every((s) => s.answer === "No")) return { compound: true, ...out("No", cls, ev, "no condition met on the record") };
  }
  // Two conditions this module found, and the record does not settle: no
  // later rule may answer it from one of them (the screening rules' own
  // compounds are already held so, screening.mjs).
  return { compound: true, ...unknown("two questions in one, not settled condition by condition", { blocks: Boolean(split) }) };
}
// Conditions the screening rules weigh (screening.mjs conditionAnswer): a part naming one is read, even where the record says nothing of it.
const CONDITION_READ = /\b(1[4-9]|2[0-5])\b.*\b(older|over|age|years? old)\b|\bage\b|\bauthori[sz]ed\b|\beligible\b|\bright to work\b|\bsponsor|\bvisa\b|\bcitizen|\bbackground (check|screen)|\bdrug (test|screen)/;

function single(kb, question, query, options, ctx) {
  if (query.type === "years") return answerYears(kb, query, options);
  if (query.type === "degree") return answerDegree(kb, { ...query, raw: questionKey(question) });
  if (query.type === "licence") return answerLicence(kb, query);
  if (query.type === "start") return answerStart(kb, query);
  if (query.type === "employed") {
    const cur = kb.employment.filter((e) => e.current);
    return cur.length ? out("Yes", "derived", cur.map((e) => `A job running to now: ${e.evidence}`), "a job on the record runs to now") : unknown("no job on file runs to now; that says no only where the person said the record is complete");
  }
  return unknown("not a question about the record");
}

// ---------------------------------------------------------------------------
// Three questions that were answered for everybody, now from the record:
// the posting's minimum qualifications, pay, voluntary self-identification
// (requirements.mjs, pay.mjs, selfid.mjs; docs/DEFAULTS.md). Asked only
// where the caller says so (context.intel): a caller that does not is
// answered as before.
// ---------------------------------------------------------------------------
/** The person's one answer to these very words (read with the employer asking), or null. */
function saidTo(kb, question, company = "") {
  const key = questionKey(question, company);
  if (!key) return null;
  const vals = [...new Set(kb.person.filter((a) => questionKey(String(a.question || a.q_key || ""), company) === key).map((a) => String(a.answer).trim()))];
  return vals.length === 1 ? vals[0] : null;
}
const FACT_ASK = {
  over_18: "Are you 18 or older?",
  work_authorized: "Are you authorized to work in the United States?",
  needs_sponsorship: "Will you need visa sponsorship to work?",
  can_background_check: "Can you pass a background check?",
  citizenship: "Citizenship",
};
const ynOf = (v) => (/^(y|true)/i.test(String(v ?? "").trim()) ? "Yes" : /^(n|false)/i.test(String(v ?? "").trim()) ? "No" : null);

/**
 * One requirement of a posting (requirements.mjs readRequirement) against
 * the record: { answer: "Yes" | "No" | null, class, evidence, ask } where
 * `ask` is the one question whose answer of the person's would settle it
 * for this and every later posting ({ question, kind }), or null where
 * only the person can weigh it for this posting.
 */
export function weighRequirement(kb, req, ctx = {}) {
  const none = (ask = null, evidence = []) => ({ answer: null, class: "unknown", evidence, ask });
  const company = String(ctx.company ?? "");
  if (!req) return none();
  if (req.kind === "any") {
    const each = req.of.map((r) => weighRequirement(kb, r, ctx));
    const yes = each.find((w) => w.answer === "Yes");
    if (yes) return { ...yes, ask: null };
    if (each.every((w) => w.answer === "No")) return { answer: "No", class: each.some((w) => w.class === "derived") ? "derived" : "verified", evidence: each.flatMap((w) => w.evidence), ask: null };
    return none();
  }
  if (req.kind === "years") {
    const subject = yearsSubject(req.before, req.after);
    if (subject.kind === "judgment") return none();
    if (subject.kind === "term") subject.label = subject.term;
    const r = answerYears(kb, { type: "years", op: req.op, n: req.n, subject }, []);
    return r.answer === null ? none(r.ask ?? null, r.evidence) : { answer: r.answer, class: r.class, evidence: r.evidence, ask: null };
  }
  if (req.kind === "degree") {
    const want = LEVELS.indexOf(req.level);
    const exact = req.field && !req.judgment;
    const meaning = `degree:${req.level}${exact ? `:${stems(req.field).join(" ")}` : ""}`;
    const question = canonicalQuestion(meaning, exact ? req.field : "");
    const ask = question && !req.judgment && !req.orExperience ? { meaning, question, kind: "yesno" } : null;
    // Their own answer to that very question, where they gave it.
    const own = question && !req.judgment ? ynOf(saidTo(kb, question)) : null;
    if (own === "Yes") return { answer: "Yes", class: "verified", evidence: [`Your answer to "${question.replace(/^about you:\s*/i, "")}": Yes`], ask: null };
    if (own === "No" && !req.orExperience) return { answer: "No", class: "verified", evidence: [`Your answer to "${question.replace(/^about you:\s*/i, "")}": No`], ask: null };
    // A degree in a named field: a finished one on the resume whose own line names it.
    if (req.field) {
      const r = answerDegree(kb, { type: "degree", op: "has", level: req.level, orHigher: true, orExperience: req.orExperience, field: req.field, raw: "" });
      if (r.answer === "Yes") return { answer: "Yes", class: r.class, evidence: r.evidence, ask: null };
    }
    // The level, whatever the field: below it on the person's own word is unmet whatever the field.
    const top = highestDegree(kb);
    const resumeTop = kb.education.filter((e) => e.finished).reduce((m, e) => Math.max(m, LEVELS.indexOf(e.level)), -1);
    const have = Math.max(top ? LEVELS.indexOf(top.level) : -1, resumeTop);
    if (have >= want && want >= 0) {
      if (req.field || req.judgment) return none(ask); // the level is held; the field is not shown, or is the employer's to judge
      // "A high school diploma" alone, and a GED on file: two things, and either may be the one held.
      if (req.level === "highschool" && !req.alt && have === want && /\bged\b/i.test(String(kb.own.text ?? "")) && !/diploma/i.test(String(kb.own.text ?? ""))) return none();
      const by = top && LEVELS.indexOf(top.level) >= want ? top : { class: "derived", evidence: [`On your resume: ${kb.education.find((e) => e.finished && LEVELS.indexOf(e.level) === resumeTop)?.line}`] };
      return { answer: "Yes", class: by.class, evidence: by.evidence, ask: null };
    }
    if (top && top.class === "verified" && !kb.own.inProgress && !req.orExperience && resumeTop < want) return { answer: "No", class: "verified", evidence: top.evidence, ask: null };
    return none(ask);
  }
  if (req.kind === "licence") {
    const name = /\bdrivers?\b/.test(req.name) ? "driver's" : asWritten(req.raw, req.name);
    const label = /\b(license|licence|certification|certificate)\b/i.test(name) ? name : `${name} ${req.noun}`;
    const query = { type: "licence", name: req.name, key: stems(req.name).join(" "), label };
    const r = answerLicence(kb, query);
    return r.answer === null ? none(r.ask ?? null, r.evidence) : { answer: r.answer, class: r.class, evidence: r.evidence, ask: null };
  }
  if (req.kind === "age") {
    const question = req.n === 18 ? FACT_ASK.over_18 : `Are you at least ${req.n} years of age?`;
    const v = ageAnswer(`at least ${req.n} years of age`, kb.profile, kb.now) ?? ynOf(saidTo(kb, question, company));
    if (v) return { answer: v, class: kb.age !== null ? "derived" : "verified", evidence: [kb.age !== null ? "worked out from your date of birth (never typed into a form)" : "your own answer about your age"], ask: null };
    return none({ question, kind: "yesno" });
  }
  if (req.kind === "condition") {
    const p = { ...kb.profile, statements: kb.statements };
    const ev = (what) => [`${what}, on your profile`];
    if (req.topic === "work_authorized" || req.topic === "work_no_sponsorship") {
      if (!aboutUS(req.text, p)) return none();
      const auth = ynOf(p.work_authorized);
      if (auth === "No") return { answer: "No", class: "verified", evidence: ev("Work authorization"), ask: null };
      if (auth === null) return none({ question: FACT_ASK.work_authorized, kind: "yesno" });
      if (req.topic === "work_authorized") return { answer: "Yes", class: "verified", evidence: ev("Work authorization"), ask: null };
      const free = ynOf(sponsorshipAnswer(req.text, p));
      if (free === null) return none({ question: FACT_ASK.needs_sponsorship, kind: "yesno" });
      return { answer: free, class: "verified", evidence: ev("Work authorization and sponsorship"), ask: null };
    }
    if (req.topic === "citizenship") {
      const r = conditionAnswer("us citizen", p, "us citizen");
      return r.answer ? { answer: r.answer, class: "verified", evidence: ev("Citizenship"), ask: null } : none({ question: FACT_ASK.citizenship, kind: "choice" });
    }
    if (req.topic === "can_background_check") {
      const v = ynOf(p.can_background_check);
      return v ? { answer: v, class: "verified", evidence: ev("Background check"), ask: null } : none({ question: FACT_ASK.can_background_check, kind: "yesno" });
    }
  }
  return none();
}

/** The question about one posting's pay, where neither a stated figure nor the person's floor settles it. */
function payPostingQuestion(posting = {}) {
  // The words of postingQuestion (requirements.mjs), about what the role pays.
  return postingQuestion(posting).replace(/^Do you meet the minimum qualifications for /, "Would you accept what ").replace(/\?$/, " pays?");
}

/**
 * "Do you meet the minimum qualifications?" for the posting in hand
 * (context.posting: its description, title, employer), from the record.
 * { answer, class, evidence, rule, asks, skip, read }.
 */
export function weighQualifications(kb, ctx = {}, lines = []) {
  const posting = ctx.posting ?? null;
  const company = String(ctx.company ?? posting?.company ?? "");
  if (!posting) return { answer: null, class: "unknown", evidence: [], rule: "no posting in hand to read the requirements of", asks: [], skip: null, read: null };
  const read = readRequirements(posting.description ?? "");
  const perPosting = postingQuestion(posting);
  // Their own answer about this posting given as one of this list's own lines ("I meet all of the minimum qualifications").
  {
    const mine = saidTo(kb, perPosting, company);
    const line = mine !== null && ynOf(mine) === null ? (lines ?? []).find((o) => questionKey(o) === questionKey(mine)) : null;
    if (line) return { answer: line, pick: line, class: "employer-specific", evidence: ["your own answer about this posting"], rule: "the person's own answer about this posting, in this list's words", asks: [], skip: null, read: { found: read.found, requirements: read.requirements.length, unread: read.unread.length, uncertain: Boolean(read.uncertain) } };
  }
  // A posting outside the United States: the profile's work rights are not about its country (screening.mjs aboutUS).
  const abroad = kb.profile.posting_country ?? postingCountry(posting.location) ?? null;
  const here = abroad && !kb.profile.posting_country ? { ...kb, profile: { ...kb.profile, posting_country: abroad } } : kb;
  const sum = addUp(read, (r) => weighRequirement(here, r, { ...ctx, company }), ynOf(saidTo(kb, perPosting, company)));
  const asks = sum.answer !== null ? [] : sum.perPosting ? [{ question: perPosting, kind: "yesno", perPosting: true }] : sum.asks;
  const skip = sum.answer === "No"
    ? { reason: sum.unmet?.by === "person" ? "you said you do not meet this posting's minimum qualifications" : `your record does not meet a minimum requirement this posting states: ${String(sum.unmet?.line ?? "").slice(0, 120)}` }
    : null;
  return { answer: sum.answer, class: sum.class, evidence: sum.evidence, rule: sum.rule, asks, skip, read: { found: read.found, requirements: read.requirements.length, unread: read.unread.length, uncertain: Boolean(read.uncertain) } };
}

/**
 * One of the three questions, from the record: null for any other
 * question. { kind, answer, class, evidence, rule, asks, skip, hold, pick,
 * defer }: `asks` are what a form that will not go without the answer
 * waits on (each { question, kind, options?, perPosting? }); `skip` says a
 * verified No that should stop the application before it is sent; `hold`
 * that the person asked to be asked each time.
 */
function intelAnswer(kb, q, lines, ctx) {
  const company = String(ctx.company ?? "");
  const posting = ctx.posting ?? null;
  if (asksQualifications(q)) {
    const w = weighQualifications(kb, ctx, lines);
    const each = posting ? { question: postingQuestion(posting), kind: lines.length >= 2 ? "choice" : "yesno", options: lines, perPosting: true } : null;
    const whole = { kind: "qualifications", answer: w.answer, pick: w.pick ?? null, class: w.class, evidence: w.evidence, rule: w.rule, asks: w.asks, skip: w.skip, hold: false, read: w.read, each };
    if (w.pick) return whole;
    // A requirement the question itself names ("... including a valid driver's
    // license", "(18 or older, a high school diploma)") is the question's
    // own, whatever the posting lists: the person's.
    const aside = [...q.matchAll(/\(([^)]{4,})\)|[:—–]\s+([^?]{6,})/g)].map((m) => m[1] ?? m[2] ?? "").join(" ");
    if (/\b(including|such as|which includes?|namely|specifically)\b/i.test(q) || (aside && CONDITION.test(questionKey(aside)))) return { ...whole, answer: null, class: "unknown", evidence: [], rule: "the question names a requirement of its own", skip: null, asks: w.answer === null ? w.asks : [] };
    return withOtherClauses(kb, q, company, whole, asksQualifications);
  }
  if (asksPayAcceptable(q)) {
    // Pay and something else in one ("$18 an hour on the overnight shift: is this acceptable?"): the person's, as written.
    if (PAY_AND_MORE.test(q)) return { kind: "pay", answer: null, class: "unknown", evidence: [], rule: "pay and another condition in one question", asks: [], skip: null, hold: false };
    const each = posting ? { question: payPostingQuestion(posting), kind: lines.length >= 2 ? "choice" : "yesno", options: lines, perPosting: true } : null;
    // Their own answer about this posting's pay stands first: a yes or a no, or one of this list's own lines.
    const about = each ? saidTo(kb, each.question, company) : null;
    if (about !== null) {
      const yn = ynOf(about);
      const line = yn === null ? lines.find((o) => questionKey(o) === questionKey(about)) : null;
      if (yn || line) return { kind: "pay", answer: yn ?? line, pick: line ?? null, class: "employer-specific", evidence: ["your own answer about this posting's pay"], rule: "the person's own answer about this posting", asks: [], skip: yn === "No" ? { reason: "you said you would not accept what this posting pays" } : null, hold: false, each };
    }
    // Their own answer to these very words, where the words state the pay.
    const stated = payInQuestion(q);
    const mine = stated ? ynOf(saidTo(kb, q, company)) : null;
    if (mine) return { kind: "pay", answer: mine, class: "verified", evidence: ["your own answer to this question"], rule: "the person's own answer", asks: [], skip: null, hold: false, each };
    const r = payAcceptable(q, { profile: kb.profile, search: kb.search, posting, own: saidTo(kb, PAY_FLOOR_QUESTION) });
    const asks = r.answer !== null ? [] : r.ask ? [r.ask] : !stated && each ? [{ ...each, kind: "yesno", options: [] }] : [];
    const skip = r.answer === "No" ? { reason: "the pay stated is below the least you said you would accept" } : null;
    return withOtherClauses(kb, q, company, { kind: "pay", answer: r.answer, class: r.class, evidence: r.evidence, rule: r.rule, asks, skip, hold: false, each }, asksPayAcceptable);
  }
  if (asksDesiredPay(q)) {
    const mine = saidTo(kb, q, company);
    if (mine !== null) return null; // their own answer to these words stands (the caller's own rule)
    const r = payDesired(q, { profile: kb.profile, search: kb.search, own: saidTo(kb, PAY_FLOOR_QUESTION), posting });
    return { kind: "pay", answer: r.answer, class: r.class, evidence: r.evidence, rule: r.rule, asks: [], skip: null, hold: false };
  }
  const cat = selfIdCategory(q);
  if (cat) {
    const prefs = ctx.selfid ?? {};
    const each = posting ? saidTo(kb, selfIdPostingQuestion(cat, posting), company) : null;
    // No standing choice: their own answer to these very words stands (the caller's own rule).
    if (each === null && !prefs?.[cat]?.choice && saidTo(kb, q, company) !== null) return null;
    const s = selfIdSay(q, lines, { prefs, posting, own: each });
    if (!s) return null;
    const mineHere = posting ? { question: selfIdPostingQuestion(cat, posting), kind: lines.length >= 2 ? "choice" : "text", options: lines, perPosting: true } : null;
    if (s.say === "wait") return { kind: "selfid", category: cat, answer: null, class: "unknown", evidence: [], rule: s.rule, asks: posting || !s.perPosting ? [s.ask] : [], skip: null, hold: Boolean(s.always), each: mineHere };
    return {
      kind: "selfid", category: cat, answer: s.value, pick: s.pick, class: s.perPosting ? "employer-specific" : "verified", each: mineHere,
      evidence: [s.say === "decline" ? "your standing choice: decline to answer" : s.perPosting ? "your own answer for this application" : "the self-identification you gave"],
      rule: s.rule, skip: null, hold: false,
      // Their own words, and no line of this list says them: this application's own question.
      asks: s.say === "own" && lines.length && !s.pick && posting ? [{ question: selfIdPostingQuestion(cat, posting), kind: "choice", options: lines, perPosting: true }] : [],
    };
  }
  return null;
}

// Something else a pay question may ask in the same breath: a shift, a place, a schedule.
const PAY_AND_MORE = /\b(shifts?|schedule|overnight|weekends?|nights?|evenings?|holidays?|hours (per|a|each) week|location|commut\w*|travel|relocat\w*|on-?site|in-?person|hybrid|part[- ]time|full[- ]time)\b/i;
const SECOND_CLAUSE = /\b(?:and|as well as|plus|along with|in addition)\b(?= (?:are|do|does|did|have|has|can|could|will|would|is) you\b| (?:able|willing|available|authorized|eligible|at least|over|a valid|a current|1[4-9]|2[0-5])\b)/;

/**
 * One of these questions asked together with another ("Do you meet the
 * minimum qualifications and are you at least 18?"): each part weighed on
 * its own. No where this part is a verified No; Yes only where this part
 * is Yes and the record says yes to every other part (screening.mjs
 * conditionAnswer); otherwise the person's, as written. A question of one
 * part is returned as it came.
 */
function withOtherClauses(kb, q, company, whole, isMine) {
  const k = questionKey(q, company);
  const parts = conditionsOf(k) ?? (SECOND_CLAUSE.test(k) ? k.split(SECOND_CLAUSE).map((x) => x.trim()).filter(Boolean) : null);
  if (!parts || parts.length < 2) return whole;
  const others = parts.filter((x) => !isMine(x));
  if (!others.length || others.length === parts.length) return { ...whole, answer: null, class: "unknown", evidence: [], rule: "two questions in one, not every part read", asks: [], skip: null };
  const p = { ...kb.profile, statements: kb.statements };
  const said = others.map((part) => conditionAnswer(part, p, q));
  const two = (rule) => ({ ...whole, answer: null, class: "unknown", evidence: [], rule, asks: [], skip: null });
  if (/\bor\b/.test(k.replace(/\b(1[4-9]|2[0-5])( years?)?( old| of age)? or (older|over|above|up)\b/g, " ").replace(/\bnow or in the future\b/g, " ").replace(/\bdiploma or ged\b/g, " "))) return two("two questions joined by or: the person's, as written");
  if (said.some((x) => x.against)) return two("a part asked the other way round, which one Yes or No cannot carry");
  if (whole.answer === "No") return whole;
  if (said.some((x) => x.answer === "No")) return { ...whole, answer: "No", class: "verified", evidence: ["one part of the question is a No on your record"], rule: "one part of two is not met on the record", asks: [], skip: null };
  if (whole.answer === "Yes" && said.every((x) => x.answer === "Yes")) return { ...whole, rule: `${whole.rule}; and every other part of the question from the record` };
  return two("two questions in one, not settled part by part");
}

/** Which of the three questions this is ("qualifications", "pay", "selfid"), or null: for a caller that only counts. */
export function intelKind(question) {
  const q = String(question ?? "");
  return asksQualifications(q) ? "qualifications" : asksPayAcceptable(q) || asksDesiredPay(q) ? "pay" : selfIdCategory(q) ? "selfid" : null;
}

// ---------------------------------------------------------------------------
// The one entry point
// ---------------------------------------------------------------------------
const CACHE = new Map();
/** The fact base for a context: given (context.knowledge), or built once for the same record. */
export function knowledgeFor(ctx = {}) {
  if (ctx.knowledge) return ctx.knowledge;
  const p = ctx.profile ?? {};
  const now = ctx.now ? new Date(ctx.now) : new Date();
  const key = JSON.stringify([p.resume_text?.length ?? 0, p.resume_text?.slice(0, 80) ?? "", p.years_experience, p.education_level, p.earliest_start, p.date_of_birth ? 1 : 0, p.statements ?? ctx.statements ?? null, (ctx.roles ?? []).length, (ctx.answers ?? []).length, ctx.answersVersion ?? 0, now.toISOString().slice(0, 10), p.salary_expectation ?? null, ctx.search?.salary_floor ?? null, p.work_authorized ?? null, p.needs_sponsorship ?? null, p.over_18 ?? null, p.can_background_check ?? null, p.citizenship ?? null]);
  const hit = CACHE.get(key);
  if (hit && hit.profile === p) return hit.kb;
  const kb = buildKnowledge({ profile: p, roles: ctx.roles ?? [], answers: ctx.answers ?? [], statements: ctx.statements ?? null, search: ctx.search ?? null, now });
  if (CACHE.size > 32) CACHE.clear();
  CACHE.set(key, { profile: p, kb });
  return kb;
}

const realLines = (options) => (options ?? []).map((o) => String(o?.text ?? o ?? "").trim()).filter((o) => o && !/^(-+ ?)?((please )?(select|choose)( 1| one| an option| an answer)?|none selected)( -+)?$/.test(questionKey(o)));

/**
 * What the record says to a question, with the employer's own options where
 * there are any:
 *   question  as the form writes it;
 *   options   the employer's lines ([] for a box or a plain yes or no);
 *   context   { profile, roles, answers, statements, search, company, posting, now } or { knowledge }.
 * Returns { answer, pick, class, evidence, query, meaning, ask, blocks, rule }.
 * `pick` is the line of `options` to choose (null where none fits or none
 * was given); `answer` the value for a box or a plain Yes or No.
 */
export function knowledgeAnswer(question, options = [], context = {}) {
  const q = String(question ?? "");
  const company = String(context.company ?? context.posting?.company ?? context.profile?.posting_company ?? "");
  const ctx = { ...context, company };
  const kb = knowledgeFor(ctx);
  const lines = realLines(options);
  const done = (r, query = null) => {
    const meaning = r.ask?.meaning ?? meaningOf(query);
    let pick = r.pick ?? null;
    if (!pick && r.level && lines.length) {
      const hits = lines.map((o) => readOption(o, q)).filter((x) => x.degree === r.level && !x.inProgress);
      pick = hits.length === 1 ? hits[0].text : null;
    }
    if (!pick && r.answer !== null && lines.length) pick = fitAnswer(r.answer, lines, q) ?? null;
    // An answer with options and no line for it is no answer to this list.
    if (r.optionsOnly && !lines.length) return { ...unknown("a level's name is for a list; a box takes the profile's own words", { blocks: false }), query, meaning, ask: null, pick: null, settled: r.answer, evidence: r.evidence };
    if (lines.length && !pick && r.answer !== null) return { ...unknown("the record answers it, but no line of this list says so", { blocks: false }), query, meaning, ask: r.ask ?? null, pick: null, settled: r.answer, evidence: r.evidence };
    return { answer: r.answer, pick, class: r.class, evidence: r.evidence ?? [], query, meaning, ask: r.answer === null ? r.ask ?? null : null, blocks: Boolean(r.blocks), rule: r.rule };
  };
  if (!q.trim()) return done(unknown("no question"));
  const key = questionKey(q, company);

  // The posting's minimum qualifications, pay, voluntary self-identification:
  // from the record and the person's standing choices, where the caller asks
  // for that (context.intel); never from a default, and never from an answer
  // given about another posting.
  if (ctx.intel) {
    const it = intelAnswer(kb, q, lines, ctx);
    if (it) {
      let pick = it.pick ?? null;
      if (!pick && it.answer !== null && lines.length) pick = fitAnswer(it.answer, lines, q) ?? null;
      const settled = it.answer;
      // A list with no line for the answer: nothing is chosen from it, and the
      // person is asked about this posting with the list's own lines. Their own
      // self-identification is still theirs for the caller's own matching.
      const noLine = lines.length > 0 && !pick && it.answer !== null;
      const answer = noLine && it.kind !== "selfid" ? null : it.answer;
      const asks = noLine && it.kind !== "selfid" && it.each ? [it.each] : it.asks ?? [];
      const r = {
        answer, pick, class: answer === null ? "unknown" : it.class, evidence: it.evidence ?? [], query: { type: it.kind, category: it.category ?? null }, meaning: asks[0]?.meaning ?? null,
        ask: answer === null ? asks[0] ?? null : null, asks, blocks: answer === null, rule: noLine && it.kind !== "selfid" ? `${it.rule}; no line of this list says it` : it.rule,
        intel: it.kind, skip: noLine ? null : it.skip ?? null, hold: Boolean(it.hold), settled, read: it.read ?? null,
        // This posting's (or this application's) own question: what the person is asked where the form would not take what the record says.
        each: it.each ?? null,
      };
      try { ctx.seen?.(q, lines, r); } catch { /* a caller's note must not change the answer */ }
      return r;
    }
  }

  // The person's own answer to these very words stands: nothing here speaks over it.
  const mine = kb.person.filter((a) => questionKey(String(a.question || a.q_key || ""), company) === key);
  if (mine.length) {
    const vals = [...new Set(mine.map((a) => String(a.answer).trim()))];
    if (vals.length === 1) {
      const cls = aboutEmployer(q, company) ? "employer-specific" : "verified";
      const r = done(out(vals[0], cls, ["your own answer to this question"], "the person's own answer"), queryOf(q, company));
      return { ...r, defer: true };
    }
  }
  // Living within so many miles of a place, or working at a place inside
  // the person's own search area: by arithmetic from their home on file
  // (placeq.mjs), where it can; otherwise as before.
  try {
    const placed = placeAnswer(q, { profile: ctx.profile ?? {}, posting: ctx.posting ?? null, search: ctx.search ?? null });
    if (placed) return done(out(placed.answer, "derived", placed.evidence, placed.rule), null);
  } catch { /* as before */ }
  // About this employer: only the person's answer for this employer, never another's.
  if (aboutEmployer(q, company)) return done(unknown("about this employer: only the person's answer for it"));

  const query = queryOf(q, company);
  if (query?.type === "never") return done(unknown("never answered from the record (a date of birth or a social security number is never typed)"), query);
  const two = answerCompound(kb, q, ctx);
  if (two) return done(two, null);
  if (!query) {
    const inferred = competencyAnswer(kb, q, lines);
    if (inferred) return done(inferred, null);
    return done(unknown("not a question about the record"));
  }
  return done(single(kb, q, query, lines, ctx), query);
}

/**
 * Whether the record speaks against answering a question from anything
 * weaker than the person (a licence the resume shows expired; two
 * conditions in one that it reads and cannot settle): the applier's later
 * rules (lastResort, defaultYesNo) then leave it to the person.
 */
export function knowledgeBlocks(question, context = {}) {
  try {
    const r = knowledgeAnswer(question, [], context);
    return r.answer === null && r.blocks === true;
  } catch {
    return false;
  }
}

/**
 * chooseByMeaning (options.mjs) with the record's knowledge first, where it
 * is strictly better: the person's own answer to the question still comes
 * first; then a line the record settles here; then everything as before.
 * `know` is the knowledgeAnswer context.
 */
export function chooseKnown(args) {
  const { question, options, know = null, wantFrom = null } = args ?? {};
  if (wantFrom === "confirmed") {
    const own = chooseByMeaning(args);
    if (own.route === "saved") return own;
  }
  if (know) {
    let k = null;
    try {
      k = knowledgeAnswer(question, options, { ...know, posting: args.posting ?? know.posting, company: args.posting?.company ?? know.company });
    } catch {
      k = null;
    }
    if (k && !k.defer && k.pick && (k.class === "verified" || k.class === "derived" || k.class === "employer-specific")) return { pick: k.pick, route: "deterministic", rule: `the record (${k.class}): ${k.rule}`, knowledge: k };
    if (k && k.blocks && !k.pick) return { pick: null, route: "person", rule: `the record: ${k.rule}`, knowledge: k };
    // Years of one kind of work, or a licence held now, that the record does
    // not settle: a number or a fact only the person has, asked of them once
    // (never a model's reading of a resume line into a duration).
    if (k && !k.pick && k.answer === null && k.ask && /^(years:term:|licence:)/.test(k.ask.meaning ?? "")) return { pick: null, route: "person", rule: `the record: ${k.rule}`, knowledge: k };
  }
  return chooseByMeaning(args);
}

// ---------------------------------------------------------------------------
// The person's own summary
// ---------------------------------------------------------------------------
/**
 * What the record knows about the person, for them: each item verified
 * (they said it), derived (with what it rests on) or unknown, and the few
 * missing items worth one answer each. `asked`: questions forms asked that
 * nothing settled (their wordings), to tell which unknowns are worth asking.
 * No date of birth, no number from a government ID, nothing of another person.
 */
export function knowledgeSummary(kb, asked = []) {
  const verified = [], derived = [], unknownItems = [], missing = [];
  const put = (cls, item) => (cls === "verified" ? verified : cls === "derived" ? derived : unknownItems).push(item);
  const p = kb.profile ?? {};

  // Experience.
  const total = yearsOf(kb, { kind: "total" });
  if (total?.clash) unknownItems.push({ id: "years:conflict", label: "Years of work experience in total", why: `your profile says ${kb.years}, and your dated jobs add up to at least ${Math.floor(total.hi)}: please check the number on your profile` });
  else if (total) put(total.class, { id: "years:total", label: "Years of work experience in total", value: total.exact ? String(total.lo) : total.hi === Infinity ? `at least ${Math.floor(total.lo)}` : Math.floor(total.lo) === Math.floor(total.hi) ? String(Math.floor(total.lo)) : `${Math.floor(total.lo)}–${Math.floor(total.hi)}`, evidence: total.evidence.slice(0, 8) });
  else unknownItems.push({ id: "years:total", label: "Years of work experience in total", why: "no number on your profile and no dated jobs to count" });
  if (kb.history.roles) {
    const cur = kb.employment.filter((e) => e.current);
    if (cur.length) derived.push({ id: "employed:now", label: "Currently employed", value: "Yes", evidence: cur.map((e) => e.evidence) });
    for (const e of kb.employment.filter((x) => x.span).slice(0, 8)) derived.push({ id: `role:${questionKey(e.title).slice(0, 40)}`, label: `Time as ${e.title}`, value: `at least ${Math.floor(yrs(covered([e.span.lo])))} year(s)`, evidence: [e.evidence] });
    const undated = kb.employment.filter((e) => !e.span);
    if (undated.length) unknownItems.push({ id: "roles:undated", label: "Jobs without readable dates", why: `${undated.length} job(s) on your record have dates that cannot be counted` });
  }
  if (!kb.history.complete && kb.statements?.resume_complete !== "No" && kb.history.roles) unknownItems.push({ id: "statement:resume_complete", label: "Whether your resume lists every employer", why: "without it, jobs on your resume prove a minimum, never a maximum" });
  for (const s of kb.stated) verified.push({ id: `years:term:${stems(s.term).join(" ")}`, label: `Years with ${s.term}`, value: `at least ${s.n}`, evidence: [`On your resume: "${s.line}"`] });
  for (const a of kb.person) {
    const query = queryOf(String(a.question || a.q_key || ""), "");
    const meaning = meaningOf(query);
    if (!meaning || aboutEmployer(String(a.question || ""), "")) continue;
    if (verified.some((v) => v.id === meaning)) continue;
    verified.push({ id: meaning, label: meaning === "years:total" ? "Years of work experience in total" : meaning.startsWith("licence:") ? `Holds ${labelOf(query)}` : `Years with ${labelOf(query)}`, value: String(a.answer).slice(0, 40), evidence: ["your own answer"] });
  }

  // Schooling.
  const top = highestDegree(kb);
  if (top) put(top.class, { id: "education:highest", label: "Highest level of education", value: LEVEL_WORD[top.level], evidence: top.evidence });
  else unknownItems.push({ id: "education:highest", label: "Highest level of education", why: "not on your profile, and no degree read on your resume" });
  if (top?.higherOnResume) unknownItems.push({ id: "education:conflict", label: "Highest level of education", why: `your resume shows ${LEVEL_WORD[top.higherOnResume.level]}, above the level on your profile` });
  const going = kb.education.find((e) => e.inProgress);
  if (going) derived.push({ id: "education:in-progress", label: "Degree under way", value: LEVEL_WORD[going.level], evidence: [`On your resume: ${going.line}`] });

  // Licences.
  for (const c of kb.certifications) {
    const item = { id: `licence:${stems(c.name).join(" ")}`, label: c.name, value: c.current === true ? `current (expires ${c.expires})` : c.current === false ? `expired (${c.expires})` : "no expiry written", evidence: [`On your resume: ${c.line}`] };
    if (c.current === null) unknownItems.push({ ...item, why: "whether it is current is yours to say" });
    else derived.push(item);
  }

  // Eligibility and availability, never the date itself.
  if (kb.age !== null) derived.push({ id: "age:18", label: "18 or older", value: kb.age >= 18 ? "Yes" : "No", evidence: ["worked out from your date of birth (never typed into a form)"] });
  if (!blank(p.earliest_start)) verified.push({ id: "availability:start", label: "When you could start", value: String(p.earliest_start).slice(0, 40), evidence: ["your profile"] });
  else unknownItems.push({ id: "availability:start", label: "When you could start", why: "not on your profile, or not yet confirmed by you" });
  for (const [id, label] of [["work_authorized", "Authorized to work in the United States"], ["needs_sponsorship", "Needs visa sponsorship"], ["willing_to_relocate", "Willing to relocate"], ["can_background_check", "Can pass a background check"], ["salary_expectation", "Desired yearly salary"]]) {
    if (!blank(p[id])) verified.push({ id: `profile:${id}`, label, value: String(p[id]).slice(0, 40), evidence: ["your profile"] });
  }
  // Statements.
  for (const [id, v] of Object.entries(kb.statements ?? {})) verified.push({ id: `statement:${id}`, label: `Statement: ${id.replace(/_/g, " ")}`, value: v, evidence: ["your answer in the review"] });
  // Search preferences.
  if (kb.search) {
    const s = kb.search;
    verified.push({ id: "search:preferences", label: "Search preferences", value: `${(s.titles ?? []).length} title(s), radius ${s.radius_miles ?? "?"} mi, remote ${s.include_remote === false ? "off" : "on"}`, evidence: ["your search settings"] });
  }
  // Self-identification: what the person chose, declining included; nothing assumed.
  for (const [id, label] of [["gender", "Gender"], ["race_ethnicity", "Race / ethnicity"], ["hispanic_latino", "Hispanic or Latino"], ["veteran_status", "Veteran status"], ["disability_status", "Disability status"]]) {
    const v = String(p[id] ?? "").trim();
    if (!v) continue;
    verified.push({ id: `selfid:${id}`, label, value: /decline|not wish|prefer not|do not want/i.test(v) ? "you chose not to say" : "answered", evidence: ["your profile: used only as you set it"] });
  }

  // Worth one answer each: the unknowns forms keep asking, by meaning.
  const counts = new Map();
  for (const q of asked ?? []) {
    const r = knowledgeAnswer(q, [], { knowledge: kb });
    if (r.answer === null && r.ask?.meaning) counts.set(r.ask.meaning, { ...r.ask, n: (counts.get(r.ask.meaning)?.n ?? 0) + 1 });
  }
  for (const a of [...counts.values()].sort((x, y) => y.n - x.n).slice(0, 12)) missing.push({ id: a.meaning, question: a.question, kind: a.kind, asked: a.n });
  if (!top && !kb.own.text) missing.push({ id: "education:highest", question: "What is your highest level of education?", kind: "text", asked: 0 });
  if (kb.years === null && !total) missing.push({ id: "years:total", question: canonicalQuestion("years:total"), kind: "number", asked: 0 });
  return {
    version: KNOWLEDGE_VERSION,
    verified, derived, unknown: unknownItems, missing,
    counts: { verified: verified.length, derived: derived.length, unknown: unknownItems.length, missing: missing.length, roles: kb.history.roles, datedRoles: kb.history.dated, schooling: kb.education.length, licences: kb.certifications.length, skills: kb.skills.length },
  };
}

// ---------------------------------------------------------------------------
// Asked once: the panel's side (src/lib/knowledge.ts mirrors these two)
// ---------------------------------------------------------------------------
/**
 * The one question a wording comes down to, where one answer of the
 * person's settles every wording of it: { meaning, label, question, kind }
 * (kind "number" for years, "yesno" for a licence held now), or null. Never
 * for a question about this employer, a number of years only the person can
 * weigh for one job, or anything else.
 */
export function askableOf(question, company = "") {
  if (aboutEmployer(question, company)) return null;
  const own = ownAsk(question);
  if (own) return own;
  const query = queryOf(question, company);
  const meaning = meaningOf(query);
  if (!meaning) return null;
  return { meaning, label: labelOf(query), question: canonicalQuestion(meaning, labelOf(query)), kind: query.type === "licence" ? "yesno" : "number" };
}

/**
 * What a wording is answered with once the person has given `given` to its
 * canonical question (askableOf): "Yes", "No", a number, or null where that
 * alone does not settle it. As the applier would answer it from that answer
 * and nothing else.
 */
export function answerFromGiven(question, given, company = "", now = new Date()) {
  const a = askableOf(question, company);
  if (!a || blank(given)) return null;
  // This module's own questions about pay and schooling: the answer as given.
  if (a.meaning === PAY_FLOOR_MEANING) { const n = String(given).replace(/[$,\s]/g, ""); return /^\d{1,9}(\.\d{1,2})?$/.test(n) ? n : null; }
  if (a.meaning.startsWith("degree:")) return yesNo(given);
  const profile = a.meaning === "years:total" ? { years_experience: String(given) } : {};
  const answers = a.meaning === "years:total" ? [] : [{ question: a.question, answer: String(given), confirmed: true, provenance: "person" }];
  const r = knowledgeAnswer(question, [], { profile, answers, company, now });
  return r.answer ?? null;
}
