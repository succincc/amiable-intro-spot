// What a candidate's own record settles about eligibility, by rule and never
// by guess: an age question at any threshold ("at least 21", "16 or older",
// "under 18?") answered from the date of birth on file, or from the saved
// over-18 answer where that alone settles it. Pure functions, no model.
//
// Nothing here invents a fact: with no date of birth and no answer that
// settles the question, the answer is null and the question goes to the
// person, as before.

/** Age in whole years on `now` from a date of birth as typed (YYYY-MM-DD, MM/DD/YYYY, M-D-YYYY); null when unreadable. */
export function ageFrom(dob, now = new Date()) {
  const m = String(dob ?? "").trim().match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$|^(\d{4})-(\d{1,2})-(\d{1,2})$/);
  if (!m) return null;
  const [y, mo, d] = m[3] ? [Number(m[3]), Number(m[1]), Number(m[2])] : [Number(m[4]), Number(m[5]), Number(m[6])];
  if (y < 1900 || mo < 1 || mo > 12 || d < 1 || d > 31) return null;
  const born = new Date(Date.UTC(y, mo - 1, d));
  if (born.getUTCMonth() !== mo - 1 || born.getTime() > now.getTime()) return null;
  let age = now.getUTCFullYear() - y;
  if (now.getUTCMonth() + 1 < mo || (now.getUTCMonth() + 1 === mo && now.getUTCDate() < d)) age--;
  return age;
}

const WORDS = { fourteen: 14, fifteen: 15, sixteen: 16, seventeen: 17, eighteen: 18, nineteen: 19, twenty: 20, "twenty-one": 21, "twenty one": 21 };

/**
 * The age an eligibility question asks about, and which way round: { n,
 * under } where under means the question asks whether the person is BELOW n
 * ("Are you under 18?"). Null when the label is not an age question:
 * "at least 2 years of experience" is not one, nor is a range of ages to
 * pick from.
 */
export function ageThreshold(label) {
  let t = String(label ?? "").toLowerCase().replace(/\s+/g, " ");
  for (const [w, n] of Object.entries(WORDS)) t = t.replace(new RegExp(`\\b${w}\\b`, "g"), String(n));
  if (/experience|worked|employment history|in business|in the industry|in this role|of service/.test(t)) return null;
  // A number of something else is not an age: "at least 20 hours per week",
  // "lift 25 pounds", "within 15 miles" (copied in questionnaire.ts and the
  // database's question_age).
  t = t.replace(/\b(1[4-9]|2[0-5]) ?(hours?|hrs|miles?|pounds?|lbs?|kg|kilos?|days?|weeks?|months?|minutes?|mins?|credits?|units?|percent|dollars?|feet|ft|people|employees|shifts?|per)\b/g, " ");
  const N = "(1[4-9]|2[0-5])";
  const under = t.match(new RegExp(`\\b(?:under|younger than|below|less than)(?: the age of)? ${N}\\b`));
  if (under) return { n: Number(under[1]), under: true };
  const pats = [
    new RegExp(`\\b(?:at least|over|older than|minimum age(?: of)?|minimum of|age of|aged) ${N}\\b`),
    new RegExp(`\\b${N}(?: years?)?(?: old| of age)? (?:or|and) (?:older|over|above|up)\\b`),
    new RegExp(`\\b${N} ?\\+`),
    new RegExp(`\\b${N} years? (?:old|of age)\\b`),
  ];
  for (const p of pats) {
    const m = t.match(p);
    if (m) return { n: Number(m[1]), under: false };
  }
  return null;
}

const yes = (v) => /^(y|true)/i.test(String(v ?? "").trim());
const no = (v) => /^(n|false)/i.test(String(v ?? "").trim());

/**
 * "Yes" / "No" to an age question from the record, or null when the record
 * does not settle it. The date of birth settles every threshold; without
 * one, a saved over-18 yes settles only thresholds of 18 or below, and a
 * saved over-18 no settles only thresholds of 18 or above.
 */
export function ageAnswer(label, p, now = new Date()) {
  const q = ageThreshold(label);
  if (!q) return null;
  const age = ageFrom(p?.date_of_birth, now);
  let atLeast = null;
  if (age !== null) atLeast = age >= q.n;
  else if (yes(p?.over_18) && q.n <= 18) atLeast = true;
  else if (no(p?.over_18) && q.n >= 18) atLeast = false;
  if (atLeast === null) return null;
  return (q.under ? !atLeast : atLeast) ? "Yes" : "No";
}
