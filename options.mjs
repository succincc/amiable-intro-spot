/**
 * Which of an employer's own options a question is answered with, when the
 * record settles it, and only then.
 *
 * Measured on Workday: four in five questions put to the model were picks
 * from a list the employer wrote ("Yes, I am authorized to work in the
 * United States" / "Yes, I am authorized to work in Canada" / "No"), and a
 * saved "Yes" matched few of them. A confirmed fact on file is the answer to
 * most of those; what was missing was reading the list for what each line
 * means. This reads it:
 *
 *  - a line's polarity (yes, no), and what it says beyond the question it
 *    answers ("Yes, but I will need sponsorship in the future"): a line that
 *    adds a claim of its own is never chosen for a bare Yes or No;
 *  - another country named in a line (never the United States' answer);
 *  - a number range ("1-3 years", "10+", "less than 1 year", "None");
 *  - a level of education, and whether it is finished;
 *  - "prefer not to say", and the list's placeholder ("Select One").
 *
 * And the record, question by question: work authorisation and sponsorship
 * for the United States only (screening.mjs), "now" apart from "in the
 * future"; a question of two conditions weighed one at a time; years of all
 * work against a list of ranges; the highest level of education; "how did
 * you hear about us" from a configured default. A saved answer is used only
 * where one line of this list means it: it is never forced into a list that
 * has no such line. A model's earlier pick is reused only for the same
 * question, the same list, the same person and, where the question is about
 * the employer, the same employer (pickKey).
 *
 * Where nothing is certain the question goes on: to the model where a model
 * may choose, to the person where only the person can say (personOnly, and
 * self-identification, citizenship, sponsorship, clearance, disability,
 * veteran status, a criminal record). Nothing is guessed here.
 *
 * Pure functions, no model, nothing printed. The evaluation over a written
 * corpus is optioneval.mjs (loadtest/option-corpus.json).
 */
import { createHash } from "node:crypto";
import { questionKey, optionMeaning, readings } from "./normalize.mjs";
import { OTHER_COUNTRY, WORK_AUTH, SPONSOR, GENERAL_YEARS, aboutUS, sponsorshipAnswer, compoundAnswer, conditionsOf, personOnly, postingCountry } from "./screening.mjs";

const key = (t) => questionKey(t);
const words = (t) => key(t).split(" ").filter(Boolean);

/** A list's own prompt to choose, which is not an answer. */
// On a key, where "one" is already "1".
export const PLACEHOLDER = /^(-+ ?)?((please )?(select|choose)( 1| one| an option| an answer| from the list)?|none selected|no selection|pick (1|one))( -+)?$/;
/** A line that declines to answer. On a key. */
export const DECLINE = /\b(prefer not|decline|declined|do not wish|dont wish|choose not|not to (answer|say|disclose|self identify|identify|specify)|rather not|wish not to|not disclose|i dont want to answer|no answer)\b/;
// The opening of a line that says no, then yes. "I am not" before "I am".
const NO_LEAD = /^(no|n|false|i am not|im not|i do not|i dont|i have not|i havent|i have never|ive never|i never|i was not|i was never|i cannot|i cant|i will not|i wont|i would not|i am unable|im unable|not to my knowledge|never|negative)\b/;
const YES_LEAD = /^(yes|y|true|i am|im|i do|i have|i can|i will|i would|i agree|i accept|i consent|i acknowledge|i certify|i confirm|correct|affirmative)\b/;
// Words a line may add without saying anything the question did not ask.
const BENIGN = new Set(["i", "am", "im", "do", "does", "dont", "have", "has", "havent", "will", "wont", "would", "can", "cant", "cannot", "be", "been", "being", "the", "a", "an", "to", "in", "of", "for", "at", "on", "is", "are", "was", "were", "currently", "legally", "yes", "no", "not", "it", "this", "that", "so", "my", "me", "and", "or", "y", "n", "true", "false", "do", "fully", "presently", "ever", "never", "any", "anyone", "none", "you", "your", "am", "status", "with", "require", "requires", "required", "older", "over", "above"]);
// A line about a person's immigration status, as against a plain yes or no.
const STATUS_LINE = /\b(citizen|citizenship|national|permanent resident|green card|lawful permanent|visa|ead|h ?1b|opt|cpt|stem|tn|asylee|refugee|employment authorization document)\b/;
// Self-identification, which only the person says (apply.mjs selfIdTopic, wider).
const SELF_ID = /\b(race|racial|ethnic|ethnicity|hispanic|latino|latina|latinx|gender|sex|pronouns?|sexual orientation|orientation|lgbt\w*|transgender|veteran|military status|disabilit\w*|disabled|impairment)\b/;
const CITIZEN = /\bcitizen|\bcitizenship|\bnational of\b|\bpermanent resident|\bgreen card|\bimmigration status|\bus person\b/;
const CLEARANCE = /\bclearance\b|\bsecret\b|\bpolygraph\b|\bpublic trust\b/;
const CRIMINAL = /\b(convicted|conviction|felony|misdemeanou?r|criminal|arrested|pleaded|plead guilty|offen[cs]e)\b/;
// What a person wants, which nothing they did shows: never read off a resume (apply.mjs NEVER_INFER).
const PREFERENCE = /\b(salary|compensation|pay rate|hourly rate|expected pay|desired pay|relocat\w*|commut\w*|willing to|willingness to|desired)\b/;
const AGE = /\b(age|ages|how old|date of birth|birth ?date|dob)\b/;
const IN_PROGRESS = /\b(in progress|pursuing|currently enrolled|enrolled|expected|some|incomplete|not completed|partial|candidate|working towards?|studying)\b/;

/** The level of education a line or an answer names, or null. On a key. */
export function degreeLevel(text) {
  const k = key(text);
  if (!k) return null;
  if (/\b(no (formal )?(degree|diploma)|less than high school|did not complete|none)\b/.test(k)) return null;
  // The letters alone ("BA/BS", "MS", "AA") only on a short line, or beside
  // the word degree: "as" and "ma" are words before they are degrees.
  const short = k.split(" ").length <= 4 || /\b(degree|diploma)\b/.test(k);
  if (/\b(doctorate|doctoral|phd|ph d|juris doctor)\b/.test(k) || (short && /\b(edd|jd|md)\b/.test(k))) return "doctorate";
  if (/\b(masters?|mba|graduate degree)\b/.test(k) || (short && /\b(ma|ms|msc|meng|mfa)\b/.test(k))) return "master";
  if (/\b(bachelors?|undergraduate degree|4 year degree|four year degree)\b/.test(k) || (short && /\b(ba|bs|bsc|bba|beng)\b/.test(k))) return "bachelor";
  if (/\b(associates?|2 year degree|two year degree)\b/.test(k) || (short && /\b(aa|as|aas)\b/.test(k))) return "associate";
  if (/\b(high school|ged|secondary school|hs diploma)\b/.test(k)) return "highschool";
  const r = readings(text).find((x) => x.startsWith("degree:"));
  return r ? { "high school": "highschool" }[r.slice(7)] ?? r.slice(7) : null;
}
const LEVELS = ["highschool", "associate", "bachelor", "master", "doctorate"];

/**
 * A number range as a line writes it: { lo, hi, loOpen, hiOpen }, or null.
 * "1-3 years", "3 to 5", "10+", "5 or more", "more than 10", "less than 1
 * year", "up to 2", "None", "0", "6 years".
 */
export function rangeOf(text) {
  const t = String(text ?? "").toLowerCase().replace(/[‐-―]/g, "-").replace(/[$£€]/g, "").replace(/(\d),(?=\d{3}\b)/g, "$1").replace(/(\d+(?:\.\d+)?)\s*k\b/g, (_, n) => String(Number(n) * 1000)).trim();
  const n = "(\\d+(?:\\.\\d+)?)";
  let m;
  if (/^(none|no( prior| previous| professional)? experience|no years?|0)\b(?! ?-| to )/.test(t) && !/\d+\s*\+/.test(t)) return { lo: 0, hi: 0, loOpen: false, hiOpen: false };
  if ((m = t.match(new RegExp(`(?:between )?${n}\\s*(?:-|to|and)\\s*${n}`)))) return { lo: Number(m[1]), hi: Number(m[2]), loOpen: false, hiOpen: false };
  if ((m = t.match(new RegExp(`${n}\\s*\\+`))) || (m = t.match(new RegExp(`${n}\\s*(?:years?|yrs?)?\\s*(?:or (?:more|greater|above|over|longer)|and (?:over|above|up|more))`))) || (m = t.match(new RegExp(`(?:at least|minimum of|a minimum of)\\s*${n}`)))) return { lo: Number(m[1]), hi: Infinity, loOpen: false, hiOpen: false };
  if ((m = t.match(new RegExp(`(?:more than|over|greater than|above|in excess of)\\s*${n}`)))) return { lo: Number(m[1]), hi: Infinity, loOpen: true, hiOpen: false };
  if ((m = t.match(new RegExp(`(?:less than|under|fewer than|below)\\s*${n}`)))) return { lo: 0, hi: Number(m[1]), loOpen: false, hiOpen: true };
  if ((m = t.match(new RegExp(`(?:up to|no more than|at most)\\s*${n}`))) || (m = t.match(new RegExp(`${n}\\s*(?:years?|yrs?)?\\s*or (?:less|fewer)`)))) return { lo: 0, hi: Number(m[1]), loOpen: false, hiOpen: false };
  if ((m = t.match(new RegExp(`^${n}\\s*(?:years?|yrs?|year of experience|years of experience)?$`)))) return { lo: Number(m[1]), hi: Number(m[1]), loOpen: false, hiOpen: false };
  return null;
}
const within = (r, v) => (r.loOpen ? v > r.lo : v >= r.lo) && (r.hiOpen ? v < r.hi : v <= r.hi);

/**
 * What one line of a list says, beside the question it answers:
 * { text, key, placeholder, decline, polarity, extra, otherCountry, us,
 *   range, degree, inProgress }. `extra` is what the line says that the
 * question does not (its words outside the question's and a few that say
 * nothing): a line with any is not a bare Yes or No.
 */
export function readOption(text, question = "", also = []) {
  const k = key(text);
  const placeholder = !k || PLACEHOLDER.test(k);
  const decline = DECLINE.test(k);
  // "N/A" is not a No: it says the question does not apply.
  const polarity = /^(n a|na|not applicable)\b/.test(k) ? null : NO_LEAD.test(k) ? "no" : YES_LEAD.test(k) ? "yes" : null;
  const asked = new Set([...words(question), ...also]);
  const rest = k.replace(polarity === "no" ? NO_LEAD : polarity === "yes" ? YES_LEAD : /^$/, "").trim();
  const extra = rest.split(" ").filter((w) => w && !BENIGN.has(w) && !asked.has(w) && !asked.has(w.replace(/s$/, "")) && !asked.has(`${w}s`));
  // A Yes that goes on to say no ("Yes, I do not require...") reads both ways.
  const turned = polarity === "yes" && /\b(not|never|dont|cannot|cant|wont)\b/.test(rest);
  return {
    text: String(text ?? ""), key: k, placeholder, decline, polarity: turned ? null : polarity, extra,
    otherCountry: OTHER_COUNTRY.test(k), us: /\bus\b|\bamerica\b/.test(k),
    range: rangeOf(text), degree: degreeLevel(text), inProgress: IN_PROGRESS.test(k),
  };
}

const real = (options) => (options ?? []).map((o) => String(o ?? "").trim()).filter((o) => o && !PLACEHOLDER.test(key(o)));

/**
 * A fingerprint of a list: the same lines, in any order, are the same
 * list; one line more, less or different is another list.
 */
export function optionSetFingerprint(options) {
  const lines = [...new Set(real(options).map(key))].sort();
  return createHash("sha256").update(lines.join("\n")).digest("hex").slice(0, 16);
}

/**
 * The key a model's pick is kept under: the person, the question, the exact
 * list and, where the question is about the employer, the employer. A hash:
 * no question, answer or name is in it.
 */
export function pickKey({ question, options, company = "", person = "", employerSpecific = false }) {
  const q = questionKey(question, company);
  const firm = employerSpecific || /\bthis employer\b/.test(q) ? String(company ?? "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim() : "";
  return createHash("sha256").update([String(person ?? ""), q, optionSetFingerprint(options), firm].join("\u0001")).digest("hex").slice(0, 32);
}

/** The one line of a numeric list that holds v: on an edge two hold ("1-3", "3-5" for 3), the higher, which starts at v. */
export function bucketOption(options, v) {
  const lines = real(options);
  if (lines.length < 2 || !Number.isFinite(v)) return null;
  const spans = lines.map((o) => [o, rangeOf(o)]);
  if (spans.some(([, r]) => !r)) return null;
  const hits = spans.filter(([, r]) => within(r, v));
  if (hits.length === 1) return hits[0][0];
  if (hits.length === 2) {
    const starts = hits.filter(([, r]) => r.lo === v);
    if (starts.length === 1) return starts[0][0];
  }
  return null;
}

/**
 * The line of a list that means this answer, or null. Never the nearest
 * line: the same words, the same meaning (normalize.mjs), a decline for a
 * decline, a bare Yes or No for a bare Yes or No (a line adding a claim of
 * its own, or naming another country the question did not, is never one),
 * a number inside one range, or the same finished level of education.
 * `also`: words that count as the question's own ("us" where the question
 * is known to be about the United States).
 */
export function fitAnswer(answer, options, question = "", also = []) {
  const lines = real(options);
  const a = String(answer ?? "").trim();
  if (!a || !lines.length) return null;
  const ka = key(a);
  const same = lines.filter((o) => key(o) === ka);
  if (same.length) return same[0];
  const i = optionMeaning(lines, a, question);
  if (i >= 0) return lines[i];
  const read = lines.map((o) => readOption(o, question, also));
  const qOther = OTHER_COUNTRY.test(key(question));
  if (DECLINE.test(ka)) {
    const d = read.filter((r) => r.decline);
    return d.length ? d[0].text : null;
  }
  if (/^(yes|no|y|n|true|false)$/.test(ka)) {
    const want = /^(yes|y|true)$/.test(ka) ? "yes" : "no";
    const hits = read.filter((r) => r.polarity === want && !r.decline && !r.extra.length && (qOther || !r.otherCountry));
    return hits.length ? hits[0].text : null;
  }
  const num = a.replace(/[$,\s]/g, "");
  if (/^\d+(\.\d+)?$/.test(num)) return bucketOption(lines, Number(num));
  const lvl = degreeLevel(a);
  if (lvl) {
    const hits = read.filter((r) => r.degree === lvl && !r.inProgress);
    if (hits.length === 1) return hits[0].text;
  }
  return null;
}

const yn = (v) => (/^(y|true)/i.test(String(v ?? "").trim()) ? "Yes" : /^(n|false)/i.test(String(v ?? "").trim()) ? "No" : null);
const usCitizen = (p) => /^united states/i.test(String(p?.citizenship ?? "").trim());
const onlyUS = (p) => /^united states( only)?$/i.test(String(p?.citizenship ?? "").trim());

/**
 * "How did you hear about us?" and the like, which ask nothing about the
 * person: answered from a configured default, in the order given, never
 * with an agency, a referral, an event or an advertisement (none of which
 * is how these applications arrive). APPLY_SOURCE_DEFAULT, a comma list,
 * puts words of the owner's own first.
 */
export const SOURCE_QUESTION = /\bhow did you (first )?(hear|learn|find out|find|come to know) (about|of)\b|\bwhere did you (first )?(hear|learn|find|see) (about|of)\b|\b(referral|application|candidate|recruitment|job) source\b|^source$|^how did you hear\b/;
const NEVER_SOURCE = /agenc|recruit|staffing|headhunt|search firm|referr|employee|colleague|friend|relative|family|\bevents?\b|\bfair\b|campus|universit|college|school|alumni|military|veteran|\bunion\b|vendor|rehire|internal|contingent|conference|association|radio|newspaper|television|\btv\b|billboard|signage|\bprint\b|magazine|direct mail|e ?mail|\btext\b|social media|facebook|twitter|instagram|tiktok|glassdoor|monster|ziprecruiter|careerbuilder|handshake|dice/;
export const SOURCE_DEFAULTS = [
  /\b(company|corporate|employer|our)( s)? (career|careers|jobs?)? ?(web ?site|site|page|portal)\b|\bcareers? (web ?site|site|page|portal)\b/,
  /\bcompany web ?site\b|\bweb ?site\b/,
  /\b(internet|online|web) (search|job board|posting)?\b|\bjob (board|site|search|posting)s?\b|\bsearch engine\b/,
];
export function sourceOption(options, posting = {}) {
  const lines = real(options).filter((o) => !NEVER_SOURCE.test(key(o)));
  if (!lines.length) return null;
  const board = String(posting?.source ?? posting?.ats ?? "").toLowerCase();
  const own = String(process.env.APPLY_SOURCE_DEFAULT ?? "").split(",").map((s) => s.trim().toLowerCase()).filter(Boolean)
    .map((w) => new RegExp(`\\b${w.replace(/[^a-z0-9 ]/g, "")}\\b`));
  const prefs = [
    ...own,
    ...(/linkedin/.test(board) ? [/\blinkedin\b/] : /indeed/.test(board) ? [/\bindeed\b/] : []),
    ...SOURCE_DEFAULTS,
  ];
  for (const re of prefs) {
    const hit = lines.find((o) => re.test(key(o)));
    if (hit) return hit;
  }
  return null;
}

/** Which kind of question this is, for the rules below. On the question as written. */
export function topicOf(question) {
  const k = key(question);
  if (!k) return "none";
  if (conditionsOf(k)) return "compound";
  if (SELF_ID.test(k) && !/\bveteran[^?]{0,40}\b(agency|organization|representative|program)\b/.test(k)) return "selfid";
  if (WORK_AUTH.test(k)) return "workauth";
  if (SPONSOR.test(k)) return "sponsorship";
  if (CITIZEN.test(k)) return "citizenship";
  if (CLEARANCE.test(k)) return "clearance";
  if (CRIMINAL.test(k)) return "criminal";
  if (AGE.test(k)) return "age";
  if (SOURCE_QUESTION.test(k) && !/\b(name|who|which employee)\b/.test(k)) return "source";
  if (GENERAL_YEARS.test(k) && !/\brelevant\b/.test(k)) return "years";
  if (/\b(highest|level of) (level of )?(education|degree|schooling)\b|\beducation(al)? level\b|\bhighest degree\b/.test(k) && !/\b(pursu\w*|enrolled|expected|in progress|currently)\b/.test(k)) return "degree";
  return "other";
}
/** Topics only the record or the person ever settles: never the model, never a guess. */
export const NEVER_MODEL = new Set(["compound", "selfid", "workauth", "sponsorship", "citizenship", "clearance", "criminal", "age"]);

/**
 * The answer to a sponsorship question from the record, with "now" kept
 * apart from "in the future": a person who will need sponsorship may not
 * need it today, so a Yes on file answers "will you now or in the future"
 * and not "do you currently require". A No on file answers both.
 */
export function sponsorshipNowOrLater(question, p) {
  const v = sponsorshipAnswer(question, p);
  if (v === null || v === undefined) return null;
  const k = key(question);
  const nowOnly = /\b(currently|now|at this time|presently|right now|today|immediately)\b/.test(k) && !/\bfuture\b/.test(k);
  const needs = yn(p?.needs_sponsorship) ?? (usCitizen(p) ? "No" : null);
  if (nowOnly && needs === "Yes") return null;
  return yn(v);
}

/**
 * The option to choose for a question, from the record, and where it goes
 * when there is none:
 *   { pick, route, rule }
 *   route "deterministic": the record settles it, `pick` is the line;
 *         "saved": a saved answer means exactly one line, `pick`;
 *         "model": nothing on file settles it and a model may choose;
 *         "person": only the person can say (or the record says nothing
 *         about a question nobody may guess).
 * `want` is the answer the engine already has for it, if any, and
 * `wantFrom` where it came from: "rules" (the profile and the fixed rules),
 * "confirmed" (the person's own saved answer), "generated" (written by the
 * model or assumed by the rules, earlier, for another list perhaps).
 * `facts.degree`: the highest level read from the resume, where known.
 */
export function chooseByMeaning({ question, options, profile = {}, posting = {}, want = null, wantFrom = null, facts = {} }) {
  const lines = real(options);
  const q = String(question ?? "");
  if (!lines.length || !q.trim()) return { pick: null, route: "person", rule: "no list" };
  const p = { ...profile };
  if (!p.posting_country && posting?.location) { const c = postingCountry(posting.location); if (c) p.posting_country = c; }
  const k = key(q);
  const topic = topicOf(q);
  const det = (pick, rule) => (pick ? { pick, route: "deterministic", rule } : null);
  const person = (rule) => ({ pick: null, route: "person", rule });
  const usWords = aboutUS(q, p) ? ["us", "united", "states", "america", "american", "country", "where", "position", "job", "located", "role"] : [];

  // The person's own answer to this very question, where one line of this list means it.
  // Not where the question is about this posting's own country and the
  // posting is elsewhere: their answer was given for another posting.
  const relative = /\b(country|location|place) (where|in which|that) (this|the) (job|position|role|opening)\b|\bthis (job s |position s |role s )?location\b/.test(k) && Boolean(p.posting_country);
  if (wantFrom === "confirmed" && !relative && want !== null && want !== undefined && String(want).trim() !== "") {
    const hit = fitAnswer(want, lines, q, usWords);
    if (hit) return { pick: hit, route: "saved", rule: "the person's own answer, in this list's words" };
  }

  // Two conditions in one: each from the record, or the person answers it as written.
  if (topic === "compound") {
    const two = compoundAnswer(q, p);
    return det(two.answer ? fitAnswer(two.answer, lines, q, usWords) : null, "each condition from the record") ?? person("two questions in one, not all settled by the record");
  }

  if (topic === "workauth") {
    if (!aboutUS(q, p)) return person("work rights in another country");
    const auth = yn(p.work_authorized);
    // A list of statuses ("I am a U.S. citizen", "a permanent resident", "on a visa").
    const statuses = lines.filter((o) => STATUS_LINE.test(key(o)));
    if (statuses.length >= 2) {
      if (!onlyUS(p) && !usCitizen(p)) return person("an immigration status nobody but the person states");
      const hits = lines.map((o) => readOption(o, q, usWords)).filter((r) => /\bcitizen\b/.test(r.key) && !/\b(not|non)\b/.test(r.key) && !r.otherCountry && r.polarity !== "no" && !/\b(permanent resident|visa|green card)\b/.test(r.key));
      return hits.length === 1 ? det(hits[0].text, "a citizen of the United States, from the citizenship on file") : person("a status list without one line for a citizen");
    }
    let v = auth;
    if (SPONSOR.test(k)) {
      const s = sponsorshipNowOrLater(q, p);
      v = auth === "No" ? "No" : auth === "Yes" && s ? s : null;
    }
    return det(v ? fitAnswer(v, lines, q, usWords) : null, "work authorisation for the United States, on file") ?? person("work authorisation the record does not settle against this list");
  }

  if (topic === "sponsorship") {
    if (!aboutUS(q, p)) return person("sponsorship for another country");
    const v = sponsorshipNowOrLater(q, p);
    // A list that tells sponsorship now from sponsorship later, and a record
    // that says only that it will be needed: which of the two is the person's.
    const needs = yn(p.needs_sponsorship) === "Yes";
    if (needs && lines.some((o) => /\b(future|later|eventually|at this time|currently|now|immediately)\b/.test(key(o)))) return person("the list tells now from later; the record says only that sponsorship is needed");
    return det(v ? fitAnswer(v, lines, q, usWords) : null, "sponsorship for the United States, on file") ?? person("sponsorship the record does not settle against this list");
  }

  if (topic === "citizenship") {
    const c = String(p.citizenship ?? "").trim();
    if (!c || !aboutUS(q, p)) return person("citizenship not on file, or another country's");
    if (/^\s*(are|is) you (a )?(us|american) citizen\b|\bare you a citizen of (the )?us\b/.test(k)) {
      return det(fitAnswer(usCitizen(p) ? "Yes" : "No", lines, q, usWords), "citizenship on file") ?? person("citizenship against a list that does not say it plainly");
    }
    if (onlyUS(p) && /\b(which|what)\b[^?]{0,40}\bcountr(y|ies)\b|\bcountry of citizenship\b|\bcitizenship\b$/.test(k)) {
      const i = optionMeaning(lines, "United States", "country");
      return det(i >= 0 ? lines[i] : null, "citizenship on file") ?? person("citizenship against a list without the United States");
    }
    return person("citizenship asked in a way the record does not settle");
  }

  if (topic === "selfid" || topic === "clearance" || topic === "criminal" || topic === "age") {
    // Only what the person said, in this list's own words.
    if (want !== null && want !== undefined && (wantFrom === "rules" || wantFrom === "confirmed")) {
      const hit = fitAnswer(want, lines, q);
      if (hit) return { pick: hit, route: wantFrom === "confirmed" ? "saved" : "deterministic", rule: "the person's own answer, in this list's words" };
    }
    return person(`${topic}: only the person says`);
  }

  if (topic === "years") {
    const raw = p.years_experience;
    const y = raw === null || raw === undefined || String(raw).trim() === "" ? NaN : Number(raw);
    const hit = Number.isFinite(y) ? bucketOption(lines, y) : null;
    if (hit) return det(hit, "years of all work on file, in this list's ranges");
    // Years on file, a list of ranges, and none of them holds it: no line is true.
    if (Number.isFinite(y) && lines.length >= 2 && lines.every((o) => rangeOf(o))) return person("no range in this list holds the years on file");
  }

  if (topic === "degree") {
    const lvl = degreeLevel(p.education_level) ?? facts.degree ?? null;
    if (lvl && LEVELS.includes(lvl)) {
      const hits = lines.map((o) => readOption(o, q)).filter((r) => r.degree === lvl && !r.inProgress);
      if (hits.length === 1) return det(hits[0].text, "the highest level of education on file");
    }
  }

  if (topic === "source") {
    const hit = sourceOption(lines, posting);
    return det(hit, "the configured default for how a posting was found") ?? person("no line in this list says how the posting was found");
  }

  // An answer already in hand, where one line means it; never forced into one that does not.
  if (want !== null && want !== undefined && String(want).trim() !== "") {
    if (wantFrom === "generated") {
      // Written for some list earlier: used only where this list has the very line.
      const kw = key(want);
      const same = lines.filter((o) => key(o) === kw);
      if (same.length && !personOnly(q)) return { pick: same[0], route: "saved", rule: "an earlier pick, the same line in this list" };
    } else {
      const hit = fitAnswer(want, lines, q, usWords);
      if (hit) return { pick: hit, route: wantFrom === "confirmed" ? "saved" : "deterministic", rule: "the answer on file, in this list's words" };
    }
  }

  if (personOnly(q)) return person("a fact only the person has");
  if (PREFERENCE.test(k)) return person("a preference only the person has");
  return { pick: null, route: "model", rule: "nothing on file settles it" };
}
