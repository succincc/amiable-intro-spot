/**
 * contacts.mjs: people the person knows at an employer, by scope (Question Zero 2.0, relations family).
 *
 * The standing answer `relative_employers` (affiliations.mjs) says where relatives and household members work NOW. A
 * question about the past ("ever", "previously", "former") or about friends and contacts asks something else, and was
 * always the person's, per employer. Two more standing answers, in the same text form (a list of employers, "none" or
 * "unsure"; no migration: the existing standing_answers column), say those once:
 *   relative_former_employers   where relatives or household members WORKED, as far as the person knows
 *   contact_employers           where friends or personal or professional contacts work NOW, as far as they know
 * A scoped question is answered only from every list its scope needs:
 *   relatives, ever / previously / former      relative_employers AND relative_former_employers
 *   friends, contacts ("know anyone", "personal relationship")   contact_employers, AND relative_employers where the
 *                                               wording reaches relatives too ("friends or relatives", "know anyone")
 * "Yes" where any needed list names the employer; "No" only where every needed list says "none" for it; otherwise
 * (a list not given, "unsure", a past friendship, the employer's group with a list kept) the person's, per employer.
 * Never a government official, a board member, a business partner, a client, a vendor or a financial interest (a
 * conflict of interest: theirs). A question asking who or how (names, details) is settled only by a "No".
 * Owner's decision of 5 Dec 2026 (standing.mjs STANDING_DEFAULTS): a list the person never gave reads "unsure", so the
 * question is theirs for that employer (or the form's own "not sure" line, where the applier's rules take one); it is
 * never asked as the list itself any more. Pure.
 */
import { questionKey } from "./normalize.mjs";
import { affiliationsOf, relativeAt, AFFILIATIONS_KEY } from "./affiliations.mjs";
import { standingWithDefaults } from "./standing.mjs";

export const FORMER_KEY = "relative_former_employers";
export const CONTACTS_KEY = "contact_employers";

const RELATIVES = /\b(relatives?|family members?|immediate family|household|spouse|domestic partner|related to)\b/;
const CONTACTS = /\b(friends?|acquaintances?|know anyone|know someone|know any (current )?employees?|personal (or professional )?relationships?|close personal|professional relationships?|personal connections?)\b/;
const CONFLICT = /\b(government|official|board of directors|board member|business partners?|competitor|client|customer|vendor|supplier|financial interest|conflict)\b/;
const PAST = /\b(ever|previously|formerly|former|in the past|past|used to|been employed|were employed|was employed|has worked|have worked|had worked|retired)\b/;
const WINDOWED = /\b(in|within|during|over) the (last|past|previous) \d+ (months?|years?)\b/;
const GROUP = /\b(subsidiar\w*|affiliat\w*|parent|sister compan\w*|family of (?:companies|brands|businesses)|group compan\w*|its (?:companies|brands|divisions|entities|businesses)|related (?:companies|entities|organizations?))\b/;
const DETAILS = /\b(explain|describe|details?|name|names|list|provide|who (is|are) (they|it|that)|whom|which (one|ones|person|people)|relationship to|if so|if yes)\b/;

/**
 * The scope of a question about people at the employer: { keys (the standing lists it needs), details } or null where
 * it is not one this answers (relatives now: affiliations.mjs; a conflict; a window of time; not about this employer).
 */
export function relationScope(question, company = "") {
  const k = questionKey(question, company).replace(/\b(works?|working|employed|employees?) here\b/g, "$1 at this employer");
  if (!/\bthis employer\b/.test(k)) return null;
  if (!/^(do|does|are|is|have|has|did|were|was) (you|any|anyone|anybody|someone)\b/.test(k)) return null;
  if (CONFLICT.test(k) || WINDOWED.test(k)) return null;
  if (!/\b(works?|working|worked|employed|employee|employees)\b/.test(k) && !/\b(at|with|in) this employer\b/.test(k)) return null;
  const rel = RELATIVES.test(k);
  const con = CONTACTS.test(k);
  const past = PAST.test(k);
  if (!rel && !con) return null;
  // Relatives now: affiliations.mjs (asksRelatives), as before.
  if (rel && !con && !past) return null;
  // Friends in the past: no standing answer says it.
  if (con && past) return null;
  const keys = new Set();
  if (rel || /\b(know anyone|know someone|know any|personal (or professional )?relationships?|close personal|personal connections?)\b/.test(k)) keys.add(AFFILIATIONS_KEY);
  if (rel && past) keys.add(FORMER_KEY);
  if (con) keys.add(CONTACTS_KEY);
  return { keys: [...keys], details: DETAILS.test(k), group: GROUP.test(k) };
}

/**
 * The answer from the person's standing lists: { answer, why } | null (the person's) | undefined (not a scoped
 * question: the caller's other readers decide). `same(a, b)`: whether two employer names are one.
 */
export function scopedRelationAnswer(question, company = "", p = {}, same = (a, b) => String(a).toLowerCase() === String(b).toLowerCase(), near = undefined) {
  const sc = relationScope(question, company);
  if (!sc) return undefined;
  const own = standingWithDefaults(p);
  const lists = sc.keys.map((key) => [key, affiliationsOf(own[key]?.value)]);
  if (lists.some(([, a]) => !a)) return null;
  const each = lists.map(([key, a]) => [key, a, relativeAt(company, a, same, near)]);
  const yes = each.find(([, , r]) => r?.answer === "Yes");
  if (yes) return sc.details ? null : { answer: "Yes", why: `the person listed this employer (${yes[0]})` };
  if (!each.every(([, , r]) => r?.answer === "No")) return null;
  // The employer's group with an employer listed: whether a listed one belongs to its group is not known.
  if (sc.group && each.some(([, a]) => a.employers.length)) return null;
  return { answer: "No", why: `the person said they know of nobody at an employer they did not list (${sc.keys.join(", ")})` };
}

/** The standing list a scoped question still needs (the first not readable), for the one item to ask; null otherwise
 *  (with the owner's defaults, only a list the person wrote that does not read). */
export function scopedRelationNeeds(question, company = "", p = {}) {
  const sc = relationScope(question, company);
  if (!sc) return null;
  const own = standingWithDefaults(p);
  return sc.keys.find((key) => !affiliationsOf(own[key]?.value)) ?? null;
}
