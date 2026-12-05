// Previous employers' addresses, prepared before a round (owner's decisions 2
// and 3; employerhistory.mjs). Run per person (forusers.mjs) on a runner.
//
// For each role of the person's work history that has no stored address row
// yet: the employer's published addresses are looked up in the shared cache
// (employer_places); where none are cached, from the employer's own site
// (schema.org PostalAddress on its home, contact and locations pages) and from
// Overture Maps places (employerplaces.py, CDLA-Permissive-2.0, read at
// runtime), cross-referenced, and cached permanently. Then each role is
// resolved where the person's own role information establishes the workplace,
// and otherwise asked of the person once (employer_addresses).
//
// Nothing runs until the migrations are applied (20261203110000
// employer_addresses, 20261203110500 employer_places; the tables are felt
// for). The shared cache is written only by the engine's own login (the
// owner's, which every runner signs in with); members read it.
// Logs: counts only; employers as employer-xxxxx; no address ever printed.

import { hasLogin, signInBody } from "./enginecreds.mjs";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { guardLogs } from "./quiet.mjs";
import { rolesFrom, loadStored, findPublished, crossReference, rowFor, employerKey, missingTable, placesFromCache, dedupe, storedRowFor } from "./employerhistory.mjs";
import { aliasKeys, recordPlaces, verifyPlaces, resolveResearched, streetKey } from "./employerresearch.mjs";
export { placesFromCache };
import { vendorHost } from "./outbound.mjs";
import { parseRobots, allowed as robotsAllow } from "./robots.mjs";
import { discover, politeNominatim, withoutEchoes, onePerPlace, whyAsked, oneAddressInTown, ambiguityShape } from "./employerfind.mjs";
import { fetchPublic, publicAddress } from "./publichost.mjs";
guardLogs();

const HERE = dirname(fileURLToPath(import.meta.url));
export const OVERTURE_ATTRIBUTION = "Contains data from the Overture Maps Foundation (overturemaps.org), places theme, CDLA-Permissive-2.0";


/** Cross-referenced places as cache rows for one employer. */
export function cacheRows(key, places, { siteHost = null, overtureIds = new Map() } = {}) {
  return (places ?? []).map((p) => ({
    employer_key: key, street: p.street, city: p.city, region: p.state, postal_code: p.zip || null, name: p.name ? String(p.name).slice(0, 80) : null,
    sources: p.sources, verified: !!p.verified, site_host: p.sources.includes("employer_site") ? siteHost : null,
    overture_id: p.sources.includes("overture") ? (overtureIds.get(`${p.street}|${p.city}`) ?? null) : null,
    licence: p.sources.includes("overture") ? "CDLA-Permissive-2.0" : null, attribution: p.sources.includes("overture") ? OVERTURE_ATTRIBUTION : null,
  }));
}

/** Overture's places for employers, by key ({ key: [place] }), from employerplaces.py; {} where it could not be read. */
export function overturePlaces(want, { run = spawnSync, seconds = 200 } = {}) {
  if (!want.length) return { places: {}, note: "nothing to look up" };
  const r = run("python3", ["-I", join(HERE, "employerplaces.py")], { input: JSON.stringify(want), encoding: "utf8", timeout: (seconds + 20) * 1000, env: { ...process.env, OVERTURE_SECONDS: String(seconds) } });
  try {
    const j = JSON.parse(String(r.stdout ?? ""));
    return { places: j.places ?? {}, note: j.error ?? `release ${j.release ?? "?"}` };
  } catch {
    return { places: {}, note: `not read (${r.error?.code ?? `exit ${r.status}`})` };
  }
}

/** What this research writes after the date of an asked row: the second method (employerfind.mjs discovery). */
// The method's version, written after the date of a row it asked ("researched 2026-12-03 (3): ..."). Raised whenever
// the method finds what an earlier one could not: every row an earlier version asked is then looked at once more.
//   (none) 1  the catalogue's site and Overture only
//          2  discovery (employerfind.mjs), as first released (asr/exe, 84f5376)
//          3  the reason codes and the fixes of rehearsal 47040530190 (asr/exe4: address pages, a 403 home's locator,
//             one place in its spellings)
//          4  one address in the town resolved however many candidates share it; apostrophes folded (asr/exe6)
export const RESEARCH_VERSION = 4;
export const RESEARCH_MARK = `(${RESEARCH_VERSION})`;

/** The method version a row was asked by: 1 for a row with no mark (or no research), its mark otherwise. */
export function researchVersion(row) {
  const m = String(row?.reason ?? "").match(/^researched \d{4}-\d{2}-\d{2} \((\d{1,3})\)/);
  return m ? Number(m[1]) : 1;
}

/**
 * A stored row the research may look at again: asked, and either asked by an older version of this method (once:
 * the newer version marks it with its own), or by this version more than 30 days ago. Never one the person confirmed
 * or declined, nor one resolved.
 */
export function mayRevisit(row, now = new Date()) {
  if (!row || row.status !== "asked") return false;
  if (researchVersion(row) < RESEARCH_VERSION) return true;
  const m = String(row.reason ?? "").match(/^researched (\d{4}-\d{2}-\d{2})/);
  return !m || now.getTime() - Date.parse(m[1]) > 30 * 86400_000;
}

/**
 * One person's previous employers, researched within a time budget and saved as each is settled (asr/rec; the step
 * timed out every round before anything was saved). In order, most useful first:
 *   1. public records for the employers nothing is cached for (`overture(want)` -> { places: { key: [row] }, note });
 *   2. each place in a role's own town checked against its own page (employerresearch.mjs verifyPlaces);
 *   3. where time remains and a role is still open, the employer's own site from the catalogue (`siteOf(role)`);
 *   4. each role resolved or asked (resolveResearched) and saved: a new row inserted, an "asked" row updated only
 *      while it is still "asked" (never a row the person confirmed or declined, never one already resolved).
 * A remote role is left as it is. `db(path, init)` as the engine's; counts only are returned.
 */
export async function prepare({ db, fetchText, overture, siteOf = async () => null, nominatim = async () => null, now = new Date(), budgetMs = 150_000, maxRoles = 24 }) {
  const until = Date.now() + budgetMs;
  const left = () => until - Date.now();
  const counts = { roles: 0, remote: 0, todo: 0, revisited: 0, cached: 0, overtureFound: 0, pagesRead: 0, shown: 0, archived: 0, sitesRead: 0, discovered: 0, osmFound: 0, locatorRead: 0, cacheAdded: 0, resolved: 0, asked: 0, outOfTime: 0 };
  const stored = await loadStored(db).catch(() => null);
  if (stored === null) return { counts, note: "the private address tables are not there yet; nothing done" };
  const roleRows = (await db("experience?select=company,title,location,start_date,end_date,details&limit=40").catch(() => [])) ?? [];
  const roles = rolesFrom(roleRows, []);
  counts.roles = roles.length;
  const todo = [];
  for (const r of roles) {
    if (r.remote) { counts.remote++; continue; }
    // acc-parse: a question asked with no town does not stand for a role whose town has been read since; the role is
    // researched again for its town (its new row filed under it). An employer edited is a new key: researched anew.
    const row = storedRowFor(stored, r);
    if (!row) todo.push({ role: r, row: null });
    else if (mayRevisit(row, now)) { todo.push({ role: r, row }); counts.revisited++; }
  }
  counts.todo = todo.length;
  if (!todo.length) return { counts, note: "nothing to research" };
  const work = todo.slice(0, maxRoles);
  const keys = [...new Set(work.map((t) => t.role.key))].slice(0, 12);
  let cache = [];
  try {
    cache = (await db(`employer_places?employer_key=in.(${keys.map((k) => `"${k.replace(/"/g, "")}"`).join(",")})&select=*&limit=500`)) ?? [];
  } catch (e) {
    if (missingTable(e)) return { counts, note: "the shared place cache is not there yet; nothing done" };
  }
  const cachedKeys = new Set(cache.map((r) => r.employer_key));
  counts.cached = cachedKeys.size;
  // 1. Public records, once for every employer nothing is cached for (a role revisited is read again: its cache holds no page).
  const fresh = keys.filter((k) => !cachedKeys.has(k) || work.some((t) => t.role.key === k && t.row));
  let records = {};
  let note = "nothing to look up";
  if (fresh.length && left() > 45_000) {
    const want = fresh.map((k) => { const mine = work.filter((t) => t.role.key === k).map((t) => t.role); return { key: k, name: mine[0].employer, aliases: aliasKeys(mine[0].employer), states: [...new Set(mine.filter((r) => r.state).map((r) => r.state))] }; });
    // asr/exe: twenty seconds a role (three at most) kept back for discovery (employerfind.mjs), which proves an address on
    // the employer's own pages; Overture's read takes what is left, as before.
    const keep = 20_000 * Math.min(3, work.length);
    const got = await Promise.resolve(overture(want, Math.max(20, Math.min(120, Math.floor((left() - 30_000 - keep) / 1000))))).catch(() => ({ places: {}, note: "not read" }));
    records = got?.places ?? {};
    note = got?.note ?? "read";
  }
  // 2 to 4. Role by role, saved as each is settled.
  const ids = new Map();
  for (const { role, row } of work) {
    if (left() < 8_000) { counts.outOfTime++; continue; }
    const rows = records[role.key] ?? [];
    let places = recordPlaces(role.employer, rows);
    for (const r of rows) if (r?.overture_id) ids.set(`${r.street}|${r.city}`, r.overture_id);
    if (places.length) counts.overtureFound++;
    const checked = await verifyPlaces(role, places, fetchText, { until: until - 5_000, now });
    places = checked.places;
    counts.pagesRead += checked.counts.pagesRead; counts.shown += checked.counts.shown; counts.archived += checked.counts.archived;
    // What the shared cache already holds for this employer (verified by an earlier round) stands beside it.
    const known = placesFromCache(cache.filter((r) => r.employer_key === role.key)).filter((c) => !places.some((p) => streetKey(p.street) === streetKey(c.street) && p.city.toLowerCase() === c.city.toLowerCase() && p.state === c.state));
    places = [...places, ...known];
    let res = resolveResearched(role, places, { now });
    // 3. Still open and time remains: the employer's own site from the catalogue (its JSON-LD), cross-referenced.
    if (res.status !== "resolved" && left() > 40_000) {
      const host = await Promise.resolve(siteOf(role)).catch(() => null);
      if (host) {
        const got = await findPublished(host, fetchText, { max: 3, budgetMs: Math.min(20_000, left() - 15_000) });
        if (got.read) counts.sitesRead++;
        const crossed = crossReference(got.addresses, places.filter((p) => (p.sources ?? []).includes("overture")).map((p) => ({ ...p })), { siteCurrent: got.read > 0 });
        places = dedupe([...places.filter((p) => p.verified), ...crossed.map((c) => ({ ...c, source: (c.sources ?? []).includes("employer_site") ? "employer_site" : "business_record" })), ...places.filter((p) => !p.verified)]);
        res = resolveResearched(role, places, { now });
      }
    }
    // asr/exe (employerfind.mjs): still open: the public record's own website, the employer's address pages and a
    // chain's store locator, each address proven on an official page of the role's own town.
    let looked = res.status === "resolved";
    let d = null;
    if (res.status !== "resolved" && left() > 20_000) {
      looked = true;
      d = await discover(role, { fetchText, nominatim, siteOf, until: until - 8_000, now });
      counts.pagesRead += d.counts.pagesRead; counts.osmFound += d.counts.osmFound; counts.locatorRead += d.counts.locator;
      if (d.counts.sites) counts.sitesRead += d.counts.sites;
      const proven = d.places.filter((p) => p.verified);
      counts.discovered += proven.length;
      places = onePerPlace(withoutEchoes(dedupe([...proven, ...places, ...d.places.filter((p) => !p.verified)])));
      res = resolveResearched(role, places, { now });
    }
    // asr/exe6 (rehearsal 47054285958: "ambiguous-3"): every candidate in the town one address (a school, its church and
    // its parish office at one street address) is that address, proven on a page; two addresses stay the person's.
    if (res.status !== "resolved") {
      const one = oneAddressInTown(role, places);
      if (one) { res = one; counts.oneAddress = (counts.oneAddress ?? 0) + 1; }
    }
    // The shared cache: what was read for this employer, once its pages were tried (so a place is never cached unverified before its page was asked).
    const isNew = (p) => !cache.some((c) => c.employer_key === role.key && streetKey(c.street) === streetKey(p.street) && String(c.city).toLowerCase() === p.city.toLowerCase() && c.region === p.state);
    const add = places.filter((p) => isNew(p) && (p.sources ?? []).some((x) => x === "employer_site" || x === "overture")).flatMap((p) => {
      const sources = [...new Set(p.sources)].filter((x) => x === "employer_site" || x === "overture");
      return cacheRows(role.key, [{ ...p, sources, verified: !!p.verified && sources.includes("employer_site") }], { siteHost: hostOf(p.evidence?.url ?? p.page ?? ""), overtureIds: ids });
    });
    if (add.length) {
      await db("employer_places?on_conflict=employer_key,street,city,region", { method: "POST", headers: { Prefer: "resolution=ignore-duplicates,return=minimal" }, body: JSON.stringify(add) }).then(() => { counts.cacheAdded += add.length; cache.push(...add); }).catch(() => {});
    }
    // 4. The person's own row.
    const next = rowFor(role, res.status === "resolved" ? res : { ...res, reason: `researched ${now.toISOString().slice(0, 10)}${looked ? ` ${RESEARCH_MARK}` : ""}: ${res.reason}`.slice(0, 200) }, { now });
    if (!row) {
      await db("employer_addresses?on_conflict=user_id,employer_key,branch_key", { method: "POST", headers: { Prefer: "resolution=ignore-duplicates,return=minimal" }, body: JSON.stringify(next) }).catch(() => {});
    } else {
      // Only while it is still "asked": a row the person confirmed or declined since is never written over.
      const { employer_key: _k, employer: _e, branch_key: _b, ...change } = next;
      await db(`employer_addresses?employer_key=eq.${encodeURIComponent(row.employer_key)}&branch_key=eq.${encodeURIComponent(row.branch_key ?? "")}&status=eq.asked`, { method: "PATCH", headers: { Prefer: "return=minimal" }, body: JSON.stringify({ ...change, updated_at: now.toISOString() }) }).catch(() => {});
    }
    counts[res.status === "resolved" ? "resolved" : "asked"]++;
    // asr/exe4 (rehearsal 47040530190: a branch proven and the role still asked): each role's outcome as a code, counts
    // only (employerfind.mjs whyAsked), and the discovery's own reads where it ran.
    {
      const why = whyAsked(role, d, res, places);
      counts.why = { ...(counts.why ?? {}), [why]: (counts.why?.[why] ?? 0) + 1 };
      // An ambiguous role's candidates by shape: readings, distinct addresses, house numbers, roads, proven (counts only).
      if (why.startsWith("ambiguous")) counts.ambiguous = [...(counts.ambiguous ?? []), ambiguityShape(role, places)];
      if (d) for (const [k, v] of Object.entries(d.counts.refused ?? {})) counts.refusedPages = { ...(counts.refusedPages ?? {}), [k]: (counts.refusedPages?.[k] ?? 0) + v };
      if (d) { counts.parsed = (counts.parsed ?? 0) + d.counts.parsed; counts.inTown = (counts.inTown ?? 0) + d.counts.inTown; counts.nameNotBeside = (counts.nameNotBeside ?? 0) + d.counts.nameNotBeside; }
    }
  }
  return { counts, note };
}

const hostOf = (url) => { try { return new URL(url).hostname.slice(0, 120); } catch { return null; } };

if (process.env.EMPLOYERPREP_IMPORT_ONLY !== "1") {
  const SUPABASE_URL = process.env.SUPABASE_URL;
  const ANON_KEY = process.env.SUPABASE_ANON_KEY;
  const ACT_AS = process.env.AP_ACT_AS ? { "x-act-as": process.env.AP_ACT_AS } : {};
  if (!SUPABASE_URL || !ANON_KEY || !hasLogin()) { console.error("Missing sign-in settings."); process.exit(1); }
  const sign = await fetch(`${SUPABASE_URL}/auth/v1/token?grant_type=password`, { method: "POST", headers: { apikey: ANON_KEY, ...ACT_AS, "Content-Type": "application/json" }, body: signInBody() });
  if (!sign.ok) { console.log(`employer history: not signed in (${sign.status}); nothing done`); process.exit(0); }
  const ACCESS = (await sign.json()).access_token;
  const db = async (path, init = {}) => {
    const res = await fetch(`${SUPABASE_URL}/rest/v1/${path}`, { ...init, headers: { apikey: ANON_KEY, ...ACT_AS, Authorization: `Bearer ${ACCESS}`, "Content-Type": "application/json", ...(init.headers || {}) } });
    if (!res.ok) throw new Error(`DB ${res.status}: ${(await res.text()).slice(0, 120)}`);
    const t = await res.text();
    return t ? JSON.parse(t) : null;
  };
  // A page read once and politely: its robots.txt kept to, bounded in time and size; the address it ended at is kept
  // (a closed store's page sent on to the home page is not that store's page).
  const robots = new Map();
  const fetchText = async (url) => {
    // asr/life3: an address from a record or a page is fetched only where it names a public site; every redirect is checked too.
    if (!publicAddress(url)) return { status: 0, text: "" };
    const host = new URL(url).hostname;
    if (!robots.has(host)) {
      const r = await fetchPublic(`https://${host}/robots.txt`, { signal: AbortSignal.timeout(5000) }).catch(() => null);
      robots.set(host, r && r.ok ? parseRobots(await r.text().catch(() => "")) : null);
    }
    if (robots.get(host) && !robotsAllow(robots.get(host), url)) return { status: 403, text: "" };
    let res;
    // A host that no longer exists is gone for certain; a timeout or a refusal says nothing.
    try { res = await fetchPublic(url, { headers: { "User-Agent": "Mozilla/5.0 (compatible; ApplyNow employer-address lookup)", Accept: "text/html" }, signal: AbortSignal.timeout(8000) }); } catch (e) { return { status: 0, text: "", gone: /ENOTFOUND|EAI_NONAME/.test(String(e?.cause?.code ?? e?.code ?? "")) }; }
    if (!res) return { status: 0, text: "" };
    return { status: res.status, url: res.finalUrl, text: res.status === 200 ? (await res.text()).slice(0, 1_500_000) : "" };
  };
  // The employer's own site, from the catalogue (never a hiring system's host).
  const siteOf = async (role) => {
    const name = String(role.employer).replace(/[%*,()"]/g, " ").trim();
    const rows = (await db(`company_candidates?select=name,resolved_url,careers_url&name=ilike.${encodeURIComponent(name)}&limit=5`).catch(() => [])) ?? [];
    for (const r of rows) {
      if (employerKey(r.name) !== role.key) continue;
      for (const u of [r.careers_url, r.resolved_url]) { if (u && !vendorHost(u)) { try { return new URL(u).hostname; } catch { /* none */ } } }
    }
    return null;
  };
  // The step this runs in is given eight minutes for everybody (apply.yml): each person's share of it, never more than 150 seconds.
  const budgetMs = Math.max(30, Math.min(150, Number(process.env.EMPLOYERPREP_SECONDS) || 100)) * 1000;
  // asr/exe (apply 47034309350: the step timed out after 8 minutes having printed nothing): said at the start, and
  // ended at its own share whatever is still waiting (each row is saved as it is settled, so nothing done is lost).
  console.log(`employer history: research started, ${Math.round(budgetMs / 1000)} s for this person`);
  setTimeout(() => { console.log("employer history: this person's share of the step is used; ended here (rows settled so far are saved)"); process.exit(0); }, budgetMs + 25_000).unref();
  const overture = async (want, seconds) => overturePlaces(want, { seconds: Math.min(seconds, Number(process.env.OVERTURE_SECONDS || 200)) });
  // OpenStreetMap Nominatim, by its usage policy: one request a second, an identifying agent, answers kept for the run.
  const nominatim = politeNominatim(async (url, headers) => {
    const r = await fetchPublic(url, { headers, signal: AbortSignal.timeout(8000) }).catch(() => null);
    return r && r.ok ? r.json().catch(() => null) : null;
  });
  const { counts, note } = await prepare({ db, fetchText, overture, siteOf, nominatim, budgetMs });
  console.log(`employer history: public records ${note}`);
  console.log(`employer history: ${JSON.stringify(counts)}`);
  process.exit(0);
}
