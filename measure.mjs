// Measure how far every waiting job is from home.
//
// The applier now refuses any job that is not remote or measured inside the
// commuting radius — and the first run under that rule found 685 of 699
// queued jobs had never been measured at all. Discovery measures as it goes,
// but inside a request that has to finish in seconds: about twenty new places
// a run, twice a day, against a backlog of several hundred. An application
// went to Buffalo, 350 miles away, in the gap.
//
// This does the same measuring where there is no clock on it. Places repeat
// heavily, so each distinct one is looked up once — the shared cache first,
// then OpenStreetMap's free geocoder at its one request a second — and every
// job in that place gets its distance. Jobs beyond the radius are skipped
// with the reason; jobs within it become applicable; jobs whose posting names
// no place stay unmeasured and are counted, not guessed.
//
// Nothing here costs anything, and nothing leaves but place names.

import { login, signInEmail } from "./enginecreds.mjs";
import { allRows } from "./pages.mjs";
import { DescCache, readStamps, readTexts } from "./descache.mjs";
import { guardLogs, hideNames } from "./quiet.mjs";
import { readLocation, nearest, placesKnown, residency } from "./geo.mjs";
import { providerPlaces, betterLocation, employerTowns, withEmployerState, vague, namesFewer, UNNAMED_MORE } from "./placing.mjs";
import crypto from "node:crypto";
import fs from "node:fs";

/**
 * Which reading of the map this is: a few letters that change when the list
 * of towns or the way a location is read changes, and at no other time.
 *
 * A posting whose place could not be worked out is tried again — but only
 * when there is something new to try it with. It was being tried on every
 * run: some four hundred postings, each with its whole text fetched, every
 * hour or three, to reach the same answer. Each is now marked with the
 * reading that failed on it and left alone until the reading is a
 * different one. A posting's own words do not change once it is saved, so a
 * better map is the only new information there can be.
 */
export const MAP_READING = (() => {
  try {
    return crypto.createHash("sha256").update(fs.readFileSync(new URL("./geo.mjs", import.meta.url))).update(fs.readFileSync(new URL("./placing.mjs", import.meta.url))).update(fs.readFileSync(new URL("./data/us-cities.tsv", import.meta.url))).digest("hex").slice(0, 8);
  } catch {
    return "unread";
  }
})();
// And every three days, whatever the reading: a posting's own system can
// publish its places later than its list did, the geocoder's budget may have
// run out before reaching it, and the employer's other postings (which can
// say which state a town written alone is in) grow. Three days, not hours:
// the trying fetches each posting's text.
export const TRY_EPOCH = Math.floor(Date.now() / (3 * 86_400_000)).toString(36);
const TRIED = `[map ${MAP_READING}.${TRY_EPOCH}]`;
// Nothing this prints names an employer, a posting or a place: see quiet.mjs.
guardLogs();
const SUPABASE_URL = process.env.SUPABASE_URL;
const ANON_KEY = process.env.SUPABASE_ANON_KEY;
// Whose round this is, when the runner is doing somebody else's: see forusers.mjs.
const ACT_AS = process.env.AP_ACT_AS ? { "x-act-as": process.env.AP_ACT_AS } : {};
const AP_EMAIL = signInEmail();
const AP_PASSWORD = login().password;
const APPLY = process.env.APPLY === "true"; // off: measure and report, write nothing
const MAX_LOOKUPS = Number(process.env.MAX_LOOKUPS ?? 600);

let ACCESS = "";
let REFRESH = "";
let EXPIRES = 0;
async function auth(body, grant) {
  const res = await fetch(`${SUPABASE_URL}/auth/v1/token?grant_type=${grant}`, {
    method: "POST",
    headers: { apikey: ANON_KEY, ...ACT_AS, "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  if (!res.ok) throw new Error(`Sign-in failed ${res.status}`);
  const j = await res.json();
  ACCESS = j.access_token;
  REFRESH = j.refresh_token;
  EXPIRES = Date.now() + (j.expires_in - 120) * 1000;
}
async function db(path, init = {}) {
  if (Date.now() > EXPIRES) await auth({ refresh_token: REFRESH }, "refresh_token");
  const res = await fetch(`${SUPABASE_URL}/rest/v1/${path}`, {
    ...init,
    headers: {
      apikey: ANON_KEY, ...ACT_AS,
      Authorization: `Bearer ${ACCESS}`,
      "Content-Type": "application/json",
      ...(init.headers || {}),
    },
  });
  if (!res.ok) throw new Error(`DB ${res.status}: ${(await res.text()).slice(0, 160)}`);
  const text = await res.text();
  return text ? JSON.parse(text) : null;
}

// ---------------------------------------------------------------------------
// Reading a place out of a location string
// ---------------------------------------------------------------------------
// The whole string, not its first word: Workday writes "US - NJ -
// Lawrenceville", and a rule that stopped at a leading "US" threw the town
// away with the country.
const NON_PLACE = /^(remote.*|anywhere|various|multiple\s+locations|\d+\s+locations?|united states( of america)?|usa?|north america|worldwide|global|virtual|field|nationwide)$/i;

/** One posting's location string, as the distinct places it names. */
export function placesIn(raw) {
  if (!raw) return [];
  const out = [];
  // "A; B +2 more": the count of places not named is not a place.
  raw = String(raw).replace(UNNAMED_MORE, "");
  // "New York, NY; Boston, MA" and "New York, NY | Remote" name several.
  for (let s of String(raw).split(/\s*(?:;|\||\bor\b|\/(?=\s))\s*/i)) {
    s = s.trim();
    if (!s || NON_PLACE.test(s)) continue;
    s = s
      .replace(/\s*\(.*?\)\s*/g, " ")
      .replace(/\b(remote|hybrid|on-?site|flexible|office|headquarters|hq)\b/gi, " ")
      .replace(/\b\d{5}(-\d{4})?\b/g, " ")
      .replace(/,(?=\S)/g, ", ")
      .replace(/\s*[-–—]\s*/g, ", ")
      .replace(/\s{2,}/g, " ")
      .trim()
      .replace(/^,|,$/g, "")
      .trim();
    let bits = s.split(",").map((p) => p.trim()).filter(Boolean);
    if (bits.length > 2 && /^\d+\s+\S/.test(bits[0])) bits.shift();
    // "US, NJ, Lawrenceville" is a town with its country and state in front.
    while (bits.length > 1 && /^(us|usa|united states)$/i.test(bits[0])) bits.shift();
    if (bits.length === 2 && /^[A-Z]{2}$/.test(bits[0]) && !/^[A-Z]{2}$/.test(bits[1])) bits = [bits[1], bits[0]];
    s = bits.join(", ");
    if (s.length < 3 || NON_PLACE.test(s)) continue;
    out.push(s);
  }
  return [...new Set(out)];
}

const STATE_NAME_TO_CODE = {
  alabama: "AL", alaska: "AK", arizona: "AZ", arkansas: "AR", california: "CA", colorado: "CO", connecticut: "CT",
  delaware: "DE", florida: "FL", georgia: "GA", hawaii: "HI", idaho: "ID", illinois: "IL", indiana: "IN", iowa: "IA",
  kansas: "KS", kentucky: "KY", louisiana: "LA", maine: "ME", maryland: "MD", massachusetts: "MA", michigan: "MI",
  minnesota: "MN", mississippi: "MS", missouri: "MO", montana: "MT", nebraska: "NE", nevada: "NV", "new hampshire": "NH",
  "new jersey": "NJ", "new mexico": "NM", "new york": "NY", "north carolina": "NC", "north dakota": "ND", ohio: "OH",
  oklahoma: "OK", oregon: "OR", pennsylvania: "PA", "rhode island": "RI", "south carolina": "SC", "south dakota": "SD",
  tennessee: "TN", texas: "TX", utah: "UT", vermont: "VT", virginia: "VA", washington: "WA", "west virginia": "WV",
  wisconsin: "WI", wyoming: "WY", "district of columbia": "DC",
};
const STATE_CODES = new Set(Object.values(STATE_NAME_TO_CODE));

/**
 * Plainer ways of saying the same place, for when the geocoder cannot find
 * it as an employer wrote it. Workday writes "NJ - Florham Park - 100 Park
 * Ave" and "Edison NJ Distribution Center": the town and the state are in
 * there, with a street or a building's name around them.
 *
 * Only ever a town WITH its state. A town's name alone is a dozen towns, and
 * the wrong one within the radius is an application sent a state away.
 */
export function simplerPlaces(place) {
  const FACILITY =
    /\s*\b(?:(?:distribution|fulfil+ment|service|support|call|contact|data|tech(?:nology)?|corporate|regional|sales|customer|operations|innovation|research|medical|health)\s+)*(?:center|centre|offices?|campus|plant|store|warehouse|facility|site|building|bldg|hub|depot|terminal|branch|hq|headquarters|hospital|clinic|lab(?:orator(?:y|ies))?)\b.*$/i;
  let state = null;
  const towns = [];
  for (let b of String(place).split(",").map((x) => x.trim()).filter(Boolean)) {
    const whole = b.length === 2 && STATE_CODES.has(b.toUpperCase()) ? b.toUpperCase() : STATE_NAME_TO_CODE[b.toLowerCase()];
    if (whole) { state ??= whole; continue; }
    if (/^(us|usa|united states( of america)?)$/i.test(b)) continue;
    if (/^\d/.test(b)) continue; // a street address, a store number
    // "Edison NJ Distribution Center": the state inside the same piece.
    const inside = b.match(/^(.*?\S)\s+([A-Z]{2})\b(.*)$/);
    if (inside && STATE_CODES.has(inside[2])) { state ??= inside[2]; b = inside[1]; }
    b = b.replace(FACILITY, "").replace(/\s*#?\d+\s*$/, "").trim();
    if (b.length >= 3 && !/^\d/.test(b)) towns.push(b);
  }
  if (!state) return [];
  const same = (p) => p.trim().toLowerCase().replace(/\s+/g, " ");
  return [...new Set(towns.map((t) => `${t}, ${state}`))].filter((p) => same(p) !== same(place)).slice(0, 3);
}

/**
 * A posting whose location names no place, only remote work, as the
 * employer wrote it: "Remote", "Remote-NJ; Remote-NY; Remote-PA", "Remote,
 * United States". Discovery keeps such a posting as remote (the jobs.remote
 * flag); measuring never did, so it waited forever as "no distance measured
 * (and not remote)": 17 of the owner's 25 on 1 Dec (verify 46565688016,
 * "remote words only"). Read here by the same rule, and only where every
 * piece says remote and what is left beside the word is nothing, the
 * country, or a U.S. state (the states it keeps itself to are then judged
 * by the residency pass below, as for any remote posting). Never where a
 * piece names a town, a country abroad, or a count of places; never where
 * the title or the field says hybrid, on-site or in person. Pure.
 */
export function remoteByWords(location, title = "") {
  const loc = String(location ?? "").trim();
  if (!loc || loc.length > 400) return false;
  if (/\b(hybrid|on-?site|onsite|in[- ]person|in[- ]office|office[- ]based)\b/i.test(`${loc} ${title ?? ""}`)) return false;
  const pieces = loc.split(/\s*(?:;|\||\n|•|·)\s*/).map((x) => x.trim()).filter(Boolean);
  if (!pieces.length || pieces.length > 60) return false;
  const WORD = /\b(?:fully\s+|100%\s+)?(?:remote|work from home|wfh|telecommut\w*|virtual)\b/gi;
  for (const piece of pieces) {
    if (!WORD.test(piece)) return false;
    WORD.lastIndex = 0;
    const rest = piece.replace(WORD, " ").replace(/[()[\]]/g, " ").replace(/[\s:\-–—/]+/g, " ").replace(/\s*,\s*/g, ",").replace(/^[\s,]+|[\s,]+$/g, "").trim()
      .replace(/^(?:in|within|from|only|location|based)\s+/i, "").replace(/\s+(?:only|based)$/i, "").trim();
    if (!rest) continue;
    // What is left: the country, or U.S. states ("NJ", "New Jersey", "NJ, NY", "NJ or NY"), and nothing else.
    const COUNTRY = /^(?:us|usa|u\.s\.a?\.?|united states(?: of america)?)$/i;
    const stateOnly = (t) => {
      const u = String(t).trim().replace(/^(?:us|usa|united states(?: of america)?)\s+/i, "").replace(/\s+(?:us|usa|united states(?: of america)?)$/i, "").trim();
      if (!u) return true;
      if (STATE_NAME_TO_CODE[u.toLowerCase()]) return true;
      // State codes only as the employer writes them, in capitals: "Remote-ON" (Ontario) and "in" are not read as states.
      const codes = u.split(/\s+/);
      return codes.every((c) => c.length === 2 && c === c.toUpperCase() && STATE_CODES.has(c));
    };
    const parts = rest.split(/\s*,\s*|\s+(?:or|and|&)\s+/i).filter(Boolean);
    if (parts.length && parts.every((x) => COUNTRY.test(x.trim()) || stateOnly(x))) continue;
    return false;
  }
  return true;
}

/** A location by its shape only: letters, digits and where a state code sits. */
const shapeOfPlace = (s) =>
  String(s ?? "")
    .replace(/\b[A-Z]{2}\b/g, (m) => (STATE_CODES.has(m) ? "§" : m))
    .replace(/[A-Za-z]+/g, "a")
    .replace(/\d+/g, "9")
    .replace(/§/g, "ST")
    .slice(0, 44);

export function milesBetween(aLat, aLon, bLat, bLon) {
  const rad = (d) => (d * Math.PI) / 180;
  const dLat = rad(bLat - aLat);
  const dLon = rad(bLon - aLon);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(aLat)) * Math.cos(rad(bLat)) * Math.sin(dLon / 2) ** 2;
  return 3958.8 * 2 * Math.asin(Math.sqrt(h));
}

// ---------------------------------------------------------------------------
// Looking a place up: the shared cache, then the geocoder, one a second
// ---------------------------------------------------------------------------
const seen = new Map();
let lookups = 0;
const keyOf = (place) => place.trim().toLowerCase().replace(/\s+/g, " ");

async function locate(place) {
  const key = keyOf(place);
  if (seen.has(key)) return seen.get(key);

  const cached = await db(`geo_cache?place=eq.${encodeURIComponent(key)}&select=lat,lon,found&limit=1`).catch(() => null);
  if (cached?.[0]) {
    const point = cached[0].found ? { lat: cached[0].lat, lon: cached[0].lon } : null;
    seen.set(key, point);
    return point;
  }
  if (lookups >= MAX_LOOKUPS) return undefined; // not looked up; say so rather than call it a miss

  lookups++;
  let point = null;
  try {
    const url = new URL("https://nominatim.openstreetmap.org/search");
    url.searchParams.set("q", place);
    url.searchParams.set("format", "json");
    url.searchParams.set("limit", "1");
    url.searchParams.set("countrycodes", "us");
    const res = await fetch(url, {
      signal: AbortSignal.timeout(10_000),
      headers: { "User-Agent": "ApplyNow/1.0 (personal job search tool)", Accept: "application/json" },
    });
    if (res.ok) {
      const arr = await res.json();
      if (Array.isArray(arr) && arr[0]?.lat && arr[0]?.lon) {
        point = { lat: parseFloat(arr[0].lat), lon: parseFloat(arr[0].lon) };
      }
    }
  } catch {
    // a failed request is not a place that does not exist; do not cache it
    await new Promise((r) => setTimeout(r, 1100));
    return undefined;
  }
  seen.set(key, point);
  // Where a town is does not depend on whether this run writes job results,
  // so the cache is filled either way and a report-only run is not wasted.
  {
    await db("geo_cache?on_conflict=place", {
      method: "POST",
      headers: { Prefer: "resolution=merge-duplicates,return=minimal" },
      body: JSON.stringify([{ place: key, lat: point?.lat ?? null, lon: point?.lon ?? null, found: !!point }]),
    }).catch(() => {});
  }
  await new Promise((r) => setTimeout(r, 1100)); // the geocoder asks for one a second
  return point;
}

// ---------------------------------------------------------------------------
// Reading a posting's own system for its places (placing.mjs), a few hundred
// a run at most, a quarter of a second apart. Public pages only; nothing is
// signed in to and nothing is sent but the request for the posting.
// ---------------------------------------------------------------------------
const MAX_READS = Number(process.env.MAX_POSTING_READS ?? 300);
let reads = 0;
// The reads stop after READ_BUDGET_MS of reading too (pacing below can
// make a run of them slow); what is left is read on the next run.
const READ_BUDGET_MS = Number(process.env.POSTING_READ_BUDGET_MS ?? 8 * 60_000);
let firstRead = 0;
const readsLeft = () => reads < MAX_READS && (!firstRead || Date.now() - firstRead < READ_BUDGET_MS);
// One host is asked at most once in HOST_GAP_MS, and a "too many requests"
// (429) is waited out as the host asks (Retry-After, at most 15 s) and asked
// again, twice at most. 30 Nov: thirty fresh Workday postings whose list
// says only "N Locations" were asked for their places a quarter-second
// apart, all at one host; every answer was 429 (verify 46461622777), so
// none was ever placed and no claim could take them.
const HOST_GAP_MS = Number(process.env.POSTING_READ_GAP_MS ?? 1500);
const lastAsked = new Map();
const PACED = { waited: 0, refused: 0 };
/** How long to wait before asking again after an answer, or null not to ask again. Pure. */
export function waitAfter(status, retryAfter, attempt, tries = 3) {
  if (status !== 429 || attempt + 1 >= tries) return null;
  const s = Number(retryAfter);
  return Math.min(15_000, Number.isFinite(s) && s > 0 ? s * 1000 : 3000 * (attempt + 1));
}
async function fetchText(url, accept) {
  if (!readsLeft()) return null;
  reads++;
  firstRead ||= Date.now();
  let host = "";
  try { host = new URL(url).host; } catch { return null; }
  for (let attempt = 0; ; attempt++) {
    const gap = (lastAsked.get(host) ?? 0) + HOST_GAP_MS - Date.now();
    if (gap > 0) await new Promise((r) => setTimeout(r, gap));
    lastAsked.set(host, Date.now());
    try {
      const res = await fetch(url, {
        signal: AbortSignal.timeout(15_000),
        headers: { Accept: accept, "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36" },
      });
      await new Promise((r) => setTimeout(r, 250));
      const wait = waitAfter(res.status, res.headers.get("retry-after"), attempt);
      if (wait != null) {
        PACED.waited++;
        await new Promise((r) => setTimeout(r, wait));
        continue;
      }
      if (res.status === 429) PACED.refused++;
      if (!res.ok) return null;
      return (await res.text()).slice(0, 3_000_000);
    } catch {
      return null;
    }
  }
}

/**
 * Everything beyond the plain reading of the field, in order, each only
 * where the one before placed nothing: the posting's own system's places
 * (written back to the field, as the posting's own words); a town written
 * with its state that the list of towns does not hold, asked of the
 * geocoder exactly as written; and a town written alone, given the state
 * the same employer's own postings put it in (never under the same-state
 * rule, which is read from the field itself).
 *
 * Returns { best, location, how, deferred, state } — best null when nothing
 * placed it; location the field to write when the system's own says more.
 */
export async function placeMore(job, read, home, { towns = null, sameState = false, locateFn = null, fetchFn = fetchText } = {}) {
  const find = locateFn ?? locate;
  let location = null;
  let how = null;
  let deferred = false;
  let now = read;
  const more = { title: job.title, description: job.description, remote: job.remote };
  const tryProvider = vague(job.location) || !read.places.length;
  if (tryProvider && (job.url || job.apply_url)) {
    if (fetchFn === fetchText && !readsLeft()) deferred = true;
    else {
      const got = await providerPlaces(job, fetchFn).catch(() => null);
      const better = betterLocation(job.location, got);
      if (better) {
        location = better;
        now = readLocation(better, more);
        how = `the posting's own system (${got.from})`;
      }
    }
  }
  const stateOfName = (n) => (String(n ?? "").match(/,\s*([A-Z]{2})$/) ?? [])[1] ?? null;
  let best = nearest(now, home);
  if (best) {
    const p = now.places.reduce((a, b) => (milesBetween(home.lat, home.lon, b.lat, b.lon) < milesBetween(home.lat, home.lon, a.lat, a.lon) ? b : a));
    return { best, location, how: how ?? "the field, read again", deferred, state: stateOfName(p.name), onlyAbroad: false };
  }
  if (now.onlyAbroad) return { best: null, location, how, deferred, onlyAbroad: true };
  // A town with its state written, that the list does not hold.
  for (const town of (now.towns ?? []).slice(0, 4)) {
    const point = await find(town);
    if (point === undefined) { deferred = true; continue; }
    if (!point) continue;
    const miles = Math.round(milesBetween(home.lat, home.lon, point.lat, point.lon));
    if (!best || miles < best.miles) best = { miles, ...point, state: stateOfName(town) };
  }
  if (best) return { best: { miles: best.miles, lat: best.lat, lon: best.lon }, location, how: "a town with its state, by the geocoder", deferred, state: best.state };
  // A town alone, at an employer whose own postings put it in one state.
  if (!sameState && towns) {
    const written = withEmployerState(location ?? job.location, job.company, towns);
    const r = written ? readLocation(written) : null;
    const here = r ? nearest(r, home) : null;
    if (here) return { best: here, location, how: "the employer's own postings name the town's state", deferred, state: stateOfName(r.places[0]?.name) };
  }
  return { best: null, location, how, deferred, onlyAbroad: false };
}

// ---------------------------------------------------------------------------
if (process.env.MEASURE_IMPORT_ONLY !== "1") {
  if (!SUPABASE_URL || !ANON_KEY || !AP_EMAIL || !AP_PASSWORD) {
    console.error("Missing SUPABASE_URL, SUPABASE_ANON_KEY, APPLYPILOT_EMAIL or APPLYPILOT_PASSWORD.");
    process.exit(1);
  }
  await auth({ email: AP_EMAIL, password: AP_PASSWORD }, "password");

  const [profile] = (await db("profile?id=eq.1&select=home_lat,home_lon,city,state")) ?? [];
  const HOME_STATE = readLocation(String(profile?.state ?? "")).states[0] ?? (String(profile?.state ?? "").trim().toUpperCase() || null);
  const [cfg] = (await db("search_config?id=eq.1&select=radius_miles,include_unknown_location,same_state_only,include_remote,same_country_only")) ?? [];
  const radius = Number(cfg?.radius_miles ?? 0);

  let home = profile?.home_lat != null && profile?.home_lon != null ? { lat: profile.home_lat, lon: profile.home_lon } : null;
  if (!home && profile?.city) home = await locate(`${profile.city}, ${profile.state ?? ""}`);
  if (!home || !(radius > 0)) {
    console.log(`Nothing to measure against: home ${home ? "known" : "unknown"}, radius ${radius}.`);
    process.exit(0);
  }

  // Whether this search keeps only what it can place.
  const STRICT = cfg?.include_unknown_location === false;
  // Postings the panel set aside as unplaceable after one plain look are
  // given the fuller try: put back as new, to be scored and measured again.
  // Once — the panel no longer sets these aside, so there are no more.
  if (APPLY) {
    const since = new Date(Date.now() - 30 * 86_400_000).toISOString();
    const back = await db(`jobs?status=eq.skipped&skip_reason=like.location%20could%20not%20be%20placed:*&found_at=gte.${encodeURIComponent(since)}&select=id`, {
      method: "PATCH",
      headers: { Prefer: "return=representation" },
      body: JSON.stringify({ status: "new", score: null, score_reason: null, skip_reason: null, distance_miles: null }),
    }).catch(() => null);
    if (back?.length) console.log(`${back.length} posting(s) set aside as unplaceable after one plain look are put back for a fuller try.`);
  }

  const jobs = await allRows(db, "jobs?status=in.(queued,review,new)&distance_miles=is.null&select=id,status,ats,location,remote,title,url,apply_url,company", 5000);
  // Which state each town an employer names is in, from the person's own
  // postings already placed: for a town written alone (placing.mjs).
  // Read only when a posting needs it (5 Dec 2026): it is the person's whole placed history, up to 20,000 rows, and
  // most runs place every posting without it.
  let TOWNS_READ = null;
  const towns = async () => (TOWNS_READ ??= employerTowns(await allRows(db, "jobs?distance_miles=not.is.null&select=company,location", 20000).catch(() => [])));
  const SAME_STATE = cfg?.same_state_only === true;
  const placedMore = {};
  const countMore = (how) => { placedMore[how] = (placedMore[how] ?? 0) + 1; };
  console.log(`${jobs.length} waiting job(s) have no measured distance; radius is ${radius} mi; ${APPLY ? "writing results" : "report only"}.`);

  // What a first look could not place. The fuller look below adds the mark
  // of the reading that failed on it, so that it is not looked at again
  // until the reading changes.
  const UNPLACED = "location not placed yet: kept, and tried again when the map is read better";
  console.log(`towns this machine can place without asking anyone: ${placesKnown()}`);
  const tally = { within: 0, beyond: 0, remote: 0, noPlace: 0, notFound: 0, deferred: 0 };
  const byAts = {};
  const unreadable = new Map();
  const unfound = new Map();
  // How the queue would look at other radii, so the radius can be chosen
  // knowing what it costs.
  const BANDS = [15, 25, 30, 40, 50, 75];
  const bands = Object.fromEntries(BANDS.map((b) => [b, 0]));
  let written = 0;
  // Far by the places it names, with places not named ("A +2 more"): not
  // measured, as one the geocoder could not find is not (held as unplaced
  // on a search that keeps only what it can place; tried again later).
  const partlyNamed = async (job) => {
    tally.partlyNamed = (tally.partlyNamed ?? 0) + 1;
    if (APPLY && STRICT) {
      await db(`jobs?id=eq.${job.id}&status=in.(new,queued,review)`, { method: "PATCH", headers: { Prefer: "return=minimal" }, body: JSON.stringify({ status: "skipped", skip_reason: UNPLACED }) }).catch(() => {});
      tally.setAside = (tally.setAside ?? 0) + 1;
    }
  };

  for (const job of jobs) {
    const bucket = (byAts[job.ats ?? "none"] ??= { within: 0, beyond: 0, unknown: 0 });
    if (job.remote === true) { tally.remote++; bucket.within++; continue; }

    // Remote by its own words and nothing else (remoteByWords): kept as
    // discovery keeps it, under the person's remote switch, exactly as a
    // posting flagged remote is. No distance is written: there is none.
    if (remoteByWords(job.location, job.title)) {
      tally.remoteByWords = (tally.remoteByWords ?? 0) + 1;
      if (APPLY) {
        const off = cfg?.include_remote === false;
        // Only while it is still waiting and unmeasured: nothing claimed, pressed or held is touched.
        await db(`jobs?id=eq.${job.id}&status=in.(new,queued,review)&distance_miles=is.null&or=(remote.is.null,remote.is.false)`, {
          method: "PATCH",
          headers: { Prefer: "return=minimal" },
          body: JSON.stringify(off ? { status: "skipped", skip_reason: "remote, and remote work is switched off" } : { remote: true }),
        }).catch(() => {});
      }
      continue;
    }

    // On this machine first (geo.mjs): a town and its state are looked up
    // in a list, with no request made and nothing waited for.
    {
      const read = readLocation(job.location, { title: job.title });
      const here = nearest(read, home);
      // Taken as the answer when every place the posting names was placed,
      // or when one of them is already within reach. A posting with a place
      // still unread might be nearer than it looks: that goes the long way.
      if (here && (here.miles <= radius || (!read.unread.length && !read.states.length))) {
        tally.placedHere = (tally.placedHere ?? 0) + 1;
        for (const edge of BANDS) if (here.miles <= edge) bands[edge]++;
        if (here.miles <= radius) { tally.within++; bucket.within++; } else { tally.beyond++; bucket.beyond++; }
        if (APPLY) {
          await db(`jobs?id=eq.${job.id}`, { method: "PATCH", headers: { Prefer: "return=minimal" }, body: JSON.stringify({ lat: here.lat, lon: here.lon, distance_miles: here.miles }) })
            .then(() => written++).catch(() => {});
        }
        continue;
      }
    }

    // The posting's own system, a town with its state the list does not
    // hold, the employer's own postings (placeMore).
    {
      const read = readLocation(job.location, { title: job.title });
      if (vague(job.location) || !read.places.length) {
        const more = await placeMore(job, read, home, { towns: await towns(), sameState: SAME_STATE });
        if (more.location && APPLY) {
          await db(`jobs?id=eq.${job.id}`, { method: "PATCH", headers: { Prefer: "return=minimal" }, body: JSON.stringify({ location: more.location }) }).catch(() => {});
          job.location = more.location;
        } else if (more.location) job.location = more.location;
        // Beyond the radius by the places named, with places not named still to come ("+2 more"):
        // not the whole answer, so nothing is written; the nearer one may be among the rest.
        if (more.best && more.best.miles > radius && namesFewer(job.location)) { await partlyNamed(job); bucket.unknown++; continue; }
        if (more.best && !(SAME_STATE && HOME_STATE && more.state && more.state !== HOME_STATE)) {
          countMore(more.how);
          for (const edge of BANDS) if (more.best.miles <= edge) bands[edge]++;
          if (more.best.miles <= radius) { tally.within++; bucket.within++; } else { tally.beyond++; bucket.beyond++; }
          if (APPLY) {
            await db(`jobs?id=eq.${job.id}`, { method: "PATCH", headers: { Prefer: "return=minimal" }, body: JSON.stringify({ lat: more.best.lat, lon: more.best.lon, distance_miles: more.best.miles }) })
              .then(() => written++).catch(() => {});
          }
          continue;
        }
      }
    }

    const places = placesIn(job.location);
    if (!places.length) {
      tally.noPlace++; bucket.unknown++;
      const shape = String(job.location ?? "(empty)").replace(/\d+/g, "N").slice(0, 40);
      unreadable.set(shape, (unreadable.get(shape) ?? 0) + 1);
      continue;
    }

    // A posting open in several places is as close as its nearest one.
    let best = null;
    let deferred = false;
    for (const place of places.slice(0, 6)) {
      let point = await locate(place);
      if (point === undefined) { deferred = true; continue; }
      if (!point) {
        // Not found as written: the town and its state, without the street
        // or the building around them.
        for (const plainer of simplerPlaces(place)) {
          const again = await locate(plainer);
          if (again === undefined) { deferred = true; break; }
          if (again) { point = again; tally.foundPlainer = (tally.foundPlainer ?? 0) + 1; break; }
        }
      }
      if (!point) continue;
      const miles = Math.round(milesBetween(home.lat, home.lon, point.lat, point.lon));
      if (!best || miles < best.miles) best = { miles, ...point };
    }
    if (!best) {
      if (deferred) tally.deferred++; else tally.notFound++;
      bucket.unknown++;
      const shape = shapeOfPlace(job.location);
      unfound.set(shape, (unfound.get(shape) ?? 0) + 1);
      // Tried every way this knows and not found, on a search that keeps
      // only what it can place: set aside here, where the trying was done.
      // (The panel used to do this after one plain look, before any of it.)
      if (!deferred && APPLY && STRICT) {
        // Held, not thrown away: the reason says it is unplaced, which is a
        // different thing from far, and every later run tries it again
        // (below) with whatever this has learned since.
        await db(`jobs?id=eq.${job.id}&status=in.(new,queued,review)`, {
          method: "PATCH",
          headers: { Prefer: "return=minimal" },
          body: JSON.stringify({ status: "skipped", skip_reason: UNPLACED }),
        }).catch(() => {});
        tally.setAside = (tally.setAside ?? 0) + 1;
      }
      continue;
    }

    if (best.miles > radius && namesFewer(job.location)) { await partlyNamed(job); bucket.unknown++; continue; }
    for (const edge of BANDS) if (best.miles <= edge) bands[edge]++;
    const inside = best.miles <= radius;
    if (inside) { tally.within++; bucket.within++; } else { tally.beyond++; bucket.beyond++; }

    if (APPLY) {
      // The distance only. Whether a job is applied to is decided by the
      // applier against the radius of the day, so changing the radius later
      // brings jobs back without anything having to be un-skipped.
      const patch = { lat: best.lat, lon: best.lon, distance_miles: best.miles };
      await db(`jobs?id=eq.${job.id}`, {
        method: "PATCH",
        headers: { Prefer: "return=minimal" },
        body: JSON.stringify(patch),
      })
        .then(() => written++)
        .catch((e) => console.log(`  could not write job: ${String(e.message).slice(0, 80)}`));
    }
  }

  // -------------------------------------------------------------------------
  // The postings set aside as unplaceable, tried again.
  //
  // In one week 513 postings on one account were set aside because the
  // geocoder could not find where they were. Unplaced is not far. Each is
  // read again here — its location, then its own text — and what can now
  // be placed is measured: inside the radius it goes back to be rated;
  // outside it, it is set aside for the distance, which is the true reason.
  // What still cannot be placed stays held, and is tried again next time.
  // -------------------------------------------------------------------------
  {
    const since = new Date(Date.now() - 30 * 86_400_000).toISOString();
    const held = [];
    for (let from = 0; from < 10000; from += 500) {
      // With them, those set aside for a location that names no place
      // ("2 Locations": the posting names each) or for no state written
      // (the field written in a way the panel did not read): placed now,
      // they are judged by exactly the same rules as any other posting.
      // "No state given" only while the same-state rule is on, which then
      // judges it; with the rule off, what it set aside comes back only when
      // the owner asks (below).
      const unread = `skip_reason.like.location%20could%20not%20be%20placed*,skip_reason.like.location%20not%20placed%20yet*,skip_reason.like.no%20usable%20location*${SAME_STATE ? ",skip_reason.like.no%20state%20given*" : ""}`;
      const rows = (await db(`jobs?status=eq.skipped&or=(${unread})&skip_reason=not.like.*${encodeURIComponent(TRIED)}*&found_at=gte.${encodeURIComponent(since)}&select=id,location,title,description:full_description,remote,url,apply_url,company,skip_reason&order=id.asc&offset=${from}&limit=500`).catch(() => null)) ?? [];
      held.push(...rows);
      if (rows.length < 500) break;
    }
    const again = { held: held.length, placedByField: 0, placedByText: 0, within: 0, beyond: 0, stateOnly: 0, noLocation: 0, unread: 0 };
    const shapes = new Map();
    const stillUnplaced = [];
    for (const job of held) {
      let read = readLocation(job.location, { title: job.title, description: job.description, remote: job.remote });
      let here = nearest(read, home);
      let newLocation = null;
      let placedState = null;
      let deferredHere = false;
      // "Remote" with the remote flag never written, set aside by the panel
      // as naming no place: a remote posting, judged by the remote rules.
      if (!here && !read.places.length && (read.mode === "remote" || job.remote === true) && /^no usable location/.test(String(job.skip_reason ?? ""))) {
        const off = cfg?.include_remote === false;
        again.remote = (again.remote ?? 0) + 1;
        if (APPLY) await db(`jobs?id=eq.${job.id}&status=eq.skipped`, { method: "PATCH", headers: { Prefer: "return=minimal" }, body: JSON.stringify(off ? { skip_reason: "remote, and remote work is switched off" } : { status: "new", remote: true, score: null, score_reason: null, skip_reason: null }) }).catch(() => {});
        continue;
      }
      if (!here && !read.onlyAbroad) {
        const more = await placeMore(job, read, home, { towns: await towns(), sameState: SAME_STATE });
        deferredHere = more.deferred;
        if (more.location) { newLocation = more.location; read = readLocation(more.location, { title: job.title, description: job.description, remote: job.remote }); }
        if (more.onlyAbroad) read = { ...read, onlyAbroad: true };
        if (more.best) { here = more.best; placedState = more.state; countMore(more.how); }
      } else if (here) {
        placedState = (String(read.places.find((p) => p.lat === here.lat && p.lon === here.lon)?.name ?? "").match(/,\s*([A-Z]{2})$/) ?? [])[1] ?? null;
      }
      // Far by the places named, with others not named ("+2 more"): still unplaced, never "too far".
      if (here && here.miles > radius && namesFewer(newLocation ?? job.location)) here = null;
      // A posting the same-state rule set aside for having no state, placed
      // now, is judged by that rule: in another state, it says so.
      if (here && SAME_STATE && HOME_STATE && placedState && placedState !== HOME_STATE) {
        again.otherState = (again.otherState ?? 0) + 1;
        if (APPLY) await db(`jobs?id=eq.${job.id}&status=eq.skipped`, { method: "PATCH", headers: { Prefer: "return=minimal" }, body: JSON.stringify({ skip_reason: `outside ${HOME_STATE}: ${newLocation ?? job.location}`.slice(0, 300), ...(newLocation ? { location: newLocation } : {}), lat: here.lat, lon: here.lon, distance_miles: here.miles }) }).catch(() => {});
        continue;
      }
      if (!here && deferredHere) {
        // Not tried every way this run (the budget ran out): not marked, so the next run tries it.
        again.deferred = (again.deferred ?? 0) + 1;
        continue;
      }
      if (!here && read.onlyAbroad && job.remote !== true) {
        // Every place it names is in another country: not unplaceable, and
        // not a matter of miles. Said as what it is.
        again.abroad = (again.abroad ?? 0) + 1;
        if (APPLY) await db(`jobs?id=eq.${job.id}&status=eq.skipped`, { method: "PATCH", headers: { Prefer: "return=minimal" }, body: JSON.stringify({ skip_reason: "outside the United States", ...(newLocation ? { location: newLocation } : {}) }) }).catch(() => {});
        continue;
      }
      if (!here) {
        if (newLocation && APPLY) await db(`jobs?id=eq.${job.id}&status=eq.skipped`, { method: "PATCH", headers: { Prefer: "return=minimal" }, body: JSON.stringify({ location: newLocation }) }).catch(() => {});
        if (!String(job.location ?? "").trim()) again.noLocation++;
        else if (read.states.length) again.stateOnly++;
        else again.unread++;
        const shape = shapeOfPlace(job.location);
        shapes.set(shape, (shapes.get(shape) ?? 0) + 1);
        // Its own reason kept ("no usable location", "no state given"), with the mark of this try.
        const base = String(job.skip_reason ?? UNPLACED).replace(/\s*\[map [^\]]*\]\s*$/, "").trim() || UNPLACED;
        stillUnplaced.push({ id: job.id, base: /^location could not be placed/.test(base) ? UNPLACED : base });
        continue;
      }
      if (read.fromDescription) again.placedByText++; else again.placedByField++;
      const inside = here.miles <= radius;
      if (inside) again.within++; else again.beyond++;
      if (APPLY) {
        const patch = inside
          // Back to be rated, as a posting newly found would be.
          ? { status: "new", score: null, score_reason: null, skip_reason: null, lat: here.lat, lon: here.lon, distance_miles: here.miles }
          : { skip_reason: `${here.miles} mi away (limit ${radius})`, lat: here.lat, lon: here.lon, distance_miles: here.miles };
        if (newLocation) patch.location = newLocation;
        await db(`jobs?id=eq.${job.id}&status=eq.skipped`, { method: "PATCH", headers: { Prefer: "return=minimal" }, body: JSON.stringify(patch) }).catch(() => {});
      }
    }
    // Marked with this reading of the map: not fetched or read again until
    // the list of towns or the reading of locations changes.
    if (APPLY) {
      const byBase = new Map();
      for (const u of stillUnplaced) byBase.set(u.base, [...(byBase.get(u.base) ?? []), u.id]);
      for (const [base, ids] of byBase) for (let i = 0; i < ids.length; i += 50) {
        await db(`jobs?id=in.(${ids.slice(i, i + 50).join(",")})&status=eq.skipped`, { method: "PATCH", headers: { Prefer: "return=minimal" }, body: JSON.stringify({ skip_reason: `${base} ${TRIED}`.slice(0, 300) }) }).catch(() => {});
      }
    }
    try {
      const waiting = await db(`jobs?status=eq.skipped&or=(skip_reason.like.location%20could%20not%20be%20placed*,skip_reason.like.location%20not%20placed%20yet*)&skip_reason=like.*${encodeURIComponent(TRIED)}*&found_at=gte.${encodeURIComponent(since)}&select=id&limit=1000`);
      console.log(`unplaced postings already tried with this reading of the map and left alone until it changes: ${waiting?.length ?? 0}${(waiting?.length ?? 0) >= 1000 ? " or more" : ""}; new to this reading and tried now: ${held.length}`);
    } catch { /* a count only */ }
    console.log(`set aside as unplaceable, tried again: ${JSON.stringify(again)}`);
    console.log(`placed beyond the field's plain reading, by how: ${JSON.stringify(placedMore)}; postings' own systems read: ${reads}; "too many requests" waited out ${PACED.waited}, still refused ${PACED.refused}`);
    console.log(`  of ${again.held}: ${again.within} are within reach and go back to be rated; ${again.beyond} are placed and too far (now said so); ${again.abroad ?? 0} are in another country (now said so); ${again.held - again.within - again.beyond - (again.abroad ?? 0)} still cannot be placed and stay held`);
    const top = [...shapes.entries()].sort((a, b) => b[1] - a[1]).slice(0, 12);
    if (top.length) console.log(`  still unplaced, by shape (a = a word, 9 = a number, ST = a state): ${JSON.stringify(top.map(([sh, n]) => `${sh} x${n}`))}`);
  }

  // Postings set aside by the same-state rule, read again while that rule
  // is switched off. The rule set them aside without measuring anything; with
  // it off, the radius is the only question, and it has not been asked of
  // them. Within reach they go back to be rated; beyond it they are set
  // aside for the distance. Should the rule be switched on again, the
  // panel's own check sets aside whatever it covers, as before.
  if (cfg?.same_state_only !== true && process.env.REVISIT_STATE_RULE !== "1" && process.env.COUNT_STATE_RULE !== "1") {
    // Nothing is written here unless asked for by name, and counting them
    // meant fetching several hundred postings' whole text on every run to
    // reach the same count. The daily audit says how many there are.
    console.log("set aside by the same-state rule, which is switched off: not read again (it is done when asked for by name)");
  } else if (cfg?.same_state_only !== true) {
    // Written only when asked for by name. The rule was switched off for a
    // time, and whether what it set aside comes back is the owner's to say,
    // not this program's.
    const APPLY = process.env.APPLY === "true" && process.env.REVISIT_STATE_RULE === "1";
    const since = new Date(Date.now() - 30 * 86_400_000).toISOString();
    const rows = [];
    for (let from = 0; from < 10000; from += 500) {
      const page = (await db(`jobs?status=eq.skipped&or=(skip_reason.like.outside*,skip_reason.like.no%20state%20given*)&found_at=gte.${encodeURIComponent(since)}&select=id,location,title,description:full_description,remote,skip_reason&order=id.asc&offset=${from}&limit=500`).catch(() => null)) ?? [];
      rows.push(...page);
      if (page.length < 500) break;
    }
    const mine = rows.filter((j) => !/^outside the us\b/i.test(String(j.skip_reason ?? "")));
    const st = { held: mine.length, within: 0, beyond: 0, abroad: 0, unplaced: 0 };
    for (const job of mine) {
      const read = readLocation(job.location, { title: job.title, description: job.description, remote: job.remote });
      const here = nearest(read, home);
      if (!here) {
        if (read.onlyAbroad) { st.abroad++; if (APPLY) await db(`jobs?id=eq.${job.id}&status=eq.skipped`, { method: "PATCH", headers: { Prefer: "return=minimal" }, body: JSON.stringify({ skip_reason: "outside the United States" }) }).catch(() => {}); }
        else { st.unplaced++; if (APPLY) await db(`jobs?id=eq.${job.id}&status=eq.skipped`, { method: "PATCH", headers: { Prefer: "return=minimal" }, body: JSON.stringify({ skip_reason: UNPLACED }) }).catch(() => {}); }
        continue;
      }
      const inside = here.miles <= radius;
      if (inside) st.within++; else st.beyond++;
      if (APPLY) {
        const patch = inside
          ? { status: "new", score: null, score_reason: null, skip_reason: null, lat: here.lat, lon: here.lon, distance_miles: here.miles }
          : { skip_reason: `${here.miles} mi away (limit ${radius})`, lat: here.lat, lon: here.lon, distance_miles: here.miles };
        await db(`jobs?id=eq.${job.id}&status=eq.skipped`, { method: "PATCH", headers: { Prefer: "return=minimal" }, body: JSON.stringify(patch) }).catch(() => {});
      }
    }
    console.log(`set aside by the same-state rule, which is switched off, read again${APPLY ? "" : " (counted only; nothing written)"}: ${JSON.stringify(st)}`);
    console.log(`  of ${st.held}: ${st.within} are within the radius${APPLY ? " and go back to be rated" : ""}; ${st.beyond} are too far (now said so); ${st.abroad} are in another country; ${st.unplaced} cannot be placed yet and stay held`);
  } else {
    console.log("the same-state rule is switched on: what it set aside stays set aside");
  }

  // A remote posting that keeps itself to residents of named states, none
  // of them the person's: remote, and still not open to them.
  if (profile?.state) {
    const mine = String(profile.state).trim().toUpperCase();
    // The states each posting keeps itself to depend on its place and its
    // text alone: worked out once per change of text (descache.mjs), and the
    // text read only for postings new or changed since.
    const rows = await allRows(db, "jobs?status=in.(queued,review,new)&remote=is.true&select=id,location,company", 6000).catch(() => []);
    const stamps = rows.length ? await readStamps(db, ["queued", "review", "new"], true) : null;
    const stamped = Boolean(stamps);
    for (const job of rows) job.stamp = stamps?.get(job.id) ?? null;
    const cache = DescCache.open(process.env);
    const onlyOf = new Map();
    for (const job of rows) {
      const kept = stamped ? cache.get(job.id, job.stamp, job.company) : null;
      if (kept?.res && kept.res.l === (job.location ?? null)) onlyOf.set(job.id, kept.res.o);
    }
    const toRead = rows.filter((j) => !onlyOf.has(j.id)).map((j) => j.id);
    const texts = await readTexts(db, toRead, "&status=in.(queued,review,new)");
    for (const job of rows) {
      if (onlyOf.has(job.id)) continue;
      const only = residency(job.location, String(texts.get(job.id) ?? "").replace(/<[^>]+>/g, " ").slice(0, 8000));
      onlyOf.set(job.id, only);
      if (stamped && texts.has(job.id)) cache.put(job.id, job.stamp, job.company, { res: { l: job.location ?? null, o: only } });
    }
    if (APPLY) cache.save();
    console.log(`remote postings' texts read: ${toRead.length} of ${rows.length}${stamped ? "" : " (no text stamp on this database: every text read)"}`);
    let shut = 0, open = 0, silent = 0;
    for (const job of rows) {
      const only = onlyOf.get(job.id);
      if (!only.length) { silent++; continue; }
      const home2 = readLocation(mine).states[0] ?? mine;
      if (only.includes(home2)) { open++; continue; }
      shut++;
      if (APPLY) await db(`jobs?id=eq.${job.id}&status=in.(new,queued,review)`, { method: "PATCH", headers: { Prefer: "return=minimal" }, body: JSON.stringify({ status: "skipped", skip_reason: "remote, but only for residents of other states" }) }).catch(() => {});
    }
    console.log(`remote postings waiting: ${rows.length}; ${silent} say nothing about where one must live, ${open} name states that include the person's, ${shut} name only other states${APPLY ? " and are set aside for that" : ""}`);
  }

  console.log(`looked up ${lookups} new place(s); ${seen.size} distinct place(s) in all.`);
  console.log(`result: ${JSON.stringify(tally)}`);
  console.log(`by portal: ${JSON.stringify(byAts)}`);
  console.log(`on-site jobs within N miles: ${JSON.stringify(bands)} (plus ${tally.remote} remote at any radius)`);
  const lost = [...unfound.entries()].sort((a, b) => b[1] - a[1]).slice(0, 14);
  // By shape — "a a, ST, a 9 a" — never by name.
  if (lost.length) console.log(`locations the geocoder could not find: ${unfound.size} distinct shape(s); the commonest ${JSON.stringify(lost.map(([s, n]) => `${s} x${n}`))}`);
  const top = [...unreadable.entries()].sort((a, b) => b[1] - a[1]).slice(0, 12);
  if (top.length) console.log(`locations that name no place: ${unreadable.size} distinct, the commonest on ${JSON.stringify(top.map(([, n]) => n))} job(s)`);
  if (APPLY) console.log(`wrote ${written} job(s).`);
}
