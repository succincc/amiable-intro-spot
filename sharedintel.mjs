// sharedintel.mjs: reusable, validated, NON-personal intelligence learned
// from resolved problems, so the same problem is not put to a model twice
// (NEXUS, 3 Dec 2026). docs/NEXUS-INTELLIGENCE-2026-12-03.md.
//
// Three kinds, none of which carries anything about a person:
//   field     a form label's normal form -> the record field that fills it
//             ("given name" -> "first_name"); never the value typed
//   wording   a question's normal form -> the canonical question key it is
//             the same question as; never an answer (a similar question
//             does not necessarily take the same answer: the key only says
//             which rules read it, and guarded kinds are still the person's)
//   employer  an employer's own domain -> a public fact read on that domain
//             (careers page, hiring system), with the page it was read on
//
// An entry is offered with `shareable` (refused if it could carry anything
// personal), confirmed by independent sources with `confirm`, and used only
// once `reusable` says so: two different sources that agree (an employer
// fact: one page on the employer's own domain), and no source that
// disagrees. A disagreement quarantines the key. Pure, with a store passed in.

import { questionKey } from "./normalize.mjs";

export const KINDS = Object.freeze(["field", "wording", "employer"]);
/** Record fields a label may map to: the profile's own names, nothing free-form. */
export const FIELDS = Object.freeze(["first_name", "last_name", "full_name", "preferred_name", "email", "phone", "city", "state", "country", "postal_code", "address", "linkedin", "website", "github", "resume", "cover_letter", "start_date", "salary", "school", "degree", "major", "graduation", "employer_current", "title_current"]);
export const EMPLOYER_FACTS = Object.freeze(["careers_url", "ats", "ats_board"]);

const PERSONAL = [
  /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/, // an e-mail address
  /\+?\d[\d\s().-]{6,}\d/, // a phone-like run of digits
  /\b\d{3}-?\d{2}-?\d{4}\b/, // SSN shape
  /\b(19|20)\d{2}[-/.]\d{1,2}[-/.]\d{1,2}\b|\b\d{1,2}[-/.]\d{1,2}[-/.](19|20)?\d{2}\b/, // a date
  /\b(yes|no|i am|i have|i do|i will|my)\b/i, // an answer, or words of one
];

/**
 * Whether an entry may go into the shared store. `facts` are the person's own
 * identifiers (deident.personalFacts) of whoever's problem taught it: none of
 * them may appear anywhere in it. Returns the normal entry or null. Pure.
 */
export function shareable(entry, facts = []) {
  const kind = String(entry?.kind ?? "");
  if (!KINDS.includes(kind)) return null;
  const rawKey = String(entry?.key ?? "").trim();
  const value = String(entry?.value ?? "").trim();
  if (!rawKey || !value || rawKey.length > 300 || value.length > 300) return null;
  const all = `${rawKey} ${value} ${entry?.source ?? ""}`;
  const low = all.toLowerCase();
  for (const f of facts ?? []) {
    const v = String(f?.value ?? f ?? "").trim().toLowerCase();
    if (v.length >= 3 && low.includes(v)) return null;
  }
  if (kind === "employer") {
    let host;
    try { host = new URL(String(entry?.source ?? "")).hostname.toLowerCase(); } catch { return null; }
    const domain = rawKey.toLowerCase().replace(/^www\./, "");
    if (!/^[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(domain)) return null;
    if (!(host === domain || host.endsWith(`.${domain}`))) return null; // read on the employer's own domain
    const [fact, ...rest] = value.split("=");
    if (!EMPLOYER_FACTS.includes(fact) || !rest.join("=").trim()) return null;
    if (PERSONAL.slice(0, 3).some((re) => re.test(rest.join("=")))) return null;
    return { kind, key: domain, value, source: `https://${host}` };
  }
  if (PERSONAL.slice(0, 4).some((re) => re.test(rawKey)) || PERSONAL.some((re) => re.test(value))) return null;
  const key = questionKey(rawKey);
  if (!key) return null;
  if (kind === "field" && !FIELDS.includes(value)) return null;
  if (kind === "wording" && !/^[a-z0-9_ ]{3,200}$/.test(value)) return null;
  return { kind, key, value };
}

/** A store in memory, with the shape a database table would have. */
export function memoryStore() {
  const rows = new Map();
  return {
    get: (kind, key) => rows.get(`${kind}\u0001${key}`) ?? null,
    put: (row) => { rows.set(`${row.kind}\u0001${row.key}`, row); },
    size: () => rows.size,
  };
}

/**
 * One independent source says `entry` (already passed through shareable).
 * `sourceId` names the source without naming a person (a digest of the
 * member and the posting, made by the caller). A second, different value for
 * the same key quarantines it.
 */
export function confirm(store, entry, sourceId) {
  if (!entry || !sourceId) return null;
  const was = store.get(entry.kind, entry.key);
  const id = String(sourceId);
  if (!was) {
    const row = { kind: entry.kind, key: entry.key, value: entry.value, sources: [id], official: entry.kind === "employer", quarantined: false };
    store.put(row);
    return row;
  }
  if (was.quarantined) return was;
  if (was.value !== entry.value) {
    const row = { ...was, quarantined: true };
    store.put(row);
    return row;
  }
  if (!was.sources.includes(id)) {
    const row = { ...was, sources: [...was.sources, id].slice(-20) };
    store.put(row);
    return row;
  }
  return was;
}

/** The value to reuse for (kind, raw key), or null: confirmed enough, never quarantined. Pure over the store. */
export function reusable(store, kind, rawKey) {
  const key = kind === "employer" ? String(rawKey ?? "").toLowerCase().replace(/^www\./, "") : questionKey(String(rawKey ?? ""));
  const row = key ? store.get(kind, key) : null;
  if (!row || row.quarantined) return null;
  if (row.official && row.sources.length >= 1) return row.value;
  return row.sources.length >= 2 ? row.value : null;
}

// --- the database store (migration 20261213120000; NEXUS 3) ---------------------
//
// public.shared_intel is reached only through shared_intel_note and
// shared_intel_get (security definer; membership checked; service-role
// table). A database without them answers 404 once and the store is off for
// the run: nothing is learned or reused, everything else goes on as before.

const COUNTS = { reused: 0, added: 0, confirmed: 0, quarantined: 0, refused: 0, off: false };
/** This run's counts (never a key or a value). */
export const sharedCounts = () => ({ ...COUNTS });
/** For tests: as at the start of a run. */
export function resetShared() { for (const k of Object.keys(COUNTS)) COUNTS[k] = k === "off" ? false : 0; }
/** The counts-only log line. */
export const sharedLine = () => `shared intelligence: reused ${COUNTS.reused}, added ${COUNTS.added}, confirmed ${COUNTS.confirmed}, quarantined ${COUNTS.quarantined}, refused ${COUNTS.refused}${COUNTS.off ? " (not on this database)" : ""}`;

const missing = (e) => /\b404\b|PGRST202|could not find the function/i.test(String(e?.message ?? e));

/**
 * Offer one entry from one source. `db(path, init)` is the script's own
 * database call. `source`: for an employer fact, the https page it was read
 * on (its host must be the employer's own domain); otherwise a 64-hex digest
 * the caller made of the posting (sourceDigest), never anything of a person.
 * Returns the database's word (added / confirmed / kept / quarantined /
 * refused) or null.
 */
export async function noteShared(db, entry, source, facts = []) {
  if (COUNTS.off) return null;
  const e = shareable({ ...entry, source: entry?.kind === "employer" ? source : entry?.source }, facts);
  if (!e) { COUNTS.refused++; return "refused"; }
  try {
    const said = String(await db("rpc/shared_intel_note", { method: "POST", body: JSON.stringify({ p_kind: e.kind, p_key: e.key, p_value: e.value, p_source: String(source) }) }) ?? "");
    if (said in COUNTS && said !== "off") COUNTS[said]++;
    return said || null;
  } catch (err) {
    if (missing(err)) COUNTS.off = true;
    return null;
  }
}

/** Usable entries of one kind for these raw keys, as Map(normal key -> value). Hints only: the caller's own validators decide. */
export async function readShared(db, kind, rawKeys = []) {
  if (COUNTS.off || !KINDS.includes(kind)) return new Map();
  const norm = (k) => (kind === "employer" ? String(k ?? "").toLowerCase().replace(/^www\./, "") : questionKey(String(k ?? "")));
  const keys = [...new Set(rawKeys.map(norm).filter(Boolean))].slice(0, 200);
  if (!keys.length) return new Map();
  try {
    const rows = await db("rpc/shared_intel_get", { method: "POST", body: JSON.stringify({ p_kind: kind, p_keys: keys }) });
    return new Map((Array.isArray(rows) ? rows : []).map((r) => [String(r.key), String(r.value)]));
  } catch (err) {
    if (missing(err)) COUNTS.off = true;
    return new Map();
  }
}

/** A hint was used and the caller's own validator accepted it. */
export const countReused = () => { COUNTS.reused++; };

/** The digest a source of the field and wording kinds is kept as: of the posting only. */
export async function sourceDigest(postingRef) {
  const data = new TextEncoder().encode(`posting:${String(postingRef ?? "")}`);
  const buf = await crypto.subtle.digest("SHA-256", data);
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

// --- employer facts for discovery (resolve.mjs) ---------------------------------

/** Hiring systems' and boards' own hosts: never an employer's domain. */
const NOT_EMPLOYER = /(^|\.)(greenhouse\.io|lever\.co|ashbyhq\.com|myworkdayjobs\.com|myworkdaysite\.com|workday\.com|workable\.com|smartrecruiters\.com|icims\.com|jobvite\.com|bamboohr\.com|recruitee\.com|breezy\.hr|applytojob\.com|jazzhr\.com|taleo\.net|successfactors\.(com|eu)|sapsf\.(com|eu)|oraclecloud\.com|ultipro\.com|ukg\.net|paylocity\.com|adp\.com|dayforcehcm\.com|rippling\.com|pinpointhq\.com|teamtailor\.com|personio\.(de|com)|eightfold\.ai|linkedin\.com|indeed\.com|ziprecruiter\.com|glassdoor\.com|monster\.com|google\.com|facebook\.com)$/i;

/** The employer's own domain a careers address names, or null (a hiring system's or a board's host is never one). Pure. */
export function employerDomain(careersUrl) {
  let host;
  try { const u = new URL(String(careersUrl ?? "")); if (u.protocol !== "https:" && u.protocol !== "http:") return null; host = u.hostname.toLowerCase(); } catch { return null; }
  host = host.replace(/^www\./, "");
  if (!/^[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(host) || NOT_EMPLOYER.test(host)) return null;
  return host;
}

/** "ats_board=<ats>:<token>" for a verified feed, or null. Pure. */
export function boardFact(feed) {
  const ats = String(feed?.ats ?? "").toLowerCase();
  const token = String(feed?.token ?? "");
  if (!/^[a-z0-9_-]{2,30}$/.test(ats) || !/^[A-Za-z0-9._-]{1,80}$/.test(token) || feed?.site) return null;
  return `ats_board=${ats}:${token}`;
}

/** The feed a shared "ats_board=" fact names, or null. Pure. */
export function feedOfFact(value) {
  const m = /^ats_board=([a-z0-9_-]{2,30}):([A-Za-z0-9._-]{1,80})$/.exec(String(value ?? ""));
  return m ? { ats: m[1], token: m[2] } : null;
}

/** Discovery layers that read the employer's own pages (employerintel.mjs): only these teach an employer fact. */
export const OWN_PAGE_LAYERS = new Set(["sitemap", "careers_page", "feed", "navigation"]);
