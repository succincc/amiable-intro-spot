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
//
// The resolver (resolveall.mjs resolveLayers) reaches this only where nothing else answered: an answer the member
// gave (their answer bank, their standing answers, their confirmed statements) always comes first. Pure.

import { startAnswer, START_RULE_WHY } from "./startdefault.mjs";
import { termsKind } from "./formintel.mjs";
import { coveredByConsentAll } from "./consentall.mjs";
import { mayName } from "./employerfamily.mjs";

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
const NOT_PRIOR = /\b(authori[sz]\w*|sponsor\w*|visa|citizen\w*|eligible to work|legally|permit|clearance|convict\w*|terminat\w*|fired|discharg\w*|dismiss\w*|disciplin\w*|resign\w*|background|drug|licen[cs]\w*|years old|age of|at least \d+|experience|skills?|familiar|proficien\w*|applied|application|interview\w*|non ?compete|agreement|relative|family|related to)\b/;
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
    /\b(have|had|did) you (ever )?(previously |formerly |once |already )?(been )?(work(ed)?|employed|an? (employee|associate|team member|contractor|intern)|contract(ed)?|intern(ed)?)\b/.test(q) ||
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
  const STOP = "(?=\\s+(?:or any|or one|or a|or an|or its|or their|or compan|or subsidiar|or affiliat|or entit|or brand|or acquired|or (?:the |its )?parent|including|in the|in any|as an?|during|within|before|prior|since|at any|either|and (?:are|were|have|did))|$)";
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

/** Whether a name, or any distinctive word of it, appears on the résumé or the work history. Pure. */
export function namedOnRecord(name, resume = "", roles = []) {
  const text = ` ${norm(resume)} ${(roles ?? []).map((r) => norm(r?.company ?? "")).join(" ")} `;
  const n = norm(name);
  if (!n) return false;
  if (text.includes(` ${n} `)) return true;
  const words = n.split(" ").filter((w) => w.length >= 3 && !NOT_A_NAME.has(w));
  if (words.some((w) => text.includes(` ${w} `))) return true;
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
const GOVERNMENT_ON_RECORD = /\b(government|county|city of|state of|commonwealth of|department of|dept of|federal|municipal\w*|township|borough|school district|public schools?|u ?s army|army|navy|air force|marine corps|coast guard|national guard|postal service|usps|agency|authority|commission)\b/;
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
const RELATION = /\b(related to|relative of|close personal relationship|personal relationship|romantic\w* (relationship|involved|relationship with)|dating|married to)\b/;
const AT_EMPLOYER = /\b(work|works|worked|working|employ\w*|staff|associate|associates|team members?|director|directors|officer|officers|board|company|organi[sz]ation|firm|bank|here|subsidiar\w*|affiliat\w*|official|officials|position of authority|supervis\w*|report to|vendor|supplier|customer|client|competitor)\b/;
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
  const about = (family && AT_EMPLOYER.test(q)) || KNOWS.test(q) || REFERRED.test(q);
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
export function ownerRuleAnswer(question, { profile = {}, roles = [], company = "", lines = [] } = {}) {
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
    if (names.some((n) => namedOnRecord(n, stated, roles) || mayName(stated, n))) return null;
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
