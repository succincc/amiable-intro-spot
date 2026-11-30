/**
 * The questions a stopped application's note names, when the screen it
 * stopped on was both refused by the portal and left with required items
 * empty.
 *
 * 30 Nov, 20:59 round (run 46511981184): a Workday screen was refused over
 * a sponsorship question (a held fact: the person's) and two availability
 * groups. The note named only the two groups the empty-field scan saw, so
 * the review counted the posting as freed by an availability answer alone,
 * and the answers path (answerpath.mjs answerableNow) would have sent it
 * back to the queue on that answer, to stop again on the sponsorship
 * question and spend one of its three attempts.
 *
 * Here: the portal's own refusal of the screen the form stopped on, those of
 * its items that are questions nothing on file answers (formkit.mjs
 * unanswered), each said once, ahead of the empty items the scan found.
 * Nothing is answered by this; it only says what the posting waits on.
 * Pure, so unit.mjs checks it.
 */
import { refusalNames, unanswered } from "./formkit.mjs";

const words = (t) => String(t ?? "").toLowerCase().replace(/^\s*error\s*[-:]\s*/i, "").replace(/\[[^\]]*\]/g, " ").replace(/[^a-z0-9 ]+/g, " ").replace(/\s+/g, " ").trim();

/** A refused item's question, without the portal's "The field … is required" sentence after it. Pure. */
export function refusedQuestion(name) {
  const t = String(name ?? "").replace(/\s+/g, " ").trim();
  // Workday: "Will you now…? The field Will you now… is required and must have a value." (often cut short).
  return t.replace(/([?.:])\s+The field\b[\s\S]*$/, "$1").replace(/[;|[\]]/g, ",").trim();
}

/** Whether two items are the same question: one's words begin the other's, or both begin alike. Pure. */
export function sameItem(a, b) {
  const x = words(a);
  const y = words(b);
  if (x.length < 6 || y.length < 6) return false;
  return x.startsWith(y) || y.startsWith(x) || (x.length >= 30 && y.length >= 30 && x.slice(0, 30) === y.slice(0, 30));
}

/**
 * The items a stop note names, in order: the refused screen's own
 * unanswered questions the empty-field scan did not list, then the empty
 * items. `missing`: what the scan found empty; `refused`: what the portal
 * named when it refused the screen the form stopped on (apply.mjs, raw);
 * `open`: the questions nothing on file answered in this application. Pure.
 */
export function stopItems(missing = [], refused = [], open = []) {
  const have = [...(missing ?? [])].map(String);
  const names = unanswered(refusalNames(refused ?? []), open ?? []).map(refusedQuestion).filter((n) => n.length >= 6);
  const add = [];
  for (const n of names) if (!have.some((m) => sameItem(m, n)) && !add.some((m) => sameItem(m, n))) add.push(n);
  return [...add, ...have];
}
