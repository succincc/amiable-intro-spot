// ============================================================================
// knowledge.ts: the panel's side of the candidate knowledge (knowledge.mjs).
//
// The applier builds the person's fact base and answers forms from it; this
// is the small part the onboarding review needs to ask the person once:
//
//   askableOf(question, company)  the one question a wording comes down to,
//     where one answer of the person's settles every wording of it ("Do you
//     have at least 3 years of SQL experience?" and "How many years of SQL
//     experience do you have?" are both "How many years of experience do you
//     have with SQL?"); never for a question about the employer asking, or a
//     number of years only the person can weigh for one job ("relevant",
//     "in a similar role");
//   answerFromGiven(question, given)  what a wording is answered with once
//     the person has given that one answer: "Yes", "No", a number, or null.
//
// Word for word the engine's knowledge.mjs askableOf and answerFromGiven,
// held to one list of examples (loadtest/knowledge-keys.json) by unit.mjs
// and knowledge.test.ts. Pure: nothing here reads or writes the database.
// ============================================================================

import { OTHER_COUNTRY, questionKey } from "./questionnaire.ts";

export type Askable = {
  meaning: string;
  label: string;
  question: string;
  kind: "number" | "yesno";
};

const SUFFIXES = [
  "izations",
  "ization",
  "ations",
  "ation",
  "ments",
  "ment",
  "ions",
  "ion",
  "ings",
  "ing",
  "ory",
  "ants",
  "ant",
  "ors",
  "or",
  "ers",
  "er",
  "ies",
  "es",
  "s",
];
/** A word's stem, the same for "supervisor", "supervisory" and "supervising". */
export function stem(word: string): string {
  let w = String(word ?? "")
    .toLowerCase()
    .replace(/[^a-z0-9+#]/g, "");
  if (w.length <= 3) return w;
  for (const s of SUFFIXES) {
    if (w.length - s.length >= 3 && w.endsWith(s)) {
      w = w.slice(0, -s.length);
      break;
    }
  }
  if (w.length > 3 && w.endsWith("e")) w = w.slice(0, -1);
  return w;
}
const STOP = new Set(
  "a an the of in with and or for to as at on using working work within your any some prior previous professional paid hands practical direct total overall full time experience experiences years year field industry area".split(
    " ",
  ),
);
const stems = (text: string) =>
  questionKey(text)
    .split(" ")
    .filter((w) => w && !STOP.has(w))
    .map(stem);
const JUDGMENT =
  /\b(relevant|related|similar|comparable|equivalent|applicable|this|that|such|same|these|those|our|your current|the above|following|described|listed|mentioned|required|preferred|desired|specific|post ?graduate|postgraduate|progressive|increasing|responsible|demonstrated|proven)\b/;

/** About the employer asking (options.mjs aboutEmployer). */
function aboutEmployer(question: string, company: string): boolean {
  return /\bthis employer\b|\b(for|with|by|at) us\b|\b(work|worked|working|employed|employees?) here\b|\bour (company|organization|organisation|firm|business|stores?|locations?|team|subsidiar\w*|affiliat\w*)\b/.test(
    questionKey(question, company),
  );
}

type Subject = { kind: "total" } | { kind: "term"; term: string } | { kind: "judgment" };
type Query =
  | { type: "years"; op: "atleast" | "morethan"; n: number; subject: Subject }
  | { type: "years"; op: "count"; subject: Subject }
  | { type: "licence"; name: string; key: string };

function yearsSubject(before: string | undefined, after: string | undefined): Subject {
  const words = (t: string | undefined) =>
    String(t ?? "")
      .replace(/\b(a|an|the)\b/g, " ")
      .replace(/\b(\w+) (role|capacity|position|setting|environment)\b/g, "$1")
      .replace(/\s+/g, " ")
      .trim();
  const b = words(before);
  const a = words(after);
  const both = `${b} ${a}`.trim();
  if (JUDGMENT.test(both) || /\bthis employer\b/.test(both)) return { kind: "judgment" };
  const sb = stems(b);
  const sa = stems(a);
  if (!sb.length && !sa.length) return { kind: "total" };
  if (sb.length && sa.length) return { kind: "judgment" };
  const term = (sb.length ? b : a)
    .replace(
      /\b(professional|prior|previous|paid|direct|hands on|practical|working|work|total|overall|full time)\b/g,
      " ",
    )
    .replace(/\s+/g, " ")
    .trim();
  if (!term || term.split(" ").length > 4 || /\b\d+\b/.test(term)) return { kind: "judgment" };
  return { kind: "term", term };
}

const YEARS_WORDS = (k: string) =>
  k
    .replace(/\b(\d+) \1\b/g, "$1")
    .replace(/\byrs?\b/g, "years")
    .replace(/\bexp\b/g, "experience")
    .replace(/\b(\d+) plus\b/g, "$1+")
    .replace(/\b(\d+)\+ /g, "$1 + ")
    .replace(/\s+/g, " ")
    .trim();
const AFTER = "(?: (?:in|with|using|as an?|as|working (?:with|in|as)|doing|on|of) (.+?))?";
const THRESH = new RegExp(
  `^(?:do you have|have you had|have you got|do you possess|have you|you have|do you bring)? ?(?:(a minimum of|minimum of|at least|more than|over|greater than|in excess of) )?(\\d{1,2})( \\+| or more| plus|\\+)? years? (?:of )?(.*?) ?experience${AFTER}(?: do you have)?$`,
);
const COUNT = new RegExp(
  `^(?:how many|number of|total|please (?:enter|indicate) (?:the )?(?:number of )?)? ?years (?:of )?(.*?) ?experience${AFTER}(?: do you have| have you had)?(?: in total| total| overall)?$`,
);

function queryOf(question: string, company: string): Query | null {
  const k0 = questionKey(question, company);
  if (!k0) return null;
  if (/social security|\bssn\b|date of birth|birth ?date|birthday|\bdob\b/.test(k0)) return null;
  if (OTHER_COUNTRY.test(k0)) return null;
  const k = YEARS_WORDS(k0.replace(/^(about you )/, ""));
  let m: RegExpMatchArray | null;
  if ((m = k.match(THRESH))) {
    const op = /more than|over|greater than|in excess of/.test(m[1] ?? "") ? "morethan" : "atleast";
    return { type: "years", op, n: Number(m[2]), subject: yearsSubject(m[4], m[5]) };
  }
  if ((m = k.match(COUNT)) && !/^(do|are|have|can|will|would|did|is)\b/.test(k))
    return { type: "years", op: "count", subject: yearsSubject(m[1], m[2]) };
  if (
    (m = k.match(
      /^(?:how many|number of) years (?:of )?(?:(.*?) )?experience (?:do you have|have you had) (?:in|with|using|as an?|as|working (?:with|in|as)|doing) (.+)$/,
    ))
  )
    return { type: "years", op: "count", subject: yearsSubject(m[1], m[2]) };
  if (
    (m = k.match(
      /^how many years (?:have you (?:worked|been working)|did you work) (?:as an?|in|with) (.+)$/,
    ))
  )
    return { type: "years", op: "count", subject: yearsSubject("", m[1]) };
  if (
    /\b(licen[cs]e[ds]?|certifi(ed|cation|cate)s?|credential(ed|s)?)\b/.test(k) &&
    /^(do you (currently )?(have|hold|possess|maintain)|are you (currently )?(certified|licensed)|is your|have you (obtained|earned))\b/.test(
      k,
    ) &&
    !/\b(and|or)\b/.test(
      k.replace(/\b(and|or) (current|valid|active|unexpired|in good standing)\b/g, ""),
    )
  ) {
    const name = k
      .replace(
        /^(do you (currently )?(have|hold|possess|maintain)|are you (currently )?|is your|have you (obtained|earned))\s*/,
        "",
      )
      .replace(
        /\b(a|an|the|your|current|currently|valid|active|unexpired|up to date|in good standing|good standing|state|us|issued|license|licensed|licenses|certification|certifications|certified|certificate|certificates|credential|credentialed|credentials|in|with|to|that|is|be|which)\b/g,
        " ",
      )
      .replace(/\s+/g, " ")
      .trim();
    if (!name || name.split(" ").length > 5 || JUDGMENT.test(name)) return null;
    return { type: "licence", name, key: stems(name).join(" ") };
  }
  return null;
}

/** A term as the question writes it ("SQL", not "sql"), where it can be found there. */
function asWritten(raw: string, term: string): string {
  const words = term
    .split(" ")
    .filter(Boolean)
    .map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
  if (!words.length) return term;
  const m = String(raw ?? "").match(
    new RegExp(`(?<![A-Za-z0-9])${words.join("[^A-Za-z0-9+#]+")}(?![A-Za-z0-9])`, "i"),
  );
  return m ? m[0] : term;
}

function canonicalQuestion(meaning: string, label: string): string {
  if (meaning === "years:total") return "How many years of work experience do you have in total?";
  if (meaning.startsWith("years:term:"))
    return `About you: how many years of experience do you have with ${label}?`;
  if (meaning === PAY_FLOOR_MEANING) return PAY_FLOOR_QUESTION;
  if (meaning.startsWith("degree:")) {
    const level = meaning.split(":")[1] ?? "";
    return `About you: have you finished ${DEGREE_ASK[level] ?? ""}${label ? ` in ${label}` : ""}?`;
  }
  return `About you: do you hold a current, valid ${label}?`;
}

// The engine's own questions about pay and schooling (pay.mjs
// PAY_FLOOR_QUESTION, knowledge.mjs DEGREE_ASK), each asked once where a
// posting's minimum qualifications or a pay question waits on it.
export const PAY_FLOOR_MEANING = "pay:floor";
export const PAY_FLOOR_QUESTION =
  "About you: what is the lowest yearly pay you would accept, in US dollars?";
// Worded without "degree" or "education level", which profileFieldFor
// (questionnaire.ts) and the database read as the profile's education field.
const DEGREE_ASK: Record<string, string> = {
  highschool: "high school (a diploma or a GED) or anything higher",
  associate: "an associate's or anything higher",
  bachelor: "a bachelor's or anything higher",
  master: "a master's or a doctorate",
  doctorate: "a doctorate",
};
const DEGREE_ASKED =
  /^about you:\s*have you finished (high school \(a diploma or a ged\) or anything higher|an associate[’']?s or anything higher|a bachelor[’']?s or anything higher|a master[’']?s or a doctorate|a doctorate)(?: in ([a-z][a-z &/+-]{1,60}?))?\s*\??\s*$/i;
const DEGREE_OF: Array<[string, string]> = [
  ["high school", "highschool"],
  ["an associate", "associate"],
  ["a bachelor", "bachelor"],
  ["a master", "master"],
  ["a doctorate", "doctorate"],
];

/** One of the engine's own questions about pay or schooling, read back (knowledge.mjs ownAsk), or null. */
function ownAsk(question: string): Askable | null {
  const q = String(question ?? "")
    .replace(/\s+/g, " ")
    .trim();
  if (questionKey(q) === questionKey(PAY_FLOOR_QUESTION))
    return { meaning: PAY_FLOOR_MEANING, label: "", question: PAY_FLOOR_QUESTION, kind: "number" };
  const m = q.match(DEGREE_ASKED);
  if (!m) return null;
  const said = String(m[1] ?? "").toLowerCase();
  const level = DEGREE_OF.find(([k]) => said.startsWith(k))?.[1] ?? "";
  const field = String(m[2] ?? "")
    .trim()
    .toLowerCase();
  const meaning = `degree:${level}${field ? `:${stems(field).join(" ")}` : ""}`;
  return { meaning, label: field, question: canonicalQuestion(meaning, field), kind: "yesno" };
}

/** The one question a wording comes down to (knowledge.mjs askableOf), or null. */
export function askableOf(question: string, company = ""): Askable | null {
  if (aboutEmployer(question, company)) return null;
  const own = ownAsk(question);
  if (own) return own;
  const q = queryOf(question, company);
  if (!q) return null;
  if (q.type === "licence") {
    const name = /\bdrivers?\b/.test(q.name) ? "driver's" : asWritten(question, q.name);
    const noun = /\bcertifi/i.test(String(question)) ? "certification" : "license";
    const label = /\b(license|licence|certification|certificate)\b/i.test(name)
      ? name
      : `${name} ${noun}`;
    const meaning = `licence:${q.key}`;
    return { meaning, label, question: canonicalQuestion(meaning, label), kind: "yesno" };
  }
  if (q.subject.kind === "judgment") return null;
  if (q.subject.kind === "total")
    return {
      meaning: "years:total",
      label: "",
      question: canonicalQuestion("years:total", ""),
      kind: "number",
    };
  const label = asWritten(question, q.subject.term);
  const meaning = `years:term:${stems(q.subject.term).join(" ")}`;
  return { meaning, label, question: canonicalQuestion(meaning, label), kind: "number" };
}

/** A number range as an answer writes it (options.mjs rangeOf, for an answer of the person's). */
export function rangeOf(
  text: string,
): { lo: number; hi: number; loOpen: boolean; hiOpen: boolean } | null {
  const t = String(text ?? "")
    .toLowerCase()
    .replace(/[‐-―]/g, "-")
    .replace(/[$£€]/g, "")
    .replace(/(\d),(?=\d{3}\b)/g, "$1")
    .replace(/(\d+(?:\.\d+)?)\s*k\b/g, (_, n: string) => String(Number(n) * 1000))
    .trim();
  const n = "(\\d+(?:\\.\\d+)?)";
  let m: RegExpMatchArray | null;
  if (
    /^(none|no( prior| previous| professional)? experience|no years?|0)\b(?! ?-| to )/.test(t) &&
    !/\d+\s*\+/.test(t)
  )
    return { lo: 0, hi: 0, loOpen: false, hiOpen: false };
  if ((m = t.match(new RegExp(`(?:between )?${n}\\s*(?:-|to|and)\\s*${n}`))))
    return { lo: Number(m[1]), hi: Number(m[2]), loOpen: false, hiOpen: false };
  if (
    (m = t.match(new RegExp(`${n}\\s*\\+`))) ||
    (m = t.match(
      new RegExp(
        `${n}\\s*(?:years?|yrs?)?\\s*(?:or (?:more|greater|above|over|longer)|and (?:over|above|up|more))`,
      ),
    )) ||
    (m = t.match(new RegExp(`(?:at least|minimum of|a minimum of)\\s*${n}`)))
  )
    return { lo: Number(m[1]), hi: Infinity, loOpen: false, hiOpen: false };
  if ((m = t.match(new RegExp(`(?:more than|over|greater than|above|in excess of)\\s*${n}`))))
    return { lo: Number(m[1]), hi: Infinity, loOpen: true, hiOpen: false };
  if ((m = t.match(new RegExp(`(?:less than|under|fewer than|below)\\s*${n}`))))
    return { lo: 0, hi: Number(m[1]), loOpen: false, hiOpen: true };
  if (
    (m = t.match(new RegExp(`(?:up to|no more than|at most)\\s*${n}`))) ||
    (m = t.match(new RegExp(`${n}\\s*(?:years?|yrs?)?\\s*or (?:less|fewer)`)))
  )
    return { lo: 0, hi: Number(m[1]), loOpen: false, hiOpen: false };
  if (
    (m = t.match(new RegExp(`^${n}\\s*(?:years?|yrs?|year of experience|years of experience)?$`)))
  )
    return { lo: Number(m[1]), hi: Number(m[1]), loOpen: false, hiOpen: false };
  return null;
}

/**
 * What a wording is answered with once the person has given `given` to its
 * canonical question (knowledge.mjs answerFromGiven): "Yes", "No", a number,
 * or null where that alone does not settle it.
 */
export function answerFromGiven(question: string, given: string, company = ""): string | null {
  const a = askableOf(question, company);
  const v = String(given ?? "").trim();
  if (!a || !v) return null;
  // The engine's own questions about pay and schooling: the answer as given.
  if (a.meaning === PAY_FLOOR_MEANING) {
    const n = v.replace(/[$,\s]/g, "");
    return /^\d{1,9}(\.\d{1,2})?$/.test(n) ? n : null;
  }
  if (a.meaning.startsWith("degree:"))
    return /^(y|yes|true)\b/i.test(v) ? "Yes" : /^(n|no|false)\b/i.test(v) ? "No" : null;
  const q = queryOf(question, company);
  if (!q) return null;
  if (q.type === "licence")
    return /^(y|yes|true)\b/i.test(v) ? "Yes" : /^(n|no|false)\b/i.test(v) ? "No" : null;
  let lo: number;
  let hi: number;
  if (a.meaning === "years:total") {
    const y = Number(v.replace(/\+$/, ""));
    if (!Number.isFinite(y)) return null;
    lo = y;
    hi = y;
  } else {
    const r = rangeOf(v);
    if (!r) return null;
    lo = r.lo + (r.loOpen ? 0.001 : 0);
    hi = r.hi;
  }
  if (q.op === "count") {
    if (a.meaning === "years:total") return String(lo);
    if (hi !== Infinity && Math.floor(lo + 1e-9) === Math.floor(hi + 1e-9))
      return String(Math.floor(lo + 1e-9));
    return null;
  }
  if (q.op === "atleast") return lo >= q.n ? "Yes" : hi < q.n ? "No" : null;
  return lo > q.n ? "Yes" : hi <= q.n ? "No" : null;
}
