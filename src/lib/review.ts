// ============================================================================
// review.ts: the one-time onboarding review. Everything one person's record
// says on their behalf that they have not themselves said, once each, most
// consequential first, and how far each thing on file can be trusted.
//
// What is on file is one of four kinds (its provenance class):
//   verified    the person said it: a profile fact they set or confirmed,
//               an answer they gave or confirmed (answers.provenance
//               "person", migration 20261129110000).
//   derived     worked out from what the person said: over 18 from their
//               date of birth; work authorisation and no sponsorship from a
//               United States citizenship; a rule's saved answer that agrees
//               with a fact the person said.
//   unverified  an assumption: a profile fact still at the column's default
//               that nobody confirmed (work authorised "Yes", over 18 "Yes",
//               not a protected veteran...), an answer the rules or the
//               model assumed, or one saved before anything said who said
//               it ("legacy").
//   missing     nothing on file.
// And an answer valid for one employer only (its question names the
// employer, or "this employer") is counted apart: employer-specific. It is
// never put together with another employer's.
//
// The review asks, in this order and never twice:
//   1. the default facts nobody confirmed, those that claim something first.
//      Those that claim something are held (factgate.mjs): the applier
//      answers as though they were not on file, so a form that asks one
//      waits on it, and each fact shows the postings it holds up and frees;
//      confirming it sends those back (migration 20261129170000);
//   1b. the statements one answer settles for every wording (STATEMENT_LABELS:
//      never terminated, no restrictive agreement, never debarred, a resume
//      that lists every employer), with the postings waiting on them;
//   2. the questions parked postings are waiting on (questionnaire.ts), the
//      ones that free the most postings first;
//   3. unverified answers on file, one item per question (several writings
//      and rows of one question are one item), most used first; a wording
//      of a statement is asked as the statement instead.
// Among the questions of 2, the wordings that come down to one fact about
// the person (knowledge.ts askableOf: years of one kind of work, years in
// all, a licence held now) are asked once, as that fact ("How many years of
// experience do you have with SQL?"); saving it answers each waiting
// wording from it (review.server.ts), and a rule's answer that agrees with
// it is counted derived, never asked again.
// A saved answer that comes from a profile fact is not asked apart: it is
// settled with the fact. What the person said is never asked again.
// Optional and sensitive items (self-identification, veteran, disability,
// a criminal record, citizenship, age...) can be skipped and are never
// guessed or offered pre-chosen. A social security number and a date of
// birth are never asked as a form's answer here.
//
// Voluntary self-identification (selfid.ts), once the applier follows the
// person's standing choices (`intel`: the applier says so in
// candidate_knowledge, with the repository variable CANDIDATE_INTEL at 1):
// the four self-identification columns are no longer asked as facts to
// confirm. In their place, one item per category (gender, race or
// ethnicity, veteran status, disability, sexual orientation) asks for the
// person's standing choice: their own self-identification, "Decline to
// answer for me, every time", or "Ask me each time". Sensitive, skippable,
// never offered pre-chosen; a column at its default is no choice. An item
// skipped comes back only where an application waits on it.
//
// Pure: nothing here reads or writes the database (review.server.ts does);
// the reporter (reviewcount.mjs) reads the same thing for the public log.
// ============================================================================

import {
  buildQuestionnaire,
  cleanAnswer,
  confirmedHistory,
  firmOf,
  kindOf,
  PROFILE_FIELDS,
  profileFieldFor,
  questionKey,
  SENSITIVE,
  STATEMENT_LABELS,
  statementFor,
} from "./questionnaire.ts";
import type { AnswerRow, Group, Kind, WaitingJob } from "./questionnaire.ts";
import { ageFrom } from "./onboarding.ts";
import { answerFromGiven, askableOf } from "./knowledge.ts";
import { MORE_STATEMENT_LABELS } from "./answerpath.ts";
import {
  SELFID,
  SELFID_ASK,
  SELFID_CATEGORIES,
  SELFID_DECLINE,
  SELFID_ITEM,
  selfIdPrefs,
  selfIdQuestion,
} from "./selfid.ts";

export type Provenance = "person" | "rule" | "assumed" | "legacy";
export type ReviewClass = "verified" | "derived" | "unverified" | "missing";

export type FactSpec = {
  label: string;
  kind: Kind;
  options: string[];
  /** The column's default (supabase/baseline/schema.json), or null where it has none. */
  default: string | null;
  /** Theirs to leave as it is: never asked as a must. */
  sensitive: boolean;
  /** The default claims something about the person (rather than declining to say). */
  asserts: boolean;
};

const yes = ["Yes", "No"];
/**
 * The profile's facts the applier answers forms from, in the order they are
 * asked: those whose default claims something first. The defaults are the
 * columns' own (held to supabase/baseline/schema.json by review.test.ts);
 * the choices are the Settings page's.
 */
export const FACTS: Record<string, FactSpec> = {
  work_authorized: { ...spec("work_authorized"), default: "Yes", sensitive: false, asserts: true },
  needs_sponsorship: {
    ...spec("needs_sponsorship"),
    default: "No",
    sensitive: false,
    asserts: true,
  },
  over_18: { ...spec("over_18"), default: "Yes", sensitive: false, asserts: true },
  can_background_check: {
    ...spec("can_background_check"),
    default: "Yes",
    sensitive: false,
    asserts: true,
  },
  veteran_status: {
    label: "Veteran status",
    kind: "choice",
    options: [
      "I am not a protected veteran",
      "I am a protected veteran",
      "I do not wish to answer",
    ],
    default: "I am not a protected veteran",
    sensitive: true,
    asserts: true,
  },
  willing_to_relocate: {
    ...spec("willing_to_relocate"),
    default: "No",
    sensitive: false,
    asserts: true,
  },
  earliest_start: {
    label: "When could you start a new job?",
    kind: "text",
    options: [],
    default: "Immediately",
    sensitive: false,
    asserts: true,
  },
  country: {
    label: "Country you live in",
    kind: "text",
    options: [],
    default: "United States",
    sensitive: false,
    asserts: true,
  },
  disability_status: {
    label: "Disability status",
    kind: "choice",
    options: [
      "I do not want to answer",
      "No, I do not have a disability and have not had one in the past",
      "Yes, I have a disability, or have had one in the past",
    ],
    default: "I do not wish to answer",
    sensitive: true,
    asserts: false,
  },
  gender: {
    label: "Gender",
    kind: "choice",
    options: ["Decline to self-identify", "Male", "Female", "Non-binary"],
    default: "Decline to self-identify",
    sensitive: true,
    asserts: false,
  },
  race_ethnicity: {
    label: "Race / ethnicity",
    kind: "choice",
    options: [
      "Decline to self-identify",
      "American Indian or Alaska Native",
      "Asian",
      "Black or African American",
      "Hispanic or Latino",
      "Native Hawaiian or Other Pacific Islander",
      "White",
      "Two or More Races",
    ],
    default: "Decline to self-identify",
    sensitive: true,
    asserts: false,
  },
};

function spec(field: string): Pick<FactSpec, "label" | "kind" | "options"> {
  const p = PROFILE_FIELDS[field];
  return { label: p?.label ?? field, kind: p?.kind ?? "yesno", options: p?.options ?? yes };
}

/** Facts with no default: on file only where the person put them there. */
export const OWN_FACTS = [
  "citizenship",
  "date_of_birth",
  "salary_expectation",
  "years_experience",
  "education_level",
  "hispanic_latino",
] as const;

/** The profile's facts a review may save, and nothing else. */
export const REVIEW_WRITABLE = new Set(Object.keys(FACTS));

export type Mark = {
  item: string;
  state: "confirmed" | "skipped" | string;
  value: string | null;
  at?: string | null;
};

export type ReviewAnswerRow = AnswerRow & {
  generated?: boolean | null;
  provenance?: string | null;
  reusable?: boolean | null;
  times_used?: number | null;
};

const blank = (v: unknown) => v === null || v === undefined || String(v).trim() === "";
const flat = (v: unknown) =>
  String(v ?? "")
    .toLowerCase()
    .replace(/['’]/g, "")
    .replace(/[^a-z0-9+]+/g, " ")
    .trim();
const US = /^united states|^usa?$|^u\.s\.?/i;
const US_STATE_CODES = new Set(
  "AL AK AZ AR CA CO CT DE FL GA HI ID IL IN IA KS KY LA ME MD MA MI MN MS MO MT NE NV NH NJ NM NY NC ND OH OK OR PA RI SC SD TN TX UT VT VA WA WV WI WY DC".split(
    " ",
  ),
);
const US_STATE_NAMES = new Set([
  "alabama",
  "alaska",
  "arizona",
  "arkansas",
  "california",
  "colorado",
  "connecticut",
  "delaware",
  "florida",
  "georgia",
  "hawaii",
  "idaho",
  "illinois",
  "indiana",
  "iowa",
  "kansas",
  "kentucky",
  "louisiana",
  "maine",
  "maryland",
  "massachusetts",
  "michigan",
  "minnesota",
  "mississippi",
  "missouri",
  "montana",
  "nebraska",
  "nevada",
  "new hampshire",
  "new jersey",
  "new mexico",
  "new york",
  "north carolina",
  "north dakota",
  "ohio",
  "oklahoma",
  "oregon",
  "pennsylvania",
  "rhode island",
  "south carolina",
  "south dakota",
  "tennessee",
  "texas",
  "utah",
  "vermont",
  "virginia",
  "washington",
  "west virginia",
  "wisconsin",
  "wyoming",
  "district of columbia",
]);
/** Whether a state on file is one of the United States (or the District). As factgate.mjs usState. */
export function usState(v: unknown): boolean {
  const t = String(v ?? "").trim();
  return (
    US_STATE_CODES.has(t.toUpperCase()) || US_STATE_NAMES.has(t.toLowerCase().replace(/\s+/g, " "))
  );
}

/** Never asked as a form's answer, never shown back: a social security number, a date of birth, a password. */
export const NEVER_ASKED =
  /social security|\bssn\b|date of birth|birth ?date|birthday|\bdob\b|password|passcode/i;
/** A question about who the person is (self-identification), as apply.mjs refreshAnswers tells it. */
export const SELF_ID =
  /disabilit|veteran|\brace\b|racial|ethnic|hispanic|latin[oax]|gender|\bsex\b|pronoun|orientation|lgbt|transgender|person of colou?r|identify as/i;
const DECLINE =
  /decline|not wish|prefer not|do not want|dont want|don't want|choose not|not to (say|answer|disclose)/i;

/** Who said an answer: what the row says, or, where nothing says (before the migration), as the migration backfills it. */
export function provenanceOf(a: ReviewAnswerRow): Provenance | null {
  const p = String(a.provenance ?? "");
  if (p === "person" || p === "rule" || p === "assumed" || p === "legacy") return p;
  if (blank(a.answer)) return null;
  if (a.generated === true) return "assumed";
  if (a.confirmed === true && /^about you:/i.test(String(a.question ?? "").trim())) return "person";
  return "legacy";
}

/** The total years of work the person gave, as a plain number ("20", "20+", "18.5 years"), or NaN. Same rule as factgate.mjs yearsSaid. */
export function yearsSaid(v: unknown): number {
  const m = String(v ?? "")
    .trim()
    .match(/^(\d{1,2}(?:\.\d+)?)\s*\+?\s*(?:years?|yrs?)?$/i);
  return m ? Number(m[1]) : NaN;
}

/** How far one profile fact can be trusted, and whether it contradicts another the person said. */
export function factClass(
  field: string,
  p: Record<string, unknown> | null,
  marks: Mark[],
  now = new Date(),
): { cls: ReviewClass; conflict: boolean } {
  if (!p) return { cls: "missing", conflict: false };
  const v = p[field];
  if (blank(v)) return { cls: "missing", conflict: false };
  const value = String(v).trim();
  const spec = FACTS[field];
  const mark = marks.find((m) => m.item === `fact:${field}` && m.state === "confirmed");
  if (mark && String(mark.value ?? "").trim() === value)
    return { cls: "verified", conflict: false };
  // No default: only the person's own pages write it.
  if (!spec || spec.default === null) return { cls: "verified", conflict: false };
  // Not the default: somebody chose it, and only the person's pages write these columns.
  if (value !== spec.default) return { cls: "verified", conflict: false };
  if (field === "over_18") {
    const age = ageFrom(p["date_of_birth"], now);
    if (age !== null)
      return age >= 18
        ? { cls: "derived", conflict: false }
        : { cls: "unverified", conflict: true };
    // The person's own total years of work, 18 or more: they have lived at
    // least that long (factgate.mjs yearsSaid, docs/DEFAULTS.md).
    if (yearsSaid(p["years_experience"]) >= 18) return { cls: "derived", conflict: false };
  }
  // Work authorization and sponsorship are never derived from a citizenship
  // (the owner's decision 4b, 1 Dec 2026): only the person's word settles them.
  // Home in a state of the United States: the country is the United States.
  if (field === "country" && usState(p["state"])) return { cls: "derived", conflict: false };
  return { cls: "unverified", conflict: false };
}

/**
 * The default facts held for the person's confirmation: those whose default
 * claims something, at it, never confirmed, implied by nothing they said.
 * The applier answers as though they were not on file (factgate.mjs), so a
 * form that asks one waits for the person.
 */
export function heldFacts(
  p: Record<string, unknown> | null,
  marks: Mark[],
  now = new Date(),
): string[] {
  return FACT_ORDER.filter(
    (f) => FACTS[f]?.asserts && factClass(f, p, marks, now).cls === "unverified",
  );
}

/** The person's answers to the statements, from their marks: { id: "Yes" | "No" }. */
export function statementsFrom(marks: Mark[]): Record<string, string> {
  const out: Record<string, string> = {};
  for (const m of marks) {
    if (m.state !== "confirmed" || !m.item.startsWith("statement:")) continue;
    const id = m.item.slice("statement:".length);
    const v = String(m.value ?? "").trim();
    if ((STATEMENT_LABELS[id] || MORE_STATEMENT_LABELS[id]) && /^(yes|no)$/i.test(v))
      out[id] = /^y/i.test(v) ? "Yes" : "No";
  }
  return out;
}

/** When the person answered each statement (answerpath.ts reads a "No" to a group's question only from the wording that asks it). */
export function statementTimesFrom(marks: Mark[]): Record<string, string> {
  const out: Record<string, string> = {};
  for (const m of marks) {
    if (m.state !== "confirmed" || !m.item.startsWith("statement:")) continue;
    if (m.at) out[m.item.slice("statement:".length)] = String(m.at);
  }
  return out;
}

/**
 * What the questionnaire reads one person's record as: the held facts
 * blank (so a posting parked on one waits on it, and is counted on it), and
 * the statements they answered.
 */
export function forQuestionnaire(
  p: Record<string, unknown> | null,
  marks: Mark[],
  now = new Date(),
): {
  profile: Record<string, unknown> | null;
  held: string[];
  statements: Record<string, string>;
  statementTimes: Record<string, string>;
} {
  const held = heldFacts(p, marks, now);
  const profile = p ? { ...p } : null;
  if (profile) for (const f of held) profile[f] = null;
  return {
    profile,
    held,
    statements: statementsFrom(marks),
    statementTimes: statementTimesFrom(marks),
  };
}

/** Whether a saved answer says what the fact says. */
function agrees(answer: unknown, fact: unknown, kind: Kind): boolean {
  const a = flat(answer);
  const f = flat(fact);
  if (!a || !f) return false;
  if (kind === "yesno") {
    const yn = (t: string) =>
      /^(yes|y|true)\b/.test(t) ? "yes" : /^(no|n|false)\b/.test(t) ? "no" : t;
    return yn(a) === yn(f);
  }
  return a === f || a.startsWith(`${f} `) || f.startsWith(`${a} `);
}

/** The employers a question names: "" for "this employer" said generally, the employer for one named, null for none. */
export function employerIndex(companies: Iterable<string | null | undefined>) {
  const byWord = new Map<string, string[]>();
  for (const c of companies) {
    const firm = firmOf(c);
    if (firm.length < 3) continue;
    const w = firm.split(" ")[0] ?? "";
    const list = byWord.get(w) ?? [];
    if (!list.some((x) => firmOf(x) === firm)) list.push(String(c));
    byWord.set(w, list);
  }
  return (question: string, key = questionKey(question)): string | null => {
    const words = new Set(key.split(" "));
    for (const w of words) {
      for (const company of byWord.get(w) ?? []) {
        if (questionKey(question, company) !== key) return company;
      }
    }
    return /\bthis employer\b/.test(key) ? "" : null;
  };
}

export type ReviewItem = {
  /** Stable while the item waits; passed back to save it. */
  key: string;
  source: "fact" | "statement" | "question" | "answer";
  reason:
    | "default_fact"
    | "conflicting_fact"
    | "statement"
    | "blocking"
    | "unverified_answer"
    /** The person's standing choice for one category of voluntary self-identification (selfid.ts). */
    | "selfid_preference";
  /** What is on file for it now: "unverified" (an assumption) or "missing". */
  provenance: "unverified" | "missing";
  question: string;
  /** What the record says now (the person's own record, shown to them only); null where nothing is on file. */
  onFile: string | null;
  /** The rows on file say different things, or the fact contradicts another the person said. */
  conflicting: boolean;
  kind: Kind;
  options: string[];
  sensitive: boolean;
  /** May be left as it is: never offered pre-chosen, never a must. */
  skippable: boolean;
  /** Parked postings it holds up, and of those the ones that go back once this alone is answered. */
  blocks: number;
  frees: number;
  /** Saved answers that rest on it (a fact), or times it was used on a form (an answer). */
  uses: number;
  employer: string | null;
  saveTo: "profile" | "answer" | "statement";
  profileField: string | null;
  /** The statement it is (STATEMENT_LABELS), for source "statement". */
  statement: string | null;
  cut: boolean;
  wordings: number;
};

/** One fact about the person that several waiting wordings come down to (knowledge.ts). */
export type KnowledgeAsk = { meaning: string; groups: Group[] };

/** An item with what saving it needs: the questionnaire's group, the answer rows, or the wordings one fact settles. */
export type ReviewEntry = ReviewItem & {
  group: Group | null;
  rowIds: string[];
  knowledge: KnowledgeAsk | null;
};

export type ReviewCounts = {
  facts: Record<ReviewClass, number>;
  answers: {
    verified: number;
    derived: number;
    unverified: number;
    employerSpecific: number;
    modelKept: number;
  };
};

export type Review = {
  entries: ReviewEntry[];
  /** Postings parked on a question for the person (the questionnaire's count). Kept for compatibility: more than answering the items shown unlocks. */
  waitingPostings: number;
  /**
   * Of the postings still waiting on the person, by what the items shown
   * (every entry but the cut-short questions) do for them. Each posting is in
   * exactly one; together they are waitingPostings less answeredStillWaiting.
   * unlockedByShown: every question it waits on is among the items shown, so
   * answering them all sends it. partlyResolvedByShown: some are, and it also
   * waits on something else (a cut-short question, one not shown, a sign-in).
   * waitingOnCut: it waits only on questions the form cut short, which the
   * applier re-reads whole. otherBlockers: none of what it waits on is shown
   * (a held fact or question the person skipped, an account or human check).
   */
  unlockedByShown: number;
  partlyResolvedByShown: number;
  waitingOnCut: number;
  otherBlockers: number;
  answeredStillWaiting: number;
  /** Distinct answers needed for every parked posting to go. */
  requiredToUnblock: number;
  facts: Record<string, ReviewClass>;
  counts: ReviewCounts;
  /** Facts at their default that nobody confirmed and the applier sends: claiming something, and declining to say. */
  unverifiedFacts: { asserting: string[]; declining: string[] };
  /** Saved answers resting on those facts. */
  answersOnUnverifiedFacts: number;
  /**
   * What each item settles and what each parked posting waits on, by the
   * questionnaire's keys only (no words): for the smallest set of one-time
   * confirmations that frees the most postings (reviewplan.ts).
   */
  plan?: {
    blocking: Array<{ keys: string[]; account: boolean }>;
    covers: Array<{
      key: string;
      keys: string[];
      source: ReviewItem["source"];
      reason: ReviewItem["reason"];
      sensitive: boolean;
      cut: boolean;
    }>;
  };
};

/** The profile columns that hold a self-identification (selfid.ts), and the review's items for them as a note names them. */
const SELFID_FIELDS = new Set(
  SELFID_CATEGORIES.map((c) => SELFID[c].field).filter((f): f is string => !!f),
);
const SELFID_ITEM_KEYS = new Set(SELFID_CATEGORIES.map((c) => questionKey(SELFID_ITEM[c])));
/** Facts in the order they are asked; the standing choices for self-identification after them, in their own order. */
const factRank = (e: Pick<ReviewItem, "key" | "profileField" | "reason">): number =>
  e.reason === "selfid_preference"
    ? 100 + SELFID_CATEGORIES.findIndex((c) => e.key === `selfid:${c}`)
    : FACT_ORDER.indexOf(e.profileField ?? "");

const TIER: Record<ReviewItem["source"], number> = {
  fact: 0,
  statement: 1,
  question: 2,
  answer: 3,
};
const FACT_ORDER = Object.keys(FACTS);
const STATEMENT_ORDER = Object.keys(STATEMENT_LABELS);

/** The review for one person, from their own rows. */
export function buildReview(input: {
  profile: Record<string, unknown> | null;
  answers: ReviewAnswerRow[];
  jobs: WaitingJob[];
  marks: Mark[];
  /** Employers of the person's postings, to tell a question about one of them. */
  employers?: Iterable<string | null | undefined>;
  now?: Date;
  /**
   * Whether the applier follows the person's standing choices for voluntary
   * self-identification (it says so in candidate_knowledge): only then are
   * they asked for here, in place of the four columns as facts to confirm.
   */
  intel?: boolean;
}): Review {
  const { profile, answers, marks } = input;
  const intel = input.intel === true;
  const now = input.now ?? new Date();
  const skipped = new Set(marks.filter((m) => m.state === "skipped").map((m) => m.item));
  // The questionnaire as the applier and the database read the record: the
  // held default facts blank, the statements the person answered.
  const qi = forQuestionnaire(profile, marks, now);
  const q = buildQuestionnaire({
    jobs: input.jobs,
    answers,
    profile: qi.profile,
    statements: qi.statements,
    held: qi.held,
    statementTimes: qi.statementTimes,
  });
  const groupOf = new Map(q.groups.map((g) => [g.key, g]));
  const employerOf = employerIndex([
    ...(input.employers ?? []),
    ...input.jobs.map((j) => j.company),
  ]);

  // The facts.
  const facts: Record<string, ReviewClass> = {};
  const conflicts = new Set<string>();
  for (const f of [...FACT_ORDER, ...OWN_FACTS]) {
    const c = factClass(f, profile, marks, now);
    facts[f] = c.cls;
    if (c.conflict) conflicts.add(f);
  }
  const counts: ReviewCounts = {
    facts: { verified: 0, derived: 0, unverified: 0, missing: 0 },
    answers: { verified: 0, derived: 0, unverified: 0, employerSpecific: 0, modelKept: 0 },
  };
  for (const c of Object.values(facts)) counts.facts[c]++;

  // What the person said to the one question several wordings come down to
  // (knowledge.ts): their answer by meaning, and their total years on file.
  const said = new Map<string, string>();
  for (const a of answers) {
    if (blank(a.answer) || a.confirmed !== true || provenanceOf(a) !== "person") continue;
    const k = askableOf(String(a.question || a.q_key || ""));
    if (k && !said.has(k.meaning)) said.set(k.meaning, String(a.answer).trim());
  }
  if (profile && !blank(profile["years_experience"]))
    said.set("years:total", String(profile["years_experience"]).trim());

  // The answers on file.
  type Pending = {
    rows: ReviewAnswerRow[];
    employer: string | null;
    question: string;
    options: string[];
  };
  const pending = new Map<string, Pending>();
  const restingOn = new Map<string, number>();
  for (const a of answers) {
    if (blank(a.answer)) continue;
    if (a.confirmed !== true) {
      if (a.generated === true) counts.answers.modelKept++;
      continue;
    }
    const question = String(a.question || a.q_key || "");
    const key = questionKey(question);
    const prov = provenanceOf(a);
    const employer = employerOf(question, key);
    // A wording answered from the person's one answer to the fact it comes
    // down to, and still saying what that answer says: derived, not asked.
    if (prov === "rule" && employer === null) {
      const k = askableOf(question);
      const given = k ? said.get(k.meaning) : undefined;
      if (given !== undefined && answerFromGiven(question, given) === String(a.answer).trim()) {
        counts.answers.derived++;
        continue;
      }
    }
    if (employer !== null) {
      counts.answers.employerSpecific++;
      if (prov === "person") continue;
    } else if (prov === "person") {
      counts.answers.verified++;
      continue;
    }
    // One wording of a statement, said by nobody: asked once, as the statement.
    if (statementFor(employer ? questionKey(question, employer) : key)) {
      if (employer === null) counts.answers.unverified++;
      continue;
    }
    const field = employer === null ? profileFieldFor(key) : null;
    const fact = field ? FACTS[field] : undefined;
    const factKind: Kind = fact?.kind ?? PROFILE_FIELDS[field ?? ""]?.kind ?? "text";
    if (field && profile && !blank(profile[field]) && agrees(a.answer, profile[field], factKind)) {
      // Settled with the fact it comes from.
      const cls = facts[field] ?? factClass(field, profile, marks, now).cls;
      if (cls === "verified" || cls === "derived") {
        if (employer === null) counts.answers.derived++;
        continue;
      }
      if (employer === null) counts.answers.unverified++;
      restingOn.set(field, (restingOn.get(field) ?? 0) + 1);
      continue;
    }
    if (employer === null) counts.answers.unverified++;
    if (NEVER_ASKED.test(question)) continue;
    // Who the person is, declined in the form's own words: nothing claimed.
    if (SELF_ID.test(question) && DECLINE.test(String(a.answer))) continue;
    const options = Array.isArray(a.options)
      ? (a.options as unknown[])
          .map((o) => String(o ?? "").trim())
          .filter(Boolean)
          .slice(0, 40)
      : [];
    const id =
      `a:${employer ? `${firmOf(employer)} | ` : ""}${key} | ${options.map(flat).sort().join(",")}`.slice(
        0,
        600,
      );
    const p = pending.get(id) ?? { rows: [], employer: employer || null, question, options };
    p.rows.push(a);
    if (question.length < p.question.length) p.question = question;
    pending.set(id, p);
  }

  const entries: ReviewEntry[] = [];
  // 1. Default facts nobody confirmed.
  for (const f of FACT_ORDER) {
    const s = FACTS[f];
    if (!s || facts[f] !== "unverified" || skipped.has(`fact:${f}`)) continue;
    // Asked below as the person's standing choice for its category, not as a fact to confirm.
    if (intel && SELFID_FIELDS.has(f)) continue;
    // The postings parked on it, where the applier held it (factgate.mjs).
    const g = groupOf.get(`profile:${f}`);
    entries.push({
      key: `fact:${f}`,
      source: "fact",
      reason: conflicts.has(f) ? "conflicting_fact" : "default_fact",
      provenance: "unverified",
      question: s.label,
      onFile: String(profile?.[f] ?? "").trim() || null,
      conflicting: conflicts.has(f),
      kind: s.kind,
      options: s.options,
      sensitive: s.sensitive,
      skippable: s.sensitive,
      blocks: g?.blocks ?? 0,
      frees: g?.frees ?? 0,
      uses: restingOn.get(f) ?? 0,
      employer: null,
      saveTo: "profile",
      profileField: f,
      statement: null,
      cut: false,
      wordings: g?.wordings ?? 1,
      group: null,
      knowledge: null,
      rowIds: [],
    });
  }
  // 1a. The person's standing choice for each category of voluntary
  //     self-identification they have not made one for (selfid.ts), with the
  //     applications that wait on it. Skipped: back only while one waits.
  if (intel) {
    const prefs = selfIdPrefs(profile, marks);
    for (const cat of SELFID_CATEGORIES) {
      if (prefs[cat].choice !== null) continue;
      const spec = SELFID[cat];
      const waits = [
        groupOf.get(questionKey(SELFID_ITEM[cat])),
        spec.field ? groupOf.get(`profile:${spec.field}`) : undefined,
      ].filter((g): g is Group => !!g);
      const blocks = new Set(waits.flatMap((g) => g.jobIds)).size;
      if (skipped.has(`selfid:${cat}`) && blocks === 0) continue;
      entries.push({
        key: `selfid:${cat}`,
        source: "fact",
        reason: "selfid_preference",
        provenance: "missing",
        question: selfIdQuestion(cat),
        // Never offered pre-chosen: a column's default is no choice of theirs.
        onFile: null,
        conflicting: false,
        kind: "choice",
        options: [SELFID_DECLINE, SELFID_ASK, ...spec.choices],
        sensitive: true,
        skippable: true,
        blocks,
        frees: waits.reduce((t, g) => t + g.frees, 0),
        uses: 0,
        employer: null,
        saveTo: "answer",
        profileField: spec.field,
        statement: null,
        cut: false,
        wordings: 1,
        group: null,
        knowledge: null,
        rowIds: [],
      });
    }
  }
  // 1b. The statements, once each, until the person answers them. Owner's decision of 5 Dec 2026: whether the resume
  //     lists every employer is assumed ("none" not on it) until the person says otherwise in Profile, so it is asked
  //     only where neither their own answer nor that default settles it (questionnaire.ts confirmedHistory).
  const historySettled = confirmedHistory(qi.profile, qi.statements) !== null;
  for (const [id, label] of Object.entries(STATEMENT_LABELS)) {
    if (qi.statements[id] || skipped.has(`statement:${id}`)) continue;
    if (id === "resume_complete" && historySettled) continue;
    const g = groupOf.get(`statement:${id}`);
    entries.push({
      key: `statement:${id}`,
      source: "statement",
      reason: "statement",
      provenance: "missing",
      question: label,
      onFile: null,
      conflicting: false,
      kind: "yesno",
      options: ["Yes", "No"],
      sensitive: false,
      skippable: false,
      blocks: g?.blocks ?? 0,
      frees: g?.frees ?? 0,
      uses: 0,
      employer: null,
      saveTo: "statement",
      profileField: null,
      statement: id,
      cut: false,
      wordings: g?.wordings ?? 0,
      group: null,
      knowledge: null,
      rowIds: [],
    });
  }
  // 1c. The statements the answer path adds (answerpath.ts: a relative at
  //     the employer, a citizenship of the countries a form lists): asked
  //     only while a posting waits on one, once for every employer.
  for (const [id, label] of Object.entries(MORE_STATEMENT_LABELS)) {
    if (qi.statements[id] || skipped.has(`statement:${id}`)) continue;
    const g = groupOf.get(`statement:${id}`);
    if (!g?.blocks) continue;
    entries.push({
      key: `statement:${id}`,
      source: "statement",
      reason: "statement",
      provenance: "missing",
      question: label,
      onFile: null,
      conflicting: false,
      kind: "yesno",
      options: ["Yes", "No"],
      sensitive: id === "other_citizenship",
      skippable: false,
      blocks: g.blocks,
      frees: g.frees,
      uses: 0,
      employer: null,
      saveTo: "statement",
      profileField: null,
      statement: id,
      cut: false,
      wordings: g.wordings,
      group: null,
      knowledge: null,
      rowIds: [],
    });
  }
  // 2. What parked postings are waiting on. A question the record already
  //    answers (onFile) is the program's to fix, not the person's.
  //    Wordings that come down to one fact the person has not given yet are
  //    asked once, as that fact (knowledge.ts).
  const asks = new Map<
    string,
    { ask: NonNullable<ReturnType<typeof askableOf>>; groups: Group[] }
  >();
  for (const g of q.groups) {
    if (g.onFile || skipped.has(`q:${g.key}`)) continue;
    // Asked above, as the person's standing choice for that category.
    if (intel && SELFID_ITEM_KEYS.has(g.key)) continue;
    if (g.key === "profile:years_experience" && !said.has("years:total")) {
      // Years in all, asked as the profile's own fact: one item with the
      // threshold wordings that come down to it.
      const k = askableOf("How many years of experience do you have?");
      if (k) {
        const b = asks.get(k.meaning) ?? { ask: k, groups: [] };
        b.groups.push(g);
        asks.set(k.meaning, b);
        continue;
      }
    }
    if (g.saveTo === "answer" && !g.employer && !g.statement) {
      const k = askableOf(g.question);
      if (k && !said.has(k.meaning) && !skipped.has(`k:${k.meaning}`)) {
        const b = asks.get(k.meaning) ?? { ask: k, groups: [] };
        b.groups.push(g);
        asks.set(k.meaning, b);
        continue;
      }
    }
    // Asked above, as the fact or the statement it is.
    if (
      g.statement ||
      (g.profileField && qi.held.includes(g.profileField) && g.saveTo === "profile")
    )
      continue;
    if (intel && g.profileField && SELFID_FIELDS.has(g.profileField) && g.saveTo === "profile")
      continue;
    entries.push({
      key: `q:${g.key}`,
      source: "question",
      reason: "blocking",
      provenance: "missing",
      question: g.question,
      onFile: null,
      conflicting: false,
      kind: g.kind,
      options: g.options,
      sensitive: g.sensitive,
      skippable: g.sensitive,
      blocks: g.blocks,
      frees: g.frees,
      uses: 0,
      employer: g.employer,
      saveTo: g.saveTo,
      profileField: g.profileField,
      statement: g.statement,
      cut: g.cut,
      wordings: g.wordings,
      group: g,
      knowledge: null,
      rowIds: [],
    });
  }
  for (const [meaning, b] of asks) {
    const jobs = new Set(b.groups.flatMap((g) => g.jobIds));
    const total = meaning === "years:total";
    entries.push({
      key: `k:${meaning}`,
      source: "question",
      reason: "blocking",
      provenance: "missing",
      question: total
        ? (PROFILE_FIELDS["years_experience"]?.label ?? b.ask.question)
        : b.ask.question,
      onFile: null,
      conflicting: false,
      kind: b.ask.kind,
      options: b.ask.kind === "yesno" ? ["Yes", "No"] : [],
      sensitive: false,
      skippable: false,
      blocks: jobs.size,
      frees: b.groups.reduce((t, g) => t + g.frees, 0),
      uses: 0,
      employer: null,
      saveTo: total ? "profile" : "answer",
      profileField: total ? "years_experience" : null,
      statement: null,
      cut: false,
      wordings: b.groups.reduce((t, g) => t + g.wordings, 0),
      group: null,
      knowledge: { meaning, groups: b.groups },
      rowIds: [],
    });
  }
  // 3. Unverified answers on file.
  for (const [id, p] of pending) {
    if (skipped.has(id)) continue;
    const said = new Map<string, number>();
    for (const r of p.rows)
      said.set(String(r.answer).trim(), (said.get(String(r.answer).trim()) ?? 0) + 1);
    const onFile = [...said.entries()].sort((x, y) => y[1] - x[1])[0]?.[0] ?? null;
    const top = p.rows[0];
    let kind = kindOf(questionKey(p.question), p.options, top?.field_type ?? null);
    let options = p.options;
    if (kind === "yesno" && !(options.length >= 2)) options = ["Yes", "No"];
    if (kind !== "choice" && kind !== "yesno") options = [];
    if (kind === "choice" && options.length < 2) kind = "text";
    const sensitive = SENSITIVE.test(questionKey(p.question)) || SELF_ID.test(p.question);
    entries.push({
      key: id,
      source: "answer",
      reason: "unverified_answer",
      provenance: "unverified",
      question: p.question,
      onFile,
      conflicting: said.size > 1,
      kind,
      options,
      sensitive,
      skippable: sensitive,
      blocks: 0,
      frees: 0,
      uses: p.rows.reduce((t, r) => t + (Number(r.times_used) || 0), 0),
      employer: p.employer,
      saveTo: "answer",
      profileField: null,
      statement: null,
      cut: false,
      wordings: new Set(p.rows.map((r) => String(r.question ?? r.q_key))).size,
      group: null,
      knowledge: null,
      rowIds: p.rows.map((r) => r.id),
    });
  }
  // What answering the items shown unlocks, posting by posting: the
  // questionnaire's groups each item settles, against what each posting
  // still waits on. An item's frees: the postings it alone fully unlocks.
  const coveredBy = (e: ReviewEntry): string[] => {
    if (e.knowledge) return e.knowledge.groups.map((g) => g.key);
    if (e.group) return [e.group.key];
    if (e.reason === "selfid_preference") {
      const cat = e.key.slice("selfid:".length) as (typeof SELFID_CATEGORIES)[number];
      const field = SELFID[cat]?.field;
      return [questionKey(SELFID_ITEM[cat]), ...(field ? [`profile:${field}`] : [])];
    }
    if (e.source === "fact" && e.profileField) return [`profile:${e.profileField}`];
    if (e.source === "statement" && e.statement) return [`statement:${e.statement}`];
    return [];
  };
  const shownKeys = new Set<string>();
  for (const e of entries) if (!e.cut) for (const k of coveredBy(e)) shownKeys.add(k);
  const cutKeys = new Set(q.groups.filter((g) => g.cut && !shownKeys.has(g.key)).map((g) => g.key));
  let unlockedByShown = 0;
  let partlyResolvedByShown = 0;
  let waitingOnCut = 0;
  let otherBlockers = 0;
  for (const b of q.blocking) {
    const shown = b.keys.filter((k) => shownKeys.has(k)).length;
    if (shown === b.keys.length && !b.account) unlockedByShown++;
    else if (shown > 0) partlyResolvedByShown++;
    else if (!b.account && b.keys.every((k) => cutKeys.has(k))) waitingOnCut++;
    else otherBlockers++;
  }
  for (const e of entries) {
    const keys = new Set(coveredBy(e));
    if (!keys.size) continue;
    e.frees = q.blocking.filter((b) => !b.account && b.keys.every((k) => keys.has(k))).length;
  }

  entries.sort(
    (a, b) =>
      TIER[a.source] - TIER[b.source] ||
      (a.source === "fact" ? factRank(a) - factRank(b) : 0) ||
      (a.source === "statement"
        ? STATEMENT_ORDER.indexOf(a.statement ?? "") - STATEMENT_ORDER.indexOf(b.statement ?? "")
        : 0) ||
      b.frees - a.frees ||
      b.blocks - a.blocks ||
      b.uses - a.uses ||
      a.question.localeCompare(b.question),
  );

  const unverified = FACT_ORDER.filter((f) => facts[f] === "unverified");
  return {
    entries,
    waitingPostings: q.waitingPostings,
    unlockedByShown,
    partlyResolvedByShown,
    waitingOnCut,
    otherBlockers,
    answeredStillWaiting: q.answeredStillWaiting,
    requiredToUnblock: q.groups.filter((g) => !g.onFile).length,
    facts,
    counts,
    unverifiedFacts: {
      asserting: unverified.filter((f) => FACTS[f]?.asserts),
      declining: unverified.filter((f) => !FACTS[f]?.asserts),
    },
    answersOnUnverifiedFacts: [...restingOn.values()].reduce((t, n) => t + n, 0),
    plan: {
      blocking: q.blocking.map((b) => ({ keys: [...b.keys], account: Boolean(b.account) })),
      covers: entries.map((e) => ({
        key: e.key,
        keys: coveredBy(e),
        source: e.source,
        reason: e.reason,
        sensitive: Boolean(e.sensitive),
        cut: Boolean(e.cut),
      })),
    },
  };
}

/** An item as the panel shows it: what saving needs stays on the server. */
export const publicItem = ({
  group: _g,
  rowIds: _r,
  knowledge: _k,
  ...item
}: ReviewEntry): ReviewItem => item;

/**
 * The value an item is saved with, or why it cannot be: what is on file,
 * kept exactly as it is; else an answer of the item's kind (questionnaire.ts
 * cleanAnswer).
 */
/**
 * A fact or a statement the person already answered, as the item it was when it waited, so a mis-click on the page it
 * was answered on can be corrected (owner's decision of 5 Dec 2026: a confirm card stays after a click, and the other
 * answer can be chosen). Only the facts the review saves (FACTS) and the statements it asks; null for anything else.
 * Pure.
 */
export function correctionEntry(
  key: string,
  profile: Record<string, unknown> | null,
): ReviewEntry | null {
  const [kind, id = ""] = String(key ?? "").split(":");
  const base = {
    key,
    conflicting: false,
    blocks: 0,
    frees: 0,
    uses: 0,
    employer: null,
    cut: false,
    wordings: 1,
    group: null,
    knowledge: null,
    rowIds: [] as string[],
  };
  if (kind === "fact" && FACTS[id]) {
    const spec = FACTS[id];
    return {
      ...base,
      source: "fact",
      reason: "default_fact",
      provenance: "unverified",
      question: spec.label,
      onFile: String(profile?.[id] ?? "").trim() || null,
      kind: spec.kind,
      options: spec.options,
      sensitive: spec.sensitive,
      skippable: spec.sensitive,
      saveTo: "profile",
      profileField: id,
      statement: null,
    };
  }
  const label = STATEMENT_LABELS[id] ?? MORE_STATEMENT_LABELS[id];
  if (kind === "statement" && label) {
    return {
      ...base,
      source: "statement",
      reason: "statement",
      provenance: "missing",
      question: label,
      onFile: null,
      kind: "yesno",
      options: ["Yes", "No"],
      sensitive: id === "other_citizenship",
      skippable: false,
      saveTo: "statement",
      profileField: null,
      statement: id,
    };
  }
  return null;
}

export function reviewValue(
  item: Pick<ReviewItem, "kind" | "options" | "onFile">,
  raw: unknown,
): { ok: true; value: string; same: boolean } | { ok: false; message: string } {
  const v = String(raw ?? "").trim();
  if (item.onFile !== null && v === item.onFile)
    return { ok: true, value: item.onFile, same: true };
  const c = cleanAnswer(item.kind, item.options, v);
  if (!c.ok) return c;
  return { ok: true, value: c.value, same: item.onFile !== null && c.value === item.onFile };
}

/**
 * The facts not yet the person's own (unverified or missing), exactly as buildReview classes them: the facts depend
 * on the profile and the marks only, so onboarding reads these two and not the whole review (jobs, answers,
 * employers, the questionnaire), which it was reading on every Continue. Pure.
 */
export function openFactNames(
  profile: Record<string, unknown> | null,
  marks: Mark[],
  now: Date = new Date(),
): string[] {
  const out: string[] = [];
  for (const f of [...FACT_ORDER, ...OWN_FACTS]) {
    const cls = factClass(f, profile, marks, now).cls;
    if (cls === "unverified" || cls === "missing") out.push(f);
  }
  return out;
}
