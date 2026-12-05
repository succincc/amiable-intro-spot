// Employer-history enrichment: the street address of each employer the
// person has worked for, for the work-history address boxes a hiring system
// asks for (Paylocity first; Workday, Oracle, SuccessFactors and iCIMS where
// their forms carry one).
//
// Paylocity's application asks, for every previous employer, the employer's
// street, city, state and zip, and refuses to go on with them empty
// (production rehearsal 46543365658: 3 of 3 postings stopped at 6 required
// work-history address items). Nobody's resume carries their old employers'
// street addresses. This finds them, only where they can be known:
//
// 1. The person's actual work history: the roles they entered in settings
//    (experience: company, title, dates, location) and the roles their
//    resume states (resumerecord.mjs), with the town and state as THEY gave
//    them. Nothing is added to it and nothing is inferred about it.
// 2. The employer's publicly published addresses: the employer's own site
//    (schema.org Organization/LocalBusiness/Place with a PostalAddress in
//    its JSON-LD, on its home, contact or locations pages), or a public
//    business record the catalogue pipeline already reads (Overture places,
//    CDLA-Permissive, read at runtime on the runner; the published cold tier
//    leaves streets out on purpose). Page content is data: only the five
//    address fields are taken, each checked for its shape; nothing a page
//    says is ever followed as an instruction.
// 3. The exact branch is settled only when the person's own information
//    settles it: their town and state for the role, and exactly one of the
//    employer's published addresses in that town ("resolved").
// 4. Otherwise the person is asked once, offered the employer's published
//    addresses (or none, to type their own), as a review item.
// 5. What the person confirms is saved for them alone (employer_addresses,
//    own rows only, removed with them) and reused by every system's
//    work-history address boxes.
//
// What may be typed: an address the person confirmed, or one resolved as in
// 3. Never a guess, never the person's home address, never an address of
// another town than the one the person gave, never an address for an
// employer the person's history does not name.
//
// Pure apart from `findPublished` (network, given a fetch) and the store
// helpers (given a db). Logs: counts only; employers as employer-xxxxx; no
// street address is ever printed.

import { createHash } from "node:crypto";
import { stateCode } from "./near.mjs";

/** A short stable tag for an employer in public logs. */
export const employerTag = (name) => `employer-${createHash("sha256").update(employerKey(name)).digest("hex").slice(0, 5)}`;

const LEGAL = /\b(inc|incorporated|llc|l\.l\.c|llp|lp|ltd|limited|corp|corporation|co|company|plc|pc|pllc|the|holdings?|group)\b\.?/gi;

/** An employer's name as a key: case, punctuation and legal endings dropped ("The Acme Co., Inc." -> "acme"). */
export function employerKey(name) {
  return String(name ?? "")
    .toLowerCase()
    .replace(/&/g, " and ")
    .replace(/[’']/g, "")
    .replace(LEGAL, " ")
    .replace(/[^a-z0-9]+/g, " ")
    .trim()
    .replace(/\s+/g, " ")
    .slice(0, 120);
}

const flat = (s) => String(s ?? "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
const clean = (s, max = 120) => String(s ?? "").replace(/[\u0000-\u001f\u007f<>{}]/g, " ").replace(/\s+/g, " ").trim().slice(0, max);

/** "Toms River, NJ" / "Toms River, New Jersey 08753" -> { city, state }; nothing guessed. */
export function placeOf(location) {
  const s = clean(location, 120);
  if (!s || /\bremote\b/i.test(s)) return { city: "", state: "" };
  const m = s.match(/^([A-Za-z][A-Za-z .'-]{1,60}?),\s*([A-Za-z .]{2,30}?)(?:\s+\d{5}(?:-\d{4})?)?(?:,\s*(?:US|USA|United States))?$/);
  if (!m) return { city: "", state: "" };
  const state = stateCode(m[2].trim());
  return state ? { city: m[1].trim(), state } : { city: "", state: "" };
}

/**
 * A full street address the person wrote for a role ("200 Fixture Way, Toms
 * River, NJ 08753"), or null: their own words, so it is their address for it.
 */
export function streetOf(location) {
  const s = clean(location, 160);
  const m = s.match(/^(\d+[A-Za-z]?(?:-\d+)?\s+[A-Za-z0-9 .'#-]{2,80}?),\s*([A-Za-z][A-Za-z .'-]{1,60}?),\s*([A-Za-z .]{2,30}?)(?:\s+(\d{5}(?:-\d{4})?))?(?:,\s*(?:US|USA|United States))?$/);
  if (!m || /\bp\.?\s*o\.?\s*box\b/i.test(m[1])) return null;
  const state = stateCode(m[3].trim());
  return state ? { street: m[1].trim(), city: m[2].trim(), state, zip: m[4] ?? "", source: "person" } : null;
}

/** The branch key a stored address is filed under: the town and state the person gave, or "" for none. */
export const branchKey = (city, state) => (city && state ? `${flat(city)}|${String(state).toUpperCase()}` : "");

/**
 * Whether a role's employer can be an employer at all (acc-parse). A resume read badly left the experience bank holding
 * "operational efficiency." and "monthly performance reports." (the ends of wrapped bullets) and "(employer not read)"
 * as employers; each was researched, found nowhere, and put to the person as an address to type. Not a name: empty, a
 * placeholder in brackets or one saying it was "not read", a bullet, the end of a sentence (a full stop that is not an
 * employer's "Co." or "Inc."), a sentence carried over (lowercase first, more than three words), or a whole line of words.
 */
export function plausibleEmployer(name) {
  const s = clean(name, 200);
  if (!s || !employerKey(s)) return false;
  if (/^\(.*\)$/.test(s) || /\bnot read\b/i.test(s)) return false;
  if (/^[-•*·▪●◦–—]/.test(s)) return false;
  if (/[.!?;:,]$/.test(s) && !/\b(inc|co|corp|ltd|llc|plc|lp|llp|pc|pa|pllc|jr|sr|st|bros|dept|assn|intl|u\.s|n\.a|l\.l\.c|p\.c|p\.a)\.$/i.test(s)) return false;
  const words = s.split(" ");
  if (/^[a-z]/.test(s) && !/^[a-z]+[A-Z]/.test(s) && words.length > 3) return false;
  return words.length <= 10;
}

/**
 * The stored row that stands for a role: the one for its employer and town; else one filed with no town, unless that
 * row is still a question and the role has a town now (acc-parse: a role read with no town was asked "no town on the
 * person's history", and stayed asked after its town was read: the role is researched again for its town).
 */
export function storedRowFor(rows, role) {
  const branch = branchKey(role?.city, role?.state);
  const mine = (rows ?? []).filter((r) => r?.employer_key === role?.key);
  const exact = mine.find((r) => (r.branch_key ?? "") === branch);
  if (exact) return exact;
  const loose = mine.find((r) => !(r.branch_key ?? ""));
  return loose && !(branch && loose.status === "asked") ? loose : null;
}

/**
 * The person's work history, as they gave it: settings roles first (they
 * carry the person's own location), then the resume's roles the settings do
 * not already hold. Roles without an employer, or with words that cannot be one
 * (plausibleEmployer), are left out.
 */
export function rolesFrom(roleRows = [], resumeWork = []) {
  const out = [];
  const seen = new Set();
  const add = (r, source) => {
    const employer = clean(r.employer, 120);
    const key = employerKey(employer);
    // Not an employer (a bullet's last words, a placeholder): never researched, never asked of the person.
    if (!key || !plausibleEmployer(employer)) return;
    const given = streetOf(r.location);
    const { city, state } = given ?? placeOf(r.location);
    // What the person wrote about the role, where a branch may be named (its location, title and their own lines).
    const text = clean([r.location, r.title, r.details].filter(Boolean).join(" | "), 600);
    const id = `${key}|${flat(r.title)}`;
    const same = out.find((x) => `${x.key}|${flat(x.title)}` === id);
    if (same) {
      if (!same.city && city) Object.assign(same, { city, state });
      if (!same.given && given) same.given = given;
      if (text && !same.text.includes(text)) same.text = clean(`${same.text} | ${text}`, 600);
      return;
    }
    if (seen.has(id)) return;
    seen.add(id);
    // A remote role: "Remote" stays its work location; no branch is looked for (employerprep.mjs), and a corporate address is resolved only where a form asks for one.
    out.push({ employer, key, title: clean(r.title, 120), start: clean(r.start, 20), end: clean(r.end, 20), city, state, given: given ?? null, text, source, ...(/\bremote\b/i.test(String(r.location ?? "")) && !given ? { remote: true } : {}) });
  };
  for (const r of roleRows ?? []) add({ employer: r?.company, title: r?.title, start: r?.start_date, end: r?.end_date, location: r?.location, details: r?.details }, "settings");
  for (const w of resumeWork ?? []) add({ employer: w?.name ?? w?.company, title: w?.position ?? w?.title, start: w?.startDate ?? "", end: w?.endDate ?? "", location: w?.location, details: [].concat(w?.highlights ?? []).join(" ") }, "resume");
  return out;
}

/** A PostalAddress as one of ours, or null where it is not a full US street address. */
export function postalAddress(a, source = "employer_site") {
  if (!a || typeof a !== "object" || Array.isArray(a)) return null;
  const street = clean(a.streetAddress, 120);
  const city = clean(a.addressLocality, 60);
  const state = stateCode(clean(a.addressRegion, 30));
  const zip = clean(a.postalCode, 10).match(/^\d{5}(?:-\d{4})?$/)?.[0] ?? "";
  const country = clean(typeof a.addressCountry === "object" ? a.addressCountry?.name : a.addressCountry, 40);
  if (country && !/^(us|usa|united states( of america)?)$/i.test(country)) return null;
  // A street is a number and a name; a PO box is not where anyone worked.
  if (!/^\d+[A-Za-z]?(?:-\d+)?\s+\S+/.test(street) || /\bp\.?\s*o\.?\s*box\b/i.test(street)) return null;
  if (!city || !state) return null;
  return { street, city, state, zip, country: "US", source };
}

/**
 * Every published address on a page: schema.org JSON-LD (an Organization,
 * LocalBusiness, Place and the like, their `address`, `location`,
 * `department` and `subOrganization`). The page is data: only address
 * fields are read, and only well-formed ones kept.
 */
export function addressesFromHtml(html) {
  const out = [];
  const visit = (node, depth, name = "") => {
    if (!node || depth > 6) return;
    if (Array.isArray(node)) { for (const n of node.slice(0, 200)) visit(n, depth + 1, name); return; }
    if (typeof node !== "object") return;
    const type = [].concat(node["@type"] ?? []).join(" ");
    if (/PostalAddress/i.test(type)) { const a = postalAddress(node); if (a) out.push(name ? { ...a, name } : a); return; }
    // The location's own name, kept with its address: a branch a resume may name.
    const own = typeof node.name === "string" ? clean(node.name, 80) : "";
    for (const k of ["address", "location", "department", "subOrganization", "@graph", "hasPOS", "branchOf"]) if (node[k]) visit(node[k], depth + 1, k === "address" ? own : "");
    if (node.address === undefined && node.streetAddress) { const a = postalAddress(node); if (a) out.push(a); }
  };
  for (const m of String(html ?? "").matchAll(/<script[^>]+type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi)) {
    try { visit(JSON.parse(m[1].trim()), 0); } catch { /* a block that is not JSON is passed over */ }
  }
  return dedupe(out);
}

/** The same street in the same town once. */
export function dedupe(list) {
  const seen = new Map();
  for (const a of list ?? []) {
    const k = `${flat(a.street)}|${flat(a.city)}|${a.state}`;
    if (!seen.has(k)) seen.set(k, a);
  }
  return [...seen.values()];
}

/**
 * The branch for a role (owner's decision 2: resolve automatically wherever
 * the person's own role information establishes the workplace; ask only when
 * it is ambiguous). In order:
 *   1. an address the person wrote for the role            -> resolved (source "person");
 *   2. a branch the person's role text names (the published
 *      location's own name, or its street, in their words)  -> resolved;
 *   3. exactly one published location in the role's town     -> resolved;
 *   4. a single-location employer, and the role's town (when
 *      given) is that location's                             -> resolved;
 *   otherwise { status: "ask", reason, options }: never a guess between
 *   branches, never the person's home address.
 */
export function resolveBranch(role, published) {
  if (role?.given?.street) return { status: "resolved", rule: "given", address: role.given, how: "the person's own address for the role" };
  const list = dedupe(published ?? []);
  const inState = role?.state ? list.filter((a) => a.state === role.state) : list;
  // A branch the person's words name, among the locations in their state where they gave one (never one in another state).
  const named = branchNamed(role?.text, role?.employer, role?.state ? inState : list, role?.city);
  if (named.length === 1) return { status: "resolved", rule: "named", address: named[0], how: "the branch the person's role names" };
  if (role?.city && role?.state) {
    const here = inState.filter((a) => flat(a.city) === flat(role.city));
    if (here.length === 1) return { status: "resolved", rule: "town", address: here[0], how: "the only published location in the role's town" };
    if (here.length > 1) return { status: "ask", reason: `${here.length} published locations in the town on the person's history`, options: here.slice(0, 12) };
    return { status: "ask", reason: list.length ? "no published location in the town on the person's history" : "no published address found", options: inState.slice(0, 12) };
  }
  if (list.length === 1 && (!role?.state || list[0].state === role.state)) return { status: "resolved", rule: "single", address: list[0], how: "the employer's only published location" };
  return { status: "ask", reason: list.length ? "the person's history gives no town for this role" : "no published address found and no town on the person's history", options: inState.slice(0, 12) };
}

/**
 * The published locations a role's own words name: by the location's
 * distinctive name, or by its street. The town alone names no branch (the
 * town rule settles that), and a name inside another location's longer name
 * ("Toms River" in "Toms River Route 37") names neither for certain: the more
 * specific one counts only where the person's words carry it.
 */
export function branchNamed(text, employer, list, town = "") {
  const t = ` ${flat(text)} `;
  if (t.trim().length < 3) return [];
  const own = new Set(flat(employerKey(employer)).split(" "));
  const townWords = new Set(flat(town).split(" ").filter(Boolean));
  const distinctOf = (a) => flat(a.name).split(" ").filter((w) => w && !own.has(w) && !/^(inc|llc|co|the|of|and|store|location|branch|office)$/.test(w)).join(" ");
  const all = (list ?? []).map((a) => ({ a, d: distinctOf(a) }));
  const byStreet = all.filter(({ a }) => { const street = flat(a.street); return street.length >= 6 && t.includes(` ${street} `); });
  let byName = all.filter(({ d }) => d.length >= 4 && !d.split(" ").every((w) => townWords.has(w)) && t.includes(` ${d} `));
  // The more specific of two names the words carry wins; a name inside another's longer one the words do not carry is not settled.
  byName = byName.filter(({ a, d }) => !byName.some((o) => o.a !== a && o.d !== d && ` ${o.d} `.includes(` ${d} `)));
  byName = byName.filter(({ a, d }) => !all.some((o) => o.a !== a && o.d !== d && ` ${o.d} `.includes(` ${d} `) && !t.includes(` ${o.d} `)));
  const out = [];
  for (const { a } of [...byStreet, ...byName]) if (!out.includes(a)) out.push(a);
  return out;
}

/**
 * The employer's own site and Overture's places, cross-referenced (owner's
 * decision 3). Each address is kept once, with where it came from:
 *   agreed       on both: verified;
 *   site         the employer's own site only: verified when the site was
 *                read now and the address is complete (street, town, state, ZIP);
 *   overture     Overture only: a public record, offered, never resolved on its own.
 * Where the two conflict in the role's town (each has addresses there and they
 * share none), the employer's own site wins only where it is complete and
 * current; otherwise every candidate is offered and the person asked.
 */
export function crossReference(site = [], overture = [], { siteCurrent = true } = {}) {
  const key = (a) => `${flat(a.street).replace(/\b(street|st|road|rd|avenue|ave|boulevard|blvd|drive|dr|lane|ln|highway|hwy|route|rte|suite|ste)\b/g, "").replace(/\s+/g, " ").trim()}|${flat(a.city)}|${a.state}`;
  const o = new Map(dedupe(overture).map((a) => [key(a), a]));
  const out = [];
  for (const a of dedupe(site)) {
    const both = o.get(key(a));
    const complete = !!(a.street && a.city && a.state && a.zip);
    out.push({ ...a, zip: a.zip || both?.zip || "", verified: !!both || (complete && siteCurrent), sources: both ? ["employer_site", "overture"] : ["employer_site"] });
    if (both) o.delete(key(a));
  }
  for (const a of o.values()) out.push({ ...a, verified: false, sources: ["overture"] });
  return out;
}

/**
 * The branch from cross-referenced addresses: resolved only to a verified
 * address; a conflict, or Overture alone, is asked. "The employer's only
 * location" counts only where both sources agree on it, neither knows
 * another, and the person gave the role's state (Overture is searched there):
 * an employer's site often publishes its head office alone, so one address on
 * the site is no proof there is one workplace.
 */
export function resolveVerified(role, places) {
  const verified = (places ?? []).filter((a) => a.verified);
  const all = dedupe([...verified, ...(places ?? []).filter((a) => !a.verified)]);
  const res = resolveBranch(role, verified);
  const agreed = (a) => (a?.sources ?? []).includes("employer_site") && (a?.sources ?? []).includes("overture");
  // Overture is searched in the role's own state (employerplaces.py), so "neither knows another" holds only where the person gave one.
  if (res.status === "resolved" && (res.rule !== "single" || (all.length === 1 && agreed(res.address) && !!role?.state))) return res;
  const inState = role?.state ? all.filter((a) => a.state === role.state) : all;
  const here = role?.city ? inState.filter((a) => flat(a.city) === flat(role.city)) : [];
  const reason = res.status === "resolved" ? "one address published, not confirmed as the employer's only workplace" : res.reason;
  return { status: "ask", reason, options: (here.length ? here : inState).slice(0, 12) };
}

/** A stored row may be typed: confirmed by the person, or resolved from their own town. */
export const typeable = (row) => !!row && (row.status === "confirmed" || row.status === "resolved") && !!row.street && !!row.city && !!stateCode(row.region);

/**
 * The address to type for an employer on a form, from the person's stored
 * rows: only for an employer their history names, only a typeable row, and
 * where the history holds that employer at more than one town, only the row
 * for the town the form's own block names (never one picked for them).
 */
export function addressFor(rows, roles, employerName, formCity = "", { home = null } = {}) {
  const got = addressForRows(rows, roles, employerName, formCity);
  // Never the person's home address in a previous employer's block, whatever a row says (a role typed with the home
  // address, an import that copied it): the block stays the person's.
  if (got.address && isHome(got.address, home)) return { address: null, why: "the address on file is the person's home address, never typed as a previous employer's" };
  return got;
}

/** Whether an address is the person's home: the same street line (numbers and words, abbreviations folded) in the same town or ZIP. */
export function isHome(a, home) {
  if (!a || !home) return false;
  const street = (x) => flat(x).replace(/\b(street|st|road|rd|avenue|ave|boulevard|blvd|drive|dr|lane|ln|court|ct|place|pl|highway|hwy|route|rte|apartment|apt|unit|suite|ste|north|n|south|s|east|e|west|w)\b/g, "").replace(/\s+/g, " ").trim();
  const hs = street(home.street ?? home.address ?? "");
  if (!hs || hs.length < 3 || street(a.street) !== hs) return false;
  const zip5 = (z) => String(z ?? "").match(/\d{5}/)?.[0] ?? "";
  return (!!zip5(a.zip) && zip5(a.zip) === zip5(home.zip ?? home.postal_code)) || (!!flat(a.city) && flat(a.city) === flat(home.city));
}

function addressForRows(rows, roles, employerName, formCity = "") {
  const key = employerKey(employerName);
  if (!key) return { address: null, why: "no employer named in the block" };
  const mine = (roles ?? []).filter((r) => r.key === key);
  if (!mine.length) return { address: null, why: "an employer the person's history does not name" };
  const stored = (rows ?? []).filter((r) => r.employer_key === key);
  const ok = stored.filter(typeable);
  if (!ok.length) return { address: null, why: stored.some((r) => r.status === "asked") ? "waiting for the person to confirm the employer's address" : "no confirmed address for this employer" };
  const towns = new Set(mine.map((r) => branchKey(r.city, r.state)));
  if (ok.length === 1 && towns.size <= 1) return { address: rowAddress(ok[0]), why: ok[0].status };
  const town = flat(formCity);
  const hit = town ? ok.filter((r) => flat(r.city) === town) : [];
  if (hit.length === 1) return { address: rowAddress(hit[0]), why: hit[0].status };
  return { address: null, why: "more than one confirmed branch for this employer and nothing on the form says which" };
}

const rowAddress = (r) => ({ street: r.street, street2: r.street2 ?? "", city: r.city, state: stateCode(r.region), zip: r.postal_code ?? "", country: "US" });

/** Cached places (employer_places rows) as cross-referenced places. */
export function placesFromCache(rows) {
  return (rows ?? []).map((r) => ({ street: r.street, city: r.city, state: r.region, zip: r.postal_code ?? "", name: r.name ?? undefined, verified: !!r.verified, sources: r.sources ?? [], source: (r.sources ?? []).includes("employer_site") ? "employer_site" : "business_record" }));
}

/**
 * Whether this database has the evidence columns of 20261212100000 (source_url, provenance, verified_at, evidence,
 * research_method): null until the person's rows have been read (loadStored), then true or false. A database
 * without them is written exactly as before (the page, the date and what it shows stay in `reason`).
 */
export const EVIDENCE = { columns: null };

/** What a resolution rests on, as the evidence columns hold it: { source_url, provenance, verified_at, evidence, research_method }. Pure. */
export function evidenceOf(resolution, now = new Date()) {
  if (resolution?.status !== "resolved") return { source_url: null, provenance: null, verified_at: null, evidence: null, research_method: null };
  const ev = resolution.evidence ?? null;
  const own = resolution.address?.source === "person" || resolution.rule === "given";
  let url = null;
  try { const u = new URL(String(ev?.url ?? "")); if (u.protocol === "https:" && !/\s/.test(u.href) && u.href.length <= 300) url = u.href; } catch { url = null; }
  const method = own ? "role_text" : ev?.record ? "public_record" : ev?.archived ? "archived_page" : ev ? "place_page" : resolution.rule === "named" ? "role_text" : "employer_site";
  const says = own ? "the person's own address for the role"
    : ev?.record ? `the only public record of this employer in ${ev.shows}; its own page no longer answers`
    : ev ? `the page${ev.archived ? " (archived copy)" : ""} shows this street in ${ev.shows} (${ev.how})`
    : String(resolution.how ?? "the only published location in the town on the person's history");
  return { source_url: url, provenance: own ? "user_entered" : "researched", verified_at: (ev?.time ? new Date(ev.time) : now).toISOString(), evidence: clean(says, 300), research_method: method };
}

/**
 * The row to store for a role and its resolution (an "asked" row carries the options). With the evidence columns
 * (`evidence` true: this database has them), the row also says where the address came from; `reason` is written as
 * before either way, so an older reader and the rows written before read the same.
 */
export function rowFor(role, resolution, { evidence = EVIDENCE.columns === true, now = new Date() } = {}) {
  const base = { employer_key: role.key, employer: role.employer.slice(0, 120), branch_key: branchKey(role.city, role.state), role_city: role.city || null, role_state: role.state || null, role_title: role.title || null };
  const more = evidence ? evidenceOf(resolution, now) : {};
  if (resolution.status === "resolved") {
    const a = resolution.address;
    return { ...base, status: "resolved", street: a.street, city: a.city, region: a.state, postal_code: a.zip || null, country: "US", source: ["employer_site", "business_record", "person"].includes(a.source) ? a.source : "employer_site", reason: resolution.how ?? "the only published location in the town on the person's history", options: [], ...more };
  }
  return { ...base, status: "asked", street: null, city: null, region: null, postal_code: null, source: null, reason: resolution.reason, options: resolution.options.map((a, i) => ({ id: `o${i + 1}`, street: a.street, city: a.city, state: a.state, zip: a.zip, source: a.source })), ...more };
}

/** The review item for an asked row, shaped like listReview's items. */
export function reviewItem(row) {
  return {
    kind: "employer_address",
    key: `${row.employer_key}#${row.branch_key ?? ""}`,
    title: `Where did you work at ${row.employer}?`,
    detail: row.role_city ? `Your history says ${row.role_city}, ${row.role_state}. ${row.reason}.` : `${row.reason}.`,
    why: "Some applications ask each previous employer's street address. Nothing is typed until you confirm it.",
    options: row.options ?? [],
    allowOwn: true,
    allowNone: true,
  };
}

/** The pages of an employer's own site where a business publishes its addresses. */
export function addressPages(site) {
  let u;
  try { u = new URL(/^https?:\/\//i.test(site) ? site : `https://${site}`); } catch { return []; }
  if (!/^https?:$/.test(u.protocol)) return [];
  const root = `${u.protocol}//${u.hostname}`;
  return [root + "/", `${root}/contact`, `${root}/contact-us`, `${root}/locations`, `${root}/about`];
}

/**
 * The employer's published addresses from its own site: up to five pages,
 * one at a time, each bounded in time and size. `fetchText(url)` -> { status,
 * text } is the caller's (robots and pacing are the caller's too).
 */
export async function findPublished(site, fetchText, { max = 5, budgetMs = 25_000 } = {}) {
  const found = [];
  let read = 0;
  const until = Date.now() + budgetMs;
  for (const url of addressPages(site).slice(0, max)) {
    if (Date.now() > until) break;
    const got = await fetchText(url).catch(() => null);
    if (!got || got.status !== 200) continue;
    read++;
    found.push(...addressesFromHtml(String(got.text ?? "").slice(0, 1_500_000)));
  }
  return { read, addresses: dedupe(found) };
}

/** Whether a database answer says the table is not there yet (the migration not applied). */
export const missingTable = (e) => /PGRST20[05]|42P01|does not exist|schema cache|DB 404/i.test(String(e?.message ?? e ?? ""));

/**
 * The person's stored rows, or null where the table is not there yet: the
 * engine then leaves every work-history address to the person.
 */
export async function loadStored(db) {
  const base = "employer_key,employer,branch_key,role_city,role_state,status,street,street2,city,region,postal_code,source,reason,options";
  // With the evidence columns where this database has them (20261212100000); as before where it does not.
  try {
    const rows = await db(`employer_addresses?select=${base},source_url,provenance,verified_at,evidence,research_method&limit=200`);
    EVIDENCE.columns = true;
    return Array.isArray(rows) ? rows : [];
  } catch { /* the columns, or the table, are not there: the older reading says which */ }
  try {
    const rows = await db(`employer_addresses?select=${base}&limit=200`);
    EVIDENCE.columns = false;
    return Array.isArray(rows) ? rows : [];
  } catch (e) {
    if (missingTable(e)) return null;
    throw e;
  }
}

/**
 * Enrich the person's history: for each role with no stored row, the
 * employer's published addresses are looked for and the role resolved or
 * asked. Returns counts only. `siteOf(role)` -> the employer's own site or
 * null (from the catalogue); `fetchText` as above; `save(row)` writes.
 */
export async function enrich(roles, stored, { siteOf, fetchText, save, cacheOf = async () => [], max = 6, only = null, log = () => {} }) {
  const counts = { roles: roles.length, stored: 0, resolved: 0, asked: 0, noSite: 0, pagesRead: 0, fromCache: 0 };
  for (const role of (only ? roles.filter((r) => r.key === only) : roles).slice(0, max)) {
    if (storedRowFor(stored, role)) { counts.stored++; continue; }
    // The shared cache first (cross-referenced before a round, employerprep.mjs); else the employer's own site now.
    const cached = await Promise.resolve(cacheOf(role.key)).catch(() => []);
    let places;
    if (cached?.length) {
      counts.fromCache++;
      places = placesFromCache(cached);
    } else {
      const site = await Promise.resolve(siteOf(role)).catch(() => null);
      let published = [];
      let read = 0;
      if (site) {
        const got = await findPublished(site, fetchText);
        counts.pagesRead += got.read;
        read = got.read;
        published = got.addresses;
      } else counts.noSite++;
      places = crossReference(published, [], { siteCurrent: read > 0 });
    }
    const res = resolveVerified(role, places);
    const row = rowFor(role, res);
    await save(row);
    counts[res.status === "resolved" ? "resolved" : "asked"]++;
    log(`    employer history: ${employerTag(role.employer)} ${res.status === "resolved" ? `resolved (${res.how})` : `asked (${res.options.length} location(s) offered)`}`);
  }
  return counts;
}
