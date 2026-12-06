/**
 * Pay, as a form asks about it, against what the person said they want.
 *
 * "Is the pay rate of $18/hour acceptable to you?" was answered "Yes" for
 * everybody (docs/DEFAULTS.md: "the pay is in the posting the person's
 * search chose"). It is now decided from the person's own stated
 * preference and the pay the question or the posting states, and from
 * nothing else:
 *
 *   the least they would accept   their own answer to the one question
 *                                 asked for it (PAY_FLOOR_QUESTION), else
 *                                 the salary floor of their search
 *                                 (search_config.salary_floor, a year, where
 *                                 it is above zero);
 *   what they hope for            profile.salary_expectation (a year).
 *
 *   Yes   the whole of the stated pay is at or above the least they would
 *         accept; or, with no such floor on file, at or above what they
 *         hope for (pay they hope for is pay they accept);
 *   No    the whole of the stated pay is below the least they would accept;
 *   else  the person: a range that straddles their floor, pay nobody
 *         stated, another currency, or no preference on file (asked once,
 *         PAY_FLOOR_QUESTION, and used for every later form).
 *
 * "What is your desired salary?" is answered only from what they said they
 * hope for, in the unit the question asks (an hourly rate from a yearly
 * figure at 2,080 hours, the same sum the panel shows beside the salary
 * floor); "your minimum salary requirement" from the least they would
 * accept where that is on file, else from what they hope for. Never from a
 * posting's own range, never a guess.
 *
 * An hourly rate and a yearly salary are compared as a year of full-time
 * work (2,080 hours), as postingnorm.mjs does. Pure: nothing printed.
 */
import { compensation } from "./postingnorm.mjs";

/** The one question asked of the person for the least pay they would accept, saved as their own answer. */
export const PAY_FLOOR_QUESTION = "About you: what is the lowest yearly pay you would accept, in US dollars?";
export const PAY_FLOOR_MEANING = "pay:floor";

const HOURS = 2080;
const PAY_WORD = "(?:pay|pay rate|payrate|rate of pay|hourly rate|hourly wage|wage|wages|salary|compensation|base pay|base salary|starting (?:pay|rate|salary|wage)|rate|range|pay range|salary range)";
const OK_WORD = "(?:acceptable|agreeable|okay|ok|comfortable|satisfactory|suitable|align(?:s|ed)?|in line|within your|work(?:s)? for you|meets? your|fit(?:s)? your|consistent with your)";
const ACCEPTABLE = new RegExp(
  [
    `\\b${PAY_WORD}\\b[^?]{0,120}\\b${OK_WORD}`,
    `\\b${OK_WORD}\\b[^?]{0,80}\\b${PAY_WORD}\\b`,
    `\\b(?:are you|would you be|will you be|is the candidate) (?:willing|able|prepared|open) to (?:accept|work for|consider)\\b[^?]{0,60}(?:\\$\\s?\\d|\\b${PAY_WORD}\\b)`,
    `\\b(?:do you|would you|will you|can you) accept\\b[^?]{0,60}(?:\\$\\s?\\d|\\b${PAY_WORD}\\b)`,
    `\\$\\s?\\d[\\d,.]*[^?]{0,80}\\b(?:is|are|does|would) (?:this|that|it)\\b[^?]{0,30}\\b${OK_WORD}`,
  ].join("|"),
  "i",
);
// An acknowledgement that the pay was read, which claims nothing about wanting it.
const ACK_ONLY = /^\s*(i (understand|acknowledge|have read|am aware)|please (acknowledge|confirm) that you (have read|understand)|do you understand)\b/i;
const DESIRED = /\b(desired|expected|target|anticipated|ideal)\s+(on[- ]?target\s+)?earnings\b|\bon[- ]?target earnings\b[^?]{0,40}\b(expect\w*|desir\w*|looking for|seeking|want|target\w*)\b|\b(salary|compensation|pay|rate|wage)s?\b[^?]{0,60}\b(expect\w*|looking for|seeking|requir\w*|desir\w*|want|need|hoping|target\w*)\b|\b(what|which) (salary|compensation|pay)( range)? (are|would) you\b|\b(expect\w*|desired|required|target|anticipated|preferred|minimum|ideal)\s+(annual |base |total |yearly |monthly |hourly |starting |or )*(salary|compensation|pay|rate|wage)s?\b|\bwhat (is|are) your (salary|compensation|pay|rate|wage)\b/i;

/** Whether a question asks if stated pay suits the person, as a yes or a no. */
export function asksPayAcceptable(question) {
  const q = String(question ?? "").replace(/\s+/g, " ").trim();
  if (!q || q.length > 500 || ACK_ONLY.test(q)) return false;
  if (/^\s*(what|how much|which|when|where|why|please (state|enter|provide|list|indicate) )/i.test(q) && !/\?\s*\S[^?]{3,}\?\s*$/.test(q)) return false;
  return ACCEPTABLE.test(q);
}

/**
 * Whether a question asks for the pay the person wants, and how: { unit,
 * least } where unit is "hour", "month" or "year" (the unit it names, a
 * year where it names none) and `least` marks "your minimum". Null for
 * any other question.
 */
export function asksDesiredPay(question) {
  const q = String(question ?? "").replace(/(?<=[a-z])\s*\/\s*(?=[a-z])/gi, " or ").replace(/\s+/g, " ").trim();
  if (!q || q.length > 300 || asksPayAcceptable(q)) return null;
  if (/^\s*(are|is|do|does|did|have|has|can|could|will|would|were|was)\b/i.test(q)) return null;
  // "Desired salary currency", "pay frequency", "salary type": a word about the pay, never the figure (6 Dec 2026).
  if (/\b(currency|frequency|period|basis|type|unit|format)\b/i.test(q) && !/\b(amount|figure|how much)\b/i.test(q)) return null;
  if (!DESIRED.test(q)) return null;
  if (/\b(current|present|previous|last|most recent|former|history)\b/i.test(q)) return null; // what they earn now is another question
  const unit = /\b(hourly|per hour|an hour|\/ ?h(ou)?r\b|hour(ly)? rate)\b/i.test(q) && !/\b(annual|yearly|per year)\b/i.test(q) ? "hour" : /\bmonthly|per month\b/i.test(q) && !/\b(annual|yearly|per year)\b/i.test(q) ? "month" : "year";
  return { unit, least: /\b(minimum|least|lowest|bottom)\b/i.test(q) };
}

const whole = (v) => {
  if (v === null || v === undefined || String(v).trim() === "") return null;
  const n = Number(String(v).replace(/[$,\s]/g, ""));
  return Number.isFinite(n) && n > 0 ? n : null;
};

/**
 * What the person said about pay: { floor, hoped, floorFrom } in dollars a
 * year, each null where they said nothing. `own` is their answer to
 * PAY_FLOOR_QUESTION where they gave one. A figure under 1,000 given as a
 * yearly one is read as by the hour (nobody works a year for $25).
 */
export function payPreference({ profile = {}, search = null, own = null } = {}) {
  const year = (n) => (n === null ? null : n < 1000 ? Math.round(n * HOURS) : Math.round(n));
  const mine = year(whole(own));
  const searched = year(whole(search?.salary_floor));
  // Onboarding's "Your minimum pay" (profile.salary_min, a year): the least they would accept, where neither
  // their own answer nor their search says (5 Dec 2026: it was saved but never read here, so "What is your desired
  // salary?" stopped ~70 applications in one night for people who had given it).
  const onboarded = year(whole(profile?.salary_min));
  const hoped = year(whole(profile?.salary_expectation));
  const floor = mine ?? searched ?? onboarded;
  return { floor, hoped, floorFrom: mine !== null ? "your answer" : searched !== null ? "the salary floor of your search" : onboarded !== null ? "the minimum pay you gave" : null };
}

/** Pay as a range of dollars a year: { min, max, text } or null where it cannot be read as United States dollars. */
function yearly(pay) {
  if (!pay || pay.currency !== "USD") return null;
  if (pay.annual_min === null && pay.annual_max === null) return null;
  return { min: pay.annual_min, max: pay.annual_max, text: pay.text };
}

/** The pay a question itself states ("... $18/hour ..."), as a year's range, or null. */
export function payInQuestion(question) {
  const q = String(question ?? "");
  if (!/\$\s?\d|\busd\b/i.test(q)) return null;
  return yearly(compensation(q));
}

/**
 * The pay a posting states, as a year's range, or null: its own words
 * (salary_text) first, since they say the unit; else its two figures, read
 * as a year's where they are in the tens of thousands and as an hour's
 * where they are small (postingnorm.mjs writes a year's; other readers
 * have written what the posting wrote).
 */
export function postingPay(posting = {}) {
  const said = posting?.salary_text ? yearly(compensation(posting.salary_text)) : null;
  if (said) return said;
  const lo = whole(posting?.salary_min), hi = whole(posting?.salary_max);
  if (lo === null && hi === null) return null;
  const unit = (n) => (n === null ? null : n < 300 ? "hour" : n >= 10_000 ? "year" : "?");
  const u = unit(hi ?? lo);
  if (u === "?" || (lo !== null && hi !== null && unit(lo) !== unit(hi))) return null;
  return yearly(compensation({ min: lo, max: hi, unit: u }));
}

const money = (n) => `$${Math.round(n).toLocaleString("en-US")}`;

/** The middle of the pay a posting states, a year's dollars rounded to the thousand: { n, text } or null. Pure. */
export function postingMidpoint(posting = null) {
  const pay = posting ? postingPay(posting) : null;
  if (!pay) return null;
  const lo = pay.min ?? pay.max, hi = pay.max ?? pay.min;
  if (lo == null || hi == null) return null;
  const n = Math.round((lo + hi) / 2 / 1000) * 1000 || Math.round((lo + hi) / 2);
  return { n, text: pay.text ?? `${money(lo)} - ${money(hi)}` };
}

/**
 * "Is this pay acceptable?" from the person's stated preference:
 *   { answer: "Yes" | "No" | null, class, evidence, rule, ask }
 * `ask` (where answer is null and one answer of theirs would settle it) is
 * PAY_FLOOR_QUESTION. `offered`: the pay the question states, else the
 * posting's.
 */
export function payAcceptable(question, { profile = {}, search = null, posting = null, own = null } = {}) {
  const pref = payPreference({ profile, search, own });
  const offered = payInQuestion(question) ?? (posting ? postingPay(posting) : null);
  const ask = { meaning: PAY_FLOOR_MEANING, question: PAY_FLOOR_QUESTION, kind: "number" };
  const unknown = (rule, extra = {}) => ({ answer: null, class: "unknown", evidence: [], rule, ask, ...extra });
  if (!offered) return unknown("neither the question nor the posting states the pay", { ask: pref.floor === null && pref.hoped === null ? ask : null });
  const lo = offered.min ?? offered.max, hi = offered.max ?? offered.min;
  const said = `The pay stated: ${offered.text}`;
  if (pref.floor !== null) {
    const why = [`The least you would accept (${pref.floorFrom}): ${money(pref.floor)} a year`, said];
    if (offered.min !== null && lo >= pref.floor) return { answer: "Yes", class: "derived", evidence: why, rule: "the whole of the stated pay is at or above the least the person would accept", ask: null };
    if (offered.max !== null && hi < pref.floor) return { answer: "No", class: "derived", evidence: why, rule: "the whole of the stated pay is below the least the person would accept", ask: null };
    return unknown("the stated pay straddles the least the person would accept, or states one end only", { ask: null, evidence: why });
  }
  if (pref.hoped !== null) {
    if (offered.min !== null && lo >= pref.hoped) return { answer: "Yes", class: "derived", evidence: [`The yearly salary you hope for: ${money(pref.hoped)}`, said], rule: "the whole of the stated pay is at or above what the person hopes for", ask: null };
    return unknown("below what the person hopes for, which is not the least they would accept");
  }
  return unknown("no pay preference on file");
}

/**
 * "What is your desired salary?" from what the person said:
 *   { answer, class, evidence, rule } with answer a number as text in the
 * unit asked, or null where nothing on file says.
 */
export function payDesired(question, { profile = {}, search = null, own = null, posting = null } = {}) {
  const asked = asksDesiredPay(question);
  if (!asked) return null;
  // The owner's rule (6 Dec 2026): "always needs to be mid range of job posting". Where the posting states its pay,
  // the middle of it, in the unit asked; the member's own figure only where the posting states none.
  const mid = asked.least ? null : postingMidpoint(posting);
  if (mid) {
    const n = asked.unit === "hour" ? Math.round((mid.n / HOURS) * 100) / 100 : asked.unit === "month" ? Math.round(mid.n / 12) : mid.n;
    return { answer: String(n), class: "derived", evidence: [`The pay the posting states: ${mid.text}`], rule: "the owner's rule (6 Dec 2026): the middle of the posting's own pay range", unit: asked.unit };
  }
  const pref = payPreference({ profile, search, own });
  const from = asked.least && pref.floor !== null ? { n: pref.floor, why: `The least you would accept (${pref.floorFrom}): ${money(pref.floor)} a year`, cls: "verified" }
    : pref.hoped !== null ? { n: pref.hoped, why: `The yearly salary you hope for: ${money(pref.hoped)}`, cls: "verified" }
    // No hoped-for figure: the least they said they would accept, their own number (never a posting's range or a guess).
    : pref.floor !== null ? { n: pref.floor, why: `The least you would accept (${pref.floorFrom}): ${money(pref.floor)} a year`, cls: "derived" } : null;
  if (!from) return { answer: null, class: "unknown", evidence: [], rule: "no pay preference on file", unit: asked.unit };
  if (asked.unit === "year") return { answer: String(from.n), class: from.cls, evidence: [from.why], rule: "the pay the person stated", unit: "year" };
  const n = asked.unit === "hour" ? Math.round((from.n / HOURS) * 100) / 100 : Math.round(from.n / 12);
  return { answer: String(n), class: "derived", evidence: [from.why, asked.unit === "hour" ? "by the hour at 2,080 hours a year" : "by the month, a twelfth of a year"], rule: "the pay the person stated, in the unit asked", unit: asked.unit };
}
