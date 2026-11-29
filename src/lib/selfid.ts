// ============================================================================
// selfid.ts: the panel's side of the person's standing choice for voluntary
// self-identification (the engine's selfid.mjs): gender, race or ethnicity,
// veteran status, disability, sexual orientation.
//
// Once, per category, in the onboarding review, the person chooses one of
// three things, or skips the item:
//   their own self-identification  used where a form offers it;
//   "Decline to answer for me, every time"  the form's own way of declining
//                                  is chosen, as their standing choice;
//   "Ask me each time"             an application that asks waits for them.
// With no choice made nothing is said for them: a question that may be left
// empty is left empty, and a form that will not go without a selection
// waits for their choice. A profile column still at its default that nobody
// confirmed is no choice. Nothing is ever inferred.
//
// Kept in the review's own record (review_marks, item "selfid:<category>",
// value "decline", "ask" or "own:<their words>") and, for the four
// categories the profile has a column for, that column. Word for word the
// engine's selfid.mjs, held to one list of examples
// (loadtest/selfid-keys.json) by unit.mjs and selfid.test.ts. Pure.
// ============================================================================

import { questionKey } from "./questionnaire.ts";

export const SELFID_CATEGORIES = [
  "gender",
  "race",
  "veteran",
  "disability",
  "orientation",
] as const;
export type SelfIdCategory = (typeof SELFID_CATEGORIES)[number];

/** What the review offers besides the person's own words, and what each is saved as. */
export const SELFID_DECLINE = "Decline to answer for me, every time";
export const SELFID_ASK = "Ask me each time";

export type SelfIdSpec = {
  label: string;
  /** The profile column that holds a self-identification; null for none. */
  field: string | null;
  /** That column's default (supabase/baseline/schema.json). */
  default: string | null;
  /** The words a declined answer is held in. */
  declined: string;
  /** The self-identifications the review offers (the Settings page's). */
  choices: string[];
};

export const SELFID: Record<SelfIdCategory, SelfIdSpec> = {
  gender: {
    label: "Gender",
    field: "gender",
    default: "Decline to self-identify",
    declined: "Decline to self-identify",
    choices: ["Male", "Female", "Non-binary"],
  },
  race: {
    label: "Race / ethnicity",
    field: "race_ethnicity",
    default: "Decline to self-identify",
    declined: "Decline to self-identify",
    choices: [
      "American Indian or Alaska Native",
      "Asian",
      "Black or African American",
      "Hispanic or Latino",
      "Native Hawaiian or Other Pacific Islander",
      "White",
      "Two or More Races",
    ],
  },
  veteran: {
    label: "Veteran status",
    field: "veteran_status",
    default: "I am not a protected veteran",
    declined: "I do not wish to answer",
    choices: ["I am not a protected veteran", "I am a protected veteran"],
  },
  disability: {
    label: "Disability status",
    field: "disability_status",
    default: "I do not wish to answer",
    declined: "I do not want to answer",
    choices: [
      "No, I do not have a disability and have not had one in the past",
      "Yes, I have a disability, or have had one in the past",
    ],
  },
  orientation: {
    label: "Sexual orientation",
    field: null,
    default: null,
    declined: "Decline to self-identify",
    choices: ["Heterosexual or straight", "Gay or lesbian", "Bisexual"],
  },
};

/** The review's item for a category, as a parked posting's note names it. */
export const SELFID_ITEM: Record<SelfIdCategory, string> = {
  gender: "About you: your standing choice for voluntary gender questions",
  race: "About you: your standing choice for voluntary race and ethnicity questions",
  veteran: "About you: your standing choice for voluntary veteran questions",
  disability: "About you: your standing choice for voluntary disability questions",
  orientation: "About you: your standing choice for voluntary sexual orientation questions",
};
const ITEM_CATEGORY: Record<string, SelfIdCategory> = Object.fromEntries(
  SELFID_CATEGORIES.map((c) => [questionKey(SELFID_ITEM[c]), c]),
);
/** The category a note's item is the review's item for, or null. */
export const selfIdItemCategory = (item: unknown): SelfIdCategory | null =>
  ITEM_CATEGORY[questionKey(item)] ?? null;

/** The question the review asks for a category. */
export const selfIdQuestion = (c: SelfIdCategory): string =>
  `${SELFID[c].label}: how should voluntary questions about this be answered on your applications?`;

const DECLINES =
  /prefer not|decline|declined|don'?t wish|do not wish|dont wish|choose not|not to (answer|say|disclose|self[- ]?identify|identify|specify)|rather not|wish not to|not (to )?disclose|(do not|don'?t|dont) want to answer|not specified|undisclosed|no answer/i;
/** Whether words are a way of declining to say. */
export const declines = (v: unknown): boolean => DECLINES.test(String(v ?? ""));

export type SelfIdMark = { item: string; state: string; value: string | null };
export type SelfIdPref = { choice: "own" | "decline" | "ask" | null; value: string | null };

/** The person's standing choice per category, from their profile row and the review's record. As selfid.mjs selfIdPrefs. */
export function selfIdPrefs(
  profile: Record<string, unknown> | null,
  marks: SelfIdMark[],
): Record<SelfIdCategory, SelfIdPref> {
  const out = {} as Record<SelfIdCategory, SelfIdPref>;
  const p = profile ?? {};
  for (const cat of SELFID_CATEGORIES) {
    const spec = SELFID[cat];
    const mark = marks.find((m) => m?.item === `selfid:${cat}` && m?.state === "confirmed");
    const said = String(mark?.value ?? "").trim();
    if (said === "ask") {
      out[cat] = { choice: "ask", value: null };
      continue;
    }
    if (said === "decline") {
      out[cat] = { choice: "decline", value: spec.declined };
      continue;
    }
    if (/^own:/.test(said) && said.slice(4).trim()) {
      out[cat] = { choice: "own", value: said.slice(4).trim() };
      continue;
    }
    // The profile's own column, where the person put it there themselves.
    const v = spec.field ? String(p[spec.field] ?? "").trim() : "";
    if (v) {
      const confirmed = marks.some(
        (m) =>
          m?.item === `fact:${spec.field}` &&
          m?.state === "confirmed" &&
          String(m.value ?? "").trim() === v,
      );
      if (v !== spec.default || confirmed) {
        out[cat] = declines(v) ? { choice: "decline", value: v } : { choice: "own", value: v };
        continue;
      }
    }
    out[cat] = { choice: null, value: null };
  }
  return out;
}

/**
 * What the review saves for a choice made there: the value of the review's
 * record ("decline", "ask", "own:<words>") and the profile column to write
 * with it (null for none); null where the answer is none of the category's
 * choices. As selfid.mjs selfIdSave.
 */
export function selfIdSave(
  category: SelfIdCategory,
  answer: unknown,
): { mark: string; profile: Record<string, string> | null } | null {
  const spec = SELFID[category];
  const v = String(answer ?? "").trim();
  if (!spec || !v) return null;
  if (v === SELFID_ASK) return { mark: "ask", profile: null };
  if (v === SELFID_DECLINE)
    return { mark: "decline", profile: spec.field ? { [spec.field]: spec.declined } : null };
  const hit = spec.choices.find((c) => c.toLowerCase() === v.toLowerCase());
  if (!hit) return null;
  return { mark: `own:${hit}`, profile: spec.field ? { [spec.field]: hit } : null };
}
