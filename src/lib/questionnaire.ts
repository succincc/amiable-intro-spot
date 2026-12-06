// ============================================================================
// questionnaire.ts: the questions one person's postings are waiting on, once
// each, however many forms asked them and however each form wrote them.
//
// A form that will not go without an answer nothing on file gives is parked
// as needs_help / "incomplete", and its note names what stopped it
// ("... Stopped before clicking: Are you 18 or older?; Desired hours (per
// week)"). The same few questions stop posting after posting, each written
// its own way. Here they are read off the notes, put together where they
// are one question, and said once, with how many postings each holds up and
// the kind of answer each wants: yes or no, one of the form's own choices, a
// number, a date, or words.
//
// Two writings are one question only where nothing they could be answered
// differs by (questionKey, the panel's copy of the engine's normalize.mjs):
// "years of retail experience" and "years of management experience" stay
// two, "are you 18" and "are you 21" stay two, and a question about "this
// employer" stays with its employer. Age questions are put together by the
// age they ask about and which way round ("at least 21" is one, "under 18"
// another), and only where they ask nothing else.
//
// Where the profile holds the one fact a question comes from (citizenship,
// a date of birth, over 18, salary, and the like) and it is blank there, the
// question is asked as that fact, saved to the profile. Everything else is
// a saved answer to that question, confirmed by the person. Nothing here
// answers anything: what comes back is only what the person is asked.
//
// The database holds a copy of the same reading (migration
// 20261129050000: question_key, question_stops, question_profile_field,
// question_for_person), used when an answer is saved to send each posting
// that was waiting on it back to the queue. loadtest/question-keys.json is
// the one list of examples the engine, this file and the database are held
// to (src/lib/questionnaire.test.ts, unit.mjs, loadtest/questionnaire.test.sql).
// ============================================================================

// --------------------------------------------------------------------------
// One question under its several writings: the engine's normalize.mjs
// questionKey, word for word.
// --------------------------------------------------------------------------
import {
  MORE_STATEMENT_LABELS,
  machineStop,
  moreSettles,
  moreStatementFor,
  stemStatement,
} from "./answerpath.ts";
import { personItem } from "./formintel.ts";
import { givenStanding, standingDefault } from "./standing.ts";
import { onceAsked } from "./labelagain.ts";

const NUMBER_WORDS: Array<[string, string]> = [
  ["twenty one", "21"],
  ["twenty five", "25"],
  ["one", "1"],
  ["two", "2"],
  ["three", "3"],
  ["four", "4"],
  ["five", "5"],
  ["six", "6"],
  ["seven", "7"],
  ["eight", "8"],
  ["nine", "9"],
  ["ten", "10"],
  ["eleven", "11"],
  ["twelve", "12"],
  ["thirteen", "13"],
  ["fourteen", "14"],
  ["fifteen", "15"],
  ["sixteen", "16"],
  ["seventeen", "17"],
  ["eighteen", "18"],
  ["nineteen", "19"],
  ["twenty", "20"],
  ["thirty", "30"],
  ["forty", "40"],
  ["fifty", "50"],
];
const SPELLINGS: Array<[string, string]> = [
  ["authorised", "authorized"],
  ["authorisation", "authorization"],
  ["organisation", "organization"],
  ["licence", "license"],
  ["licences", "licenses"],
  ["labour", "labor"],
  ["centre", "center"],
  ["programme", "program"],
  ["behaviour", "behavior"],
  ["favour", "favor"],
  ["honour", "honor"],
  ["e mail", "email"],
];

/** The employer's name as questionKey looks for it: lower case, no "Inc." or "The". */
export function firmOf(company: unknown): string {
  return String(company ?? "")
    .toLowerCase()
    .replace(/[^a-z0-9 ]+/g, " ")
    .replace(/\b(inc|llc|ltd|corp|corporation|company|co|group|holdings|the)\b/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

// Compiled once: questionKey runs for every answer against every stop of every
// parked posting, and building these per call was most of the dashboard's time
// (P0, 3 Dec: getJourney 108 s on 535 postings and 1,500 answers).
const SPELLING_RES: Array<[RegExp, string]> = SPELLINGS.map(([from, to]) => [
  new RegExp(`\\b${from}\\b`, "g"),
  to,
]);
const NUMBER_RES: Array<[RegExp, string]> = NUMBER_WORDS.map(([from, to]) => [
  new RegExp(`\\b${from}\\b`, "g"),
  to,
]);
const FIRM_RES = new Map<string, RegExp>();
function firmRe(firm: string): RegExp {
  let re = FIRM_RES.get(firm);
  if (!re) {
    if (FIRM_RES.size > 5000) FIRM_RES.clear();
    re = new RegExp(`\\b${firm}s?\\b`, "g");
    FIRM_RES.set(firm, re);
  }
  return re;
}
/** questionKey's results, by employer and wording: it is pure, and asked the same thing many times over. */
const KEYS = new Map<string, string>();
const KEYS_MAX = 50_000;

export function questionKey(question: unknown, company: unknown = ""): string {
  const q = String(question ?? "");
  const c = String(company ?? "");
  const memo = `${c}\u0000${q}`;
  const hit = KEYS.get(memo);
  if (hit !== undefined) return hit;
  const out = computeQuestionKey(q, c);
  if (KEYS.size >= KEYS_MAX) KEYS.clear();
  KEYS.set(memo, out);
  return out;
}

/** The wording as far as the employer's name: the same for every employer. */
const STAGES = new Map<string, string>();
function beforeFirm(question: string): string {
  const hit = STAGES.get(question);
  if (hit !== undefined) return hit;
  let t = question.toLowerCase().normalize("NFKD").replace(/[̀-ͯ]/g, "");
  t = t.replace(
    /[([]\s*(required|optional|if applicable|select one|choose one|please select|please choose|yes\s*\/\s*no|y\s*\/\s*n)\s*[)\]]/g,
    " ",
  );
  t = t.replace(/([?*:])\s*(required|mandatory|optional)\s*$/, "$1");
  t = t.replace(/^\s*(required|mandatory|optional)\s*[:*-]\s*/, "");
  t = t.replace(/\*+/g, " ");
  t = t.replace(/^\s*q(uestion)?\s*\d{1,2}\s*[.):-]\s*/, "").replace(/^\s*\d{1,2}\s*[.)]\s+/, "");
  t = t.replace(/&/g, " and ");
  t = t
    .replace(/['’]/g, "")
    .replace(/[^a-z0-9+ ]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  t = t.replace(/^please /, "").replace(/ (yes or no|yes no|y n)$/, "");
  if (STAGES.size >= KEYS_MAX) STAGES.clear();
  STAGES.set(question, t);
  return t;
}

/** The wording from the employer's name on. */
function afterFirm(t0: string): string {
  let t = t0
    .replace(/\b(this|our) (company|organization|organisation|firm|business)\b/g, "this employer")
    .replace(
      /this employer( (inc|llc|ltd|corp|corporation|co|company|group|holdings))+\b/g,
      "this employer",
    );
  for (const [re, to] of SPELLING_RES) t = t.replace(re, to);
  t = t.replace(/\b(the )?(united states of america|united states|u s a|u s|usa)\b/g, "us");
  for (const [re, to] of NUMBER_RES) t = t.replace(re, to);
  return t.replace(/\s+/g, " ").trim();
}

const FIRMS = new Map<string, string>();
function firmCached(company: string): string {
  let f = FIRMS.get(company);
  if (f === undefined) {
    if (FIRMS.size > 5000) FIRMS.clear();
    f = firmOf(company);
    FIRMS.set(company, f);
  }
  return f;
}

function computeQuestionKey(question: string, company: string): string {
  const t = beforeFirm(question);
  const firm = firmCached(company);
  // Only a wording that names the employer reads differently for it; every
  // other wording's key is the same for every employer, and is shared.
  if (firm.length >= 3 && t.includes(firm))
    return afterFirm(t.replace(firmRe(firm), "this employer"));
  if (!company) return afterFirm(t);
  return questionKey(question, "");
}

// --------------------------------------------------------------------------
// What a stop note names.
// --------------------------------------------------------------------------
export type Stop = { item: string; cut: boolean };

/**
 * The questions a parked posting's note says stopped it, in order. The
 * applier writes them after "Stopped before clicking:", "refused to move
 * past this screen over:" or "stopped on:", parted by ";"; a field's label
 * is kept to 60 characters and the whole note to 300, so an item may have
 * been cut short (cut). A pick-one's name in brackets after its question,
 * Workday's "Error-" before it and "The field ... is required" after it,
 * and the mark of a second identical stop are taken off.
 */
export function stopItems(note: unknown): Stop[] {
  const whole = String(note ?? "").replace(/\s*\[the same again after a retry[^\]]*\]\s*$/i, "");
  const m = whole.match(
    /(?:stopped before clicking|refused to move past this screen over|stopped on):\s*(.*)$/is,
  );
  if (!m) return [];
  const parts = String(m[1] ?? "")
    .split(";")
    .map((s) => s.trim())
    .filter(Boolean);
  return parts
    .map((raw, i) => {
      const bare = raw.replace(/ \[[^\][]*\]?$/, "");
      const said = bare
        .replace(/^error-\s*/i, "")
        .replace(/\s+the field .+ is required\b.*$/i, "")
        .trim();
      // As a person reads it (formintel.ts): a box's own machine names taken off; a site's search bar,
      // newsletter, cookie banner or navigation never an item (the owner's live page, 1 Dec).
      const item = personItem(said);
      // A label kept to 60 characters, a pick-one's question to 70, the note to 300.
      // apx/ans: the same rule as stopwords.mjs itemCut (unit.mjs checks the two agree): a note written
      // whole ("Each item is named whole.") is never read as cut; an item ending in its question mark is whole.
      const cut = itemCut(bare, i === parts.length - 1, whole);
      return { item, cut };
    })
    .filter((s) => s.item.length > 0);
}

/** Whether one item of a stop note is cut short: as stopwords.mjs itemCut, word for word. Pure. */
export function itemCut(bare: string, last: boolean, whole: string): boolean {
  const b = String(bare ?? "").trim();
  if (/(\.\.\.|…)$/.test(b)) return true;
  if (/\?\s*\**$/.test(b)) return false;
  const w = String(whole ?? "");
  if (/\beach item (?:is |below )?named whole\b/i.test(w))
    return Boolean(last) && [299, 300, 599, 600].includes(w.length);
  return [59, 60, 69, 70].includes(b.length) || (Boolean(last) && w.length >= 299);
}

/**
 * Whether a stop's question is this one. The same words; or, where the
 * stop was cut short, the same words as far as it goes (its last, perhaps
 * broken, word aside), long enough not to be chance.
 */
export function keyMatches(stopKey: string, cut: boolean, key: string): boolean {
  if (!stopKey || !key) return false;
  if (stopKey === key) return true;
  if (!cut) return false;
  const stem = stopKey.replace(/ ?\S*$/, "");
  return stem.length >= 30 && key.startsWith(`${stem} `);
}

/**
 * Whether a stopped item is a question for the person at all. Not the
 * resume or a file, a password or a code, a part of a social security
 * number or a date of birth (never typed into a form by this system), the
 * name and contact details (always on file; a stop there is the program's
 * to fix), a form's own plumbing (an id, a widget's type), or the
 * applier's own note that a list would not take an answer on file.
 */
const NOT_FOR_PERSON =
  /^a list would not take the answer|\bresume\b|\bcv\b|cover letter|no file input|\bupload|\battach|password|passcode|verification code|\bpin\b|social security|\bssn\b|date of birth|birth ?date|birthday|\bdob\b|^unnamed (field|choice)$|^(prefix|suffix|title|salutation)\b|^((first|last|middle|full|legal|preferred|given|family) )?name$|^(e-?mail|phone|mobile|telephone|cell)( number| address)?$|^((street|home|mailing) )?address( line \d)?$|^(city|state|province|zip|zip code|postal code|country|county)$|^primaryquestionnaire--|^select one required [0-9a-f]{16,}|datesection|^(month|year)\b|^(start|end|from|to) ?date ?(month|year|day)\b|^(company|role description|degree|overall result|phone device type)$|^if (yes|no|so|applicable),? |^other agency\b|^please (select as appropriate|of the below options)|^note to california residents|^[a-z]*[0-9_-][a-z0-9_-]*$|^(text|select|textarea|checkbox|radio|tel|number|date|combobox|search)$/i;

export function forPerson(item: unknown): boolean {
  const t = String(item ?? "").trim();
  return t.length > 0 && !NOT_FOR_PERSON.test(t);
}

// --------------------------------------------------------------------------
// Ages, and the profile's own facts.
// --------------------------------------------------------------------------

/** The age a question (as a questionKey) asks about, and which way round; null when it asks none. As eligibility.mjs ageThreshold. */
export function ageThreshold(key: string): { n: number; under: boolean } | null {
  const t = String(key ?? "");
  if (
    /experience|worked|employment history|in business|in the industry|in this role|of service/.test(
      t,
    )
  )
    return null;
  // A number of something else is not an age: "at least 20 hours per week".
  const t2 = t.replace(
    /\b(1[4-9]|2[0-5]) ?(hours?|hrs|miles?|pounds?|lbs?|kg|kilos?|days?|weeks?|months?|minutes?|mins?|credits?|units?|percent|dollars?|feet|ft|people|employees|shifts?|per)\b/g,
    " ",
  );
  const N = "(1[4-9]|2[0-5])";
  const under = t2.match(
    new RegExp(`\\b(?:under|younger than|below|less than)(?: the age of)? ${N}\\b`),
  );
  if (under) return { n: Number(under[1]), under: true };
  const pats = [
    new RegExp(
      `\\b(?:at least|over|older than|minimum age(?: of)?|minimum of|age of|aged) ${N}\\b`,
    ),
    new RegExp(`\\b${N}(?: years?)?(?: old| of age)? (?:or|and) (?:older|over|above|up)\\b`),
    new RegExp(`\\b${N} ?\\+`),
    new RegExp(`\\b${N} years? (?:old|of age)\\b`),
  ];
  for (const p of pats) {
    const m = t2.match(p);
    if (m) return { n: Number(m[1]), under: false };
  }
  return null;
}

/** An age question that asks nothing else ("are you at least 18 years of age"), not "are you 18 and able to lift 50 pounds". */
export function pureAge(key: string): boolean {
  if (!ageThreshold(key)) return false;
  return (
    key
      .replace(
        /\b(are|you|at|least|over|older|than|the|age|of|years|year|old|or|and|above|up|aged|minimum|is|your|i|am|legally|under|younger|below|less|1[4-9]|2[0-5])\b|\+/g,
        "",
      )
      .trim() === ""
  );
}

// --------------------------------------------------------------------------
// Another country, and two questions in one: the engine's screening.mjs,
// word for word. The profile's work authorisation, sponsorship and
// citizenship are about the United States, and a question setting two
// conditions is never answered from one of them; such a question is never
// shown as settled by the profile, nor saved into a profile field.
// --------------------------------------------------------------------------
export const OTHER_COUNTRY =
  /\b(canada|canadian|united kingdom|u ?k|great britain|britain|british|england|scotland|wales|northern ireland|ireland|irish|europe|european|eu|eea|schengen|australia|australian|new zealand|india|indian|mexico|mexican|germany|german|france|french|spain|italy|netherlands|belgium|switzerland|sweden|norway|denmark|finland|poland|portugal|israel|singapore|japan|china|hong kong|philippines|brazil|argentina|colombia|chile|south africa|united arab emirates|uae|ontario|quebec|alberta|manitoba|saskatchewan|nova scotia|new brunswick|toronto|vancouver|montreal|london|dublin|sydney|melbourne|another country|other countr(y|ies)|countr(y|ies) other than|outside (of )?(the )?us)\b/;
const WORK_AUTH =
  /authorized to work|work authorization|legal authorization|authorization to work|eligible to work|right to work|permitted to work|entitled to work|permission to work/;
const CONDITION = new RegExp(
  [
    "\\b(1[4-9]|2[0-5]) ?\\+",
    "\\b(at least|over|under|older than|younger than|age of|aged|minimum age( of)?) (1[4-9]|2[0-5])\\b",
    "\\b(1[4-9]|2[0-5])( years?)?( old| of age)? (or|and) (older|over|above|up)\\b",
    "\\b(1[4-9]|2[0-5]) years? (old|of age)\\b",
    "legal working age|age of majority",
    WORK_AUTH.source,
    "\\bsponsor|\\bvisa\\b|\\bh ?1b\\b|\\bwork permit\\b|\\bcitizen|\\b[fj] ?1\\b",
    "background (check|screen|investigation)|drug (test|screen)|screening test|reference check",
    "\\blicen[sc]e|\\blicensed\\b|\\bcertifi(ed|cation|cate)|\\bclearance\\b",
    "\\b(degree|diploma|ged|bachelors?|associates?|masters?|high school)\\b",
    "\\b(lift|lifting|carry|carrying|stand|standing|sit|sitting|walk|walking|climb|climbing|bend|bending|kneel|push|pull|physical|physically)\\b",
    "\\b(weekends?|nights?|evenings?|holidays?|overtime|shifts?|saturdays?|sundays?|schedule|full time|part time)\\b",
    "\\b(travel|relocate|relocation|relocating|commute|transportation|vehicle)\\b",
  ].join("|"),
);
const ONE_CONDITION: Array<[RegExp, string]> = [
  [/\b(1[4-9]|2[0-5])( years?)?( old| of age)? and (older|over|above|up)\b/g, "$1$2$3 or $4"],
  [/\b(live and work|work and live)\b/g, "work"],
  [/\bnow (and|or) (will you )?(at any time )?in the future\b/g, "now or in the future"],
  // As screening.mjs ONE_CONDITION, word for word.
  [
    /\b(?:do|will) you (?:currently )?(require|need) or (?:will you )?(?:at any time )?in the future (?:will you )?(?:require|need)\b/g,
    "will you now or in the future $1",
  ],
  [/\bidentity and (employment )?eligibility\b/g, "identity"],
  [
    /\bbackground (check|screen|screening|investigation)s? and (a |any )?(pre employment )?drug (test|screen|screening|testing)s?\b/g,
    "background check",
  ],
  [
    /\bdrug (test|screen|screening|testing)s? and (a |any )?background (check|screen|screening|investigation)s?\b/g,
    "background check",
  ],
  [/\b(willing and able|able and willing)\b/g, "able"],
  // asr/rec8: as screening.mjs ONE_CONDITION, word for word.
  [
    /\b(?:file|transfer|sponsor|process|submit|support|renew|extend|obtain|maintain)(?: (?:file|transfer|sponsor|process|submit|support|renew|extend|obtain|maintain))* (?:and|or) (?:file|transfer|sponsor|process|submit|support|renew|extend|obtain|maintain)\b(?= (?:an? |the |your |my )?(?:employment based |employment |immigration |work |h ?1 ?b |visa )*(?:visa|petition|immigration case|case|sponsorship|work authorization|status|green card)\b)/g,
    "sponsor",
  ],
  [/\band or\b/g, "or"],
  [/\b(and )?without (any )?restrictions?\b/g, " "],
];
const ASKS =
  /\b(able|ability|willing|willingness|available|have|has|hold|possess|own|can|could|will|would|pass|submit|provide|obtain|meet|agree|consent|comfortable|interested|work|perform|speak|member|graduate|valid|current|active|reliable|access|eligible|authorized|require|need|undergo|complete|completed)\b/;

/** The conditions of a question (as a questionKey) that sets more than one; null for a question of one. As screening.mjs conditionsOf. */
export function conditionsOf(key: string): string[] | null {
  let t = String(key ?? "");
  if (!CONDITION.test(t)) return null;
  for (const [re, to] of ONE_CONDITION) t = t.replace(re, to);
  t = t
    .replace(/\b(and|as well as|plus|along with|in addition to)\b/g, "|")
    .replace(
      /(\byou\b[^|]*?) (are|do|does|have|has|can|could|will|would|did|is|were) you\b/g,
      "$1|$2 you",
    );
  const parts = t
    .split("|")
    .map((x) => x.replace(/\s+/g, " ").trim())
    .filter(Boolean);
  if (parts.length < 2) return null;
  const says = parts.filter((x) => CONDITION.test(x) || ASKS.test(x));
  if (says.length < 2 || !says.some((x) => CONDITION.test(x))) return null;
  return says;
}

const STUDENT_STATUS =
  /\b[fj] ?1\b.{0,60}\bstatus\b|\bstatus\b.{0,30}\b[fj] ?1\b|\b(student|exchange visitor) visa\b|\b[fj] ?1 (visa|student)\b/;
const GENERAL_YEARS =
  /^(how many |total |overall )*years( of)?( total| professional| work| relevant| overall)* experience( do you have)?( in total| total| overall)?$/;

/**
 * The profile field a question (as a questionKey) comes from, where the
 * applier answers it from that field and nothing else; null where it is a
 * question of its own. As the applier's own rules (apply.mjs answerQuestion,
 * fromprofile.mjs): a question about years of one kind of experience is not
 * the total years on file, and a GPA is not an education level.
 */
/**
 * asr/rec3: a question of two or more conditions each of which is one of the U.S. work facts (work_authorized,
 * needs_sponsorship), every one of them on the record (the questionnaire's profile holds a held default blank, so a
 * value there is the person's): the record settles it. Null-safe; never another country. Pure.
 */
export function workFactsSettle(key: string, profile: Record<string, unknown> | null): boolean {
  if (!profile || OTHER_COUNTRY.test(key)) return false;
  const parts = conditionsOf(key);
  if (!parts || parts.length < 2) return false;
  const fields = parts.map((x) => profileFieldFor(x));
  return fields.every(
    (f) =>
      (f === "work_authorized" || f === "needs_sponsorship") &&
      /^(yes|no)$/i.test(String(profile[f] ?? "").trim()),
  );
}

export function profileFieldFor(key: string): string | null {
  const t = String(key ?? "");
  // A held default fact, as the applier names it on a parked posting
  // (factgate.mjs FACT_ITEM): its own question, word for word.
  const named = FACT_ITEM_KEYS[t];
  if (named) return named;
  // Two questions in one is a question of its own, whatever fact it names.
  if (conditionsOf(t)) return null;
  // The record's work authorisation, sponsorship and citizenship are for
  // work in the United States.
  const elsewhere = OTHER_COUNTRY.test(t);
  // An age, where that is all it asks: "are you 18 and able to lift 50
  // pounds" is a question of its own.
  const age = ageThreshold(t);
  if (age) return pureAge(t) ? (age.n === 18 ? "over_18" : "date_of_birth") : null;
  if (/\blegal working age\b/.test(t)) return "over_18";
  // asr/rec3: "require sponsorship (e.g., H-1B or F-1 visa status)" asks the sponsorship fact, never a citizenship.
  if (/\b(require|need)s?\b.{0,60}\bsponsor/.test(t) && !/\bcitizen/.test(t))
    return elsewhere ? null : "needs_sponsorship";
  if (/\bcitizen/.test(t) || STUDENT_STATUS.test(t)) return elsewhere ? null : "citizenship";
  if (/\bsponsor|\bvisa\b|\bh ?1b\b|\bwork permit\b/.test(t))
    return elsewhere ? null : "needs_sponsorship";
  if (WORK_AUTH.test(t)) return elsewhere ? null : "work_authorized";
  if (
    /\b(salary|compensation|pay)\b.{0,60}\b(expect|expecting|expectation|looking for|seeking|require|desire|want)|\b(expect|desired|required|target|anticipated)\w*\s+(annual |base |total |yearly )*(salary|compensation|pay)\b/.test(
      t,
    )
  )
    return "salary_expectation";
  if (GENERAL_YEARS.test(t)) return "years_experience";
  if (
    /\b(degree|education level|highest level)\b/.test(t) &&
    !/\bgpa\b|grade point/.test(t) &&
    !/^(have|has|do|did|are|were) you\b/.test(t)
  )
    return "education_level";
  if (/background check|drug screen|drug test/.test(t)) return "can_background_check";
  if (/\brelocat/.test(t)) return "willing_to_relocate";
  return null;
}

/**
 * The question the applier writes on a parked posting for a default fact it
 * held for the person's confirmation (factgate.mjs FACT_ITEM), as a
 * questionKey, and the field each is. Those that a form's own wording also
 * names (work authorisation, over 18...) are read as their field anyway;
 * these three only in these words.
 */
export const FACT_ITEM_KEYS: Record<string, string> = {
  "veteran status": "veteran_status",
  "when could you start a new job": "earliest_start",
  "country you live in": "country",
};

export type Kind = "yesno" | "choice" | "number" | "text" | "date";

/** How each profile field is asked: its label in Settings, and its kind and choices. */
export const PROFILE_FIELDS: Record<string, { label: string; kind: Kind; options: string[] }> = {
  citizenship: {
    label: "Citizenship",
    kind: "choice",
    options: ["United States only", "United States and another country", "Another country"],
  },
  date_of_birth: {
    label: "Date of birth (used only to work out an age; never typed into a form)",
    kind: "date",
    options: [],
  },
  over_18: { label: "Are you 18 or older?", kind: "yesno", options: ["Yes", "No"] },
  needs_sponsorship: {
    label: "Will you need visa sponsorship to work?",
    kind: "yesno",
    options: ["Yes", "No"],
  },
  work_authorized: {
    label: "Are you authorized to work in the United States?",
    kind: "yesno",
    options: ["Yes", "No"],
  },
  salary_expectation: { label: "Desired yearly salary (US dollars)", kind: "number", options: [] },
  years_experience: { label: "Years of work experience in total", kind: "number", options: [] },
  education_level: { label: "Highest education level", kind: "text", options: [] },
  can_background_check: {
    label: "Can you pass a background check?",
    kind: "yesno",
    options: ["Yes", "No"],
  },
  willing_to_relocate: {
    label: "Are you willing to relocate?",
    kind: "yesno",
    options: ["Yes", "No"],
  },
  veteran_status: {
    label: "Veteran status",
    kind: "choice",
    options: [
      "I am not a protected veteran",
      "I am a protected veteran",
      "I do not wish to answer",
    ],
  },
  earliest_start: { label: "When could you start a new job?", kind: "text", options: [] },
  country: { label: "Country you live in", kind: "text", options: [] },
};

// --------------------------------------------------------------------------
// The statements one answer of the person's settles for every wording a
// form uses: the engine's factgate.mjs STATEMENTS, word for word, and the
// database's question_statement (migration 20261129170000).
// --------------------------------------------------------------------------
export const STATEMENT_LABELS: Record<string, string> = {
  terminated:
    "Have you ever been terminated, fired, dismissed, discharged or asked to resign from a job?",
  restrictive_agreement:
    "Are you bound by a non-compete, non-solicitation or any other agreement that could restrict your work for a new employer?",
  debarment:
    "Have you ever been debarred, excluded, suspended, sanctioned or disqualified by a government agency or a licensing board, or are you the subject of a pending inquiry or investigation?",
  resume_complete:
    "Does your resume list every employer you have ever worked for (as an employee, contractor, consultant, temporary or contingent worker, or intern), up to today, including the larger company any of them belonged to?",
};
const FOLLOW_UP =
  /\b(explain|describe|details?|reason|why|when|where|which|what|list|provide|if so|if yes|please (state|indicate|specify))\b/;
const YES_NO_START = /^(have|has|had|were|was|are|is|do|does|did|will|would) (you|there)\b/;
const STATEMENT_ASKS: Array<[string, (k: string) => boolean]> = [
  [
    "terminated",
    (k) =>
      /^(have|has|had|were|was) you\b/.test(k) &&
      /\b(terminated|fired|dismissed|discharged|let go|asked to resign|forced to resign|resigned in lieu|involuntarily separated)\b/.test(
        k,
      ) &&
      !/\b(convict\w*|criminal|crime|military|armed forces|dishonorabl\w*|honorabl\w*)\b/.test(k),
  ],
  [
    "restrictive_agreement",
    (k) =>
      YES_NO_START.test(k) &&
      /\b(non ?competes?|noncompetes?|non ?solicitations?|nonsolicitations?|non ?solicit|restrictive covenants?|covenants? not to compete|entered into any agreements?|agreements? (that|which) (would|could|might|may) (restrict|prevent|prohibit|limit)|(restrict|prevent|prohibit|limit)s? you from (working|accepting|joining|performing))\b/.test(
        k,
      ),
  ],
  [
    "debarment",
    (k) =>
      YES_NO_START.test(k) &&
      /\b(debar\w*|excluded|exclusion lists?|sanction\w*|ofac|suspended|revoked|barred from|disqualified|investigat\w*|pending (inquiry|investigation|proceedings?)|licensing board|governmental entity)\b/.test(
        k,
      ) &&
      !/\b(school|student|academic|convict\w*|criminal|crime|driver|driving|drivers)\b/.test(k),
  ],
  [
    "resume_complete",
    (k) =>
      /^(have|did|are|were|do) you (ever |previously |currently |now |ever previously |also )*(been )?(worked|work|working|employed|been employed|interned|done contract work|provided (any )?contract work|worked as an? (contractor|consultant|intern|temporary worker|contingent worker))( (full time|part time|as an? (employee|contractor|intern|consultant)))? (for|at|by|with) this employer$/.test(
        k,
      ),
  ],
];

/** The statement a question (as a questionKey, read with its employer) is settled by, or null. As factgate.mjs statementFor. */
export function statementFor(key: string): string | null {
  const k = String(key ?? "");
  if (!k || FOLLOW_UP.test(k) || conditionsOf(k)) return null;
  for (const [id, asks] of STATEMENT_ASKS) if (asks(k)) return id;
  return null;
}

/** Whether a resume names an employer anywhere. As factgate.mjs resumeNames. */
export function resumeNames(resume: unknown, company: unknown): boolean {
  const firm = questionKey(company)
    .replace(/\b(inc|llc|ltd|corp|corporation|company|co|group|holdings|the)\b/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (firm.length < 3) return true;
  return ` ${questionKey(resume)} `.includes(` ${firm} `);
}

/**
 * Whether the person's answer to a statement settles a question it covers:
 * "No" (nothing adverse) settles every wording; resume_complete "Yes"
 * settles "have you worked for this employer" where the resume does not
 * name the employer. Anything else leaves each wording to the person.
 */
export function statementSettles(
  id: string,
  said: string | null | undefined,
  resume: unknown,
  company: unknown,
): boolean {
  if (!said) return false;
  if (id === "resume_complete")
    return said === "Yes" && !!String(company ?? "").trim() && !resumeNames(resume, company);
  return said === "No";
}

const blank = (v: unknown) => v === null || v === undefined || String(v).trim() === "";

/**
 * Whether the record already gives the applier its answer to this question
 * (as a questionKey) from the field it comes from. A citizenship of the
 * United States answers "are you in F-1 status"; another citizenship does
 * not, and that question is then the person's own.
 */
export function settledOnFile(
  key: string,
  field: string,
  p: Record<string, unknown> | null,
): boolean {
  if (!p) return false;
  const v = p[field];
  if (blank(v)) {
    // An age at or below 18 is settled by a yes to over 18; any age by a date of birth.
    if (field === "over_18") return !blank(p["date_of_birth"]);
    return false;
  }
  if (field === "citizenship" && STUDENT_STATUS.test(key))
    return /^united states/i.test(String(v).trim());
  return true;
}

const PERSONAL_FIELDS = new Set([
  "citizenship",
  "date_of_birth",
  "over_18",
  "needs_sponsorship",
  "work_authorized",
]);

/** Questions only the person can answer, which are never guessed and are theirs to leave unanswered. */
export const SENSITIVE =
  /citizen|sponsor|\bvisa\b|\b[fj] ?1\b|immigra|clearance|disabilit|veteran|military|criminal|felony|convict|arrest|misdemeanor|\bage\b|\bold\b|years of age|birth|race|ethnic|hispanic|latin|gender|\bsex\b|pronoun|orientation|transgender|first generation|religio|marital|pregnan/;

const YES_NO = new Set([
  "yes",
  "no",
  "y",
  "n",
  "true",
  "false",
  "yes i do",
  "no i do not",
  "yes i am",
  "no i am not",
  "yes i have",
  "no i have not",
  "yes i can",
  "no i cannot",
  "yes i will",
  "no i will not",
]);
const flatOpt = (o: unknown) =>
  String(o ?? "")
    .toLowerCase()
    .replace(/['’]/g, "")
    .replace(/[^a-z0-9+]+/g, " ")
    .trim();

/** The kind of answer a question wants, from the form's own choices and field, else its wording. */
export function kindOf(key: string, options: string[], fieldType: string | null): Kind {
  const opts = options.map(flatOpt).filter(Boolean);
  if (opts.length >= 2 && opts.every((o) => YES_NO.has(o))) return "yesno";
  // A single box to tick ("I agree") is a yes or a no.
  if (opts.length === 1) return "yesno";
  if (opts.length) return "choice";
  const ft = String(fieldType ?? "").toLowerCase();
  if (ft === "date") return "date";
  if (ft === "number") return "number";
  if (ft === "checkbox") return "yesno";
  if (/^(how many|how much)\b/.test(key)) return "number";
  // "Do you have at least 2 years of experience?" wants a yes or a no, not a number.
  if (/^(are|do|does|did|have|has|can|could|will|would|is|was|were|should|may|shall)\b/.test(key))
    return "yesno";
  if (
    /\bnumber of\b|\byears of\b|\bhours (per|a|each) (week|day)\b|\bhours per week\b|\bgpa\b|grade point|\btotal\b.*\bhours\b|\bhours\b.*\btotal\b|^desired hours\b|^preferred hours\b/.test(
      key,
    )
  )
    return "number";
  if (/\bdate\b|\bwhen (can|could|would) you start\b/.test(key)) return "date";
  return "text";
}

/**
 * The q_key the applier writes for a question (apply.mjs recordUnknowns):
 * lower case, every mark a space, kept to 200 characters. A confirmed
 * answer saved under it is found the way every saved answer is.
 */
export function engineQKey(question: string): string {
  return String(question)
    .toLowerCase()
    .replace(/[^\w\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 200);
}

// --------------------------------------------------------------------------
// The questionnaire.
// --------------------------------------------------------------------------
export type WaitingJob = {
  id: string;
  company: string | null;
  last_error: string | null;
  status?: string | null;
  help_reason?: string | null;
  applied_at?: string | null;
  confirm_state?: string | null;
};
export type AnswerRow = {
  id: string;
  q_key: string;
  question: string | null;
  answer: string | null;
  confirmed: boolean | null;
  options?: unknown;
  field_type?: string | null;
  /** Who said it (migration 20261129110000), where the database says. */
  provenance?: string | null;
};

/**
 * Questions whose answer only the person gives, once per wording (and per
 * employer where the wording names one): relatives and household members
 * at an employer, a conflict of interest or a financial interest, an
 * earlier application or interview there. No rule answers them; a saved
 * answer to one that the person did not say is not used (factgate.mjs
 * PERSON_TOPIC, the database's question_person_topic).
 */
export const PERSON_TOPIC =
  /\b(relatives?|family members?|related to (anyone|an employee|any employee|someone|a current)|immediate family|household|conflicts? of interest|financial interest|previously applied|applied (to|with|at) this employer (before|previously)|previously interviewed|interviewed (with|at) this employer)\b/;

/**
 * Whether a saved answer is one the applier does not use: not said by the
 * person, to a question only they answer (a statement's, a person-only
 * topic's, or one of the default facts held for their confirmation). As
 * apply.mjs reads its answers.
 */
export function notTheirs(a: AnswerRow, key: string, held: readonly string[] = []): boolean {
  const mine =
    a.provenance === "person" ||
    (a.provenance == null && /^about you:/i.test(String(a.question ?? "").trim()));
  if (mine) return false;
  const field = profileFieldFor(key);
  return (
    statementFor(key) !== null || PERSON_TOPIC.test(key) || (field !== null && held.includes(field))
  );
}

/** One writing of a question, and where an answer to it is saved. */
export type Member = {
  question: string;
  company: string | null;
  waitingIds: string[];
  options: string[];
  fieldType: string | null;
  cut: boolean;
};

export type Group = {
  key: string;
  question: string;
  blocks: number;
  frees: number;
  kind: Kind;
  options: string[];
  saveTo: "profile" | "answer" | "statement";
  profileField: string | null;
  /** The statement (STATEMENT_LABELS) one answer to which settles every wording of it; null for every other. */
  statement: string | null;
  settledBy: string | null;
  onFile: boolean;
  sensitive: boolean;
  employer: string | null;
  cut: boolean;
  wordings: number;
  members: Member[];
  jobIds: string[];
  /** Keys of groups put together into this one (questiongroups.ts groupQuestionnaire): one answer settles them all. */
  absorbed?: string[];
};

export type Questionnaire = {
  groups: Group[];
  /** Postings parked on a question for the person. */
  waitingPostings: number;
  /** Of those, the ones whose every question is answered, waiting for the applier to go back to them. */
  answeredStillWaiting: number;
  /**
   * Per posting parked on a question for the person: the groups (keys) it
   * still waits on, and whether it also stopped on an account or human check
   * that no answer settles (review.ts counts what answering unlocks from it).
   */
  blocking: Array<{ jobId: string; keys: string[]; account: boolean }>;
};

/** A stop no answer of the person's settles: a sign-in, an account, a human check. */
const ACCOUNT_STOP =
  /password|passcode|verification code|\bpin\b|captcha|human check|not a robot|sign[ -]?in\b|log[ -]?in\b|create (an |your )?account/i;

/** A posting parked on a missing answer that was never sent: the only kind a questionnaire is for. */
export function parkedOnAnswer(j: WaitingJob): boolean {
  return (
    (j.status ?? "needs_help") === "needs_help" &&
    (j.help_reason ?? "incomplete") === "incomplete" &&
    !j.applied_at &&
    !j.confirm_state
  );
}

/**
 * Yes before No, always (owner, 3 Dec): where a list holds options starting with the word "Yes" and options
 * starting with "No", the Yes options take the first of those places and the No options the rest, each group in
 * its own order. Every other option keeps its place. Display order only: saves send the option's own text.
 */
export function yesFirst(options: string[]): string[] {
  const word = (o: string) => (/^\s*(yes|no)\b/i.exec(o)?.[1] ?? "").toLowerCase();
  const slots: number[] = [];
  const yes: string[] = [];
  const no: string[] = [];
  options.forEach((o, i) => {
    const w = word(o);
    if (w) {
      slots.push(i);
      (w === "yes" ? yes : no).push(o);
    }
  });
  if (!yes.length || !no.length) return options;
  const out = options.slice();
  [...yes, ...no].forEach((o, k) => {
    out[slots[k] as number] = o;
  });
  return out;
}

const optionsOf = (v: unknown): string[] =>
  Array.isArray(v)
    ? yesFirst(v.map((o) => String(o ?? "").trim()))
        .filter(Boolean)
        .slice(0, 40)
    : [];

/**
 * The questions one person's parked postings are waiting on, most blocking
 * first. Only what the person was asked comes back; nothing is answered.
 */
/**
 * history.mjs's one-time confirmation, as the panel reads it: the standing answer "employers not on your resume"
 * ("none", or "none other: A; B") confirms the history complete with those exceptions, from the time it was given.
 * "Not sure" or a bare list confirms nothing. Nothing said: the owner's default of 5 Dec 2026 ("none" from
 * STANDING_DEFAULT_AT, `assumed`), unless the person said their resume does NOT list every employer (the statement
 * resume_complete "No"), as standingdefaults.mjs. Mirrors affiliations.mjs affiliationsOf. Pure.
 */
export function confirmedHistory(
  profile: Record<string, unknown> | null,
  statements?: Record<string, string> | null,
): { employers: string[]; at: string; assumed?: boolean } | null {
  const raw = (profile?.["standing_answers"] ?? null) as Record<string, { value?: unknown; at?: unknown }> | null;
  const e = raw && typeof raw === "object" && !Array.isArray(raw) ? raw["unlisted_employers"] : null;
  const clean = (v: unknown) => String(v ?? "").replace(/[\u0000-\u001f<>{}]/g, " ").replace(/\s+/g, " ").trim();
  const t = clean(e?.value);
  const at = clean(e?.at);
  if (!t || !at || !Number.isFinite(Date.parse(at))) {
    const d = standingDefault("unlisted_employers", statements);
    return d ? { employers: [], at: d.at, assumed: true } : null;
  }
  if (/^(none|none that i know of|no|nobody|no one)\.?$/i.test(t)) return { employers: [], at };
  const m = t.match(/^none other\s*:\s*(.*)$/i);
  if (!m) return null;
  const employers = (m[1] ?? "")
    .split(/\s*;\s*|\s*\n\s*/)
    .map(clean)
    .filter((x) => x.replace(/[^a-z0-9]/gi, "").length >= 2)
    .slice(0, 40);
  return { employers, at };
}

/**
 * The record as the engine's deduce reads it (history.mjs withExceptions): the history confirmed with its exceptions,
 * or the owner's default, stands for the statement resume_complete "Yes" from the time it was given, with the listed
 * employers read as part of the work history. Pure.
 */
export function withHistory(
  profile: Record<string, unknown> | null,
  statements: Record<string, string> = {},
  statementTimes: Record<string, string> = {},
): {
  profile: Record<string, unknown> | null;
  statements: Record<string, string>;
  statementTimes: Record<string, string>;
} {
  const history = confirmedHistory(profile, statements);
  if (!history) return { profile, statements, statementTimes };
  return {
    profile: {
      ...(profile ?? {}),
      resume_text: [String(profile?.["resume_text"] ?? ""), ...history.employers].join("\n"),
    },
    statements: { ...statements, resume_complete: "Yes" },
    statementTimes: { ...statementTimes, resume_complete: history.at },
  };
}

/**
 * As answerpath.mjs relativeSaid's "No": a relative at this employer is settled where the person's own list says
 * "none that I know of" with no employer on it, or, with no list of theirs, they said no relative works for an
 * employer they apply to (statement relatives "No"). Otherwise (the owner's default "unsure", a list naming
 * employers) the question is the person's for that employer, never the statement. Pure.
 */
export function relativesSettled(
  profile: Record<string, unknown> | null,
  statements: Record<string, string> = {},
): boolean {
  const own = givenStanding(profile?.["standing_answers"], "relative_employers");
  if (own) return /^(none|none that i know of|no|nobody|no one)\.?$|^none other\s*:\s*$/i.test(own.value.trim());
  return statements["relatives"] === "No";
}

export function buildQuestionnaire(input: {
  jobs: WaitingJob[];
  answers: AnswerRow[];
  profile: Record<string, unknown> | null;
  /** The person's answers to the statements (review_marks "statement:..."): "Yes" or "No". */
  statements?: Record<string, string>;
  /** The default facts held for the person's confirmation (review.ts): blank in `profile` already. */
  held?: readonly string[];
  /** When the person answered each statement (review_marks.at), where known. */
  statementTimes?: Record<string, string>;
}): Questionnaire {
  // Vanguard release review: the history confirmed once with its exceptions (history.mjs) settles here what it settles
  // in the engine: the statement resume_complete from the time it was given, the listed employers read as history.
  // Owner's decision of 5 Dec 2026: with nothing said, "none" from STANDING_DEFAULT_AT (withHistory, as deduce).
  const { profile, statements, statementTimes } = withHistory(
    input.profile,
    input.statements ?? {},
    input.statementTimes ?? {},
  );
  const held = input.held ?? [];
  const waiting = input.answers.filter((a) => blank(a.answer));
  const given = input.answers.filter((a) => !blank(a.answer) && a.confirmed === true);
  // Each answer's keys for each employer, worked out once (P0, 3 Dec: this was
  // recomputed for every answer at every stop of every posting). An answer's
  // keys differ by employer only where its wording names that employer.
  const keyCache = new Map<string, WeakMap<AnswerRow, string[]>>();
  const keysFor = (a: AnswerRow, c: string): string[] => {
    let byAnswer = keyCache.get(c);
    if (!byAnswer) keyCache.set(c, (byAnswer = new WeakMap()));
    let keys = byAnswer.get(a);
    if (!keys) {
      keys = [...new Set([questionKey(a.question ?? "", c), questionKey(a.q_key, c)])].filter(
        Boolean,
      );
      byAnswer.set(a, keys);
    }
    return keys;
  };
  const keysOf = (a: AnswerRow, company: string | null): string[] => {
    const c = company ?? "";
    const firm = firmCached(c);
    const named =
      firm.length >= 3 &&
      (beforeFirm(String(a.question ?? "")).includes(firm) ||
        beforeFirm(String(a.q_key ?? "")).includes(firm));
    return keysFor(a, named ? c : "");
  };
  // The answers under each exact key, for each employer, in their order: a
  // stop asked whole matches only its own key (keyMatches), so it is looked up.
  type Index = { given: Map<string, AnswerRow[]>; waiting: Map<string, AnswerRow[]> };
  const indexes = new Map<string, Index>();
  const indexFor = (company: string | null): Index => {
    const c = company ?? "";
    let ix = indexes.get(c);
    if (!ix) {
      const build = (rows: AnswerRow[]) => {
        const m = new Map<string, AnswerRow[]>();
        for (const a of rows)
          for (const k of keysOf(a, c)) {
            const list = m.get(k);
            if (list) list.push(a);
            else m.set(k, [a]);
          }
        return m;
      };
      ix = { given: build(given), waiting: build(waiting) };
      indexes.set(c, ix);
    }
    return ix;
  };

  type Acc = {
    group: Omit<
      Group,
      "blocks" | "frees" | "question" | "kind" | "options" | "wordings" | "members" | "jobIds"
    >;
    members: Map<string, Member & { seen: number }>;
    jobs: Set<string>;
  };
  const groups = new Map<string, Acc>();
  const open = new Map<string, Set<string>>(); // job -> the groups it still waits on
  let waitingPostings = 0;
  let answeredStillWaiting = 0;
  const blockingOut: Questionnaire["blocking"] = [];

  for (const j of input.jobs) {
    if (!parkedOnAnswer(j)) continue;
    const all = stopItems(j.last_error);
    const stops = all.filter((s) => forPerson(s.item));
    if (!stops.length) continue;
    waitingPostings++;
    const account = all.some((s) => !forPerson(s.item) && ACCOUNT_STOP.test(s.item));
    const company = j.company ?? null;
    const blocking = new Set<string>();
    for (const s0 of stops) {
      // Workday's box id for "have you worked here before" is that question (answerpath.ts).
      const machine = machineStop(s0.item);
      // asr/rec3 (REC's hunk; labelagain.ts, the engine's onceAsked): a label said twice by the form's machinery
      // (its validation message, its accessible name without the emphasised words) is the question once, as the
      // engine reads it; keyed as written, each such sponsorship wording stayed the person's after they confirmed it.
      const once = onceAsked(machine);
      const s =
        once === s0.item
          ? s0
          : { item: once, cut: once === machine ? s0.cut && machine === s0.item : false };
      const stopKey = questionKey(s.item, company ?? "");
      if (!stopKey) continue;
      // Answered already, in any writing: not asked again. A stop cut
      // short only where every whole writing on record its start can be is
      // answered (answerpath.mjs everyWholeAnswered): one answered of two
      // that start alike says nothing of which it is, and the posting would
      // be counted as answered while it waits (mx/answers, 30 Nov 2026).
      const answeredBy = s.cut
        ? given.filter((a) =>
            keysOf(a, company).some((k) => keyMatches(stopKey, true, k) && !notTheirs(a, k, held)),
          )
        : (indexFor(company).given.get(stopKey) ?? []).filter((a) => !notTheirs(a, stopKey, held));
      if (answeredBy.length) {
        if (!s.cut) continue;
        const answeredKeys = new Set(answeredBy.flatMap((a) => keysOf(a, company)));
        const unanswered = input.answers.filter(
          (a) =>
            !answeredBy.includes(a) &&
            keysOf(a, company).some((k) => k !== stopKey && keyMatches(stopKey, true, k)) &&
            !keysOf(a, company).some((k) => answeredKeys.has(k)),
        );
        if (!unanswered.length) continue;
      }
      // The full writing, where the applier recorded the question as it met it.
      const rows = s.cut
        ? waiting.filter((a) => keysOf(a, company).some((k) => keyMatches(stopKey, true, k)))
        : (indexFor(company).waiting.get(stopKey) ?? []);
      const fullKeys = [
        ...new Set(rows.map((a) => questionKey(a.question ?? a.q_key, company ?? ""))),
      ];
      const key = fullKeys.length === 1 && fullKeys[0] ? fullKeys[0] : stopKey;
      const cut = s.cut && !(fullKeys.length === 1);
      const onField = profileFieldFor(key);
      const age = ageThreshold(key);
      const narrow = onField ? null : statementFor(key);
      // Every other wording one answer of the person's settles (answerpath.ts):
      // prior employment however a form puts it, a relative here, a
      // citizenship of countries other than the one on file (which the
      // citizenship alone does not settle: a person may hold two). Never
      // from a stop cut short.
      const more =
        narrow || cut || (onField && onField !== "citizenship")
          ? null
          : moreStatementFor(s.item, company ?? "", profile);
      const field = more ? null : onField;
      // A stop the note kept only the start of, with no whole writing on
      // record: the statement its start says it is (answerpath.ts).
      const stem0 =
        !narrow && !more && cut && !onField
          ? stemStatement(s.item, company ?? "", profile, statements, statementTimes)
          : null;
      // A relative here: settled by the person's own "none" (or the older statement), as the engine's relativeSaid.
      const stem =
        stem0?.id === "relatives" ? { ...stem0, settled: relativesSettled(profile, statements) } : stem0;
      if (stem?.settled) continue;
      // asr/rec3 (REC's hunk): U.S. work authorization and sponsorship asked together ("authorized to work in the
      // U.S. and will not require sponsorship"): settled by the record where the person confirmed both facts, as the
      // engine settles it (each condition on its own). Never another country.
      if (!onField && !cut && workFactsSettle(key, profile)) continue;
      // A relative here is never asked as the statement (owner's decision of 5 Dec 2026: "unsure" until the person
      // says otherwise): unsettled, it is this employer's question, as the engine's askOf.
      const st0 = narrow ?? more ?? stem?.id ?? null;
      const st = st0 === "relatives" ? null : st0;
      // Settled by the person's answer to the statement it is one wording of.
      if (narrow && statementSettles(narrow, statements[narrow], profile?.["resume_text"], company))
        continue;
      if (
        more &&
        (more === "relatives"
          ? relativesSettled(profile, statements)
          : moreSettles(
              more,
              s.item,
              company ?? "",
              statements[more],
              profile?.["resume_text"],
              statementTimes[more],
            ))
      )
        continue;
      let id: string;
      let saveTo: "profile" | "answer" | "statement" = "answer";
      let profileField: string | null = null;
      let statement: string | null = null;
      let settledBy: string | null = null;
      let onFile = false;
      let employer: string | null = null;
      if (st && !statements[st]) {
        // Asked once, as the statement every wording of it is.
        id = `statement:${st}`;
        saveTo = "statement";
        statement = st;
      } else if (
        field &&
        profile &&
        !settledOnFile(key, field, profile) &&
        blank(profile[field]) &&
        !(age && field === "date_of_birth")
      ) {
        // The one fact it comes from is blank on the record: asked as that fact.
        id = `profile:${field}`;
        saveTo = "profile";
        profileField = field;
      } else {
        if (field) {
          onFile = settledOnFile(key, field, profile);
          if (age && field === "date_of_birth" && !onFile) settledBy = "date_of_birth";
        }
        if (age && pureAge(key)) id = `age:${age.under ? "under" : "atleast"}:${age.n}`;
        else if (/\bthis employer\b/.test(key)) {
          id = `${key} @${firmOf(company) || "unnamed employer"}`;
          employer = company;
        } else id = key;
      }
      let acc = groups.get(id);
      if (!acc) {
        acc = {
          group: {
            key: id,
            saveTo,
            profileField,
            statement,
            settledBy,
            onFile,
            sensitive: false,
            employer,
            cut: false,
          },
          members: new Map(),
          jobs: new Set(),
        };
        groups.set(id, acc);
      }
      acc.group.sensitive ||=
        SENSITIVE.test(key) || age !== null || PERSONAL_FIELDS.has(field ?? "");
      acc.group.cut ||= cut;
      acc.jobs.add(j.id);
      // What holds the posting up, as the database reads it when an answer
      // is saved: a question the record already answers does not.
      if (!(field && settledOnFile(key, field, profile))) blocking.add(id);
      // Each writing, once per employer where the writing names one.
      const memberId = `${key}${/\bthis employer\b/.test(key) ? ` @${firmOf(company)}` : ""}`;
      const full = rows.find((a) => questionKey(a.question ?? a.q_key, company ?? "") === key);
      const m = acc.members.get(memberId) ?? {
        question: full?.question ?? s.item.replace(/\s*\*+\s*$/, "").trim(),
        company,
        waitingIds: [],
        options: [],
        fieldType: null,
        cut,
        seen: 0,
      };
      m.seen++;
      for (const r of rows) if (!m.waitingIds.includes(r.id)) m.waitingIds.push(r.id);
      for (const r of rows) {
        const o = optionsOf(r.options);
        if (o.length > m.options.length) m.options = o;
        if (!m.fieldType && r.field_type) m.fieldType = r.field_type;
      }
      acc.members.set(memberId, m);
    }
    open.set(j.id, blocking);
    if (!blocking.size) answeredStillWaiting++;
    else blockingOut.push({ jobId: j.id, keys: [...blocking], account });
  }

  const out: Group[] = [];
  for (const acc of groups.values()) {
    const members = [...acc.members.values()].sort(
      (a, b) => b.seen - a.seen || a.question.length - b.question.length,
    );
    const top = members[0];
    if (!top) continue;
    const g = acc.group;
    const spec = g.profileField
      ? PROFILE_FIELDS[g.profileField]
      : g.statement
        ? {
            label:
              STATEMENT_LABELS[g.statement] ?? MORE_STATEMENT_LABELS[g.statement] ?? top.question,
            kind: "yesno" as Kind,
            options: ["Yes", "No"],
          }
        : undefined;
    let options = spec
      ? spec.options
      : members.reduce<string[]>(
          (best, m) => (m.options.length > best.length ? m.options : best),
          [],
        );
    let kind: Kind = spec
      ? spec.kind
      : g.key.startsWith("age:")
        ? "yesno"
        : kindOf(questionKey(top.question), options, top.fieldType);
    // Yes or no in the form's own words where its choices are those, else plainly.
    if (kind === "yesno" && !(options.length >= 2 && options.every((o) => YES_NO.has(flatOpt(o)))))
      options = ["Yes", "No"];
    if (kind !== "choice" && kind !== "yesno") options = [];
    if (kind === "choice" && options.length < 2) kind = "text";
    const jobIds = [...acc.jobs];
    // Postings that go back to the queue once this alone is answered.
    const frees = jobIds.filter((id) => [...(open.get(id) ?? [])].every((k) => k === g.key)).length;
    out.push({
      ...g,
      question: spec ? spec.label : top.question,
      blocks: jobIds.length,
      frees,
      kind,
      options,
      wordings: members.length,
      members: members.map(({ seen: _seen, ...m }) => m),
      jobIds,
    });
  }
  out.sort(
    (a, b) => b.blocks - a.blocks || b.frees - a.frees || a.question.localeCompare(b.question),
  );
  return { groups: out, waitingPostings, answeredStillWaiting, blocking: blockingOut };
}

/**
 * An answer as it is saved, or why it cannot be: yes or no; one of the
 * form's own choices, spelt as the form spelt it; a number; a date as
 * MM/DD/YYYY (the profile's own form of a date of birth); or words.
 */
export function cleanAnswer(
  kind: Kind,
  options: string[],
  raw: unknown,
): { ok: true; value: string } | { ok: false; message: string } {
  const v = String(raw ?? "").trim();
  if (!v) return { ok: false, message: "An answer is needed." };
  if (v.length > 1000) return { ok: false, message: "That answer is too long." };
  if (kind === "yesno") {
    // "Yes", or the form's own "Yes, I can": saved as Yes or No, which the
    // applier matches to whatever the form calls them (normalize.mjs).
    const f = flatOpt(v);
    if (/^(yes|y|true)\b/.test(f)) return { ok: true, value: "Yes" };
    if (/^(no|n|false)\b/.test(f)) return { ok: true, value: "No" };
    return { ok: false, message: "Answer Yes or No." };
  }
  if (kind === "choice") {
    const hit = options.find((o) => o.trim().toLowerCase() === v.toLowerCase());
    return hit
      ? { ok: true, value: hit }
      : { ok: false, message: "Choose one of the form's own answers." };
  }
  if (kind === "number") {
    const n = v.replace(/[,\s]/g, "").replace(/^\$/, "");
    return /^\d{1,9}(\.\d{1,2})?$/.test(n)
      ? { ok: true, value: n }
      : { ok: false, message: "Answer with a number." };
  }
  if (kind === "date") {
    const m =
      v.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/) ?? v.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
    if (!m) return { ok: false, message: "Answer with a date (MM/DD/YYYY)." };
    const [y, mo, d] = v.includes("-")
      ? [Number(m[1]), Number(m[2]), Number(m[3])]
      : [Number(m[3]), Number(m[1]), Number(m[2])];
    const day = new Date(Date.UTC(y, mo - 1, d));
    if (y < 1900 || day.getUTCMonth() !== mo - 1 || day.getUTCDate() !== d)
      return { ok: false, message: "That date does not exist." };
    const p = (x: number) => String(x).padStart(2, "0");
    return { ok: true, value: `${p(mo)}/${p(d)}/${y}` };
  }
  return { ok: true, value: v };
}

/**
 * The question as saved for one employer: "this company" said as the
 * employer's name, so the answer is used for that employer's forms and no
 * other's (questionKey reads the name as "this employer" only where the
 * posting is that employer's).
 */
export function savedWording(m: Member): string {
  if (!m.company) return m.question;
  if (
    questionKey(m.question) === questionKey(m.question, m.company) &&
    /\b(this|our) (company|employer|organi[sz]ation|firm|business)\b/i.test(m.question)
  ) {
    return m.question.replace(
      /\b(this|our) (company|employer|organi[sz]ation|firm|business)\b/i,
      m.company,
    );
  }
  return m.question;
}
