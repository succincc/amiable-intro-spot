/**
 * Where a posting is, when its own location field does not say.
 *
 * About fourteen hundred postings in a month were set aside because their
 * place could not be worked out. Most were not unplaceable: the field said
 * "2 Locations" (Workday's list of postings carries only the count; the
 * posting itself names each place), or a town the list of towns does not
 * hold (it lists postal towns, not every township) with its state written
 * beside it, or a town with no state on a posting whose employer's other
 * postings name the same town with its state.
 *
 * This reads, without guessing:
 *   - the places the posting's own system publishes for it (Workday's
 *     posting, Greenhouse's and Lever's public job data, and any page's
 *     JobPosting structured data), as the posting's own words;
 *   - a town without its state, only where the same employer's own postings
 *     name a town of that name in exactly one state.
 *
 * It never widens anything: a place read here is measured against the same
 * radius and the same rules as any other. Pure, apart from the fetch it is
 * handed, so it has its own checks.
 */
import { readLocation } from "./geo.mjs";

/** A location that names no place at all: a count, a country, a word. */
export const COUNT_ONLY = /^\s*(?:multiple|various|several|\d+)\s+locations?\s*$/i;
export function vague(location) {
  const s = String(location ?? "").replace(/\s+/g, " ").trim();
  return !s || COUNT_ONLY.test(s) || /^(?:multiple|various|tbd|n\/?a|none|see (?:job )?description|united states(?: of america)?|usa?|us-?remote|anywhere in the us)$/i.test(s);
}

// ---------------------------------------------------------------------------
// The posting's own system
// ---------------------------------------------------------------------------

/** Workday's posting, as its own careers site reads it: the public "cxs" address. */
export function workdayDetailUrl(jobUrl) {
  let u;
  try { u = new URL(jobUrl); } catch { return null; }
  if (!/\.myworkday(?:jobs|site)\.com$/i.test(u.hostname)) return null;
  let tenant = u.hostname.split(".")[0];
  const parts = u.pathname.split("/").filter(Boolean);
  if (/^[a-z]{2}(-[A-Za-z]{2})?$/.test(parts[0] ?? "")) parts.shift();
  // myworkdaysite.com names the tenant in the path, not the host
  // (wd5.myworkdaysite.com/en-US/recruiting/{tenant}/{site}/job/...).
  if (/\.myworkdaysite\.com$/i.test(u.hostname)) {
    if (parts[0] !== "recruiting" || !parts[1]) return null;
    tenant = parts[1];
    parts.splice(0, 2);
  }
  const at = parts.indexOf("job");
  if (at !== 1) return null;
  return `${u.origin}/wday/cxs/${tenant}/${parts[0]}/${parts.slice(1).join("/")}`;
}

/** The places a Workday posting names: its location, then each additional one. */
export function workdayPlaces(j) {
  const info = j?.jobPostingInfo ?? {};
  const out = [];
  const add = (x) => { const t = String(x ?? "").replace(/\s+/g, " ").trim(); if (t && !vague(t) && !out.includes(t)) out.push(t); };
  add(info.location);
  for (const x of Array.isArray(info.additionalLocations) ? info.additionalLocations : []) add(typeof x === "string" ? x : x?.descriptor);
  add(info.jobRequisitionLocation?.descriptor);
  // The country, where nothing else is said, is what keeps a posting abroad from being taken for one here.
  const country = info.country?.descriptor ?? info.jobRequisitionLocation?.country?.descriptor;
  return { places: out, country: country ? String(country) : null };
}

/** Greenhouse's public data for one posting. */
export function greenhouseDetailUrl(jobUrl) {
  let u;
  try { u = new URL(jobUrl); } catch { return null; }
  if (!/(^|\.)greenhouse\.io$/i.test(u.hostname)) return null;
  const m = u.pathname.match(/^\/(?:embed\/job_app\?.*|([^/]+)\/jobs\/(\d+))/);
  const board = m?.[1] ?? u.searchParams.get("for");
  const id = m?.[2] ?? u.searchParams.get("token") ?? u.searchParams.get("gh_jid");
  if (!board || !id || !/^\d+$/.test(id)) return null;
  return `https://boards-api.greenhouse.io/v1/boards/${encodeURIComponent(board)}/jobs/${id}`;
}

export function greenhousePlaces(j) {
  const out = [];
  const add = (x) => { const t = String(x ?? "").replace(/\s+/g, " ").trim(); if (t && !vague(t) && !/^(hybrid|remote|in[- ]?office|on[- ]?site|hq|headquarters)$/i.test(t) && !out.includes(t)) out.push(t); };
  add(j?.location?.name);
  for (const o of Array.isArray(j?.offices) ? j.offices : []) add(o?.location || o?.name);
  return { places: out, country: null };
}

/** Lever's public data for one posting. */
export function leverDetailUrl(jobUrl) {
  let u;
  try { u = new URL(jobUrl); } catch { return null; }
  if (!/^jobs\.lever\.co$/i.test(u.hostname)) return null;
  const [site, id] = u.pathname.split("/").filter(Boolean);
  if (!site || !/^[0-9a-f-]{36}$/i.test(id ?? "")) return null;
  return `https://api.lever.co/v0/postings/${encodeURIComponent(site)}/${id}`;
}

export function leverPlaces(j) {
  const out = [];
  const add = (x) => { const t = String(x ?? "").replace(/\s+/g, " ").trim(); if (t && !vague(t) && !out.includes(t)) out.push(t); };
  add(j?.categories?.location);
  for (const x of Array.isArray(j?.categories?.allLocations) ? j.categories.allLocations : []) add(x);
  return { places: out, country: j?.country ? String(j.country) : null };
}

/**
 * The places a page's JobPosting structured data names (schema.org
 * jobLocation): "Town, ST" from each address, or the address's own name.
 */
export function jsonLdPlaces(html) {
  const out = [];
  let country = null;
  const add = (t) => { const s = String(t ?? "").replace(/\s+/g, " ").trim(); if (s && !vague(s) && !out.includes(s)) out.push(s); };
  for (const m of String(html ?? "").matchAll(/<script[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi)) {
    let data;
    try { data = JSON.parse(m[1].trim()); } catch { continue; }
    const stack = [data];
    while (stack.length) {
      const d = stack.pop();
      if (!d || typeof d !== "object") continue;
      if (Array.isArray(d)) { stack.push(...d); continue; }
      if (Array.isArray(d["@graph"])) stack.push(...d["@graph"]);
      const type = [].concat(d["@type"] ?? []).join(" ");
      if (!/JobPosting/i.test(type)) continue;
      for (const loc of [].concat(d.jobLocation ?? [])) {
        const a = loc?.address ?? loc;
        if (typeof a === "string") { add(a); continue; }
        const town = a?.addressLocality, region = a?.addressRegion;
        const c = typeof a?.addressCountry === "string" ? a.addressCountry : a?.addressCountry?.name;
        if (c) country ??= String(c);
        if (town && region) add(`${town}, ${region}`);
        else if (town) add(c ? `${town}, ${c}` : town);
        else if (region) add(region);
      }
    }
  }
  return { places: out, country };
}

/**
 * The posting's own places from its system, or null. `fetchText(url, accept)`
 * returns the body as text, or null; nothing else is sent.
 */
/** Whether a location says it names fewer places than the posting has ("A; B +2 more", "A and 3 other locations"). Pure. */
export const UNNAMED_MORE = /\s*(?:\+\s*\d+\s*more(?:\s+locations?)?|\band\s+\d+\s+(?:other|more)\s+locations?)\s*$/i;
export const namesFewer = (location) => UNNAMED_MORE.test(String(location ?? ""));

export async function providerPlaces(job, fetchText) {
  const url = String(job?.apply_url || job?.url || "");
  const tries = [
    [workdayDetailUrl(job?.url) ?? workdayDetailUrl(url), workdayPlaces, "workday"],
    [greenhouseDetailUrl(job?.url) ?? greenhouseDetailUrl(url), greenhousePlaces, "greenhouse"],
    [leverDetailUrl(job?.url) ?? leverDetailUrl(url), leverPlaces, "lever"],
  ];
  for (const [api, read, from] of tries) {
    if (!api) continue;
    const text = await fetchText(api, "application/json").catch(() => null);
    let j = null;
    try { j = text ? JSON.parse(text) : null; } catch { j = null; }
    if (j) {
      const got = read(j);
      return got.places.length || got.country ? { ...got, from } : null;
    }
    // The system's data not given (1 Dec: Workday's answered 403 or 404 for
    // every "N Locations" posting of the owner's queue, wdplaces "failed 7"
    // on every run): the posting's own public page, its structured data,
    // as for any other page. One more read, at the same pacing.
    break;
  }
  // Any other page: its structured data, where it has any.
  if (/^https?:\/\//i.test(job?.url ?? "")) {
    const html = await fetchText(job.url, "text/html").catch(() => null);
    const got = jsonLdPlaces(html);
    // Only a place this machine reads as a town with its state (or abroad): a
    // town written alone is never handed on to a geocoder to guess its state.
    const places = got.places.filter((p) => { const r = readLocation(p); return r.places.length > 0 || r.towns.length > 0 || r.onlyAbroad; });
    return places.length ? { ...got, places, from: "structured data", partial: true } : null;
  }
  return null;
}

/**
 * The location the posting's system gives, written as one field ("A; B"),
 * or null where it adds nothing to what is already there. Only where the
 * stored field cannot be placed as it is.
 */
export function betterLocation(stored, got) {
  if (!got?.places?.length) return null;
  // "3 Locations" with fewer named (a page's structured data may name only
  // the first, got.partial): the rest kept as places not yet read ("+2 more", which
  // geo.mjs reads as unread), so a far one named is never the whole answer.
  const count = Number((String(stored ?? "").match(/^\s*(\d+)\s+locations?\s*$/i) ?? [])[1] ?? 0);
  const named = got.places.slice(0, 8);
  // Only where the source may name fewer than all (a page's structured data); a system's own record names every place.
  const suffix = got.partial && count > named.length ? ` +${count - named.length} more` : "";
  const joined = `${named.join("; ")}${suffix}`;
  if (joined.trim().toLowerCase() === String(stored ?? "").trim().toLowerCase()) return null;
  // A place read from the system that is no better read than the field adds nothing.
  const before = readLocation(stored);
  const after = readLocation(joined);
  const score = (r) => r.places.length * 4 + (r.towns?.length ?? 0) * 2 + r.states.length + (r.onlyAbroad ? 3 : 0);
  if (score(after) <= score(before)) return null;
  // A country abroad, where the places say nothing of one: carried, so it is read as abroad.
  if (got.country && !/^(us|usa|united states( of america)?)$/i.test(got.country) && !after.places.length && !after.states.length) return `${named.join("; ")}, ${got.country}${suffix}`;
  return joined;
}

// ---------------------------------------------------------------------------
// The employer's own other postings
// ---------------------------------------------------------------------------

const keyOf = (t) => String(t ?? "").toLowerCase().normalize("NFKD").replace(/[̀-ͯ]/g, "").replace(/\bst\.?\s/g, "saint ").replace(/\bmt\.?\s/g, "mount ").replace(/\bft\.?\s/g, "fort ").replace(/[^a-z0-9]+/g, " ").trim();
const firmOf = (c) => keyOf(c).replace(/\b(inc|llc|ltd|corp|corporation|co|company|the)\b/g, " ").replace(/\s+/g, " ").trim();

/**
 * From postings whose place is known: for each employer, each town's name
 * and the states the employer's postings put a town of that name in.
 */
export function employerTowns(rows) {
  const out = new Map();
  for (const r of rows ?? []) {
    const firm = firmOf(r?.company);
    if (!firm) continue;
    const read = readLocation(r?.location);
    for (const p of read.places) {
      const [town, st] = String(p.name).split(/,\s*(?=[A-Z]{2}$)/);
      if (!town || !st) continue;
      const towns = out.get(firm) ?? new Map();
      const k = keyOf(town);
      const states = towns.get(k) ?? new Set();
      states.add(st);
      towns.set(k, states);
      out.set(firm, towns);
    }
  }
  return out;
}

/**
 * A town written without its state, given the state the same employer's own
 * postings put a town of that name in — only when they put it in exactly
 * one. "Springfield" alone is a dozen towns; "Springfield" at an employer whose
 * other postings say "Springfield, IL" and nothing else is that one.
 * Returns the location written with the state ("Springfield, IL"), or null.
 */
export function withEmployerState(location, company, towns) {
  const firm = firmOf(company);
  const mine = towns?.get(firm);
  if (!mine) return null;
  const read = readLocation(location);
  if (read.places.length || read.states.length || read.onlyAbroad || !read.unread.length) return null;
  const out = [];
  for (const piece of read.unread) {
    const bare = String(piece).replace(/\b(greater|metro(politan)?|area|region|office|campus|site|hq|headquarters)\b/gi, " ").replace(/\s+/g, " ").trim();
    const states = mine.get(keyOf(bare));
    if (!states || states.size !== 1) return null; // every piece, or none: a part read is not the posting read
    out.push(`${bare}, ${[...states][0]}`);
  }
  return out.length ? out.join("; ") : null;
}
