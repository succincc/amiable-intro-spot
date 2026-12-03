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
