/**
 * Owner rule (5 Dec 2026): "Whenever it says start date and there's no answer from users default to one month from
 * current date."
 *
 * A start-date question ("Desired start date", "When can you start?", "Earliest available start date", a notice
 * period) that the person has not answered is answered as one month from today: a date in a date box, "1 month"
 * for a notice period, the line nearest a month in a list ("Within 1 month", "2-4 weeks", "30 days"), and "Yes" to
 * "Can you start within N weeks/days/months?" where N reaches a month. The person's own start date always wins.
 * Pure.
 */

export const START_RULE_WHY = "the owner's rule (5 Dec 2026): no start date from the member, so one month from today";

/** One calendar month after `now` (the last day of the next month where it is shorter: 31 Jan to 28/29 Feb). */
export function oneMonthOut(now = new Date()) {
  const d = new Date(now.getTime());
  const day = d.getDate();
  d.setDate(1);
  d.setMonth(d.getMonth() + 1);
  const last = new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate();
  d.setDate(Math.min(day, last));
  return d;
}

const ASKS_START = /\b(start date|starting date|date (you )?(can|could) start|when (can|could|would|are) you (able to )?(start|begin|join)|earliest (start|date|available|availability)|(the )?earliest (you|that you|you would|you could|you can) (could |can |would )?(start|begin|join)|available to (start|begin)|availability (date|to (start|begin))|date available|date of availability|available start|desired start|start work(ing)? on|notice period|how (much|long)[^?]{0,30}\bnotice\b)\b/i;
const NOT_START = /\b(employment|job|position held|previous|prior|former|last|education|school|degree|graduat\w*|course|program|end date|start-date-(month|year)|company-name|title-\d)\b/i;

/** Whether a question asks when the person could start (never a past job's or school's dates). */
export function asksStart(question) {
  const q = String(question ?? "");
  return ASKS_START.test(q) && !NOT_START.test(q);
}

const pad = (n) => String(n).padStart(2, "0");
/** The date as a form's date box takes it: MM/DD/YYYY. */
export const asBoxDate = (d) => `${pad(d.getMonth() + 1)}/${pad(d.getDate())}/${d.getFullYear()}`;

/** Days a phrase names ("2 weeks", "30 days", "one month", "1-3 months" read as its longer end), or null. */
function daysIn(text) {
  const t = String(text ?? "").toLowerCase();
  const NUM = { a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, eight: 8, ten: 10, twelve: 12 };
  const m = t.match(/\b(\d{1,3}|a|an|one|two|three|four|five|six|eight|ten|twelve)(?:\s*(?:-|to|–)\s*(\d{1,3}|two|three|four|six|eight))?\s*(day|week|month)s?\b/);
  if (!m) return null;
  const n = Number(m[2] ?? m[1]) || NUM[m[2] ?? m[1]] || 0;
  return n * (m[3] === "day" ? 1 : m[3] === "week" ? 7 : 30);
}

/** The list's line nearest one month: a line naming a month (or 4 weeks, 30 days), else the shortest that reaches it. */
export function monthLine(lines = []) {
  const ls = (lines ?? []).map((l) => String(l ?? "").trim()).filter(Boolean);
  const exact = ls.find((l) => /\b(1|one|a) month\b|\b30 days\b|\b(4|four) weeks\b|\bwithin (a|one|1) month\b|\b(2|two|3|three)\s*(-|to|–)\s*(4|four) weeks\b/i.test(l));
  if (exact) return exact;
  const scored = ls.map((l) => ({ l, d: daysIn(l) })).filter((x) => x.d !== null && x.d >= 28).sort((a, b) => a.d - b.d);
  return scored[0]?.l ?? null;
}

/**
 * The answer to one start question for a person with no start date of their own, or null where the question is not
 * one or nothing in the list fits. `lines`: a list's own lines, if the question is asked as one.
 */
export function startAnswer(question, { profile = {}, lines = [], now = new Date() } = {}) {
  if (String(profile?.earliest_start ?? "").trim()) return null; // the person's own start date wins
  const q = String(question ?? "");
  const yesNo = /^\s*(are|can|could|would|will|is|do)\s+you\b/i.test(q);
  if (yesNo) {
    // "Can you start within 2 weeks?": Yes where the window reaches a month; otherwise not this rule's to say.
    if (!/\b(start|begin|join|available)\b/i.test(q)) return null;
    const d = daysIn(q);
    const yes = (lines ?? []).find((l) => /^\s*yes\b/i.test(String(l)));
    return d !== null && d >= 28 ? (lines?.length ? yes ?? null : "Yes") : null;
  }
  if (!asksStart(q)) return null;
  if (lines?.length) return monthLine(lines);
  if (/\bnotice\b/i.test(q)) return "1 month";
  return asBoxDate(oneMonthOut(now));
}
