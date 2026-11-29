// Postings found on the major job boards — LinkedIn, Indeed, ZipRecruiter,
// Monster, Glassdoor — and the only routes this program may take with them.
//
// What each board permits a third party acting for a candidate is in
// docs/BOARDS.md, with its sources. In short (29 Nov 2026): none of them
// offers a candidate-authorised API or connector that applies for the
// person, and every one of them forbids bots and automated access to its
// site and to a person's account there. So this program never signs in to a
// board, never stores a board sign-in or session, never opens or reads a
// board's page, and never presses a board's Easy Apply, Indeed Apply,
// 1-Click Apply or Monster Apply: there is no code here that could. What it
// may do with a posting it has learned of:
//
//  1. the direct route: the employer's own application — the ATS or the
//     careers page the posting points to — found without opening the board
//     (an "apply" address already on the posting that is the employer's, an
//     employer address carried inside a board redirect we already hold, the
//     same role already read from the employer's own public feed, an
//     employer address the posting's own text names, or the same role on
//     the employer's own list at the hiring system we know it uses). The
//     existing engine then applies there, as for any employer posting.
//  2. otherwise the hand-off: the posting goes to the person's own "apply
//     yourself" list with the tailored resume and the answers they have
//     verified ready, and one link that opens the posting for them.
//
// Pure: nothing read, written or printed here. boardpass.mjs runs it over a
// person's postings; apply.mjs and the extension use boardOf() as a guard.
import { employerKey, roleKey, placeKey, sameRoleNear, sameEmployerNear, samePlaceNear, employerForms, postingNumber, canonicalUrl } from "./samejob.mjs";
import { factClass, FACT_ITEM, PERSON_TOPIC } from "./factgate.mjs";
import { questionKey } from "./normalize.mjs";

export const BOARDS = ["linkedin", "indeed", "ziprecruiter", "monster", "glassdoor"];

/**
 * Each board's own domains, the one list everything is held to: the hosts
 * below, the database's refusal of a stored board sign-in (migration
 * 20261130200000, public.is_board_host), the panel's (src/lib/boardhosts.ts)
 * and the extension's (extension/background.js, manifest.json). unit.mjs
 * fails the build where any of them differs. A host is a board's where it
 * is one of these or ends in a dot and one of these.
 */
export const BOARD_DOMAINS = {
  linkedin: ["linkedin.com"],
  indeed: ["indeed.com", "indeed.ca", "indeed.co.uk", "indeed.com.au", "indeed.co.in", "indeed.de", "indeed.fr", "indeed.ie", "indeed.nl", "indeed.es", "indeed.it", "indeed.jp", "indeed.com.br", "indeed.com.mx", "indeed.ch", "indeed.at", "indeed.be", "indeed.com.sg", "indeed.co.nz", "indeed.co.za"],
  ziprecruiter: ["ziprecruiter.com", "ziprecruiter.ca", "ziprecruiter.co.uk", "ziprecruiter.ie", "ziprecruiter.de", "ziprecruiter.fr", "ziprecruiter.in", "ziprecruiter.com.au", "ziprecruiter.co.nz"],
  monster: ["monster.com", "monster.ca", "monster.co.uk", "monster.ie", "monster.de", "monster.fr", "monster.nl", "monster.be", "monster.at", "monster.ch", "monster.se", "monster.lu", "monster.it", "monster.es"],
  glassdoor: ["glassdoor.com", "glassdoor.ca", "glassdoor.co.uk", "glassdoor.com.au", "glassdoor.co.in", "glassdoor.de", "glassdoor.fr", "glassdoor.ie", "glassdoor.nl", "glassdoor.es", "glassdoor.it", "glassdoor.com.br", "glassdoor.com.mx", "glassdoor.ch", "glassdoor.at", "glassdoor.be", "glassdoor.sg", "glassdoor.co.nz", "glassdoor.com.ar", "glassdoor.com.hk"],
};
/** Every board domain, in one list. */
export const ALL_BOARD_DOMAINS = BOARDS.flatMap((b) => BOARD_DOMAINS[b]);

const onDomain = (host, d) => host === d || host.endsWith(`.${d}`);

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
  glassdoor: {
    label: "Glassdoor",
    search: "none: Glassdoor offers no job-search API or connector to third parties",
    apply: "not permitted: an application made on Glassdoor is submitted through Indeed's services under Indeed's terms, and Glassdoor's terms forbid robots and automated access",
    account: "never: no sign-in, no session, no page opened",
  },
};

/**
 * Two things kept apart, here, in the reports (boardreport.mjs) and in
 * docs/BOARDS.md, so that neither is ever read as the other:
 *
 *  - SUBMISSION ON A BOARD (pressing a board's own apply for a person): not
 *    supported on any board, by rule and by construction. There is no code
 *    in this repository that opens, fills or presses a board's page.
 *  - INTEGRATIONS: what does work with a board, each named with exactly
 *    what it does, the switches it needs, and how its state is measured.
 */
export const BOARD_SUBMISSION = "unsupported";
export const BOARD_INTEGRATIONS = [
  {
    board: "ziprecruiter",
    key: "search",
    what: "read-only job search through ZipRecruiter's own connector for assistants (one tool, search_jobs; no account, no key)",
    gives: "employers' names for the person's titles near them; each is then resolved to its own careers site. No posting is taken from it and nothing is applied to on it",
    switches: ["the person's own: ziprecruiter among their search sources (off by default)", "the owner's: repository variable ZIPRECRUITER=on (off by default)"],
    measured: "every run that asks it records its answer (answered, refused at the door, limited, unreachable) in board_search_log; boardreport.mjs prints the tally",
  },
];
/** What each board has besides: "working" only where an integration above is, else "none". */
export const integrationsOf = (board) => BOARD_INTEGRATIONS.filter((i) => i.board === board);

const hostOf = (raw) => {
  try {
    const u = new URL(String(raw ?? "").trim());
    return /^https?:$/.test(u.protocol) ? u.hostname.toLowerCase() : null;
  } catch {
    return null;
  }
};

/** The board an address is on (linkedin, indeed, ziprecruiter, monster, glassdoor), or null. */
export function boardOf(raw) {
  const host = hostOf(raw);
  if (!host) return null;
  return BOARDS.find((b) => BOARD_DOMAINS[b].some((d) => onDomain(host, d))) ?? null;
}

/**
 * The board a stored sign-in's host is on, or null: a bare host
 * ("linkedin.com", "secure.indeed.com:443") or a whole address, as
 * site_accounts.host has held both. A board's sign-in is never stored
 * (migration 20261130200000 refuses it in the database too).
 */
export function boardOfHost(raw) {
  const t = String(raw ?? "").trim().toLowerCase().replace(/^[a-z][a-z0-9+.-]*:\/\//, "").replace(/^[^/@]*@/, "").replace(/[/:?#].*$/, "").replace(/\.+$/, "");
  if (!t) return null;
  return BOARDS.find((b) => BOARD_DOMAINS[b].some((d) => onDomain(t, d))) ?? null;
}

/** Whether a posting was found on a board: by its system, its source, or either address. */
export function boardOfPosting(job) {
  const named = [job?.ats, job?.source].map((v) => String(v ?? "").toLowerCase()).find((v) => BOARDS.includes(v));
  return named ?? boardOf(job?.url) ?? boardOf(job?.apply_url) ?? null;
}

/**
 * The board whose sign-in a write to site_accounts would store or change
 * (or null): a row of the body whose host is a board's, or an update aimed
 * at a board's host. apply.mjs refuses such a write before it is sent; the
 * database refuses it too. Removing a row is never refused.
 */
export function boardSignInWrite(path, method, body) {
  const m = String(method ?? "GET").toUpperCase();
  if (!/^site_accounts\b/.test(String(path ?? "")) || m === "GET" || m === "DELETE") return null;
  let rows = [];
  try { const parsed = typeof body === "string" ? JSON.parse(body) : body; rows = Array.isArray(parsed) ? parsed : parsed ? [parsed] : []; } catch { rows = []; }
  for (const r of rows) {
    const b = boardOfHost(r?.host);
    if (b) return b;
  }
  const aimed = String(path).match(/[?&]host=(?:eq|ilike|like)\.([^&]+)/);
  if (aimed) {
    let h = aimed[1];
    try { h = decodeURIComponent(h); } catch { /* as it is */ }
    return boardOfHost(h.replace(/\*/g, ""));
  }
  return null;
}

// The parameters a board's "apply on company site" redirect carries the
// employer's own address in. Read from an address already held; the board is
// never asked.
const CARRIERS = ["url", "dest", "destination", "redirect", "redirect_url", "redirecturl", "target", "to", "u", "applyurl", "apply_url", "externalapplyurl", "jobapplyurl"];
// The wider reading (routeFor's `wider`): more of the names redirects are
// known to use. A value is only ever taken where it is itself a web address.
const CARRIERS_WIDE = [...CARRIERS, "redirect_uri", "redirecturi", "redirect_to", "redirectto", "goto", "link", "joburl", "job_url", "applylink", "apply_link",
  "applicationurl", "application_url", "companyurl", "company_url", "employerurl", "employer_url", "clickurl", "click_url", "targeturl", "target_url",
  "desturl", "dest_url", "rurl", "adurl", "landing", "landingpage", "landing_page", "externalurl", "external_url", "exturl", "ext_url", "out",
  "originalurl", "original_url", "continue", "next", "returnurl", "return_url", "returnto", "return_to"];
// A page of jobs or of one job, by its address.
const LIKE_AN_APPLICATION = /\/(jobs?|careers?|apply|application|positions?|openings?|vacanc|requisitions?|postings?|opportunit|recruit|hiring|employment|join)/i;
// What a carried address must not be: a picture, a script, a style sheet.
const NOT_A_PAGE = /\.(png|jpe?g|gif|svg|webp|ico|css|js|mjs|woff2?|ttf|mp4|pdf)$/i;

/** A value as the web address it writes, however it was wrapped: percent-encoded (thrice at most) or base64; null where it is none. */
function unwrapAddress(v, wide) {
  let val = String(v ?? "").trim();
  // The reading before: encoded once or twice more. The wider one: thrice, however deep the "%" itself is encoded.
  const encoded = wide ? /^https?%(25)*3A/i : /^https?%3A/i;
  for (let i = 0; i < (wide ? 3 : 2) && encoded.test(val); i++) {
    try { val = decodeURIComponent(val); } catch { break; }
  }
  if (wide && !/^https?:/i.test(val) && /^[A-Za-z0-9+/_-]{16,}={0,2}$/.test(val)) {
    try {
      const text = Buffer.from(val.replace(/-/g, "+").replace(/_/g, "/"), "base64").toString("utf8");
      if (/^https?:\/\/[^\s]+$/i.test(text)) val = text;
    } catch { /* not base64 */ }
  }
  if (!hostOf(val)) return null;
  try { if (wide && NOT_A_PAGE.test(new URL(val).pathname)) return null; } catch { return null; }
  return val;
}

/**
 * The employer's address carried inside a board redirect, where the
 * redirect names it (or null): decoded, http(s) only, and itself not a board.
 * With `wide`, also: more parameter names, an address written in base64,
 * one after the "#", one written into the path ("/redirect/https%3A…"), and
 * a carried address that is itself a redirect naming an address on a hiring
 * system (a click tracker between the board and the employer) is followed
 * to that one. Decoded only: nothing is ever asked of any of these hosts.
 */
export function carriedAddress(raw, opts = 0) {
  const depth = typeof opts === "number" ? opts : (opts?.depth ?? 0);
  const wide = typeof opts === "object" && opts?.wide === true;
  if (depth > 2 || !boardOf(raw)) return null;
  let u;
  try { u = new URL(String(raw).trim()); } catch { return null; }
  const names = wide ? CARRIERS_WIDE : CARRIERS;
  const pairs = [...u.searchParams];
  if (wide && u.hash.length > 1) {
    // "#url=…" or "#/apply?url=…": the same names, after the "#".
    const frag = u.hash.slice(1);
    try { pairs.push(...new URLSearchParams(frag.includes("?") ? frag.slice(frag.indexOf("?") + 1) : frag)); } catch { /* not pairs */ }
  }
  const take = (val, plain) => {
    if (boardOf(val)) return carriedAddress(val, { depth: depth + 1, wide });
    if (!wide) return val;
    const to = throughTracker(val);
    // What only the wider reading finds must look like an application: on a
    // hiring system, or a page of jobs. A link to an employer's front page
    // (or anything else a parameter happens to carry) is not one.
    return plain || systemOf(to) || LIKE_AN_APPLICATION.test(to) ? to : null;
  };
  const query = u.searchParams.size ?? [...u.searchParams].length;
  let n = 0;
  for (const [k, v] of pairs) {
    const inQuery = n++ < query;
    if (!names.includes(k.toLowerCase())) continue;
    const val = unwrapAddress(v, wide);
    if (!val) continue;
    // As the reading before took it: a name it knew, in the query, written plainly.
    const plain = inQuery && CARRIERS.includes(k.toLowerCase()) && /^https?(:|%3A)/i.test(String(v).trim());
    const got = take(val, plain);
    if (got) return got;
  }
  if (wide) {
    // An address written into the path: "/redirect/https%3A%2F%2F…" or "/out/https://…".
    const m = (u.pathname + u.search).match(/\/(https?(?:%3A|:)(?:%2F|\/){1,2}.+)$/i);
    const val = m ? unwrapAddress(/^https?%/i.test(m[1]) ? m[1] : m[1].replace(/^(https?:)\/(?!\/)/i, "$1//"), true) : null;
    if (val) {
      const got = take(val, false);
      if (got) return got;
    }
  }
  return null;
}

/** A carried address that is itself a redirect naming an address on a hiring system: that one; otherwise the address as it is. */
function throughTracker(val) {
  let u;
  try { u = new URL(val); } catch { return val; }
  if (systemOf(val)) return val;
  for (const [k, v] of u.searchParams) {
    if (!CARRIERS_WIDE.includes(k.toLowerCase())) continue;
    const inner = unwrapAddress(v, true);
    if (inner && !boardOf(inner) && systemOf(inner)) return inner;
  }
  return val;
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
/** The same role by the wider reading (samejob.mjs): employer, role and place each under another listing's dress. */
export const sameRoleWide = (a, b) =>
  sameEmployerNear(a.company, b.company) && sameRoleNear(a.title, b.title, a.location, b.location, a.employment_type, b.employment_type) && samePlaceNear(a.location, b.location);

// One already applied to is the answer; then one on its way; then the newest.
const rank = (o) => (o.applied_at ? 0 : ["applying", "queued"].includes(o.status) ? 1 : 2);
const best = (hits) => [...hits].sort((a, b) => rank(a) - rank(b) || String(b.found_at ?? "").localeCompare(String(a.found_at ?? "")))[0];

/** The same role read from the employer's own portal, among the person's postings (or null). */
export function employerPosting(job, others = []) {
  const hits = (others ?? []).filter((o) => o && o.id !== job.id && !boardOfPosting(o) && sameRole(job, o));
  return hits.length ? best(hits) : null;
}

/**
 * The same, by the wider reading. Where that reading finds the role at two
 * of the employer's places, or two of its roles, it has not found one job:
 * null, and the posting goes on to the next way.
 */
export function employerPostingNear(job, others = []) {
  const hits = (others ?? []).filter((o) => o && o.id !== job.id && !boardOfPosting(o) && sameRoleWide(job, o));
  if (!hits.length) return null;
  const jobs = new Set(hits.map((o) => `${roleKey(o.title)}|${placeKey(o.location)}`));
  // Several rows of one job (re-listed, or read twice) are one; two jobs are not.
  if (jobs.size > 1 && new Set(hits.map((o) => placeKey(o.location)).filter(Boolean)).size > 1) return null;
  return best(hits);
}

// A posting of its own on a hiring system: its number, or the long id its system gives it.
const ONE_POSTING = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}|\/jobs?\/[A-Za-z0-9_-]*\d{3,}|\/(o|j|p)\/[A-Za-z0-9_-]{6,}/i;

/** Whose list an address on a hiring system is: the employer's name there, as its system writes it (or null). */
export function tenantOf(raw) {
  let u;
  try { u = new URL(String(raw)); } catch { return null; }
  const host = u.hostname.toLowerCase();
  const seg = u.pathname.split("/").filter(Boolean);
  const first = host.split(".")[0];
  const sys = systemOf(raw);
  if (!sys) return null;
  if (sys === "workday") return /^wd\d+$/.test(first) ? (seg[seg.indexOf("recruiting") + 1] ?? null) : first;
  if (["greenhouse", "lever", "ashby", "smartrecruiters", "workable", "jobvite"].includes(sys)) {
    const named = u.searchParams.get("for");
    const own = !/^(boards|job-boards|boards-api|jobs|api|apply|careers|www|app)$/.test(first) && host.split(".").length > 2 ? first : null;
    return (named ?? own ?? seg.find((x) => !/^(embed|job_app|jobs?|v\d|postings|companies|j|o)$/i.test(x)) ?? null)?.toLowerCase() ?? null;
  }
  // "careers-acme.icims.com": the employer's name after the system's own prefix.
  const own = first.replace(/^(careers|jobs|external|internal|uscareers|apply|recruiting)-/, "");
  return /^(www|jobs|careers|apply|recruiting|secure|app)$/.test(own) ? null : own;
}

const compact = (t) => String(t ?? "").toLowerCase().replace(/[^a-z0-9]+/g, "");

/** Whether a hiring system's list is plausibly this employer's: its name there is the employer's, or the one on record for it. */
export function tenantIsEmployers(raw, company, tenants = []) {
  const t = compact(tenantOf(raw));
  if (t.length < 3) return false;
  const forms = employerForms(company);
  // The employer's name, with at most what a system adds after it ("acmecareers", "acme2"): never a name that only begins the same.
  if (forms.some((f) => f.length >= 3 && (f === t || (t.startsWith(f) && /^(careers?|jobs|inc|llc|corp|co|group|usa|us|hq|external|ext|\d{1,3})$/.test(t.slice(f.length)))))) return true;
  return (tenants ?? []).some((x) => compact(x.token) === t && systemOf(raw) === x.ats && sameEmployerNear(x.name, company));
}

/**
 * The employer's own application named in the posting's own text (a feed's
 * copy of the posting, held already; never a board's page): one address on
 * a hiring system, of one posting, on a list that is plausibly this
 * employer's. Two different ones, or none: null. The text is what somebody
 * else wrote, so nothing in it is taken but such an address.
 */
export function textAddress(job, tenants = []) {
  const text = String(job?.description ?? "").slice(0, 20_000);
  if (!text) return null;
  const found = new Map();
  for (const m of text.matchAll(/https?:\/\/[^\s<>"'`)\]}]+/gi)) {
    if (found.size > 40) break;
    const at = m[0].replace(/[.,;:!?]+$/, "");
    if (!hostOf(at) || boardOf(at) || !systemOf(at)) continue;
    if (!ONE_POSTING.test(at) && !postingNumber(at)) continue;
    if (!tenantIsEmployers(at, job?.company, tenants)) continue;
    const key = canonicalUrl(at);
    if (key && !found.has(key)) found.set(key, at);
  }
  return found.size === 1 ? [...found.values()][0] : null;
}

export const WAIT_HOURS = 48;
/** The ways a board posting reaches the employer's own application, in the order they are tried. */
export const DIRECT_VIAS = ["apply_url", "posting_url", "redirect_param", "employer_posting", "employer_posting_near", "posting_text", "employer_tenant"];
/** Those the wider reading adds (migration 20261130200500 lets board_routes keep them). */
export const WIDER_VIAS = ["employer_posting_near", "posting_text", "employer_tenant"];

/**
 * The route for one board posting, from what is already on record:
 *   { route: "direct", via, url, ats }          — the employer's own application, at this address
 *   { route: "direct", via: "employer_posting", job_id } — the same role, read from the employer's feed
 *   { route: "pending", reason }                — the employer is known; its own feed is read first
 *   { route: "handoff", reason }                — the person applies themselves, everything ready
 * `known` is the set of employerKey()s of employers watched or waiting to be resolved.
 *
 * With `wider` (off unless asked): a redirect read more widely
 * (carriedAddress), the same role by the wider reading (employerPostingNear),
 * an employer address the posting's own text names (textAddress, `tenants`
 * the employers' hiring systems on record), the same role found on the
 * employer's own list at its hiring system (`finds`: job id to
 * { url, ats }, looked up by boardtenant.mjs), and an employer known under
 * another form of its name (`knownForms`).
 */
export function routeFor(job, { others = [], known = new Set(), now = Date.now(), wider = false, tenants = [], finds = null, knownForms = null } = {}) {
  const board = boardOfPosting(job);
  if (!board) return { route: "not_board" };
  for (const [field, via] of [["apply_url", "apply_url"], ["url", "posting_url"]]) {
    const at = String(job?.[field] ?? "").trim();
    if (hostOf(at) && !boardOf(at)) return { route: "direct", via, url: at, ats: systemOf(at) };
  }
  for (const field of ["apply_url", "url"]) {
    const carried = carriedAddress(job?.[field], { wide: wider });
    if (carried) return { route: "direct", via: "redirect_param", url: carried, ats: systemOf(carried) };
  }
  const same = employerPosting(job, others);
  if (same) return { route: "direct", via: "employer_posting", job_id: same.id };
  if (wider) {
    const near = employerPostingNear(job, others);
    if (near) return { route: "direct", via: "employer_posting_near", job_id: near.id };
    const named = textAddress(job, tenants);
    if (named) return { route: "direct", via: "posting_text", url: named, ats: systemOf(named) };
    const found = finds?.get?.(job.id) ?? null;
    if (found?.url && hostOf(found.url) && !boardOf(found.url)) return { route: "direct", via: "employer_tenant", url: found.url, ats: found.ats ?? systemOf(found.url) };
  }
  const age = (now - Date.parse(job?.found_at ?? "")) / 3_600_000;
  const isKnown = known.has(employerKey(job?.company)) || (wider && knownForms && employerForms(job?.company).some((f) => knownForms.has(f)));
  if (isKnown && Number.isFinite(age) && age < WAIT_HOURS) {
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
