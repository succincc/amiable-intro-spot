/**
 * The answer path: the one order every form question is answered in, and
 * the one item the person is asked where nothing on the record settles it.
 *
 * For each question, in this order:
 *  1. the person's own answer to it (provenance "person"), where it fits
 *     this question and this list;
 *  2. what the record settles (knowledge.mjs: years from dated jobs, a
 *     degree, a licence, a start date, two conditions one at a time, pay
 *     and self-identification from the person's standing choices), with
 *     its derivation;
 *  3. a safe deduction (this file and factgate.mjs): prior employment with
 *     this employer is "Yes" where the person's own work history names it
 *     (or a known other name of it); "No" only where the person said their
 *     resume lists every employer (statement resume_complete, or the standing
 *     answer unlisted_employers, which the owner's default of 5 Dec 2026 takes
 *     as "none" until the person says otherwise: history.mjs, standing.mjs)
 *     and it names none of them; a relative at this employer "No" only where the person
 *     said none works for an employer they apply to (statement relatives);
 *     a citizenship of the countries a form lists "No" only where the
 *     person said they hold none but the one on file (statement
 *     other_citizenship) where the list does not name the one on file;
 *  4. a written answer from the resume and the posting (ats.mjs
 *     composeAnswer without a model; the applier asks a free model first);
 *  5. validated against the question and the form's own list: an answer no
 *     line of the list says is no answer;
 *  6. filled (the applier);
 *  7. otherwise the person is asked ONE thing, the same for every wording
 *     and employer where one answer settles them all (askOf): a statement,
 *     a profile fact, a knowledge item, a self-identification choice, and
 *     only then the question itself.
 *
 * Never a guess about who the person is: self-identification, citizenship,
 * sponsorship, clearance, disability, veteran status, criminal history,
 * prior employment without the statement, dismissal, a conflict of interest
 * or a non-compete come only from the person's own words, here as there.
 *
 * Pure: nothing printed, read or written. The applier (apply.mjs) asks
 * deduce() inside its answerQuestion and answerableNow() once a round; the
 * reporter (answerreach.mjs) asks planPosting() of production's parked
 * postings, in counts. The panel's review groups the same wordings into the
 * same one item (src/lib/answerpath.ts), held to the same examples
 * (loadtest/answer-path.json).
 */
import { commutableAnswer } from "./commutable.mjs";
import { withoutMachineTail } from "./labeltail.mjs";
import { itemCut, WHOLE_RE } from "./stopwords.mjs";
import { mayName } from "./employerfamily.mjs";
import { priorFamily, useSameFirm } from "./priorfamily.mjs";
import { placedByAgency, agencyEntry, staffingAgency } from "./agency.mjs";
import { standingOf, standingWithDefaults } from "./standing.mjs";
import { AFFILIATIONS_KEY, affiliationsOf, relativeAt } from "./affiliations.mjs";
import { scopedRelationAnswer, scopedRelationNeeds } from "./contacts.mjs";
import { withExceptions } from "./history.mjs";
import { workAvailability, asksAvailability, availabilityPicks, availabilityAnswer, availabilityTimes, availabilityDaysTimes, travelAnswer } from "./availprofile.mjs";
import { questionKey } from "./normalize.mjs";
import { resumeRoles, knowledgeAnswer, askableOf } from "./knowledge.mjs";
import { windowOf, windowSays } from "./priorwindow.mjs";
import { statementFor, statementAnswer, factOfQuestion, FACT_ITEM } from "./factgate.mjs";
import { fitAnswer, topicOf, sponsorshipNowOrLater, chooseByMeaning, statusList, authorizedLine } from "./options.mjs";
import { isCompound, aboutUS, postingCountry, askedPart } from "./screening.mjs";
import { selfIdCategory } from "./selfid.mjs";
import { composeAnswer, requirementTerms } from "./ats.mjs";
import { citizenshipAsked, citizenshipOnFile } from "./countries.mjs";
import { soundAnswer } from "./untrusted.mjs";
import { cleanLabel, notApplicationField, priorPhraseQuestion } from "./formintel.mjs";
import fs from "node:fs";

// The data (employers known by several names; the names of countries are
// read by countries.mjs), kept out of the source so none of it becomes a
// word the logs may print.
const DATA = (() => {
  try { return JSON.parse(fs.readFileSync(new URL("./data/answer-path.json", import.meta.url), "utf8")); } catch { return { families: [], countries: {} }; }
})();

/**
 * When resume_complete's wording came to name the larger company an
 * employer belonged to (30 Nov 2026). A "No" to "employed by X or any of its
 * companies" rests on that wording: an answer given before it was not
 * asked that, and settles only the questions about the employer itself.
 */
export const GROUP_WORDING_AT = "2026-11-30T14:00:00Z";
// "Are you under 18?" turns the fact round; "the age of majority under applicable law (18 or older)" does not
// (6 Dec 2026: a member over 18 was answered No there). The under-words must name the age itself.
export const UNDER_AGE = /\b(under|younger than|below|less than)\s+(the\s+)?(legal\s+)?(age\s+(of\s+)?)?(\d{2}|eighteen|majority)\b/;

/** The statements this file adds to factgate.mjs's four: asked once, each settling every wording. */
export const MORE_STATEMENTS = {
  relatives: "Does a relative or a member of your household work for any employer you apply to through ApplyNow? (Answer Yes if you are not sure: each employer's question then comes to you.)",
  other_citizenship: "Do you hold the citizenship of any country other than the one in your profile?",
  licences_complete: "Does your resume list every professional licence, registration and certification you hold (for example a state insurance licence or a FINRA registration)?",
};

// ---------------------------------------------------------------------------
// Employers, by name
// ---------------------------------------------------------------------------

/**
 * Employers known under more than one name: the same employer, its parent,
 * or a company it owns. National firms only, from public record; used to
 * read "have you worked for X" against a work history that names X another
 * way. Never a list of anybody's own employers.
 */
export const EMPLOYER_FAMILIES = DATA.families;
export { citizenshipAsked };

const FIRM_NOISE = new Set(["the", "and", "of", "inc", "incorporated", "llc", "llp", "lp", "ltd", "limited", "plc", "corp", "corporation", "company", "co", "group", "holdings", "this", "employer"]);

/** An employer's name as words, without what a name adds round it ("Inc.", "The", "LLP"). */
export function firmWords(name) {
  return questionKey(name).split(" ").filter((w) => w && !FIRM_NOISE.has(w));
}
const joined = (words) => words.join(" ");

/** Whether `words` occur, whole and in order, in `text` (both as firmWords / questionKey read them). */
function hasWords(textWords, words) {
  if (!words.length) return false;
  for (let i = 0; i + words.length <= textWords.length; i++) if (words.every((w, j) => textWords[i + j] === w)) return true;
  return false;
}

/** Every name an employer is known by: its own, and its family's (EMPLOYER_FAMILIES), as word lists. */
export function namesOf(names) {
  const out = [];
  const add = (w) => {
    if (w.length && !out.some((o) => joined(o) === joined(w))) out.push(w);
  };
  for (const n of names) {
    const w = firmWords(n);
    add(w);
    for (const fam of EMPLOYER_FAMILIES) {
      const fw = fam.map(firmWords);
      if (fw.some((f) => joined(f) === joined(w) || (f.length >= 2 && hasWords(w, f)) || (w.length >= 2 && joined(f).length >= 4 && hasWords(f, w)))) fw.forEach(add);
    }
  }
  return out;
}

/** The names of one and the same employer (data aliases), for each name given: never a company it owns or one it belongs to. */
export function aliasesOf(names) {
  const out = [];
  const add = (w) => { if (w.length && !out.some((o) => joined(o) === joined(w))) out.push(w); };
  for (const n of names) {
    const w = firmWords(n);
    add(w);
    for (const group of DATA.aliases ?? []) {
      const gw = group.map(firmWords);
      if (gw.some((g) => joined(g) === joined(w))) gw.forEach(add);
    }
  }
  return out;
}

/** The companies an employer owns, where a name given is the one heading its family (or another name of it): for a question about "X or any of its companies". */
export function ownedBy(names) {
  const own = aliasesOf(names).map(joined);
  const out = [];
  for (const fam of EMPLOYER_FAMILIES) {
    const fw = fam.map(firmWords);
    if (fw.length && own.includes(joined(fw[0]))) for (const w of fw) if (!out.some((o) => joined(o) === joined(w))) out.push(w);
  }
  return out;
}

/** One employer identity: exact normalized name or a recorded alias, never a substring or a parent company. */
export function sameFirm(a, b) {
  const wa = firmWords(a);
  const wb = firmWords(b);
  if (!wa.length || !wb.length) return false;
  if (joined(wa) === joined(wb)) return true;
  const fa = aliasesOf([a]).map(joined);
  return aliasesOf([b]).some((n) => fa.includes(joined(n)));
}

useSameFirm(sameFirm);

/** Whether two writings may be one employer without proof (a word prefix, one family): never a Yes, and never a No. */
export function nearFirm(a, b) {
  const wa = firmWords(a);
  const wb = firmWords(b);
  if (!wa.length || !wb.length) return false;
  const [s, l] = wa.length <= wb.length ? [wa, wb] : [wb, wa];
  if (s.every((w, i) => l[i] === w) && joined(s).length >= 2) return true;
  const fa = namesOf([a]).map(joined);
  return namesOf([b]).some((n) => fa.includes(joined(n)));
}

const GENERIC_TAIL = new Set(["bank", "health", "healthcare", "financial", "services", "us", "usa", "america", "international", "global", "corporate", "worldwide", "enterprises", "systems", "technologies", "solutions"]);

/** Every writing of the posting's employer a question may use: its names, its family's, and its name without a generic last word ("M&T" for "M&T Bank"). */
export function employerNames(company) {
  const own = firmWords(company);
  const out = namesOf([company]);
  const t = own.slice();
  while (t.length > 1 && GENERIC_TAIL.has(t[t.length - 1])) t.pop();
  if (t.length && t.join(" ") !== own.join(" ") && t.join("").length >= 2) out.push(t);
  return out;
}

/** Whether a question (as a questionKey) names the posting's employer, as "this employer" or another of its writings. */
export function namesEmployer(k, company) {
  if (/\bthis employer\b/.test(k)) return true;
  if (!firmWords(company).length) return false;
  const words = firmWords(k);
  return employerNames(company).some((n) => hasWords(words, n));
}

/**
 * The employers on the person's own work history: the experience rows on
 * file, and the jobs their resume dates. Each { name, current }.
 */
export function workHistory(roles = [], resume = "", now = new Date()) {
  const out = [];
  const seen = new Set();
  const add = (name, end, line = false) => {
    const w = firmWords(name);
    if (!w.length || seen.has(joined(w))) return;
    seen.add(joined(w));
    out.push({ name: String(name), words: w, line, current: /^(present|current|currently|now|today|ongoing|to date|till date)$/i.test(String(end ?? "").trim()) || end === null || end === "" });
  };
  for (const r of roles ?? []) if (r?.company) add(r.company, r.end_date);
  let read = [];
  try { read = resumeRoles(resume, now); } catch { read = []; }
  for (const r of read) {
    if (r.company) add(r.company, r.end_date);
    // A dated line with no employer read apart: its words, title and all.
    else if (r.line) add(r.line.replace(/\b(19|20)\d\d\b.*$/, ""), r.end_date, true);
  }
  return out;
}

/**
 * Whether a work-history entry is this employer under one of its names:
 * the same words; a name of two words or more inside the entry's (or the
 * entry's inside it); and, for a line whose employer was not read apart
 * from its title, only a name of two words or more that the line starts
 * with. A one-word name ("Delta") is never read inside a longer one
 * ("Delta Air Lines"), nor inside a job title.
 */
export function historyNames(h, n) {
  if (joined(h.words) === joined(n)) return true;
  if (h.line) return n.length >= 2 && n.every((w, i) => h.words[i] === w);
  return (n.length >= 2 && hasWords(h.words, n)) || (h.words.length >= 2 && hasWords(n, h.words));
}

// ---------------------------------------------------------------------------
// Prior employment with this employer
// ---------------------------------------------------------------------------

/** Whom a prior-employment question names, read with its employer; "us" and "we" are the employer. */
function employmentKey(question, company) {
  return questionKey(question, company)
    .replace(/\b(with|for|by|at|to|of) us\b/g, "$1 this employer")
    .replace(/\b(our|the) (bank|organization|organisation|group|firm|company)\b/g, "this employer")
    .replace(/\bthis employer s\b/g, "this employer")
    // "Are you currently (now) or have you ever (previously) been employed by X": now or
    // before, the same as "ever" (which takes in now): read as that.
    .replace(/\bthe this employer\b/g, "this employer")
    .replace(/^(?:are|were) you (?:currently|presently|now) or have you (?:ever |previously |at any time )*(?:been )?(?=(?:employed|worked|an? (?:employee|contractor))\b)/, "have you ever been ")
    // "Do you now (work) or have you ever worked at or for X": the same.
    .replace(/^do you (?:currently |presently |now )(?:work )?or have you (?:ever |previously |at any time )*(?=(?:been employed|worked)\b)/, "have you ever ")
    .replace(/^have you ever been worked\b/, "have you ever worked")
    // "any of the X Family of Companies" (Workday): X and its companies, as
    // "X or any of its companies" reads (mx/answers, 30 Nov 2026).
    .replace(/\b(?:any (?:of )?)?(?:the )?this employer family of (?:companies|brands|businesses)\b/g, "this employer or any of its family of companies");
}

const FOLLOW_UP = /\b(explain|describe|details?|reason|why|when|where|which|what|list|provide|if so|if yes|please (state|indicate|specify)|dates?|name of|employee (id|number)|manager|supervisor|department|location|position|title)\b/;
const NOT_EMPLOYMENT = /\b(applied|interview\w*|referred|relatives?|family|household|related to|spouse|partner|competitor|client|customer|vendor|supplier|agency|government|federal|state of|public|military|union|board|director|officer|shareholder|stock|investor|volunteer\w*|student|school|university|college)\b/;
const CAPACITY_WORDS = new Set(["a", "an", "or", "and", "as", "former", "current", "regular", "full", "part", "time", "seasonal", "temporary", "temp", "contingent", "contract", "employee", "employees", "worker", "workers", "contractor", "contractors", "consultant", "consultants", "intern", "interns", "extern", "externs", "apprentice", "trainee", "co", "op", "coop", "staff", "member", "team", "associate", "in", "any", "capacity", "other", "otherwise", "before", "previously", "past", "the", "ever", "now", "currently", "of", "either", "including"]);
const NOT_A_NAME = new Set(["in", "last", "past", "months", "month", "years", "year", "since", "during", "within", "before", "after", "as", "when", "while", "capacity", "previously", "ever", "currently", "now", "time", "any", "your", "you", "if", "who", "which", "where"]);
const GROUP_TAIL = /\s+(?:or|and|and or|including)?\s*(?:any|one|1)?\s*(?:of\s+)?(?:its|their|our|the|either compan(?:y s|ys)|each compan(?:y s|ys)|both companies|these companies)\s+(?:(?:current|former|affiliated|related|subsidiary|parent|sister|member|operating)\s+)?(?:companies|company|subsidiaries|subsidiary|affiliates|affiliated companies|affiliate|divisions|brands|business units|entities|group companies|banks|family of companies)(?:\s+(?:or|and)\s+(?:affiliates|subsidiaries|divisions|brands|entities|companies))?(?:\s+or\s+(?:any\s+)?(?:predecessor|successor)\s+\w+)?\b/;

/**
 * What a prior-employment question asks, or null where it is not one this
 * reads with certainty: { names, group, variant } — the employer's names,
 * whether it also asks of the employer's other companies, and which way:
 * "any" (employed or engaged there in any capacity, ever or before),
 * "current" (works there now), "capacity" (only as a contractor, an
 * intern, a contingent worker: what a work history does not say).
 */
/**
 * The question a field asks, where its label goes on after it with only an
 * instruction for the fields that follow ("If yes, please complete the
 * section below"), or with the same question read twice (a label and its
 * description): { text, followUp }. Anything else after it (another
 * question, a condition) leaves the label whole. mx/answers, 30 Nov 2026.
 */
const INSTRUCTION = /^(if (yes|no|so|applicable|you (answered|selected|select|checked) yes)|please (complete|provide|list|enter|include|proceed|continue|skip|answer|indicate|fill|add|note|select)|(select|choose) (one|yes or no)|required)\b/;
// Only an instruction about the fields that follow (the details go there), never one asking for them in this field.
const OTHER_FIELDS = /\b(below|next (question|section|page|step)|following (section|sections|questions|fields)|proceed|continue|skip)\b/;
const THIS_FIELD = /\b(list|dates?|when|where|explain|describe|details? here|in this (field|box|space)|here)\b/;
export function coreQuestion(question, company = "") {
  const raw = String(question ?? "");
  const at = raw.indexOf("?");
  if (at < 0) return twice(raw, company);
  const first = raw.slice(0, at + 1);
  const fk = questionKey(first, company);
  let rest = questionKey(raw.slice(at + 1), company);
  if (!rest) return { text: raw, followUp: false };
  // The same question again, once or more (a label read twice).
  while (fk && rest.startsWith(fk)) rest = rest.slice(fk.length).trim();
  if (!rest) return { text: first, followUp: false };
  // asr/qz: what follows is only the form telling its current employees to apply internally ("current employees:
  // please apply via your internal account instead", "if you currently work for X please close this application and
  // apply via the internal career site"): it asks nothing, and the question is the first.
  if (INTERNAL_APPLY.test(rest) && !/\b(if (yes|so)|please (provide|list|enter|explain|describe|state|give)|when|where|dates?)\b/.test(rest)) return { text: first, followUp: false };
  // The same again after a word or two (a name, "required"), perhaps cut short.
  {
    const rw = rest.split(" ");
    for (let j = 0; j <= 3 && j < rw.length; j++) {
      const again = rw.slice(j).join(" ");
      if (rw.length - j >= 6 && `${fk} `.startsWith(`${again} `) && !BETWEEN_NOT.test(rw.slice(0, j).join(" "))) return { text: first, followUp: false };
    }
  }
  return INSTRUCTION.test(rest) && OTHER_FIELDS.test(rest) && !THIS_FIELD.test(rest) ? { text: first, followUp: true } : twice(raw, company);
}

const INTERNAL_APPLY = /\bapply (via|through|on|using) (your |the |our )?internal\b|\binternal (career|careers|job|jobs|website|site|portal|account)\b/;

// A label read twice with a word or two between the copies (a name, "required"):
// the question as far as both copies say it, where what lies between holds
// no time, condition or figure. Otherwise the label as it is.
const BETWEEN_NOT = /\b(in|last|past|months?|years?|since|during|within|before|after|as|when|while|if|unless|except|excluding|not|only|or|and|any|other)\b|\d/;
function twice(raw, company) {
  const w = questionKey(raw, company).split(" ");
  for (let i = 6; i + 6 <= w.length; i++) {
    if (w.slice(i, i + 6).join(" ") !== w.slice(0, 6).join(" ")) continue;
    let n = 0;
    while (n < i && i + n < w.length && w[n] === w[i + n]) n++;
    const between = w.slice(n, i);
    if (n >= 6 && between.length <= 3 && !BETWEEN_NOT.test(between.join(" "))) return { text: w.slice(0, n).join(" "), followUp: false };
  }
  return { text: raw, followUp: false };
}

/** One capacity named for the work asked about ("as a seasonal employee", "in a temporary capacity"); a list that begins with plain employment ("as an employee, intern or contractor") is not one. */
export const CAPACITY_QUALIFIER = /\b(?:as|in) (?:an? |any )?(?:[a-z]+ (?:or|and|and or) )*(?:seasonal|temporary|temp|part time|parttime|full time|contract|contingent|hourly|salaried|regular|permanent|per diem|casual|union|w 2|1099|intern|interns|co op|coop|student|apprentice|trainee|freelance)\b/;

/** BROAD: another way of having worked there offered beside a capacity ("employed by, worked as a contractor, or otherwise provided services"). */
const BROAD = /\b(employed|or otherwise|provided (?:any )?services|performed (?:any )?services|in any capacity|any capacity)\b/;
/** Whether the question asks of one capacity only: named after the employer ("X as a seasonal employee"), or before it with no broader way offered. */
export function capacityOnly(head = "", tail = "") {
  // After the employer, only right after it ("X as a seasonal employee"); "X or engaged as a contractor", "X (including as an intern)" offer more, never less.
  return CAPACITY_QUALIFIER.exec(String(tail).trim())?.index === 0 || (CAPACITY_QUALIFIER.test(head) && !BROAD.test(head.replace(CAPACITY_QUALIFIER, " ")));
}

/**
 * Operation Zero Blockers (agent 1): the wordings of prior employment the strict reader below
 * does not read (priorfamily.mjs) are recognized as that question, so they group under the one
 * statement (askOf) and are counted as prior employment (leftKind, the backlog analyzer), but
 * NOT answered yet: e2e run 46764767219 showed the live applier does not fill them, so a posting
 * released on them was parked again (and one pressed with the box empty). Answering them waits
 * for the applier side (agent RUN); deducePrior reads only the strict reader.
 */
export function priorEmployment(question, company = "") {
  return priorEmploymentStrict(question, company) ?? priorFamily(question, company);
}

export function priorEmploymentStrict(question, company = "") {
  // fc-int2: "Previous employment with X or its affiliates", written as a phrase, is the question it stands for (formintel.mjs).
  const phrased = priorPhraseQuestion(question);
  if (phrased) return priorEmploymentStrict(phrased, company);
  const core = coreQuestion(question, company);
  const k = employmentKey(core.text, company);
  const former = k.match(/^are you (?:a |an )?(?:former|previous|past) employee (?:of|at|with) (.+)$/);
  if (former) return priorEmploymentStrict(`Have you previously been employed by ${former[1]}?`, company);
  // Beta acceptance (SuccessFactors canary, 5 Dec 2026): "Are you a current X employee?", the employer before the
  // word "employee", with no "of / at / by" for the reader below to find it by.
  const currentOf = k.match(/^are you (?:a |an )?(?:current|present) (.+?) (?:employee|associate|team member|staff member)$/);
  if (currentOf && !/\b(employee|of|at|with|for|or|and|previous|former|past)\b/.test(currentOf[1])) return priorEmploymentStrict(`Are you currently employed by ${currentOf[1]}?`, company);
  if (!k || !/^(have|had|were|are|did|do|has|is) you\b/.test(k)) return null;
  if (FOLLOW_UP.test(k) || NOT_EMPLOYMENT.test(k.replace(/\bpart time\b/g, "parttime").replace(/\bfamily of (?:companies|brands|businesses)\b/g, "companies"))) return null;
  if (!/\b(employed|worked|work|working|interned|employee|contract work|contractor|consultant|contingent worker|temporary worker|provided (any )?services|performed (any )?services|done (any )?work|been engaged)\b/.test(k)) return null;
  // The employer: after the last "for / at / by / with / to", up to what
  // the form says of its other companies and of the capacity.
  let body = k;
  let group = false;
  const g = body.match(GROUP_TAIL);
  if (g) {
    group = true;
    body = `${body.slice(0, g.index)}${body.slice(g.index + g[0].length)}`.replace(/\s+/g, " ").trim();
  }
  const m = body.match(/^(.*)\b(?:for|at|by|with|to|of)\s+(.+?)$/);
  if (!m) return null;
  let entity = m[2];
  let tail = "";
  const asAt = entity.search(/\s(as|in any capacity|in the past|before|previously|ever|now|currently)\b/);
  if (asAt >= 0) {
    tail = entity.slice(asAt).trim();
    entity = entity.slice(0, asAt).trim();
  }
  if (tail && !tail.split(" ").every((w) => CAPACITY_WORDS.has(w))) return null;
  const head = m[1];
  // The lead words, before the employer, say only how and when.
  const leadWords = head.replace(/^(have|had|were|are|did|do|has|is) you\b/, "").replace(/,/g, " ").split(" ").filter(Boolean);
  const LEAD_OK = new Set([...CAPACITY_WORDS, "but", "not", "excluding", "except", "been", "employed", "worked", "work", "working", "interned", "done", "provided", "performed", "services", "service", "contract", "engaged", "by", "for", "at", "with", "to", "anytime", "at", "time", "also", "still", "presently", "recently", "within", "last", "years", "year", "months", "12", "24", "5", "3", "2", "1"]);
  if (!leadWords.every((w) => LEAD_OK.has(w))) return null;
  // Whom it names: this employer, or another writing of it.
  const residue = entity.replace(/\bthis employer\b/g, " ").replace(/\s+/g, " ").trim();
  const isThis = /\bthis employer\b/.test(entity);
  // Operation Zero Blockers: "worked with this employer products": its products, never the employer itself.
  if (isThis && /\bthis employer (?:products?|software|tools?|platforms?|systems?|equipment|technology|technologies|solutions|applications?|apis?|devices?|clients?|customers?|accounts?)\b/.test(entity)) return null;
  if (!isThis && !residue) return null;
  // The other names the question gives the employer ("X Bank, Y or Z"):
  // each a name, never a time or a condition.
  const parts = residue ? residue.split(/\s+(?:and or|or)\s+/).map((x) => x.trim()).filter(Boolean) : [];
  if (parts.length > 4 || parts.some((x) => x.split(" ").length > 5 || x.split(" ").some((w) => NOT_A_NAME.has(w)))) return null;
  if (!isThis && !(company && parts.length === 1 && (sameFirm(parts[0], company) || employerNames(company).some((name) => joined(name) === joined(firmWords(parts[0])))))) return null;
  const names = [company, ...parts].filter((n) => firmWords(n).length);
  if (!names.length) return null;
  const all = `${head} ${tail}`.replace(/\s+/g, " ").trim();
  // "a current employee" asks of now as "currently" does (a job that ended is a No to it, never a Yes).
  const current = /\b(currently|current|now|presently|still)\b/.test(all) && !/\b(ever|previously|former|before|past)\b/.test(all);
  // Only as a contractor, an intern, a contingent worker: a work history
  // does not say in which capacity a job was held.
  const plain = all.replace(/\b(worked|work|working) as an? (contractor|consultant|intern|temp|temporary worker|contingent worker|seasonal worker)\b/g, " ").replace(/\bas an? (contractor|consultant|intern|temp|temporary worker|contingent worker)\b/g, " ");
  const generic = /\b(employed|employee|worked|work|working|done (any )?work|provided (any )?services|performed (any )?services|been engaged)\b/.test(plain);
  // "but not including as a contingent worker": which capacity counts is
  // not what a work history says.
  const excludes = /\b(not including|excluding|except)\b/.test(all);
  // asr/rec3: "as a seasonal employee", "in a temporary capacity": one capacity a work history does not say; a "Yes"
  // is then the person's (a "No", never there in any capacity, stands).
  const variant = current ? "current" : generic && !excludes && !capacityOnly(head, tail) ? "any" : "capacity";
  return { names, group, variant, key: k, ...(core.followUp ? { followUp: true } : {}) };
}

/**
 * Prior employment from the record: { answer, why } or null (the person,
 * or the statement, is asked). `p` is the profile as the applier reads it,
 * with `posting_company`, `resume_text` and `statements`; `roles` the
 * experience rows on file; `statementAt` when resume_complete was said.
 */
export function deducePrior(question, p = {}, roles = [], statementAt = null) {
  const company = String(p?.posting_company ?? "");
  const q = priorEmploymentStrict(question, company);
  if (!q) return null;
  // For a "No", every name the employer's family goes by must be absent;
  // for a "Yes", only the employer itself under another name, or a company
  // it owns where the question asks of its companies too (never a sister
  // company, nor its parent).
  const names = namesOf(q.names);
  if (names.some((n) => joined(n).length < 2)) return null;
  const yesNames = [...aliasesOf(q.names), ...(q.group ? ownedBy(q.names) : [])];
  const history = workHistory(roles, p?.resume_text ?? "");
  // asr/rec2 (agency.mjs; owner, 3 Dec 2026): an entry that reads as a placement ("Adecco (assigned to X)", "X via
  // Adecco") is never direct employment at X: an unrelated staffing agency is not the employer. It is the employer
  // only where the question is about the agency itself, or the families' data makes the two one company (yesNames).
  const asksAgency = q.names.some((n) => staffingAgency(n));
  const there = history.filter((h) => yesNames.some((n) => historyNames(h, n)) && (asksAgency || !agencyEntry(h.name)));
  // Named on the work history only as a related company: theirs to say.
  if (!there.length && history.some((h) => names.some((n) => historyNames(h, n)))) return null;
  if (there.length) {
    // A "Yes" that the form follows with fields of details (dates, a manager): those are the person's.
    if (q.followUp) return null;
    if (q.variant === "any") return { answer: "Yes", why: "the person's own work history names this employer" };
    if (q.variant === "current" && there.some((h) => h.current)) return { answer: "Yes", why: "the person's work history shows them there now" };
    if (q.variant === "current" && p?.statements?.resume_complete === "Yes") return { answer: "No", why: "the work history shows the job there ended, and the person said it is complete" };
    return null;
  }
  // Named anywhere else on the resume (a client, a project): theirs to say.
  const words = questionKey(p?.resume_text ?? "").split(" ");
  if (names.some((n) => joined(n).length < 3 || hasWords(words, n))) return null;
  // apx/ans (QA-D2): another spelling, initials or a short form of any of its names (Wal-Mart, HP, BofA): theirs to say.
  if (q.names.some((n) => mayName(p?.resume_text ?? "", n))) return null;
  if (p?.statements?.resume_complete !== "Yes") return null;
  if (q.group && !(statementAt && Date.parse(statementAt) >= Date.parse(GROUP_WORDING_AT))) return null;
  return { answer: "No", why: "the person said their resume lists every employer, and it names none of this employer's" };
}

// ---------------------------------------------------------------------------
// A relative at this employer; a citizenship of the countries a form lists
// ---------------------------------------------------------------------------

/** What the standing answer on relatives does not speak to: the past, and anyone but relatives and household. */
export const RELATIVE_NOT_NOW = /\b(friends?|acquaintances?|know anyone|know someone|personal (or professional )?relationships?|close personal|professional relationships?|personal connections?|ever|previously|formerly|former|in the past|past|used to|been employed|were employed|was employed|has worked|have worked|had worked|retired)\b/;
/** A question that reaches the employer's companies, not the employer alone. */
const RELATIVE_GROUP = /\b(subsidiar\w*|affiliat\w*|parent|sister compan\w*|family of (?:companies|brands|businesses)|group compan\w*|its (?:companies|brands|divisions|entities|businesses)|related (?:companies|entities|organizations?))\b/;

/** Whether a question asks if a relative or household member works for this employer (one yes or no). */
export function asksRelatives(question, company = "") {
  // asr/rec3: "works here" is this employer; "is anyone in your family ..." asks the same as "is any member ...".
  const k = employmentKey(question, company).replace(/\b(works?|working|employed|employees?) here\b/g, "$1 at this employer").replace(/\b(family member|member of your family|members of your family)\b/g, "relative");
  if (!/^(do|does|are|is|have|has) (you|any|anyone|anybody|someone)\b/.test(k)) return false;
  if (/\b(explain|describe|details?|name|names|relationship|list|provide|if so|if yes|please (state|indicate|specify)|conflict|financial|interest|referred|government|official|competitor|client|customer|vendor|supplier)\b/.test(k)) return false;
  // asr/rec3 (owner's P0, 3 Dec 2026): the person's standing answer says who works there NOW, of their relatives and
  // household. A question about the past ("ever been employed", "previously", "former") or about friends is another
  // question: never answered from it.
  if (RELATIVE_NOT_NOW.test(k)) return false;
  if (!/\b(relatives?|family members?|immediate family|household|related to (anyone|an employee|any employee|someone|a current|any current)|spouse|domestic partner|significant other)\b/.test(k)) return false;
  if (!/\b(works?|working|employed|employee|employees)\b/.test(k)) return false;
  return namesEmployer(k, company);
}

const LICENCE_WORDS = /\b(licen[cs]es?|licensed|registrations?|registered|certifications?|certified|certificates?|credentials?)\b/;
const LICENCE_PLAIN = new Set(["do", "you", "are", "have", "has", "hold", "possess", "carry", "maintain", "any", "a", "an", "active", "current", "currently", "valid", "the", "and", "or", "i", "e", "g", "ie", "eg", "such", "as", "license", "licenses", "licence", "licences", "licensed", "registration", "registrations", "registered", "certification", "certifications", "certified", "certificate", "certificates", "credential", "credentials", "state", "states", "in", "of", "with", "for", "professional", "other", "following", "us", "your", "been", "issued", "good", "standing", "unexpired", "up", "to", "date", "type", "types", "kind", "kinds"]);

/**
 * Whether a question asks if the person holds a professional licence,
 * registration or certification (one, or a list), and the words naming it:
 * { terms } or null. Never a driving licence, a follow-up, one to obtain
 * later, or one with another condition.
 */
export function licenceAsked(question) {
  const k = questionKey(question);
  if (!/^(do|are|have) you\b/.test(k) || !LICENCE_WORDS.test(k)) return null;
  if (/\b(driv\w*|cdl|vehicle|motor|explain|which|what|list|provide|if so|if yes|number|expir\w*|willing|able to obtain|obtain|eligible|pursu\w*|process|within|prior to|before|upon|after|start|hire|plan|intend|years?|experience)\b/.test(k)) return null;
  if (isCompound(question)) return null;
  const terms = k.split(" ").filter((w) => w.length >= 2 && !LICENCE_PLAIN.has(w));
  return { terms };
}

/**
 * "No" to a licence the resume does not name, where the person said their
 * resume lists every licence, registration and certification they hold;
 * null otherwise (a licence the resume names is the record's to answer:
 * knowledge.mjs).
 */
export function licenceNo(question, p = {}) {
  const asked = licenceAsked(question);
  if (!asked || p?.statements?.licences_complete !== "Yes") return null;
  const words = new Set(questionKey(p?.resume_text ?? "").split(" "));
  if (asked.terms.some((t) => words.has(t))) return null;
  if (!asked.terms.length && [...words].some((w) => LICENCE_WORDS.test(w))) return null;
  return { answer: "No", why: "the person said their resume lists every licence they hold, and it names none of these" };
}

/**
 * A relative or household member at this employer, from what the person said (asr/rec, owner 3 Dec 2026): the list of
 * employers they know of (affiliations.mjs, the standing answer `relative_employers`): on the list "Yes", not on it
 * "No" only where they said "none that I know of" for the rest, "not sure" the person's. Where they keep no list, the
 * older statement's "No" stands as before (it is never asked anew once the list is given). { answer, why } or null.
 */
export function relativeSaid(p = {}, company = "", question = "") {
  const aff = affiliationsOf(standingOf(p)[AFFILIATIONS_KEY]?.value);
  if (aff) {
    const r = relativeAt(company, aff, sameFirm, nearFirm);
    // asr/rec3: a question that reaches the employer's companies, where the person listed employers: whether one of
    // theirs belongs to this employer's group is a corporate relationship the record may not know. Never guessed: a
    // "No" there is theirs (a "Yes" from the list stands; "none" with no list covers every employer, so it stands).
    if (r?.answer === "No" && aff.employers.length && RELATIVE_GROUP.test(employmentKey(question, company))) return null;
    return r;
  }
  return p?.statements?.relatives === "No" ? { answer: "No", why: "the person said no relative works for an employer they apply to" } : null;
}

/** "Do you have relatives working at X? If yes, please give their names": the relatives question, then details for a Yes. Pure. */
export function relativesThenDetails(question, company = "") {
  const raw = String(question ?? "").replace(/\s+/g, " ").trim();
  const at = raw.indexOf("?");
  if (at < 0) return false;
  const rest = questionKey(raw.slice(at + 1));
  if (!/^(if (yes|so|you answered yes|you selected yes|applicable)|please (provide|list|give|name|state|indicate) .*\bif (yes|so)\b)/.test(rest)) return false;
  // Only details asked for a Yes, nothing else asked: one sentence, no second question.
  if (/\?/.test(raw.slice(at + 1).replace(/\?\s*$/, "")) || /\b(conflict|financial|interest|government|official|competitor|client|customer|vendor|supplier|friends?)\b/.test(rest)) return false;
  return asksRelatives(raw.slice(0, at + 1), company);
}

/**
 * The person's answer to one of MORE_STATEMENTS's questions, or null. "No"
 * (nothing adverse) answers every wording; "Yes" none of them.
 */
export function moreStatementAnswer(question, p = {}) {
  const company = String(p?.posting_company ?? "");
  if (asksRelatives(question, company)) return relativeSaid(p, company, question);
  // Question Zero 2.0 (contacts.mjs): relatives in the past, friends and contacts, each from its own standing list.
  { const sc = scopedRelationAnswer(question, company, p, sameFirm, nearFirm); if (sc !== undefined) return sc; }
  // asr/rec3: the same question followed by "If yes, please name them" (in this field or the next): a "No" settles
  // it; a "Yes" brings the details, which are the person's.
  if (relativesThenDetails(question, company)) { const r = relativeSaid(p, company, question); return r?.answer === "No" ? r : null; }
  if (licenceAsked(question)) return licenceNo(question, p);
  const listed = citizenshipAsked(question);
  if (listed) {
    const own = citizenshipOnFile(p);
    if (!own) return null;
    // A list that names the person's own country is the rules' to read as before.
    if (listed.includes(own)) return null;
    return p?.statements?.other_citizenship === "No" ? { answer: "No", why: "the person said they hold no citizenship but the one on file" } : null;
  }
  return null;
}

/**
 * The applier's one call (apply.mjs answerQuestion): a deduction from the
 * record and the person's statements, or null. `roles` the experience rows,
 * `at` when the person answered each statement ({ id: iso }).
 */
export function deduce(question, p0 = {}, roles0 = [], at0 = {}) {
  // Question Zero 2.0 (history.mjs): the complete history confirmed with its exceptions reads as resume_complete with
  // the listed employers in the work history; a related listed employer asked about now or in a window: the person's.
  let p = p0, roles = roles0, at = at0;
  {
    const company = String(p0?.posting_company ?? "");
    let nowOrWindow = false;
    try { nowOrWindow = Boolean(windowOf(withoutMachineTail(question))) || (priorEmploymentStrict(question, company) ?? priorFamily(question, company))?.variant === "current"; } catch { nowOrWindow = true; }
    const related = (pL, rL) => deducePrior("Have you ever been employed by this employer or any of its companies?", { ...pL, posting_company: company }, rL, "2099-01-01T00:00:00Z")?.answer !== "No";
    const ex = withExceptions(p0, roles0, at0, { nowOrWindow, related });
    if (ex?.person) return null;
    if (ex) ({ p, roles, at } = ex);
  }
  const prior = deducePrior(question, p, roles, at?.resume_complete ?? null);
  if (prior) return prior;
  // ren/night: the family wordings, by the one rule the applier fills them with (deducePriorFamily; priorapply.mjs
  // delegates here), so the pass releases exactly what the applier enters.
  const family = deducePriorFamily(question, p, roles, at?.resume_complete ?? null);
  if (family) return family;
  // asr/rec3: prior employment within a time window ("in the last 12 months"), by the work history's own dates.
  const win = deducePriorWindow(question, p, roles, at?.resume_complete ?? null);
  if (win) return win;
  return moreStatementAnswer(question, p);
}

/**
 * asr/rec3 (owner's P0, 3 Dec 2026): prior employment asked within a time window (priorwindow.mjs windowOf), read
 * as the question without it by the one rule, then the window from the work history's own dates:
 *   never there in any capacity (the rule's own "No", under the confirmed complete-history statement)   "No"
 *   there, and every entry at the employer (or any of its family) ended at least a month before the window
 *   starts, the history confirmed complete (in the group wording where the question reaches the group)    "No"
 *   there within the window (an entry ends inside it or goes on), the question asking of any capacity and
 *   asking nothing after                                                                                  "Yes"
 *   an entry with no date read, one too close to the window's start to tell, an entry naming only a
 *   related company, a placement by an agency, or "currently"                                             the person's
 * { answer, why } or null. Pure but for `now`.
 */
export function deducePriorWindow(question, p = {}, roles = [], statementAt = null, now = new Date()) {
  const company = String(p?.posting_company ?? "").trim();
  if (!company) return null;
  const w = windowOf(withoutMachineTail(question));
  if (!w) return null;
  const fam = priorEmploymentStrict(w.rest, company) ?? priorFamily(w.rest, company);
  if (!fam || fam.variant === "current") return null;
  const why = (s) => `${s} (asked within the last ${w.months} months)`;
  // Never there: the rule's own No for the question without its window, with every guard it has.
  const own = deducePrior(w.rest, p, roles, statementAt) ?? deducePriorFamily(w.rest, p, roles, statementAt);
  if (own?.answer === "No") return { answer: "No", why: why(own.why) };
  // There: the plain question's Yes says the work history names the employer as direct employment.
  const there = deducePrior(plainPrior(fam), { ...p, posting_company: company }, roles, statementAt);
  if (there?.answer !== "Yes") return null;
  const all = namesOf(fam.names);
  const yes = [...aliasesOf(fam.names), ...(fam.group ? ownedBy(fam.names) : [])];
  const entries = [];
  for (const r of roles ?? []) if (r?.company) entries.push({ name: String(r.company), words: firmWords(r.company), line: false, end: r.end_date == null || r.end_date === "" ? "present" : r.end_date });
  let read = [];
  try { read = resumeRoles(p?.resume_text ?? "", now); } catch { read = []; }
  for (const r of read) {
    const name = r.company || String(r.line ?? "").replace(/\b(19|20)\d\d\b.*$/, "");
    if (name) entries.push({ name, words: firmWords(name), line: !r.company, end: r.end_date });
  }
  const related = entries.filter((h) => all.some((n) => historyNames(h, n)));
  const mine = related.filter((h) => yes.some((n) => historyNames(h, n)) && !agencyEntry(h.name));
  // An entry naming only a related company, or a placement: theirs to say.
  if (!mine.length || mine.length !== related.length) return null;
  const says = windowSays(mine.map((h) => h.end), w.months, now);
  if (says === "outside" && p?.statements?.resume_complete === "Yes" && (!fam.group || (statementAt && Date.parse(statementAt) >= Date.parse(GROUP_WORDING_AT))))
    return { answer: "No", why: why("the person's complete work history shows their work there ended before the window") };
  if (says === "inside" && fam.variant === "any" && !fam.followUp && !fam.agency)
    return { answer: "Yes", why: why("the person's work history shows them there within the window") };
  return null;
}

/** The plain strict wording a family wording is settled as: the group one where it names the employer's wider family. Pure. */
export function plainPrior(fam) {
  return fam?.group ? "Have you ever been employed by this employer or any of its companies?" : "Have you ever been employed by this employer?";
}

/**
 * ren/night: prior employment asked in a wording only priorfamily.mjs reads, settled by the strict reader's own
 * rule (deducePrior): "No" only under the confirmed complete-history statement (the group wording where the
 * question names affiliates) and where the resume does not name the employer; a "Yes" never where the wording
 * asks in what capacity or for dates. The ONE rule for the pass (deduce) and the applier (priorapply.mjs). Pure.
 */
export function deducePriorFamily(question, p = {}, roles = [], statementAt = null) {
  const company = String(p?.posting_company ?? "").trim();
  if (!company) return null;
  // ren/exe (labeltail.mjs): the control's own machine names after the question ("...affiliates? prior prior", as the
  // applier reads a label and writes a stop note) are not a follow-up instruction; the pass and the applier alike.
  question = withoutMachineTail(question);
  if (priorEmploymentStrict(question, company)) return null;
  const fam = priorFamily(question, company);
  if (!fam) return null;
  const r = deducePrior(plainPrior(fam), p, roles, statementAt);
  if (!r?.answer) return null;
  if (r.answer === "Yes" && (fam.variant === "capacity" || fam.followUp)) return null;
  // asr/rec2 (agency.mjs; owner, 3 Dec 2026): the wording covers work there through a staffing agency. An agency that
  // placed the person is not the employer and may be all their resume names: a "No" only where the work history shows
  // no staffing agency and no placement; a "Yes" still only from direct employment on the work history (above).
  if (fam.agency && r.answer === "No" && placedByAgency(roles, p?.resume_text ?? "")) return null;
  // asr/rec: the other names the question gives the employer (its brands in brackets, a parent, a name the posting
  // does not carry): a "No" only where the resume and the work history name none of them either, in any spelling;
  // named anywhere, it is the person's (never a "Yes" from a name the posting does not carry).
  const others = (fam.names ?? []).slice(1);
  if (others.length) {
    const text = String(p?.resume_text ?? "");
    const words = questionKey(text).split(" ");
    const history = workHistory(roles, text);
    const all = namesOf(others);
    if (!all.length || all.some((w) => joined(w).length < 3 || hasWords(words, w) || history.some((h) => historyNames(h, w))) || others.some((n) => mayName(text, n))) return null;
    if (r.answer !== "No") return null;
  }
  return { ...r, why: `${r.why} (read as: ${plainPrior(fam)})` };
}

/** The person's statements and when each was said, from review_marks (factgate.mjs statementsFrom, with MORE_STATEMENTS). */
export function statementsWithTimes(marks = []) {
  const said = {};
  const at = {};
  for (const m of marks ?? []) {
    if (m?.state !== "confirmed" || !/^statement:/.test(String(m.item ?? ""))) continue;
    const id = String(m.item).slice("statement:".length);
    const v = String(m.value ?? "").trim();
    if (!/^(yes|no)$/i.test(v)) continue;
    said[id] = /^y/i.test(v) ? "Yes" : "No";
    if (m.at) at[id] = String(m.at);
  }
  return { said, at };
}

// ---------------------------------------------------------------------------
// The one thing the person is asked
// ---------------------------------------------------------------------------

/**
 * The one item a question comes down to, for the person: the same for every
 * wording and every employer where one answer settles them all.
 */
export function askOf(question, company = "", p = {}) {
  const st = statementFor(question, company);
  if (st) return `statement:${st}`;
  if (priorEmployment(question, company)) return "statement:resume_complete";
  // asr/rec: once the person has said what they know of relatives at employers (the standing answer
  // relative_employers), a question it leaves open ("not sure", for this employer) is theirs as that question. Owner's
  // decision of 5 Dec 2026 (standing.mjs STANDING_DEFAULTS): a member who said nothing is taken to have said "unsure",
  // so the question is theirs for this employer; the list is never asked as the one item any more.
  if (asksRelatives(question, company)) {
    if (affiliationsOf(standingWithDefaults(p)[AFFILIATIONS_KEY]?.value)) { const k0 = questionKey(question, company); return `q:${k0} @${firmWords(company).join(" ")}`; }
    return "statement:relatives";
  }
  // Question Zero 2.0 (contacts.mjs): a scoped relations question asks the one standing list it still needs.
  { const need = scopedRelationNeeds(question, company, p); if (need) return `standing:${need}`; }
  if (citizenshipAsked(question)) return citizenshipOnFile(p) ? "statement:other_citizenship" : "profile:citizenship";
  if (licenceAsked(question)) return "statement:licences_complete";
  const fact = factOfQuestion(question);
  if (fact) return `fact:${fact}`;
  const cat = selfIdCategory(question);
  if (cat) return `selfid:${cat}`;
  try {
    const a = askableOf(question, company);
    if (a?.meaning) return `k:${a.meaning}`;
  } catch { /* the question itself, below */ }
  const k = questionKey(question, company);
  return /\bthis employer\b/.test(k) ? `q:${k} @${firmWords(company).join(" ")}` : `q:${k}`;
}

// ---------------------------------------------------------------------------
// The whole path, for one question and for one parked posting
// ---------------------------------------------------------------------------

const WRITTEN = /\b(why (are you|do you|this|our|would you|did you)|what (interests|excites|attracts|draws|motivates) you|tell us (about|why)|describe (your|a time|how|an?)|cover letter|statement of interest|summary of (your )?(experience|qualifications)|in a few sentences|briefly explain|what makes you|how (has|have|would|will) your (experience|background|skills))\b/;

/** Whether a question wants prose written from the resume and the posting (step 4), not a fact about the person. */
export function writtenQuestion(question) {
  const t = questionKey(question);
  return WRITTEN.test(t) && !/\b(salary|pay|compensation|date|phone|email|address|linkedin|url|website|name|ssn|social security|birth)\b/.test(t);
}

// What a written answer never says for the person: a commitment or a
// promise (to relocate, travel, start on a date, work any shift, a figure of
// pay), or anything about who they are that only they disclose.
const COMMITS = /\b(i (will|would|can|am able to|am willing to|guarantee|promise|commit to) (relocate|travel|start|begin|work (any|all|every|weekends?|nights?|overtime|holidays?))|i (guarantee|promise)|available to start|start (immediately|right away|on)|willing to (relocate|travel|work (any|all|weekends?|nights?|overtime))|my (salary|pay|compensation|rate) (expectation|requirement|is)|\$\s?\d)/i;
const DISCLOSES = /\b(citizen(ship)?|visa|sponsor\w*|green card|immigra\w*|disabilit\w*|veteran|pregnan\w*|religio\w*|my (age|race|gender|ethnicity|sexual|health|diagnosis)|years old|born in|criminal|convict\w*|arrest\w*|social security|date of birth)\b/i;

/**
 * Whether a written answer may be typed (step 4's check, for the model's
 * and the template's alike): within the box's length, and saying nothing
 * the resume and the posting do not: no number neither holds, no
 * commitment or promise, nothing only the person discloses, and nothing a
 * page or a model put there for a program (untrusted.mjs soundAnswer: an
 * address, a link, a phone number or a code that is not the person's own).
 */
// A written answer names no skill, tool or credential the posting screens
// for that the person's own resume does not carry (tailor.mjs
// unsupportedTerms with fitrank.mjs GENERIC, the tailored resume's own
// check): read where those exports are there, and not otherwise (they come
// with another branch). mx/answers, 30 Nov 2026.
export const SKILL_CHECK = { unsupported: null, generic: null };
import("./tailor.mjs").then((m) => { if (typeof m.unsupportedTerms === "function") SKILL_CHECK.unsupported = m.unsupportedTerms; }).catch(() => {});
import("./fitrank.mjs").then((m) => { if (m.GENERIC instanceof Set) SKILL_CHECK.generic = m.GENERIC; }).catch(() => {});
function namesUnsupportedSkill(a, resume, job) {
  const { unsupported, generic } = SKILL_CHECK;
  if (!unsupported || !generic || !String(job?.description ?? job?.full_description ?? "").trim() || !String(resume ?? "").trim()) return false;
  let terms = [];
  try { terms = [...new Set(requirementTerms(String(job?.description ?? job?.full_description ?? ""), 60, String(job?.company ?? "")).filter((t) => t.weight >= 3).map((t) => String(t.term).toLowerCase()).filter((t) => !generic.has(t)))]; } catch { terms = []; }
  if (!terms.length) return false;
  try { return a.split(/(?<=[.!?])\s+/).some((line) => unsupported(line, String(resume), terms).length > 0); } catch { return true; }
}

export function writtenSound(text, { resume = "", job = null, maxLength = null } = {}) {
  const a = String(text ?? "").trim();
  if (a.length < 20) return false;
  if (maxLength && a.length > maxLength) return false;
  if (COMMITS.test(a) || DISCLOSES.test(a)) return false;
  const known = `${resume ?? ""} ${job?.title ?? ""} ${job?.company ?? ""} ${job?.description ?? ""}`;
  if (!soundAnswer(a, known)) return false;
  const numbers = new Set(known.match(/\d+(?:\.\d+)?/g) ?? []);
  for (const n of a.match(/\d+(?:\.\d+)?/g) ?? []) if (!numbers.has(n)) return false;
  // A sentence naming a skill the person never claimed: not typed (the template, or the person, instead).
  if (namesUnsupportedSkill(a, resume, job)) return false;
  return true;
}

const PERSON_ONLY = /^(statement:|fact:|selfid:|profile:)/;
// coordinator, 3 Dec (production, 56 stops): requiring the company to support an immigration petition, case or application is sponsorship, said without the word.
const SPONSOR_WORDS = /\bsponsor|\bvisa\b|\bh ?1b\b|\bwork permit\b|\b(?:require|need)s?\b[^?]{0,100}\bimmigration (?:petition|case|application)\b/;
const WORK_AUTH_WORDS = /\b(authori[sz]ed to work|legally authori[sz]ed|work authori[sz]ation|eligible to work|right to work|legally (able|permitted|entitled) to work|authori[sz]ation to work)\b/;
const FACT_KEYS = new Map(Object.entries(FACT_ITEM).map(([f, q]) => [questionKey(q), f]));

/**
 * One question through the path, without the applier's browser: { source,
 * answer, ask, modelCalls, why }. source: "verified" | "derived" |
 * "deduced" | "generated" | "person". `ctx`: { profile (as the applier
 * reads it: held facts blank, posting_company, statements), roles, answers,
 * search, posting, at, model (a free model is configured) }.
 */
export function planAnswer(question, options = [], ctx = {}) {
  const p = ctx.profile ?? {};
  const company = String(p.posting_company ?? ctx.posting?.company ?? "");
  const lines = (options ?? []).map((o) => String(o ?? "").trim()).filter(Boolean);
  const fits = (a) => (lines.length ? fitAnswer(a, lines, question) ?? null : a);
  const ask = askOf(question, company, p);
  // 1 and 2: the person's own answer, and what the record settles.
  try {
    const k = knowledgeAnswer(question, lines, { profile: p, roles: ctx.roles ?? [], answers: ctx.answers ?? [], search: ctx.search ?? null, company, posting: ctx.posting ?? null, ...(ctx.intel ? { intel: true, selfid: p.selfid ?? {} } : {}) });
    if (k && k.answer !== null && k.answer !== undefined) {
      const v = lines.length ? k.pick : k.answer;
      if (v) return { source: k.class === "verified" || k.class === "employer-specific" ? "verified" : "derived", answer: v, ask: null, modelCalls: 0, why: k.rule ?? null };
    }
  } catch { /* on to what follows */ }
  // "Do you reside within a commutable distance to one of the locations?":
  // the posting measured inside the person's own radius (commutable.mjs).
  {
    const c = commutableAnswer(question, ctx.posting ?? null, ctx.search?.radius_miles);
    if (c && (!lines.length || fits(c))) return { source: "derived", answer: lines.length ? fits(c) : c, ask: null, modelCalls: 0, why: "the posting is measured inside the person's own radius" };
  }
  // When the person can work (days, shifts, hours, overtime, travel,
  // full or part time): from their own confirmed availability only
  // (availprofile.mjs, decision 1 of 1 Dec); not confirmed, theirs to say.
  {
    const av = workAvailability(p);
    if (av && asksAvailability(question)) {
      // How much travel (a list of brackets, or asked as text): the person's own "none / some / frequent".
      const tr = travelAnswer(question, lines, av);
      if (tr && (!lines.length || fits(tr))) return { source: "verified", answer: lines.length ? fits(tr) : tr, ask: null, modelCalls: 0, why: "the person's confirmed travel" };
      if (lines.length) {
        const picks = availabilityPicks(question, lines, av);
        if (picks?.length) return { source: "verified", answer: picks.join(", "), ask: null, modelCalls: 0, why: "the person's confirmed availability" };
        // A yes or no list ("Are you available to work weekends?"): the answer, in the list's own words.
        const yn = availabilityAnswer(question, av);
        if (yn && fits(yn)) return { source: "verified", answer: fits(yn), ask: null, modelCalls: 0, why: "the person's confirmed availability" };
      } else {
        const v = availabilityAnswer(question, av);
        if (v) return { source: "verified", answer: v, ask: null, modelCalls: 0, why: "the person's confirmed availability" };
        // "What hours are you available to work?": the start and end times they confirmed, never guessed.
        const t = availabilityTimes(question, av);
        if (t) return { source: "verified", answer: t, ask: null, modelCalls: 0, why: "the person's confirmed start and end times" };
        // "Please enter the days and times you are available to work": the days and hours (or shifts) they confirmed.
        const dt = availabilityDaysTimes(question, av);
        if (dt) return { source: "verified", answer: dt, ask: null, modelCalls: 0, why: "the person's confirmed days and times" };
      }
    }
  }
  // A held default fact, named on a parked posting as its own question
  // (factgate.mjs FACT_ITEM): answered from the fact once the person has
  // confirmed it (it is then on file as theirs).
  const fact = FACT_KEYS.get(questionKey(question));
  if (fact) {
    const v = String(p[fact] ?? "").trim();
    return v ? { source: "verified", answer: v, ask: null, modelCalls: 0, why: "the person's confirmed profile fact" } : { path: "planAnswer:fact-item-held", source: "person", answer: null, ask: `fact:${fact}`, modelCalls: 0, why: "the fact is not on the record" };
  }
  // Another wording of one of those facts, about the United States and
  // asking nothing else: the applier's rules answer it from the fact on
  // file (apply.mjs answerQuestion); held, it waits on the fact.
  const said = factOfQuestion(question);
  if (said && !isCompound(question) && aboutUS(question, p)) {
    const v = String(p[said] ?? "").trim();
    if (!v) return { path: "planAnswer:fact-not-on-record", source: "person", answer: null, ask: `fact:${said}`, modelCalls: 0, why: "the fact is not on the record" };
    const fk = questionKey(question);
    let fv = v;
    // fc/answers: the fact turned round where the question is ("are you under
    // 18?"), and "authorized to work without sponsorship" as the two facts it
    // is (as apply.mjs answerQuestion reads both); never the fact as it stands.
    if (said === "over_18" && UNDER_AGE.test(fk) && !/\b(at least|or older|and older|over)\b/.test(fk)) fv = /^(y|true)/i.test(v) ? "No" : /^(n|false)/i.test(v) ? "Yes" : null;
    if (said === "needs_sponsorship" && WORK_AUTH_WORDS.test(fk)) {
      const auth = /^(y|true)/i.test(String(p.work_authorized ?? "").trim()) ? "Yes" : /^(n|false)/i.test(String(p.work_authorized ?? "").trim()) ? "No" : null;
      let free = null;
      try { free = sponsorshipNowOrLater(question, p); } catch { free = null; }
      fv = auth === "No" ? "No" : auth === "Yes" && free ? free : null;
    } else if (said === "needs_sponsorship") {
      // apx/ans: as the applier reads it (options.mjs sponsorshipNowOrLater): "do you currently require
      // sponsorship" is not settled by a Yes that may mean only in the future; held-out option corpus wd-sponsor-now-h1b.
      try { fv = sponsorshipNowOrLater(question, p); } catch { fv = null; }
    }
    // asr/rec6: authorized "for any employer", "without restriction" or "without sponsorship" is the authorization fact
    // and the sponsorship fact together: a Yes only where the person also said they need no sponsorship.
    if (said === "work_authorized" && /\b(any employer|without (any )?(sponsorship|restrictions?)|unrestricted|no restrictions?)\b/.test(fk) && !/^no$/i.test(String(p.needs_sponsorship ?? "").trim())) fv = null;
    // apx/ans: "do you meet the minimum qualifications (18 or older, ...)" asks about every qualification, not one
    // fact (held-out option corpus in-cx-qualifications-listed-in-the-question): the person's, as the applier routes it.
    if (/\b(minimum|basic|required) (qualifications|requirements)\b/.test(fk)) fv = null;
    if (!fv) return { path: "planAnswer:fact-does-not-settle", source: "person", answer: null, ask: `q:${questionKey(question, company)}`, modelCalls: 0, why: "the facts on file do not settle this wording" };
    // asr/rec6: authorization Yes on a list whose Yes lines add what the sponsorship fact says ("for any employer").
    if (lines.length && !fits(fv) && said === "work_authorized" && /^yes$/i.test(String(fv))) {
      const line = authorizedLine(lines, question, p.needs_sponsorship);
      if (line) return { source: "verified", answer: line, ask: null, modelCalls: 0, why: "the person's profile facts (authorized, no sponsorship)" };
    }
    if (lines.length && !fits(fv)) return { path: "planAnswer:fact-no-line", source: "person", answer: null, ask: `q:${questionKey(question, company)}`, modelCalls: 0, why: statusList(lines) ? "a list of immigration statuses: the person's to choose" : "the fact on file, but no line of this list says it" };
    // A box that asks for a value ("In what countries are you legally authorized to work?") is never a bare Yes or No
    // (6 Dec 2026: a member's countries box was given "Yes"). Authorized in the United States names the United States.
    const openAsk = !lines.length && /^(in |for )?(what|which|list|name|where|please list|please name)\b/.test(fk);
    if (openAsk && said === "work_authorized" && /\bcountr/.test(fk) && /^(y|yes|true)$/i.test(String(fv)) && !/\b(other than|besides|apart from|except)\b/.test(fk)) {
      return { source: "verified", answer: "United States", ask: null, modelCalls: 0, why: "the person's profile fact: authorized to work in the United States" };
    }
    if (!openAsk && said !== "veteran_status" && said !== "country") return { source: "verified", answer: lines.length ? fits(fv) : fv, ask: null, modelCalls: 0, why: "the person's profile fact" };
  }
  // Sponsorship and work rights for the United States, asking nothing else:
  // the applier's rules answer them from the facts on file (apply.mjs
  // answerQuestion, options.mjs sponsorshipNowOrLater); held, they wait on
  // the fact.
  // asr/rec5 (production pass 47050250840: "sponsorship: no reason" 12): a U.S. work question this block leaves says why.
  let workWhy = null;
  let workTopic = "other";
  let workSub = null;
  {
    let t = "other";
    try { t = topicOf(question, company); } catch { t = "other"; }
    workTopic = t;
    if (t === "sponsorship" || t === "workauth") {
      if (!aboutUS(question, p)) workWhy = "asked of another country, or of a posting outside the United States";
      else if (isCompound(question)) workWhy = "two questions in one";
    }
    if ((t === "sponsorship" || t === "workauth") && aboutUS(question, p) && !isCompound(question)) {
      const f = t === "sponsorship" || SPONSOR_WORDS.test(questionKey(question)) ? "needs_sponsorship" : "work_authorized";
      if (!String(p[f] ?? "").trim()) return { path: "planAnswer:work-fact-not-on-record", source: "person", answer: null, ask: `fact:${f}`, modelCalls: 0, why: "the fact is not on the record" };
      const v = t === "sponsorship" ? sponsorshipNowOrLater(question, p) : SPONSOR_WORDS.test(questionKey(question)) ? null : String(p.work_authorized);
      if (v && (!lines.length || fits(v))) return { source: "verified", answer: lines.length ? fits(v) : v, ask: null, modelCalls: 0, why: "the person's profile fact" };
      workWhy = v ? (statusList(lines) ? "a list of immigration statuses: the person's to choose" : "the fact on file, but no line of this list says it") : t === "sponsorship" ? (askedPart(question) === null ? "an instruction beside the question about needing sponsorship" : "asked of now only, and the fact allows a need later") : "work authorization asked together with sponsorship";
      workSub = v ? (statusList(lines) ? "status-list" : "no-line") : t === "sponsorship" ? (askedPart(question) === null ? "instruction" : aboutUS(question, p) ? "now-only-or-unread" : "not-us") : "auth-with-sponsorship";
    }
  }
  // 3: the statements the person answered, and the deductions above.
  const st = statementAnswer(question, p);
  if (st && fits(st)) return { source: "deduced", answer: fits(st), ask: null, modelCalls: 0, why: "one of the person's statements" };
  const d = deduce(question, p, ctx.roles ?? [], ctx.at ?? {});
  if (d) {
    const v = fits(d.answer);
    // 5: a list with no line for it is no answer to this list.
    if (v) return { source: "deduced", answer: v, ask: null, modelCalls: 0, why: d.why };
    return { path: "planAnswer:deduced-no-line", source: "person", answer: null, ask: `q:${questionKey(question, company)}`, modelCalls: 0, why: "the record answers it, but no line of this list says so" };
  }
  // The applier's option rules over the form's own list (options.mjs
  // chooseByMeaning, as knowledge.mjs chooseKnown hands it every list): only
  // a line its fixed rules settle from the record ("deterministic"); never
  // a model's pick, a cached answer from another list, or a topic only the
  // person speaks to (those rules route to the person themselves).
  if (lines.length >= 2) {
    let r = null;
    try { r = chooseByMeaning({ question, options: lines, profile: p, posting: ctx.posting ?? { company } }); } catch { r = null; }
    if (r?.route === "deterministic" && r.pick && lines.includes(r.pick)) return { source: "derived", answer: r.pick, ask: null, modelCalls: 0, why: `the applier's option rules: ${String(r.rule ?? "").slice(0, 80)}` };
  }
  // 4: written from the resume and the posting.
  if (ctx.written !== false && !PERSON_ONLY.test(ask) && writtenQuestion(question) && !lines.length) {
    const composed = composeAnswer({ question, job: ctx.posting ?? { company, title: "" }, resume: p.resume_text ?? "", profile: p, maxLength: null });
    const text = composed && writtenSound(composed, { resume: p.resume_text ?? "", job: ctx.posting ?? { company } }) ? composed : null;
    if (text || ctx.model) return { source: "generated", answer: text ?? null, ask: null, modelCalls: ctx.model ? 1 : 0, why: text ? "written from the resume and the posting" : "written by a free model" };
  }
  // 7: one item for the person.
  // asr/rec7: the catch-all says which way it was reached (counts-only diagnosis): the topic read, and for a U.S. work
  // question why its rule did not settle it.
  const sub = workSub ?? (workWhy ? (/another country/.test(workWhy) ? "not-us" : /two questions/.test(workWhy) ? "compound" : "other") : null);
  return { path: `planAnswer:catchall/topic-${workTopic}${sub ? `/${sub}` : ""}`, source: "person", answer: null, ask, modelCalls: 0, why: workWhy };
}

// The questions a parked posting's note names: as src/lib/questionnaire.ts
// stopItems and forPerson, word for word.
const NOT_FOR_PERSON = /^a list would not take the answer|\bresume\b|\bcv\b|cover letter|no file input|\bupload|\battach|password|passcode|verification code|\bpin\b|social security|\bssn\b|date of birth|birth ?date|birthday|\bdob\b|^unnamed (field|choice)$|^(prefix|suffix|title|salutation)\b|^((first|last|middle|full|legal|preferred|given|family) )?name$|^(e-?mail|phone|mobile|telephone|cell)( number| address)?$|^((street|home|mailing) )?address( line \d)?$|^(city|state|province|zip|zip code|postal code|country|county)$|^primaryquestionnaire--|^select one required [0-9a-f]{16,}|datesection|^(month|year)\b|^(start|end|from|to) ?date ?(month|year|day)\b|^(company|role description|degree|overall result|phone device type)$|^if (yes|no|so|applicable),? |^other agency\b|^please (select as appropriate|of the below options)|^note to california residents|^[a-z]*[0-9_-][a-z0-9_-]*$|^(text|select|textarea|checkbox|radio|tel|number|date|combobox|search)$/i;

/** The questions a parked posting's note says stopped it, each { item, cut }, the person's only. */
export function stopsOf(note) {
  const whole = String(note ?? "").replace(/\s*\[the same again after a retry[^\]]*\]\s*$/i, "");
  const m = whole.match(/(?:stopped before clicking|refused to move past this screen over|stopped on):\s*(.*)$/is);
  if (!m) return [];
  const parts = String(m[1] ?? "").split(";").map((s) => s.trim()).filter(Boolean);
  return parts
    .map((raw, i) => {
      const bare = raw.replace(/ \[[^\][]*\]?$/, "");
      const said = bare.replace(/^error-\s*/i, "").replace(/\s+the field .+ is required\b.*$/i, "").trim();
      // apx/ans: one rule (stopwords.mjs itemCut): a note written whole is never read as cut; an item ending in its question mark is whole.
      const cut = itemCut(bare, i === parts.length - 1, whole);
      // fc-int2: as a person reads it (formintel.mjs): a box's own machine names taken off, a site's search bar or banner never an item.
      const item = said && !notApplicationField(said) ? cleanLabel(said) : "";
      return { item, cut };
    })
    .filter((s) => s.item.length > 0 && !NOT_FOR_PERSON.test(s.item) && !notApplicationField(s.item));
}

/**
 * What kind of question is left for the person, for the reports: never its
 * words. A topic the option chooser knows, or what the question is about.
 */
export function leftKind(question, company = "", cut = false) {
  if (cut) return "cut short, no whole writing on record";
  if (writtenQuestion(question)) return "written answer";
  if (priorEmployment(question, company)) return "prior employment";
  if (asksRelatives(question, company)) return "relative at the employer";
  if (citizenshipAsked(question)) return "citizenship of listed countries";
  let t = "other";
  try { t = topicOf(question, company); } catch { t = "other"; }
  if (t !== "other") return `topic ${t}`;
  const k = questionKey(question, company);
  const kinds = [
    [/\b(licen[cs]es?|registrations?|certifi\w*|credential)\b/, "licence, registration or certificate"],
    [/\b(weekends?|shifts?|schedule|availab\w*|hours|days|overnight|nights?|evenings?|holidays?)\b/, "availability or schedule"],
    [/\b(salary|pay|compensation|wage|rate|hourly)\b/, "pay"],
    [/\b(start date|when can you start|notice period|start work)\b/, "start"],
    [/\b(know anyone|personal relationship|relationship with|acquaint\w*|friends?)\b/, "people the person knows at the employer"],
    [/\b(acknowledge|understand|verification|consent|agree|attest|certify)\b/, "acknowledgement"],
    [/\b(relocat\w*|travel\w*|commut\w*)\b/, "relocation, travel or commute"],
    [/\b(driv\w*|vehicle|transportation)\b/, "driving or transport"],
    [/\b(lift|pounds|lbs|physical|stand|standing|walk)\b/, "physical"],
    [/\b(language|speak|bilingual|fluent)\b/, "language"],
    [/\b(experience|years|skilled|proficien\w*|familiar)\b/, "experience or skill"],
    [/\b(degree|education|school|gpa|graduat\w*)\b/, "education"],
    [/\b(non ?compete|agreement|restrict\w*)\b/, "agreements"],
  ];
  for (const [re, name] of kinds) if (re.test(k)) return name;
  if (/\bthis employer\b/.test(k)) return "other, about this employer";
  if (/^(are|do|does|did|have|has|had|will|would|can|could|is|were|was) you\b/.test(k)) return "other yes or no";
  return "other";
}

/**
 * A stop named by Workday's own box id for "have you worked here before"
 * ("candidateIsPreviousWorker", sometimes before the start of its label):
 * the question that box always asks, in its widest wording (apply.mjs
 * previousWorker reads the box the same where its label does not read).
 */
export const PREVIOUS_WORKER = "Have you ever been employed by this employer or any of its companies?";
export function machineStop(item) {
  const t = String(item ?? "").trim();
  if (!/^candidate\s*is\s*previous\s*worker\b/i.test(t)) return t;
  return PREVIOUS_WORKER;
}

const PRIOR_STEM = /^(have you (ever |previously |at any time )*(been )?(employed|worked|done work|done any work|provided services)|(are|were) you (currently|presently|now) or have you (ever |previously )*(been )?(employed|worked)|were you (ever |previously )*(been )?employed|are you an? (current or )?former (employee|worker)|are you (currently )?(an? )?(current |former )?employee|have you previously worked)\b/;
const RELATIVE_STEM = /^(do|does|are|is|have|has) (you|any)\b.*\b(relatives?|family members?|immediate family|household|related to|spouse|domestic partner|significant other)\b/;

/**
 * What the applier, reading a question whole on the live form, would answer
 * of a stop the note kept only the start of: only the answer path's
 * statement-based "No" (prior employment, read in its widest wording; a
 * relative at the employer), and only where the start says which question
 * it is. A guess about the end is never typed: the applier answers the
 * whole question as it reads it, so this decides only whether the posting
 * is worth offering again.
 */
export function stemPlan(stem, company = "", p0 = {}, at0 = {}) {
  const k = employmentKey(stem, company).replace(/ ?\S*$/, "");
  if (k.length < 20 || FOLLOW_UP.test(k)) return null;
  // The history confirmed once with its exceptions, or the owner's default (history.mjs), as deduce reads it: the
  // listed employers are in the work history, so a stem naming one stays the person's (as the panel's stemStatement).
  let p = p0, at = at0;
  { const ex = withExceptions(p0, [], at0); if (ex && !ex.person) ({ p, at } = ex); }
  if (PRIOR_STEM.test(k) && !NOT_EMPLOYMENT.test(k.replace(/\bpart time\b/g, "parttime").replace(/\bfamily of (?:companies|brands|businesses)\b/g, "companies"))) {
    if (p?.statements?.resume_complete !== "Yes") return null;
    if (!(at?.resume_complete && Date.parse(at.resume_complete) >= Date.parse(GROUP_WORDING_AT))) return null;
    const words = questionKey(p?.resume_text ?? "").split(" ");
    const names = employerNames(company);
    if (!names.length || names.some((n) => joined(n).length < 3 || hasWords(words, n))) return null;
    if (mayName(p?.resume_text ?? "", company)) return null; // apx/ans (QA-D2)
    return { answer: "No", why: "the person said their resume lists every employer; the applier reads the whole question on the form" };
  }
  // "Will you now or in the future require visa sponsorship ...": the fact
  // on file, which the applier's rules read against the whole question.
  if (/^will you (now or in the future |now or in future |now or at any time in the future )?(require|need)\b/.test(k) || /^will you now or in the\b/.test(k)) {
    const v = String(p?.needs_sponsorship ?? "").trim();
    return v && /^(yes|no)$/i.test(v) ? { answer: v, why: "the sponsorship fact on file; the applier reads the whole question on the form" } : null;
  }
  if (RELATIVE_STEM.test(k) && !/\b(conflict|financial|interest|government|official|competitor|client|customer|vendor|supplier|name|relationship)\b/.test(k) && !RELATIVE_NOT_NOW.test(k)) {
    // Only a "No" from a start: a "Yes" is given on the whole question alone (the applier reads it whole on the form).
    const said = relativeSaid(p0, company, stem);
    if (said?.answer !== "No") return null;
    if (!(namesEmployer(k, company) || /\b(employed|works?|working|employees?)\b/.test(k))) return null;
    return { answer: "No", why: `${said.why}; the applier reads the whole question on the form` };
  }
  return null;
}

/** Whether a stop's question is this one: as src/lib/questionnaire.ts keyMatches (a stop cut short, as far as it goes). */
function keyMatches(stopKey, cut, key) {
  if (!stopKey || !key) return false;
  if (stopKey === key) return true;
  if (!cut) return false;
  const stem = stopKey.replace(/ ?\S*$/, "");
  return stem.length >= 30 && key.startsWith(`${stem} `);
}

/**
 * A stop as the form wrote it: where the applier recorded the question
 * whole when it met it (an answers row still waiting for its answer, with
 * the form's own lines), that one writing and its lines; otherwise the
 * stop's own words, cut short or not. As the review reads it
 * (questionnaire.ts buildQuestionnaire).
 */
export function fullWording(stop, company = "", waiting = []) {
  const stopKey = questionKey(stop.item, company);
  const keyOf = (a) => questionKey(a?.question || a?.q_key || "", company);
  let rows = (waiting ?? []).filter((a) => [a?.question, a?.q_key].some((t) => t && keyMatches(stopKey, stop.cut, questionKey(t, company))));
  // A portal's own error cuts a long label at a length of its own ("The
  // field Have you ever worked a... is required"): the one waiting writing
  // that starts with all of it, its broken last word aside, where only one does.
  if (!rows.length && !stop.cut) rows = (waiting ?? []).filter((a) => [a?.question, a?.q_key].some((t) => t && keyMatches(stopKey, true, questionKey(t, company)) && questionKey(t, company) !== stopKey));
  const keys = [...new Set(rows.map(keyOf))];
  if (keys.length !== 1) return { question: stop.item, options: [], cut: stop.cut };
  const lines = (r) => (Array.isArray(r?.options) ? r.options.map((o) => String(o?.text ?? o ?? "").trim()).filter(Boolean) : []);
  const best = rows.reduce((b, r) => (lines(r).length > lines(b).length ? r : b), rows[0]);
  return { question: String(best.question || best.q_key), options: lines(best).slice(0, 60), cut: false };
}

/**
 * A stop cut short that more than one whole writing on record starts with
 * (so which one it is cannot be told from its start), where every one of
 * them is answered on the record: whichever it is, the applier reading it
 * whole on the form finds its answer there; it types nothing from the
 * start alone. { answer: null, why } or null. The review counts such a
 * posting as answered (questionnaire.ts keyMatches); without this the
 * engine never put it back. mx/answers, 30 Nov 2026.
 */
const ONLY_THEIRS = new Set(["compound", "selfid", "workauth", "sponsorship", "citizenship", "clearance", "criminal", "age", "prior", "termination", "conflict", "restrictive", "ack"]);
export function everyWholeAnswered(stop, company = "", ctx = {}) {
  const stopKey = questionKey(stop?.item ?? "", company);
  if (!stopKey || !stop?.cut) return null;
  const keys = new Set();
  // The whole writings the applier recorded (answers rows), as the review reads them; never a note's
  // stop or a posting's sentence, which may themselves be cut or not a form's question.
  for (const a of [...(ctx.wordings ?? []).filter((w) => !w?.from || w.from === "answers"), ...(ctx.waiting ?? []), ...(ctx.answers ?? [])]) {
    for (const t of [a?.question, a?.q_key]) {
      const k = t ? questionKey(t, company) : "";
      if (k && k !== stopKey && keyMatches(stopKey, true, k)) keys.add(k);
    }
  }
  if (!keys.size) return null;
  const answered = (k) => (ctx.answers ?? []).some((a) => {
    if (!String(a?.answer ?? "").trim() || a?.confirmed === false) return false;
    if (![a?.question, a?.q_key].some((t) => t && questionKey(t, company) === k)) return false;
    if (a?.provenance === "person") return true;
    let t = "other";
    try { t = topicOf(a?.question || a?.q_key || "", company); } catch { t = "other"; }
    return !ONLY_THEIRS.has(t);
  });
  return [...keys].every(answered) ? { answer: null, why: "every whole writing its start can be is answered on the record; the applier reads it whole on the form" } : null;
}

/**
 * One parked posting through the path: { answerable, items: [{ source,
 * ask, cut }], asks, modelCalls }. `ctx.waiting`: the answers rows still
 * waiting for an answer, which hold each question whole as the applier met
 * it. A stop cut short with no whole writing on record is never taken as
 * answered (its words are not all there); the person is asked it as before.
 */
export function planPosting(job, ctx = {}) {
  const p = { ...(ctx.profile ?? {}), posting_company: job?.company ?? "" };
  // apx/ans: the posting's place, as the applier marks it (apply.mjs forPosting): a posting outside the United
  // States is never answered from the person's U.S. facts ("authorized to work in the country where this job is").
  {
    let elsewhere = null;
    try { elsewhere = postingCountry(job?.location); } catch { elsewhere = null; }
    if (elsewhere) p.posting_country = elsewhere;
  }
  const items = [];
  const company = job?.company ?? "";
  for (const st0 of stopsOf(job?.last_error)) {
    const item = machineStop(st0.item);
    const st = item === st0.item ? st0 : { item, cut: item === PREVIOUS_WORKER ? false : st0.cut };
    let s = fullWording(st, company, ctx.waiting ?? []);
    // Cut short with no waiting row: the same question written whole
    // anywhere else in the person's own record (an answers row answered
    // since, an earlier note, a past application's questions, the
    // posting's own text): its wording only, never its answer.
    if ((s.cut || (s.question === st.item && !s.options.length)) && (ctx.wordings ?? []).length) {
      const w = fullWording(st, company, ctx.wordings);
      if (!w.cut && (w.question !== st.item || w.options.length)) s = { ...w, recovered: true };
    }
    if (s.cut) {
      // Only the start of it on record: what the applier would answer reading it whole, from the statements alone.
      const d = stemPlan(s.question, company, p, ctx.at ?? {}) ?? everyWholeAnswered(st, company, ctx);
      if (d) items.push({ source: "deduced", ask: null, cut: true, stem: true, modelCalls: 0, kind: null, why: d.why, question: s.question, options: [] });
      else items.push({ source: "person", ask: askOf(s.question, company, p), cut: true, modelCalls: 0, kind: leftKind(s.question, company, true), why: "cut short, no whole writing on record", question: s.question, options: [] });
      continue;
    }
    const r = planAnswer(s.question, s.options, { ...ctx, profile: p, posting: job });
    items.push({ source: r.source, ask: r.ask, cut: false, recovered: Boolean(s.recovered || st.cut), modelCalls: r.modelCalls, kind: r.source === "person" ? leftKind(s.question, company, false) : null, why: r.why ?? null, question: s.question, options: s.options });
  }
  const asks = [...new Set(items.filter((i) => i.source === "person").map((i) => i.ask))];
  return { answerable: items.length > 0 && asks.length === 0, onStems: items.some((i) => i.stem), items, asks, modelCalls: items.reduce((t, i) => t + (i.modelCalls || 0), 0) };
}

/**
 * Whether a parked posting may go back to the queue because every question
 * it stopped on is now answered on the record: parked "incomplete", never
 * pressed, sent, held or receipted, not marked as stopping the same way
 * twice (refixed.mjs offers those once per fix), and every stop answered.
 */
export const BACK_KEY = "answer-path";
export function answerableNow(job, ctx = {}) {
  if (!job || job.status !== "needs_help" || job.help_reason !== "incomplete") return false;
  if (job.applied_at || job.confirm_state || job.confirmed_at || job.submitted_at || job.send_hold) return false;
  const note = String(job.last_error ?? "");
  if (/Submit was pressed|was pressed|\[waiting on the free model allowance\]/i.test(note)) return false;
  // Marked as stopping the same way twice: offered by this path once, and
  // only where the offer can be written on the posting (jobs.reoffered_for).
  if (note.includes("the same again after a retry") && !(ctx.reoffer && job.reoffered_for !== BACK_KEY)) return false;
  return planPosting(job, ctx).answerable;
}

/**
 * Whether a parked posting is offered once more only so the applier reads,
 * and records whole, the questions its note kept the start of (apply.mjs
 * records a refused question whole as a waiting answers row: wording.mjs):
 * the same guards as answerableNow, never one offered by this path before
 * (jobs.reoffered_for, so only where that column exists), and only where
 * every question left for the person is one cut short with no whole
 * writing anywhere on the person's record. Nothing is answered by this:
 * the applier answers what it reads, and parks it again on what it cannot.
 */
export const WORDING_KEY = "answer-wording";
/**
 * ren/night: the once-only offer above shipped (a0a00d0, 30 Nov) a day before
 * the applier wrote each item whole (d90f86b, 1 Dec, stopwords.mjs WHOLE_MARK).
 * A posting offered in between was read again by an applier that still cut
 * its items, and its one offer was spent for nothing. A note without the
 * whole mark was therefore written before the fix, whatever was offered: it
 * is offered once more, under its own key, and here also where other items
 * wait on the person (the visit records every question whole, so the person
 * is asked the real question and the record can settle it). A note carrying
 * the mark is never offered by this second key.
 */
export const WORDING_WHOLE_KEY = "answer-wording-whole";
export function wordingOffer(job, ctx = {}) {
  if (!ctx.reoffer || !job || job.status !== "needs_help" || job.help_reason !== "incomplete") return false;
  if (job.applied_at || job.confirm_state || job.confirmed_at || job.submitted_at || job.send_hold) return false;
  const note = String(job.last_error ?? "");
  const beforeWhole = !WHOLE_RE.test(note);
  if (job.reoffered_for === WORDING_WHOLE_KEY) return false;
  if (job.reoffered_for === BACK_KEY) return false;
  if (job.reoffered_for === WORDING_KEY && !beforeWhole) return false;
  if (/Submit was pressed|was pressed|\[waiting on the free model allowance\]/i.test(note)) return false;
  const plan = planPosting(job, ctx);
  const left = plan.items.filter((i) => i.source === "person");
  if (!left.length) return false;
  return beforeWhole ? left.some((i) => i.cut) : left.every((i) => i.cut);
}
/** The key an offer by wordingOffer is recorded under: the second key for a note written before items were named whole. Pure. */
export function wordingKeyFor(job) {
  return WHOLE_RE.test(String(job?.last_error ?? "")) ? WORDING_KEY : WORDING_WHOLE_KEY;
}
