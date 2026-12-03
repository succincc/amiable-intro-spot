// The national employer catalogue, and the loop that keeps it growing.
//
// Two ways in, one list (company_candidates, the shared catalogue the
// resolver reads):
//
//   1. Public lists of US employers that carry each one's own web address:
//      the FDIC's list of insured banks and NCES's list of colleges and
//      universities (both U.S. government works, free, no key). Each is
//      handed to the resolver at its own site's /careers, the same as a
//      company from indexes.mjs; the resolver follows it, names its hiring
//      system and checks that system's own public list before anything
//      becomes a board that is read.
//   2. Every employer ApplyNow's own discovery has already found a posting
//      for (discover.mjs, feeds.mjs, crawl.mjs, boards, the JobPosting
//      readers, USAJOBS: all of them save to jobs) that the catalogue does
//      not hold yet. The hook is the jobs table itself, the one place every
//      way of finding postings ends: nothing in discovery is changed, and
//      nothing in discovery consults the catalogue, so a posting whose
//      employer is not catalogued is saved exactly as before.
//
// Neither way sets the boundary of the search: the catalogue only adds
// employers to read. An employer is held once, by its name, its own
// domain (a subsidiary on its parent's domain is the parent) and its board.
//
// The resolver reads a few hundred a turn with a browser, so the queue is
// topped up, never flooded: at most CATALOGUE_BACKLOG waiting at once, the
// most useful first (employers discovery found, then those in the states
// people live in and the states around them, the larger first). How often
// a board is read once it is one is cadence.mjs's work (each employer as
// often as it posts what somebody here wants; ETag/Last-Modified; 429s
// waited for), which this leaves as it is.
//
// A third way in, the cold tier (natcold.py, natcold.yml or natcat.yml
// bulk=true): public records of business locations in bulk (Overture
// places, FDIC branches, IPEDS, NCUA, CMS) as Parquet by state, one
// employer many locations, licence on every record. Cold records are
// candidates; with CATALOGUE_COLD_IN (natcat.yml cold_in=true) the most
// promising with a website join the lists above, within the same budget.
//
//   node natcat.mjs           report: what would be added (APPLY=true adds)
//
// Counts only are printed: never an employer, a title or a place below a state.
import { hasLogin, signInBody } from "./enginecreds.mjs";
import "./quiet.mjs";
import zlib from "node:zlib";
import { allRows } from "./pages.mjs";
import { BORDERS, stateCode } from "./near.mjs";
process.env.CATALOGUE_IMPORT_ONLY = "1";
process.env.INDEXES_IMPORT_ONLY = "1";
process.env.CRAWL_IMPORT_ONLY = "1";
const { employerKey, eligible } = await import("./catalogue.mjs");
const { originOf } = await import("./origin.mjs");
const { careersFrom } = await import("./indexes.mjs");
const { boardFrom } = await import("./crawl.mjs");

const UA = "ApplyNow/1.0 (job search tool; reads public employer lists weekly)";

/** The lists read, each with its terms as checked on 30 Nov 2026. */
export const SOURCES = {
  fdic: {
    what: "FDIC BankFind Suite, institutions: active FDIC-insured banks with their web address",
    urls: [
      "https://api.fdic.gov/banks/institutions?filters=ACTIVE%3A1&fields=NAME%2CWEBADDR%2CSTALP%2CCITY%2CCERT%2CASSET%2CNUMEMP&sort_by=ASSET&sort_order=DESC&limit=10000&offset=0&format=json",
      "https://banks.data.fdic.gov/api/institutions?filters=ACTIVE%3A1&fields=NAME%2CWEBADDR%2CSTALP%2CCITY%2CCERT%2CASSET%2CNUMEMP&sort_by=ASSET&sort_order=DESC&limit=10000&offset=0&format=json",
      // Without the employee count, should a field name be refused.
      "https://api.fdic.gov/banks/institutions?filters=ACTIVE%3A1&fields=NAME%2CWEBADDR%2CSTALP%2CCITY%2CASSET&limit=10000&offset=0&format=json",
    ],
    terms: "U.S. government work (FDIC); public open API, no key; free reuse",
    industry: "banking",
  },
  ipeds: {
    what: "NCES IPEDS Institutional Characteristics (HD): US colleges and universities with their web address",
    urls: ["https://nces.ed.gov/ipeds/datacenter/data/HD2023.zip", "https://nces.ed.gov/ipeds/datacenter/data/HD2022.zip"],
    terms: "U.S. government work (NCES); public domain",
    industry: "higher education",
  },
};

/** Looked at and not read, and why (so nobody looks again without a reason). */
export const NOT_READ = {
  cms: "CMS Provider Data (hospitals): public domain, but no web address field; matching a site to each would be guessing. Read into the cold tier (natcold.py) as locations without a website",
  sec: "SEC EDGAR company list: public, but no web address, and SEC asks automated clients for a contact email in the user agent",
  ncua: "NCUA credit-union call report: public, quarterly zip; web address not in the main file. Read into the cold tier (natcold.py), branches as locations",
  usajobs: "federal agencies: their postings are already read through USAJOBS (usajobs.mjs)",
};

/**
 * Larger sources weighed for the cold tier (30 Nov 2026), from their
 * published terms as known then; "to confirm" where the dev sandbox could
 * not reach the page. None is read yet.
 */
export const WEIGHED = {
  overture_places: "READ by natcold.py into the cold tier (East Coast first), licence checked on Overture's attribution page each run. Overture Maps places: GeoParquet on public cloud storage, read anonymously (DuckDB over HTTPS, a state's bounding box); names, categories, websites, addresses; small and independent businesses included. Licence CDLA-Permissive-2.0 for places (to confirm per release; other themes ODbL). Best next source for NJ-first breadth",
  osm: "OpenStreetMap (nearby.mjs reads it around home): ODbL 1.0. Attribution always; share-alike if a derived database is made public, so OSM-derived records stay in their own partition and are published only under ODbL with attribution (an artifact of a public repository counts as published), never mixed into a file published otherwise",
  common_crawl: "Common Crawl: free, terms of use allow research and services; heavy. Only targeted index lookups (crawl.mjs already: a few index pages a day), never bulk WARC reading",
  nj_open_data: "New Jersey open data (Socrata) and the business registry: bulk registry records are not offered free as far as known; to confirm. NJ breadth comes first from Overture places, FDIC, IPEDS and discovery's finds",
  cloudflare_r2: "Cloudflare R2: free allowance, but enabling it asks for a payment method on the account (to confirm in Cloudflare's docs): an owner decision, not a default. Used instead: Actions artifacts (free for a public repository), release assets for public business data only",
};

// Addresses that are a page on somebody else's site, not the employer's own.
const NOT_OWN = /(^|\.)(facebook|instagram|twitter|x|linkedin|yelp|google|youtube|wixsite|squarespace|weebly|godaddysites|blogspot|wordpress|wikipedia)\.[a-z.]+$/i;
// Hosts where a posting is somebody else's listing of it: the employer's own site is not here.
export const LISTING_HOST = /(^|\.)(usajobs\.gov|indeed\.com|linkedin\.com|glassdoor\.com|ziprecruiter\.com|monster\.com|simplyhired\.com|careerbuilder\.com|dice\.com|adzuna\.com|jooble\.org|themuse\.com|remotive\.com|remoteok\.com|weworkremotely\.com|himalayas\.app|arbeitnow\.com|jobicy\.com|workingnomads\.com|governmentjobs\.com|schooljobs\.com|higheredjobs\.com|jobdiva\.com|talent\.com|snagajob\.com|lensa\.com|getwork\.com|careeronestop\.org|naukri\.com|wellfound\.com|builtin\.com|hcareers\.com|healthecareers\.com|clearancejobs\.com)$/i;
// Hiring systems many employers share one host on: the employer is in the path or query, not the host.
const SHARED_SYSTEM_HOST = /(^|\.)(workforcenow\.adp\.com|recruiting\.adp\.com|recruiting\.paylocity\.com|recruiting2\.ultipro\.com|jobs\.jobvite\.com|jobs\.smartrecruiters\.com|apply\.workable\.com|jobs\.dayforcehcm\.com|careers\.successfactors\.com|career\d*\.successfactors\.com|jobs\.sap\.com|applytojob\.com|jobs\.icims\.com)$/i;

// A hiring system's own domain: an address there is the system's, not one employer's own domain.
const SYSTEM_DOMAIN = /(^|\.)(adp\.com|paylocity\.com|ultipro\.com|ukg\.(com|net)|jobvite\.com|smartrecruiters\.com|workable\.com|dayforcehcm\.com|successfactors\.(com|eu)|sap\.com|applytojob\.com|icims\.com|myworkdayjobs\.com|myworkdaysite\.com|greenhouse\.io|lever\.co|ashbyhq\.com|taleo\.net|oraclecloud\.com|bamboohr\.com|brassring\.com|eightfold\.ai|recruitee\.com|teamtailor\.com|pinpointhq\.com)$/i;

/** An address as the employer's own domain: www., careers., jobs. set aside. Null for one not its own. */
export function domainOf(raw) {
  const t = String(raw ?? "").trim().split(/[\s;,]/)[0];
  if (!t) return null;
  try {
    const u = new URL(/^https?:\/\//i.test(t) ? t : `https://${t}`);
    const host = u.hostname.toLowerCase().replace(/\.$/, "");
    if (!/^[a-z0-9.-]+\.[a-z]{2,}$/.test(host) || NOT_OWN.test(host)) return null;
    return host.replace(/^(www\d?|careers?|jobs?|employment|hr|recruiting|apply|talent|work)\./, "");
  } catch {
    return null;
  }
}

/** Whether a domain could be the named employer's own (its name in it, it in its name, or its initials). */
export function plausibleSite(key, domain) {
  const label = String(domain ?? "").split(".").slice(0, -1).join("").replace(/[^a-z0-9]/g, "");
  const k = String(key ?? "");
  if (!label || !k) return false;
  const flatKey = k.replace(/ /g, "");
  if (label.length >= 4 && flatKey.includes(label)) return true;
  if (flatKey.length >= 4 && label.includes(flatKey)) return true;
  const initials = k.split(" ").filter((w) => w && !/^(of|the|and|at|for|in)$/.test(w)).map((w) => w[0]).join("");
  return initials.length >= 3 && label.startsWith(initials);
}

/** The FDIC's answer as employers. */
export function fdicEmployers(json) {
  const out = [];
  for (const r of json?.data ?? []) {
    const d = r?.data ?? r ?? {};
    const name = String(d.NAME ?? "").trim();
    const domain = domainOf(d.WEBADDR);
    if (!name) continue;
    const emp = Number(d.NUMEMP);
    out.push({ name, domain, site: domain ? careersFrom(domain) : null, state: stateCode(d.STALP), source: "fdic", industry: "banking", size: Number.isFinite(emp) && emp > 0 ? emp : Math.round((Number(d.ASSET) || 0) / 5000) });
  }
  return out;
}

/** The one file in a zip whose name matches, as text (stored or deflated; read from the central directory). */
export function unzipText(buf, wanted = /\.csv$/i) {
  const b = Buffer.from(buf);
  let eocd = -1;
  for (let i = b.length - 22; i >= Math.max(0, b.length - 65_557); i--) if (b.readUInt32LE(i) === 0x06054b50) { eocd = i; break; }
  if (eocd < 0) return null;
  const count = b.readUInt16LE(eocd + 10);
  let p = b.readUInt32LE(eocd + 16);
  for (let n = 0; n < count && p + 46 <= b.length && b.readUInt32LE(p) === 0x02014b50; n++) {
    const method = b.readUInt16LE(p + 10);
    const size = b.readUInt32LE(p + 20);
    const nameLen = b.readUInt16LE(p + 28);
    const extra = b.readUInt16LE(p + 30);
    const comment = b.readUInt16LE(p + 32);
    const local = b.readUInt32LE(p + 42);
    const name = b.subarray(p + 46, p + 46 + nameLen).toString("utf8");
    p += 46 + nameLen + extra + comment;
    if (!wanted.test(name) || b.readUInt32LE(local) !== 0x04034b50) continue;
    const start = local + 30 + b.readUInt16LE(local + 26) + b.readUInt16LE(local + 28);
    const data = b.subarray(start, start + size);
    if (method === 0) return data.toString("latin1");
    if (method === 8) return zlib.inflateRawSync(data, { maxOutputLength: 64 * 1024 * 1024 }).toString("latin1");
    return null;
  }
  return null;
}

/** Rows of a CSV with a header line, quotes as the standard has them. */
export function csvRows(text) {
  const rows = [];
  let row = [];
  let cell = "";
  let q = false;
  const s = String(text ?? "").replace(/^﻿/, "");
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (q) {
      if (c === '"' && s[i + 1] === '"') { cell += '"'; i++; } else if (c === '"') q = false; else cell += c;
    } else if (c === '"') q = true;
    else if (c === ",") { row.push(cell); cell = ""; }
    else if (c === "\n" || c === "\r") {
      if (c === "\r" && s[i + 1] === "\n") i++;
      row.push(cell); cell = "";
      if (row.length > 1 || row[0] !== "") rows.push(row);
      row = [];
    } else cell += c;
  }
  if (cell !== "" || row.length) { row.push(cell); rows.push(row); }
  const [head = [], ...body] = rows;
  const keys = head.map((h) => h.trim().toUpperCase());
  return body.map((r) => Object.fromEntries(keys.map((k, i) => [k, r[i] ?? ""])));
}

// IPEDS INSTSIZE: 1 under 1,000 students ... 5 over 20,000. Staff grow with it.
const IPEDS_STAFF = { 1: 60, 2: 300, 3: 900, 4: 2000, 5: 6000 };

/** The IPEDS directory as employers: open institutions only, administrative offices set aside. */
export function ipedsEmployers(rows) {
  const out = [];
  for (const r of rows ?? []) {
    if (r.CYACTIVE != null && r.CYACTIVE !== "" && String(r.CYACTIVE) !== "1") continue;
    if (r.CLOSEDAT && !/^-?2$/.test(String(r.CLOSEDAT).trim())) continue;
    if (["0", "99"].includes(String(r.SECTOR ?? "").trim())) continue;
    const name = String(r.INSTNM ?? "").trim();
    const domain = domainOf(r.WEBADDR);
    if (!name) continue;
    out.push({ name, domain, site: domain ? careersFrom(domain) : null, state: stateCode(r.STABBR), source: "ipeds", industry: "higher education", size: IPEDS_STAFF[String(r.INSTSIZE ?? "").trim()] ?? 0 });
  }
  return out;
}

/** What the catalogue already holds, as keys: names, domains, careers addresses and boards. */
export function heldFrom({ candidates = [], companies = [] } = {}) {
  const held = { names: new Set(), domains: new Set(), urls: new Set(), boards: new Set() };
  for (const r of [...candidates, ...companies]) {
    const k = employerKey(r.name);
    if (k) held.names.add(k);
    for (const u of [r.careers_url, r.resolved_url]) {
      if (!u) continue;
      held.urls.add(String(u).replace(/\/+$/, "").toLowerCase());
      const b = boardFrom(u);
      if (b) held.boards.add(`${b.ats}:${String(b.token).toLowerCase()}`);
      else {
        const d = domainOf(u);
        if (d && !SYSTEM_DOMAIN.test(d)) held.domains.add(d);
      }
    }
    if (r.ats && r.token) held.boards.add(`${String(r.ats).toLowerCase()}:${String(r.token).toLowerCase()}`);
  }
  return held;
}

const take = (held, e) => {
  held.names.add(e.key);
  if (e.domain) held.domains.add(e.domain);
  if (e.board) held.boards.add(e.board);
  held.urls.add(String(e.careers_url).replace(/\/+$/, "").toLowerCase());
};

/** The listed employers the catalogue does not hold yet; each once. `held` is grown as it goes. */
export function freshFromList(list, held, tally = {}) {
  const out = [];
  for (const e of list) {
    const key = employerKey(e.name);
    if (!key) continue;
    if (!e.site || !e.domain) { tally.no_site = (tally.no_site ?? 0) + 1; continue; }
    const url = e.site.replace(/\/+$/, "").toLowerCase();
    if (held.names.has(key) || held.domains.has(e.domain) || held.urls.has(url)) { tally.held = (tally.held ?? 0) + 1; continue; }
    const row = { ...e, key, careers_url: e.site };
    take(held, row);
    out.push(row);
  }
  return out;
}

/**
 * The hook from discovery: employers postings were found for that the
 * catalogue does not hold, each once, with where to start for it.
 *   jobs [{ company, url, apply_url, source, score, skip_reason, location, found_at }]
 * A posting seen only on somebody else's listing (a job board, USAJOBS,
 * a host that does not look like the employer's) names no site of the
 * employer's own and is counted, not added.
 */
export function fromPostings(jobs, held, { bar = null, now = Date.now() } = {}) {
  const by = new Map();
  const tally = { postings: 0, employers: 0, held: 0, listing_only: 0, fresh: 0 };
  let key;
  for (const j of jobs ?? []) {
    tally.postings++;
    key = employerKey(j.company);
    if (!key) continue;
    let e = by.get(key);
    if (!e) { e = { key, name: String(j.company).trim(), postings: 0, eligible: 0, newest: null, where: null, source: j.source ?? null }; by.set(key, e); }
    e.postings++;
    if (bar != null && j.score != null && Number(j.score) >= Number(bar) && !/mi away|radius|outside|not placed|no usable location|employment type/i.test(String(j.skip_reason ?? ""))) {
      e.eligible++;
      // Where eligible postings are: demand for the NJ county allocation (a few places an employer, never logged).
      if (j.location && (e.places ??= []).length < 5) e.places.push(String(j.location).slice(0, 80));
    }
    const t = Date.parse(j.found_at ?? j.posted_at ?? "");
    if (Number.isFinite(t) && (e.newest == null || t > e.newest)) e.newest = t;
    if (!e.state) e.state = stateCode(String(j.location ?? "").match(/,\s*([A-Z]{2})\b/)?.[1]);
    if (e.where) continue;
    for (const u of [j.apply_url, j.url]) {
      if (!u) continue;
      const b = boardFrom(u);
      if (b) { e.where = { careers_url: b.url, board: `${b.ats}:${String(b.token).toLowerCase()}`, domain: null }; break; }
      let host;
      try { host = new URL(u).hostname.toLowerCase(); } catch { continue; }
      if (LISTING_HOST.test(host)) continue;
      if (SHARED_SYSTEM_HOST.test(host) || SYSTEM_DOMAIN.test(host)) { e.where = { careers_url: String(u).slice(0, 500), board: null, domain: null }; break; }
      const d = domainOf(host);
      // A board's own address is not the employer's site: only a domain that could be theirs.
      if (d && plausibleSite(key, d)) { e.where = { careers_url: careersFrom(host), board: null, domain: d }; break; }
    }
  }
  const out = [];
  for (const e of by.values()) {
    tally.employers++;
    if (held.names.has(e.key) || (e.where?.board && held.boards.has(e.where.board)) || (e.where?.domain && held.domains.has(e.where.domain))) { tally.held++; continue; }
    if (!e.where) { tally.listing_only++; continue; }
    const row = { key: e.key, name: e.name, careers_url: e.where.careers_url, domain: e.where.domain, board: e.where.board, state: e.state ?? null, source: "found", found_by: e.source, postings: e.postings, eligible: e.eligible, days: e.newest == null ? null : Math.max(0, (now - e.newest) / 86_400_000), size: 0, places: e.places ?? [] };
    if (held.urls.has(String(row.careers_url).replace(/\/+$/, "").toLowerCase())) { tally.held++; continue; }
    take(held, row);
    tally.fresh++;
    out.push(row);
  }
  return { fresh: out, tally };
}

/**
 * How much an employer is worth reading, 0-100, and the tier that sets how
 * often: geography to the people here (their own states; never wider than
 * they asked, it only orders), what it has shown (eligible postings, any
 * postings), how fresh, its size, and how it has answered (errors, 429s).
 *   ctx { states: Set, near: Set, remote: boolean }
 */
export function priorityOf(e, ctx = {}) {
  const states = ctx.states ?? new Set();
  const near = ctx.near ?? new Set();
  const geo = !e.state ? 0.4 : states.has(e.state) ? 1 : near.has(e.state) ? 0.6 : ctx.remote ? 0.3 : 0.1;
  const shown = e.eligible > 0 ? 1 : e.postings > 0 ? 0.5 : e.source === "found" ? 0.4 : 0.2;
  const fresh = e.days == null ? 0.3 : Math.exp(-Number(e.days) / 14);
  const size = Math.min(1, Math.log10((Number(e.size) || 0) + 1) / 4);
  const health = (e.errors ?? 0) >= 3 || (e.limited ?? 0) >= 3 ? 0.3 : 1;
  const score = Math.round(100 * health * (0.4 * geo + 0.3 * shown + 0.15 * fresh + 0.15 * size));
  const tier = score >= 60 ? "hot" : score >= 35 ? "warm" : "dormant";
  return { score, tier, hours: TIER_HOURS[tier] };
}
/** Hours between reads by tier: what the budget below assumes (cadence.mjs sets the real interval from each board's own rate). */
export const TIER_HOURS = { hot: 2, warm: 8, dormant: 24 };

/** The people's states and the states around them. */
export function statesOf(homeStates = []) {
  const states = new Set(homeStates.map(stateCode).filter(Boolean));
  const near = new Set();
  for (const s of states) for (const b of BORDERS[s] ?? []) if (!states.has(b)) near.add(b);
  return { states, near };
}

/** The order the resolver is given them in: discovery's finds first, then by priority. */
export function queueOrder(rows, ctx) {
  return rows
    .map((r) => ({ ...r, prio: priorityOf(r, ctx) }))
    .sort((a, b) => (a.source === "found") !== (b.source === "found") ? (a.source === "found" ? -1 : 1) : b.prio.score - a.prio.score || (b.size || 0) - (a.size || 0));
}

/**
 * What goes forward from the lists and the cold tier to the resolver, by
 * region (the owner's allocation, 1 Dec 2026: NJ 60%, NY+PA 20%, the rest
 * of the East Coast 15%, national/remote 5%), before what the people here
 * and the postings found say otherwise. Discovery's own finds go first and
 * are never limited by it: the catalogue supplements internet-wide
 * discovery, it never bounds it.
 */
export const REGIONS = {
  nj: ["NJ"],
  ny_pa: ["NY", "PA"],
  east_coast: ["CT", "MA", "RI", "NH", "VT", "ME", "DE", "MD", "DC", "VA", "WV", "NC", "SC", "GA", "FL"],
  other: [],
};
export const INITIAL_SHARE = { nj: 0.6, ny_pa: 0.2, east_coast: 0.15, other: 0.05 };
/**
 * Within NJ: the owner's priority counties first, then the counties around
 * them, then the rest; a county where the people here live or where
 * eligible postings were found joins the first group (demand).
 */
export const NJ_PRIORITY = ["Monmouth", "Middlesex", "Ocean", "Mercer", "Somerset", "Union"];
export const NJ_AROUND = ["Burlington", "Hunterdon", "Morris", "Essex", "Atlantic", "Hudson"];
export const NJ_COUNTY_SHARE = { priority: 0.65, around: 0.25, rest: 0.1 };
export function countyGroup(county, demand = new Set()) {
  const c = String(county ?? "").replace(/\s+county$/i, "").trim();
  if (!c) return "rest";
  if (NJ_PRIORITY.includes(c) || demand.has(c)) return "priority";
  return NJ_AROUND.includes(c) ? "around" : "rest";
}
/**
 * NJ counties with demand: the people's stated places ("Red Bank, NJ") and
 * eligible postings' places, through the cold tier's city -> county table
 * (Census 2020 codes, a name used in one county only).
 *   places  ["Red Bank, NJ", ...]   cityCounty { "red bank": "Monmouth" }
 */
export function njDemand(places = [], cityCounty = {}) {
  const out = new Map();
  for (const p of places) {
    const m = String(p ?? "").match(/^\s*([^,]+),\s*(NJ|New Jersey)\b/i);
    if (!m) continue;
    const city = m[1].toLowerCase().replace(/[^a-z0-9]+/g, " ").replace(/^(the )?(township|borough|city|town|village) of /, "").replace(/ (township|twp|borough|boro|city|town|village)$/, "").trim();
    const county = cityCounty[city];
    if (county) out.set(county, (out.get(county) ?? 0) + 1);
  }
  return out;
}
/** Take n from rows (already in order) by shares of a grouping; room a group cannot fill goes to the best left. */
export function takeByShares(rows, n, groupOf, shares) {
  const by = {};
  for (const r of rows) (by[groupOf(r)] ??= []).push(r);
  const out = [];
  const taken = new Set();
  for (const [g, share] of Object.entries(shares)) for (const r of (by[g] ?? []).slice(0, Math.floor(n * share))) { out.push(r); taken.add(r); }
  for (const r of rows) {
    if (out.length >= n) break;
    if (!taken.has(r)) { out.push(r); taken.add(r); }
  }
  return out.slice(0, n);
}
export function regionOf(state) {
  const s = stateCode(state);
  for (const [r, list] of Object.entries(REGIONS)) if (s && list.includes(s)) return r;
  return "other";
}

/**
 * The shares, adjusted from evidence: the people's stated places (their
 * states) and where eligible postings have been found. The more evidence,
 * the more it counts (half at most), so one person cannot swing it all.
 *   evidence [{ state, weight }]
 */
export function sharesFrom(evidence = [], initial = INITIAL_SHARE) {
  const seen = Object.fromEntries(Object.keys(initial).map((r) => [r, 0]));
  let total = 0;
  for (const e of evidence) {
    const w = Number(e.weight ?? 1);
    if (!(w > 0)) continue;
    seen[regionOf(e.state)] += w;
    total += w;
  }
  const alpha = total ? Math.min(0.5, total / 40) : 0;
  const out = {};
  for (const r of Object.keys(initial)) out[r] = Math.round(1000 * ((1 - alpha) * initial[r] + alpha * (total ? seen[r] / total : 0))) / 1000;
  return out;
}

/**
 * This run's share of the queue: employers discovery found (actively
 * hiring) first, then the lists by region in the shares given, each
 * region's own best first; room a region cannot fill goes to the best left.
 */
export function allocate(queue, room, shares = INITIAL_SHARE, { demand = new Set() } = {}) {
  const found = queue.filter((r) => r.source === "found").slice(0, room);
  const left = room - found.length;
  const rest = queue.filter((r) => r.source !== "found");
  const by = {};
  for (const r of rest) (by[regionOf(r.state)] ??= []).push(r);
  const out = [...found];
  const taken = new Set();
  for (const [region, share] of Object.entries(shares)) {
    const n = Math.floor(left * share);
    // NJ's part: the priority counties (and counties with demand) first, then around them, then the rest.
    const part = region === "nj" ? takeByShares(by[region] ?? [], n, (r) => countyGroup(r.county, demand), NJ_COUNTY_SHARE) : (by[region] ?? []).slice(0, n);
    for (const r of part) { out.push(r); taken.add(r); }
  }
  for (const r of rest) {
    if (out.length >= room) break;
    if (!taken.has(r)) { out.push(r); taken.add(r); }
  }
  return out.slice(0, room);
}

/** How many to hand on this run: the backlog is topped up, never flooded. */
export function roomFor(pending, { backlog = 600, max = 400 } = {}) {
  return Math.max(0, Math.min(max, backlog - Math.max(0, Number(pending) || 0)));
}

/** The record the resolver is given: origin at the start of the note, so it is carried (origin.mjs). */
export function asCandidate(r) {
  const origin = r.source === "found" ? `found: ${String(r.found_by ?? "discovery").replace(/[;:]/g, " ").slice(0, 30)}${r.state ? ` ${r.state}` : ""}` : `list: ${r.source}${r.state ? ` ${r.state}` : ""}`;
  return { name: String(r.name).slice(0, 200), careers_url: r.careers_url, status: "pending", note: `${origin}; catalogue priority ${r.prio?.score ?? priorityOf(r).score}` };
}

/**
 * What a catalogue of n employers costs on the free plans, from measured
 * row sizes: company_candidates about 0.45 kB a row with its indexes; a
 * board in companies about 0.35 kB, copied to each person (catalogue_sync).
 * Requests a day from the tiers, at one request a read (most answer "not
 * modified" with no body: cadence.mjs sends the validators back).
 */
export function budget(n, { boardShare = 0.35, people = 30, tiers = { hot: 0.05, warm: 0.25, dormant: 0.7 }, resolvePerDay = 2000, kbPerRead = 6 } = {}) {
  const boards = Math.round(n * boardShare);
  const candidatesMb = (n * 0.45) / 1024;
  const companiesMb = (boards * people * 0.35) / 1024;
  const reads = Math.round(boards * (tiers.hot * (24 / TIER_HOURS.hot) + tiers.warm * (24 / TIER_HOURS.warm) + tiers.dormant * (24 / TIER_HOURS.dormant)));
  return {
    employers: n, boards, rows: n + boards * people, mb: Math.round((candidatesMb + companiesMb) * 10) / 10,
    reads_per_day: reads, mb_per_day: Math.round((reads * kbPerRead) / 1024), days_to_resolve: Math.ceil(n / resolvePerDay),
  };
}

/**
 * The way to apply at an employer on this system: its own adapter (a
 * system the applier has its own steps for, or has sent on), handed to the
 * person unopened (a held system: a check at Submit), or the universal
 * agent, pending verification and behind the own-site hold. Recognising a
 * system is not being able to apply on it.
 *   paths  { system: { tier, own } } from coverage.mjs's table
 */
export function pathFor(ats, paths = {}, held = new Set(["ashby", "bamboohr", "jazzhr"])) {
  const a = String(ats ?? "").toLowerCase();
  if (!a || a === "none" || a === "custom") return "universal agent pending verification (own-site hold)";
  if (held.has(a)) return "handed to the person (held system)";
  const p = paths[a];
  if (p && (p.own > 0 || p.tier >= 3)) return "dedicated adapter";
  return "universal agent pending verification (own-site hold)";
}

/**
 * What each way of finding employers has given, from the records: per
 * origin (origin.mjs), employers added, verified (the resolver found a
 * system and checked its own list), failed, waiting; boards read; the
 * application path of the verified; and the eligible postings found at
 * them in the window, and per 1,000 employers added. Pure.
 *   candidates [{ name, status, ats, note }]   companies [{ name, ats, enabled }]
 *   jobs [{ company, score, skip_reason, applied_at }]
 */
export function measure({ candidates = [], companies = [], jobs = [], bar = null, paths = {}, held } = {}) {
  const watched = new Set(companies.filter((c) => c.enabled !== false).map((c) => employerKey(c.name)).filter(Boolean));
  const groups = new Map();
  const keysOf = new Map();
  for (const c of candidates) {
    const o = originOf(c.note);
    const g = o ? o.split(":")[0] : "other";
    const sub = o && ["list", "found"].includes(g) ? `${g}: ${o.split(":")[1].trim().split(" ")[0]}` : g;
    if (!groups.has(sub)) { groups.set(sub, { origin: sub, added: 0, verified: 0, failed: 0, pending: 0, read: 0, paths: {}, eligible: 0, sent: 0, employers_with_eligible: 0 }); keysOf.set(sub, new Set()); }
    const r = groups.get(sub);
    const key = employerKey(c.name);
    r.added++;
    if (c.status === "ok") {
      r.verified++;
      const way = pathFor(c.ats, paths, held);
      r.paths[way] = (r.paths[way] ?? 0) + 1;
    } else if (c.status === "pending") r.pending++;
    else r.failed++;
    if (key && watched.has(key)) r.read++;
    if (key) keysOf.get(sub).add(key);
  }
  const byKey = new Map();
  for (const j of jobs) {
    const k = employerKey(j.company);
    if (!k) continue;
    if (!byKey.has(k)) byKey.set(k, { eligible: 0, sent: 0 });
    const e = byKey.get(k);
    if (eligible(j, bar)) e.eligible++;
    if (j.applied_at) e.sent++;
  }
  for (const [sub, keys] of keysOf) {
    const r = groups.get(sub);
    for (const k of keys) {
      const e = byKey.get(k);
      if (!e) continue;
      r.eligible += e.eligible;
      r.sent += e.sent;
      if (e.eligible) r.employers_with_eligible++;
    }
    r.eligible_per_1000 = r.added ? Math.round((1000 * r.eligible) / r.added) : 0;
  }
  return [...groups.values()].sort((a, b) => b.added - a.added);
}

/**
 * The catalogue counted five ways, never one for another: records (a
 * branch, a campus, a listing each), unique employers (one per domain, else
 * per name), verified careers pages (the resolver found the system and its
 * own list answered), employers actively hiring (a posting in 30 days), and
 * the vacancies themselves, with the eligible among them. Pure.
 */
export function funnel({ candidates = [], companies = [], jobs = [], bar = null } = {}) {
  const employers = new Set();
  const catalogued = new Set();
  for (const r of [...candidates, ...companies]) {
    const key = employerKey(r.name);
    if (!key || catalogued.has(key)) continue;
    catalogued.add(key);
    const u = String(r.careers_url ?? r.resolved_url ?? "");
    const d = domainOf(u);
    employers.add(d && !boardFrom(u) && !SYSTEM_DOMAIN.test(d) ? `d:${d}` : `k:${key}`);
  }
  const verified = candidates.filter((c) => c.status === "ok").length + new Set(companies.filter((c) => c.enabled !== false && c.ats && c.token).map((c) => `${c.ats}:${String(c.token).toLowerCase()}`)).size;
  const hiring = new Set();
  let vacancies = 0;
  let eligibleN = 0;
  for (const j of jobs) {
    const k = employerKey(j.company);
    if (!k || !catalogued.has(k)) continue;
    hiring.add(k);
    vacancies++;
    if (eligible(j, bar)) eligibleN++;
  }
  return { records: candidates.length + companies.length, unique_employers: employers.size, verified_careers_pages: verified, actively_hiring: hiring.size, vacancies, eligible: eligibleN };
}

/**
 * The cold tier's shortlist (natcold.py, public records only) as list
 * employers: each with its own website, the source it came from kept in
 * the origin ("list: cold-overture NJ"), and a size from its locations
 * where the record has none. Candidates only: the resolver decides
 * whether a careers page and a hiring system are there.
 *   lines  NDJSON lines { name, domain, state, source, class, locations, size, promise }
 */
export function coldEmployers(lines, { max = 25000 } = {}) {
  const out = [];
  for (const line of lines ?? []) {
    if (out.length >= max) break;
    let r;
    try { r = typeof line === "string" ? JSON.parse(line) : line; } catch { continue; }
    const name = String(r?.name ?? "").trim();
    const domain = domainOf(r?.domain);
    if (!name || !domain || SYSTEM_DOMAIN.test(domain) || LISTING_HOST.test(domain)) continue;
    const size = Number(r.size) > 0 ? Number(r.size) : Math.max(0, Number(r.locations) || 0) * 25;
    out.push({ name, domain, site: careersFrom(domain), state: stateCode(r.state), source: `cold-${String(r.source ?? "list").replace(/[^a-z]/gi, "").toLowerCase() || "list"}`, industry: String(r.class ?? r.category ?? "").slice(0, 40), size, promise: Number(r.promise) || 0, county: r.county ? String(r.county).slice(0, 40) : null, signal: Number(r.signal) || 0 });
  }
  return out;
}

/** A record's state from its origin words ("list: fdic NJ", "found: feeds NY"). */
export function originState(note) {
  return stateCode(String(originOf(note) ?? "").match(/\b([A-Z]{2})$/)?.[1]);
}

/**
 * NJ, NY, PA and the East Coast counted apart, five ways never one for
 * another: business locations, unique employers and those with a website
 * (the cold tier's public records: candidates), verified careers pages
 * (the resolver found the system and its own list answered; state from
 * the record's origin, else from its first posting placed in a state), and actively hiring (a verified careers page AND a
 * posting found in the window placed in that state), and actionable
 * vacancies (a posting in the window, placed in the region, at a verified
 * employer, eligible for the person (catalogue.eligible: the score bar met,
 * not set aside for place), not yet sent, on a supported path: a dedicated
 * adapter, never a held system or the own-site hold; pathFor). Pure.
 *   cold   natcold.py's manifest.regions { NJ: { locations, employers, employers_with_website }, ... }
 *   bar    the person's score bar (null: nothing counts as eligible)
 *   paths, held   as pathFor takes them
 */
export const EAST_COAST = ["NJ", "NY", "PA", "CT", "MA", "RI", "NH", "VT", "ME", "DE", "MD", "DC", "VA", "WV", "NC", "SC", "GA", "FL"];
export function byRegionReport({ cold = {}, candidates = [], companies = [], jobs = [], bar = null, paths = {}, held } = {}) {
  const groups = { NJ: ["NJ"], NY: ["NY"], PA: ["PA"], east_coast: EAST_COAST };
  const verifiedAt = new Map();
  for (const c of candidates) {
    if (c.status !== "ok") continue;
    const k = employerKey(c.name);
    const st = originState(c.note);
    if (k && st && !verifiedAt.has(k)) verifiedAt.set(k, st);
  }
  const verifiedKeys = new Set([...verifiedAt.keys(), ...companies.filter((c) => c.enabled !== false && c.ats && c.token).map((c) => employerKey(c.name)).filter(Boolean)]);
  const hiringAt = new Map();
  const actionableAt = new Map();
  for (const j of jobs) {
    const k = employerKey(j.company);
    if (!k || !verifiedKeys.has(k)) continue;
    const st = stateCode(String(j.location ?? "").match(/,\s*([A-Z]{2})\b/)?.[1]);
    if (!st) continue;
    if (!hiringAt.has(st)) hiringAt.set(st, new Set());
    hiringAt.get(st).add(k);
    if (!j.applied_at && eligible(j, bar) && pathFor(j.ats, paths, held) === "dedicated adapter") actionableAt.set(st, (actionableAt.get(st) ?? 0) + 1);
    // A verified employer whose record names no state is placed where its postings are.
    if (!verifiedAt.has(k)) verifiedAt.set(k, st);
  }
  const out = {};
  for (const [g, sts] of Object.entries(groups)) {
    const c = cold[g] ?? null;
    const hiring = new Set();
    for (const s of sts) for (const k of hiringAt.get(s) ?? []) hiring.add(k);
    out[g] = {
      business_locations: c?.locations ?? null, unique_employers: c?.employers ?? null, with_website: c?.employers_with_website ?? null,
      verified_careers_pages: [...verifiedAt.values()].filter((s) => sts.includes(s)).length, actively_hiring: hiring.size,
      actionable_vacancies: sts.reduce((n, s) => n + (actionableAt.get(s) ?? 0), 0),
    };
  }
  return out;
}

/** A place ("Red Bank, NJ") as its NJ county through the cold tier's city -> county table, else null. */
export function njCountyOf(place, cityCounty = {}) {
  const m = String(place ?? "").match(/^\s*([^,]+),\s*(NJ|New Jersey)\b/i);
  if (!m) return null;
  const city = m[1].toLowerCase().replace(/[^a-z0-9]+/g, " ").replace(/^(the )?(township|borough|city|town|village) of /, "").replace(/ (township|twp|borough|boro|city|town|village)$/, "").trim();
  return cityCounty[city] ?? null;
}

/**
 * The owner's measured objective (1 Dec 2026): NJ employer coverage against
 * the Census count of employer establishments (County Business Patterns),
 * county by county, priority counties first. Six numbers apart, never
 * added together: CBP employer establishments; cold-tier employers with
 * evidence of employees; of them with a website; verified careers pages;
 * actively hiring (verified, a posting placed in the county in 30 days);
 * actionable vacancies (eligible, not yet sent, dedicated adapter).
 *   yardstick  manifest.yardstick (cbp_nj_by_county { county: { establishments } })
 *   nj         manifest.nj.by_county { county: { genuine_employer_evidence, evidence_with_website } }
 *   cityCounty manifest.nj_city_county; domainCounty { domain: county } from the shortlist
 * A verified employer is placed by its own domain's county (cold tier), else its first NJ posting's.
 */
export function byCountyReport({ yardstick = {}, nj = {}, candidates = [], companies = [], jobs = [], bar = null, paths = {}, held, cityCounty = {}, domainCounty = {} } = {}) {
  const cbp = yardstick?.cbp_nj_by_county ?? {};
  const cold = nj?.by_county ?? {};
  const placed = new Map();
  for (const c of candidates) {
    if (c.status !== "ok") continue;
    const k = employerKey(c.name);
    let d = null;
    try { d = domainOf(new URL(String(c.resolved_url ?? c.careers_url ?? "")).hostname); } catch { d = null; }
    const county = d ? domainCounty[d] ?? null : null;
    if (k && !placed.has(k)) placed.set(k, county);
  }
  const verified = new Set([...placed.keys(), ...companies.filter((c) => c.enabled !== false && c.ats && c.token).map((c) => employerKey(c.name)).filter(Boolean)]);
  const hiring = new Map();
  const actionable = new Map();
  for (const j of jobs) {
    const k = employerKey(j.company);
    if (!k || !verified.has(k)) continue;
    const county = njCountyOf(j.location, cityCounty);
    if (!county) continue;
    if (!placed.get(k)) placed.set(k, county);
    if (!hiring.has(county)) hiring.set(county, new Set());
    hiring.get(county).add(k);
    if (!j.applied_at && eligible(j, bar) && pathFor(j.ats, paths, held) === "dedicated adapter") actionable.set(county, (actionable.get(county) ?? 0) + 1);
  }
  const verifiedBy = new Map();
  for (const county of placed.values()) if (county) verifiedBy.set(county, (verifiedBy.get(county) ?? 0) + 1);
  const counties = [...new Set([...NJ_PRIORITY, ...NJ_AROUND, ...Object.keys(cbp).sort(), ...Object.keys(cold).filter((c) => !c.startsWith("(")).sort()])];
  return counties.map((county) => {
    const est = cbp[county]?.establishments ?? null;
    const ev = cold[county]?.genuine_employer_evidence ?? null;
    return {
      county, group: countyGroup(county), cbp_establishments: est, employers_with_evidence: ev,
      evidence_with_website: cold[county]?.evidence_with_website ?? null, verified_careers_pages: verifiedBy.get(county) ?? 0,
      actively_hiring: hiring.get(county)?.size ?? 0, actionable_vacancies: actionable.get(county) ?? 0,
      evidence_vs_cbp: est && ev != null ? Math.round((1000 * ev) / est) / 1000 : null,
    };
  });
}

async function getBody(urls, { json = true } = {}) {
  let last = "";
  for (const url of urls) {
    for (let attempt = 0; attempt < 4; attempt++) {
      try {
        const res = await fetch(url, { headers: { "User-Agent": UA, Accept: json ? "application/json" : "*/*" }, signal: AbortSignal.timeout(90_000) });
        if (res.ok) return json ? await res.json() : Buffer.from(await res.arrayBuffer());
        last = `HTTP ${res.status}`;
        if (res.status !== 429 && res.status < 500) break;
        const asked = Number(res.headers.get("retry-after"));
        await new Promise((r) => setTimeout(r, Math.min(60_000, (asked > 0 ? asked : 5 * 2 ** attempt) * 1000)));
      } catch (e) {
        last = String(e?.name ?? e).slice(0, 40);
      }
    }
  }
  throw new Error(last || "no answer");
}

if (process.env.NATCAT_IMPORT_ONLY !== "1" && process.argv[1]?.endsWith("natcat.mjs")) {
  const SUPABASE_URL = process.env.SUPABASE_URL;
  const ANON_KEY = process.env.SUPABASE_ANON_KEY;
  const APPLY = process.env.APPLY === "true";
  const DAYS = Number(process.env.CATALOGUE_DAYS || 14);
  const WANT = String(process.env.CATALOGUE_SOURCES || "found,fdic,ipeds").split(",").map((s) => s.trim()).filter(Boolean);
  if (!SUPABASE_URL || !ANON_KEY || !hasLogin()) {
    console.error("Missing SUPABASE_URL, SUPABASE_ANON_KEY, APPLYPILOT_EMAIL or APPLYPILOT_PASSWORD.");
    process.exit(1);
  }
  const sign = await fetch(`${SUPABASE_URL}/auth/v1/token?grant_type=password`, {
    method: "POST",
    headers: { apikey: ANON_KEY, "Content-Type": "application/json" },
    body: signInBody(),
  });
  if (!sign.ok) throw new Error(`Sign-in failed ${sign.status}`);
  const ACCESS = (await sign.json()).access_token;
  const db = async (path, init = {}) => {
    const res = await fetch(`${SUPABASE_URL}/rest/v1/${path}`, { ...init, headers: { apikey: ANON_KEY, Authorization: `Bearer ${ACCESS}`, "Content-Type": "application/json", ...(init.headers || {}) } });
    if (!res.ok) throw new Error(`DB ${res.status}: ${(await res.text()).slice(0, 120)}`);
    const text = await res.text();
    return text ? JSON.parse(text) : null;
  };

  const fs = await import("node:fs");
  const COLD_IN = process.env.CATALOGUE_COLD_IN || "";
  function coldManifest() {
    try { return COLD_IN ? JSON.parse(fs.readFileSync(`${COLD_IN}/manifest.json`, "utf8")) : null; } catch { return null; }
  }

  // What is held, and where people live.
  const candidates = await allRows(db, "company_candidates?select=name,careers_url,resolved_url,status,ats,note");
  const companies = await allRows(db, "companies?select=name,ats,token,careers_url,enabled");
  const held = heldFrom({ candidates, companies });
  const [prof] = (await db("profile?select=home_state&limit=1").catch(() => [])) ?? [];
  const [cfg] = (await db("search_config?select=auto_apply_score,include_remote,remote_ok,locations&limit=1").catch(() => db("search_config?select=auto_apply_score,include_remote&limit=1").catch(() => []))) ?? [];
  const extra = String(process.env.CATALOGUE_STATES || "").split(",").filter(Boolean);
  // The person's stated places ("Denver, CO") as states, with the home state.
  const stated = (Array.isArray(cfg?.locations) ? cfg.locations : String(cfg?.locations ?? "").split(/[;\n]/)).map((l) => String(l).split(",").at(-1)?.trim()).filter(Boolean);
  const ctx = { ...statesOf([prof?.home_state, ...stated, ...extra].filter(Boolean)), remote: Boolean(cfg?.remote_ok ?? cfg?.include_remote) };
  const pending = candidates.filter((c) => c.status === "pending").length;
  console.log(`catalogue holds ${candidates.length} employer(s) on the shared list (${pending} waiting for the resolver, ${candidates.filter((c) => c.status === "ok").length} resolved), ${companies.length} board row(s); home states ${ctx.states.size}, around them ${ctx.near.size}`);

  // 0. What each way of finding employers has given so far (30 days of postings).
  try {
    process.env.COVERAGE_IMPORT_ONLY = "1";
    const { rowsFromHere } = await import("./coverage.mjs");
    const paths = Object.fromEntries(rowsFromHere().rows.map((r) => [r.system, { tier: r.tier, own: r.path?.own ?? 0 }]));
    const since30 = new Date(Date.now() - 30 * 86_400_000).toISOString();
    const jobs30 = await allRows(db, `jobs?found_at=gte.${encodeURIComponent(since30)}&select=company,score,skip_reason,applied_at,location,ats&order=id.asc`).catch(() => allRows(db, `jobs?found_at=gte.${encodeURIComponent(since30)}&select=company,score,skip_reason,applied_at,location&order=id.asc`)).catch(() => []);
    const heldSystems = new Set(String(process.env.HOLD_SYSTEMS || "ashby,bamboohr,jazzhr").toLowerCase().split(",").map((x) => x.trim()).filter(Boolean));
    const f = funnel({ candidates, companies, jobs: jobs30, bar: cfg?.auto_apply_score ?? null });
    console.log(`catalogue, counted apart: records ${f.records}; unique employers ${f.unique_employers}; verified careers pages ${f.verified_careers_pages}; actively hiring (a posting in 30 d) ${f.actively_hiring}; vacancies ${f.vacancies}, eligible ${f.eligible}`);
    for (const r of measure({ candidates, companies, jobs: jobs30, bar: cfg?.auto_apply_score ?? null, paths, held: heldSystems })) {
      console.log(`by origin ${r.origin}: added ${r.added}, verified ${r.verified}, failed ${r.failed}, waiting ${r.pending}, read ${r.read}; paths ${JSON.stringify(r.paths)}; eligible postings 30 d ${r.eligible} at ${r.employers_with_eligible} employer(s), sent ${r.sent}; eligible per 1,000 added ${r.eligible_per_1000}`);
    }
    // NJ, NY, PA and the East Coast apart: the cold tier's public records (candidates) beside what is verified and hiring.
    const manifest = coldManifest();
    const rep = byRegionReport({ cold: manifest?.regions ?? {}, candidates, companies, jobs: jobs30, bar: cfg?.auto_apply_score ?? null, paths, held: heldSystems });
    for (const [g, r] of Object.entries(rep)) console.log(`by region ${g.toLowerCase()}: business locations ${r.business_locations ?? "n/a"} (cold, candidates); unique employers ${r.unique_employers ?? "n/a"}; with a website ${r.with_website ?? "n/a"}; verified careers pages ${r.verified_careers_pages}; actively hiring (verified, a posting placed here in 30 d) ${r.actively_hiring}; actionable vacancies (eligible, not yet sent, dedicated adapter) ${r.actionable_vacancies}`);
    // The conversion funnel (convert.mjs): where each shared-list employer stands, and every loss in one of four classes. Counts only.
    try {
      const cv = await import("./convert.mjs");
      const { knowledgeFromNote } = await import("./discoknow.mjs");
      const rows = cv.rowsFromRecords({ candidates, companies, jobs: jobs30, bar: cfg?.auto_apply_score ?? null }, { employerKey, originState, eligible, knowledgeFromNote });
      for (const l of cv.funnelLines(cv.funnel(rows))) console.log(l);
      // asr/disc: what the unsupported-platform loss is made of, by system (counts only).
      const sr = await import("./sysread.mjs");
      for (const l of cv.unsupportedLines(cv.unsupportedBy(rows), { notRead: sr.NOT_READ, sysReaders: sr.READERS })) console.log(l);
    } catch (e) {
      console.log(`conversion: not counted (${String(e?.message ?? e).slice(0, 60)})`);
    }
    // The measured objective: NJ coverage against the Census count of employer establishments, priority counties first.
    if (manifest?.yardstick?.cbp_nj_by_county) {
      let domainCounty = {};
      try {
        const text = zlib.gunzipSync(fs.readFileSync(`${COLD_IN}/shortlist.ndjson.gz`), { maxOutputLength: 64 * 1024 * 1024 }).toString("utf8");
        for (const line of text.split("\n")) {
          try { const r = JSON.parse(line); if (r.state === "NJ" && r.county && r.domain) domainCounty[r.domain] = r.county; } catch { /* a bad line is skipped */ }
        }
      } catch { domainCounty = {}; }
      const rows = byCountyReport({ yardstick: manifest.yardstick, nj: manifest.nj ?? {}, candidates, companies, jobs: jobs30, bar: cfg?.auto_apply_score ?? null, paths, held: heldSystems, cityCounty: manifest.nj_city_county ?? {}, domainCounty });
      for (const r of rows) console.log(`by county ${r.group} ${r.county}: CBP employer establishments ${r.cbp_establishments ?? "n/a"}; employers with evidence of employees ${r.employers_with_evidence ?? "n/a"} (${r.evidence_vs_cbp ?? "n/a"} of CBP); with a website ${r.evidence_with_website ?? "n/a"}; verified careers pages ${r.verified_careers_pages}; actively hiring ${r.actively_hiring}; actionable vacancies ${r.actionable_vacancies}`);
    }
    if (manifest?.minimised) console.log(`cold tier minimised: ${manifest.minimised.person_like_dropped} person-like record(s) dropped of ${manifest.minimised.records_before}; nj ${Object.values(manifest.minimised.person_like_by_state?.NJ ?? {}).reduce((a, b) => a + b, 0)}, ny ${Object.values(manifest.minimised.person_like_by_state?.NY ?? {}).reduce((a, b) => a + b, 0)}, pa ${Object.values(manifest.minimised.person_like_by_state?.PA ?? {}).reduce((a, b) => a + b, 0)}`);
  } catch (e) {
    console.log(`measure: not read (${String(e?.message ?? e).slice(0, 60)})`);
  }
  const room = roomFor(pending, { backlog: Number(process.env.CATALOGUE_BACKLOG || 600), max: Number(process.env.CATALOGUE_MAX || 400) });

  // 1. The hook: employers discovery found postings for.
  const fresh = [];
  if (WANT.includes("found")) {
    const since = new Date(Date.now() - DAYS * 86_400_000).toISOString();
    const jobs = await allRows(db, `jobs?found_at=gte.${encodeURIComponent(since)}&select=company,url,apply_url,source,score,skip_reason,location,found_at&order=id.asc`).catch(() => []);
    const { fresh: found, tally } = fromPostings(jobs, held, { bar: cfg?.auto_apply_score ?? null });
    console.log(`found by discovery, ${DAYS} days: ${tally.postings} posting(s) from ${tally.employers} employer(s); already catalogued ${tally.held}; seen only on another site's listing ${tally.listing_only}; new ${tally.fresh} (with an eligible posting ${found.filter((f) => f.eligible > 0).length})`);
    fresh.push(...found);
  }

  // 2. The public lists. Every record read is kept for the cold tier (CATALOGUE_COLD_OUT): public business data only.
  const cold = [];
  for (const kind of ["fdic", "ipeds"]) {
    if (!WANT.includes(kind)) continue;
    // A list is asked for only when there is room after discovery's own finds.
    if (fresh.length >= room && process.env.CATALOGUE_READ_LISTS !== "always") { console.log(`${kind}: not asked this run (no room after discovery's finds)`); continue; }
    try {
      const list = kind === "fdic" ? fdicEmployers(await getBody(SOURCES.fdic.urls)) : ipedsEmployers(csvRows(unzipText(await getBody(SOURCES.ipeds.urls, { json: false }), /^hd\d{4}\.csv$/i) ?? ""));
      for (const e of list) cold.push({ name: e.name, domain: e.domain, careers_url: e.site, state: e.state, source: e.source, industry: e.industry, size: e.size });
      const tally = {};
      const rows = freshFromList(list, held, tally);
      const inHome = rows.filter((r) => ctx.states.has(r.state)).length;
      const around = rows.filter((r) => ctx.near.has(r.state)).length;
      console.log(`${kind}: ${list.length} listed; no web address ${tally.no_site ?? 0}; already catalogued ${tally.held ?? 0}; new ${rows.length} (home state ${inHome}, around it ${around}, elsewhere ${rows.length - inHome - around})`);
      fresh.push(...rows);
    } catch (e) {
      console.log(`${kind}: could not be read (${String(e?.message ?? e).slice(0, 60)})`);
    }
  }

  // 2b. The cold tier (natcold.py's shortlist of public records with a website), when given: candidates for the resolver, the most promising first.
  if (COLD_IN) {
    try {
      const text = zlib.gunzipSync(fs.readFileSync(`${COLD_IN}/shortlist.ndjson.gz`), { maxOutputLength: 64 * 1024 * 1024 }).toString("utf8");
      const list = coldEmployers(text.split("\n"), { max: Number(process.env.CATALOGUE_COLD_MAX || 25000) });
      const tally = {};
      const rows = freshFromList(list, held, tally);
      const inHome = rows.filter((r) => ctx.states.has(r.state)).length;
      const around = rows.filter((r) => ctx.near.has(r.state)).length;
      const m = coldManifest();
      const ov = m?.licences?.overture;
      if (ov) console.log(`cold tier licence: Overture places release ${ov.release ?? "?"}, ${ov.licence}; on Overture's attribution page this run: ${ov.confirmed_on_attribution_page === true ? "confirmed" : ov.confirmed_on_attribution_page === false ? "NOT found" : "page not read"}`);
      console.log(`cold tier: ${m?.totals?.locations ?? "?"} location(s), ${m?.totals?.employers ?? "?"} employer(s) held cold; shortlist ${list.length}; already catalogued ${tally.held ?? 0}; new ${rows.length} (home state ${inHome}, around it ${around}, elsewhere ${rows.length - inHome - around})`);
      fresh.push(...rows);
    } catch (e) {
      console.log(`cold tier: not read (${String(e?.message ?? e).slice(0, 60)})`);
    }
  }

  // 3. Topped up, the most useful first.
  const queue = queueOrder(fresh, ctx);
  // The regions' shares: the owner's starting split, moved by the people's own places and where eligible postings were found.
  const shares = sharesFrom([...[...ctx.states].map((st) => ({ state: st, weight: 5 })), ...fresh.filter((r) => r.source === "found" && r.eligible > 0).map((r) => ({ state: r.state, weight: r.eligible }))]);
  // NJ counties with demand: the people's stated places and where eligible postings were found (counted, never named in the log).
  const cityCounty = coldManifest()?.nj_city_county ?? {};
  const demandBy = njDemand([...(Array.isArray(cfg?.locations) ? cfg.locations : String(cfg?.locations ?? "").split(/[;\n]/)), ...fresh.filter((r) => r.source === "found" && r.eligible > 0).flatMap((r) => r.places ?? [])], cityCounty);
  const demand = new Set(demandBy.keys());
  const now = allocate(queue, room, shares, { demand });
  const byRegion = {};
  for (const r of now) byRegion[regionOf(r.state)] = (byRegion[regionOf(r.state)] ?? 0) + 1;
  const byCounty = {};
  for (const r of now) if (r.state === "NJ") byCounty[countyGroup(r.county, demand)] = (byCounty[countyGroup(r.county, demand)] ?? 0) + 1;
  console.log(`regions' shares ${JSON.stringify(shares)}; this run by region ${JSON.stringify(byRegion)}; county groups ${JSON.stringify(byCounty)} (counties with demand ${demand.size})`);
  const tiers = { hot: 0, warm: 0, dormant: 0 };
  for (const r of queue) tiers[r.prio.tier]++;
  console.log(`new employers ${queue.length}: hot ${tiers.hot}, warm ${tiers.warm}, dormant ${tiers.dormant}; room in the resolver's queue ${room}; this run ${now.length} (found by discovery ${now.filter((r) => r.source === "found").length}, fdic ${now.filter((r) => r.source === "fdic").length}, ipeds ${now.filter((r) => r.source === "ipeds").length}, cold tier ${now.filter((r) => String(r.source).startsWith("cold-")).length})`);
  const b = budget(candidates.length + queue.length);
  console.log(`at ${b.employers} employers: about ${b.rows} rows, ${b.mb} MB; ${b.reads_per_day} reads a day (${b.mb_per_day} MB); ${b.days_to_resolve} day(s) for the resolver to look at all`);
  const twenty = budget(20000);
  console.log(`at 20000 employers: about ${twenty.rows} rows, ${twenty.mb} MB; ${twenty.reads_per_day} reads a day (${twenty.mb_per_day} MB); ${twenty.days_to_resolve} day(s) to resolve`);

  if (process.env.CATALOGUE_COLD_OUT) {
    // The public lists only: which employers discovery found for somebody says something about their search, and an artifact of a public repository is public.
    if (cold.length) (await import("node:fs")).writeFileSync(process.env.CATALOGUE_COLD_OUT, cold.map((r) => JSON.stringify({ ...r, state: r.state ?? "XX", seen: new Date().toISOString().slice(0, 10) })).join("\n") + "\n");
    console.log(`cold tier: ${cold.length} record(s) written for the columnar step`);
  }

  if (APPLY && now.length) {
    let added = 0;
    const rows = now.map(asCandidate);
    for (let i = 0; i < rows.length; i += 50) {
      try {
        await db("company_candidates?on_conflict=user_id,careers_url", { method: "POST", headers: { Prefer: "resolution=ignore-duplicates,return=minimal" }, body: JSON.stringify(rows.slice(i, i + 50)) });
        added += Math.min(50, rows.length - i);
      } catch (e) {
        console.log(`a batch could not be saved: ${String(e?.message ?? e).slice(0, 100)}`);
      }
    }
    console.log(`added ${added} employer(s) for the resolver to look at.`);
  } else if (now.length) {
    console.log(`report only: would add ${now.length} employer(s)`);
  }
}
