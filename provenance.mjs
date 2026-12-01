// Who said each sensitive fact on a person's profile (the owner's decision 4b
// of 1 Dec 2026): "user_entered", "user_confirmed" or "unknown". Read from
// evidence only, the same evidence migration 20261203120500 keeps by:
//
//   user_confirmed  the review's record of the person confirming it at this
//                   value (review_marks "fact:<column>" confirmed; written by
//                   the review, the START questions and, whenever the person
//                   changes one in Settings, the profile's own trigger), or,
//                   for self-identification, a standing choice made for the
//                   category (review_marks "selfid:<category>")
//   user_entered    a value the person put there themselves: their own answer
//                   at this value to a question of that column, or any value
//                   other than the column's former default (only the
//                   person's pages write these columns), or any value of a
//                   column that never had a default (citizenship)
//   unknown         nothing on file, or the former default with none of the
//                   above (a database before 20261203120500): ask the person
//
// Nothing inferred or written by a model is ever user_confirmed: a mark is
// only the person's act. Work authorization never establishes citizenship,
// and a citizenship never establishes work authorization: each is its own.
// Pure. src/lib/provenance.ts is the panel's copy, held to this by unit.mjs.

/** The sensitive facts, each with its column's former default (null: it never had one). */
export const SENSITIVE_FACTS = {
  work_authorized: { formerDefault: "Yes", category: null },
  needs_sponsorship: { formerDefault: "No", category: null },
  citizenship: { formerDefault: null, category: null },
  veteran_status: { formerDefault: "I am not a protected veteran", category: "veteran" },
  disability_status: { formerDefault: "I do not wish to answer", category: "disability" },
  gender: { formerDefault: "Decline to self-identify", category: "gender" },
  race_ethnicity: { formerDefault: "Decline to self-identify", category: "race" },
  hispanic_latino: { formerDefault: null, category: null },
};

const text = (v) => (v === null || v === undefined ? "" : String(v).trim());

/**
 * The provenance of one sensitive fact. `fieldOf(question)` maps a question to
 * the column it asks (null for none); the engine passes factgate.mjs
 * factOfQuestion, which never maps another country's question to the U.S. facts.
 */
export function factProvenance(field, profile, marks = [], answers = [], fieldOf = () => null) {
  const spec = SENSITIVE_FACTS[field];
  const v = text(profile?.[field]);
  if (!v) return "unknown";
  const confirmed = (marks ?? []).some((m) => m?.state === "confirmed" && ((m?.item === `fact:${field}` && text(m?.value) === v) || (spec?.category && m?.item === `selfid:${spec.category}`)));
  if (confirmed) return "user_confirmed";
  const answered = (answers ?? []).some((a) => a?.provenance === "person" && text(a?.answer) === v && fieldOf(String(a?.question || a?.q_key || "")) === field);
  if (answered) return "user_entered";
  if (!spec || spec.formerDefault === null || v !== spec.formerDefault) return "user_entered";
  return "unknown";
}

/** Every sensitive fact's provenance: { field: provenance }. */
export function provenanceOf(profile, marks = [], answers = [], fieldOf = () => null) {
  return Object.fromEntries(Object.keys(SENSITIVE_FACTS).map((f) => [f, factProvenance(f, profile, marks, answers, fieldOf)]));
}

/** The value of a sensitive fact where the person said it, else null (ask them). */
export function confirmedFact(field, profile, marks = [], answers = [], fieldOf = () => null) {
  return factProvenance(field, profile, marks, answers, fieldOf) === "unknown" ? null : text(profile?.[field]);
}
