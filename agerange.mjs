/**
 * agerange.mjs: "Which age group are you in?" from the date of birth on file (Question Zero 2.0, age family).
 *
 * The owner's standing rule: a date of birth, or its day, month or year, is NEVER typed into an employer's form. It is
 * used only to derive yes/no answers to age thresholds (eligibility.mjs) and, here, the ONE line of a form's own list
 * of age ranges that holds the person's age ("18-24", "25 to 34", "65+", "55 and over", "Under 18"). A list where no
 * line or more than one line holds it, a free box, or no date of birth: null (the person's). Pure.
 */
import { ageFrom } from "./eligibility.mjs";

const DECLINE = /\b(prefer not|decline|do not wish|don'?t wish|rather not|not to (say|answer|disclose))\b/i;

/** The ages a line covers, [low, high], or null where it names no range. */
export function rangeOfLine(line) {
  const t = String(line ?? "").toLowerCase().replace(/\s+/g, " ");
  if (DECLINE.test(t)) return null;
  let m = t.match(/\b(\d{1,3})\s*(?:-|–|—|to|through)\s*(\d{1,3})\b/);
  if (m) { const a = Number(m[1]); const b = Number(m[2]); return a <= b && b < 130 ? [a, b] : null; }
  m = t.match(/\b(\d{1,3})\s*(?:\+|(?:years? )?(?:and|or) (?:over|older|above|up))/);
  if (m) return [Number(m[1]), 130];
  m = t.match(/\b(?:under|less than|younger than|below)\s*(\d{1,3})\b/);
  if (m) return [0, Number(m[1]) - 1];
  m = t.match(/\b(?:over|older than|above)\s*(\d{1,3})\b/);
  if (m) return [Number(m[1]) + 1, 130];
  return null;
}

/** The one line of `lines` that holds the age from `dob` on `now`, or null. */
export function ageRangePick(lines = [], dob = null, now = new Date()) {
  const age = ageFrom(dob, now);
  if (age === null || !Array.isArray(lines) || !lines.length) return null;
  const hits = lines.filter((l) => { const r = rangeOfLine(l); return r && age >= r[0] && age <= r[1]; });
  return hits.length === 1 ? hits[0] : null;
}
