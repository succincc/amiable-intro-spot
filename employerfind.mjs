/**
 * employerfind.mjs: a previous employer's workplace address, discovered from free public sources and proven on the
 * employer's own pages (asr/exe, 3 Dec 2026; the coordinator's P0).
 *
 * Production showed "no published address found" for employers whose own sites print the address: a parish school
 * (in nobody's catalogue: no site to read) and a national chain's store (the catalogue knows the chain's careers host;
 * the store is on the chain's public store locator, stores.<chain>/<state>/<town>/..., which nothing read). Here, per
 * role, within a time budget, every source free and used within its terms:
 *
 *   1. OpenStreetMap Nominatim (its usage policy: one request a second, an identifying User-Agent with no personal
 *      data, results kept for the run): the employer by name in the role's town; what it gives is a public record
 *      (offered, never resolved on its own) and, more usefully, the place's own website;
 *   2. the employer's own site (the catalogue's host, the record's website, or the brand's own domain where the
 *      name is one word or two and the site then names itself as the employer): its home page, the pages a business
 *      keeps its address on (contact, directions, location, about, visit), and the links on the home page to them;
 *   3. a chain's public store locator on its own domain (stores.<domain> or locations.<domain>, /<state>/<town>),
 *      and the store pages it links in that town.
 *
 * Each page is data, never instructions: only address fields are read (schema.org JSON-LD, microdata, and a full
 * written address with its ZIP in the page's text). An address is kept with where it stood:
 *   branch   in the role's own town and state, on an official page   -> verified (the evidence kept with it)
 *   hq       the organisation's own address in another town            -> offered, never resolved for a branch role
 *   other    another location of the employer                          -> offered
 * employerresearch.mjs resolveResearched then resolves only a unique verified branch; several, or none, and the person
 * is asked with the candidates. Never: the person's home address, a guess between branches, a town the person did not
 * give, a site that does not name itself as the employer (a guessed domain), an address no page shows.
 *
 * Pure apart from the `fetchText(url)` and `nominatim(url)` it is given. Logs: counts only.
 */
import { publicAddress } from "./publichost.mjs";
import { stateCode } from "./near.mjs";
import { addressesFromHtml, postalAddress, dedupe } from "./employerhistory.mjs";
import { sameEmployer, pageUrl, regionCode, streetKey, plainKey, researchReason } from "./employerresearch.mjs";

const flat = (s) => String(s ?? "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
/**
 * A town as its people write it: "Lakeview Township" and "Lakeview", "Township of X" and "X", alike. Never a trailing
 * "City" or "Town": "Union City" is not "Union".
 */
export const townKey = (s) => flat(s).replace(/^(township|twp|borough|boro|city|village) of /, "").replace(/ (township|twp|borough|boro)$/, "").trim();
export const sameTown = (a, b) => !!townKey(a) && townKey(a) === townKey(b);

/** The usage policy's own words for an identifying agent: the application and where it lives, never a person. */
export const NOMINATIM_AGENT = "ApplyNow-employer-address-lookup/1.0 (+https://applynow.lol)";

/** Nominatim's free-text search for an employer in a town ({ format jsonv2, address, extra tags, names, US only }). */
export function nominatimUrl(employer, city, state) {
  const q = [String(employer ?? "").replace(/[^\p{L}\p{N} .&'-]/gu, " ").replace(/\s+/g, " ").trim(), city, state].filter(Boolean).join(", ");
  return `https://nominatim.openstreetmap.org/search?format=jsonv2&addressdetails=1&extratags=1&namedetails=1&limit=10&countrycodes=us&q=${encodeURIComponent(q)}`;
}

/**
 * Nominatim's results for one employer as places of ours: the employer's own by name; the street only where the
 * record has a house number; the place's own website kept (the way to its official page); `brand` where the record is
 * one location of a chain. Only what is compared or kept is read.
 */
export function osmPlaces(employer, results = []) {
  const out = [];
  for (const r of Array.isArray(results) ? results.slice(0, 20) : []) {
    const name = r?.namedetails?.name ?? r?.name ?? "";
    if (!sameEmployer(employer, name) && !sameEmployer(employer, r?.extratags?.brand ?? "")) continue;
    const a = r?.address ?? {};
    const state = regionCode(String(a["ISO3166-2-lvl4"] ?? "").replace(/^US-/, "")) || regionCode(a.state);
    const city = a.city ?? a.town ?? a.village ?? a.hamlet ?? a.municipality ?? "";
    const street = a.house_number && a.road ? `${a.house_number} ${a.road}` : "";
    const zip = String(a.postcode ?? "").match(/^\d{5}(?:-\d{4})?/)?.[0] ?? "";
    const site = pageUrl(r?.extratags?.website ?? r?.extratags?.["contact:website"] ?? r?.extratags?.url ?? "");
    out.push({ street, city: String(city).slice(0, 60), state, zip, name: String(name).slice(0, 80), page: site, brand: !!(r?.extratags?.brand || r?.extratags?.["brand:wikidata"]), source: "business_record", sources: ["osm"], verified: false });
  }
  return out;
}

// Hosts shared by many sites (a public suffix, a site builder, a school-site platform): never one employer's domain.
const SHARED_HOSTS = /(^|\.)(k12\.[a-z]{2}\.us|[a-z]{2}\.us|wixsite\.com|squarespace\.com|weebly\.com|wordpress\.com|blogspot\.com|github\.io|finalsite\.com|edlio\.com|schoolwires\.net|myschoolapp\.com|sites\.google\.com|godaddysites\.com|webflow\.io|netlify\.app|vercel\.app|azurewebsites\.net|herokuapp\.com)$/;

/** The host's registrable domain (the last two labels; a store locator lives under it); "" for a host many sites share. */
export function registrable(host) {
  const h = String(host ?? "").toLowerCase().replace(/^www\./, "").replace(/\.$/, "");
  if (SHARED_HOSTS.test(h)) return "";
  const parts = h.split(".").filter(Boolean);
  return parts.length >= 2 ? parts.slice(-2).join(".") : "";
}
const sameHost = (a, b) => String(a ?? "").toLowerCase().replace(/^www\./, "") === String(b ?? "").toLowerCase().replace(/^www\./, "");

/** The brand's own domain guessed from a short name ("Fixture Paper" -> fixturepaper.com), or "" for a long name. */
export function brandDomain(employer) {
  const words = flat(employer).replace(/\b(inc|llc|corp|corporation|co|company|the|stores?)\b/g, " ").split(" ").filter(Boolean);
  if (!words.length || words.length > 2 || words.join("").length < 4) return "";
  return `${words.join("")}.com`;
}

const ADDRESS_PATHS = ["/", "/contact", "/contact-us", "/directions", "/location", "/locations", "/about", "/about-us", "/visit", "/find-us"];
/** The pages of a site where a business keeps its address. */
export function sitePages(site) {
  let u;
  try { u = new URL(/^https?:\/\//i.test(String(site)) ? String(site) : `https://${site}`); } catch { return []; }
  if (!/^https?:$/.test(u.protocol)) return [];
  return ADDRESS_PATHS.map((p) => `https://${u.hostname}${p}`);
}

/** Links on a page to its address pages (contact, directions, location, visit, find us, about): same site, at most `max`. */
export function addressLinks(html, base, max = 4) {
  let b;
  try { b = new URL(base); } catch { return []; }
  const out = [];
  for (const m of String(html ?? "").slice(0, 600_000).matchAll(/<a\b[^>]*href=["']([^"'#]+)["'][^>]*>([\s\S]{0,200}?)<\/a>/gi)) {
    const words = `${m[1]} ${m[2].replace(/<[^>]+>/g, " ")}`.toLowerCase();
    if (!/direction|contact|location|visit|find[ -]us|about|campus|our school|address/.test(words)) continue;
    let u;
    try { u = new URL(m[1], b); } catch { continue; }
    if (!sameHost(u.hostname, b.hostname) || !/^https?:$/.test(u.protocol)) continue;
    u.hash = "";
    if (!out.some((x) => x.href === u.href)) out.push({ href: u.href, rank: /direction|find[ -]us|map/.test(words) ? 0 : /location|visit|campus|address/.test(words) ? 1 : /contact/.test(words) ? 2 : 3 });
    if (out.length >= 12) break;
  }
  // The page that gives directions first, then location, contact, about.
  return out.sort((a, b) => a.rank - b.rank).slice(0, max).map((x) => x.href);
}

/** A chain's store-locator pages for a town on its own domain (stores.<domain>, locations.<domain>; /<st>/<town>). */
export function locatorPages(domain, state, city) {
  const d = registrable(domain);
  const st = String(stateCode(state) ?? "").toLowerCase();
  const slug = flat(city).replace(/ /g, "-");
  if (!d || !st || !slug) return [];
  return [`https://stores.${d}/${st}/${slug}`, `https://locations.${d}/${st}/${slug}`];
}

/** Store pages a locator's town page links (the same host, under /<st>/<town>/), at most `max`. */
export function storeLinks(html, base, max = 4) {
  let b;
  try { b = new URL(base); } catch { return []; }
  const prefix = b.pathname.replace(/\/+$/, "") + "/";
  const out = [];
  for (const m of String(html ?? "").slice(0, 600_000).matchAll(/href=["']([^"'#?]+)["']/gi)) {
    let u;
    try { u = new URL(m[1], b); } catch { continue; }
    if (u.hostname !== b.hostname || !u.pathname.startsWith(prefix) || u.pathname.length <= prefix.length) continue;
    if (!out.includes(u.href)) out.push(u.href);
    if (out.length >= max) break;
  }
  return out;
}

const STATE_WORDS = "AL|AK|AZ|AR|CA|CO|CT|DE|DC|FL|GA|HI|ID|IL|IN|IA|KS|KY|LA|ME|MD|MA|MI|MN|MS|MO|MT|NE|NV|NH|NJ|NM|NY|NC|ND|OH|OK|OR|PA|RI|SC|SD|TN|TX|UT|VT|VA|WA|WV|WI|WY|Alabama|Alaska|Arizona|Arkansas|California|Colorado|Connecticut|Delaware|Florida|Georgia|Hawaii|Idaho|Illinois|Indiana|Iowa|Kansas|Kentucky|Louisiana|Maine|Maryland|Massachusetts|Michigan|Minnesota|Mississippi|Missouri|Montana|Nebraska|Nevada|New Hampshire|New Jersey|New Mexico|New York|North Carolina|North Dakota|Ohio|Oklahoma|Oregon|Pennsylvania|Rhode Island|South Carolina|South Dakota|Tennessee|Texas|Utah|Vermont|Virginia|Washington|West Virginia|Wisconsin|Wyoming";
const STREET_TYPE = "Lane|Ln|Street|St|Road|Rd|Avenue|Ave|Route|Rte|Rt|Highway|Hwy|Drive|Dr|Boulevard|Blvd|Court|Ct|Place|Pl|Way|Parkway|Pkwy|Pike|Turnpike|Tpke|Circle|Cir|Terrace|Ter|Plaza|Square|Sq|Trail|Trl";
// "215 Fixture Lane, Lakeview, NJ 07999", "2210 Route 9 Lakeview, New Jersey 07999": a number, up to six words, a
// street word (and a route's number), the town, the state, the ZIP. The ZIP is required: a full address, or none.
const WRITTEN = new RegExp(`(?<![\\w-])(\\d{1,6}[A-Za-z]?(?:-\\d+)?\\s+(?:[A-Za-z0-9.'#-]+\\s+){0,6}?(?:${STREET_TYPE})\\b\\.?(?:\\s+\\d{1,4}[A-Za-z]?)?)\\s*,?\\s*(?:(?:Suite|Ste|Unit|#)\\s*[\\w-]+\\s*,?\\s*)?([A-Za-z][A-Za-z.'-]*(?:\\s+[A-Za-z][A-Za-z.'-]*){0,3}?)\\s*,\\s*(${STATE_WORDS})\\.?\\s+(\\d{5}(?:-\\d{4})?)(?!\\d)`, "gi");

const textOf = (html) => String(html ?? "")
  .replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>|<!--[\s\S]*?-->/gi, " ")
  .replace(/<br\s*\/?>/gi, ", ")
  .replace(/<[^>]+>/g, " ")
  .replace(/&nbsp;|&#160;/gi, " ").replace(/&amp;/gi, "&").replace(/&#(\d+);/g, (_, n) => (Number(n) < 128 ? String.fromCharCode(Number(n)) : " "))
  .replace(/\s+/g, " ")
  .replace(/\s+,/g, ",").replace(/,(\s*,)+/g, ",");

// Words of a name that say nothing on their own.
const NAME_FILLER = new Set(["st", "saint", "the", "of", "and", "inc", "llc", "co", "corp", "company", "a"]);

/**
 * Full addresses written in a page's text (with their ZIP), as PostalAddress readings. With `employer`, only an address
 * with the employer's own name beside it (within a few lines before or just after): never a footer's web designer, a
 * partner, or a notice someone wrote into the page.
 */
export function writtenAddresses(html, employer = "", stats = null, { addressPage = false } = {}) {
  const out = [];
  // On the employer's own directions, contact or location page an address is the employer's, its name beside it or not
  // (a school writes "St. X's", a store "our store"); the town and ZIP are still required, and only the role's town
  // is ever proven. Anywhere else, the name is required beside it.
  const words = addressPage ? [] : plainKey(employer).split(" ").filter((w) => w && !NAME_FILLER.has(w));
  const text = textOf(html).slice(0, 400_000);
  for (const m of text.matchAll(WRITTEN)) {
    if (words.length) {
      const near = ` ${flat(text.slice(Math.max(0, m.index - 250), m.index + m[0].length + 120))} `;
      if (!words.every((w) => near.includes(` ${w} `) || near.includes(` ${w}s `))) { if (stats) stats.nameNotBeside = (stats.nameNotBeside ?? 0) + 1; continue; }
    }
    const city = m[2].replace(/^(?:in|at|of|located in|located at)\s+/i, "").trim();
    const a = postalAddress({ streetAddress: m[1].trim(), addressLocality: city, addressRegion: m[3], postalCode: m[4] });
    if (a) out.push({ ...a, how: "the page's own text" });
  }
  return dedupe(out);
}

/** Microdata addresses (itemprop streetAddress, addressLocality, addressRegion, postalCode), as a store locator draws them. */
export function microdataAddresses(html) {
  const s = String(html ?? "").slice(0, 1_500_000);
  const value = (chunk, prop) => {
    const m = chunk.match(new RegExp(`itemprop=["']${prop}["'][^>]*?(?:content=["']([^"']{1,120})["'][^>]*>|>\\s*([^<]{1,120})<)`, "i"))
      ?? chunk.match(new RegExp(`content=["']([^"']{1,120})["'][^>]*itemprop=["']${prop}["']`, "i"));
    return (m?.[1] ?? m?.[2] ?? "").replace(/\s+/g, " ").trim();
  };
  const out = [];
  const at = [...s.matchAll(/itemprop=["']streetAddress["']/gi)].map((m) => m.index);
  for (let i = 0; i < at.length; i++) {
    // Each address's own element: from its itemscope (never before the address before it) to the next address.
    const scope = s.lastIndexOf("itemscope", at[i]);
    const from = Math.max(i ? at[i - 1] + 20 : 0, scope >= 0 && at[i] - scope < 1500 ? scope : at[i] - 300);
    const to = Math.min(i + 1 < at.length ? at[i + 1] : s.length, at[i] + 2500);
    const chunk = s.slice(Math.max(0, from), to);
    const a = postalAddress({ streetAddress: value(chunk, "streetAddress"), addressLocality: value(chunk, "addressLocality"), addressRegion: value(chunk, "addressRegion"), postalCode: value(chunk, "postalCode") });
    if (a) out.push({ ...a, how: "the page's microdata" });
  }
  return dedupe(out);
}

/** Every address a page shows, by how it shows it: structured data, microdata, its own written text (beside the employer's name). */
export function pageAddresses(html, employer = "", stats = null, url = "") {
  const json = addressesFromHtml(html).map((a) => ({ ...a, how: "the page's structured data" }));
  let addressPage = false;
  try { addressPage = /direction|contact|location|visit|find-?us|getting-here|map/i.test(new URL(url).pathname); } catch { addressPage = false; }
  // On an address page, the unnamed reading leaves the page's footer out (a web designer's or a partner's address).
  const unnamed = addressPage ? writtenAddresses(String(html ?? "").replace(/<footer\b[\s\S]*?<\/footer>/gi, " "), employer, null, { addressPage: true }) : [];
  return dedupe([...json, ...microdataAddresses(html), ...writtenAddresses(html, employer, stats), ...unnamed]);
}

/** Whether a page names itself as the employer (its title, its heading, or its structured data's name). */
export function namesEmployer(html, employer) {
  const s = String(html ?? "").slice(0, 400_000);
  const names = [];
  const t = s.match(/<title[^>]*>([\s\S]{0,200}?)<\/title>/i)?.[1];
  if (t) names.push(...t.split(/\s[|–—-]\s|:/));
  const h = s.match(/<h1[^>]*>([\s\S]{0,200}?)<\/h1>/i)?.[1];
  if (h) names.push(h.replace(/<[^>]+>/g, " "));
  // The name of the organisation the structured data describes (never any "name" in the page's data: a product's, a widget's).
  const visit = (n, d = 0) => {
    if (!n || d > 5) return;
    if (Array.isArray(n)) { for (const x of n.slice(0, 50)) visit(x, d + 1); return; }
    if (typeof n !== "object") return;
    if (/Organization|LocalBusiness|Store|School|Corporation|Restaurant|WebSite|Church|EducationalOrganization/i.test([].concat(n["@type"] ?? []).join(" ")) && typeof n.name === "string") names.push(n.name);
    if (n["@graph"]) visit(n["@graph"], d + 1);
  };
  for (const m of s.matchAll(/<script[^>]+type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi)) { try { visit(JSON.parse(m[1].trim())); } catch { /* not JSON */ } }
  for (const m of s.matchAll(/property=["']og:site_name["'][^>]*content=["']([^"']{2,120})["']/gi)) names.push(m[1]);
  // A store locator's own words for itself: the name, then "stores in", "locations in", "store at" a town.
  const own = plainKey(employer);
  const locatorName = (n) => { const k = plainKey(n); return own.length >= 4 && k.startsWith(`${own} `) && /^(stores?|locations?|in|at|near)( |$)/.test(k.slice(own.length + 1)); };
  return names.some((n) => { const t = n.replace(/&amp;/g, "&").replace(/<[^>]+>/g, " ").trim(); return sameEmployer(employer, t) || locatorName(t); });
}

/** Where an address stands for a role: "branch" (its own town and state), "other" (another town), with the role's spelling of the town. */
export function standing(role, a) {
  if (role?.state && a.state === role.state && role?.city && sameTown(a.city, role.city)) return { ...a, city: role.city, kind: "branch" };
  return { ...a, kind: "other" };
}

/**
 * The places discovered for a role: { places, counts }. Each official-page address of the role's own town is verified
 * with its evidence { url, how, shows, at, time }; the rest are offered (the organisation's own address in another
 * town marked hq). `fetchText(url)` -> { status, url?, text } (robots and pacing the caller's); `nominatim(url)` -> the
 * parsed JSON or null (its usage policy the caller's); `siteOf(role)` -> the catalogue's host or null. Never past `until`.
 */
export async function discover(role, { fetchText, nominatim = async () => null, siteOf = async () => null, until = Infinity, now = new Date(), maxPages = 14 } = {}) {
  // Counts only (the round's diagnostic): what was read, refused, parsed and where it stood; never a name or an address.
  const counts = { osm: 0, osmFound: 0, sites: 0, pagesRead: 0, locator: 0, shown: 0, guessed: 0, guessRefused: 0, refused: {}, parsed: 0, inTown: 0, inTownNoZip: 0, nameNotBeside: 0 };
  const found = [];
  const offered = [];
  let pages = 0;
  const seen = new Set();
  const read = async (url) => {
    // asr/life3: an untrusted address (a record's website tag, a page's link) is read only where it names a public site.
    if (!publicAddress(url)) return null;
    if (seen.has(url) || pages >= maxPages || Date.now() > until) return null;
    seen.add(url);
    pages++;
    const got = await Promise.resolve(fetchText(url)).catch(() => null);
    if (!got || got.status !== 200 || !got.text) { const k = String(got?.status ?? 0); counts.refused[k] = (counts.refused[k] ?? 0) + 1; return null; }
    counts.pagesRead++;
    if (got.url && !publicAddress(got.url)) return null;
    return { url: got.url || url, html: String(got.text).slice(0, 1_500_000) };
  };
  const keep = (page, list, hq = false) => {
    for (const a of list) {
      const s = standing(role, a);
      counts.parsed++;
      if (s.kind === "branch") { counts.inTown++; if (!s.zip) counts.inTownNoZip++; }
      if (s.kind === "branch" && s.zip) {
        counts.shown++;
        found.push({ ...s, source: "employer_site", sources: ["employer_site"], verified: true, page: page.url,
          evidence: { url: page.url, how: a.how ?? "the page's structured data", shows: `${s.city}, ${s.state} ${s.zip}`, at: now.toISOString().slice(0, 10), time: now.toISOString(), archived: false, agreed: false } });
      // Offered, never cached: the shared cache keeps what a page proved, not every address a page prints.
      } else offered.push({ ...s, kind: hq && s.kind !== "branch" ? "hq" : s.kind, source: "employer_site", sources: ["page"], verified: false, page: page.url });
    }
  };
  if (!role?.employer || !role?.city || !role?.state) return { places: [], counts };

  // 1. The public record, for the place's own site (and an address it offers).
  const sites = [];
  const record = await Promise.resolve(nominatim(nominatimUrl(role.employer, role.city, role.state))).catch(() => null);
  if (record) {
    counts.osm++;
    for (const p of osmPlaces(role.employer, record)) {
      counts.osmFound++;
      if (p.page) sites.push({ url: p.page, named: true });
      const s = p.street ? standing(role, p) : null;
      if (s) offered.push({ ...s, kind: s.kind, page: p.page });
    }
  }
  // 2. The employer's own site: the catalogue's, the record's, or the brand's own domain (only if it names itself so).
  const host = await Promise.resolve(siteOf(role)).catch(() => null);
  const guess = brandDomain(role.employer);
  // One of each host, in turn: the catalogue's, the record's first, the brand's own (guessed), then the rest.
  const hostOfUrl = (u) => { try { return new URL(u).hostname.replace(/^www\./, ""); } catch { return ""; } };
  const ordered = [
    ...(host ? [{ url: `https://${String(host).replace(/^https?:\/\//, "").split("/")[0]}/`, named: true }] : []),
    ...sites.slice(0, 1),
    ...(guess ? [{ url: `https://www.${guess}/`, named: false }] : []),
    ...sites.slice(1),
  ];
  sites.length = 0;
  for (const s of ordered) if (hostOfUrl(s.url) && !sites.some((x) => hostOfUrl(x.url) === hostOfUrl(s.url))) sites.push(s);
  const domains = new Set();
  // A chain's store locator on its own domain, for the role's town, and the store pages it links there.
  const locator = async (d, mustName = false) => {
    for (const url of locatorPages(d, role.state, role.city)) {
      if (found.length || Date.now() > until) return;
      const p = await read(url);
      if (!p) continue;
      // A guessed domain's locator counts only where its own page names the employer.
      if (mustName && !namesEmployer(p.html, role.employer)) { counts.guessRefused++; continue; }
      counts.locator++;
      keep(p, pageAddresses(p.html, role.employer, counts, p.url));
      if (found.length) return;
      for (const s of storeLinks(p.html, p.url, 3)) {
        const sp = await read(s);
        if (sp) keep(sp, pageAddresses(sp.html, role.employer, counts, sp.url));
      }
    }
  };
  for (const site of sites.slice(0, 3)) {
    if (found.length || Date.now() > until) break;
    let base;
    try { base = new URL(site.url); } catch { continue; }
    const home = await read(`https://${base.hostname}/`);
    if (!site.named) {
      counts.guessed++;
      if (!home || !namesEmployer(home.html, role.employer)) { counts.guessRefused++; continue; }
    }
    counts.sites++;
    const d = registrable(base.hostname);
    if (!d && !site.named) continue;
    // The place's own page first (a record's website is often the branch's own page), then the home page.
    const first = site.url !== `https://${base.hostname}/` ? await read(site.url) : null;
    for (const p of [first, home].filter(Boolean)) keep(p, pageAddresses(p.html, role.employer, counts, p.url), true);
    // 3. The domain's store locator (two pages at most where it has none), before the address pages of a big site.
    if (!found.length && d && !domains.has(d)) { domains.add(d); await locator(d); }
    // 2b. The pages it links to its address (directions, contact, location), then the usual ones: five at most.
    const more = [...new Set([...(home ? addressLinks(home.html, home.url) : []), ...sitePages(base.hostname).slice(1)])].slice(0, 7);
    for (const url of more) {
      if (found.length) break;
      const p = await read(url);
      if (p) keep(p, pageAddresses(p.html, role.employer, counts, p.url), true);
    }
  }
  // The brand's own domain, where its home page could not be read or did not say so (a store site's home is often
  // closed to programs): its store locator for the role's town, accepted only where the locator's page names the employer.
  if (!found.length && guess && !domains.has(guess) && Date.now() <= until) { domains.add(guess); await locator(guess, true); }
  // Each place once: one street in its spellings ("2210 Route 9" and "2210 Route 9 Ste A", the structured data's and
  // the text's), the verified reading first and, among those, the page's structured data before its words.
  const rank = (p) => (/structured/.test(p.evidence?.how ?? "") ? 0 : /microdata/.test(p.evidence?.how ?? "") ? 1 : 2);
  const out = [];
  for (const p of [...[...found].sort((a, b) => rank(a) - rank(b)), ...offered]) {
    if (!p.street || out.some((q) => q.state === p.state && (sameTown(q.city, p.city) || townKey(q.city) === townKey(p.city)) && (samePlace(q.street, p.street) || streetKey(q.street) === streetKey(p.street)))) continue;
    out.push(p);
  }
  return { places: out, counts };
}

/** Pacing for Nominatim's usage policy: one request a second at most, each answer kept for the run. */
export function politeNominatim(fetchJson, { gapMs = 1100, clock = () => Date.now(), sleep = (ms) => new Promise((r) => setTimeout(r, ms)) } = {}) {
  const memo = new Map();
  let last = -Infinity;
  return async (url) => {
    if (memo.has(url)) return memo.get(url);
    const wait = last + gapMs - clock();
    if (wait > 0) await sleep(wait);
    last = clock();
    const got = await Promise.resolve(fetchJson(url, { "User-Agent": NOMINATIM_AGENT, Accept: "application/json" })).catch(() => null);
    memo.set(url, got);
    return got;
  };
}

/**
 * Places with the public records' echoes of a proven branch taken out: an unproven place in the same town whose street
 * begins with the same number as a proven one there ("2210 NJ 9" beside "2210 Route 9") is that place in another
 * spelling, never a second location.
 */
export function withoutEchoes(places = []) {
  const proven = places.filter((p) => p.verified);
  return places.filter((p) => p.verified || !proven.some((v) => v.state === p.state && sameTown(v.city, p.city) && samePlace(v.street, p.street)));
}

const num = (s) => String(s ?? "").match(/^\d+[A-Za-z]?/)?.[0] ?? "";
// The street after its number, in one spelling, a suite or unit taken off.
// An apostrophe is no word break ("Ryder's" and "Ryders" are one street).
const rest = (s) => streetKey(String(s ?? "").replace(/['’`]/g, "")).replace(/^\S+\s*/, "").replace(/\s+(ste|unit|apt|#)\s*\S+$/, "");
// A trailing direction after a street word ("main st n"), never a lettered street's own letter ("ave n" stays whole).
const bare = (s) => rest(s).replace(/ (st|rd|dr|ln|ct|pl|blvd|pkwy|way|ter|cir|hwy|rt \d+|tpke) [nsew]$/, " $1");
const dirOf = (s) => (rest(s) !== bare(s) ? rest(s).slice(-1) : "");
// A route by its number and its names ("rt 9", "nj 9", "state rt 9"), exactly: "rt 9" is never "rt 99".
const route = (s) => bare(s).match(/^(?:rt|hwy|nj|us|state rt|sr|cr) (\d+)$/)?.[1] ?? "";
// The same road: the same words, or the same route number; a direction only where one side gives none.
const sameRoad = (a, b) => (dirOf(a) === dirOf(b) || !dirOf(a) || !dirOf(b)) && (bare(a) === bare(b) || (!!route(a) && route(a) === route(b)));
/** Each place once (one street in its spellings, one town): the verified reading kept where there is one. */
export function onePerPlace(places = []) {
  const out = [];
  for (const p of [...places.filter((x) => x.verified), ...places.filter((x) => !x.verified)]) {
    const kept = out.find((q) => q.state === p.state && (sameTown(q.city, p.city) || townKey(q.city) === townKey(p.city)) && (samePlace(q.street, p.street) || streetKey(q.street) === streetKey(p.street)));
    if (!kept) { out.push({ ...p }); continue; }
    // The same place read twice: what the second reading adds is kept (its source, a ZIP the first lacked).
    kept.sources = [...new Set([...(kept.sources ?? []), ...(p.sources ?? [])])];
    if (!kept.zip && p.zip) kept.zip = p.zip;
  }
  return out;
}

/** One street line in two spellings: the same house number on the same road. */
export const samePlace = (a, b) => !!num(a) && num(a) === num(b) && sameRoad(a, b);

/**
 * Why a role stays asked, as one code (counts only in the round's log; never a name, a town or an address): from the
 * discovery's own counts `d` (null where it did not run) and the resolution.
 */
/**
 * The candidates in the role's own town, by shape (counts only, for the round's diagnostic): how many readings, how
 * many distinct addresses (one street in its spellings is one), house numbers and roads, and how many proven.
 */
export function ambiguityShape(role, places = []) {
  const here = (places ?? []).filter((p) => p.state === role?.state && sameTown(p.city, role?.city) && p.street);
  const roads = new Set(here.map((p) => bare(p.street)));
  return { candidates: here.length, addresses: onePerPlace(here).length, numbers: new Set(here.map((p) => num(p.street))).size, roads: roads.size, proven: here.filter((p) => p.verified).length };
}

/**
 * Where every candidate in the role's own town is one address (the same house number on the same road, as a school,
 * its church and its parish office often share one), that address is the workplace: resolved with the proven reading's
 * evidence. Null otherwise: two addresses are never chosen between, and an address no page proved is never resolved.
 */
export function oneAddressInTown(role, places = []) {
  const here = (places ?? []).filter((p) => p.state === role?.state && sameTown(p.city, role?.city) && p.street);
  if (here.length < 2) return null;
  const one = onePerPlace(here);
  if (one.length !== 1 || !one[0].verified || !one[0].evidence) return null;
  return { status: "resolved", rule: "town", address: { ...one[0], city: role.city }, evidence: one[0].evidence, how: researchReason(one[0].evidence) };
}

export function whyAsked(role, d, res, places = []) {
  if (res?.status === "resolved") return "resolved";
  if (!role?.city || !role?.state) return "no-town-on-history";
  if (!d) return "discovery-not-run";
  const c = d.counts ?? {};
  if (!c.pagesRead) return Object.keys(c.refused ?? {}).some((k) => /^(401|403|429|503)$/.test(k)) ? "pages-refused" : c.guessRefused && !c.sites ? "guessed-site-refused" : "no-official-page-read";
  if (!c.parsed) return c.nameNotBeside ? "name-not-beside" : "no-address-parsed";
  if (!c.inTown) return "town-mismatch";
  if (!c.shown) return c.inTownNoZip ? "in-town-without-zip" : "in-town-unproven";
  const here = (places ?? []).filter((p) => p.state === role.state && sameTown(p.city, role.city));
  const streets = onePerPlace(here).length;
  return streets > 1 ? `ambiguous-${Math.min(streets, 9)}` : `unresolved-${String(res?.reason ?? "").replace(/[^a-z]+/gi, "-").slice(0, 30)}`;
}
