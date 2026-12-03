/**
 * employerbench.mjs: the employer-address discovery benchmark (employerfind.mjs), on fixtures of the two page shapes
 * production failed on (a parish school's own directions page, a chain's public store locator), with every name, town
 * and street made up; and a live, read-only probe for a person's own machine.
 *
 *   node employerbench.mjs            the benchmark: each case's verdict, then "N of M as expected; wrong addresses W"
 *   node employerbench.mjs live <employer> <city> <state> [site-host]
 *                                     reads the real pages (robots kept, Nominatim paced by its usage policy) and says
 *                                     what would be stored; never writes anything. Refused on a CI runner: its logs are
 *                                     public, and what it prints is a person's work history.
 */
import fs from "node:fs";
import { fileURLToPath, pathToFileURL } from "node:url";
import { dirname, join, resolve } from "node:path";
import { discover, politeNominatim, withoutEchoes, onePerPlace, oneAddressInTown } from "./employerfind.mjs";
import { resolveResearched } from "./employerresearch.mjs";
import { findPublished, crossReference } from "./employerhistory.mjs";
import { parseRobots, allowed as robotsAllow } from "./robots.mjs";
import { guardLogs } from "./quiet.mjs";
import { fetchPublic, publicAddress } from "./publichost.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));
const FIX = join(HERE, "loadtest/heldout/employer-addresses");
const read = (f) => fs.readFileSync(join(FIX, f), "utf8");

/** The fixture web: url -> file (or a 404). */
export const WEB = {
  "https://www.stfixtureschool.test/": "school-home.html",
  "https://www.stfixtureschool.test/about-us/directions": "school-directions.html",
  "https://careers.paperclipdepot.test/": "chain-careers.html",
  "https://www.paperclipdepot.test/": "chain-home.html",
  "https://stores.paperclipdepot.test/nj/lakeview": "chain-locator-town.html",
  "https://stores.paperclipdepot.test/nj/lakeview/2210-route-9": "chain-locator-store.html",
  "https://stores.paperclipdepot.test/nj/rivermouth": "chain-locator-two.html",
  "https://www.bluefindiner.com/": "other-org.html",
  // asr/exe4: the shapes production may meet that the first fixtures did not (rehearsal 47040530190 asked both)
  "https://www.stfixtureacademy.test/": "academy-home.html",
  "https://www.stfixtureacademy.test/directions": "academy-directions.html",
  "https://www.paperclipdepot.com/": 403,
  "https://stores.paperclipdepot.com/nj/bayside": "chain-locator-spellings.html",
  "https://stores.paperclipdepot.test/nj/seaside": "chain-locator-routes.html",
  // asr/exe6 (rehearsal 47054285958 "ambiguous-3"): a school, its church and its parish office at one address
  "https://www.stfixtureparish.test/": "parish-home.html",
  "https://www.stfixtureparish.test/visit/directions": "parish-directions.html",
};

/** The benchmark's cases: a role, the catalogue's host, the public record's answer, and what must come of it. */
export const CASES = [
  { name: "parish school: in no catalogue; the record's website, its directions page linked from home", role: { employer: "St. Fixture Interparochial School", city: "Lakeview", state: "NJ", end: "2019" }, osm: "school-nominatim.json", want: { street: "215 Fixture Lane", zip: "07999", method: "place_page" } },
  { name: "chain store: the catalogue knows the careers host; the store locator's town page and its store page", role: { employer: "Paperclip Depot", city: "Lakeview", state: "NJ", end: "2021" }, site: "careers.paperclipdepot.test", want: { street: "2210 Route 9", zip: "07995", method: "place_page" } },
  { name: "chain store: two stores in the role's town: the person chooses (both offered)", role: { employer: "Paperclip Depot", city: "Rivermouth", state: "NJ", end: "2020" }, site: "careers.paperclipdepot.test", want: { ask: 2 } },
  { name: "chain: only the head office is published for a town with no store page: never typed as the branch", role: { employer: "Paperclip Depot", city: "Quietvale", state: "NJ", end: "2020" }, site: "www.paperclipdepot.test", want: { ask: 0 } },
  { name: "a guessed domain that names another organisation: never read as the employer's", role: { employer: "Bluefin Diner", city: "Lakeview", state: "NJ", end: "2018" }, want: { ask: 0 } },
  { name: "the public record alone (no official page): offered, never resolved", role: { employer: "St. Fixture Church", city: "Hillcrest", state: "NJ", end: "2017" }, osm: "school-nominatim.json", want: { ask: 1 } },
  { name: "school: its directions page writes the address without its name, a web designer's address in the footer in the same town: the school's, never the designer's", role: { employer: "St. Fixture Academy", city: "Lakeview Township", state: "NJ", end: "2019" }, osm: "academy-nominatim.json", want: { street: "33 Elm Road", zip: "07999", method: "place_page" } },
  { name: "chain store: no catalogue host, the brand's home closed to programs (403): its own store locator, which names it; one store written in two spellings", role: { employer: "Paperclip Depot", city: "Bayside", state: "NJ", end: "2021" }, want: { street: "2210 Route 9", zip: "07990", method: "place_page" } },
  { name: "chain: two stores on two routes at the same number (Route 9 and Route 99) in the role's town: the person chooses", role: { employer: "Paperclip Depot", city: "Seaside", state: "NJ", end: "2021" }, site: "careers.paperclipdepot.test", want: { ask: 2 } },
  { name: "parish school: the school and its parish office in the public record at one address in other spellings (an apostrophe, Ln, the township's name): one place, resolved from the school's own directions page", role: { employer: "St. Fixture Parish School", city: "Lakeview", state: "NJ", end: "2019" }, osm: "parish-nominatim.json", want: { street: "215 Fixture's Lane", zip: "07999", method: "place_page" } },
  { name: "parish school: the parish office at another street in the same town: two addresses, the person chooses", role: { employer: "St. Fixture Parish School", city: "Lakeview", state: "NJ", end: "2019" }, osm: "parish-nominatim-two.json", want: { ask: 2 } },
];

/** One case run against the fixture web. { ok, verdict, wrong }. */
export async function runCase(c, now = new Date("2026-12-03T12:00:00Z")) {
  const fetchText = async (url) => (typeof WEB[url] === "number" ? { status: WEB[url], text: "" } : WEB[url] ? { status: 200, url, text: read(WEB[url]) } : { status: 404, text: "" });
  const nominatim = async () => (c.osm ? JSON.parse(read(c.osm)) : []);
  const role = { ...c.role, key: c.role.employer.toLowerCase(), text: "" };
  const d = await discover(role, { fetchText, nominatim, siteOf: async () => c.site ?? null, now });
  // As the round settles it (employerprep.mjs): echoes out, each place once, then one address in the town resolved.
  const places = onePerPlace(withoutEchoes(d.places));
  let res = resolveResearched(role, places, { now });
  if (res.status !== "resolved") res = oneAddressInTown(role, places) ?? res;
  const got = res.status === "resolved" ? { street: res.address.street, zip: res.address.zip } : { ask: (res.options ?? []).length };
  const w = c.want;
  const ok = w.street ? res.status === "resolved" && got.street === w.street && got.zip === w.zip : res.status !== "resolved" && got.ask === w.ask;
  // Wrong: an address stored that is not the one the case's pages prove.
  const wrong = res.status === "resolved" && (!w.street || got.street !== w.street);
  return { ok, wrong, verdict: res.status === "resolved" ? `resolved ${got.street} ${got.zip} (${res.how ?? res.rule})` : `asked, ${got.ask} offered (${res.reason})`, counts: d.counts };
}

/** The same case by the method before this one (the catalogue's site: its JSON-LD on five pages; no record, no locator). */
export async function runBefore(c, now = new Date("2026-12-03T12:00:00Z")) {
  const fetchText = async (url) => (typeof WEB[url] === "number" ? { status: WEB[url], text: "" } : WEB[url] ? { status: 200, url, text: read(WEB[url]) } : { status: 404, text: "" });
  const role = { ...c.role, key: c.role.employer.toLowerCase(), text: "" };
  const got = c.site ? await findPublished(c.site, fetchText) : { read: 0, addresses: [] };
  const res = resolveResearched(role, crossReference(got.addresses, [], { siteCurrent: got.read > 0 }), { now });
  return res.status === "resolved" ? { street: res.address.street, zip: res.address.zip } : null;
}

export async function bench() {
  let ok = 0;
  let wrong = 0;
  let before = 0;
  let after = 0;
  const lines = [];
  for (const c of CASES) {
    const r = await runCase(c);
    const b = await runBefore(c);
    if (c.want.street && b?.street === c.want.street) before++;
    if (c.want.street && r.ok) after++;
    if (r.ok) ok++;
    if (r.wrong) wrong++;
    lines.push(`${r.ok ? "PASS" : "FAIL"}  ${c.name}: ${r.verdict}${c.want.street ? ` [before: ${b ? `resolved ${b.street}` : "not found"}]` : ""}`);
  }
  return { ok, total: CASES.length, wrong, before, after, resolvable: CASES.filter((c) => c.want.street).length, lines };
}

const startedHere = process.argv[1] ? pathToFileURL(resolve(process.argv[1])).href === import.meta.url : false;
if (startedHere) {
  if (process.argv[2] === "live") {
    if (process.env.GITHUB_ACTIONS || process.env.CI) { console.log("employerbench live: refused on a CI runner (public logs)"); process.exit(1); }
    const [employer, city, state, site] = process.argv.slice(3);
    const robots = new Map();
    const fetchText = async (url) => {
      const host = new URL(url).hostname;
      if (!robots.has(host)) {
        const r = await fetchPublic(`https://${host}/robots.txt`, { signal: AbortSignal.timeout(5000) }).catch(() => null);
        robots.set(host, r && r.ok ? parseRobots(await r.text().catch(() => "")) : null);
      }
      if (robots.get(host) && !robotsAllow(robots.get(host), url)) return { status: 403, text: "" };
      if (!publicAddress(url)) return { status: 0, text: "" };
      const res = (await fetchPublic(url, { headers: { "User-Agent": "Mozilla/5.0 (compatible; ApplyNow employer-address lookup)", Accept: "text/html" }, signal: AbortSignal.timeout(8000) }).catch((e) => ({ status: 0, error: String(e?.cause?.code ?? e?.message ?? e) }))) ?? { status: 0, error: "refused: not a public address" };
      if (!res.ok) { console.log(`  ${url}: ${res.status ?? 0}${res.error ? ` ${res.error}` : ""}`); return { status: res.status ?? 0, text: "" }; }
      console.log(`  ${url}: 200`);
      return { status: 200, url: res.finalUrl ?? res.url, text: (await res.text()).slice(0, 1_500_000) };
    };
    const nominatim = politeNominatim(async (url, headers) => { const r = await fetchPublic(url, { headers, signal: AbortSignal.timeout(8000) }).catch(() => null); console.log(`  nominatim: ${r?.status ?? "no answer"}`); return r?.ok ? r.json().catch(() => null) : null; });
    const role = { employer, city, state, key: employer.toLowerCase(), text: "", end: "2020" };
    const d = await discover(role, { fetchText, nominatim, siteOf: async () => site ?? null });
    const res = resolveResearched(role, withoutEchoes(d.places));
    console.log(JSON.stringify({ counts: d.counts, status: res.status, address: res.address ?? null, how: res.how ?? res.reason, options: res.options ?? [] }, null, 1));
    process.exit(0);
  }
  guardLogs(); // the benchmark's own made-up names only; the nets stay on as for every script
  const b = await bench();
  for (const l of b.lines) console.log(l);
  console.log(`employer address benchmark: ${b.ok} of ${b.total} as expected; wrong addresses ${b.wrong}; the resolvable employers found before ${b.before} of ${b.resolvable}, now ${b.after} of ${b.resolvable}`);
  process.exit(b.ok === b.total && b.wrong === 0 ? 0 : 1);
}
