/**
 * agency.mjs: a staffing agency told apart from direct employment (owner's decision, 3 Dec 2026).
 *
 * Three things were one word ("agency") to the readers, and all three were left to the person:
 *   1. the employer's OWN agency ("worked within an X agency": an advertising group's agencies, a bank's agency):
 *      one of the employer's companies, said with its name. A corporate relationship the wording itself states, so
 *      it is read as the employer's group (priorfamily.mjs), and answered as any group wording is: a "Yes" only where
 *      the work history names the employer or a company the families' data says it owns; a "No" only under the
 *      complete-history statement given for the group wording.
 *   2. work AT the employer THROUGH a staffing agency ("directly or through an agency", "as an agency temp"): the
 *      wording covers people the agency employed. A staffing agency that placed the person there is not the
 *      employer, and their resume may name only the agency. So a "No" is said only where the person's work history
 *      shows no staffing agency and no line that says a placement (placedByAgency); otherwise it is theirs to say.
 *      Never a "Yes" from the agency clause: only direct employment on the work history says "Yes".
 *   3. an unrelated staffing agency on the person's history (the resume says "Adecco", the form asks about the
 *      client): never the employer. It names the employer only where the families' data says they are one
 *      company (answerpath.mjs sameFirm / ownedBy), as for any other name.
 *
 * staffingAgency(name)   a staffing, temporary-help or placement firm, by its name: the national ones (public
 *                        record), or the words such a firm's name carries
 * agencyClause(key)      the part of a question's key that speaks of work through an agency, or null
 * placedByAgency(roles, resume)  whether the work history shows an agency or a placement
 * Pure.
 */
import { questionKey } from "./normalize.mjs";

/** National staffing and temporary-help firms (public record), as their names are written on a resume. */
const FIRMS = ["adecco", "randstad", "manpower", "manpowergroup", "kelly services", "kelly", "robert half", "aerotek", "allegis", "insight global", "teksystems", "tek systems", "express employment", "spherion", "kforce", "apex systems", "staffmark", "peopleready", "trueblue",
  "volt", "hays", "aston carter", "beacon hill", "actalent", "judge group", "collabera", "labor finders", "labor ready", "accountemps", "officeteam", "creative circle", "aquent", "onin staffing", "prologistix", "elwood staffing", "employbridge", "select staffing", "remedy staffing",
  "integrity staffing", "pridestaff", "snelling", "lucas group", "ajilon", "modis", "experis", "cross country", "amn healthcare", "aya healthcare", "maxim healthcare", "medical solutions", "mau workforce", "nesco resource", "yoh", "cdi corporation", "tri starr", "atrium staffing"];
const FIRM_RE = new RegExp(`^(?:the )?(?:${FIRMS.map((f) => f.replace(/ /g, " ?")).join("|")})\\b`);
/** The words a staffing firm's own name carries. */
const NAME_WORDS = /\b(staffing|temporar(?:y|ies)|temps?|employment agency|personnel|workforce solutions|talent solutions|placement|recruit(?:ing|ment|ers)|labor (?:ready|finders|solutions)|contract services)\b/;

export function staffingAgency(name) {
  const k = questionKey(name);
  if (!k) return false;
  return FIRM_RE.test(k) || NAME_WORDS.test(k);
}

/**
 * Whether a work-history entry reads as a placement: its employer is a staffing agency, or the entry names one or
 * says "via", "through", "assigned to", "on assignment" ("Adecco (assigned to Acme Parts)", "Acme Parts via Adecco").
 * Such an entry is never direct employment at the other firm it names.
 */
export function agencyEntry(name) {
  const k = questionKey(name);
  if (!k) return false;
  return staffingAgency(k) || new RegExp(`\\b(?:${FIRMS.map((f) => f.replace(/ /g, " ?")).join("|")})\\b`).test(k) || /\b(via|through|assigned (?:to|at)|on assignment|placed (?:at|with|by)|contract(?:ed)? (?:through|via))\b/.test(k);
}

/** A question's clause about work through an agency: "directly or through a staffing agency", "as an agency temp", "via a vendor". */
const CLAUSES = [
  /\s*(?:,\s*)?(?:either\s+)?(?:whether\s+)?(?:directly|direct)\s+(?:or|and or)\s+(?:indirectly\s+)?(?:through|via|by|from)\s+(?:an?|any)\s+(?:third party\s+|outside\s+|temporary\s+|temp\s+|staffing\s+|employment\s+)*(?:agency|agencies|vendor|staffing (?:firm|company|agency))\b/,
  /\s*(?:,\s*)?(?:or|and|and or|including)?\s*(?:through|via|by way of|placed by|employed by|assigned by)\s+(?:an?|any)\s+(?:third party\s+|outside\s+|temporary\s+|temp\s+|staffing\s+|employment\s+)*(?:agency|agencies|vendor|staffing (?:firm|company|agency))\b/,
  /\s*(?:,\s*)?(?:or|and|and or|including)?\s*(?:as\s+)?(?:an?\s+)?(?:agency|staffing agency|third party agency)\s+(?:worker|workers|temp|temps|contractor|contractors|staff|employee|employees|placement)\b/,
];

/** { clause, rest }: the agency clause of a question's key and the key without it; null where it has none. */
export function agencyClause(key) {
  let k = ` ${String(key ?? "")} `;
  let found = false;
  for (const re of CLAUSES) {
    const next = k.replace(re, " ");
    if (next !== k) { found = true; k = next; }
  }
  return found ? { rest: k.replace(/\s+/g, " ").trim() } : null;
}

/** A line of a work history that says the work was a placement: "via Adecco", "assigned to", "on assignment at", "contract through", "temp". */
const PLACED = /\b(via|assigned (?:to|at)|on assignment|contract(?:ed)? (?:through|via|with|to)|contract (?:role|position|assignment)|temp(?:orary)? (?:assignment|placement|worker|associate|position|role)|temp|placed (?:at|with)|agency|staffing|contingent|w ?2 contract|1099)\b/;

/** Whether the person's work history shows a staffing agency, or a role that reads as a placement. */
export function placedByAgency(roles = [], resume = "") {
  for (const r of roles ?? []) {
    if (staffingAgency(r?.company)) return true;
    if (PLACED.test(questionKey([r?.title, r?.details, r?.location].filter(Boolean).join(" ")))) return true;
  }
  // The resume's own lines: an agency's name at the start of a line's employer, or a placement said in the line.
  for (const line of String(resume ?? "").split(/\n+/)) {
    const k = questionKey(line);
    if (!k) continue;
    if (PLACED.test(k)) return true;
    if (line.split(/,|\s[-–—]\s|\bat\b|[()|]/).some((part) => FIRM_RE.test(questionKey(part))) || /\b(staffing|temporaries|employment agency)\b/.test(k)) return true;
  }
  return false;
}
