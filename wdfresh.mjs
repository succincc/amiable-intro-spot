/**
 * The newest postings of every Workday employer, whatever their title.
 *
 * The sweep searches each employer by title, three titles a run, walking
 * the person's list on the clock: with seventy-odd titles, each is searched
 * at a given employer about once in six days, and a run that does not
 * happen in its window skips its three titles until they come round again.
 * Measured on 28 Nov (review.mjs): postings that went up after their
 * employer was already being read were found a median of days late, and
 * only 8% within a day of going up.
 *
 * Workday's own list, asked with nothing to search for, puts an employer's
 * newest postings first (on 6 of 10 employers strictly, and on most of the
 * rest nearly so). So one pass per employer, page by page until a page holds
 * nothing from the last few days, catches every new posting; the person's
 * titles and exclusions are then applied here, as the other readers apply
 * them, and the measuring step places each posting as it places the sweep's. The window overlaps the time between runs several
 * times over, so a run that is missed or cut short loses nothing: the next
 * one reaches back over it.
 *
 * Saved as "new", with the address the sweep would give the same posting,
 * so nothing is held twice; scored by the sweep that follows (sweep.yml
 * runs this first). No browser, plain requests, a pause between employers.
 *
 *   APPLY=true node forusers.mjs wdfresh.mjs
 */
import { signInBody } from "./enginecreds.mjs";
import { guardLogs, hideNames } from "./quiet.mjs";
import { nearPattern, stateCode, BORDERS } from "./near.mjs";
import { residency } from "./geo.mjs";
import { jobKey } from "./samejob.mjs";
// asr/disc: the person's own titles under another spelling (abbreviation, acronym, synonym); only ever adds a match.
import { excludedSpelling, synonymWanted } from "./titlesyn.mjs";
import fs from "node:fs";

/** Another country named in a place, with no sign of the United States beside it. */
const FOREIGN = /\b(canada|mexico|brazil|argentina|colombia|chile|peru|united kingdom|\buk\b|ireland|england|scotland|germany|france|spain|portugal|italy|netherlands|belgium|switzerland|austria|poland|romania|czech|hungary|sweden|norway|denmark|finland|india|pakistan|philippines|singapore|malaysia|indonesia|vietnam|thailand|china|japan|korea|taiwan|hong kong|australia|new zealand|israel|egypt|south africa|nigeria|kenya|uae|emea|apac|latam|europe)\b/i;
const IN_US = /\b(united states|usa|u\.s\.a?\.?|us)\b/i;
guardLogs();

const SUPABASE_URL = process.env.SUPABASE_URL;
const ANON_KEY = process.env.SUPABASE_ANON_KEY;
const ACT_AS = process.env.AP_ACT_AS ? { "x-act-as": process.env.AP_ACT_AS } : {};
const APPLY = process.env.APPLY === "true";
/** How far back each run reaches, in days: several times the four hours between runs. */
export const WINDOW_DAYS = Number(process.env.FRESH_WINDOW_DAYS || 3);
const MAX_PAGES = Number(process.env.FRESH_MAX_PAGES || 5);
const BUDGET_MS = Number(process.env.BUDGET_MINUTES || 8) * 60_000;

/** "Posted Today" / "Posted Yesterday" / "Posted 3 Days Ago" / "Posted 30+ Days Ago", in days; null otherwise. */
export function postedDays(text) {
  const m = String(text ?? "").toLowerCase().match(/(today|yesterday|(\d+)(\+)?\s+days?\s+ago)/);
  if (!m) return null;
  return m[1] === "today" ? 0 : m[1] === "yesterday" ? 1 : Number(m[2]) + (m[3] ? 1 : 0);
}

/** The address the sweep gives the same posting (src/lib/workday.server.ts jobUrl), so the two never hold it twice. */
export function postingUrl(c, path) {
  return `https://${c.token}.${c.pod ?? "wd1"}.myworkdayjobs.com/en-US/${c.site}${path}`;
}

/** The same rule as boards.mjs: half the words of one of the person's titles, and none of their exclusions. */
export function wantedTitle(title, titles, excludes) {
  const t = String(title ?? "").toLowerCase();
  if (!t) return false;
  if (excludes.some((x) => x && t.includes(String(x).toLowerCase()))) return false;
  // asr/disc: an exclusion under another spelling ("Senior" is "Sr.") is the person's exclusion too.
  if (excludedSpelling(title, excludes)) return false;
  if (!titles.length) return true;
  return titles.some((want) => {
    const words = String(want).toLowerCase().split(/[^a-z0-9]+/).filter((w) => w.length > 2);
    return words.length > 0 && words.filter((w) => t.includes(w)).length / words.length >= 0.5;
  }) || synonymWanted(title, titles, excludes);
}

/**
 * Whether a Workday place is within reach: the person's state or one beside
 * it (near.mjs, the rule Oracle's reader keeps to), written any of Workday's
 * ways ("Town, NJ", "USA - NJ - Town", "US-NJ-Town", "New Jersey"), or
 * remote. "3 Locations" names none of them and is kept as "several", for the
 * measuring step to place. Nothing is kept for its title alone: measured on
 * 28 Nov, one run found 3,542 postings whose titles fit across 391
 * employers, most of them far away, and every one would have been scored
 * by the free model before the sweep's own.
 */
export function placeOf(where, state) {
  const w = String(where ?? "").trim();
  if (/\b(remote|work from home|virtual)\b/i.test(w)) {
    // Remote, and still only for residents of named states (geo.mjs, the
    // rule the measuring step applies to the posting's text), or for
    // another country.
    const home = stateCode(state);
    const only = residency(w, "");
    if (only.length && (!home || !only.includes(home))) return "far";
    if (FOREIGN.test(w) && !IN_US.test(w)) return "far";
    return "near";
  }
  if (/^\d+\s+locations?$/i.test(w)) return "several";
  const code = stateCode(state);
  if (!code) return "far"; // no home state on file: only remote is known to be within reach
  const codes = [code, ...(BORDERS[code] ?? [])];
  if (nearPattern(state).test(w)) return "near";
  if (new RegExp(`(^|[\\s,-])(${codes.join("|")})(\\s*-|\\s*$|,)`).test(w)) return "near";
  return "far";
}

/** The list begun at a different place on each turn: turn n starts n * 97 along, wrapping round. */
export function rotate(list, turn) {
  if (!list.length) return list;
  const at = (turn * 97) % list.length;
  return [...list.slice(at), ...list.slice(0, at)];
}

/**
 * One page's postings within the window, and whether to read the next page:
 * only while this one still held something inside it.
 */
export function freshOnPage(postings, windowDays = WINDOW_DAYS) {
  const days = postings.map((p) => postedDays(p.postedOn));
  const kept = postings.filter((_, i) => days[i] != null && days[i] <= windowDays);
  return { kept, more: kept.length > 0 && postings.length > 0 };
}

/** Shared mode: every person read in one pass over the employers (FRESH_SHARED=1). */
const SHARED = process.env.FRESH_SHARED === "1";

/**
 * One person's part of a pass: their switch, home, titles, exclusions,
 * boards and the vacancies they already hold. Null, with the reason said,
 * where nothing is to be read for them.
 */
async function personFor(db, label) {
  // Freshness matters only where applications go out: a person whose
  // autopilot is off is not read for this (their switch, never changed here).
  const [me] = (await db("profile?select=autopilot,home_state,state&limit=1").catch(() => [])) ?? [];
  if (me?.autopilot !== true) { console.log(`${label}: autopilot is off; their newest Workday postings are not read.`); return null; }
  const state = me?.home_state || me?.state || process.env.HOME_STATE || "";
  const [cfg] = (await db("search_config?select=titles,exclude_titles,sources&limit=1").catch(() => [])) ?? [];
  if (Array.isArray(cfg?.sources) && cfg.sources.length && !cfg.sources.includes("workday")) {
    console.log(`${label}: Workday is not among their sources; nothing read.`);
    return null;
  }
  const companies = ((await db("companies?ats=eq.workday&enabled=eq.true&select=id,name,token,pod,site&order=id.asc&limit=2000")) ?? []).filter((c) => c.token && c.site);
  if (!stateCode(state)) console.log(`${label}: no home state on file; only remote postings are kept.`);
  // Every vacancy this person already holds, as role, employer and place
  // (samejob.mjs), from the last 60 days: the same job under another
  // address is not saved again, so it is never scored twice.
  const held = new Set();
  const since = new Date(Date.now() - 60 * 86_400_000).toISOString();
  for (let from = 0; from < 60000; from += 1000) {
    const rows = (await db(`jobs?found_at=gte.${encodeURIComponent(since)}&select=title,company,location&order=id.asc&offset=${from}&limit=1000`).catch(() => null)) ?? [];
    for (const r of rows) { const k = jobKey(r); if (k) held.add(k); }
    if (rows.length < 1000) break;
  }
  return {
    db, label, state, held, companies,
    boards: new Set(companies.map((c) => `${c.token}|${c.site}`)),
    titles: (cfg?.titles ?? []).filter(Boolean),
    excludes: (cfg?.exclude_titles ?? []).filter(Boolean),
    tally: { wanted: 0, near: 0, several: 0, far: 0, held: 0, saved: 0 },
  };
}

/**
 * What one person keeps of one employer's fresh postings: their titles and
 * exclusions, within reach of their home, not a vacancy they already hold.
 */
export function keepFor(person, c, postings) {
  const keep = [];
  for (const p of postings) {
    if (!p.externalPath || !wantedTitle(p.title, person.titles, person.excludes)) continue;
    person.tally.wanted++;
    const where = String(p.locationsText ?? "");
    const remote = /remote|work from home|virtual/i.test(where);
    // Within reach by state here; distance is measured afterwards, as for
    // the sweep's own postings.
    const reach = placeOf(where, person.state);
    person.tally[reach]++;
    if (reach === "far") continue;
    const k = jobKey({ title: p.title, company: c.name, location: where });
    if (k && person.held.has(k)) { person.tally.held++; continue; }
    if (k) person.held.add(k);
    const d = postedDays(p.postedOn);
    keep.push({
      url: postingUrl(c, p.externalPath), apply_url: postingUrl(c, p.externalPath), title: p.title, company: c.name,
      location: where || null, remote, description: null, source: "workday", ats: "workday",
      posted_at: new Date(Date.now() - d * 86_400_000).toISOString(), status: "new",
    });
  }
  return keep;
}

async function main() {
  const sign = await fetch(`${SUPABASE_URL}/auth/v1/token?grant_type=password`, {
    method: "POST",
    headers: { apikey: ANON_KEY, ...ACT_AS, "Content-Type": "application/json" },
    body: signInBody(),
  });
  if (!sign.ok) throw new Error(`Sign-in failed ${sign.status}`);
  const ACCESS = (await sign.json()).access_token;
  // A database helper for one person: the run's own (ACT_AS), or, in shared
  // mode, the person named.
  const dbFor = (who) => async (path, init = {}) => {
    const as = who ? { "x-act-as": who } : ACT_AS;
    const res = await fetch(`${SUPABASE_URL}/rest/v1/${path}`, { ...init, headers: { apikey: ANON_KEY, ...as, Authorization: `Bearer ${ACCESS}`, "Content-Type": "application/json", ...(init.headers || {}) } });
    if (!res.ok) throw new Error(`DB ${res.status}`);
    const text = await res.text();
    return text ? JSON.parse(text) : null;
  };

  // Who this pass is for: the one person this run was started for, or, in
  // shared mode, the owner and every approved person, each employer's list
  // fetched once for all of them.
  let ids = [null];
  if (SHARED) {
    process.env.FORUSERS_IMPORT_ONLY = "1";
    const { others } = await import("./forusers.mjs");
    ids = [null, ...(await others())];
  }
  const people = [];
  for (let i = 0; i < ids.length; i++) {
    const p = await personFor(dbFor(ids[i]), `person ${i + 1} of ${ids.length}`);
    if (p) people.push(p);
  }
  if (!people.length) return;

  // Every employer someone has switched on, once.
  const byBoard = new Map();
  for (const p of people) for (const c of p.companies) if (!byBoard.has(`${c.token}|${c.site}`)) byBoard.set(`${c.token}|${c.site}`, c);
  // Each run starts somewhere else in the list, so that a run cut short by
  // its time limit leaves different employers for the next, never the same.
  const companies = rotate([...byBoard.values()], Math.floor(Date.now() / (4 * 3_600_000)));
  hideNames(companies.map((c) => c.name));

  const started = Date.now();
  const tally = { people: people.length, employers: 0, unreachable: 0, pages: 0, fresh: 0, wanted: 0, near: 0, several: 0, far: 0, held: 0, saved: 0 };
  for (const c of companies) {
    if (Date.now() - started > BUDGET_MS) break;
    tally.employers++;
    const fresh = [];
    try {
      for (let page = 0; page < MAX_PAGES; page++) {
        const res = await fetch(`https://${c.token}.${c.pod ?? "wd1"}.myworkdayjobs.com/wday/cxs/${c.token}/${c.site}/jobs`, {
          method: "POST",
          headers: { "Content-Type": "application/json", Accept: "application/json" },
          body: JSON.stringify({ appliedFacets: {}, limit: 20, offset: page * 20, searchText: "" }),
          signal: AbortSignal.timeout(15_000),
        });
        if (!res.ok) { if (page === 0) tally.unreachable++; break; }
        const j = await res.json();
        tally.pages++;
        const { kept, more } = freshOnPage(j.jobPostings ?? []);
        tally.fresh += kept.length;
        // For the storage benchmark (storagebench.mjs): every fresh posting's
        // title and place, to a file on the runner. Never printed.
        if (process.env.FRESH_DUMP) for (const p of kept) fs.appendFileSync(process.env.FRESH_DUMP, `${JSON.stringify({ e: tally.employers, t: p.title ?? "", w: p.locationsText ?? "" })}\n`);
        fresh.push(...kept);
        if (!more || (page + 1) * 20 >= Number(j.total ?? 0)) break;
        await new Promise((r) => setTimeout(r, 300));
      }
    } catch { tally.unreachable++; }
    for (const person of people) {
      if (!person.boards.has(`${c.token}|${c.site}`)) continue;
      const keep = keepFor(person, c, fresh);
      if (APPLY && keep.length) {
        const saved = await person.db("jobs?on_conflict=user_id,url&select=id", { method: "POST", headers: { Prefer: "resolution=ignore-duplicates,return=representation" }, body: JSON.stringify(keep) }).catch(() => null);
        person.tally.saved += saved?.length ?? 0;
      }
    }
    await new Promise((r) => setTimeout(r, 250));
  }
  for (const p of people) for (const k of Object.keys(p.tally)) tally[k] += p.tally[k];
  console.log(`Workday's newest postings, the last ${WINDOW_DAYS} days, every title: ${JSON.stringify(tally)} in ${Math.round((Date.now() - started) / 1000)}s${APPLY ? "" : " (report only: nothing saved)"}`);
  if (people.length > 1) for (const p of people) console.log(`  ${p.label}: ${JSON.stringify(p.tally)}`);
}

if (process.env.WDFRESH_IMPORT_ONLY !== "1") main().catch((e) => { console.error(`newest Workday postings: not read (${String(e?.message ?? e).slice(0, 100)})`); process.exit(1); });
