// The panel's copy of provenance.mjs (held to it by unit.mjs): who said each
// sensitive fact on a person's profile, "user_entered", "user_confirmed" or
// "unknown", from evidence only (the owner's decision 4b of 1 Dec 2026). See
// provenance.mjs for the rule. Pure.

export type Provenance = "user_entered" | "user_confirmed" | "unknown";
type Mark = { item?: string | null; state?: string | null; value?: string | null };
type Answer = { question?: string | null; q_key?: string | null; answer?: string | null; provenance?: string | null };

export const SENSITIVE_FACTS: Record<string, { formerDefault: string | null; category: string | null }> = {
  work_authorized: { formerDefault: "Yes", category: null },
  needs_sponsorship: { formerDefault: "No", category: null },
  citizenship: { formerDefault: null, category: null },
  veteran_status: { formerDefault: "I am not a protected veteran", category: "veteran" },
  disability_status: { formerDefault: "I do not wish to answer", category: "disability" },
  gender: { formerDefault: "Decline to self-identify", category: "gender" },
  race_ethnicity: { formerDefault: "Decline to self-identify", category: "race" },
  hispanic_latino: { formerDefault: null, category: null },
};

const text = (v: unknown) => (v === null || v === undefined ? "" : String(v).trim());

export function factProvenance(
  field: string,
  profile: Record<string, unknown> | null | undefined,
  marks: Mark[] = [],
  answers: Answer[] = [],
  fieldOf: (question: string) => string | null = () => null,
): Provenance {
  const spec = SENSITIVE_FACTS[field];
  const v = text(profile?.[field]);
  if (!v) return "unknown";
  const confirmed = (marks ?? []).some(
    (m) =>
      m?.state === "confirmed" &&
      ((m?.item === `fact:${field}` && text(m?.value) === v) || (spec?.category && m?.item === `selfid:${spec.category}`)),
  );
  if (confirmed) return "user_confirmed";
  const answered = (answers ?? []).some(
    (a) => a?.provenance === "person" && text(a?.answer) === v && fieldOf(String(a?.question || a?.q_key || "")) === field,
  );
  if (answered) return "user_entered";
  if (!spec || spec.formerDefault === null || v !== spec.formerDefault) return "user_entered";
  return "unknown";
}

export function provenanceOf(
  profile: Record<string, unknown> | null | undefined,
  marks: Mark[] = [],
  answers: Answer[] = [],
  fieldOf: (question: string) => string | null = () => null,
): Record<string, Provenance> {
  return Object.fromEntries(Object.keys(SENSITIVE_FACTS).map((f) => [f, factProvenance(f, profile, marks, answers, fieldOf)]));
}

export function confirmedFact(
  field: string,
  profile: Record<string, unknown> | null | undefined,
  marks: Mark[] = [],
  answers: Answer[] = [],
  fieldOf: (question: string) => string | null = () => null,
): string | null {
  return factProvenance(field, profile, marks, answers, fieldOf) === "unknown" ? null : text(profile?.[field]);
}
