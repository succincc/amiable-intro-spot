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
 * Also from the record: a level of education asked as a yes or a no
 * ("Do you have a bachelor's degree?") against the level on file; Yes to
 * experience with a tool where the person's own resume names it as the
 * question writes it (never No for one it does not name); an
 * acknowledgement in the list's own words. Work for this employer before,
 * a dismissal, a relative or a conflict, a non-compete: only the person's
 * own answer or the rules, never the model. And the person's own answer
 * across wordings only for the few questions that mean one thing however
 * worded (meaningKey); never one about the employer asking.
 *
 * Where nothing is certain the question goes on: to the model where a model
 * may choose, to the person where only the person can say (personOnly, and
 * self-identification, citizenship, sponsorship, clearance, disability,
 * veteran status, a criminal record). Nothing is guessed here.
 *
 * Pure functions, no model, nothing printed. The evaluation over a written
 * corpus is optioneval.mjs (loadtest/option-corpus.json).
 */
import { discoveryOf, howHeardAnswer } from "./formintel.mjs";
import { createHash } from "node:crypto";
import { questionKey, optionMeaning, readings } from "./normalize.mjs";
import { OTHER_COUNTRY, WORK_AUTH, SPONSOR, GENERAL_YEARS, aboutUS, sponsorshipAnswer, compoundAnswer, conditionsOf, personOnly, postingCountry, machineAssumed } from "./screening.mjs";
import { ageThreshold } from "./eligibility.mjs";
import { noOtherCitizenship } from "./countries.mjs";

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
// Facts about the person's history with employers, which nothing on file
// shows and no rule may assume: work for this employer before, a dismissal,
// a relative or a conflict, an agreement with an employer. On a key, where
// the employer's own name is already "this employer" (questionKey).
const PRIOR = /\b(former|previous|current|past) (employee|worker|contractor|intern)s?\b|\b(previously|ever|formerly|currently|presently|now|before)\b[^?]{0,40}\b(worked|employed|work|employee|contractor|intern|interned|been engaged)\b[^?]{0,40}(\bthis employer\b|\b(for|with|by|at) us\b|\bhere\b|\bour (company|organization|firm|business|stores?|locations?|team)\b|\bsubsidiar\w*|\baffiliat\w*)|\bworked (here|for us|for this employer|at this employer)\b|\brehire\b|\b(this employer|for us) before\b/;
const TERMINATION = /\b(terminated|fired|dismissed|discharged|let go|asked to resign|forced to resign|resign(ed)? in lieu|involuntar\w* (separat|terminat)\w*|separated for cause)\b/;
const CONFLICT = /\b(relatives?|family members?|immediate family|close personal relationship|conflicts? of interest|financial interest|government official|public official|politically exposed)\b|\b(are you|is anyone|anyone|someone) related to\b|\brelated to (anyone|someone|an employee|any employee|a current|any current|a member)\b|\brelationship with (any|an|a current|anyone)\b/;
const RESTRICTIVE = /\b(non ?compete|noncompete|non ?solicitation|nonsolicitation|restrictive covenant|non ?disclosure agreement|bound by (any|an) agreements?|subject to (any|an) agreements?|entered into any agreements?|agreements? that (would |could |might )?(restrict|prevent|limit|prohibit))\b/;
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
  // asr/rec3: a word the question asked in another form ("sponsorship" for "sponsor", "authorization" for
  // "authorized", "employment" for "employed") is the question's word, not a claim of the line's own.
  const askedStems = new Set([...asked].map(stem));
  const rest = k.replace(polarity === "no" ? NO_LEAD : polarity === "yes" ? YES_LEAD : /^$/, "").trim();
  const extra = rest.split(" ").filter((w) => w && !BENIGN.has(w) && !asked.has(w) && !asked.has(w.replace(/s$/, "")) && !asked.has(`${w}s`) && !askedStems.has(stem(w)));
  // A Yes that goes on to say no ("Yes, I do not require...") reads both ways.
  const turned = polarity === "yes" && /\b(not|never|dont|cannot|cant|wont)\b/.test(rest);
  return {
    text: String(text ?? ""), key: k, placeholder, decline, polarity: turned ? null : polarity, extra,
    otherCountry: OTHER_COUNTRY.test(k), us: /\bus\b|\bamerica\b/.test(k),
    range: rangeOf(text), degree: degreeLevel(text), inProgress: IN_PROGRESS.test(k),
  };
}

const real = (options) => (options ?? []).map((o) => String(o ?? "").trim()).filter((o) => o && !PLACEHOLDER.test(key(o)));

/** A word's stem for telling a question's own word in another form: a few English endings off ("sponsorship" and "sponsor", "authorization" and "authorized"). */
function stem(w) {
  const t = SAME_WORD[String(w ?? "")] ?? String(w ?? "");
  if (t.length < 5) return t;
  return t.replace(/(ships?|ations?|ments?|ing|ed|es|s)$/, "") || t;
}
/** Words a form's lines use for the question's own ("need" for "require", "authorised" for "authorized"). */
const SAME_WORD = { need: "require", needs: "require", needed: "require", needing: "require", requires: "require", required: "require", requiring: "require", authorised: "authorized", authorisation: "authorization", sponsored: "sponsor", sponsoring: "sponsor", sponsors: "sponsor" };

/** The words that turn a line or a question round. */
const TURNS = /\b(not|no|never|dont|doesnt|didnt|cannot|cant|wont|without|unable|neither|nor)\b/;

/** asr/rec5: a list whose lines are immigration statuses (a citizen, a permanent resident, visa types): the person's to choose, never one fact. */
export function statusList(options) {
  const lines = real(options);
  if (lines.length < 3) return false;
  const hits = lines.filter((o) => STATUS_LINE.test(key(o)) || /\b(h ?1 ?b|f ?1|j ?1|l ?1|o ?1|tn|e ?3|h ?4|daca|tps)\b/.test(key(o))).length;
  return hits * 2 >= lines.length;
}

/**
 * asr/rec6 (production pass 47054551193: a four-line list, "answered Yes, no line of the list fits [yes 11w +2 /
 * yes 13w +4 / other / other]"): the line of a work-authorization list that says Yes with nothing more than the
 * person's own two U.S. facts say. Where the person confirmed authorization Yes and sponsorship No, a Yes line may
 * add "for any employer", "without sponsorship", "without restriction" (all of which those facts say); never a line
 * that adds a status, a visa, a sponsorship needed, a "but", or another country. Exactly one such line, or null. Pure.
 */
const FREE_WORDS = new Set(["any", "employer", "employers", "without", "sponsorship", "sponsor", "restriction", "restrictions", "unrestricted", "now", "future", "or", "and", "in", "the", "basis", "full", "time", "permanently", "permanent", "us", "united", "states", "legally", "lawfully", "work", "working", "to", "for", "authorized", "eligible", "permitted", "entitled", "i", "am", "im", "currently", "will", "not", "need", "require", "a", "an", "of", "this", "country", "position", "role", "job", "located", "at", "time"]);
export function authorizedLine(options, question, needsSponsorship) {
  if (!/^no$/i.test(String(needsSponsorship ?? "").trim())) return null;
  const lines = real(options);
  if (lines.length < 2 || OTHER_COUNTRY.test(key(question))) return null;
  const hits = lines.filter((o) => {
    const k = key(o);
    if (!/^(yes|y)\b|^i am (legally |currently )?(authori[sz]ed|eligible|permitted)\b/.test(k)) return false;
    if (OTHER_COUNTRY.test(k) || /\bbut\b|\b(visa|h ?1b|opt|cpt|ead|green card|citizen|resident|status|transfer|sponsor(ship)? (is )?required)\b/.test(k)) return false;
    // "require/need sponsorship" only turned round ("will not require", "without").
    if (/\b(require|need)s?\b/.test(k) && !/\b(not|never|without|no longer)\b/.test(k)) return false;
    return k.replace(/^(yes|y)\b/, "").split(" ").filter(Boolean).every((w) => FREE_WORDS.has(w));
  });
  return hits.length === 1 ? hits[0] : null;
}

/** A claim about who the person is, which a line may add and the record may not say (citizenship, residence, a visa held). */
const STATUS_CLAIM = /\b(citizens?|citizenship|nationals?|permanent|residents?|residency|green card|asylee|refugee|holder|hold|held|have|has|currently on|opt|cpt|ead|stem)\b/;

/**
 * asr/rec5 (production pass 47050250840: "answered No, no line of the list fits [2 lines: yes/no]"): a list of two
 * lines that are the Yes and the No of one statement ("Yes, I will need the company to sponsor my visa" / "No, I will
 * not need the company to sponsor my visa"): the same words once the leading Yes or No and the turning words are
 * taken off. Read only where that statement shares a word with the question, claims nothing about who the person is
 * (a citizenship, a residence, a visa or status held) and names no other country the question did not; the line of
 * the wanted way round. Otherwise null. Pure.
 */
export function mirroredLine(options, question, want) {
  const lines = real(options);
  if (lines.length !== 2 || (want !== "yes" && want !== "no")) return null;
  const q = key(question);
  const read = lines.map((o) => {
    const k = key(o);
    const lead = NO_LEAD.test(k) ? "no" : YES_LEAD.test(k) ? "yes" : null;
    const rest = k.replace(/^(yes|no|y|n|true|false)\b/, "").split(" ").filter((w) => w && !TURNS.test(w)).map(stem).join(" ");
    return { text: o, k, lead, rest };
  });
  const [a, b] = read;
  if (!a || !b || !a.lead || !b.lead || a.lead === b.lead) return null;
  if (a.rest !== b.rest) return null;
  const ws = a.rest.split(" ").filter(Boolean);
  const asked = new Set(words(question).map(stem));
  if (!ws.some((w) => !BENIGN.has(w) && asked.has(w))) return null;
  if (read.some((r) => STATUS_CLAIM.test(r.k.replace(/\b(the company|sponsor\w*|visa petition|employment based)\b/g, " ")) && !STATUS_CLAIM.test(q))) return null;
  if (read.some((r) => OTHER_COUNTRY.test(r.k)) && !OTHER_COUNTRY.test(q)) return null;
  return read.find((r) => r.lead === want)?.text ?? null;
}

/**
 * asr/rec3 (owner's P0, sponsorship): a yes or no where the list says it in the question's own words and not with a
 * leading Yes or No ("I require sponsorship" / "I do not require sponsorship", "Will require" / "Will not require").
 * Read only where EVERY line of the list restates the question (no word of its own beyond the question's, in any
 * form, and the question's turning words), none names another country the question did not, and exactly one line
 * says the wanted way round: a line that turns the question round (or does not, where the question itself is
 * turned) is its No. Otherwise null: never the nearest line. Pure.
 */
export function restatedLine(options, question, want) {
  const lines = real(options);
  if (lines.length < 2 || (want !== "yes" && want !== "no")) return null;
  const q = key(question);
  const qTurned = TURNS.test(q);
  const asked = new Set(words(question));
  const askedStems = new Set([...asked].map(stem));
  const read = lines.map((o) => {
    const k = key(o);
    if (DECLINE.test(k)) return { text: o, decline: true };
    if (OTHER_COUNTRY.test(k) && !OTHER_COUNTRY.test(q)) return null;
    const own = k.split(" ").filter((w) => w && !TURNS.test(w) && !BENIGN.has(w) && !asked.has(w) && !askedStems.has(stem(w)));
    if (own.length) return null;
    // At least one word of what the question asks (not only "yes", "will", "do").
    if (!k.split(" ").some((w) => !BENIGN.has(w) && !TURNS.test(w) && (asked.has(w) || askedStems.has(stem(w))))) return null;
    const turned = TURNS.test(k);
    return { text: o, polarity: turned === qTurned ? "yes" : "no" };
  });
  if (read.some((r) => r === null)) return null;
  const hits = read.filter((r) => !r.decline && r.polarity === want);
  const other = read.filter((r) => !r.decline && r.polarity && r.polarity !== want);
  return hits.length === 1 && other.length >= 1 ? hits[0].text : null;
}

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
    if (hits.length) return hits[0].text;
    // No line leads with the wanted Yes or No: one that says it in the question's own words, every line of the list
    // a restatement of the question (restatedLine).
    return mirroredLine(lines, question, want) ?? restatedLine(lines, question, want);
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
  // fc-int2: the posting's actual discovery source (owner decision, 1 Dec; formintel.mjs): unknown is the
  // person's, never a guess; found on a job board, that board's line (it is the truth, though the list
  // below never offers it for a careers-site posting) or the boards' line, never the employer's site.
  const d = discoveryOf(posting ?? {});
  if (!d) return null;
  if (d.kind === "board") {
    const all = real(options);
    const h = howHeardAnswer(all, posting ?? {});
    return h ? h.answer : null;
  }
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

/**
 * Which kind of question this is, for the rules below. On the question as
 * written; `company`, where known, is the employer asking, whose name in
 * the question then reads as "this employer".
 */
export function topicOf(question, company = "") {
  const k = questionKey(question, company);
  if (!k) return "none";
  if (conditionsOf(k)) return "compound";
  if (SELF_ID.test(k) && !/\bveteran[^?]{0,40}\b(agency|organization|representative|program)\b/.test(k)) return "selfid";
  if (WORK_AUTH.test(k)) return "workauth";
  if (SPONSOR.test(k)) return "sponsorship";
  if (CITIZEN.test(k)) return "citizenship";
  if (CLEARANCE.test(k)) return "clearance";
  if (CRIMINAL.test(k)) return "criminal";
  if (TERMINATION.test(k)) return "termination";
  if (RESTRICTIVE.test(k)) return "restrictive";
  if (CONFLICT.test(k)) return "conflict";
  if (PRIOR.test(k) || /\b[Hh]ave you (ever |previously )?(worked|been employed)( full time| part time)? (for|at|by) [A-Z]/.test(String(question ?? ""))) return "prior";
  if (AGE.test(k)) return "age";
  if (SOURCE_QUESTION.test(k) && !/\b(name|who|which employee)\b/.test(k)) return "source";
  if (GENERAL_YEARS.test(k) && !/\brelevant\b/.test(k)) return "years";
  if (/\b(highest|level of) (level of )?(education|degree|schooling)\b|\beducation(al)? level\b|\bhighest degree\b/.test(k) && !/\b(pursu\w*|enrolled|expected|in progress|currently)\b/.test(k)) return "degree";
  if (degreeAsked(k)) return "hasdegree";
  if (experienceTerms(k)) return "experience";
  if (ACK.test(k) && !MARKETING.test(k)) return "ack";
  return "other";
}
/** Topics only the record or the person ever settles: never the model, never a guess. */
export const NEVER_MODEL = new Set(["compound", "selfid", "workauth", "sponsorship", "citizenship", "clearance", "criminal", "age", "prior", "termination", "conflict", "restrictive"]);

/**
 * "Do you have a bachelor's degree?", "Have you completed a high school
 * diploma or GED?", "Do you hold a master's degree or higher?": the level
 * asked, and whether the question takes experience in place of it. Null
 * for a degree in a subject ("... in nursing", "a related field"), one in
 * progress, or anything else. On a key.
 */
export function degreeAsked(k) {
  const m = String(k ?? "").match(/^(?:do you (?:have|hold|possess|currently have|currently hold)|have you (?:completed|earned|obtained|received|attained|graduated with)|did you (?:complete|earn|obtain|receive))(?: a| an| your)? (.{2,80})$/);
  if (!m) return null;
  const rest = m[1].replace(/\bfrom (an |a )?(accredited |recognized )?(college|university|institution|school)\b/, " ");
  // A level by its plain name only: "a college degree" is an associate's
  // as much as a bachelor's, and "a BS", "an MBA" or "a Bachelor of
  // Science" is one kind of degree, not a level.
  if (!/\b(bachelor s|bachelors?|associate s|associates?|master s|masters?|doctorate|doctoral|phd|ph d|high school|ged|secondary school)\b/.test(rest)) return null;
  const asked = degreeLevel(rest.replace(/\bor (higher|above|greater|more|equivalent|ged)\b.*$/, ""));
  if (!asked || !LEVELS.includes(asked)) return null;
  // Only the level and the words that go round it: nothing else asked.
  const left = rest
    .replace(/\b(high school|secondary school|ged|bachelor s|bachelors?|associate s|associates?|master s|masters?|doctorate|doctoral|phd|ph d|diploma|degree|equivalent|or|higher|above|greater|more|from|an|a|the|accredited|institution|recognized|at least|minimum)\b/g, " ")
    .replace(/\b(work )?experience\b|\bcombination of education and experience\b/g, " XP ")
    .trim();
  if (left.replace(/\bXP\b/g, "").trim()) return null;
  return { level: asked, orHigher: /\bor (higher|above|greater|more)\b|\bat least\b|\bminimum\b/.test(rest), orExperience: /\bXP\b/.test(left) };
}

/**
 * "Do you have experience with Salesforce?", "Do you have any prior
 * experience in retail or hospitality?": the things asked about, and
 * whether any one of them is enough ("or") or all are ("and"). Null for
 * anything with a number, a time, a level, or "this", "similar", "such".
 * On a key.
 */
export function experienceTerms(k) {
  const m = String(k ?? "").match(/^(?:do you have|have you had|do you possess)(?: any)?(?: prior| previous| professional| hands on| direct| practical| working| demonstrated)? experience (?:with|using|in|working with|working in) (.{2,60})$/);
  if (!m) return null;
  const rest = m[1].replace(/^(a|an|the) /, "");
  if (/\d|\b(this|that|these|those|similar|such|related|relevant|comparable|equivalent|following|above|below|our|your|role|position|job|years?|months?|level|environment|setting|capacity|field|industry|area)\b/.test(rest)) return null;
  const any = / or /.test(rest);
  const terms = rest.split(/ or | and |, /).map((t) => t.replace(/^(a|an|the) /, "").trim()).filter(Boolean);
  if (!terms.length || terms.length > 4 || terms.some((t) => t.length < 2 || t.split(" ").length > 4)) return null;
  if (/ and /.test(rest) && any) return null;
  return { terms, any };
}

/**
 * A thing the question names as a name (a product, a tool, a language:
 * "Salesforce", "SQL", "C++"), as the question writes it; null for a
 * plain word ("sales", "retail"), which a resume can use without the
 * experience being asked about ("weekly sales reports").
 */
function namedAs(question, term) {
  const words = String(term).split(" ").filter(Boolean).map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
  if (!words.length) return null;
  const m = String(question ?? "").match(new RegExp(`(?<![A-Za-z0-9])${words.join("[^A-Za-z0-9+#]+")}[+#]*(?![A-Za-z0-9])`, "i"));
  if (!m || !/[A-Z0-9+#]/.test(m[0])) return null;
  return m[0];
}

/** Whether the resume names a thing exactly as the question writes it, as a word or words of its own. */
function resumeNames(resume, raw) {
  const words = String(raw).split(/[^A-Za-z0-9+#]+/).filter(Boolean).map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
  if (!words.length) return false;
  return new RegExp(`(?<![A-Za-z0-9])${words.join("[^A-Za-z0-9+#]+")}(?![A-Za-z0-9+#])`).test(String(resume ?? ""));
}


// A notice, a policy or an attestation acknowledged before an application
// can go at all (the rules answer it: apply.mjs answerQuestion). Here only
// which line of a list says the same agreement: "I acknowledge", "I have
// read and agree", "I understand and accept". Never consent to being
// marketed to, texted or kept in a talent community. On a key.
const ACK = /\b(acknowledge|acknowledgement|acknowledgment|attest|attestation|certify|i agree|agree to|have read|read and understood|read and understand|privacy (policy|notice|statement)|terms (of use|and conditions)|candidate privacy|data (processing|protection)|accurate and complete|true and complete|true and correct)\b/;
const MARKETING = /\b(text messages?|sms|marketing|newsletters?|talent (community|network|pool)|job alerts?|promotional|future (opportunities|openings|roles)|contact me about|keep (my|your) (information|resume|details))\b/;
const ACK_WORDS = ["read", "reviewed", "understood", "understand", "agree", "agreed", "acknowledge", "acknowledged", "accept", "accepted", "consent", "certify", "confirm", "attest", "the", "above", "statement", "terms", "conditions", "policy", "notice", "information", "provided", "accurate", "true", "complete", "correct"];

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
  const needs = yn(p?.needs_sponsorship); // never inferred from a citizenship (decision 4b, 1 Dec 2026)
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
  const topic = topicOf(q, posting?.company ?? "");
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
    // "Are you a citizen of <countries>", none of them the one on file, and
    // the person said they hold no other (countries.mjs; answerpath.mjs).
    const other = noOtherCitizenship(q, p);
    if (other) return det(fitAnswer(other, lines, q), "no citizenship but the one on file, as the person said") ?? person("no other citizenship, against a list that does not say it plainly");
    const c = String(p.citizenship ?? "").trim();
    if (!c || !aboutUS(q, p)) return person("citizenship not on file, or another country's");
    if (/^\s*(are|is) you (a )?(us|american) citizen\b|\bare you a citizen of (the )?us\b/.test(k)) {
      // "A U.S. citizen, a lawful permanent resident, or a protected individual?" (a beta tester's Questions page,
      // 6 Dec 2026): a citizen says Yes; anyone else may be one of the others, which the citizenship does not say.
      const orOthers = /\b(permanent resident|green card|lawful permanent|protected individual|refugee|asylee|u s national|noncitizen national)\b/.test(k);
      if (orOthers && !usCitizen(p)) return person("a citizen or a permanent resident or a protected individual: the citizenship on file says only that it is not the United States");
      return det(fitAnswer(usCitizen(p) ? "Yes" : "No", lines, q, usWords), "citizenship on file") ?? person("citizenship against a list that does not say it plainly");
    }
    if (onlyUS(p) && /\b(which|what)\b[^?]{0,40}\bcountr(y|ies)\b|\bcountry of citizenship\b|\bcitizenship\b$/.test(k)) {
      const i = optionMeaning(lines, "United States", "country");
      return det(i >= 0 ? lines[i] : null, "citizenship on file") ?? person("citizenship against a list without the United States");
    }
    return person("citizenship asked in a way the record does not settle");
  }

  if (["selfid", "clearance", "criminal", "age", "prior", "termination", "conflict", "restrictive"].includes(topic)) {
    // Only what the person said, or the rules settle, in this list's own words.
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

  // "Do you have a bachelor's degree?": the level on file against the level
  // asked. Yes where the level on file (or read off the resume) reaches it;
  // No only where the level on file is below it and the question takes no
  // experience in its place. Nothing on file: the person's.
  const inHand = want !== null && want !== undefined && String(want).trim() !== "";
  if (topic === "hasdegree" && !inHand) {
    const asked = degreeAsked(k);
    const onFile = degreeLevel(p.education_level);
    const have = onFile ?? facts.degree ?? null;
    if (have && LEVELS.includes(have)) {
      // The level itself, or one that cannot be had without it: a degree
      // above high school, a doctorate or master's above a bachelor's.
      // "An associate's degree?" of a bachelor's is not always so.
      const h = LEVELS.indexOf(have), a = LEVELS.indexOf(asked.level);
      // High school only as "a diploma or GED", "or equivalent", "or
      // higher": a diploma is not a GED, and either may be the one held.
      const hsEither = /\b(or ged|ged or|or equivalent|or higher|or above)\b/.test(k);
      const holds = asked.level === "highschool" ? hsEither && h >= a : h === a || (h > a && (asked.orHigher || asked.level === "bachelor"));
      if (holds) return det(fitAnswer("Yes", lines, q), "the level of education on file reaches the one asked") ?? person("a level of education against a list that does not say it plainly");
      if (h > a) return person("a level of education above the one asked, which need not include it");
      if (onFile && !asked.orExperience && !IN_PROGRESS.test(key(p.education_level))) return det(fitAnswer("No", lines, q), "the level of education on file is below the one asked") ?? person("a level of education against a list that does not say it plainly");
    }
    return person("a level of education the record does not settle");
  }

  // "Do you have experience with Salesforce?": Yes where the person's own
  // resume names it; never No for a resume that does not (they may have it
  // and not have written it): the model reads the resume for that.
  if (topic === "experience" && !inHand && !personOnly(q)) {
    const asked = experienceTerms(k);
    const resume = String(p.resume_text ?? "");
    const raw = asked.terms.map((t) => namedAs(q, t));
    const named = raw.filter((r) => r && resumeNames(resume, r));
    if (resume.trim() && raw.every(Boolean) && (asked.any ? named.length > 0 : named.length === asked.terms.length)) {
      const hit = fitAnswer("Yes", lines, q);
      if (hit) return det(hit, "the resume names what is asked about");
    }
  }

  // An answer already in hand, where one line means it; never forced into one that does not.
  if (want !== null && want !== undefined && String(want).trim() !== "") {
    if (wantFrom === "generated") {
      // Written for some list earlier: used only where this list has the very line.
      const kw = key(want);
      const same = lines.filter((o) => key(o) === kw);
      if (same.length && !personOnly(q)) return { pick: same[0], route: "saved", rule: "an earlier pick, the same line in this list" };
    } else {
      // An acknowledgement's line may say what is agreed to ("I have read
      // and agree to the privacy notice"): those words are the question's own.
      const hit = fitAnswer(want, lines, q, topic === "ack" ? [...usWords, ...ACK_WORDS] : usWords);
      if (hit) return { pick: hit, route: wantFrom === "confirmed" ? "saved" : "deterministic", rule: "the answer on file, in this list's words" };
    }
  }

  if (personOnly(q)) return person("a fact only the person has");
  if (PREFERENCE.test(k)) return person("a preference only the person has");
  return { pick: null, route: "model", rule: "nothing on file settles it" };
}

// ---------------------------------------------------------------------------
// The person's own answers, across the wordings of one question.
//
// A saved answer is found by the question's words (normalize.mjs
// answerIndex): "Gender" and "What is your gender?" are two questions to
// it, and the person was asked both. A few questions have one meaning
// however a form words them, and the same answer whatever the employer,
// the role or the list: those are matched by meaning here, and only those.
// Never a question about the employer asking, a preference, a fact that
// changes with the posting's country, two questions in one, or anything
// the model or the rules wrote: only what the person said. Two of the
// person's answers that differ for one meaning answer nothing. The list
// still decides: the answer is used only where one of its lines means it
// (chooseByMeaning, "confirmed").
// ---------------------------------------------------------------------------

const SELF_ID_FILLER = /\b(please|select|indicate|choose|identify|what is|whats|your|voluntary|self|identification|optional|one|status|the|following|which|best|describes|you|are|do|of|from|list|below)\b/g;

/** One meaning of a question that every wording of it shares, or null. */
export function meaningKey(question, company = "") {
  const k = questionKey(question, company);
  if (!k || k.length < 3) return null;
  const topic = topicOf(question, company);
  if (topic === "compound" || OTHER_COUNTRY.test(k) || /\bthis employer\b/.test(k)) return null;
  if (topic === "workauth" && !SPONSOR.test(k) && /\bus\b/.test(k) && !/\b(not|without|unless)\b/.test(k)) return "workauth:us";
  if (topic === "sponsorship" && /\bus\b/.test(k) && /\b(now or in the future|now or at any time in the future|currently or in the future|now or will you in the future)\b/.test(k) && !/\b(not|without|unless)\b/.test(k)) return "sponsorship:us:now-or-later";
  if (topic === "age") {
    const a = ageThreshold(String(question ?? ""));
    if (a && !a.under && (a.n === 18 || a.n === 21) && k.split(" ").length <= 12) return `age:${a.n}+`;
    return null;
  }
  if (topic === "selfid") {
    const rest = k.replace(SELF_ID_FILLER, " ").replace(/\s+/g, " ").trim();
    if (/^(gender|gender identity)$/.test(rest)) return "selfid:gender";
    if (/^(race|ethnicity|race ethnicity|ethnicity race|racial ethnic|race and ethnicity|ethnic background)$/.test(rest)) return "selfid:race";
    if (/^(hispanic or latino|hispanic latino|hispanic latino a|hispanic or latino a|latino hispanic)$/.test(rest)) return "selfid:hispanic";
    if (/^(protected veteran|protected veteran classification|veteran protected)$/.test(rest)) return "selfid:protected-veteran";
    if (/^(veteran|military veteran)$/.test(rest)) return "selfid:veteran";
    if (/^(disability|disability self|have a disability|disabled)$/.test(rest)) return "selfid:disability";
    return null;
  }
  if (/^(are you )?(willing|able and willing|willing and able) to (undergo|submit to|consent to|complete)( a| an| any)?( pre employment)? background (check|screen|screening|investigation)s?$/.test(k)) return "background:consent";
  return null;
}

/**
 * The person's own answers by meaning (meaningKey): find(question) is the
 * one answer they gave to that meaning in any wording, or null. Rows the
 * person said (provenance "person") only.
 */
export function memoryIndex(rows, company = "") {
  const by = new Map();
  const clash = new Set();
  for (const r of rows ?? []) {
    // Only what the person said (answers.provenance "person"): not a rule's
    // answer from the profile, not an assumption, not the model's.
    if (!r || r.provenance !== "person" || machineAssumed(r)) continue;
    const a = r.answer;
    if (a === null || a === undefined || String(a).trim() === "") continue;
    const m = meaningKey(r.question || r.q_key, company);
    if (!m) continue;
    if (by.has(m) && key(by.get(m)) !== key(a)) clash.add(m);
    else by.set(m, a);
  }
  for (const m of clash) by.delete(m);
  return {
    find(question) {
      const m = meaningKey(question, company);
      return m && by.has(m) ? by.get(m) : null;
    },
  };
}

/**
 * Whether a question is about the employer asking (worked here before, a
 * relative here, "this company"): its answer is that employer's alone.
 */
export function aboutEmployer(question, company = "") {
  return /\bthis employer\b|\b(for|with|by|at) us\b|\b(work|worked|working|employed|employees?) here\b|\bour (company|organization|organisation|firm|business|stores?|locations?|team|subsidiar\w*|affiliat\w*)\b/.test(questionKey(question, company));
}

/**
 * The saved answers that may answer a question about this employer: those
 * given where the question named it. "Have you ever worked for this
 * company?" answered for one employer is not an answer for the next.
 */
export function savedForEmployer(rows, company = "") {
  const firm = String(company ?? "").trim();
  if (firm.length < 3) return [];
  return (rows ?? []).filter((r) => {
    const raw = String(r?.question || r?.q_key || "");
    return questionKey(raw, firm).includes("this employer") && !questionKey(raw, "").includes("this employer");
  });
}
