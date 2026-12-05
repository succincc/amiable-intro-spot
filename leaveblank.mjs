/**
 * Owner rules (5 Dec 2026): "With questions we should skip as many as we can and the default is to leave it blank"
 * and "Only fields marked mandatory can't be skipped, but any others if bot can't answer should be skipped and not
 * require answer."
 *
 *   A question the form marks mandatory is answered from the record or, failing that, stops the application and is
 *   asked of the person once, as before.
 *   Any other question nothing on file answers is left blank: the application goes on without it and the person is
 *   never asked it (it is not put on their Answers page). Only a box the form itself shows as optional is treated so;
 *   a question whose box cannot be told apart is still asked, never dropped on a guess.
 *   An optional open-ended box (cover letter, "anything else") is written only from what the program composes itself;
 *   no free model is asked for it, so the allowance goes to what a form requires.
 *
 * Never an answer made up: a blank is no answer. APPLY_LEAVE_BLANK=false turns it off. Pure.
 */
export const LEAVE_BLANK = String(process.env.APPLY_LEAVE_BLANK ?? "true").toLowerCase() !== "false";

/** Whether a label marks its box as mandatory ("Name *", "Email (required)", "Phone* "). */
export function requiredByLabel(label) {
  const t = String(label ?? "").replace(/\s+/g, " ").trim();
  return /\*|\(\s*required\s*\)|\brequired\s*$/i.test(t) && !/\(optional\)|^optional\b|\boptional$/i.test(t);
}

const norm = (s) =>
  String(s ?? "")
    .toLowerCase()
    .replace(/\*/g, " ")
    .replace(/\(\s*(required|optional)\s*\)/g, " ")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();

/** Whether two readings name the same question: equal, or one holds the other's first words (at least 12 letters). */
export function sameQuestion(a, b) {
  const x = norm(a);
  const y = norm(b);
  if (!x || !y) return false;
  if (x === y) return true;
  const short = x.length <= y.length ? x : y;
  const long = x.length <= y.length ? y : x;
  const head = short.slice(0, 60);
  return head.length >= 12 && long.includes(head);
}

/**
 * The questions to hand to the person: every one, except those that match a box the form shows as optional and no
 * box it marks mandatory. `boxes`: [{ label, mandatory }] as read from the form.
 */
export function askOnlyMandatory(unknown = [], boxes = []) {
  const keep = [];
  const skipped = [];
  for (const u of unknown ?? []) {
    const q = typeof u === "string" ? u : u?.question;
    const hits = (boxes ?? []).filter((b) => sameQuestion(q, b.label));
    if (hits.length && !hits.some((b) => b.mandatory)) skipped.push(u);
    else keep.push(u);
  }
  return { keep, skipped };
}
