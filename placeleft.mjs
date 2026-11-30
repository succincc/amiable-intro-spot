/**
 * The postings set aside because their place could not be read, and what
 * this machine's reading of places makes of them now: counts only.
 *
 * "Place not read" is not "far". A posting whose location field the reader
 * could not place (a list of places, "Remote - US", a state alone, a county,
 * a placeholder such as "3 Locations") is held by measure.mjs and tried
 * again whenever the reading changes (its MAP_READING hashes geo.mjs and
 * placing.mjs). This says, from the person's own rows, how many are held,
 * how many of them were over the person's bar, and what the current reading
 * would do with each: in reach (back to be rated), placed and too far (now
 * said so), abroad, remote, a state alone, or still unread, by the shape of
 * the field (letters as "a", numbers as "9", a state code as "ST": never a
 * name, an employer or a place).
 *
 * Only the location field and the title are read, on this machine: no
 * posting's text, no geocoder, no posting's own system (measure.mjs does
 * those). The person's geography is used exactly as it stands: the radius,
 * the home, the remote switch are read and never changed.
 *
 * Report only. Nothing is written.
 *
 *   node forusers.mjs placeleft.mjs
 */
import { guardLogs } from "./quiet.mjs";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { readLocation, nearest, townAt, STATE_CODE } from "./geo.mjs";
import { allRows } from "./pages.mjs";
guardLogs();

const CODES = new Set(Object.values(STATE_CODE));

/** The reasons measure.mjs and the panel write for a place not read. */
export const PLACE_NOT_READ = /^(location could not be placed|location not placed yet|no usable location|no state given)/i;

/** A location by its shape only: letters, digits and where a state code sits. */
export function shapeOf(s) {
  return String(s ?? "(empty)")
    .replace(/\b[A-Z]{2}\b/g, (m) => (CODES.has(m) ? "§" : m))
    .replace(/[A-Za-z]+/g, "a")
    .replace(/\d+/g, "9")
    .replace(/§/g, "ST")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 48) || "(empty)";
}

/**
 * What the current reading makes of one held posting.
 * person { home: {lat, lon}, radius, remoteOk }
 * Answers one of: "in reach", "too far", "abroad", "remote", "a state alone", "still unread".
 */
export function judgeHeld(job, person) {
  const read = readLocation(job.location, { title: job.title, remote: job.remote });
  const here = nearest(read, person.home);
  if (here && (here.miles <= person.radius || !read.unread.length)) return { verdict: here.miles <= person.radius ? "in reach" : "too far", miles: here.miles };
  if (read.onlyAbroad) return { verdict: "abroad" };
  if (job.remote === true || read.mode === "remote") return { verdict: "remote" };
  if (read.states.length && !read.unread.length) return { verdict: "a state alone", states: read.states };
  return { verdict: "still unread" };
}

const AROUND = /\b(greater|metro(politan)?|area|region|downtown|hq|headquarters|office|campus|site|plant|store|branch|location|facility|center|centre|warehouse|distribution|corporate|regional|hybrid|remote|on-?site|onsite)\b/gi;

/**
 * For a field still unread: whether its words, without numbers and the
 * words around a place, are a town's name, and in how many states: none
 * (not a town), one, or several (the person's among them or not). Which
 * state is meant is never chosen here.
 */
export function townSense(location, state = null) {
  const words = String(location ?? "").replace(/\([^)]*\)/g, " ").replace(/[#\d]+/g, " ").replace(AROUND, " ").replace(/[^A-Za-z .'’-]/g, " ").replace(/\s+/g, " ").trim().replace(/^[-. ]+|[-. ]+$/g, "");
  if (words.length < 3) return "names no town";
  const states = [...new Set(Object.values(STATE_CODE))].filter((st) => townAt(words, st));
  if (!states.length) return "names no town";
  if (states.length === 1) return states[0] === state ? "a town in one state, the person's" : "a town in one state, another";
  return state && states.includes(state) ? "a town in several states, the person's among them" : "a town in several states, not the person's";
}

/** The tally over a person's held rows. */
export function tallyHeld(rows, person, bar = null) {
  const out = { held: 0, over_bar: 0, by: {}, by_over_bar: {}, by_reason: {}, own_state_alone: 0, unread_sense: {}, unread_sense_over_bar: {}, shapes: {} };
  for (const j of rows ?? []) {
    if (!PLACE_NOT_READ.test(String(j.skip_reason ?? ""))) continue;
    out.held++;
    const over = bar !== null && j.score !== null && j.score !== undefined && Number(j.score) >= Number(bar);
    if (over) out.over_bar++;
    const v = judgeHeld(j, person);
    out.by[v.verdict] = (out.by[v.verdict] ?? 0) + 1;
    if (over) out.by_over_bar[v.verdict] = (out.by_over_bar[v.verdict] ?? 0) + 1;
    const reason = String(j.skip_reason ?? "").match(PLACE_NOT_READ)?.[1]?.toLowerCase() ?? "other";
    const r = (out.by_reason[reason] ??= {});
    r[v.verdict] = (r[v.verdict] ?? 0) + 1;
    if (v.verdict === "still unread") {
      const sense = townSense(j.location, person.state);
      out.unread_sense[sense] = (out.unread_sense[sense] ?? 0) + 1;
      if (over) out.unread_sense_over_bar[sense] = (out.unread_sense_over_bar[sense] ?? 0) + 1;
    }
    if (v.verdict === "a state alone" && person.state && v.states.includes(person.state)) out.own_state_alone++;
    if (v.verdict === "still unread" || v.verdict === "a state alone") {
      const sh = shapeOf(j.location);
      out.shapes[sh] = (out.shapes[sh] ?? 0) + 1;
    }
  }
  return out;
}

async function report() {
  const SUPABASE_URL = process.env.SUPABASE_URL;
  const ANON_KEY = process.env.SUPABASE_ANON_KEY;
  const ACT_AS = process.env.AP_ACT_AS ? { "x-act-as": process.env.AP_ACT_AS } : {};
  const sign = await fetch(`${SUPABASE_URL}/auth/v1/token?grant_type=password`, {
    method: "POST",
    headers: { apikey: ANON_KEY, "Content-Type": "application/json" },
    body: JSON.stringify({ email: process.env.APPLYPILOT_EMAIL, password: process.env.APPLYPILOT_PASSWORD }),
  });
  if (!sign.ok) throw new Error(`Sign-in failed ${sign.status}`);
  const token = (await sign.json()).access_token;
  const db = async (path) => {
    const res = await fetch(`${SUPABASE_URL}/rest/v1/${path}`, { headers: { apikey: ANON_KEY, ...ACT_AS, Authorization: `Bearer ${token}` } });
    if (!res.ok) throw new Error(`DB ${res.status}`);
    return res.json();
  };
  const [prof] = (await db("profile?id=eq.1&select=home_lat,home_lon,state").catch(() => [])) ?? [];
  const [cfg] = (await db("search_config?id=eq.1&select=radius_miles,auto_apply_score,include_remote").catch(() => [])) ?? [];
  const lat = Number(prof?.home_lat), lon = Number(prof?.home_lon);
  if (!Number.isFinite(lat) || !Number.isFinite(lon) || (!lat && !lon)) { console.log("place not read: home is not placed yet; nothing judged."); return; }
  const person = { home: { lat, lon }, radius: Number(cfg?.radius_miles) || 25, remoteOk: cfg?.include_remote !== false, state: readLocation(String(prof?.state ?? "")).states[0] ?? null };
  const bar = cfg?.auto_apply_score ?? null;
  const since = new Date(Date.now() - 30 * 86_400_000).toISOString();
  const reasons = "skip_reason.like.location%20could%20not%20be%20placed*,skip_reason.like.location%20not%20placed%20yet*,skip_reason.like.no%20usable%20location*,skip_reason.like.no%20state%20given*";
  const rows = await allRows(db, `jobs?status=eq.skipped&or=(${reasons})&found_at=gte.${encodeURIComponent(since)}&select=location,title,remote,score,skip_reason,ats`, 20000);
  const t = tallyHeld(rows, person, bar);
  const byReason = {};
  for (const r of rows) { const k = String(r.skip_reason ?? "").match(PLACE_NOT_READ)?.[1]?.toLowerCase() ?? "other"; byReason[k] = (byReason[k] ?? 0) + 1; }
  const byAts = {};
  for (const r of rows) { const k = r.ats ?? "none"; byAts[k] = (byAts[k] ?? 0) + 1; }
  console.log(`place not read, 30 days: ${t.held} posting(s) held; over the person's bar ${t.over_bar}; by reason ${JSON.stringify(byReason)}; by system ${JSON.stringify(Object.fromEntries(Object.entries(byAts).sort((a, b) => b[1] - a[1]).slice(0, 8)))}`);
  console.log(`  the current reading of the field alone (no text, no geocoder, the person's radius and home as they stand): ${JSON.stringify(t.by)}`);
  console.log(`  of those over the bar: ${JSON.stringify(t.by_over_bar)}; a state alone that is the person's own: ${t.own_state_alone}`);
  console.log(`  by reason on record: ${JSON.stringify(t.by_reason)}`);
  console.log(`  still unread, what its words are: ${JSON.stringify(t.unread_sense)}; of those over the bar ${JSON.stringify(t.unread_sense_over_bar)}`);
  const top = Object.entries(t.shapes).sort((a, b) => b[1] - a[1]).slice(0, 25);
  console.log(`  still unread or a state alone, by shape (a = a word, 9 = a number, ST = a state): ${JSON.stringify(top.map(([s, n]) => `${s} x${n}`))}`);
}

const startedHere = process.argv[1] ? pathToFileURL(resolve(process.argv[1])).href === import.meta.url : false;
if (startedHere && process.env.PLACELEFT_IMPORT_ONLY !== "1") report().catch((e) => { console.error(`place not read: ${String(e?.message ?? e).slice(0, 100)}`); process.exit(1); });
