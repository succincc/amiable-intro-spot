/**
 * Workday postings whose location reads only "N Locations", placed from the
 * posting's own public record before anything else measures the queue.
 *
 * 30 Nov: 63 of 83 postings in the owner's queue waited as "no distance
 * measured yet": their location said "N Locations", and the radius filter
 * leaves a posting it cannot measure. measure.mjs already reads a posting's
 * own system, but with one budget for everything (the held, set-aside
 * postings took it: 572 deferred, verify 46512437119) and a short wait on a
 * "too many requests" (429) — Workday's jobs API refused 33 of 40 asks.
 *
 * This reads, for those postings only, queued first and best-rated first:
 * the public "cxs" record of each posting (placing.mjs workdayDetailUrl),
 * one host at a time, a few seconds apart, waiting out every 429 as the host
 * asks (Retry-After, or a doubling wait), slowing that host further after
 * each refusal and leaving it for the next run after a few in a row. What a
 * record says is kept for the run (and in a file only where WDPLACES_CACHE
 * names one), and its places are written back as the posting's location, so
 * a posting read once is never asked again.
 * Budgeted: WDPLACES_MAX_READS reads and WDPLACES_BUDGET_MS per run.
 *
 * Then the person's geography exactly as today: the places the posting
 * names, the nearest of them measured from home (as measure.mjs does: "a
 * posting open in several places is as close as its nearest one"), the
 * person's radius and same-state rule read and never changed. What it
 * writes is what measure.mjs would write: the posting's own places as its
 * location, and the distance. The applier's claim then decides by the
 * radius of the day, so nothing is applied to before the radius passes;
 * one beyond it is left by the claim as "beyond the radius". A posting whose
 * record names only places abroad, or none this machine can place, gets its
 * places written as its location and nothing else (measure.mjs judges it
 * next, as it does every other). Nothing is opened,
 * signed in to or sent; nothing leaves but the request for the posting.
 *
 *   node forusers.mjs wdplaces.mjs        (APPLY=true writes; otherwise counts only)
 */
import { login } from "./enginecreds.mjs";
import { guardLogs } from "./quiet.mjs";
import { readLocation, nearest } from "./geo.mjs";
import { workdayDetailUrl, workdayPlaces, betterLocation, vague, namesFewer } from "./placing.mjs";
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
guardLogs();

const env = process.env;

/** A posting this stage is for: not remote, not measured, its location a count of places, a Workday address. Pure. */
export function needsResolving(job) {
  if (!job || job.remote === true || job.distance_miles != null) return false;
  if (!vague(job.location)) return false;
  return !!detailUrlOf(job);
}
export function detailUrlOf(job) {
  return workdayDetailUrl(job?.url) ?? workdayDetailUrl(job?.apply_url) ?? null;
}

const STATUS_ORDER = { queued: 0, review: 1, new: 2 };
/** The order the budget is spent in: queued first, then best-rated, then oldest id. Pure. */
export function resolutionOrder(jobs) {
  return [...jobs].filter(needsResolving).sort((a, b) =>
    (STATUS_ORDER[a.status] ?? 9) - (STATUS_ORDER[b.status] ?? 9)
    || (Number(b.score ?? -1) - Number(a.score ?? -1))
    || String(a.id).localeCompare(String(b.id)));
}

/** Retry-After as milliseconds (seconds or an HTTP date), or null. Pure. */
export function retryAfterMs(h, now = Date.now()) {
  if (h == null || h === "") return null;
  const s = Number(h);
  if (Number.isFinite(s) && s >= 0) return s * 1000;
  const t = Date.parse(String(h));
  return Number.isFinite(t) ? Math.max(0, t - now) : null;
}

/** How long to wait before asking again after this answer, or null not to ask again. Pure. */
export function backoffMs(status, retryAfter, attempt, { tries = 4, baseMs = 4000, capMs = 45_000, now = Date.now() } = {}) {
  if (status !== 429 && status !== 503) return null;
  if (attempt + 1 >= tries) return null;
  const asked = retryAfterMs(retryAfter, now);
  return Math.min(capMs, asked != null && asked > 0 ? asked : baseMs * 2 ** attempt);
}

/**
 * A paced reader of public JSON, one host at a time. fetchFn(url, init) is
 * fetch's shape; sleep and now are injectable for tests.
 * read(url) -> { status: "ok", json } | { status: "refused" } (429 after every wait)
 *            | { status: "failed", code } | { status: "deferred" } (budget spent or host left for the next run)
 */
export function pacedReader({ fetchFn = fetch, sleep = (ms) => new Promise((r) => setTimeout(r, ms)), now = () => Date.now(),
  gapMs = 3000, maxReads = 120, budgetMs = 6 * 60_000, coolAfter = 3, tries = 4, baseMs = 4000, capMs = 45_000 } = {}) {
  const stats = { reads: 0, ok: 0, refused: 0, waited: 0, waitedMs: 0, failed: 0, deferred: 0, cooled: 0 };
  const hosts = new Map(); // host -> { last, gap, refusedInRow, cold }
  const started = now();
  const left = () => stats.reads < maxReads && now() - started < budgetMs;
  async function read(url) {
    let host;
    try { host = new URL(url).host; } catch { stats.failed++; return { status: "failed", code: "address" }; }
    const h = hosts.get(host) ?? { last: 0, gap: gapMs, refusedInRow: 0, cold: false };
    hosts.set(host, h);
    if (h.cold || !left()) { stats.deferred++; return { status: "deferred" }; }
    stats.reads++;
    for (let attempt = 0; ; attempt++) {
      const wait = h.last + h.gap - now();
      if (wait > 0) await sleep(wait);
      h.last = now();
      let res;
      try {
        res = await fetchFn(url, { headers: { Accept: "application/json" }, signal: AbortSignal.timeout(15_000) });
      } catch {
        stats.failed++;
        return { status: "failed", code: "network" };
      }
      if (res.status === 429 || res.status === 503) {
        const back = backoffMs(res.status, res.headers?.get?.("retry-after"), attempt, { tries, baseMs, capMs, now: now() });
        // Each refusal slows this host for the rest of the run.
        h.gap = Math.min(capMs, h.gap * 2);
        if (back != null && now() - started + back < budgetMs) {
          stats.waited++;
          stats.waitedMs += back;
          await sleep(back);
          continue;
        }
        stats.refused++;
        h.refusedInRow++;
        if (h.refusedInRow >= coolAfter) { h.cold = true; stats.cooled++; }
        return { status: "refused" };
      }
      h.refusedInRow = 0;
      // An answer: the host is eased back towards the ordinary gap.
      h.gap = Math.max(gapMs, Math.round(h.gap / 2));
      if (!res.ok) { stats.failed++; return { status: "failed", code: res.status }; }
      try {
        const json = JSON.parse((await res.text()).slice(0, 3_000_000));
        stats.ok++;
        return { status: "ok", json };
      } catch {
        stats.failed++;
        return { status: "failed", code: "json" };
      }
    }
  }
  return { read, stats, hosts };
}

/** A small file cache of what each posting's record said: kept three days. */
export function placeCache(file, { ttlMs = 3 * 86_400_000, now = () => Date.now() } = {}) {
  let data = {};
  try { if (file && fs.existsSync(file)) data = JSON.parse(fs.readFileSync(file, "utf8")) ?? {}; } catch { data = {}; }
  for (const [k, v] of Object.entries(data)) if (!v || now() - Number(v.at ?? 0) > ttlMs) delete data[k];
  return {
    get: (k) => data[k] ?? null,
    set: (k, v) => { data[k] = { ...v, at: now() }; },
    save: () => {
      if (!file) return;
      try { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, JSON.stringify(data)); } catch { /* a cache only */ }
    },
    size: () => Object.keys(data).length,
  };
}

const STATE_CODES = new Set("AL AK AZ AR CA CO CT DE FL GA HI ID IL IN IA KS KY LA ME MD MA MI MN MS MO MT NE NV NH NJ NM NY NC ND OH OK OR PA RI SC SD TN TX UT VT VA WA WV WI WY DC PR".split(" "));
/** A place by its shape only (a = a word, 9 = a number, ST = a state code): never a name. Pure. */
export function shapeOfPlace(s) {
  return String(s ?? "").slice(0, 60).replace(/[A-Za-z][A-Za-z.'&]*/g, (w) => (STATE_CODES.has(w) ? "ST" : "a")).replace(/\d+/g, "9").replace(/\s+/g, " ").trim();
}
const stateOfName = (n) => (String(n ?? "").match(/,\s*([A-Z]{2})$/) ?? [])[1] ?? null;
const milesBetween = (a, b, c, d) => {
  const R = 3958.8, r = Math.PI / 180;
  const x = Math.sin(((c - a) * r) / 2) ** 2 + Math.cos(a * r) * Math.cos(c * r) * Math.sin(((d - b) * r) / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(x));
};

/**
 * The person's geography, exactly as measure.mjs applies it, on the places
 * the posting's record names. got = workdayPlaces(json). Pure.
 * -> { verdict: "within"|"beyond"|"other_state"|"abroad"|"unplaced", location, best }
 */
export function judge(job, got, home, { radius, sameState = false, homeState = null }) {
  // The record's own places, where this machine reads them better than the
  // field; and where it reads none of them, still written in place of a mere
  // count ("3 Locations"), so measure.mjs's geocoder can try each as written.
  const location = betterLocation(job.location, got)
    ?? (vague(job.location) && got?.places?.length ? got.places.slice(0, 8).join("; ") : null);
  if (!location) return { verdict: "unplaced", location: null, best: null };
  const read = readLocation(location, { title: job.title });
  const best = nearest(read, home);
  if (!best) return { verdict: read.onlyAbroad ? "abroad" : "unplaced", location, best: null };
  const p = read.places.reduce((a, b) => (milesBetween(home.lat, home.lon, b.lat, b.lon) < milesBetween(home.lat, home.lon, a.lat, a.lon) ? b : a));
  const state = stateOfName(p?.name);
  // As measure.mjs: with the same-state rule on, a nearest place in another state is not measured.
  if (sameState && homeState && state && state !== homeState) return { verdict: "other_state", location, best };
  // Far by the places named, with others not named ("+2 more"): not the whole answer; the location only.
  if (best.miles > radius && namesFewer(location)) return { verdict: "unplaced", location, best: null };
  return { verdict: best.miles <= radius ? "within" : "beyond", location, best };
}

/** One pass over a person's postings. db(path, init) is the person's own REST access. */
export async function resolvePass({ jobs, home, cfg, homeState, reader, cache, write = null }) {
  const radius = Number(cfg?.radius_miles ?? 0);
  const sameState = cfg?.same_state_only === true;
  const todo = resolutionOrder(jobs);
  const out = { candidates: todo.length, byStatus: {}, cached: 0, read: 0, refused: 0, failed: 0, deferred: 0, within: 0, beyond: 0, other_state: 0, abroad: 0, unplaced: 0, written: 0, withinQueued: 0 };
  for (const job of todo) {
    out.byStatus[job.status] = (out.byStatus[job.status] ?? 0) + 1;
    const url = detailUrlOf(job);
    let got = cache?.get(url)?.got ?? null;
    if (got) out.cached++;
    else {
      const r = await reader.read(url);
      if (r.status === "refused") { out.refused++; continue; }
      if (r.status === "deferred") { out.deferred++; continue; }
      if (r.status === "failed") { out.failed++; continue; }
      out.read++;
      got = workdayPlaces(r.json);
      cache?.set(url, { got });
    }
    const v = judge(job, got, home, { radius, sameState, homeState });
    out[v.verdict]++;
    if (v.verdict === "unplaced") {
      out.unplacedShapes ??= {};
      const shape = got?.places?.length ? shapeOfPlace(got.places[0]) : "(no place in the record)";
      out.unplacedShapes[shape] = (out.unplacedShapes[shape] ?? 0) + 1;
    }
    if (v.verdict === "within" && job.status === "queued") out.withinQueued++;
    if (!write) continue;
    if (v.verdict === "within" || v.verdict === "beyond") {
      if (await write(job, { location: v.location.slice(0, 300), lat: v.best.lat, lon: v.best.lon, distance_miles: v.best.miles })) out.written++;
    } else if (v.location && (v.verdict === "abroad" || v.verdict === "unplaced" || v.verdict === "other_state")) {
      // The posting's own places, written as its location: measure.mjs reads them next.
      if (await write(job, { location: v.location.slice(0, 300) })) out.written++;
    }
  }
  return out;
}

// ---------------------------------------------------------------------------
const isMain = (() => { try { return import.meta.url === pathToFileURL(path.resolve(process.argv[1] ?? "")).href; } catch { return false; } })();
if (isMain && env.WDPLACES_IMPORT_ONLY !== "1") {
  const { SUPABASE_URL, SUPABASE_ANON_KEY: ANON } = env;
  const { email: EMAIL, password: PASSWORD } = login(env);
  const APPLY = env.APPLY === "true";
  if (!SUPABASE_URL || !ANON || !EMAIL || !PASSWORD) { console.error("Missing SUPABASE_URL, SUPABASE_ANON_KEY, APPLYPILOT_EMAIL or APPLYPILOT_PASSWORD."); process.exit(1); }
  const ACT_AS = env.AP_ACT_AS ? { "x-act-as": env.AP_ACT_AS } : {};
  let access = "";
  {
    const res = await fetch(`${SUPABASE_URL}/auth/v1/token?grant_type=password`, { method: "POST", headers: { apikey: ANON, ...ACT_AS, "Content-Type": "application/json" }, body: JSON.stringify({ email: EMAIL, password: PASSWORD }) });
    if (!res.ok) { console.error(`Sign-in failed ${res.status}`); process.exit(1); }
    access = (await res.json()).access_token;
  }
  const db = async (p, init = {}) => {
    const res = await fetch(`${SUPABASE_URL}/rest/v1/${p}`, { ...init, headers: { apikey: ANON, ...ACT_AS, Authorization: `Bearer ${access}`, "Content-Type": "application/json", ...(init.headers || {}) } });
    if (!res.ok) throw new Error(`DB ${res.status}`);
    const t = await res.text();
    return t ? JSON.parse(t) : null;
  };
  const [profile] = (await db("profile?id=eq.1&select=home_lat,home_lon,state")) ?? [];
  const [cfg] = (await db("search_config?id=eq.1&select=radius_miles,same_state_only")) ?? [];
  const home = profile?.home_lat != null && profile?.home_lon != null ? { lat: profile.home_lat, lon: profile.home_lon } : null;
  if (!home || !(Number(cfg?.radius_miles) > 0)) { console.log(`location resolution: nothing to measure against (home ${home ? "known" : "unknown"}).`); process.exit(0); }
  const homeState = readLocation(String(profile?.state ?? "")).states[0] ?? (String(profile?.state ?? "").trim().toUpperCase() || null);
  const jobs = [];
  for (let from = 0; from < 5000; from += 1000) {
    const rows = (await db(`jobs?status=in.(queued,review,new)&distance_miles=is.null&remote=not.is.true&select=id,status,score,location,remote,title,url,apply_url,distance_miles&order=id.asc&offset=${from}&limit=1000`).catch(() => null)) ?? [];
    jobs.push(...rows);
    if (rows.length < 1000) break;
  }
  const reader = pacedReader({ gapMs: Number(env.WDPLACES_GAP_MS ?? 3000), maxReads: Number(env.WDPLACES_MAX_READS ?? 120), budgetMs: Number(env.WDPLACES_BUDGET_MS ?? 6 * 60_000) });
  // Kept between runs by the posting itself: its places are written back as its
  // location, so it is never asked again. A file cache only where asked for
  // (WDPLACES_CACHE), never on a runner of this public repository.
  const cache = placeCache(env.WDPLACES_CACHE || null);
  const write = APPLY
    ? async (job, patch) => {
      // Only while it is still waiting and still unmeasured: nothing claimed, pressed or held is touched.
      const r = await db(`jobs?id=eq.${job.id}&status=in.(queued,review,new)&distance_miles=is.null&submitted_at=is.null`, { method: "PATCH", headers: { Prefer: "return=representation" }, body: JSON.stringify(patch) }).catch(() => null);
      return Array.isArray(r) && r.length > 0;
    }
    : null;
  const out = await resolvePass({ jobs, home, cfg, homeState, reader, cache, write });
  cache.save();
  console.log(`location resolution (Workday postings whose location is a count of places; ${APPLY ? "writing" : "counts only, nothing written"}): candidates ${out.candidates} ${JSON.stringify(out.byStatus)}; from the cache ${out.cached}; read ${out.read}; refused after every wait (429) ${out.refused}; failed ${out.failed}; left for the next run ${out.deferred}`);
  console.log(`  placed by the person's radius and rules: within ${out.within} (of them queued ${out.withinQueued}), beyond ${out.beyond}, nearest in another state under the same-state rule ${out.other_state}, abroad only ${out.abroad}, still not placed ${out.unplaced}; written ${out.written}`);
  if (out.unplacedShapes) console.log(`  read but not placed here, by the shape of the record's first place (a = a word, 9 = a number, ST = a state code): ${JSON.stringify(Object.entries(out.unplacedShapes).sort((a, b) => b[1] - a[1]).slice(0, 12))}`);
  console.log(`  pacing: reads ${reader.stats.reads}, "too many requests" waited out ${reader.stats.waited} (${Math.round(reader.stats.waitedMs / 1000)} s), refused ${reader.stats.refused}, hosts left for the next run ${reader.stats.cooled}`);
}
