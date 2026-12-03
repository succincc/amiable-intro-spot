/**
 * prosequestion.mjs: a question asked in words is never answered from a word it happens to hold (Assurance).
 *
 * The applier's profile-field rules read a label by its words: "state" is the person's state, "phone" or "mobile"
 * their number, "school" their school, "city", "address", "location", "name", "email" and the rest. On a field's own
 * label that is right. On a question written out in sentences it is a wrong answer: a required essay box asking
 * "This role supports several client sites across the central part of the state ... how would you plan your week
 * when two sites ask for you on the same morning?" was answered "New Jersey" and the application sent (selftest
 * "long question", on main before this). What a question asks comes before what it happens to mention.
 *
 * Here: whether a label is such a question. The rules that answer QUESTIONS by their own wording (how did you hear,
 * a start date, a salary expectation, a notice period, a signature, years of experience) are not held back by it;
 * only the rules that take one word for a profile field are (apply.mjs fieldValue `field`). Held back, the question
 * goes on to the saved answers, the answer engine and the person, as any other question does. Pure.
 */
import { questionOf } from "./formkit.mjs";

/** A question mark and at least this many words: sentences, not a field's label ("What city do you live in?" is 6). */
export const PROSE_WORDS_ASKED = 14;
/** At least this many words with no question mark: a paragraph, whatever it ends on. */
export const PROSE_WORDS_ANY = 30;

/** The words a person reads: the question once (its repeats and the widget's own words off), machine names aside. */
function humanWords(label) {
  const q = questionOf(String(label ?? ""));
  return q.split(/\s+/).filter((w) => /[a-z]/i.test(w) && !/[_[\]]|\d{3,}|^[a-z]+(?:-[a-z0-9]+){2,}$/i.test(w));
}

/** Whether the label is a question asked in words: one a profile field's name inside it must not answer. */
export function asksInWords(label) {
  const raw = String(label ?? "");
  const n = humanWords(raw).length;
  return (raw.includes("?") && n >= PROSE_WORDS_ASKED) || n >= PROSE_WORDS_ANY;
}
