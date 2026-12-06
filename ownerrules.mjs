// ownerrules.mjs: two answers the owner set for every member, never asked of anyone (owner, 5 Dec 2026, after the
// first beta tester was asked them again: "Have you ever been employed by us? It doesn't say it on the résumé, so NO.
// Default it to NO on every single user and résumé and never show that question again"; "Do your relatives work at
// XYZ: default to NO on every question like this, or anything about family").
//
//   1. Earlier or current employment at an employer the résumé and work history do not name: "No", for every member
//      ("unless it states on resume", owner, 5 Dec 2026: a member's "unsure" no longer holds it back). Where the
//      employer, or any word of its name, does appear there, this says nothing (the engine's own rules answer a
//      "Yes" from the work history; anything less certain stays the person's).
//   2. Relatives, family, household members, a close personal relationship, or anyone the person knows at the
//      employer (and a referral by one of its employees): "No". A follow-up asking for their names: "N/A".
//   3. "Have you previously interviewed with [employer]?": "No" for every member (owner, 5 Dec 2026).
//   4. The preferred method of contact: email; the email to use: the member's email on the panel, the inbox ApplyNow
//      reads ("This is for the sake of Gmail", owner, 5 Dec 2026).
//   5. A start date the member has not given: one month from today (startdefault.mjs).
//   6. (6 Dec 2026, a beta tester's Questions page: "IF NOT ON RESUME AUTOMATIC NO") Experience, a client, industry
//      or product background asked as "do you have ... experience", "have you worked with ...": what the résumé and
//      work history do not show is "No" (a count of years: "0"); a count of years they do show is read off the
//      dated roles that show it.
//   7. An active security clearance the record does not name: "No" (a list: its "None" line). Eligibility for one
//      that the question itself says needs U.S. citizenship: "Yes" for a U.S. citizen.
//   8. Being, or acting as, a government official or employee (procurement, a contract award): "No" unless the
//      record shows public employment.
//   9. Authorized to work in "the United States or <another country>", with or without sponsorship: from the
//      member's own onboarding answers (authorized in the U.S. and needing no sponsorship: "Yes").
//  10. Where the member would work ("In what cities are you available to work?"): their own town and the posting's.
//
// The resolver (resolveall.mjs resolveLayers) reaches this only where nothing else answered: an answer the member
// gave (their answer bank, their standing answers, their confirmed statements) always comes first. Pure.

import { startAnswer, START_RULE_WHY } from "./startdefault.mjs";
import { termsKind } from "./formintel.mjs";
import { coveredByConsentAll } from "./consentall.mjs";
import { mayName } from "./employerfamily.mjs";
import { locationsOfInterest } from "./basis.mjs";
import { everydayAnswer } from "./everyday.mjs";

const norm = (s) => String(s ?? "").toLowerCase().replace(/&/g, " and ").replace(/[’']/g, "").replace(/[^a-z0-9]+/g, " ").replace(/\s+/g, " ").trim();

/** Whether a name is the posting's employer (a distinctive word of the employer's name in it). Pure. */
function sameEmployer(name, company) {
  const n = ` ${norm(name)} `;
  return norm(company).split(" ").some((w) => w.length >= 3 && !NOT_A_NAME.has(w) && n.includes(` ${w} `));
}

/** Words that never name an employer on their own. */
const NOT_A_NAME = new Set(("a an the and or of its it their this that these our us we you your any all other such " +
  "inc incorporated llc llp lp ltd limited corp corporation co company companies group holdings holding plc na sa ag gmbh " +
  "affiliate affiliates affiliated subsidiary subsidiaries parent family entity entities related brand brands franchise " +
  "franchisee location locations store stores organization organisation firm business businesses predecessor successor " +
  "employee employees associate associates team member members staff worker workers contractor contractors intern interns " +
  "current currently former formerly previous previously past present prior ever been employed employment worked work working " +
  "for by at with in as either here now time any one division divisions office offices site sites global international usa us america " +
  "including include includes etc or s").split(" "));

/** A question a yes or a no does not answer ("How long did you work at X?", "Which relatives...?"). */
const OPEN_QUESTION = /^(how|what|when|where|which|who|whom|whose|why|list|describe|explain|name|enter|provide|tell|give|state|specify)\b/;
const EMPLOYEE = "employee|employees|associate|associates|team member|team members|staff member|staff|worker|contractor|intern|teammate";
/** This employer, in a form's own words (never a bare "us", which is also the United States, outside "by/for us"). */
const THIS_EMPLOYER = /\b(our company|our organi[sz]ation|this company|this organi[sz]ation|this employer|the company|the organi[sz]ation|the employer|this firm|our firm|this bank|our bank|this hospital|our hospital|this location|our stores?|this store)\b/;
/** Never a prior-employment question, whatever else it says: work rights, the law, the person's conduct, a skill. */
const NOT_PRIOR = /\b(authori[sz]\w*|sponsor\w*|visa|citizen\w*|eligible to work|legally|permit|clearance|convict\w*|terminat\w*|fired|discharg\w*|dismiss\w*|disciplin\w*|resign\w*|background|drug|licen[cs]\w*|years old|age of|at least \d+|experience|skills?|familiar|proficien\w*|applied|application|interview\w*|non ?compete|agreement|relative|family(?! of companies)|related to)\b/;
/** Words of a sector or a kind of employer, not one employer: "a startup", "the federal government". */
const GENERIC = /\b(government|federal|state|county|city|municipal|military|armed forces|public sector|private sector|non ?profit|startup|start up|agency|agencies|hospital|school|university|college|retail|restaurant|competitor|competitors|vendor|vendors|customer|customers|client|clients|supplier|suppliers|similar|another|other|same|industry|field|company that|organi[sz]ation that|employer that)\b/;

/**
 * The parts of a question to read for a prior-employment question, the sentence that asks first (5 Dec 2026, a beta
 * tester's round: "Have you previously been employed by or worked at X International? Current Employees: Please
 * apply via your internal Workday account" read "x please apply via internal workday account" as the employer, and
 * "Have you previously worked in any capacity at X" and "worked for any other X company" read no employer at all;
 * each went to the member, and the application waited). Asides in brackets ("(e.g. A, B, etc.)") and "in any
 * capacity" are not the employer's name. Pure.
 */
function askingParts(question) {
  const plain = (t) => String(t ?? "").replace(/\([^)]*\)/g, " ")
    .replace(/\b(whether directly or indirectly|directly or indirectly|in any capacity|in any form|in any role|in any way)\b/gi, " ");
  const parts = String(question ?? "").split("?").map((t) => t.trim()).filter(Boolean);
  return parts.length > 1 ? [...parts.map(plain), plain(question)] : [plain(question)];
}

/** The employer names a prior-employment question asks about, or null where it is not one. Pure. */
export function priorEmploymentNames(question, company = "") {
  for (const part of askingParts(question)) {
    const names = namesAskedIn(part, company);
    if (names) return names;
  }
  return null;
}

function namesAskedIn(question, company = "") {
  const q = norm(question);
  if (!q || NOT_PRIOR.test(q) || OPEN_QUESTION.test(q)) return null;
  // A follow-up for details is not the question itself (priorFollowUp answers those).
  if (/^(if (yes|so)|please (list|provide|specify|explain|describe|indicate|enter|give)|when did|what (was|were)|who was|dates?\b|start date|end date|reason for leaving|employee id|manager)/.test(q)) return null;
  const employmentWords = /\b(employ\w*|worked (for|at|here)|work (for|at|here)|working (for|at|here)|employee|associate|team member|contractor|intern|staff member)\b/;
  if (!employmentWords.test(q)) return null;
  const asks =
    /\b(have|had|did) you (ever )?(previously |formerly |once |already )?(been )?(directly |indirectly )?(work(ed)?|employed|an? (employee|associate|team member|contractor|intern)|contract(ed)?|intern(ed)?)\b/.test(q) ||
    /\b(are|were) you (ever )?(an? )?(current(ly)?|former(ly)?|previous(ly)?|past|present(ly)?|prior)\b/.test(q) ||
    /\bare you (currently )?(employed|working) (by|for|at|with)\b/.test(q) ||
    /\b(previous(ly)?|prior|former(ly)?) (employment|employed|worked)\b/.test(q) ||
    /\b(current|former|previous|past|prior) (or (current|former|previous|past|prior) )?(employee|associate|team member|contractor|intern)\b/.test(q) ||
    // "Are you now or have you ever been a Globex employee?" (6 Dec 2026, two Greenhouse forms of a beta tester's round).
    /\b(have|had) you ever been an? [a-z0-9 &.'-]{2,60}? (employee|associate|team member|staff member)\b/.test(q);
  if (!asks) return null;
  const names = [];
  const add = (s) => {
    const n = norm(s).split(" ").filter((w) => w && !NOT_A_NAME.has(w)).join(" ");
    if (n && !GENERIC.test(n) && !names.includes(n)) names.push(n);
  };
  const STOP = "(?=\\s+(?:or to|or provid|or perform|or render|or work|or been|or any|or one|or a|or an|or its|or their|or compan|or subsidiar|or affiliat|or entit|or brand|or acquired|or (?:the |its )?parent|including|in the|in any|as an?|during|within|before|prior|since|at any|either|and (?:are|were|have|did))|$)";
  // "employed by X", "worked for X", "employed with X": never "worked with X" (a tool, a client) or "worked in X" (a field).
  for (const m of q.matchAll(new RegExp(`\\b(?:employed|employee|hired|contracted|interned|engaged|worked|work|working|been)\\s+(?:directly\\s+|previously\\s+|ever\\s+)?(?:by|for|at)\\s+(.+?)${STOP}`, "g"))) {
    const raw = m[1];
    if (/^(us|you)\b/.test(raw) || THIS_EMPLOYER.test(raw)) { add(company); continue; }
    if (/^(a|an|any|some)\b/.test(raw)) {
      // "employed directly by an Acme legal entity" (5 Dec, 8 stops): the name before "legal entity", "affiliate" ...
      const e = raw.match(/^(?:a|an|any)\s+(.+?)\s+(?:legal entity|entity|affiliate|subsidiary|company|business|brand|location|store|office)\b/);
      if (e && !GENERIC.test(norm(e[1]))) add(e[1]);
      // "worked for any other Acme company" (5 Dec 2026): another company of THIS employer's family, so this employer.
      else if (e && /^other\s+/.test(norm(e[1])) && sameEmployer(norm(e[1]).replace(/^other\s+/, ""), company)) add(company);
      continue;
    }
    add(raw);
  }
  // "Have you ever been employed with any of Acme & Acme Family of Companies ...?" (a member's Questions page, 6 Dec
  // 2026): the employer's own group, named.
  for (const m of q.matchAll(new RegExp(`\\b(?:employed|worked|work|working|been)\\s+(?:with|for|by|at)\\s+any\\s+of\\s+(?:the\\s+)?(.+?)${STOP}`, "g"))) {
    for (const part of m[1].replace(/\b(family|group) of companies\b|\bcompanies\b|\bbrands\b|\bsubsidiaries\b|\baffiliates\b/g, " ").split(/\s+and\s+|\s*,\s*/)) {
      const n = part.replace(/\s+/g, " ").trim();
      if (!n) continue;
      if (THIS_EMPLOYER.test(n) || /^(us|our)\b/.test(n) || sameEmployer(n, company)) add(company); else if (!/^(a|an|any|some|its|their)\b/.test(n)) add(n);
    }
  }
  for (const m of q.matchAll(new RegExp(`\\bemployed\\s+with\\s+(.+?)${STOP}`, "g"))) { if (THIS_EMPLOYER.test(m[1]) || /^us\b/.test(m[1])) add(company); else if (!/^(a|an|any|some)\b/.test(m[1])) add(m[1]); }
  for (const m of q.matchAll(new RegExp(`\\b(?:current|former|previous|past|prior|present)\\s+(?:or\\s+(?:current|former|previous|past|prior|present)\\s+)?(.+?)\\s+(?:${EMPLOYEE})\\b`, "g"))) add(m[1]);
  for (const m of q.matchAll(/\b(?:or|an?)\s+(.+?)\s+(?:affiliate|subsidiary)\b/g)) add(m[1]);
  // 6 Dec 2026 (a beta tester's Greenhouse round): "are you currently or previously an employee of X", "currently or
  // formerly an X employee".
  for (const m of q.matchAll(new RegExp(`\\b(?:${EMPLOYEE})s?\\s+of\\s+(.+?)${STOP}`, "g"))) { if (THIS_EMPLOYER.test(m[1]) || /^us\b/.test(m[1])) add(company); else if (!/^(a|an|any|some|the month|the year)\b|\b(have|has|had|you|been|ever)\b/.test(m[1])) add(m[1]); }
  for (const m of q.matchAll(new RegExp(`\\bever been an?\\s+(.+?)\\s+(?:${EMPLOYEE})\\b`, "g"))) if (!/^(a|an|any|some)\b|\b(have|has|had|you|been|ever|or|and|with|for|by|at|of)\b/.test(m[1])) add(m[1]);
  for (const m of q.matchAll(new RegExp(`\\b(?:currently|formerly|previously)\\s+(?:or\\s+(?:currently|formerly|previously)\\s+)?(?:an?\\s+)?(.+?)\\s+(?:${EMPLOYEE})\\b`, "g"))) if (!/^(a|an|any|some|employed|working)\b|\b(have|has|had|you|been|ever|or|and|with|for|by|at)\b/.test(m[1])) add(m[1]);
  if (THIS_EMPLOYER.test(q) || /\b(worked|work|working|employed) here\b/.test(q)) add(company);
  // "Are you a current or former employee?" on an employer's own form: of that employer.
  if (!names.length && /\b(current|former|previous|past|prior)\b( or (current|former|previous|past|prior))? (employee|associate|team member)\b/.test(q)) add(company);
  const real = names.filter((n) => n.replace(/\s/g, "").length >= 2);
  return real.length ? real : null;
}

/** A follow-up asking the details of earlier employment at the employer ("If yes, the dates and your manager"). Pure. */
export function priorFollowUp(question) {
  const q = norm(question);
  return /^(if (yes|so))\b/.test(q) && /\b(employ\w*|worked|dates? of employment|employee (id|number)|manager|supervisor|position held|positions held|job title|location)\b/.test(q) && !NOT_PRIOR.test(q.replace(/\bterminat\w*\b/g, "x"));
}

/** Whether the whole name (three letters or more) is written on the record. Pure. */
export function phraseOn(name, text = "") {
  const n = norm(name);
  return n.replace(/\s/g, "").length >= 3 && ` ${norm(text)} `.includes(` ${n} `);
}

/**
 * The lines of the record that name employers: a résumé line with a year or "present" on it (a job's heading), a
 * short line (an employer or a title alone), the work history's employers and the employers the member listed. Pure.
 */
export function employerText(profile = {}, roles = []) {
  const lines = String(profile?.resume_text ?? "").split(/\r?\n|\s[•·|]\s/).map((l) => l.trim()).filter(Boolean)
    .filter((l) => /\b(19|20)\d{2}\b|\bpresent\b|\bcurrent\b/i.test(l) || (l.split(/\s+/).length <= 4 && !/[.;:]$/.test(l)))
    .map((l) => l.slice(0, 160));
  return [...lines, LISTED(profile), ...(roles ?? []).map((r) => r?.company ?? "")].filter(Boolean).join("\n");
}

/** Whether a name, or any distinctive word of it, appears on the résumé or the work history. Pure. */
export function namedOnRecord(name, resume = "", roles = []) {
  const text = ` ${norm(resume)} ${(roles ?? []).map((r) => norm(r?.company ?? "")).join(" ")} `;
  const n = norm(name);
  if (!n) return false;
  if (text.includes(` ${n} `)) return true;
  const words = n.split(" ").filter((w) => w.length >= 3 && !NOT_A_NAME.has(w));
  // One distinctive word is the name only where the name has one ("Target"). A name of several ("Credit Acceptance")
  // needs two of them on one line or entry of the record: a job title on a dated line ("Credit Analyst, 2015 - 2018")
  // shares a word with many employers' names (6 Dec 2026: every "Have you ever worked for Credit Acceptance?" left
  // blank for a member whose résumé said "credit").
  if (words.length === 1 && text.includes(` ${words[0]} `)) return true;
  if (words.length >= 2) {
    const pieces = [...String(resume ?? "").split(/[\n,;|•·]+/), ...(roles ?? []).map((r) => String(r?.company ?? ""))].map((x) => ` ${norm(x)} `);
    if (pieces.some((x) => words.filter((w) => x.includes(` ${w} `)).length >= 2)) return true;
  }
  // Initials (BofA, HP): the name's initials as a word of the record.
  const initials = n.split(" ").filter((w) => !NOT_A_NAME.has(w)).map((w) => w[0]).join("");
  if (initials.length >= 2 && text.includes(` ${initials} `)) return true;
  // The question's short name as the initials of two to four words of the record ("NT" for Northwind Traders).
  const short = n.replace(/\s/g, "");
  if (short.length >= 2 && short.length <= 5 && !n.includes(" ")) {
    const ws = text.trim().split(" ").filter((w) => w && !NOT_A_NAME.has(w));
    for (let i = 0; i < ws.length; i++) for (let k = 2; k <= 4 && i + k <= ws.length; k++) if (ws.slice(i, i + k).map((w) => w[0]).join("") === short) return true;
  }
  return false;
}

/** What the member said themselves, which always wins over the owner's default: a list, "unsure", or a statement No. */
function ownWord(profile = {}, key) {
  const e = profile?.standing_answers?.[key];
  const v = String((e && typeof e === "object" ? e.value : e) ?? "").trim().toLowerCase();
  return v && !/^(none|none that i know of|no|nobody|no one)\.?$/.test(v) ? v : null;
}
// Owner's rule (5 Dec 2026, second word): "Previously worked here is automatically no for all users unless it states on
// resume." A member's "unsure", or a statement that the résumé leaves employers out, no longer holds the question back;
// an employer the member LISTED themselves (Question Zero: "none other: A; B") counts as stated, like the résumé.
const LISTED = (p) => {
  const v = ownWord(p, "unlisted_employers");
  return !v || /^unsure\b/.test(v) ? "" : v.replace(/^none other\s*:?\s*/, "");
};
// The employers a member NAMED on their relatives and contacts lists (affiliations.mjs, contacts.mjs), without the words
// around them. 5 Dec 2026, a beta tester's round: "Do you have relatives who work for our company?" stopped six
// applications because a list of "unsure" (or employers elsewhere) held back every employer's question. Owner's rule:
// "default to NO on every question like this, or anything about family" — a member who names employers said otherwise
// for THOSE employers (and any that may be them); "unsure" says nothing.
const UNSURE_WORDS = /^(unsure|not sure|i am not sure|i'?m not sure|don'?t know|unknown)\.?$/;
const NAMED_RELATIONS = (p) =>
  ["relative_employers", "relative_former_employers", "contact_employers"]
    .map((k) => String(ownWord(p, k) ?? "").replace(/^(none other|unsure other)\s*:\s*/, "").trim())
    .filter((v) => v && !UNSURE_WORDS.test(v))
    .join("\n");
const GOVERNMENT_ASKED = /\b(government|governmental|public (official|office|sector)|elected|federal|state agenc\w*|municipal\w*)\b/;
// Public employment on the record. Not "agency", "authority" or "commission" alone (6 Dec 2026: a member who founded
// a digital marketing agency was read as a public employee, and every government or family question stepped aside):
// only with a public word before them ("state agency", "housing authority", "county commission").
const GOVERNMENT_ON_RECORD = /\b(government|county of|city of|state of|commonwealth of|department of|dept of|federal|municipal\w*|township|borough|school district|public schools?|u ?s army|army|navy|air force|marine corps|coast guard|national guard|postal service|usps|(state|federal|government|public|city|county|municipal|transit|housing|port|water|parking|turnpike|school) (agency|agencies|authority|commission|board))\b/;
/** Whether this employer's family question is the member's own: they said Yes with no list, or named it (any doubt counts). */
const familyOwnHere = (p, co, q = "") => {
  const named = NAMED_RELATIONS(p);
  if (!named) return p?.statements?.relatives === "Yes";
  return !co || namedOnRecord(co, named, []) || mayName(named, co) || GROUP_ASKED.test(norm(q));
};
// A question reaching the employer's companies ("or any of its subsidiaries"), from a member who named employers: one of
// theirs may belong to this employer's group, a corporate tie the record may not know (asr/rec3, 3 Dec 2026): theirs.
const GROUP_ASKED = /\b(subsidiar\w*|affiliat\w*|parent (company|organi[sz]ation)|family of companies|group of companies|sister compan\w*|related (compan\w*|entit\w*))\b/;

const RELATIVES = /\b(relatives?|family members?|immediate family|household members?|members? of (your|my) (family|household)|in ?laws?|spouse|spouses|domestic partner|significant other|your family|in your family|my family)\b/;
const RELATION = /\b(related to|relative of|close personal relationship|personal relationship|(personal|family|familial)( or (personal|family|familial|business))? relationships?|romantic\w* (relationship|involved|relationship with)|dating|married to)\b/;
const AT_EMPLOYER = /\b(work|works|worked|working|employ\w*|staff|associate|associates|team members?|director|directors|officer|officers|board|company|organi[sz]ation|firm|bank|here|subsidiar\w*|affiliat\w*|official|officials|position of authority|supervis\w*|report to|vendor|supplier|customer|client|competitor)\b/;
// "Do you know, or are you related to, anyone at Acme?" (a member's Questions page, 6 Dec 2026).
const ANYONE_AT = /\b(anyone|anybody|someone|any one|any person|any individual)\s+(at|with|who (works|is employed|currently works))\b/;
const KNOWS = /\b(do you know|are you acquainted with|are you friends with)\s+(anyone|someone|any (one|current|employees?|staff|team members?|people|person)|a (current )?(employee|staff member|team member))\b/;
const REFERRED = /\b(were you|have you been) referred (to this (job|position|role|opportunity) )?by (a|an|any) (current )?(employee|associate|team member|staff member)\b/;

/** Whether a question is about relatives, family, a close relationship or someone the person knows at the employer. Pure. */
export function familyQuestion(question) {
  const q = norm(question);
  if (!q) return null;
  if (/\b(emergency contact|family (and|&) medical leave|fmla|family name|household income|size of (your )?household|dependents?|benefits|insurance|experience|childcare|child care|caregiver|care for)\b/.test(q)) return null;
  const family = RELATIVES.test(q) || RELATION.test(q);
  const startsAsQuestion = /^(are|do|is|have|has|were|was|does|did|will|would|could|can)\b/.test(q);
  // "If yes, the name and relationship of your relative": the details of a "No", wherever the form prints them.
  const followUp = !startsAsQuestion && /^(if (yes|so)|please (list|provide|specify|explain|describe|indicate|identify|enter|give|state|name)|names?\b|who\b|what is (their|his|her)|relationship\b|their names?)/.test(q);
  if (followUp && family) return { followUp: true };
  const about = (family && (AT_EMPLOYER.test(q) || ANYONE_AT.test(q))) || KNOWS.test(q) || REFERRED.test(q) || (/\bdo you know\b/.test(q) && ANYONE_AT.test(q));
  if (!about || OPEN_QUESTION.test(q)) return null;
  return { followUp };
}

/**
 * "Were you referred by a current employee?", "Did any of our employees tell you about this role?", and the follow-up
 * asking who ("If you were referred for this role, please list the employee's name"). ApplyNow finds every posting
 * itself, so nobody referred the member unless they say so; the owner's rule (5 Dec 2026) already covers "a referral
 * by one of its employees" with the family questions, in these wordings too. Not "how did you hear about us" (a
 * standing answer) nor a referral programme. Pure.
 */
export function referralQuestion(question) {
  const q = norm(question);
  if (!q || /\b(how did you (hear|learn|find)|source|bonus|program|programme|policy|refer a friend|would you refer|willing to refer)\b/.test(q)) return null;
  if (!/\brefer(red|ral|rer|ring)?\b|\b(tell|told|inform\w*|recommend\w*) you (about|of)\b/.test(q)) return null;
  const startsAsQuestion = /^(are|do|is|have|has|were|was|does|did|will|would|could|can)\b/.test(q);
  if (!startsAsQuestion && /^(if (yes|so|you were referred|referred)|please (list|provide|specify|enter|give|name|share|include)|names?\b|who referred|referred by|referrer( s)? name|referral name|employee referral name|name of (the )?(person|employee|referrer))/.test(q)) return { followUp: true };
  const asks = /\b(were you|have you been) referred\b/.test(q)
    || /\bdid (anyone|someone|any ?one|any (of (our|the) )?(current )?(employees?|team members?|associates?|staff( members?)?|people)|an? (current )?(employee|team member|associate|staff member)) (refer|tell|told|inform|recommend|introduce)\w*\b/.test(q)
    || /\bis there (an? )?(current )?(employee|team member|associate|staff member) who referred you\b/.test(q);
  return asks ? { followUp: false } : null;
}

const NO_LINE = [/^\s*no\b/i, /^\s*none\b/i, /^\s*i (do not|don't|have not|haven't|am not|was not|wasn't)\b/i, /^\s*neither\b/i, /^\s*never\b/i, /^\s*not applicable\b/i, /^\s*n\/?a\b/i, /^\s*none of the above\b/i];
const NA_LINE = [/^\s*n\/?a\b/i, /^\s*not applicable\b/i, /^\s*none\b/i, /^\s*no\b/i];

/** The form's own line for a no, or null where it offers none (nothing is forced onto a list). Pure. */
export function noLine(lines = [], prefer = NO_LINE) {
  // Invisible characters before a line's first word ("​​No, I have never ...") are not text.
  const plain = (l) => String(l ?? "").replace(/[​-‍⁠﻿]/g, "");
  for (const re of prefer) { const hit = lines.find((l) => re.test(plain(l))); if (hit) return hit; }
  return null;
}

/**
 * The owner's answer for a question, or null where neither rule applies. p: the profile (resume_text, posting_company);
 * roles: the work history rows; lines: the form's options ([] for a text box).
 * { answer, why, rule } where it answers. Pure.
 */
export function ownerRuleAnswer(question, { profile = {}, roles = [], company = "", lines = [], posting = null, applier = false } = {}) {
  const co = String(company || profile?.posting_company || "");
  // The owner's rules (5 Dec 2026): never opt out of AI review ("No"); every consent "Yes". A member's own answer
  // still wins: a standing No to AI screening, interview recording or other roles is theirs (those three, and the
  // accuracy attestation, are answered by their standing answers, Yes by default; formintel.mjs termsKind). What
  // binds the person in law or money (arbitration, a waiver, a non-compete, an e-signature, a background-check
  // authorization form, data sold or shared with third parties, anything financial) stays theirs.
  if (aiOptOutQuestion(question)) {
    if (standingNo(profile, "ai_screening")) return null;
    const a = lines.length ? keepAiLine(lines) : "No";
    return a ? { answer: a, rule: "ai-review", why: "the owner's rule (5 Dec 2026): never opt out of AI review of the application" } : null;
  }
  // Consents (owner, 5 Dec 2026: "Consent to all options on my behalf", chosen by the member in onboarding or
  // Settings; consentall.mjs). With it: every consent but money, a member's own standing No to one kind still
  // winning. Without it: only what applying itself needs (a privacy notice, terms, an acknowledgement), which their
  // authorization to apply covers; the rest is theirs, and AI screening, interview recording, other roles and the
  // accuracy attestation follow their standing answers (Yes by default).
  const kind = consentQuestion(question) ? termsKind(question) : null;
  if (kind) {
    const standingKey = { ai_screening: "ai_screening", interview_recording: "interview_recording", future_roles: "future_roles", accuracy: "accuracy_attestation" }[kind] ?? null;
    const yes = () => {
      const a = lines.length ? yesLine(lines) : "Yes";
      return a ? { answer: a, rule: "consent", why: "the member's consent to all, given in onboarding or Settings (consentall.mjs)" } : null;
    };
    if (coveredByConsentAll(profile, question) && !(standingKey && standingNo(profile, standingKey))) return yes();
    if (["privacy_notice", "site_terms", "acknowledgement"].includes(kind)) {
      const a = lines.length ? yesLine(lines) : "Yes";
      return a ? { answer: a, rule: "consent", why: "within applying: the member's authorization to apply covers it" } : null;
    }
    return null;
  }
  const fam = familyQuestion(question);
  // A member who said their résumé leaves employers out, or named or was unsure of relatives' employers: theirs.
  if (fam && familyOwnHere(profile, co, question)) return null;
  // "Have you or your immediate family been employed by a government agency ...": the member's own part is their
  // record's, and a record with public employment in it is theirs to answer.
  if (fam && GOVERNMENT_ASKED.test(norm(question)) && GOVERNMENT_ON_RECORD.test(norm(`${profile?.resume_text ?? ""} ${(roles ?? []).map((r) => r?.company ?? "").join(" ")}`))) return null;
  if (fam) {
    if (fam.followUp) {
      const a = lines.length ? noLine(lines, NA_LINE) : "N/A";
      return a ? { answer: a, rule: "family", why: "the owner's rule (5 Dec 2026): no relatives, family or close relationships at the employer, so nothing to name" } : null;
    }
    const a = lines.length ? noLine(lines) : "No";
    return a ? { answer: a, rule: "family", why: "the owner's rule (5 Dec 2026): relatives, family and close relationships at the employer are No for every member unless they say otherwise" } : null;
  }
  // Referred by someone at the employer: No, and nobody to name (not where the member listed contacts at employers).
  const ref = referralQuestion(question);
  if (ref && !familyOwnHere(profile, co, question)) {
    const a = ref.followUp ? (lines.length ? noLine(lines, NA_LINE) : "N/A") : lines.length ? noLine(lines) : "No";
    return a ? { answer: a, rule: "referral", why: "the owner's rule (5 Dec 2026): ApplyNow found this posting itself, so no one at the employer referred the member unless they say so" } : null;
  }
  if (priorFollowUp(question)) {
    const a = lines.length ? noLine(lines, NA_LINE) : "N/A";
    return a ? { answer: a, rule: "prior", why: "the owner's rule (5 Dec 2026): no earlier employment at this employer, so no details to give" } : null;
  }
  const names = priorEmploymentNames(question, co);
  if (names) {
    // "Unless it states on resume": the résumé, the work history and the employers the member listed, read with the
    // employer's own group (Giant Food is Ahold Delhaize), its initials and short forms (employerfamily.mjs mayName,
    // any doubt counts): any of them there, and this rule says nothing (the engine's own rules answer a Yes).
    const stated = `${profile?.resume_text ?? ""}\n${LISTED(profile)}\n${(roles ?? []).map((r) => r?.company ?? "").join("\n")}`;
    // 6 Dec 2026 (a beta tester's Questions page: "Have you ever been employed by this employer?" left on 108
    // applications, Rubrik's "or to provide services to Rubrik" read as named): the whole name anywhere on the record;
    // a word of it, its initials or its group only where the record names employers (a dated line, a role's
    // employer, a listed one), never a word in a sentence of duties ("financial services", "credit").
    const employers = employerText(profile, roles);
    if (names.some((n) => phraseOn(n, stated) || namedOnRecord(n, employers, roles) || mayName(employers, n))) return null;
    const a = lines.length ? noLine(lines) : "No";
    return a ? { answer: a, rule: "prior", why: "the owner's rule (5 Dec 2026): the résumé and work history name every employer, and this one is not among them" } : null;
  }
  // The owner's rule (5 Dec 2026): "Have you previously interviewed with [employer]?" is No for every member.
  const iv = interviewedQuestion(question);
  if (iv) {
    const a = iv.followUp ? (lines.length ? noLine(lines, NA_LINE) : "N/A") : lines.length ? noLine(lines) : "No";
    return a ? { answer: a, rule: "interviewed", why: "the owner's rule (5 Dec 2026): no earlier interview with the employer, for every member" } : null;
  }
  // The owner's rule (5 Dec 2026): contact by email, at the email on the panel, so replies reach the synced Gmail.
  const contact = contactAnswer(question, { profile, lines });
  if (contact) return { answer: contact, rule: "contact", why: "the owner's rule (5 Dec 2026): contact by email, at the member's email on the panel (the inbox ApplyNow reads)" };
  // The owner's rule (startdefault.mjs): a start date the member has not given is one month from today.
  const start = startAnswer(question, { profile, lines });
  if (start) return { answer: start, rule: "start", why: START_RULE_WHY };
  // The owner's rules of 6 Dec 2026 (6 to 10 above).
  const more = sixDecAnswer(question, { profile, roles, lines, posting });
  if (more) return more;
  // Everyday questions a member never needs to be asked (everyday.mjs, 6 Dec 2026).
  // Never allowed to break a pass or a round: a rule that throws says nothing.
  let every = null;
  try { every = everydayAnswer(question, { profile, roles, lines, posting, applier }); } catch { every = null; }
  if (every) return every;
  return null;
}

// ---------------------------------------------------------------------------
// The owner's rules of 6 Dec 2026 (a beta tester's Questions page, 921 questions on 608 applications, most of them
// "literally on the résumé" or "not on the résumé, so No"). Pure.
// ---------------------------------------------------------------------------

const truthy = (v) => v === true || /^(y|yes|true)$/i.test(String(v ?? "").trim());
const falsy = (v) => v === false || /^(n|no|false)$/i.test(String(v ?? "").trim());

/** Everything the member's record says of their work: the résumé, the work history and their own lists. */
export function recordText(profile = {}, roles = []) {
  const flat = (v) => (v == null ? "" : typeof v === "string" ? v : Array.isArray(v) ? v.map(flat).join(" ") : typeof v === "object" ? Object.values(v).map(flat).join(" ") : String(v));
  return norm([
    profile?.resume_text, profile?.tailored_resume, profile?.skills, profile?.summary, profile?.headline, profile?.experience_bank,
    profile?.certifications, profile?.target_role, LISTED(profile),
    ...(roles ?? []).map((r) => [r?.title, r?.company, r?.details, r?.description, r?.summary, r?.bullets, r?.responsibilities, r?.industry].map(flat).join(" ")),
  ].map(flat).join(" \n "));
}
/** Whether there is enough of a record to say what it does not show (a résumé, or roles entered by hand). */
function recordKnown(profile = {}, roles = []) {
  return String(profile?.resume_text ?? "").trim().length >= 300 || (roles ?? []).filter((r) => r?.title).length >= 2;
}

// Words of an experience question that say nothing of WHAT experience (the domain is what is left).
const EXP_STOP = new Set(("a an the and or of in on at to for into with from by as is are be been being do does did have has had having you your " +
  "yours we our us this that these those it its any some such like including include includes e g eg etc ie i if so which what areas area " +
  "experience experienced experiences background exposure familiarity familiar knowledge proficiency proficient working work worked " +
  "years year yrs yr months month least minimum plus more than over full cycle fullcycle end prospecting closing through pipeline quota " +
  "selling sell sold sales sale sales experience role roles position positions job jobs environment setting settings industry industries " +
  "field fields space sector sectors clients client customers customer accounts account companies company organizations organization " +
  "organisations organisation firms firm businesses business enterprise enterprises global large small mid market midmarket level " +
  "supported support supporting serve served serving managed manage managing handled handling directly hands on handson strong solid " +
  "proven demonstrated relevant related prior previous professional currently current ever before today also please describe explain " +
  "list provide tell share how many much long type here would could can will shall should may might must need needs required require " +
  "requirement preferred prefer ideally ideal candidate candidates successful success track record using use used utilizing utilize " +
  "total overall general combined paid full time part time cumulative work working employment professionally " +
  "one two three four five six seven eight nine ten eleven twelve fifteen twenty several few").split(" "));
// A domain word, read wider (a word of the record that means it).
const EXP_SAME = [
  [/^pharma\w*$/, /\b(pharma\w*|biopharma\w*|life sciences?|biotech\w*|drug|clinical)\b/],
  [/^edtech$/, /\b(edtech|ed tech|education(al)? technology|learning (platform|software|technology)|e learning|elearning)\b/],
  [/^(k12|k)$/, /\b(k 12|k12|school districts?|public schools?|primary schools?|secondary schools?|elementary|teachers?)\b/],
  [/^saas$/, /\b(saas|software as a service|cloud software|subscription software|software)\b/],
  [/^healthcare$/, /\b(health ?care|hospitals?|medical|clinical|health systems?|providers?|payers?)\b/],
  [/^fintech$/, /\b(fintech|financial technology|payments?|banking software)\b/],
  [/^(govtech|public)$/, /\b(public sector|government|state and local|federal|municipal\w*)\b/],
];
const EXP_ASKED_YN = /^(?:to (?:the best of )?your knowledge,? )?(?:do|does|did|have|has|are|were)\s+you\b/;
// ("Do you have working knowledge of building systems and maintenance ...?": a tester's form, 6 Dec 2026.)
const EXP_WORDS = /\b(experience|experienced|background (in|with|of)|exposure|worked (with|in|on|for clients|alongside)|sold (to|into)|selling (to|into)|supported|familiar(ity)? with|proficien\w* (in|with)|(working|practical|hands on|technical|solid|strong) knowledge (of|in|with)|knowledge of|skilled (in|with|at)|trained (in|on))\b/;
const YEARS_COUNT = /^(?:how many|number of|total)\s+(?:years?|yrs)\b|^how much (?:experience|time)\b/;
// Never this rule: the protected matters, employment at a named employer, and what the other rules answer.
// Managing people (6 Dec 2026, Lovable/Linda: "residential property management", "retail management", "supervising
// staff" all went to the member): answered from the record's managerial roles (MGMT_ROLE) below, the domain beside
// it read as any other. Kept out of EXP_NOT's plain test so the rest of that list still stands aside.
const MGMT = /\b(management|managerial|manager|managing|supervis\w*|leadership|leading|led|people|direct reports|team lead\w*)\b/;
const MGMT_ROLE = /\b(manager|management|supervisor|supervising|director|head of|team lead|lead|foreman|superintendent|managed|supervised|oversaw|led a team|led teams)\b/i;
// A "manager" in name only, not of people (an account, a product, a project): not a managerial role by itself.
const IC_MANAGER = /\b(account|accounts|product|project|program|programme|case|territory|relationship|client|customer success|key account|social media|content|community|campaign|category|property)\s+manager\b/gi;
const managesPeople = (text) => MGMT_ROLE.test(String(text ?? "").replace(IC_MANAGER, " "));
const MGMT_WORDS = new Set(["management", "managerial", "manager", "managers", "managing", "supervisor", "supervisors", "supervising", "supervision", "supervisory", "leadership", "leading", "led", "people", "direct", "reports", "team", "teams", "lead", "leader", "staff", "employees"]);
const EXP_NOT = /\b(management|managerial|manager|supervis\w*|leadership|leading|led|people|direct reports|willing|willingness|agree|consent|submit|background check|drug|screen\w*|test(ing)?|convict\w*|criminal|felon\w*|arrest\w*|disabilit\w*|veteran|military service|citizen\w*|authori[sz]\w*|sponsor\w*|visa|relatives?|family|employed by|worked (for|at) (us|this|our)|licen[cs]\w*|certif\w*|degree|diploma|clearance|driv\w*|transportation|vehicle|lift|age|years old|18|21)\b/;

/** The words of an experience question that name the domain ("pharma", "k-12 edtech"). */
export function experienceDomain(question) {
  const q = norm(String(question ?? "").split("?")[0]).replace(/\bk 12\b/g, "k12").replace(/\be commerce\b/g, "ecommerce").replace(/\bed tech\b/g, "edtech");
  return q.split(" ").filter((w) => w && !EXP_STOP.has(w) && !/^\d+$/.test(w) && w.length >= 3 || w === "k12");
}
/** Whether the record shows a domain word, read wider where one word means another. */
function shows(record, w) {
  if (new RegExp(`\\b${w}\\b`).test(record)) return true;
  for (const [is, wide] of EXP_SAME) if (is.test(w) && wide.test(record)) return true;
  // A plural or a short form ("consultancies", "consulting", "consultant"): the stem.
  const stem = w.replace(/(ing|ies|es|s|ancy|ant|ants|al)$/, "");
  return stem.length >= 5 && new RegExp(`\\b${stem}\\w*\\b`).test(record);
}

const monthsOf = (d, end = false) => {
  const s = String(d ?? "").trim();
  if (!s || /present|current|now/i.test(s)) return end ? (() => { const n = new Date(); return n.getFullYear() * 12 + n.getMonth(); })() : null;
  const y = s.match(/(19|20)\d{2}/);
  if (!y) return null;
  const m = s.match(/^(\d{4})-(\d{1,2})/) ?? s.match(/^(\d{1,2})\/(\d{4})/);
  const month = m ? (m[1].length === 4 ? Number(m[2]) : Number(m[1])) : 1;
  return Number(y[0]) * 12 + (month - 1);
};
/** Whole years over the dated roles given (overlaps counted once), or null with none dated. */
function yearsIn(rows) {
  const set = new Set();
  for (const r of rows) {
    const a = monthsOf(r?.start_date ?? r?.start), b = monthsOf(r?.end_date ?? r?.end, true) ?? a;
    if (a == null || b == null || b < a) continue;
    for (let x = a; x < b && set.size < 1200; x++) set.add(x);
  }
  return set.size ? Math.floor(set.size / 12) : rows.length ? null : null;
}
/** The line of a list of year ranges that holds n ("3-5 years", "5+", "Less than 1 year"), or null. */
export function yearsLine(lines = [], n) {
  for (const l of lines) {
    const t = String(l ?? "").toLowerCase();
    const nums = (t.match(/\d+(\.\d+)?/g) ?? []).map(Number);
    if (!nums.length) { if (n === 0 && /\b(none|no experience|less than|under)\b/.test(t)) return l; continue; }
    if (/less than|under|<|fewer than/.test(t) && nums.length === 1) { if (n < nums[0]) return l; continue; }
    if (/\+|or more|more than|over|at least|and above|>/.test(t) && nums.length === 1) { if (n >= nums[0]) return l; continue; }
    if (nums.length >= 2 && n >= nums[0] && n <= nums[1]) return l;
    if (nums.length === 1 && n === nums[0]) return l;
  }
  return null;
}

/** The owner's rules 6 to 10 (6 Dec 2026): { answer, rule, why } or null. */
export function sixDecAnswer(question, { profile = {}, roles = [], lines = [], posting = null } = {}) {
  const q = norm(String(question ?? "").replace(/\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/gi, " ").replace(/\btype here\.*/gi, " "));
  if (!q) return null;
  const record = recordText(profile, roles);
  const pick = (yes) => (lines.length ? (yes ? yesLine(lines) : noLine(lines)) : yes ? "Yes" : "No");

  // 9. Work authorization in "the United States or <another country>": the U.S. answers it.
  if (/\b(legally|authori[sz]ed|eligible|permitted|able)\b[^?]{0,40}\bwork in (the )?(united states|usa|u s a|u s|us)( of america)? (or|and or) [a-z]/.test(q) && !/\b(and|both)\b[^?]{0,20}\b(canada|mexico|united kingdom|uk)\b[^?]{0,10}\b(both|each)\b/.test(q)) {
    const authorized = truthy(profile?.work_authorized) || /\b(united states|u s citizen|us citizen|american|green card|permanent resident)\b/i.test(String(profile?.citizenship ?? ""));
    const needs = truthy(profile?.needs_sponsorship);
    const sponsorAsked = /\bsponsor/.test(q);
    if (authorized && (!sponsorAsked || falsy(profile?.needs_sponsorship) || profile?.needs_sponsorship === false)) {
      const a = pick(true);
      if (a) return { answer: a, rule: "workauth-either", why: "the owner's rule (6 Dec 2026): authorized to work in the United States, from onboarding, answers \"the United States or ...\"" };
    }
    if (needs && sponsorAsked) return null;
  }

  // 9b. Sponsorship needed to work in "the US or Canada": the member's own U.S. answer (onboarding), No where they
  // need none.
  if (/\bsponsor\w*/.test(q) && /\b(united states|usa|u s a|u s|us)( of america)? (or|and or) [a-z]/.test(q) && /\b(require|need)\b/.test(q) && !/\bwithout\b/.test(q)) {
    if (falsy(profile?.needs_sponsorship)) {
      const a = pick(false);
      if (a) return { answer: a, rule: "sponsorship-either", why: "the owner's rule (6 Dec 2026): no sponsorship needed in the United States, from onboarding, answers \"the US or ...\"" };
    }
  }

  // 7. Security clearance: held, and eligible to obtain one.
  if (/\bclearance\b/.test(q)) {
    const onRecord = /\b(security clearance|clearance|secret|top secret|ts sci|public trust|polygraph)\b/.test(record);
    if (/\b(eligible|able|qualify|qualified)\b[^?]{0,40}\b(obtain|get|receive|be granted|hold|maintain)\b/.test(q) && /\b(requires?|need|must be)\b[^?]{0,20}\b(u s|us|united states) citizen/.test(q)) {
      const citizen = /\b(united states|u s|us citizen|american)\b/i.test(norm(profile?.citizenship ?? "")) && !/\bnot\b/.test(norm(profile?.citizenship ?? ""));
      if (citizen) { const a = pick(true); if (a) return { answer: a, rule: "clearance-eligible", why: "the owner's rule (6 Dec 2026): a U.S. citizen, and the question says citizenship is what it needs" }; }
      return null;
    }
    if (!onRecord && recordKnown(profile, roles) && /\b(hold|have|possess|currently|active|current|which|select|do you)\b/.test(q) && !/\b(willing|obtain|apply for|be able to get|eligible)\b/.test(q)) {
      const none = lines.length ? (lines.find((l) => /^\s*(none|no|n\/?a|not applicable|i do not|i don'?t|no clearance|i have no|i currently do not)\b/i.test(String(l))) ?? null) : "No";
      if (none) return { answer: none, rule: "clearance-none", why: "the owner's rule (6 Dec 2026): the résumé names no clearance, so none is held" };
    }
  }

  // 8. A government official or employee, or acting as one.
  if (/\b(government|governmental|public|state owned|elected|foreign)\s+(official|officials|officer|employee|employees|servant)\b|\bpolitically exposed\b|\bas an? (government|public) (employee|official)\b/.test(q)
      && EXP_ASKED_YN.test(q) && !GOVERNMENT_ON_RECORD.test(record)) {
    const a = pick(false);
    if (a) return { answer: a, rule: "government", why: "the owner's rule (6 Dec 2026): the record shows no public employment, so the member is not, and has not acted as, a government official" };
  }

  // 8b. Military service, current or former, asked yes or no (a beta tester's round, 6 Dec 2026): No unless the
  // record shows service. Never the self-identification list (a protected veteran's status keeps its own decline).
  // ("[Employer] values military service. You are encouraged to share whether you have served in the military": an
  // Oracle form's wording of the same question, 6 Dec 2026.)
  if ((EXP_ASKED_YN.test(q) || /\b(share|tell us|indicate|let us know|state|confirm)( with us)? (whether|if) you (have )?(ever )?(served|serve|are serving|are a (current|former))\b/.test(q)) && /\b(military|armed forces|u s military|service member|servicemember|national guard|reserves?)\b/.test(q) && /\b(current|former|served|serve|serving|member|active duty|ever)\b/.test(q)
      && !/\b(spouse|family|relative|dependent|protected veteran|disabled veteran|veteran status)\b/.test(q)
      && recordKnown(profile, roles) && !/\b(army|navy|air force|marine corps|marines|coast guard|national guard|military|armed forces|veteran|usmc|usaf|usn|reserves?)\b/.test(record)) {
    const a = pick(false);
    if (a) return { answer: a, rule: "military", why: "the owner's rule (6 Dec 2026): the record shows no military service" };
  }

  // 8c. Employment by a client, customer, vendor or competitor of this employer (a disclosure question): No; the
  // record names no such relationship (the owner's rule: not on the résumé, so No).
  if (/\b(have|had|are|were|do|did) you\b/.test(q) && /\b(employed|worked|work) (by|for|at) (an?|any) (organization|organisation|company|entity|firm|business)\b[^?]{0,80}\b(client|customer|vendor|supplier|partner|competitor)s?\b/.test(q)) {
    const a = pick(false);
    if (a) return { answer: a, rule: "client-disclosure", why: "the owner's rule (6 Dec 2026): the record shows no employment by a client, customer, vendor or competitor of the employer" };
  }

  // 10. Where the member would work.
  const where = lines.length ? null : locationsOfInterest(question, { city: profile?.city, state: profile?.state, postingLocation: posting?.location ?? "" });
  if (where) return { answer: where, rule: "locations", why: "the owner's rule (6 Dec 2026): the member's own town and the posting's" };

  // 6a. Managing people, from the record's managerial roles (MGMT): Yes, with their years, where the record shows them
  // (and any field named beside it); No, or 0, where it does not. The rest of EXP_NOT's list still stands aside.
  if (recordKnown(profile, roles) && MGMT.test(q) && !EXP_NOT.test(q.replace(new RegExp(MGMT.source, "g"), " ")) && !/\b(as|working as|employed as|worked as) an? [a-z]/.test(q) && !priorEmploymentNames(question, profile?.posting_company ?? "") && (EXP_WORDS.test(q) || YEARS_COUNT.test(q))) {
    const field = experienceDomain(question).filter((w) => !MGMT_WORDS.has(w));
    const rows = (roles ?? []).filter((r) => r?.title);
    const managerial = rows.filter((r) => managesPeople(r.title));
    const shown = (managerial.length > 0 || managesPeople(record)) && field.every((w) => shows(record, w));
    const inField = field.length ? managerial.filter((r) => field.every((w) => shows(recordText({}, [r]), w))) : managerial;
    if (YEARS_COUNT.test(q)) {
      if (!managerial.length && managesPeople(record)) return null;
      const n = shown ? yearsIn(inField.length ? inField : managerial) : 0;
      if (n == null) return null;
      const a = lines.length ? yearsLine(lines, n) : String(n);
      return a ? { answer: a, rule: shown ? "experience-years" : "experience-absent", why: `the owner's rule (6 Dec 2026): managing people read off the résumé's managerial roles${field.length ? ` in ${field.slice(0, 3).join(", ")}` : ""}` } : null;
    }
    if (EXP_ASKED_YN.test(q)) {
      // A "managed ..." line under no managerial title is not plain enough to say Yes or No for the member.
      if (!managerial.length && managesPeople(record)) return null;
      // "At least 2 years", "5+ years": the managerial roles' own years against the number asked.
      const asked = q.match(/\b(?:at least|minimum of|min(?:imum)?|over|more than)?\s*(\d{1,2})\s*\+?\s*(?:or more\s+)?(?:years?|yrs)\b/);
      const enough = shown && asked ? (yearsIn(inField.length ? inField : managerial) ?? 0) >= Number(asked[1]) : shown;
      const a = pick(enough);
      if (a) return { answer: a, rule: enough ? "experience-shown" : "experience-absent", why: `the owner's rule (6 Dec 2026): ${enough ? "the résumé shows managerial roles" : shown ? `the résumé's managerial roles are fewer than ${asked?.[1]} years` : "not on the résumé, so No"}${field.length ? ` (${field.slice(0, 3).join(", ")})` : ""}` };
    }
  }

  // 6. Experience the record does not show.
  // Not "as a <title>" (years in a job title are the engine's own, read off the titles: resolveall.mjs roleYears).
  if (recordKnown(profile, roles) && !EXP_NOT.test(q) && !/\b(as|working as|employed as|worked as) an? [a-z]/.test(q) && !priorEmploymentNames(question, profile?.posting_company ?? "")) {
    const domain = experienceDomain(question);
    // "How many years of sales experience do you have?": no domain beyond selling itself, read off the sales roles.
    if (domain.length || (YEARS_COUNT.test(q) && /\b(sell|selling|sold|sales)\b/.test(q))) {
      const seen = domain.filter((w) => shows(record, w));
      if (YEARS_COUNT.test(q) && /\b(experience|selling|sold|worked|working)\b/.test(q)) {
        if (!seen.length && !(domain.length === 0)) {
          const a = lines.length ? yearsLine(lines, 0) : "0";
          if (a) return { answer: a, rule: "experience-absent", why: `the owner's rule (6 Dec 2026): the résumé shows none of ${domain.slice(0, 4).join(", ")}` };
          return null;
        }
        // The dated roles that show it; else, where the question is about selling, the dated sales roles.
        const rows = (roles ?? []).filter((r) => r?.title);
        const own = rows.filter((r) => { const t = recordText({}, [r]); return seen.some((w) => shows(t, w)); });
        const sales = /\b(sell|selling|sold|sales)\b/.test(q) ? rows.filter((r) => /\b(sales|account (executive|manager|director)|business development|bdr|sdr|ae)\b/i.test(String(r.title))) : [];
        const n = yearsIn(own.length ? own : sales);
        if (n == null) return null;
        const a = lines.length ? yearsLine(lines, n) : String(n);
        return a ? { answer: a, rule: "experience-years", why: `the owner's rule (6 Dec 2026): read off the résumé's dated roles (${own.length ? "the roles that show it" : "the sales roles"})` } : null;
      }
      if (EXP_ASKED_YN.test(q) && EXP_WORDS.test(q) && !seen.length) {
        const a = pick(false);
        if (a) return { answer: a, rule: "experience-absent", why: `the owner's rule (6 Dec 2026): not on the résumé, so No (it shows none of ${domain.slice(0, 4).join(", ")})` };
      }
    }
  }
  return null;
}

const plainLine = (l) => String(l ?? "").replace(/[​-‍⁠﻿]/g, "").trim();
const NEGATIVE = /\b(do not|don'?t|disagree|decline|refuse|not|no)\b/i;

/** Whether the member's own standing answer to a consent is No. */
function standingNo(profile = {}, key) {
  const e = profile?.standing_answers?.[key];
  const v = String((e && typeof e === "object" ? e.value : e) ?? "").trim().toLowerCase();
  return v === "no";
}

/** "Would you like to opt out of AI review?", "Selecting Yes will opt you out of automated screening": AI review. */
export function aiOptOutQuestion(question) {
  const q = norm(question);
  return /\bopt(ing|ed)? ?out\b/.test(q) && /\b(ai|artificial intelligence|automated|automation|automatic(ally)?|machine|algorithm\w*|software|tool|technology)\b/.test(q);
}

/** The list's line that keeps AI review on ("No", "I do not wish to opt out", "I consent to AI review"), or null. */
export function keepAiLine(lines = []) {
  const ls = (lines ?? []).map(plainLine);
  const i =
    ls.findIndex((l) => /^no\b/i.test(l)) >= 0 ? ls.findIndex((l) => /^no\b/i.test(l))
      : ls.findIndex((l) => /\b(do not|don'?t) (wish|want) to opt ?out\b|\b(remain|stay) opted in\b|\b(consent|agree|allow)\b/i.test(l) && !/\bopt ?out of\b/i.test(l.replace(/\b(do not|don'?t) (wish|want) to opt ?out of\b/i, "")));
  return i >= 0 ? lines[i] : null;
}

/** "Do you consent to ...", "I consent to ...", "Do you authorize ...", "Do you agree to the privacy policy / processing ...". */
export function consentQuestion(question) {
  const q = norm(question);
  if (!q || /\b(withdraw|revoke)\b/.test(q)) return false;
  return /\bconsent\b/.test(q) || /\b(do you|i) (hereby )?authori[sz]e\b/.test(q) || /\bagree to (the )?(terms|privacy|processing|policy|policies|use of|collection|sharing|storage|retention|recording|background|drug|ai|automated|communications?|text|sms|email)\b/.test(q)
    // Agreements an employer requires to apply (consent to all covers them; without it they are the member's).
    || /\bagree to (resolve|submit|binding|(the |an? )?arbitrat\w*|(the |an? )?non ?compete|(the |an? )?non ?solicit\w*|(the |an? )?confidentiality|sign\w* electronically|(an? |the )?electronic signature|e ?sign\w*)\b/.test(q);
}

/** The list's line that gives consent ("Yes", "I agree", "I consent", "I acknowledge"), or null. */
export function yesLine(lines = []) {
  const ls = (lines ?? []).map(plainLine);
  const i = ls.findIndex((l) => /^yes\b/i.test(l)) >= 0
    ? ls.findIndex((l) => /^yes\b/i.test(l))
    : ls.findIndex((l) => /\b(agree|accept|consent|acknowledge|authori[sz]e|certify|confirm|understand|i do)\b/i.test(l) && !NEGATIVE.test(l));
  return i >= 0 ? lines[i] : null;
}

/**
 * "Have you previously interviewed with us / with Acme?" (and "If yes, when and for which role?"). Never a question
 * about an interview being scheduled now, or about being willing to interview. Pure.
 */
export function interviewedQuestion(question) {
  const q = norm(question);
  if (!q || /\b(willing|available|able|schedule|scheduling|upcoming|next step|video|virtual|in person|onsite|on site)\b/.test(q)) return null;
  if (/^(if (yes|so))\b/.test(q) && /\binterview/.test(q)) return { followUp: true };
  const asks = /\b(have|had|did) you (ever )?(previously |already |formerly |once )?(interviewed|interview|been interviewed)\b/.test(q) || /\b(previously|prior|past|before) (interviewed|interview(s|ed)?)\b/.test(q) || /\binterviewed (with|at|for) (us|this|our)\b/.test(q);
  return asks ? { followUp: false } : null;
}

/**
 * The preferred way to be contacted is email ("Email", or the list's email line), and the email to use is the one on
 * the panel. Not a question about consenting to texts or marketing, nor about another person's email. Pure.
 */
export function contactAnswer(question, { profile = {}, lines = [] } = {}) {
  const q = norm(question);
  if (!q || /\b(consent|agree|opt|subscribe|marketing|newsletter|text messages?|sms|reference|referr\w*|emergency|manager|supervisor|recruiter)\b/.test(q)) return null;
  const method = /\b(preferred|best|primary) (method|way|mode|means|channel)\b[^?]{0,30}\bcontact|\bhow (would|do|should) (you )?(prefer|like|want) (to be|us to|we) (contacted|contact|reach)|\bcontact (preference|method)\b|\bpreferred contact\b|\bhow (should|can|may) we (contact|reach) you\b/.test(q);
  if (method) {
    if (!lines.length) return "Email";
    return (lines ?? []).find((l) => /\be-?mail\b/i.test(String(l))) ?? null;
  }
  const which = /\b(what|which|best|preferred|primary)\b[^?]{0,30}\be ?mail( address)?\b|\be ?mail( address)? (we|to) (should|can|may)? ?(use|contact|reach)\b/.test(q);
  const mail = String(profile?.email ?? "").trim();
  if (which && !lines.length && /@/.test(mail)) return mail;
  return null;
}
