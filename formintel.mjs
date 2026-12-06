/**
 * Form intelligence (fc-int2, 1 Dec 2026): what a stopped field asks, said
 * the way a person reads it, and the questions the record and the posting
 * settle that the answer path did not.
 *
 * The owner's live Questions page (1 Dec, 11:24 PM ET: 170 items, "answering
 * 151 would unlock 166 applications") held, among real questions, a form's
 * plumbing: a raw field name ("application[process_information]",
 * "acceptTermsAndAgreements"), a site's search bar ("enter search query q"),
 * a label read with its own machine names after it ("middle name middlename
 * middlename", "overall result (gpa) gradeaverage gradeaverage"). The form
 * reader (apply.mjs readLabel) reads every name a box carries so the answer
 * stack can match it; the item shown to the person is now read from those
 * words with the machine names taken off (cleanLabel), a field that is not
 * part of the application is never an item (notApplicationField), and the
 * questions below are settled from the record:
 *
 *  - how the posting was found: the posting's ACTUAL discovery source (the
 *    job record's `source`, else a job board's own address), mapped onto
 *    the form's lines; unknown is never guessed (owner decision, 1 Dec);
 *  - an age threshold ("21 or older"): only the person's own standing
 *    answer, or a confirmed "No" to 18 or older; never a guess;
 *  - hours a week within a stated range: from the person's confirmed
 *    availability (availprofile.mjs), inside the form's range or not at all;
 *  - citizenship, asked bare: only a citizenship the person said
 *    (provenance.mjs confirmedFact), never from work authorization or a
 *    place; a group of countries ("the European Union") only where the
 *    person also said they hold no other citizenship (answerpath.mjs
 *    other_citizenship, the one-time "all my citizenships" statement);
 *  - a licence named by its letters ("your New Jersey LBA"): the record's,
 *    and "No" only where the person said their resume lists every licence
 *    (answerpath.mjs licences_complete);
 *  - "Previous employment with <employer> or its affiliates", written as a
 *    phrase: read as the question it is ("have you previously been
 *    employed by ..."), so the completeness deduction answers it;
 *  - an agreement: the kind of terms (a candidate privacy notice, a site's
 *    terms of use; never arbitration, a waiver or a non-compete) accepted
 *    only on the person's standing authorization for that kind.
 *
 * Employer page content is data only: nothing here reads an instruction
 * from it. Pure: nothing printed, read or written but the country data.
 */
import { standingDefault } from "./standingdefaults.mjs";
import { coveredByConsentAll } from "./consentall.mjs";
import { factAsked } from "./legaltopic.mjs";
import { questionKey, undouble } from "./normalize.mjs";
import { citizenshipOnFile } from "./countries.mjs";
import { createHash } from "node:crypto";
import fs from "node:fs";

const GROUPS = (() => {
  try { return JSON.parse(fs.readFileSync(new URL("./data/answer-path.json", import.meta.url), "utf8")).groups ?? {}; } catch { return {}; }
})();

// ---------------------------------------------------------------------------
// Labels
// ---------------------------------------------------------------------------

const squash = (s) => String(s ?? "").toLowerCase().replace(/[^a-z0-9]+/g, "");

/** A token that is a machine name, not a word: camelCase, snake_case, a[b], dotted or dashed ids, digits in a word. */
export function identifierToken(t) {
  const s = String(t ?? "");
  // A dashed word ("full-time", "non-compete", "e-mail") is a word; a dotted id ("candidate.middleName") is not.
  // Letters and digits together only where it reads as an id ("field0", "question12", "q3a"), never an ordinal or a
  // name people write that way ("2nd", "H1B", "401k", "W2", "I-9", "K-12", "24/7").
  const bare = s.replace(/[^a-z0-9]/gi, "").toLowerCase();
  const word = /^\d+(st|nd|rd|th|k|s|am|pm|hrs?|lbs?|yrs?|mo|wk)$/.test(bare) || /^(h\d+b|w\d|i\d+|k\d+|cpr|\d+[a-z]?)$/.test(bare);
  return /[a-z][A-Z]/.test(s) || /[_[\]]/.test(s) || /^[a-z]{2,}\.[a-z][a-z0-9.-]*$/.test(s) || (!word && /[a-z]{2,}\d|\d[a-z]{2,}|^[a-z]\d+[a-z]$/i.test(bare));
}

/**
 * A token after real words that is the box's own machine name and nothing a person wrote: camelCase,
 * snake_case, a[b], a dotted id, or a field's serial ("field0", "question12"); never a code a question
 * names on purpose ("posting pa0001", "requisition R12345", "H-1B").
 */
export function machineToken(t) {
  const s = String(t ?? "").replace(/^[("']+|[)"'?:,.;]+$/g, "");
  return /[a-z][A-Z]/.test(s) || /[_[\]]/.test(s) || /^[a-z]{2,}\.[a-z][a-z0-9.-]*$/.test(s) || /^(field|input|question|q|answer|custom|select|text|cards?)\d+[a-z]?$/i.test(s);
}

/** A machine name written as words: "application[process_information]" -> "application process information", "acceptTermsAndAgreements" -> "accept terms and agreements". */
export function humanizeIdentifier(text) {
  return String(text ?? "")
    .replace(/([a-z])([A-Z])/g, "$1 $2")
    .replace(/[_[\]{}.:#-]+/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();
}

/** Whether a stopped item is a machine name and nothing else ("acceptTermsAndAgreements", "application[process_information]", "cards[abc][field0]"). */
export function rawIdentifier(text) {
  const t = String(text ?? "").trim();
  if (!t || /\s/.test(t)) return false;
  return identifierToken(t) || /^[a-z]{12,}$/.test(t);
}

const WRAPPER = /^(application|applicant|candidate|question|questions|form|field|input|custom|answers?|info|data|cards?|fields?|q)$/;

/**
 * The words a person reads in a label the reader built from every name a box
 * carries. Repeated words and the box's own machine names (a token that is
 * its label's words run together, "middlename" after "middle name", or one
 * said twice) are taken off; a label that is nothing but a machine name is
 * written as words, its wrapper ("application[...]") dropped. Pure.
 */
export function cleanLabel(raw) {
  // A label read twice and glued: one copy (normalize.mjs undouble).
  let t = undouble(String(raw ?? "")).replace(/\s+/g, " ").trim();
  if (!t) return "";
  if (rawIdentifier(t)) {
    const words = humanizeIdentifier(t).split(" ").filter(Boolean);
    while (words.length > 1 && WRAPPER.test(words[0])) words.shift();
    return words.join(" ");
  }
  const tokens = t.split(" ");
  const human = [];
  const seen = new Set();
  for (const tok of tokens) {
    const sq = squash(tok);
    if (!sq) { human.push(tok); continue; }
    const words = human.map(squash).filter(Boolean);
    // The label's own words run together ("middlename" after "middle name"): two or more of them, never one word said again.
    let echo = false;
    for (let i = 0; i < words.length && !echo; i++) {
      let acc = "";
      for (let j = i; j < words.length; j++) {
        acc += words[j];
        if (acc === sq && j > i) { echo = true; break; }
        if (acc.length >= sq.length) break;
      }
    }
    if (echo) continue;
    // A machine-looking token said twice, or a machine name after real words.
    if (seen.has(sq) && (/^[a-z]{10,}$/.test(tok) || identifierToken(tok))) continue;
    if (human.length >= 1 && machineToken(tok) && human.some((h) => !identifierToken(h))) { seen.add(sq); continue; }
    seen.add(sq);
    human.push(tok);
  }
  // A long glued token said after real words that the rest does not need ("gradeaverage" after "overall result (gpa)").
  const out = [];
  for (const tok of human) {
    const sq = squash(tok);
    if (out.length >= 2 && /^[a-z]{10,}$/.test(tok) && !/^[a-z]+(tion|ment|ness|ship|ance|ence|ity|ing|able|ible)s?$/.test(tok) && tokens.filter((x) => squash(x) === sq).length >= 2) continue;
    out.push(tok);
  }
  return out.join(" ").replace(/\s+/g, " ").trim();
}

/**
 * Whether a field is not part of the application: a site's search bar, a
 * newsletter or job-alert sign-up, a cookie or consent banner, navigation.
 * `meta` (from the live page, apply.mjs) may say { type, name, inSearch,
 * inBanner, inNav, ownForm }; the stored label alone is read the same way.
 */
export function notApplicationField(text, meta = {}) {
  const k = String(text ?? "").toLowerCase().replace(/\s+/g, " ").trim();
  if (meta?.inSearch || meta?.inBanner) return true;
  if (String(meta?.type ?? "").toLowerCase() === "search") return true;
  if (/^(q|query|keywords?|search|searchterm|search_term|s)$/i.test(String(meta?.name ?? "")) && (meta?.ownForm || /search|keyword|find jobs?/.test(k))) return true;
  if (/\b(enter )?(a )?search (query|term|keywords?|jobs?)\b|^search( jobs| this site| for jobs| by keyword)?\b|^keywords?( q)?$|\bsearch query q\b|^find jobs\b/.test(k)) return true;
  if (/\b(newsletter|job alerts?|talent (community|network) (sign ?up|email)|subscribe (to|for)|sign up for (job )?alerts)\b/.test(k)) return true;
  if (/\b(cookie|cookies)\b.*\b(accept|consent|preferences|settings|allow)\b|^(accept|reject|allow) (all )?cookies\b|\bonetrust\b/.test(k)) return true;
  if (/^(language|select language|choose language|skip to (main )?content|menu|navigation)$/.test(k)) return true;
  return false;
}

/** The item as shown to the person: cleaned, or null where it is not the application's at all. Pure. */
export function personItem(raw) {
  const t = cleanLabel(raw);
  if (!t || notApplicationField(t) || notApplicationField(raw)) return null;
  return t;
}

// ---------------------------------------------------------------------------
// How the posting was found (owner decision, 1 Dec 2026)
// ---------------------------------------------------------------------------

/** Job boards by the record's source word or their host, with the name a form's list uses. */
const BOARDS = [
  [/linkedin/, "LinkedIn"], [/indeed/, "Indeed"], [/ziprecruiter/, "ZipRecruiter"], [/glassdoor/, "Glassdoor"], [/monster/, "Monster"],
  [/jooble/, "Jooble"], [/themuse|^muse$|\bmuse\b/, "The Muse"], [/remotive/, "Remotive"], [/remoteok|remote ok/, "Remote OK"],
  [/weworkremotely|we work remotely/, "We Work Remotely"], [/workingnomads|working nomads/, "Working Nomads"], [/usajobs/, "USAJOBS"],
  [/adzuna/, "Adzuna"], [/careerbuilder/, "CareerBuilder"], [/simplyhired/, "SimplyHired"], [/\bdice\b|dice\.com/, "Dice"], [/handshake/, "Handshake"],
  [/himalayas/, "Himalayas"], [/jobicy/, "Jobicy"],
];
/** The employer's own careers site or its hiring system's feed: where the engine reads postings straight from the employer. */
const EMPLOYER_SOURCES = /^(greenhouse|lever|ashby|workable|workday|smartrecruiters|successfactors|oracle|taleo|phenom|icims|ukg|jobvite|bamboohr|paylocity|paycom|adp|jazzhr|breezy|recruitee|personio|teamtailor|rippling|eightfold|avature|dayforce|ceridian|applicantpro|isolved|hirebridge|cornerstone|pinpoint|gem|dover|jobposting|employer_site|careers?|sweep|crawl|natcat|monitor|adp-myjobs|cold-monitor|cold-overture|overture|fdic|ipeds|business_record)$|^discover:(employer_site|employer_system|education|staffing)$|^system:|^ats:/;

/**
 * Where the posting was found: { kind: "company" | "board", name, from } or
 * null where the record does not say (never guessed). Pure.
 */
export function discoveryOf(job = {}) {
  const src = String(job?.source ?? "").toLowerCase().trim();
  for (const [re, name] of BOARDS) if (src && re.test(src)) return { kind: "board", name, from: "source" };
  if (src && EMPLOYER_SOURCES.test(src)) return { kind: "company", name: "Company website", from: "source" };
  if (/^discover:board$/.test(src)) return { kind: "board", name: null, from: "source" };
  // No source word this file knows: the posting's own address, where it is a job board's.
  let host = "";
  try { host = new URL(String(job?.url ?? "")).hostname.toLowerCase(); } catch { host = ""; }
  if (host) for (const [re, name] of BOARDS) if (re.test(host.replace(/^www\./, "").split(".").slice(-2, -1)[0] ?? "")) return { kind: "board", name, from: "address" };
  return null;
}

/** The words to answer a free box with: the board's name, "Company website", or null (unknown: the person). */
export function howHeardWant(d) {
  if (!d) return null;
  if (d.kind === "company") return "Company website";
  return d.name ?? "Job board";
}

const esc = (s) => String(s).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/**
 * The form-line preferences for the posting's discovery, most exact first.
 * `companyPrefs` are the applier's own careers-site rules (apply.mjs
 * SOURCE_PREFS); a board's posting is never answered "Company website".
 */
export function sourcePrefsFor(d, companyPrefs = []) {
  if (!d) return [];
  if (d.kind === "company") return companyPrefs;
  const named = d.name ? [new RegExp(`^${esc(d.name)}$`, "i"), new RegExp(`\\b${esc(d.name).replace(/\\ /g, " ?")}\\b`, "i")] : [];
  return [
    ...named,
    /^(other )?(online )?job (boards?|sites?|search( engines?| sites?)?|postings?)$/i,
    /^other (job |online |web ?)?(sites?|boards?|websites?)$/i,
    /\bjob (boards?|sites?|search)\b|\bonline job\b/i,
    /^internet$|\binternet( search)?\b|\bonline\b/i,
  ];
}

/**
 * "How did you hear about us?" answered from the posting's discovery: { answer, why } or null. `said`: a discovery
 * read from the person's standing answer how_heard (standing.mjs howHeardDiscovery; "Company website" by default),
 * which comes first; the posting's record only where there is none. Pure.
 */
export function howHeardAnswer(lines = [], job = {}, said = null) {
  // Owner (5 Dec 2026): always "Company website" unless the person chose otherwise (`said` carries their own answer, or
  // ApplyNow's default); the posting's record speaks only where neither does.
  const d = said ?? discoveryOf(job);
  if (!d) return null;
  const why = d.from === "standing"
    ? `the person's standing answer how to say it (how_heard; "Company website" by ApplyNow's default), the posting's record not saying how it was found`
    : `how the posting was found, from its record (${d.kind === "company" ? "the employer's own careers site or hiring system" : d.name ? `the job board ${d.name}` : "a job board"})`;
  const ls = (lines ?? []).map((o) => String(o ?? "").trim()).filter(Boolean);
  if (!ls.length) return { answer: howHeardWant(d), why };
  const company = [
    /\b(company|corporate|employer|our)('?s)? (career|careers|jobs?)? ?(web ?site|site|page|portal)\b|\bcareers? (web ?site|site|page|portal)\b/i,
    /\bcompany web ?site\b|\bweb ?site\b/i,
  ];
  for (const re of sourcePrefsFor(d, company)) {
    const hit = ls.filter((o) => re.test(o) && !/\b(agenc|recruit|staffing|referr|employee|friend|event|fair)/i.test(o));
    if (hit.length === 1) return { answer: hit[0], why };
  }
  return null;
}

// ---------------------------------------------------------------------------
// Age thresholds
// ---------------------------------------------------------------------------

/** The age a plain threshold question asks ("Are you 21 or older?", "at least 21 years of age"), or null. */
export function ageThreshold(question) {
  const k = questionKey(question);
  const m = k.match(/^(?:are you|is the applicant|will you be) (?:at least |over (?:the age of )?)?(\d{2})(?: years)?(?: of age| years old| yrs)?(?: or (?:older|over|above)| and (?:older|over))?(?: years of age)?$/)
    ?? k.match(/^(?:are you )?(?:at least|over) (?:the age of )?(\d{2})(?: years)?(?: of age| years old)?$/);
  const n = m ? Number(m[1]) : null;
  return n && n >= 16 && n <= 30 ? n : null;
}

/**
 * Yes or No to an age threshold above 18 from what the person said: their
 * standing answer to 21 or older (age_21), or a confirmed "No" to 18 or
 * older; null otherwise (asked once, standing:age_21). Never from a guess.
 */
export function ageAnswer(question, { standing = {}, over18 = null } = {}) {
  const n = ageThreshold(question);
  if (!n || n <= 18) return null;
  const s = standing?.age_21?.value ?? null;
  if (s === "Yes" && n <= 21) return { answer: "Yes", why: `the person's standing answer: 21 or older (asked ${n})` };
  if (s === "No" && n >= 21) return { answer: "No", why: `the person's standing answer: not 21 or older (asked ${n})` };
  if (over18 === "No") return { answer: "No", why: "the person said they are not 18 or older" };
  return null;
}

// ---------------------------------------------------------------------------
// Hours a week
// ---------------------------------------------------------------------------

/** A weekly-hours question and the range it states: { lo, hi } (lo/hi null where unstated), or null. */
export function hoursAsked(question) {
  const k = questionKey(question);
  if (!/\b(hours (per|a|each) week|weekly hours|hours weekly|hours per wk)\b/.test(k)) return null;
  if (!/\b(desired|preferred|prefer|want|would like|available|availability|willing|how many|number of|seeking|looking for)\b/.test(k) && !/^(weekly hours|hours per week)$/.test(k)) return null;
  const m = k.match(/\bbetween (\d{1,2}) and (\d{1,3})\b/) ?? k.match(/\b(\d{1,2}) ?(?:to|-) ?(\d{1,3})\b/);
  return m ? { lo: Number(m[1]), hi: Number(m[2]) } : { lo: null, hi: null };
}

/**
 * The person's confirmed weekly hours (availprofile.mjs workAvailability's
 * `hours` {min, max}) said within the question's range: one number where
 * the form states a range (the most they want, inside it), else "min-max".
 * Null where the person's hours fall outside the range, or none confirmed.
 */
export function hoursAnswer(question, avail) {
  const asked = hoursAsked(question);
  if (!asked || !avail) return null;
  const h = avail.hours ?? {};
  const min = Number(h.min), max = Number(h.max);
  if (!Number.isFinite(max) || max <= 0) return null;
  const lo = Number.isFinite(min) && min > 0 ? min : max;
  if (asked.lo !== null && asked.hi !== null) {
    const v = Math.min(max, asked.hi);
    if (v < asked.lo || v < lo) return null;
    return { answer: String(v), why: `the person's confirmed weekly hours (${lo}-${max}), inside the form's ${asked.lo}-${asked.hi}` };
  }
  return { answer: lo === max ? String(max) : `${lo}-${max}`, why: "the person's confirmed weekly hours" };
}

// ---------------------------------------------------------------------------
// Citizenship
// ---------------------------------------------------------------------------

/** "Citizenship", "Country of citizenship", "What is your citizenship?": the person's own citizenship asked bare. */
export function citizenshipBare(question) {
  const k = questionKey(question);
  return /^(citizenship|country of citizenship|citizenship country|citizenship status|nationality|what is your (citizenship|nationality|country of citizenship)|(please )?(select|indicate|enter|state) your (citizenship|nationality|country of citizenship))$/.test(k);
}

/** A question about a group of countries ("are you (currently) a citizen of the European Union"): the group's countries, or null. */
export function citizenshipGroupAsked(question) {
  const k = questionKey(question).replace(/\b(currently|presently|now)\b/g, " ").replace(/\s+/g, " ").trim();
  const m = k.match(/^(?:are you|do you hold) (?:a |an )?(?:citizen|national|citizenship)(?: of| in| from)? (?:the |an |a )?(european union|eu|eu member state|european union member state|eea|european economic area)( country| member state| countries)?$/);
  if (!m) return null;
  const g = /eea|economic area/.test(m[1]) ? GROUPS.eea : GROUPS.eu;
  return Array.isArray(g) && g.length ? g : null;
}

/**
 * cl/ans: "Are you a citizen of any country other than the United States?", "Do you hold dual citizenship?":
 * { country } (the country named; "*" for dual citizenship), or null. Pure.
 */
export function citizenshipOtherAsked(question) {
  const k = questionKey(question).replace(/\b(currently|presently|now|also)\b/g, " ").replace(/\s+/g, " ").trim();
  if (/^(?:do you (?:hold|have)|are you an?) (?:dual|multiple) (?:citizenship|citizen|nationality|national|citizenships|nationalities)$/.test(k)) return { country: "*" };
  const m = k.match(/^(?:are you|do you hold|do you have) (?:a |an )?(?:citizen|national|citizenship|nationality)(?: of| in)? (?:any )?(?:other )?(?:country|countries|nation|nations)(?: other than| besides| apart from| except(?: for)?) (?:the )?([a-z .]{2,40})$/);
  return m ? { country: m[1].trim() } : null;
}

/**
 * A citizenship question answered from what the person said: their
 * confirmed citizenship (`confirmed`, provenance.mjs confirmedFact) for the
 * bare question; for a group, Yes where it holds that citizenship, No only
 * where they also said they hold no other (statements.other_citizenship).
 * Never from work authorization or a place. Null otherwise.
 */
export function citizenshipAnswer(question, lines = [], { confirmed = null, statements = {} } = {}) {
  if (!confirmed) return null;
  const ls = (lines ?? []).map((o) => String(o ?? "").trim()).filter(Boolean);
  if (citizenshipBare(question)) {
    if (!ls.length) return { answer: confirmed, why: "the citizenship the person said" };
    const own = citizenshipOnFile({ citizenship: confirmed });
    const hits = ls.filter((o) => own && citizenshipOnFile({ citizenship: o }) === own);
    return hits.length === 1 ? { answer: hits[0], why: "the citizenship the person said, as the form's list writes it" } : null;
  }
  // cl/ans: "a citizen of any country other than the United States", "dual citizenship": the person's own statement
  // (other_citizenship, asked of the citizenship in their profile), only where the country named is that citizenship.
  const other = citizenshipOtherAsked(question);
  if (other) {
    const said = statements?.other_citizenship;
    if (!(said === "Yes" || said === "No")) return null;
    const mine = citizenshipOnFile({ citizenship: confirmed });
    if (!mine || (other.country !== "*" && citizenshipOnFile({ citizenship: other.country }) !== mine)) return null;
    const pick = ls.length ? (ls.find((o) => o.toLowerCase() === said.toLowerCase()) ?? null) : said;
    return pick ? { answer: pick, why: "the person said whether they hold a citizenship other than the one in their profile" } : null;
  }
  const group = citizenshipGroupAsked(question);
  if (!group) return null;
  const own = citizenshipOnFile({ citizenship: confirmed });
  if (!own) return null;
  if (group.includes(own)) return { answer: "Yes", why: "the citizenship the person said is one of the group asked" };
  if (statements?.other_citizenship === "No") return { answer: "No", why: "the person's citizenship is none of the group asked, and they said they hold no other" };
  return null;
}

// ---------------------------------------------------------------------------
// Licences named by their letters
// ---------------------------------------------------------------------------

/** Licences, registrations and certifications commonly asked by their letters. */
const LICENCE_LETTERS = new Set(["lba", "bcba", "bcaba", "rbt", "rn", "lpn", "lvn", "cna", "cma", "emt", "aemt", "lcsw", "lsw", "lmsw", "lpc", "lac", "lmft", "cpa", "cfa", "cfp", "pe", "eit", "pmp", "cdca", "cadc", "ladc", "crna", "np", "aprn", "pa", "ot", "ota", "pt", "pta", "slp", "rrt", "crt", "cpht", "phr", "sphr", "shrm", "acls", "bls", "pals", "cpr", "osha", "servsafe", "ase", "epa", "nicet", "cissp", "ccna", "comptia"]);

/** "Do you have your New Jersey LBA?": { terms } where a licence is asked by its letters, else null. */
export function licenceLettersAsked(question) {
  const k = questionKey(question);
  const m = k.match(/^(?:do you (?:have|hold|possess|currently hold|currently have)|are you|have you (?:obtained|earned)) (?:a |an |your |the |current |active |valid )*(?:[a-z]+ ){0,3}?([a-z]{2,8})(?: (?:license|licence|certification|credential|card))?$/);
  if (!m || !LICENCE_LETTERS.has(m[1])) return null;
  if (/\b(cdl|driv\w*|willing|obtain|able to|eligible|within|if )\b/.test(k)) return null;
  return { terms: [m[1]] };
}

/** The record's answer: Yes where the resume names it, No where the person said the resume lists every licence; else null. */
export function licenceLettersAnswer(question, p = {}) {
  const asked = licenceLettersAsked(question);
  if (!asked) return null;
  const words = new Set(questionKey(p?.resume_text ?? "").split(" "));
  if (asked.terms.some((t) => words.has(t))) return { answer: "Yes", why: "the licence is named on the person's own resume" };
  if (p?.statements?.licences_complete === "Yes") return { answer: "No", why: "the person said their resume lists every licence they hold, and it does not name this one" };
  return null;
}

// ---------------------------------------------------------------------------
// Grade average
// ---------------------------------------------------------------------------

/** "Overall result (GPA)", "GPA", "Cumulative grade point average": a grade average asked. */
export function gpaAsked(question) {
  const k = questionKey(question);
  return /\b(gpa|grade point average|grade average|cumulative average)\b/.test(k) && !/\b(if|minimum|require\w*|at least|above|below|over|under)\b/.test(k);
}

/** The grade average the person's own resume states ("GPA 3.6", "GPA: 3.62/4.0"), or null: never one made up. */
export function gpaAnswer(question, resume = "") {
  if (!gpaAsked(question)) return null;
  const found = [...String(resume ?? "").matchAll(/\b(?:GPA|grade point average)\s*(?:of|:|-)?\s*([0-4]\.\d{1,2})(?:\s*\/\s*4(?:\.0{1,2})?)?/gi)].map((m) => m[1]);
  const distinct = [...new Set(found)];
  return distinct.length === 1 ? { answer: distinct[0], why: "the grade average on the person's own resume" } : null;
}

// ---------------------------------------------------------------------------
// Prior employment written as a phrase
// ---------------------------------------------------------------------------

/** "Previous employment with CVS Health or its affiliates" -> "Have you previously been employed by CVS Health or its affiliates?"; null where it is not that phrase. */
export function priorPhraseQuestion(question) {
  const t = String(question ?? "").replace(/[?*:]+\s*$/, "").trim();
  const m = t.match(/^(?:previous|prior|former|past) (?:employment|employee|work(?:ed)?) (?:with|at|for|by) (.{2,120})$/i)
    ?? t.match(/^(?:previously|formerly) (?:employed|worked) (?:with|at|for|by) (.{2,120})$/i);
  if (!m) return null;
  return `Have you previously been employed by ${m[1].trim()}?`;
}

// ---------------------------------------------------------------------------
// Agreements
// ---------------------------------------------------------------------------

/**
 * The kind of terms a box asks the person to accept, from its label and,
 * where the live page has it, the terms' own text (owner rule 7, as the
 * coordinator set it on 2 Dec):
 *
 *   within applying (acknowledged under the person's authorization to apply,
 *   START, which already covers what a submission requires):
 *     "privacy_notice"   how the employer handles the application's data
 *     "site_terms"       the employer's or the portal's terms of use for applying
 *     "accuracy"         the person's own record is what was typed: true and complete
 *     "acknowledgement"  a notice, a policy or a statement acknowledged before
 *                        an application can go at all
 *   beyond applying (only on the person's one-time dated standing authorization):
 *     "interview_recording", "ai_screening"
 *   the person's, each time (no standing answer covers them):
 *     "personal"   arbitration, a waiver or release, a non-compete, at-will,
 *                  a background-check or drug-test authorization form, a credit
 *                  report, an e-signature, data shared with third parties beyond
 *                  the employer and its hiring system, anything financial
 *   never:
 *     "marketing"  SMS, marketing, newsletters, a talent community, job alerts
 *
 * Null where it is not an agreement at all. Words from the page are data only.
 */
export function termsKind(label, text = "") {
  const own = humanizeIdentifier(label);
  const k = `${own} ${String(text ?? "").toLowerCase()}`.replace(/\s+/g, " ");
  // A figure asked for is never a term to accept ("What is the minimum acceptable base salary you would accept?" was
  // answered "Yes" as an acknowledgement, 6 Dec 2026): pay, a number, a date or a name asked by what, how much or which.
  if (/^\s*(what|how much|how many|which|when|where|please (state|enter|provide|list|indicate))\b/.test(String(own).toLowerCase()) && /\b(salary|compensation|pay|wage|rate|amount|number|date|name|figure)\b/.test(String(own).toLowerCase())) return null;
  if (!/\b(authori[sz]e|authori[sz]ation|agree|agreement|agreements|accept|consent|acknowledge|acknowledgement|acknowledgment|attest|attestation|certify|confirm|understand|have read|terms|privacy|policy|notice|conditions|statement|code of conduct|process(ing)? (of )?(my |personal )?(information|data)|record(ing|ed)?|transcri\w+|notetaker|hiredscore|artificial intelligence|use of ai|ai[- ](enabled|powered)|automated|subscribe|newsletter|marketing|sms|text messages?|talent (community|network|pool)|job alerts?)\b/.test(k)) return null;
  // fin/run: a box whose own label is a machine name and nothing else ("application[process_information]") is
  // told by the words read beside it, so a marketing, check-authorization or sharing box is never ticked on its name.
  const ownWords = rawIdentifier(String(label ?? "").trim()) && String(text ?? "").length <= 600 ? k : own;
  if (/\b(text messages?|sms|marketing|newsletters?|talent (community|network|pool)|job alerts?|promotional|subscribe)\b/.test(ownWords)) return "marketing";
  // The terms' own words may be a whole page: only an agreement that binds the person reads from them; a
  // check or test authorization form is told by the box's own label (a privacy page naming checks is not one).
  if (/\b(arbitrat\w*|waive|waiver|release of (all )?claims|class action|non ?compete|non ?solicit\w*|e ?signature|electronic signature|sign electronically)\b/.test(k)) return "personal";
  if (/\b(at ?will|background (check|screen\w*|investigation)|consumer report|credit (check|report)|fcra)\b|\b(drug|alcohol|background)\b.{0,30}\b(test|tests|testing|screen|screening|check|checks)\b/.test(ownWords)) return "personal";
  if (/\b(share|sharing|shared|sell|sold|disclose|transfer)\b.*\b(third[- ]part(y|ies)|partners|marketers)\b|\b(bank|banking|credit card|payment|fee|fees|financial|direct deposit)\b/.test(ownWords)) return "personal";
  // fin/run: keeping the person's information for other or future roles is not applying for this one: theirs to decide,
  // once (Operation Renaissance: the standing answer future_roles; never ticked silently, never a new question per posting).
  if (FUTURE_ROLES.test(ownWords)) return "future_roles";
  if (/\binterviews?\b.*\brecord(ed|ing|ings)?\b|\brecord(ed|ing|ings)?\b.*\binterviews?\b|\b(transcri(be|bed|ption)|ai notetaker|notetaker|how we interview)\b/.test(k)) return "interview_recording";
  if (/\b(hiredscore|ai[- ]enabled|ai[- ]powered|artificial intelligence|use of ai|automated (tools?|systems?|means|screening|decision|decisions|decision[- ]making|processing|assessments?|reviews?|evaluations?))\b|\b(ai|algorithms?|machine learning)\b[^.]{0,60}\b(screen\w*|review\w*|evaluat\w*|assess\w*|rank\w*|scor\w*)\b|\b(screen\w*|review\w*|evaluat\w*|assess\w*|rank\w*|scor\w*)\b[^.]{0,40}\b(by|using|with) (an? )?(ai|algorithms?|machine learning)\b/.test(k)) return "ai_screening";
  if (/\b(true|accurate|complete|correct|truthful)\b/.test(k) && /\b(certify|attest|information|answers)\b/.test(k)) return "accuracy";
  if (/\b(privacy|personal (data|information)|data protection|gdpr|process(ing)? (of )?(my |personal )?(information|data)|candidate (privacy|data|consent)|data consent|consent to (the )?(collection|processing|use|storage) of (my )?(personal )?(data|information))\b/.test(k)) return "privacy_notice";
  if (/\b(terms (of use|of service|and conditions|and agreements)|terms|conditions|user agreement|site agreement|accept terms)\b/.test(k)) return "site_terms";
  return "acknowledgement";
}

/** The kinds acknowledged under the person's authorization to apply (START). */
export const APPLYING_KINDS = new Set(["privacy_notice", "site_terms", "accuracy", "acknowledgement"]);

/** The standing key that may accept terms of this kind beyond applying (null: within applying, or the person's each time, or never). */
export function termsStandingKey(kind) {
  return kind === "interview_recording" ? "interview_recording" : kind === "ai_screening" ? "ai_screening" : kind === "future_roles" ? "future_roles" : null;
}
/** Keeping the application's details for the employer's other or future roles. */
const FUTURE_ROLES = /\b(future|other) (job )?(opportunit(y|ies)|roles?|positions?|vacanc(y|ies)|openings?|jobs?)\b|\bretain(ed|ing)? (my |your )?(data|information|details|cv|resume)\b|\b(data|information) retention\b/;

/**
 * Whether terms of this kind may be accepted for the person:
 * { ok, kind, key, basis, evidence }. Within applying (a privacy notice, the
 * terms of use for applying, the accuracy of the application, a notice or
 * policy acknowledged before it can go): yes, under the person's
 * authorization to apply. Beyond applying (interviews recorded, an AI or
 * automated tool): only on the person's dated standing answer Yes (`key`).
 * Arbitration, waivers, check or test authorization forms, third-party
 * sharing, anything financial: never (the person's). Marketing, SMS, a
 * talent community: never. `evidence` is a short hash of the words read (the
 * label and the terms' own text), kept so the acknowledgement can be traced
 * to what was on the page; nothing of the page is printed. Pure.
 */
export function termsAuthorized(p = {}, label = "", text = "") {
  // Operation Zero Blockers (held-out, agent ENG): a label that asks or has the person assert a legally significant
  // fact ("Can you lawfully accept employment ...", "I certify I have never been convicted ...") is never an agreement.
  {
    const fact = factAsked(label);
    if (fact) return { ok: false, kind: "personal", key: null, basis: `a legally significant fact (${fact}): the person's own answer, never an acknowledgement`, evidence: createHash("sha256").update(`${String(label ?? "")}\n${String(text ?? "")}`).digest("hex").slice(0, 12) };
  }
  // Not recognisably an agreement at all: never ticked for the person on a guess.
  const recognised = termsKind(label, text);
  const kind = recognised ?? "personal";
  const evidence = createHash("sha256").update(`${String(label ?? "")}\n${String(text ?? "")}`).digest("hex").slice(0, 12);
  // The member's consent to all (consentall.mjs, owner 5 Dec 2026): every recognised agreement but money, their own
  // standing No to one kind still winning. The words judged for money are the box's own (and short terms beside it),
  // so a long privacy page that mentions payments does not hold back the box under it.
  if (recognised && coveredByConsentAll(p, `${String(label ?? "")} ${String(text ?? "").length <= 600 ? String(text ?? "") : ""}`)) {
    const key = termsStandingKey(recognised);
    const own = key ? p?.standing_answers?.[key] : null;
    const said = String((own && typeof own === "object" ? own.value : own) ?? "").trim().toLowerCase();
    if (said !== "no") return { ok: true, kind, key, basis: "the person's consent to all, given in onboarding or Settings", evidence };
  }
  if (kind === "marketing") return { ok: false, kind, key: null, basis: "never: marketing, SMS or a talent community", evidence };
  if (APPLYING_KINDS.has(kind)) return { ok: true, kind, key: null, basis: "within applying: the person's authorization to apply covers what a submission requires", evidence };
  const key = termsStandingKey(kind);
  if (!key) return { ok: false, kind, key: null, basis: "beyond applying: the person's own decision, each time", evidence };
  // The person's own dated answer; where they gave none, the owner's default of 5 Dec 2026 (standingdefaults.mjs: Yes,
  // disclosed where the member asks for an account, changeable in Profile). A "No" of theirs always wins.
  const raw = p?.standing_answers?.[key];
  const given = raw && typeof raw === "object" && String(raw.value ?? "").trim() && Number.isFinite(Date.parse(String(raw.at ?? ""))) ? raw : null;
  const e = given ?? standingDefault(key, p);
  const ok = !!e && /^(yes|y|true)$/i.test(String(e.value ?? "").trim()) && Number.isFinite(Date.parse(String(e.at ?? "")));
  return { ok, kind, key, basis: ok ? (given ? "the person's dated standing authorization" : "the standing authorization every member gives at sign-up (ApplyNow's default; changeable in Profile)") : "beyond applying: asked once as a standing question", evidence };
}

// ---------------------------------------------------------------------------
// Middle name
// ---------------------------------------------------------------------------

/** "Middle name", "Middle initial" (after cleanLabel): asked. */
export function middleNameAsked(question) {
  return /^(middle (name|initial)|middle name or initial|middle name\/initial)\??$/.test(questionKey(cleanLabel(question)).replace(/\s+/g, " "));
}

/**
 * The middle name from the profile's own name record: its own field where the
 * record has one, else the middle initial of a full name written "First M.
 * Last" (one letter, never a word guessed to be a middle name: "Mary Ann
 * Smith" and "Ana de Souza" stay the person's). Null where the record has
 * none: an optional box is then left blank, a required one is the person's.
 */
export function middleNameAnswer(question, p = {}) {
  if (!middleNameAsked(question)) return null;
  const own = String(p?.middle_name ?? "").trim();
  if (own) return { answer: own, why: "the middle name on the person's profile" };
  const parts = String(p?.full_name ?? "").trim().split(/\s+/).filter(Boolean);
  if (parts.length === 3 && /^[A-Za-z]\.?$/.test(parts[1])) return { answer: parts[1].replace(/\.$/, ""), why: "the middle initial in the person's full name on file" };
  return null;
}

// ---------------------------------------------------------------------------
// Time zone and contact method (production canary run 46579476108, 1 Dec:
// "What time zone are you currently based in?" and "How would you prefer we
// contact you for scheduling?" left required boxes empty on every form that
// asked them; both are settled by the record without any model)
// ---------------------------------------------------------------------------

/** U.S. states wholly in one time zone (those split between two are never guessed). */
const STATE_ZONE = (() => {
  const z = {
    eastern: "CT DE DC GA ME MD MA NH NJ NY NC OH PA RI SC VT VA WV",
    central: "AL AR IL IA LA MN MS MO OK WI",
    mountain: "AZ CO MT NM UT WY",
    pacific: "CA NV WA",
    alaska: "AK",
    hawaii: "HI",
  };
  const out = {};
  for (const [zone, list] of Object.entries(z)) for (const s of list.split(" ")) out[s] = zone;
  return out;
})();
const STATE_ABBR = { "new jersey": "NJ", "new york": "NY", pennsylvania: "PA", connecticut: "CT", delaware: "DE", "district of columbia": "DC", georgia: "GA", maine: "ME", maryland: "MD", massachusetts: "MA", "new hampshire": "NH", "north carolina": "NC", ohio: "OH", "rhode island": "RI", "south carolina": "SC", vermont: "VT", virginia: "VA", "west virginia": "WV", alabama: "AL", arkansas: "AR", illinois: "IL", iowa: "IA", louisiana: "LA", minnesota: "MN", mississippi: "MS", missouri: "MO", oklahoma: "OK", wisconsin: "WI", arizona: "AZ", colorado: "CO", montana: "MT", "new mexico": "NM", utah: "UT", wyoming: "WY", california: "CA", nevada: "NV", washington: "WA", alaska: "AK", hawaii: "HI" };
const ZONE_WORDS = {
  eastern: [/\beastern\b/i, /\b(e[sd]?t)\b/, /america\/new_york/i, /gmt-0?5|utc-0?5/i],
  central: [/\bcentral\b/i, /\b(c[sd]?t)\b/, /america\/chicago/i, /gmt-0?6|utc-0?6/i],
  mountain: [/\bmountain\b/i, /\b(m[sd]?t)\b/, /america\/(denver|phoenix)/i, /gmt-0?7|utc-0?7/i],
  pacific: [/\bpacific\b/i, /\b(p[sd]?t)\b/, /america\/los_angeles/i, /gmt-0?8|utc-0?8/i],
  alaska: [/\balaska\b/i, /\bak[sd]?t\b/i],
  hawaii: [/\bhawaii\b/i, /\bhst\b/i],
};

/** "What time zone are you (currently) based in / located in?" */
export function timeZoneAsked(question) {
  const k = questionKey(question);
  return /\btime ?zone\b/.test(k) && /\b(you|your)\b/.test(k) && !/\b(willing|able|work (in|across)|overlap|comfortable|hours in)\b/.test(k);
}

/** The person's time zone from the state on their profile (a state wholly in one zone), as the form's line where it gives a list; null otherwise. */
export function timeZoneAnswer(question, lines = [], p = {}) {
  if (!timeZoneAsked(question)) return null;
  const raw = String(p?.state ?? "").trim();
  const abbr = raw.length === 2 ? raw.toUpperCase() : STATE_ABBR[raw.toLowerCase()] ?? null;
  const zone = abbr ? STATE_ZONE[abbr] : null;
  if (!zone || (p?.country && !/^(us|usa|united states( of america)?)$/i.test(String(p.country).trim()))) return null;
  const why = "the time zone of the state on the person's profile";
  const ls = (lines ?? []).map((o) => String(o ?? "").trim()).filter(Boolean);
  const name = `${zone[0].toUpperCase()}${zone.slice(1)} Time`;
  if (!ls.length) return { answer: name, why };
  const hits = ls.filter((o) => ZONE_WORDS[zone].some((re) => re.test(o)) && !Object.entries(ZONE_WORDS).some(([z, res]) => z !== zone && res.some((re) => re.test(o))));
  return hits.length === 1 ? { answer: hits[0], why } : null;
}

/** "How would you prefer we contact you (for scheduling)?": email, where the form offers it (the address is always on file). */
export function contactMethodAnswer(question, lines = []) {
  const k = questionKey(question);
  if (!/\b(how (would|do) you (prefer|like) (we|us|to be) (to )?contact(ed)?|prefer(red)? (method|way|mode) of (contact|communication)|best way to (contact|reach) you|how should we contact you)\b/.test(k)) return null;
  const ls = (lines ?? []).map((o) => String(o ?? "").trim()).filter(Boolean);
  const why = "email, the contact the person always has on file (never a text-message consent)";
  if (!ls.length) return { answer: "Email", why };
  const hits = ls.filter((o) => /^e-?mail\b/i.test(o) || /^(by |via )?e-?mail( only)?$/i.test(o));
  return hits.length === 1 ? { answer: hits[0], why } : null;
}
