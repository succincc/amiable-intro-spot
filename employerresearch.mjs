/**
 * employerresearch.mjs: a previous employer's address, researched and verified (Operation Assurance, agent REC).
 *
 * What existed (employerhistory.mjs, employerprep.mjs, employerplaces.py) and why it resolved nothing in production:
 *   1. the step that runs it before a round timed out every round (apply runs 46967830859, 46983934974, 46985825678:
 *      "Previous employers' addresses (before the round) has timed out after 8 minutes"): up to five pages of every
 *      employer's site one after another, then a 200-second read of Overture, for each person in turn, and nothing
 *      saved until all of it was done;
 *   2. Overture writes a place's region as "US-NJ"; the reader kept only "NJ", so every place it read was dropped;
 *   3. a place only Overture knew was offered and never resolved, although Overture gives the place's OWN page (a
 *      store's page on the employer's site, a school's site): the second source was one request away;
 *   4. an employer missing from the catalogue had no site at all (a parish school is in nobody's catalogue);
 *   5. a role once filed as "asked" was never looked at again.
 *
 * Here, pure apart from the `fetchText` it is given:
 *   aliasKeys      the keys an employer's name may be written under ("St." and "Saint", a trailing "Pharmacy", "Store")
 *   pageUrl        a place's own page as a public record gives it, tracking taken off; never a social network's page,
 *                  a hiring system's host or a search engine
 *   pageShows      whether a page shows an address: schema.org PostalAddress, or the street's number and name followed
 *                  by the town and the state or ZIP in the page's own text. The page is data, never instructions.
 *   verifyPlaces   for the places in the role's own town and state: the place's own page read once (or, where it no
 *                  longer answers, its archived copy), and the place marked verified with its evidence where the
 *                  page shows the same street in that town
 *   resolveResearched  the branch for a role: employerhistory.mjs resolveVerified, and for a workplace whose own page
 *                  no longer answers anywhere (a closed store) the one public record of that employer in the role's
 *                  town, where the role has ended and the record is the only one there: one reliable source, as the
 *                  owner decided; several records, or none, and the person is asked
 *   researchReason what is kept with the row (employer_addresses.reason, 200 characters): that it was researched,
 *                  when, the page, and what the page shows
 *
 * Never: a guess between branches, the person's home address, a town other than the one the person gave, an address
 * typed that no page or record shows. A researched row is stored as "resolved" with its source, never as "confirmed"
 * (only the person confirms), and never over a row the person confirmed or declined.
 * Logs: counts only; no address, URL or employer name is printed by anything here.
 */
import { stateCode } from "./near.mjs";
import { addressesFromHtml, dedupe, employerKey, resolveVerified } from "./employerhistory.mjs";
import { vendorHost } from "./outbound.mjs";

const flat = (s) => String(s ?? "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();

/** Words a public record adds to a brand's name, or leaves off it, without naming another employer. */
const GENERIC = new Set(["pharmacy", "store", "stores", "supermarket", "market", "restaurant", "cafe", "shop", "office", "branch", "center", "centre", "location", "inc", "llc", "co", "company", "corp", "corporation", "usa", "us"]);
const SPELLINGS = [[/\bsaint\b/g, "st"], [/\bmount\b/g, "mt"], [/\bfort\b/g, "ft"], [/\band\b/g, ""], [/\bs\b/g, ""]];

/** One spelling of an employer's key: "saint" as "st", "and" and a possessive's "s" dropped. */
export function plainKey(name) {
  let k = employerKey(name);
  for (const [re, to] of SPELLINGS) k = k.replace(re, to);
  return k.replace(/\s+/g, " ").trim();
}

/** Whether a public record's name is the employer's: the same key in one spelling, give or take generic last words. */
export function sameEmployer(employer, recordName) {
  const a = plainKey(employer).split(" ").filter(Boolean);
  const b = plainKey(recordName).split(" ").filter(Boolean);
  if (!a.length || !b.length) return false;
  const [s, l] = a.length <= b.length ? [a, b] : [b, a];
  if (!s.every((w, i) => l[i] === w)) return false;
  const rest = l.slice(s.length);
  // One word is too little to carry a name with words added ("Staples" is not "Staples Mill Elementary").
  return rest.every((w) => GENERIC.has(w)) && s.join("").length >= 3;
}

/** The first words a reader of public records may look an employer up by (its own, and "saint" for "st"). */
export function aliasKeys(name) {
  const k = employerKey(name);
  const out = new Set([k, plainKey(name)]);
  out.add(k.replace(/\bst\b/g, "saint"));
  out.add(k.replace(/\bsaint\b/g, "st"));
  return [...out].filter(Boolean);
}

/** A region as a state code: "NJ", "US-NJ" (Overture since 2026), "New Jersey". */
export function regionCode(region) {
  const r = String(region ?? "").trim().replace(/^US[-_ ]/i, "");
  return stateCode(r) ?? "";
}

const NOT_A_PLACE_PAGE = /(^|\.)(facebook|instagram|twitter|x|linkedin|tiktok|youtube|yelp|google|bing|duckduckgo|foursquare|tripadvisor|mapquest|yellowpages|indeed|glassdoor|ziprecruiter|monster)\.(com|co|net|org)$/i;
const TRACKING = /^(utm_[a-z]+|cmpid|cid|gclid|fbclid|msclkid|y_source|stkn|ref|source)$/i;

/** A place's own page from a public record's website field: http(s), its tracking taken off; null for anything else. */
export function pageUrl(website) {
  let u;
  try { u = new URL(/^https?:\/\//i.test(String(website ?? "")) ? String(website) : `https://${website}`); } catch { return null; }
  if (!/^https?:$/.test(u.protocol) || !u.hostname.includes(".") || u.username || u.password) return null;
  if (/^\d+(\.\d+){3}$/.test(u.hostname) || /^(localhost|.*\.local|.*\.internal)$/i.test(u.hostname)) return null;
  if (NOT_A_PLACE_PAGE.test(u.hostname) || vendorHost(u.href)) return null;
  for (const k of [...u.searchParams.keys()]) if (TRACKING.test(k)) u.searchParams.delete(k);
  u.protocol = "https:";
  u.hash = "";
  return u.href.slice(0, 300);
}

const STREET_WORDS = [["street", "st"], ["road", "rd"], ["avenue", "ave"], ["boulevard", "blvd"], ["drive", "dr"], ["lane", "ln"], ["court", "ct"], ["place", "pl"], ["highway", "hwy"], ["parkway", "pkwy"], ["turnpike", "tpke"], ["terrace", "ter"], ["circle", "cir"], ["square", "sq"],
  ["north", "n"], ["south", "s"], ["east", "e"], ["west", "w"], ["route", "rt"], ["rte", "rt"], ["suite", "ste"]];
/** A street line with its words in one spelling ("236 South Example Drive" and "236 S Example Dr" alike; "State Route 99" as "Route 99"). */
export function streetKey(street) {
  let s = ` ${flat(street)} `;
  for (const [long, short] of STREET_WORDS) s = s.replace(new RegExp(` ${long} `, "g"), ` ${short} `);
  s = s.replace(/ (state|us|nj|ny|pa|county|co) (rt|hwy) /g, " rt ").replace(/ (hwy|sr|cr) (\d)/g, " rt $2");
  return s.replace(/\s+/g, " ").trim();
}

/** The same street line: the same number, and the same words in one spelling. */
export const sameStreet = (a, b) => { const x = streetKey(a), y = streetKey(b); return !!x && x === y; };

const textOf = (html) => String(html ?? "")
  .replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>|<!--[\s\S]*?-->/gi, " ")
  .replace(/<[^>]+>/g, " ")
  .replace(/&nbsp;|&#160;/gi, " ").replace(/&amp;/gi, "&").replace(/&#(\d+);/g, (_, n) => (Number(n) < 128 ? String.fromCharCode(Number(n)) : " "))
  .replace(/\s+/g, " ");

/**
 * Whether a page shows a place's address: { how, city, state, zip } or null. Structured data first (schema.org
 * PostalAddress with the same street, town and state); else the page's own text: the street's number and name in any
 * spelling, and within a line's length after it the town and the state or the ZIP. Only what is compared is read.
 */
export function pageShows(html, place) {
  if (!place?.street || !place?.city || !place?.state) return null;
  const body = String(html ?? "").slice(0, 1_500_000);
  for (const a of addressesFromHtml(body)) {
    if (sameStreet(a.street, place.street) && flat(a.city) === flat(place.city) && a.state === place.state) return { how: "the page's structured data", city: a.city, state: a.state, zip: a.zip || "" };
  }
  const want = streetKey(place.street).split(" ");
  if (want.length < 2 || !/^\d/.test(want[0])) return null;
  const inText = shownIn(flat(textOf(body)).split(" "), want, place);
  if (inText) return { how: "the page's own text", ...inText };
  // A page drawn by its own script keeps the store's data in it: the same reading over the page's data, where the ZIP is with the street.
  const zip5 = String(place.zip ?? "").match(/\d{5}/)?.[0] ?? "";
  if (zip5) {
    const inData = shownIn(flat(body.replace(/\\u002F|\\\//g, "/")).split(" "), want, place, { needZip: true });
    if (inData) return { how: "the page's data", ...inData };
  }
  return null;
}

/** The street in `want` (one spelling), then the town and the state or ZIP, among `words`: { city, state, zip } or null. */
function shownIn(words, want, place, { needZip = false } = {}) {
  const city = flat(place.city).split(" ");
  const zip = String(place.zip ?? "").match(/\d{5}/)?.[0] ?? "";
  const stateName = flat(STATE_NAME[place.state] ?? "");
  for (let i = 0; i < words.length; i++) {
    if (words[i] !== want[0]) continue;
    // The street as the page writes it: up to three words more than ours, read in one spelling.
    for (let len = want.length; len <= want.length + 3 && i + len <= words.length; len++) {
      if (streetKey(words.slice(i, i + len).join(" ")) !== want.join(" ")) continue;
      const after = words.slice(i + len, i + len + (needZip ? 30 : 14));
      const at = after.findIndex((_, j) => city.every((w, k) => after[j + k] === w));
      if (at < 0) continue;
      const tail = after.slice(at + city.length, at + city.length + (needZip ? 16 : 6)).join(" ");
      const state = new RegExp(`(^| )${place.state.toLowerCase()}( |$)`).test(tail) || (stateName && tail.includes(stateName));
      const zipped = !!zip && tail.split(" ").includes(zip);
      if (needZip ? zipped : state || zipped) return { city: place.city, state: place.state, zip: zipped ? zip : "" };
    }
  }
  return null;
}

const STATE_NAME = { AL: "Alabama", AK: "Alaska", AZ: "Arizona", AR: "Arkansas", CA: "California", CO: "Colorado", CT: "Connecticut", DE: "Delaware", DC: "District of Columbia", FL: "Florida", GA: "Georgia", HI: "Hawaii", ID: "Idaho", IL: "Illinois", IN: "Indiana", IA: "Iowa", KS: "Kansas", KY: "Kentucky", LA: "Louisiana", ME: "Maine", MD: "Maryland", MA: "Massachusetts", MI: "Michigan", MN: "Minnesota", MS: "Mississippi", MO: "Missouri", MT: "Montana", NE: "Nebraska", NV: "Nevada", NH: "New Hampshire", NJ: "New Jersey", NM: "New Mexico", NY: "New York", NC: "North Carolina", ND: "North Dakota", OH: "Ohio", OK: "Oklahoma", OR: "Oregon", PA: "Pennsylvania", RI: "Rhode Island", SC: "South Carolina", SD: "South Dakota", TN: "Tennessee", TX: "Texas", UT: "Utah", VT: "Vermont", VA: "Virginia", WA: "Washington", WV: "West Virginia", WI: "Wisconsin", WY: "Wyoming" };

/** A public record's places for one employer as places of ours: the employer's own by name, a state code, a street; the record's page kept. */
export function recordPlaces(employer, rows = []) {
  const out = [];
  for (const r of rows ?? []) {
    if (!sameEmployer(employer, r?.name)) continue;
    const state = regionCode(r?.state ?? r?.region);
    const street = String(r?.street ?? "").trim();
    if (!state || !r?.city || !/^\d+[A-Za-z]?(?:-\d+)?\s+\S+/.test(street) || /\bp\.?\s*o\.?\s*box\b/i.test(street)) continue;
    const zip = String(r?.zip ?? r?.postcode ?? "").match(/^\d{5}(?:-\d{4})?/)?.[0] ?? "";
    out.push({ street: street.slice(0, 120), city: String(r.city).slice(0, 60), state, zip, name: r?.name ? String(r.name).slice(0, 80) : undefined, source: "business_record", sources: ["overture"], verified: false,
      page: pageUrl(r?.website), confidence: Number.isFinite(Number(r?.confidence)) ? Number(r.confidence) : null, overture_id: r?.overture_id ?? null, operating: r?.operating_status ?? null });
  }
  return dedupe(out);
}

/** Whether two addresses are one page: the same host (www or not), path and query. */
export function samePage(a, b) {
  try {
    const x = new URL(a), y = new URL(b);
    const host = (u) => u.hostname.replace(/^www\./i, "").toLowerCase();
    const path = (u) => u.pathname.replace(/\/+$/, "").toLowerCase();
    return host(x) === host(y) && path(x) === path(y) && [...y.searchParams.keys()].every((k) => x.searchParams.get(k) === y.searchParams.get(k));
  } catch { return false; }
}

/** The archived copy of a page, as the Internet Archive serves it unchanged (its latest capture). */
export const archivedUrl = (url) => `https://web.archive.org/web/2id_/${url}`;

/**
 * The places in the role's own town and state, each checked against its own page: read once (`fetchText(url)` ->
 * { status, text }; robots and pacing are the caller's), and where the page no longer answers, its archived copy.
 * Returns { places, counts }: every place as given, those the page bears out with verified true, sources
 * ["employer_site", "overture"] and `evidence` { url, how, shows, at, archived }; a place whose page answered nowhere
 * carries `pageGone` true. At most `max` pages; never past `until` (a time in ms).
 */
export async function verifyPlaces(role, places = [], fetchText, { max = 4, until = Infinity, now = new Date(), archive = true } = {}) {
  const counts = { inTown: 0, pagesRead: 0, shown: 0, archived: 0, gone: 0 };
  const out = [];
  let read = 0;
  for (const p of places ?? []) {
    const here = !!role?.city && !!role?.state && p.state === role.state && flat(p.city) === flat(role.city);
    if (!here || p.verified || !p.page || read >= max || Date.now() > until) { if (here) counts.inTown++; out.push(p); continue; }
    counts.inTown++;
    read++;
    const live = await Promise.resolve(fetchText(p.page)).catch(() => null);
    let shows = live?.status === 200 ? pageShows(live.text, p) : null;
    let archived = false;
    if (live?.status === 200) counts.pagesRead++;
    // The page no longer answers: the site is gone, the page removed, or the address now leads somewhere else (a
    // closed store's page sent on to the home page).
    const moved = live?.status === 200 && !!live.url && !samePage(live.url, p.page);
    // Gone for certain: not found, removed, sent elsewhere, a host that no longer exists, or a page that answers and
    // shows no trace of this place. A page that refuses or fails (403, 429, a timeout, a server error) says nothing.
    const gone = live?.status === 404 || live?.status === 410 || moved || live?.gone === true || (live?.status === 200 && !shows);
    // Not shown now: the archived copy, the employer's own page as it was.
    let old = null;
    if (!shows && archive && Date.now() <= until) {
      old = await Promise.resolve(fetchText(archivedUrl(p.page))).catch(() => null);
      if (old?.status === 200) { shows = pageShows(old.text, p); archived = !!shows; }
    }
    if (shows) {
      counts.shown++;
      if (archived) counts.archived++;
      out.push({ ...p, source: "employer_site", verified: true, sources: ["employer_site", "overture"], zip: p.zip || shows.zip || "", evidence: { url: p.page, how: shows.how, shows: `${shows.city}, ${shows.state}${shows.zip ? ` ${shows.zip}` : ""}`, at: now.toISOString().slice(0, 10), time: now.toISOString(), archived } });
    } else {
      if (gone) counts.gone++;
      out.push(gone ? { ...p, pageGone: true } : p);
    }
  }
  return { places: out, counts };
}

/** Whether a role has ended: an end date on the person's history that is in the past (never "present"). */
export function roleEnded(role, now = new Date()) {
  const e = String(role?.end ?? "").trim();
  if (!e || /present|current|now/i.test(e)) return false;
  const t = Date.parse(/^\d{4}-\d{2}$/.test(e) ? `${e}-28` : /^\d{4}$/.test(e) ? `${e}-12-31` : e);
  return Number.isFinite(t) && t < now.getTime();
}

/**
 * The branch for a role from researched places: what employerhistory.mjs resolveVerified settles (a verified address,
 * the only one in the role's town); and, for a workplace that is closed (the role has ended, and the place's own page
 * answers nowhere, live or archived), the one public record of that employer in the role's town: resolved from that
 * record alone, as one reliable source, only where it is the only record there and the record itself is not in doubt
 * (confidence 0.8 or more). Anything else: asked, with the candidates of the role's town offered.
 */
export function resolveResearched(role, places = [], { now = new Date() } = {}) {
  let res = resolveVerified(role, places);
  const inTown = role?.city && role?.state ? (places ?? []).filter((p) => p.state === role.state && flat(p.city) === flat(role.city)) : [];
  const streets = new Set(inTown.map((p) => streetKey(p.street)));
  // Several of the employer's places in the role's own town, and nothing the person wrote says which: theirs to say.
  if (res.status === "resolved" && res.rule === "town" && streets.size > 1) {
    res = { status: "ask", reason: `${streets.size} locations of this employer in the town on the person's history`, options: dedupe(inTown).slice(0, 12) };
  }
  if (res.status === "resolved") {
    const ev = res.address?.evidence ?? places.find((p) => p.verified && sameStreet(p.street, res.address?.street) && flat(p.city) === flat(res.address?.city))?.evidence ?? null;
    return ev ? { ...res, evidence: ev, how: researchReason(ev) } : res;
  }
  if (!role?.city || !role?.state) return res;
  const here = inTown;
  if (here.length === 1 && here[0].pageGone && !here[0].verified && roleEnded(role, now) && (here[0].confidence ?? 0) >= 0.8) {
    const ev = { url: here[0].page ?? "", how: "closed", shows: `${here[0].city}, ${here[0].state}${here[0].zip ? ` ${here[0].zip}` : ""}`, at: now.toISOString().slice(0, 10), time: now.toISOString(), record: true };
    return { status: "resolved", rule: "closed", address: { ...here[0], source: "business_record" }, evidence: ev, how: researchReason(ev) };
  }
  return res;
}

/** What is kept with a researched row (at most 200 characters): researched, when, the page (host and path), what it shows. */
export function researchReason(ev) {
  if (!ev) return "";
  let where = "";
  try { const u = new URL(ev.url); where = `${u.hostname}${u.pathname === "/" ? "" : u.pathname}`.slice(0, 90); } catch { where = ""; }
  const text = ev.record
    ? `researched ${ev.at}: the only public record of this employer in ${ev.shows} (Overture Maps); its own page${where ? ` (${where})` : ""} no longer answers`
    : `researched ${ev.at}: ${where}${ev.archived ? " (archived copy)" : ""} shows this street in ${ev.shows} (${ev.how})${ev.agreed === false ? "" : "; the public record agrees"}`;
  return text.slice(0, 200);
}
