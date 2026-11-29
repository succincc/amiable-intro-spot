// ============================================================================
// pastaudit.ts: the person's private list of applications already sent that
// may have rested on something they never said (migration 20261129172000,
// past_application_audit), in words they can read. Pure: nothing here reads
// or writes; pastaudit.server.ts does, with the person's own session.
//
// Each row is one sent application (or one whose sending is uncertain), what
// it may have rested on (basis), and how strongly that is known:
//   linked    an answer the person never gave names this application's
//             employer, or was used on a form as this one was sent;
//   possible  a default fact still at its default and not confirmed when it
//             was sent: on its form if its form asked, which is not recorded.
// Nothing here resends, amends or withdraws an application.
// ============================================================================

export type AuditAnswer = {
  question: string;
  answer: string;
  provenance: string;
  usedAt: string | null;
  kind: string;
};

export type AuditRow = {
  job_id: string;
  company: string | null;
  title: string | null;
  sent_at: string | null;
  sent_state: "sent" | "uncertain" | string;
  evidence: "linked" | "possible" | string;
  basis: string[];
  facts: string[];
  answers: AuditAnswer[];
  reviewed_at: string | null;
};

export type AuditItem = AuditRow & {
  /** One line per thing it may have rested on, in plain words. */
  reasons: string[];
};

export type AuditCounts = {
  sent: number;
  rows: number;
  linked: number;
  possible: number;
  reviewed: number;
  byBasis: Record<string, number>;
};

const FACT_WORDS: Record<string, string> = {
  work_authorized:
    'that you are authorized to work in the United States (the profile\'s default "Yes")',
  needs_sponsorship: 'that you need no visa sponsorship (the default "No")',
  over_18: 'that you are 18 or older (the default "Yes")',
  can_background_check: 'that you can pass a background check (the default "Yes")',
  veteran_status: "that you are not a protected veteran (the default)",
  willing_to_relocate: 'that you will not relocate (the default "No")',
  earliest_start: "that you can start immediately (the default)",
  country: "that you live in the United States (the default)",
};

const RULE_WORDS: Record<string, string> = {
  terminated: "that you have never been terminated or asked to resign",
  restrictive_agreement: "that no non-compete or other agreement restricts you",
  debarment: "that you have never been debarred, excluded or sanctioned",
  resume_complete: "that you have never worked for this employer",
  person_topic: "about relatives, your household or a conflict of interest at this employer",
};

/** One thing an application may have rested on, as the person reads it. */
export function describeBasis(b: string): string {
  const [kind, what = ""] = b.split(":");
  if (kind === "default_fact")
    return `It may have said ${FACT_WORDS[what] ?? `your ${what.replace(/_/g, " ")} (the profile's default)`}, which you had not confirmed when it was sent.`;
  if (kind === "removed_rule")
    return `It may have answered "No" ${RULE_WORDS[what] ?? "to a question only you can answer"}: the applier assumed that for everybody until 29 Nov.`;
  if (kind === "assumed_answer")
    return "It used an answer the applier or the writing model made up, which you never confirmed.";
  if (kind === "legacy_answer")
    return "It used a saved answer from before the record said who gave it, which you never confirmed.";
  return "It may have used something you never said.";
}

/** The rows as the panel shows them: linked before possible, not yet looked at before looked at, newest first. */
export function auditItems(rows: AuditRow[]): AuditItem[] {
  return rows
    .map((r) => ({
      ...r,
      basis: Array.isArray(r.basis) ? r.basis : [],
      facts: Array.isArray(r.facts) ? r.facts : [],
      answers: Array.isArray(r.answers) ? r.answers : [],
      reasons: (Array.isArray(r.basis) ? r.basis : []).map(describeBasis),
    }))
    .sort(
      (a, b) =>
        Number(a.reviewed_at !== null) - Number(b.reviewed_at !== null) ||
        Number(a.evidence !== "linked") - Number(b.evidence !== "linked") ||
        String(b.sent_at ?? "").localeCompare(String(a.sent_at ?? "")),
    );
}
