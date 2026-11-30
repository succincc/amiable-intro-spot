/**
 * Whether a posting is worth anything more — a page fetched beyond its
 * listing, a place measured, a model asked — decided from what is already
 * in hand, cheapest test first.
 *
 *   1. title     the person's titles and exclusions (wdfresh.mjs's rule)
 *   2. age       put up within the freshness window (fresh.mjs); closed is out
 *   3. type      the employment types the person chose (employment.mjs)
 *   4. place     in reach: a town within the person's radius, a state that is
 *                theirs or touches it while the town is unread, remote where
 *                they take remote and it is open to their state; abroad out
 *
 * Each says why it set a posting aside, in a few fixed words, so a run's
 * report can count the reasons. A test that cannot be decided from what is
 * known keeps the posting (it is decided later, by the measuring step),
 * except the date: a posting no source dates cannot meet the freshness rule.
 *
 * `listing` applies the same tests to what a list or a map gives before a
 * posting's own page is fetched: its title (or the words of its address),
 * its date (or the map's lastmod), its place where the list names one.
 *
 * Pure.
 */
import { FRESH_MS } from "./fresh.mjs";
import { nearest } from "./geo.mjs";
import { employmentVerdict } from "./employment.mjs";
import { BORDERS, stateCode } from "./near.mjs";

process.env.WDFRESH_IMPORT_ONLY = "1";
const { wantedTitle } = await import("./wdfresh.mjs");

/**
 * The person, as the tests need them, from their rows:
 *   profile { home_lat, home_lon, home_state, state }
 *   config  { titles, exclude_titles, radius_miles, include_remote, include_unknown_location, employment_types, employment_unknown, same_country_only }
 */
export function personFrom(profile = {}, config = {}) {
  const lat = Number(profile.home_lat), lon = Number(profile.home_lon);
  return {
    titles: (config.titles ?? []).filter(Boolean),
    excludes: (config.exclude_titles ?? []).filter(Boolean),
    home: Number.isFinite(lat) && Number.isFinite(lon) && (lat || lon) ? { lat, lon } : null,
    state: stateCode(profile.home_state || profile.state),
    radius: Number(config.radius_miles) > 0 ? Number(config.radius_miles) : 40,
    remote: config.include_remote !== false,
    unknownPlace: config.include_unknown_location === true,
    types: config.employment_types ?? null,
    keepUnknownType: config.employment_unknown !== false,
  };
}

const out = (why, stage) => ({ keep: false, why, stage });
const KEEP = { keep: true, why: null, stage: null };

/** Title and exclusions only. */
export function titleTest(person, title) {
  if (!String(title ?? "").trim()) return out("no title", "title");
  return wantedTitle(title, person.titles, person.excludes) ? KEEP : out("title not wanted", "title");
}

/** Age: posted within the window, not closed. `posted`/`closes` in ms or null. */
export function ageTest(posted, closes, now = Date.now(), { requireDate = true } = {}) {
  if (Number.isFinite(closes) && closes < now) return out("closed", "age");
  if (Number.isFinite(posted)) return now - posted <= FRESH_MS ? KEEP : out("older than the window", "age");
  return requireDate ? out("no date", "age") : KEEP;
}

/** Place, from geo's reading of the location (normalizePosting's `place`). */
export function placeTest(person, place, remote) {
  const read = place ?? { places: [], states: [], unread: [], mode: null, reside: [] };
  if (remote || read.mode === "remote") {
    if (!person.remote) return out("remote not wanted", "place");
    if (read.reside?.length && (!person.state || !read.reside.includes(person.state))) return out("remote, not open to the person's state", "place");
    if (read.onlyAbroad) return out("abroad", "place");
    return KEEP;
  }
  if (read.onlyAbroad) return out("abroad", "place");
  if (read.places?.length && person.home) {
    const n = nearest(read, person.home);
    // "Town, ST +2 more": the places not named may be nearer; its page says.
    if (n && n.miles > person.radius && (read.unread ?? []).some((u) => /^\d+ more$/.test(u))) return KEEP;
    return n && n.miles <= person.radius ? KEEP : out("too far", "place");
  }
  // Only a state, or a town the list of towns does not hold: a state that is
  // not theirs or a neighbour is out; anything else is for the measuring step.
  const states = [...(read.states ?? []), ...(read.places ?? []).map((p) => String(p.name).match(/,\s*([A-Z]{2})$/)?.[1]).filter(Boolean)];
  if (states.length && person.state) {
    const reach = new Set([person.state, ...(BORDERS[person.state] ?? [])]);
    return states.some((s) => reach.has(s)) ? KEEP : out("another state", "place");
  }
  if (!read.places?.length && !read.states?.length) return person.unknownPlace || read.unread?.length ? KEEP : out("no place", "place");
  return KEEP;
}

/** Employment type, by the person's choice. */
export function typeTest(person, types) {
  const v = employmentVerdict(types ?? [], person.types, person.keepUnknownType);
  return v.keep ? KEEP : out("employment type not chosen", "type");
}

/** Every test on a normalised posting (postingnorm.mjs), in order. */
export function eligible(person, p, now = Date.now()) {
  for (const r of [
    titleTest(person, p.title),
    ageTest(Date.parse(p.posted_at ?? ""), Date.parse(p.closes_at ?? ""), now),
    typeTest(person, p.employment_type),
    placeTest(person, p.place, p.remote),
  ]) if (!r.keep) return r;
  return KEEP;
}

/**
 * Before a page is fetched: what a map or a list says of it.
 *   { words, lastmod, posted, location, remote, place, types }
 * Words are the title or the address's words; an address whose words are
 * only an id says nothing, and is kept for its page to say. A map's lastmod
 * is when the page last changed, never earlier than when it went up: a page
 * unchanged for longer than the window is out.
 */
export function listing(person, x, now = Date.now()) {
  const words = String(x.words ?? "").trim();
  if (words && words.split(/\s+/).filter((w) => w.length > 2).length >= 2) {
    const t = titleTest(person, words);
    if (!t.keep) return t;
  }
  if (Number.isFinite(x.lastmod) && now - x.lastmod > FRESH_MS) return out("unchanged for longer than the window", "age");
  if (Number.isFinite(x.posted) || Number.isFinite(x.closes)) {
    const a = ageTest(x.posted, x.closes, now, { requireDate: false });
    if (!a.keep) return a;
  }
  // The employment type, where the list states one (a feed's own field):
  // a type the person did not choose is out before its page is fetched.
  if (Array.isArray(x.types) && x.types.length) {
    const t = typeTest(person, x.types);
    if (!t.keep) return t;
  }
  if (x.place) {
    const p = placeTest(person, x.place, x.remote);
    if (!p.keep) return p;
  }
  return KEEP;
}
