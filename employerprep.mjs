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

import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { guardLogs } from "./quiet.mjs";
import { rolesFrom, loadStored, findPublished, crossReference, resolveVerified, rowFor, employerKey, branchKey, missingTable, placesFromCache } from "./employerhistory.mjs";
export { placesFromCache };
import { vendorHost } from "./outbound.mjs";
import { parseRobots, allowed as robotsAllow } from "./robots.mjs";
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
  const r = run("python3", ["-I", join(HERE, "employerplaces.py")], { input: JSON.stringify(want), encoding: "utf8", timeout: (seconds + 60) * 1000, env: { ...process.env, OVERTURE_SECONDS: String(seconds) } });
  try {
    const j = JSON.parse(String(r.stdout ?? ""));
    return { places: j.places ?? {}, note: j.error ?? `release ${j.release ?? "?"}` };
  } catch {
    return { places: {}, note: `not read (${r.error?.code ?? `exit ${r.status}`})` };
  }
}

if (process.env.EMPLOYERPREP_IMPORT_ONLY !== "1") {
  const SUPABASE_URL = process.env.SUPABASE_URL;
  const ANON_KEY = process.env.SUPABASE_ANON_KEY;
  const ACT_AS = process.env.AP_ACT_AS ? { "x-act-as": process.env.AP_ACT_AS } : {};
  if (!SUPABASE_URL || !ANON_KEY || !process.env.APPLYPILOT_EMAIL || !process.env.APPLYPILOT_PASSWORD) { console.error("Missing sign-in settings."); process.exit(1); }
  const sign = await fetch(`${SUPABASE_URL}/auth/v1/token?grant_type=password`, { method: "POST", headers: { apikey: ANON_KEY, ...ACT_AS, "Content-Type": "application/json" }, body: JSON.stringify({ email: process.env.APPLYPILOT_EMAIL, password: process.env.APPLYPILOT_PASSWORD }) });
  if (!sign.ok) { console.log(`employer history: not signed in (${sign.status}); nothing done`); process.exit(0); }
  const ACCESS = (await sign.json()).access_token;
  const db = async (path, init = {}) => {
    const res = await fetch(`${SUPABASE_URL}/rest/v1/${path}`, { ...init, headers: { apikey: ANON_KEY, ...ACT_AS, Authorization: `Bearer ${ACCESS}`, "Content-Type": "application/json", ...(init.headers || {}) } });
    if (!res.ok) throw new Error(`DB ${res.status}: ${(await res.text()).slice(0, 120)}`);
    const t = await res.text();
    return t ? JSON.parse(t) : null;
  };
  const stored = await loadStored(db).catch(() => null);
  if (stored === null) { console.log("employer history: the private address tables are not there yet; nothing done"); process.exit(0); }
  const roleRows = (await db("experience?select=company,title,location,start_date,end_date,details&limit=40").catch(() => [])) ?? [];
  const roles = rolesFrom(roleRows, []);
  const have = new Set(stored.map((r) => `${r.employer_key}#${r.branch_key ?? ""}`));
  const todo = roles.filter((r) => !have.has(`${r.key}#${branchKey(r.city, r.state)}`) && !have.has(`${r.key}#`));
  const counts = { roles: roles.length, todo: todo.length, cached: 0, sitesRead: 0, overtureFound: 0, cacheAdded: 0, resolved: 0, asked: 0 };
  const keys = [...new Set(todo.map((r) => r.key))].slice(0, 12);
  let cache = [];
  try {
    cache = keys.length ? ((await db(`employer_places?employer_key=in.(${keys.map((k) => `"${k.replace(/"/g, "")}"`).join(",")})&select=*&limit=500`)) ?? []) : [];
  } catch (e) {
    if (missingTable(e)) { console.log("employer history: the shared place cache is not there yet; nothing done"); process.exit(0); }
  }
  const cachedKeys = new Set(cache.map((r) => r.employer_key));
  counts.cached = cachedKeys.size;
  const fresh = keys.filter((k) => !cachedKeys.has(k));
  // The employer's own site, from the catalogue (never a hiring system's host).
  const robots = new Map();
  const fetchText = async (url) => {
    const host = new URL(url).hostname;
    if (!robots.has(host)) {
      const r = await fetch(`https://${host}/robots.txt`, { signal: AbortSignal.timeout(5000) }).catch(() => null);
      robots.set(host, r && r.ok ? parseRobots(await r.text().catch(() => "")) : null);
    }
    if (robots.get(host) && !robotsAllow(robots.get(host), url)) return { status: 0, text: "" };
    const res = await fetch(url, { headers: { "User-Agent": "Mozilla/5.0 (compatible; ApplyNow employer-address lookup)", Accept: "text/html" }, redirect: "follow", signal: AbortSignal.timeout(8000) });
    return { status: res.status, text: res.status === 200 ? (await res.text()).slice(0, 1_500_000) : "" };
  };
  const site = new Map();
  for (const k of fresh) {
    const role = todo.find((r) => r.key === k);
    const name = String(role.employer).replace(/[%*,()"]/g, " ").trim();
    const rows = (await db(`company_candidates?select=name,resolved_url,careers_url&name=ilike.${encodeURIComponent(name)}&limit=5`).catch(() => [])) ?? [];
    let host = null;
    for (const r of rows) {
      if (employerKey(r.name) !== k) continue;
      for (const u of [r.careers_url, r.resolved_url]) { if (u && !vendorHost(u)) { try { host = new URL(u).hostname; } catch { /* none */ } } if (host) break; }
      if (host) break;
    }
    const got = host ? await findPublished(host, fetchText) : { read: 0, addresses: [] };
    if (got.read) counts.sitesRead++;
    site.set(k, { host, addresses: got.addresses, current: got.read > 0 });
  }
  const ov = overturePlaces(fresh.map((k) => ({ key: k, name: todo.find((r) => r.key === k).employer, states: [...new Set(todo.filter((r) => r.key === k && r.state).map((r) => r.state))] })), { seconds: Number(process.env.OVERTURE_SECONDS || 200) });
  console.log(`employer history: Overture ${ov.note}`);
  for (const k of fresh) {
    const s = site.get(k);
    const o = (ov.places[k] ?? []).map((p) => ({ ...p, source: "business_record" }));
    if (o.length) counts.overtureFound++;
    const places = crossReference(s.addresses, o, { siteCurrent: s.current });
    const rows = cacheRows(k, places, { siteHost: s.host, overtureIds: new Map(o.map((p) => [`${p.street}|${p.city}`, p.overture_id])) });
    if (rows.length) {
      await db("employer_places?on_conflict=employer_key,street,city,region", { method: "POST", headers: { Prefer: "resolution=ignore-duplicates,return=minimal" }, body: JSON.stringify(rows) }).then(() => { counts.cacheAdded += rows.length; }).catch(() => {});
    }
    cache.push(...rows);
  }
  for (const role of todo) {
    const res = resolveVerified(role, placesFromCache(cache.filter((r) => r.employer_key === role.key)));
    const row = rowFor(role, res);
    await db("employer_addresses?on_conflict=user_id,employer_key,branch_key", { method: "POST", headers: { Prefer: "resolution=ignore-duplicates,return=minimal" }, body: JSON.stringify(row) }).catch(() => {});
    counts[res.status === "resolved" ? "resolved" : "asked"]++;
  }
  console.log(`employer history: ${JSON.stringify(counts)}`);
  process.exit(0);
}
