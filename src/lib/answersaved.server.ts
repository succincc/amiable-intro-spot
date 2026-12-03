// ============================================================================
// answersaved.server.ts: the one place a saved answer asks for the person's
// affected applications to be reconsidered (asr/life seam for agent REC).
//
// Called by oneclick.server.ts after every write it makes, with the person's
// own session (never another person's: the session is the signed-in person's,
// own_rows). Today the database already sends back every posting that waited
// on the answer (triggers trg_questionnaire_answer_saved,
// trg_questionnaire_profile_saved, trg_review_marks_confirmed ->
// questionnaire_reconsider), and the save itself counts them; this hook adds
// nothing to that count and changes nothing. The reconsider logic (which
// queued or held postings used the previous value and must be looked at again)
// is wired HERE, in this file's body, by REC; its signature is the contract.
// It must never resend an uncertain or confirmed submission: reconsiderPosting
// (reconsider.server.ts) decides that, per posting.
// ============================================================================

export type AnswerSaved = {
  /** The key the panel saved (oneclick.ts parseKey). */
  key: string;
  /** Where it went: a profile fact, a statement, answer rows, or an item of the review. */
  target: "fact" | "statement" | "answer" | "waiting";
  /** The profile field, statement or q_key, where there is one. */
  name: string | null;
  /** The person's previous value (null where there was none of theirs) and the new one. */
  previous: string | null;
  value: string;
  /** Postings the save itself already sent back (counted from the rows). */
  reconsidered: number;
};

export type AnswerSavedDb = {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  from: (t: string) => any;
};

/** Returns how many postings were reconsidered in all (at least what the save sent back). */
export async function reconsiderAfterSave(
  _db: AnswerSavedDb,
  saved: AnswerSaved,
): Promise<{ reconsidered: number }> {
  return { reconsidered: saved.reconsidered };
}
