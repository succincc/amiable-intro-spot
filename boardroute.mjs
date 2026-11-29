// Postings found on the major job boards — LinkedIn, Indeed, ZipRecruiter,
// Monster — and the only routes this program may take with them.
//
// What each board permits a third party acting for a candidate is in
// docs/BOARDS.md, with its sources. In short (29 Nov 2026): none of the four
// offers a candidate-authorised API or connector that applies for the
// person, and every one of them forbids bots and automated access to its
// site and to a person's account there. So this program never signs in to a
// board, never restores a board session, never opens or reads a board's
// page, and never presses a board's Easy Apply, Indeed Apply, 1-Click Apply
// or Monster Apply. What it may do with a posting it has learned of:
//
//  1. the direct route: the employer's own application — the ATS or the
//     careers page the posting points to — found without opening the board
//     (an "apply" address already on the posting that is the employer's, an
//     employer address carried inside a board redirect we already hold, or
//     the same role already read from the employer's own public feed). The
//     existing engine then applies there, as for any employer posting.
//  2. otherwise the hand-off: the posting goes to the person's own "apply
//     yourself" list with the tailored resume and the answers they have
//     verified ready, and one link that opens the posting for them.
//
// Pure: nothing read, written or printed here. boardpass.mjs runs it over a
// person's postings; apply.mjs and the extension use boardOf() as a guard.
import { employerKey, roleKey, placeKey } from "./samejob.mjs";
import { factClass, FACT_ITEM, PERSON_TOPIC } from "./factgate.mjs";
import { questionKey } from "./normalize.mjs";

export const BOARDS = ["linkedin", "indeed", "ziprecruiter", "monster"];

const HOSTS = {
  linkedin: /(^|\.)linkedin\.com$/,
  indeed: /(^|\.)indeed\.(com|ca|co\.uk|com\.au|co\.in|de|fr|ie|nl|es|it|jp|com\.br|com\.mx|ch|at|be|com\.sg|co\.nz|co\.za)$/,
  ziprecruiter: /(^|\.)ziprecruiter\.(com|ca|co\.uk)$/,
  monster: /(^|\.)monster\.(com|ca|co\.uk|ie|de|fr|nl|be|at|ch|se|lu|it|es)$/,
};

/**
 * What each board permits this program, as a third party acting for a
 * candidate (docs/BOARDS.md has the sources and their dates). Read by the
 * reporter and the hand-off's own label, so what is said about a board is
 * said in one place.
 */
export const BOARD_POLICY = {
  linkedin: {
    label: "LinkedIn",
    search: "none: no candidate job-search API or connector is offered to third parties",
    apply: "not permitted: Easy Apply and Apply Connect are LinkedIn's and its ATS partners', and the User Agreement forbids bots and automated activity",
    account: "never: no sign-in, no session, no page opened",
  },
  indeed: {
    label: "Indeed",
    search: "none for us: Indeed's own connector (beta, signed in) is offered only on AI platforms Indeed itself permits; the publisher search API is closed",
    apply: "not permitted: Indeed Apply is for employers and approved ATS partners, and the terms forbid automated systems, AI agents included, without written permission",
    account: "never: no sign-in, no session, no page opened",
  },
  ziprecruiter: {
    label: "ZipRecruiter",
    search: "permitted, read only: ZipRecruiter's own search for assistants (no account, no key); used only to learn which employers are hiring, and only with the person's switch on",
    apply: "not permitted: the connector has no apply tool, applying is finished on ZipRecruiter by the person, and the terms forbid automated access",
    account: "never: no sign-in, no session, no page opened",
  },
  monster: {
    label: "Monster",
    search: "none: Monster's job-search and apply APIs are for contracted partners and employers",
    apply: "not permitted: Monster's Easy Apply is a partner integration, not a candidate's tool",
    account: "never: no sign-in, no session, no page opened",
  },
};

const hostOf = (raw) => {
  try {
    const u = new URL(String(raw ?? "").trim());
    return /^https?:$/.test(u.protocol) ? u.hostname.toLowerCase() : null;
  } catch {
    return null;
  }
};

/** The board an address is on (linkedin, indeed, ziprecruiter, monster), or null. */
export function boardOf(raw) {
  const host = hostOf(raw);
  if (!host) return null;
  return BOARDS.find((b) => HOSTS[b].test(host)) ?? null;
}

/** Whether a posting was found on a board: by its system, its source, or either address. */
export function boardOfPosting(job) {
  const named = [job?.ats, job?.source].map((v) => String(v ?? "").toLowerCase()).find((v) => BOARDS.includes(v));
  return named ?? boardOf(job?.url) ?? boardOf(job?.apply_url) ?? null;
}

// The parameters a board's "apply on company site" redirect carries the
// employer's own address in. Read from an address already held; the board is
// never asked.
const CARRIERS = ["url", "dest", "destination", "redirect", "redirect_url", "redirecturl", "target", "to", "u", "applyurl", "apply_url", "externalapplyurl", "jobapplyurl"];

/**
 * The employer's address carried inside a board redirect, where the
 * redirect names it (or null): decoded, http(s) only, and itself not a board.
 */
export function carriedAddress(raw, depth = 0) {
  if (depth > 2 || !boardOf(raw)) return null;
  let u;
  try { u = new URL(String(raw).trim()); } catch { return null; }
  for (const [k, v] of u.searchParams) {
    if (!CARRIERS.includes(k.toLowerCase())) continue;
    let val = String(v ?? "").trim();
    for (let i = 0; i < 2 && /^https?%3A/i.test(val); i++) {
      try { val = decodeURIComponent(val); } catch { break; }
    }
    if (!hostOf(val)) continue;
    if (boardOf(val)) {
      const inner = carriedAddress(val, depth + 1);
      if (inner) return inner;
      continue;
    }
    return val;
  }
  return null;
}

// The application systems, by host, under the names the queue's lanes use
// (jobs.ats). An employer address on none of them is its own careers site:
// the general form-filler's ("none").
const SYSTEMS = [
  ["workday", /(^|\.)(myworkdayjobs\.com|myworkdaysite\.com)$/],
  ["greenhouse", /(^|\.)greenhouse\.io$/],
  ["lever", /(^|\.)lever\.co$/],
  ["ashby", /(^|\.)ashbyhq\.com$/],
  ["smartrecruiters", /(^|\.)smartrecruiters\.com$/],
  ["icims", /(^|\.)icims\.com$/],
  ["oracle", /(^|\.)(oraclecloud\.com|taleo\.net)$/],
  ["successfactors", /(^|\.)(successfactors\.(com|eu)|sapsf\.(com|eu))$/],
  ["workable", /(^|\.)workable\.com$/],
  ["ukg", /(^|\.)(ultipro\.com|ukg\.net)$/],
  ["adp", /(^|\.)(adp\.com|workforcenow\.adp\.com)$/],
  ["bamboohr", /(^|\.)bamboohr\.com$/],
  ["jazzhr", /(^|\.)applytojob\.com$/],
  ["jobvite", /(^|\.)jobvite\.com$/],
  ["recruitee", /(^|\.)recruitee\.com$/],
  ["teamtailor", /(^|\.)teamtailor\.com$/],
  ["pinpoint", /(^|\.)pinpointhq\.com$/],
  ["eightfold", /(^|\.)eightfold\.ai$/],
  ["paylocity", /(^|\.)paylocity\.com$/],
];

/** The application system an employer address is on, or null for the employer's own site. */
export function systemOf(raw) {
  const host = hostOf(raw);
  if (!host) return null;
  return SYSTEMS.find(([, re]) => re.test(host))?.[0] ?? null;
}

const REMOTE = /^\s*(remote|anywhere|united states|us|usa)\s*$/i;
const sameRole = (a, b) => {
  if (employerKey(a.company) !== employerKey(b.company) || !employerKey(a.company)) return false;
  if (roleKey(a.title) !== roleKey(b.title) || !roleKey(a.title)) return false;
  const pa = placeKey(a.location);
  const pb = placeKey(b.location);
  // One side saying nothing of its place, or only "Remote", is the same job
  // where the employer and the role are; two places named must agree.
  if (!pa || !pb || REMOTE.test(String(a.location ?? "")) || REMOTE.test(String(b.location ?? ""))) return true;
  return pa === pb;
};

/** The same role read from the employer's own portal, among the person's postings (or null). */
export function employerPosting(job, others = []) {
  const hits = (others ?? []).filter((o) => o && o.id !== job.id && !boardOfPosting(o) && sameRole(job, o));
  if (!hits.length) return null;
  // One already applied to is the answer; then one on its way; then the newest.
  const rank = (o) => (o.applied_at ? 0 : ["applying", "queued"].includes(o.status) ? 1 : 2);
  return [...hits].sort((a, b) => rank(a) - rank(b) || String(b.found_at ?? "").localeCompare(String(a.found_at ?? "")))[0];
}

export const WAIT_HOURS = 48;

/**
 * The route for one board posting, from what is already on record:
 *   { route: "direct", via, url, ats }          — the employer's own application, at this address
 *   { route: "direct", via: "employer_posting", job_id } — the same role, read from the employer's feed
 *   { route: "pending", reason }                — the employer is known; its own feed is read first
 *   { route: "handoff", reason }                — the person applies themselves, everything ready
 * `known` is the set of employerKey()s of employers watched or waiting to be resolved.
 */
export function routeFor(job, { others = [], known = new Set(), now = Date.now() } = {}) {
  const board = boardOfPosting(job);
  if (!board) return { route: "not_board" };
  for (const [field, via] of [["apply_url", "apply_url"], ["url", "posting_url"]]) {
    const at = String(job?.[field] ?? "").trim();
    if (hostOf(at) && !boardOf(at)) return { route: "direct", via, url: at, ats: systemOf(at) };
  }
  for (const field of ["apply_url", "url"]) {
    const carried = carriedAddress(job?.[field]);
    if (carried) return { route: "direct", via: "redirect_param", url: carried, ats: systemOf(carried) };
  }
  const same = employerPosting(job, others);
  if (same) return { route: "direct", via: "employer_posting", job_id: same.id };
  const age = (now - Date.parse(job?.found_at ?? "")) / 3_600_000;
  if (known.has(employerKey(job?.company)) && Number.isFinite(age) && age < WAIT_HOURS) {
    return { route: "pending", reason: "the employer is known; its own feed is read before this posting is handed to the person" };
  }
  return { route: "handoff", reason: `${BOARD_POLICY[board].label} takes this application only on its own site, and no employer address for it is on record` };
}

// ---------------------------------------------------------------------------
// The hand-off: what is ready for the person, from what they verified
// ---------------------------------------------------------------------------

// Never pre-answered, whatever is on file: self-identification, the person's
// history and status, and the numbers that are never typed (factgate.mjs,
// docs/DEFAULTS.md). Held for the person to answer on the board themselves.
const NEVER = /\b(gender|sex\b|race\b|ethnic|hispanic|latino|disab|veteran|pronoun|sexual orientation|transgender|criminal|convict|felon|arrest|ssn\b|social security|date of birth|birth ?date|dob\b|age\b|how old|terminat|fired\b|dismiss|discharged|non-?compete|restrictive|conflict of interest|clearance|previously (employed|worked)|former employee)/i;

const blank = (v) => v === null || v === undefined || String(v).trim() === "";
const link = (v) => (/^https?:\/\/\S+\.\S+/i.test(String(v ?? "").trim()) ? String(v).trim() : null);

/**
 * The record of one hand-off. Only what the person verified: their contact
 * details as they typed them, a default fact only where they confirmed it
 * or what they said implies it (factgate.mjs factClass), and the saved
 * answers they gave themselves (answer memory) — never a model's, never one
 * about another employer, never a self-identification or history question.
 * Everything else asked on the board is the person's to answer there.
 */
export function handoffRecord(job, profile = {}, answers = [], marks = [], now = new Date()) {
  // The board met on the way, where the posting itself is the employer's.
  const board = boardOfPosting(job) ?? (BOARDS.includes(job?.board) ? job.board : null);
  const p = profile ?? {};
  const ready = [];
  const own = (question, answer, from) => { if (!blank(answer)) ready.push({ question, answer: String(answer).trim(), from }); };
  own("Full name", p.full_name, "profile");
  own("Email", p.email, "profile");
  own("Phone", p.phone, "profile");
  own("City", p.city, "profile");
  own("State", p.state, "profile");
  own("LinkedIn profile", link(p.linkedin_url), "profile");
  own("Website or portfolio", link(p.portfolio_url), "profile");
  const toAnswer = [];
  for (const field of ["work_authorized", "needs_sponsorship", "over_18", "earliest_start", "willing_to_relocate"]) {
    const cls = factClass(field, p, marks, now);
    if (cls === "verified" || cls === "derived") own(FACT_ITEM[field], p[field], cls === "verified" ? "profile" : "profile, implied by what you said");
    else toAnswer.push(FACT_ITEM[field]);
  }
  const seen = new Set(ready.map((r) => questionKey(r.question)));
  const company = String(job?.company ?? "").toLowerCase().trim();
  for (const a of answers ?? []) {
    if (ready.length >= 30) break;
    if (a?.confirmed !== true || a?.generated === true || a?.reusable === false || blank(a?.answer)) continue;
    // Who said it (answers.provenance, migration 20261129110000): where the
    // record says, only the person's own; a rule's or a legacy row is not
    // an answer they verified.
    if (a && "provenance" in a && a.provenance !== "person") continue;
    const q = String(a.question ?? "").trim();
    const k = questionKey(q);
    if (!q || !k || seen.has(k)) continue;
    if (NEVER.test(q) || PERSON_TOPIC.test(k)) continue;
    // A saved answer that names an employer belongs to that employer.
    if (company && /\b(this|our) (company|employer|organization)\b/i.test(q)) continue;
    seen.add(k);
    own(q, a.answer, "your saved answer");
  }
  return {
    board,
    label: BOARD_POLICY[board]?.label ?? "the job board",
    open_url: String(job?.url ?? job?.apply_url ?? ""),
    resume: !blank(job?.tailored_resume) ? "tailored" : !blank(p.resume_text) ? "on file" : "none",
    ready,
    to_answer: toAnswer,
    note: "Open the posting and apply there yourself: this program never signs in to the board or presses its apply button for you. Your resume and the answers you verified are ready to copy.",
  };
}

/** The posting's own words for the person's list, as help_reason apply_yourself's note (last_error). */
export function handoffNote(job) {
  const label = BOARD_POLICY[boardOfPosting(job) ?? job?.board]?.label ?? "This job board";
  return `${label} takes this application only on its own site, and this program does not apply on job boards for you. Open the posting and apply yourself: your resume for it and the answers you verified are ready on the posting.`;
}
