/**
 * recordanswers.mjs: which of the person's confirmed answers every pathway may use (Operation Assurance, agent REC3;
 * owner's P0 of 3 Dec 2026, item 3: one authoritative candidate record).
 *
 * The applier's round has always left out two kinds of confirmed answer (apply.mjs, the round's read of `answers`):
 *   - an answer this program once assumed (generated, not said by the person) to a question only the person answers
 *     (screening.mjs personOnly: another country's work rights, two questions in one, a personal fact);
 *   - an answer not said by the person to a question only they answer: a statement's wording, a person-only topic
 *     (relatives, a conflict of interest, an earlier application or interview), or one of the default facts held
 *     for their confirmation (factgate.mjs).
 * The pass and the button (resolveall.mjs readRecord) used every confirmed answer. Both now read through here, so
 * what the pass settles and releases is what the round itself would answer. Pure.
 */
import { personOnly, machineAssumed } from "./screening.mjs";
import { statementFor, factOfQuestion, PERSON_TOPIC } from "./factgate.mjs";
import { questionKey } from "./normalize.mjs";

/** Whether an answer was said by the person: its provenance, or (older rows) the review's own "About you:" wording. */
const saidByPerson = (a, q) => a?.provenance === "person" || (a?.provenance == null && /^about you:/i.test(q.trim()));

/** Whether a confirmed answer is not the person's to a question only they answer (apply.mjs notTheirsNow, word for word). */
export function notTheirs(a, held = []) {
  const q = String(a?.question || a?.q_key || "");
  if (!q) return false;
  if (saidByPerson(a, q)) return false;
  if (statementFor(q) || PERSON_TOPIC.test(questionKey(q))) return true;
  const f = factOfQuestion(q);
  return Boolean(f && held.includes(f));
}

/** The confirmed answers every pathway may use: confirmed, not blank, and neither kind left out above. */
export function usableAnswers(rows = [], held = []) {
  return (rows ?? [])
    .filter((a) => a?.confirmed === true && String(a?.answer ?? "").trim())
    .filter((a) => !(machineAssumed(a) && personOnly(a.question || a.q_key)))
    .filter((a) => !notTheirs(a, held));
}
