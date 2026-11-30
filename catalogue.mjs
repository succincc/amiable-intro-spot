// The employer catalogue by hiring system, distance band and whether a
// reader runs for the employer, with the postings found in the window, the
// eligible among them and those ApplyNow sent: so the employers and systems
// near the person that nothing reads, or that are read and never sent to,
// can be seen.
//
//   node forusers.mjs catalogue.mjs        (CATALOGUE_DAYS, default 30)
//
// An employer is the catalogue's (companies: a board of theirs is read;
// company_candidates: a careers page waiting to be resolved, resolved, or
// not supported) or one a posting was found for in the window. Its system
// is the one most of its postings were found on, else the catalogue's.
// Its band is the nearest of its postings found in the window, against the
// person's radius (within, up to twice, up to 100 mi, beyond), "remote"
// where none is placed and one is open to remote work, "not placed", or
// "no posting in the window". Within twice the radius and remote count as
// within reach for the underserved line. A reader runs for it when a board of its
// is watched (companies, enabled), or its careers page on the shared list is
// resolved to a system a reader here reads (atsid.mjs names the reader:
// oracle.mjs, icims.mjs, successfactors.mjs, boards.mjs, sysread.mjs ...);
// otherwise its postings came only from a feed, a board or a sweep, or not
// at all.
//
// Reads only. Counts and system names only: never an employer, a title, an
// address or a source's own words.
import "./quiet.mjs";
process.env.PLATFORMS_IMPORT_ONLY = "1";

/** An employer's name as a key: case, punctuation and company suffixes set aside. */
export function employerKey(name) {
  return String(name ?? "")
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/&/g, " and ")
    .replace(/[^a-z0-9 ]+/g, " ")
    .replace(/\b(inc|incorporated|llc|l l c|ltd|limited|corp|corporation|co|company|plc|lp|llp|pc|pllc|the|group|holdings)\b/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/** The band of a distance in miles against the person's radius. */
export function bandOf(miles, radius = 25) {
  const r = Number(radius) > 0 ? Number(radius) : 25;
  if (miles == null || miles === "" || !Number.isFinite(Number(miles))) return "not placed";
  const m = Number(miles);
  if (m <= r) return `within ${r} mi`;
  if (m <= 2 * r) return `${r}-${2 * r} mi`;
  if (m <= Math.max(100, 2 * r)) return `${2 * r}-${Math.max(100, 2 * r)} mi`;
  return `beyond ${Math.max(100, 2 * r)} mi`;
}

/** The order bands are printed in, nearest first; 1 or less is within reach (up to twice the radius, or remote). */
export function bandRank(b, radius = 25) {
  const r = Number(radius) > 0 ? Number(radius) : 25;
  if (/^within /.test(b)) return 0;
  const m = String(b).match(/^(\d+)-\d+ mi$/);
  if (m) return Number(m[1]) === r ? 1 : 2;
  if (b === "remote") return 1;
  if (/^beyond /.test(b)) return 3;
  if (b === "not placed") return 4;
  return 5;
}

const PLACE_ASIDE = /not placed yet|could not be placed|no usable location|no state given|mi away|radius|outside the united states|^outside |residents of other states|employment type/i;

/** Eligible: at or above the person's bar and not set aside for distance, place or employment type. */
export function eligible(j, bar) {
  if (bar == null || j?.score == null || Number(j.score) < Number(bar)) return false;
  return !PLACE_ASIDE.test(String(j.skip_reason ?? ""));
}

/**
 * The catalogue, grouped. Pure.
 *
 * companies    [{ name, ats, enabled }]
 * candidates   [{ name, ats, status }]
 * jobs         [{ company, ats, remote, distance_miles, score, skip_reason, applied_at, apply_mode, attempts }]
 * readSystems  systems a reader here reads from a resolved careers page (atsid.mjs readers)
 * known        system names atsid.mjs knows, for a careers page's resolver note
 * isSent       (job) => whether ApplyNow sent it (reporting.mjs ours)
 *
 * Returns rows { system, band, reader, employers, found, eligible, tried, sent }
 * and per-candidate-status counts by band.
 */
export function catalogueRows({ companies = [], candidates = [], jobs = [], radius = 25, bar = null, readSystems = [], known = [], isSent = (j) => Boolean(j.applied_at) } = {}) {
  const emp = new Map();
  const get = (name) => {
    const k = employerKey(name);
    if (!k) return null;
    if (!emp.has(k)) emp.set(k, { watched: false, watchedAts: null, cand: null, candAts: null, jobs: [] });
    return emp.get(k);
  };
  for (const c of companies) {
    const e = get(c.name);
    if (!e) continue;
    if (c.enabled !== false) { e.watched = true; e.watchedAts = e.watchedAts ?? c.ats ?? null; }
    else e.watchedAts = e.watchedAts ?? c.ats ?? null;
  }
  for (const c of candidates) {
    const e = get(c.name);
    if (!e) continue;
    // A resolved one outranks one still waiting or failed for the same name.
    const rank = { ok: 0, pending: 1, failed: 2, skipped: 3 };
    if (e.cand == null || (rank[c.status] ?? 4) < (rank[e.cand] ?? 4)) { e.cand = c.status ?? "-"; e.candAts = namedSystem(c, known) ?? e.candAts; }
  }
  for (const j of jobs) { const e = get(j.company); if (e) e.jobs.push(j); }
  const reads = new Set(readSystems.map((s) => String(s).toLowerCase()));

  const rows = new Map();
  const cands = {};
  for (const e of emp.values()) {
    const counts = {};
    for (const j of e.jobs) { const a = j.ats || "none"; counts[a] = (counts[a] ?? 0) + 1; }
    const top = Object.entries(counts).sort((a, b) => b[1] - a[1])[0]?.[0];
    const system = top ?? e.watchedAts ?? e.candAts ?? "none";
    const miles = e.jobs.map((j) => j.distance_miles).filter((m) => m != null && Number.isFinite(Number(m))).map(Number);
    // Nearest placed posting; none placed but one open to remote work: "remote".
    const band = !e.jobs.length ? "no posting in the window" : !miles.length && e.jobs.some((j) => j.remote === true) ? "remote" : bandOf(miles.length ? Math.min(...miles) : null, radius);
    // A careers page on the shared list, resolved, on a system a reader here
    // reads (atsid.mjs: oracle.mjs, icims.mjs, boards.mjs, sysread.mjs ...).
    const reader = e.watched ? "board watched" : e.cand === "ok" && reads.has(system) ? "careers page read" : e.jobs.length ? "found elsewhere only" : "nothing reads it";
    const key = `${system}|${band}|${reader}`;
    if (!rows.has(key)) rows.set(key, { system, band, rank: bandRank(band, radius), reader, employers: 0, found: 0, eligible: 0, tried: 0, sent: 0 });
    const r = rows.get(key);
    r.employers++;
    r.found += e.jobs.length;
    r.eligible += e.jobs.filter((j) => eligible(j, bar)).length;
    r.tried += e.jobs.filter((j) => (j.attempts ?? 0) > 0 || (j.applied_at && isSent(j))).length;
    r.sent += e.jobs.filter((j) => j.applied_at && isSent(j)).length;
    if (e.cand != null && !e.watched) {
      const ck = `${e.cand}|${band}`;
      cands[ck] = (cands[ck] ?? 0) + 1;
    }
  }
  const list = [...rows.values()].sort((a, b) => a.system.localeCompare(b.system) || a.rank - b.rank || a.reader.localeCompare(b.reader));
  return { rows: list, candidates: cands };
}

/**
 * The hiring system a careers page on the shared list was resolved to by
 * its note ("runs on X at host"), where X is a system atsid.mjs names; else
 * its own ats; else null. Only a known system's name is ever returned.
 */
export function namedSystem(c, known = []) {
  const k = new Set(known.map((x) => String(x).toLowerCase()));
  const m = String(c?.note ?? "").toLowerCase().match(/runs on ([a-z0-9]+(?: \(enterprise\))?)/);
  if (m && k.has(m[1])) return m[1];
  if (m && k.has(m[1].split(" ")[0])) return m[1].split(" ")[0];
  return c?.ats ? String(c.ats).toLowerCase() : null;
}

/**
 * The underserved: systems whose employers within reach hold eligible
 * postings that were never sent, and systems with employers within reach
 * that no reader covers. Most eligible-unsent first.
 */
export function underserved(rows, top = 8) {
  const by = {};
  for (const r of rows) {
    if ((r.rank ?? bandRank(r.band)) > 1) continue;
    const s = (by[r.system] ??= { system: r.system, employers: 0, unread: 0, found: 0, eligible: 0, sent: 0 });
    s.employers += r.employers;
    if (r.reader === "found elsewhere only" || r.reader === "nothing reads it") s.unread += r.employers;
    s.found += r.found;
    s.eligible += r.eligible;
    s.sent += r.sent;
  }
  return Object.values(by)
    .map((s) => ({ ...s, waiting: Math.max(0, s.eligible - s.sent) }))
    .filter((s) => s.waiting > 0 || s.unread > 0)
    .sort((a, b) => b.waiting - a.waiting || b.unread - a.unread || a.system.localeCompare(b.system))
    .slice(0, top);
}

if (process.env.CATALOGUE_IMPORT_ONLY !== "1" && process.argv[1]?.endsWith("catalogue.mjs")) {
  const { ours } = await import("./reporting.mjs");
  const { CATALOGUE } = await import("./atsid.mjs");
  const READ_HERE = [...new Set([...CATALOGUE.filter((c) => c.reader).map((c) => c.name), ...(await import("./sysread.mjs")).READ_HERE])];
  const SUPABASE_URL = process.env.SUPABASE_URL;
  const ANON_KEY = process.env.SUPABASE_ANON_KEY;
  const ACT_AS = process.env.AP_ACT_AS ? { "x-act-as": process.env.AP_ACT_AS } : {};
  const DAYS = Number(process.env.CATALOGUE_DAYS || 30);
  const sign = await fetch(`${SUPABASE_URL}/auth/v1/token?grant_type=password`, {
    method: "POST",
    headers: { apikey: ANON_KEY, ...ACT_AS, "Content-Type": "application/json" },
    body: JSON.stringify({ email: process.env.APPLYPILOT_EMAIL, password: process.env.APPLYPILOT_PASSWORD }),
  });
  if (!sign.ok) throw new Error(`Sign-in failed ${sign.status}`);
  const headers = { apikey: ANON_KEY, ...ACT_AS, Authorization: `Bearer ${(await sign.json()).access_token}` };
  const all = async (path, cap = 60000) => {
    const out = [];
    for (let from = 0; from < cap; from += 1000) {
      const res = await fetch(`${SUPABASE_URL}/rest/v1/${path}${path.includes("?") ? "&" : "?"}offset=${from}&limit=1000`, { headers });
      if (!res.ok) { console.log(`catalogue: a read failed (${res.status}); counts below may be short`); break; }
      const page = await res.json();
      out.push(...page);
      if (page.length < 1000) break;
    }
    return out;
  };
  const since = new Date(Date.now() - DAYS * 86_400_000).toISOString();
  const [cfg] = await all("search_config?select=auto_apply_score,radius_miles", 1000);
  const bar = cfg?.auto_apply_score ?? null;
  const radius = Number(cfg?.radius_miles) > 0 ? Number(cfg.radius_miles) : 25;
  const companies = await all("companies?select=name,ats,enabled&order=id.asc");
  const candidates = await all("company_candidates?select=name,ats,status,note&order=id.asc");
  const jobs = await all(`jobs?found_at=gte.${encodeURIComponent(since)}&select=company,ats,remote,distance_miles,score,skip_reason,applied_at,apply_mode,attempts&order=id.asc`);
  const { rows, candidates: cands } = catalogueRows({ companies, candidates, jobs, radius, bar, readSystems: READ_HERE, known: CATALOGUE.map((c) => c.name), isSent: (j) => ours(j) });

  console.log(`catalogue, ${DAYS} days: employers ${rows.reduce((n, r) => n + r.employers, 0)} (boards watched ${companies.filter((c) => c.enabled !== false).length}, careers pages on the shared list ${candidates.length}); postings found ${jobs.length}; radius ${radius} mi; the person's bar ${bar ?? "not set"}`);
  console.log("  system | band | reader: employers, found, eligible, tried, sent");
  for (const r of rows) {
    if (!r.found && r.reader === "board watched" && r.band === "no posting in the window") continue;
    console.log(`  ${r.system} | ${r.band} | ${r.reader}: ${r.employers}, ${r.found}, ${r.eligible}, ${r.tried}, ${r.sent}`);
  }
  // Watched boards that found nothing in the window, one line per system.
  const idle = {};
  for (const r of rows) if (!r.found && r.reader === "board watched") idle[r.system] = (idle[r.system] ?? 0) + r.employers;
  console.log(`  boards watched with no posting found in the window, by system: ${JSON.stringify(idle)}`);
  console.log(`  careers pages on the shared list, not watched as a board, by state and band: ${JSON.stringify(Object.fromEntries(Object.entries(cands).sort((a, b) => b[1] - a[1])))}`);
  {
    // The shared list's careers pages by the system they were found to run
    // on (only a name atsid.mjs knows), by state, where no board of the
    // employer's is watched: the systems whose employers wait for a reader.
    const known = CATALOGUE.map((c) => c.name);
    const watchedKeys = new Set(companies.filter((c) => c.enabled !== false).map((c) => employerKey(c.name)));
    const named = {};
    for (const c of candidates) {
      if (watchedKeys.has(employerKey(c.name))) continue;
      const sys = namedSystem(c, known) ?? "not named";
      const k = `${sys}/${c.status ?? "-"}`;
      named[k] = (named[k] ?? 0) + 1;
    }
    console.log(`  careers pages on the shared list, not watched as a board, by the system they run on and state: ${JSON.stringify(Object.fromEntries(Object.entries(named).sort((a, b) => b[1] - a[1]).slice(0, 40)))}`);
  }
  const u = underserved(rows);
  console.log(`underserved within ${2 * radius} mi (eligible not sent; employers with no reader of their own): ${u.map((s) => `${s.system} ${s.waiting} waiting of ${s.eligible} eligible, ${s.sent} sent, ${s.unread} of ${s.employers} employer(s) unread`).join("; ") || "none"}`);
}
