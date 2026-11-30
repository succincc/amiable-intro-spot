/**
 * Where discovery beyond the known systems spends its requests, and what it
 * does with a site that turns out to be on a system another reader reads.
 *
 * Production, 30 Nov 2026 (discover.yml, four report rounds, public logs):
 * forty sites a round from about two thousand, a different forty each time,
 * so a site came round once in twelve days; 17 to 28 of the forty listed
 * nothing; 5 to 6 ended "a known system with no reader here" although most
 * such systems are read by another job of the engine (adp.mjs, ukg.mjs,
 * icims.mjs, boards.mjs, quick.mjs); and of the postings read, most were
 * set aside as abroad or too far (8 abroad, 7 too far of 22 on the first
 * round). The round of 12:30 read 25 postings and found 5 eligible, 3 of
 * them additional: the first eligible postings this reader found, at a
 * median age of days, because the site that had them would not come round
 * again for twelve days.
 *
 * So, in this order:
 *
 *   1. A site that has shown a posting the person could want is read again
 *      on a cadence of its own (cadence.mjs: about as often as it puts such
 *      postings up, every two to twelve hours), not when its turn in the
 *      rotation comes back. Its maps, lists and pages are asked "only if
 *      changed", so a read of a quiet site costs a few requests and no body.
 *   2. A site whose postings, read twice, were all out of the person's
 *      reach (abroad, too far, another state), or whose page, read twice,
 *      held nothing at all (no map, no links, no data, or gone), is left
 *      out of the rotation for two weeks, and the next sites of the list
 *      take its place in the run: the requests go to sites that may hold
 *      something near home.
 *   3. A site on a system another job of the engine reads is handed to that
 *      job, in the form that job reads its employers from (a board row for
 *      quick.mjs, smartrecruiters.mjs and the sweep; "runs on X at host; way
 *      in address" in the shared list's note for adp.mjs, ukg.mjs,
 *      icims.mjs, oracle.mjs, successfactors.mjs and boards.mjs), where the
 *      page itself gives the system's address. A board is handed on only
 *      where its name looks like the employer's (as the resolver checks),
 *      so a stranger's openings are never filed under this employer. Only
 *      in a round that saves for employer sites (discogate.mjs): a report
 *      round counts what it would hand on.
 *   4. A careers page with links to postings, none for a wanted title, is
 *      told apart from one with nothing on it at all.
 *
 * Pure. Counts only reach the log.
 */
import { GRACE_MS, intervalFor, rateOf } from "./cadence.mjs";
import { boardKeyOf } from "./additional.mjs";
import { baseDomain, systemOfUrl } from "./atsid.mjs";
import { STATE_CODE, readLocation, townAt } from "./geo.mjs";

const HOUR = 3_600_000;
const DAY = 24 * HOUR;

/** The numbers. */
export const FOCUS = {
  // A site's wanted postings are counted over four weeks (cadence.mjs's span).
  hitDays: 28,
  // The longest and shortest a site that has shown something waits between reads.
  maxH: 12,
  minH: 2,
  // At most this many such sites read again a run, most overdue first.
  maxHot: Number(process.env.DISCOVER_HOT_SITES || 40),
  // Reads in a row with postings and none in reach, after which a site rests.
  farReads: 2,
  restDays: 14,
  // Reads in a row that ended with nothing on the page at all (no map, no
  // links, no data) or the page gone, after which a site rests as long.
  // Production, 14 days to 30 Nov 16:00: 98 of 240 site reads for the owner
  // and 109 of 240 for person 2 ended "nothing listed", 13 and 18 "its page
  // is not there"; 7 and 3 read postings.
  emptyReads: 2,
};

/** Where a site's reading ended with nothing on it at all: two in a row and it rests. */
export const EMPTY_OUTCOMES = new Set(["nothing listed: no map of postings, no links, no data", "its page is not there"]);
/** Where a site's reading ended having shown something: the count of empty reads starts over. */
export const SHOWN_OUTCOMES = new Set(["postings read", "listed, none could be wanted or none read", "links to postings, none for a wanted title"]);

/**
 * A site's empty reads in a row, after this read's outcome (kept in its
 * state as `empty`). An error, a refusal or "not changed" leaves the count
 * as it was: they say nothing about what the site holds.
 */
export function noteOutcome(mine, outcome) {
  if (!mine) return mine;
  // Read again after a rest: the count starts over (two in a row again).
  if ((mine.empty ?? 0) >= FOCUS.emptyReads) mine.empty = 0;
  if (EMPTY_OUTCOMES.has(outcome)) mine.empty = (mine.empty ?? 0) + 1;
  else if (SHOWN_OUTCOMES.has(outcome)) mine.empty = 0;
  return mine;
}

/** Why a posting was set aside that says it is out of the person's reach. */
export const OUT_OF_REACH = new Set(["abroad", "too far", "another state", "remote, not open to the person's state"]);

/**
 * What one round gave from one site, kept in its state (`mine`, the site's
 * entry in discover's sealed state):
 *   eligible   postings the person could want
 *   read       postings read
 *   far        of those, set aside as out of reach
 */
export function noteRound(mine, { now, eligible = 0, read = 0, far = 0 }) {
  if (!mine) return mine;
  mine.first ??= now;
  mine.hits = (mine.hits ?? []).filter((t) => now - t <= FOCUS.hitDays * DAY);
  for (let i = 0; i < Math.min(eligible, 10); i++) mine.hits.push(now);
  // Read again after a rest: the count starts over (two in a row again).
  if ((mine.far ?? 0) >= FOCUS.farReads) mine.far = 0;
  if (eligible > 0 || (read > far)) mine.far = 0;
  else if (read > 0 && far === read) mine.far = (mine.far ?? 0) + 1;
  return mine;
}

/**
 * Whether a site rests: its last reads showed postings, all out of reach,
 * or showed nothing at all (no map, no links, no data, or the page gone).
 * A site that has shown something wanted never rests.
 */
export function resting(mine, now) {
  if (!mine || !Number.isFinite(mine.read) || now - mine.read >= FOCUS.restDays * DAY) return false;
  if ((mine.hits ?? []).some((t) => now - t <= FOCUS.hitDays * DAY)) return false;
  return (mine.far ?? 0) >= FOCUS.farReads || (mine.empty ?? 0) >= FOCUS.emptyReads;
}

/**
 * The hours between reads of a site that has shown something wanted; null
 * for one that has not (it waits for its turn in the rotation).
 */
export function siteEvery(mine, now, { hourUtc = null } = {}) {
  const hits = (mine?.hits ?? []).filter((t) => now - t <= FOCUS.hitDays * DAY);
  if (!hits.length) return null;
  return intervalFor({ rate: rateOf({ hits, first: mine.first ?? hits[0] }, now), k: 2, hourUtc, maxH: FOCUS.maxH, minH: FOCUS.minH });
}

/**
 * The sites read again this run for what they have shown: due by their own
 * cadence, most overdue first, at most `max`, none of those the run reads
 * anyway and none read through a system's own list (discover.mjs's
 * knownLists asks those every run).
 */
export function hotSites(state, reading = [], { max = FOCUS.maxHot, now = Date.now(), hourUtc = null } = {}) {
  const rows = [];
  const skip = new Set(reading.map((x) => x.key));
  for (const [key, m] of Object.entries(state?.s ?? {})) {
    if (skip.has(key) || !m?.site?.url || m.sys?.where) continue;
    const every = siteEvery(m, now, { hourUtc });
    if (!every) continue;
    const age = Number.isFinite(m.read) ? now - m.read : Infinity;
    if (age < every * HOUR - GRACE_MS) continue;
    rows.push({ key, over: age / (every * HOUR), site: { key, name: m.site.name ?? null, url: m.site.url, domain: m.site.domain ?? null, id: m.site.id ?? null, hot: true } });
  }
  rows.sort((a, b) => b.over - a.over || (a.key < b.key ? -1 : 1));
  return rows.slice(0, Math.max(0, max)).map((r) => r.site);
}

/** How many sites of a state are on each cadence (for the run's line: counts only). */
export function hotTiers(state, now = Date.now()) {
  const by = {};
  for (const m of Object.values(state?.s ?? {})) {
    if (m?.sys?.where) continue;
    const every = siteEvery(m, now);
    if (every) by[`${every}h`] = (by[`${every}h`] ?? 0) + 1;
  }
  const rest = Object.values(state?.s ?? {}).filter((m) => !m?.sys?.where && resting(m, now)).length;
  return { every: by, resting: rest };
}

/** Which turn of the rotation a run is in: one turn a run, whatever the runs a day. */
export function turnOf(started, runsPerDay = 4) {
  const per = Math.max(1, Math.min(48, Number(runsPerDay) || 4));
  return Math.floor(started / (DAY / per));
}

// ---------------------------------------------------------------------------
// Handing a site on to the reader of its system

/**
 * Systems another job reads, and how that job finds its employers:
 *   board  a row of `companies` { ats, token, pod, site } (quick.mjs,
 *          smartrecruiters.mjs, the sweep)
 *   note   the shared list's note "runs on X at host" with the system's
 *          address (adp.mjs, ukg.mjs, icims.mjs, oracle.mjs,
 *          successfactors.mjs, boards.mjs)
 */
export const ELSEWHERE = {
  workday: { by: "board", reader: "quick.mjs" },
  greenhouse: { by: "board", reader: "quick.mjs" },
  lever: { by: "board", reader: "quick.mjs" },
  ashby: { by: "board", reader: "quick.mjs" },
  smartrecruiters: { by: "board", reader: "smartrecruiters.mjs" },
  workable: { by: "board", reader: "sweep" },
  adp: { by: "note", reader: "adp.mjs", host: /(^|\.)(workforcenow\.adp\.com|myjobs\.adp\.com|recruiting\.adp\.com)$/i },
  ukg: { by: "note", reader: "ukg.mjs", host: /(^|\.)(ultipro\.com|ukg\.com|ukg\.net)$/i },
  icims: { by: "note", reader: "icims.mjs", host: /(^|\.)icims\.com$/i },
  oracle: { by: "note", reader: "oracle.mjs", host: /(^|\.)oraclecloud\.com$/i },
  successfactors: { by: "note", reader: "successfactors.mjs", host: /(^|\.)(successfactors\.(com|eu)|sapsf\.(com|eu)|jobs2web\.com)$/i },
  bamboohr: { by: "note", reader: "boards.mjs", host: /^[a-z0-9-]+\.bamboohr\.com$/i },
  jazzhr: { by: "note", reader: "boards.mjs", host: /^[a-z0-9-]+\.applytojob\.com$/i },
  recruitee: { by: "note", reader: "boards.mjs", host: /^[a-z0-9-]+\.recruitee\.com$/i },
  pinpoint: { by: "note", reader: "boards.mjs", host: /^[a-z0-9-]+\.pinpointhq\.com$/i },
  teamtailor: { by: "note", reader: "boards.mjs", host: /^[a-z0-9-]+\.teamtailor\.com$/i },
  eightfold: { by: "note", reader: "boards.mjs", host: /^[a-z0-9-]+\.eightfold\.ai$/i },
  jobvite: { by: "note", reader: "boards.mjs", host: /^jobs\.jobvite\.com$/i },
  paylocity: { by: "note", reader: "boards.mjs", host: /^recruiting\.paylocity\.com$/i },
};

const flat = (v) => String(v ?? "").toLowerCase().replace(/[^a-z0-9]/g, "");

/**
 * Whether a board's name looks like the employer's (the resolver's rule,
 * resolve.mjs plausible): careers sites link to other people's boards (the
 * vendor that built the site, a partner, a parent). Workday's tenant is
 * often a code, so Workday is taken as the page gives it.
 */
export function plausibleBoard(name, ats, token) {
  if (ats === "workday") return true;
  const n = flat(name);
  const k = flat(token);
  if (!n || k.length < 2) return false;
  if (n.includes(k) || k.includes(n)) return true;
  return String(name).toLowerCase().split(/[^a-z0-9]+/).some((w) => w.length >= 4 && k.includes(w));
}

/** A board row from one of the system's addresses: { ats, token, pod, site } or null. */
export function boardRowOf(url) {
  let u;
  try { u = new URL(String(url ?? "")); } catch { return null; }
  const host = u.hostname.toLowerCase();
  const seg = u.pathname.split("/").filter(Boolean);
  const m = host.match(/^([a-z0-9_-]+)\.(wd\d+)\.myworkdayjobs\.com$/);
  if (m) {
    const ok = (x) => /^[A-Za-z0-9_-]{1,80}$/.test(x ?? "");
    if (seg[0] === "wday") return seg[1] === "cxs" && ok(seg[3]) ? { ats: "workday", token: m[1], pod: m[2], site: seg[3] } : null;
    const site = seg.find((s) => !/^[a-z]{2}([-_][A-Za-z]{2})?$/.test(s));
    if (!ok(site) || /^(job|jobs|details|login|userHome|search)$/i.test(site)) return null;
    return { ats: "workday", token: m[1], pod: m[2], site };
  }
  if (/^boards-api\.greenhouse\.io$/.test(host)) {
    const i = seg.indexOf("boards");
    return i >= 0 && seg[i + 1] ? { ats: "greenhouse", token: seg[i + 1].toLowerCase(), pod: null, site: null } : null;
  }
  if (host === "api.lever.co") {
    const i = seg.indexOf("postings");
    return i >= 0 && seg[i + 1] ? { ats: "lever", token: seg[i + 1].toLowerCase(), pod: null, site: null } : null;
  }
  const k = boardKeyOf(u.href);
  if (!k || k.startsWith("host|") || k.startsWith("workday|")) return null;
  const [ats, token] = k.split("|");
  // A board's name as the systems write it: never anything a page could smuggle into an address or a filter.
  if (!token || !/^[a-z0-9][a-z0-9_.-]{0,80}$/i.test(token) || /^(embed|v1|static|assets|api|j|oneclick-ui|sr-jobs)$/i.test(token)) return null;
  return { ats, token, pod: null, site: null };
}

/**
 * What to do with a site whose page names a known system that is not read
 * by discover itself.
 *
 *   system  identify()'s best: { name, urls }
 *   site    { name, note } (the shared list's row)
 *   boards  additional.mjs readBoards(): what the known-system readers read for this person
 *
 * Answers { how, reader, ... }:
 *   read      its board, or its host, is already read by another job: nothing to do
 *   board     { row } a board row to add for the reader (quick.mjs and the rest)
 *   note      { note } the note that has the reader read it
 *   no_address  the page names the system by its markup only: no address to hand on
 *   not_theirs  the board's name does not look like the employer's
 *   unread    a system nothing here reads (dayforce, brassring, ...)
 */
export function handOn(system, site = {}, boards = null) {
  const name = system?.name;
  const where = ELSEWHERE[name];
  if (!where) return { how: "unread", reader: null };
  const urls = (system.urls ?? []).filter((u) => /^https?:\/\//i.test(String(u)));
  if (where.by === "board") {
    for (const u of urls) {
      const row = boardRowOf(u);
      if (!row || row.ats !== name) continue;
      if (boards?.has(`${row.ats}|${row.token}`)) return { how: "read", reader: where.reader };
      if (!plausibleBoard(site.name, row.ats, row.token)) return { how: "not_theirs", reader: where.reader };
      return { how: "board", reader: where.reader, row };
    }
    return { how: "no_address", reader: where.reader };
  }
  for (const u of urls) {
    let x;
    try { x = new URL(u); } catch { continue; }
    const host = x.hostname.toLowerCase();
    if (!where.host.test(host)) continue;
    if (boards?.has(`host|${host}`)) return { how: "read", reader: where.reader };
    // The shared list already has it read by that job.
    if (new RegExp(`runs on ${name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`, "i").test(String(site.note ?? ""))) return { how: "read", reader: where.reader };
    // The resolver's own form, which every one of those readers parses.
    const way = `${x.origin}${x.pathname}${x.search}`.slice(0, 300);
    return { how: "note", reader: where.reader, note: `discover: runs on ${name} at ${host}; way in ${way}`.slice(0, 380) };
  }
  return { how: "no_address", reader: where.reader };
}

/** The words an outcome is counted under in a round's line. */
export const HANDON_OUTCOME = {
  read: "on a system another job reads: read there already",
  board: "on a system another job reads: handed on",
  note: "on a system another job reads: handed on",
  no_address: "on a system another job reads: its address not on the page",
  not_theirs: "on a system another job reads: a board not the employer's",
  unread: "on a system nothing here reads",
};

// ---------------------------------------------------------------------------
// What a careers page shows

/**
 * How many links on a page look like postings, whatever their titles: a
 * page with some, none for a wanted title, is not a page with nothing.
 */
export function postingLinks(html, base) {
  const seen = new Set();
  const re = /<a\b[^>]*href=["']([^"'#]+)["'][^>]*>/gi;
  let m;
  while ((m = re.exec(String(html ?? "")))) {
    let url;
    try { url = new URL(m[1].replace(/&amp;/g, "&"), base); } catch { continue; }
    if (!/^https?:$/.test(url.protocol)) continue;
    const path = url.pathname.toLowerCase();
    // A posting's own page: a job path followed by something that names
    // one (not the list's own furniture), or an address that asks for one job.
    const named = /\/(jobs?|careers?|positions?|openings?|vacanc[a-z]*|requisitions?|opportunit[a-z]*|postings?)\/[^/]*[0-9a-z][-_0-9a-z]{3,}/.test(path)
      && !/\/(jobs?|careers?)\/?(search|apply|login|faq|benefits|students?|teams?|culture|about|locations?)?\/?$/.test(path);
    if (!named && !/[?&](job|jobid|req|reqid|posting|postingid)=/i.test(url.search)) continue;
    seen.add(url.origin + url.pathname + url.search);
  }
  return seen.size;
}

// ---------------------------------------------------------------------------
// How fast, by kind of source

const median = (xs) => {
  const s = xs.filter(Number.isFinite).sort((a, b) => a - b);
  return s.length ? Math.round(s[Math.floor((s.length - 1) / 2)] * 10) / 10 : null;
};

/**
 * Per kind of source, how old discovery's postings were when found and
 * how long they then waited to be applied to, from the queue's own rows
 * ({ source: "discover:<kind>", posted_at, found_at, applied_at }), and the
 * rounds' own medians of how old an eligible posting was when met
 * (by_source[kind].age_h). Hours; counts only.
 */
export function speedOf(rows = [], rounds = []) {
  const by = {};
  const at = (v) => Date.parse(v ?? "");
  for (const r of rows ?? []) {
    if (!String(r?.source ?? "").startsWith("discover:")) continue;
    const kind = String(r.source).slice("discover:".length) || "feed";
    const t = (by[kind] ??= { pf: [], fa: [], met: [] });
    const p = at(r.posted_at), f = at(r.found_at), a = at(r.applied_at);
    if (Number.isFinite(p) && Number.isFinite(f) && f >= p) t.pf.push((f - p) / HOUR);
    if (Number.isFinite(f) && Number.isFinite(a) && a >= f) t.fa.push((a - f) / HOUR);
  }
  for (const r of rounds ?? []) for (const [kind, t] of Object.entries(r?.by_source ?? {})) {
    if (kind === "stopped" || !Number.isFinite(Number(t?.age_h))) continue;
    (by[kind] ??= { pf: [], fa: [], met: [] }).met.push(Number(t.age_h));
  }
  return Object.fromEntries(Object.entries(by).map(([k, t]) => [k, {
    posted_found_h: median(t.pf), n_found: t.pf.length, found_applied_h: median(t.fa), n_applied: t.fa.length, met_h: median(t.met), rounds: t.met.length,
  }]));
}

// ---------------------------------------------------------------------------
// A place in a posting's own address, before its page is fetched

const STATE_CODES = new Set(Object.values(STATE_CODE));
// Countries named in addresses, as geo.mjs reads them (only those it reads as abroad count).
const COUNTRIES = new Set(["india", "germany", "philippines", "mexico", "poland", "china", "japan", "brazil", "australia", "singapore", "netherlands", "spain", "france", "italy", "ireland", "united kingdom", "costa rica", "colombia", "argentina", "romania", "hungary", "czech republic", "portugal", "malaysia", "vietnam", "thailand", "israel", "egypt", "south africa", "new zealand"]);
const title = (w) => w.replace(/\b[a-z]/g, (c) => c.toUpperCase());

/**
 * The place a posting's address names, as a location to read
 * ("Fort Collins, CO", "India"), or null. A town counts only where the
 * list of towns has it in the state that follows it in the address (so
 * "manager-in-training" is not Indiana); a country only where geo.mjs
 * reads it as abroad. Many employers' addresses carry the place
 * ("/job/12345/store-manager-denver-co"): read before the page is fetched,
 * a posting plainly out of reach costs nothing.
 */
export function slugPlace(raw) {
  let u;
  try { u = new URL(String(raw ?? "")); } catch { return null; }
  let text = `${u.pathname} ${[...u.searchParams.values()].join(" ")}`;
  try { text = decodeURIComponent(text); } catch { /* as it is */ }
  const w = text.toLowerCase().split(/[^a-z]+/).filter(Boolean).slice(0, 40);
  for (let i = 1; i < w.length; i++) {
    let st = null;
    let span = 1;
    if (STATE_CODE[`${w[i]} ${w[i + 1] ?? ""}`]) { st = STATE_CODE[`${w[i]} ${w[i + 1]}`]; span = 2; }
    else if (STATE_CODE[w[i]]) st = STATE_CODE[w[i]];
    else if (w[i].length === 2 && STATE_CODES.has(w[i].toUpperCase())) st = w[i].toUpperCase();
    if (!st) continue;
    for (let k = Math.min(3, i); k >= 1; k--) {
      const town = title(w.slice(i - k, i).join(" "));
      if (townAt(town, st)) return `${town}, ${st}`;
    }
    i += span - 1;
  }
  for (let i = 0; i < w.length; i++) {
    for (const c of [`${w[i]} ${w[i + 1] ?? ""}`, w[i]]) {
      if (COUNTRIES.has(c) && readLocation(title(c), {}).onlyAbroad) return title(c);
    }
  }
  return null;
}

/** slugPlace's place, read as every other place is (geo.mjs), or null. */
export function placeOfUrl(raw) {
  const t = slugPlace(raw);
  return t ? readLocation(t, {}) : null;
}

// ---------------------------------------------------------------------------
// Phenom career sites: the employer's own site, its first page of openings in the page's own data

/** The JSON object written after `marker` in a page's script (balanced braces, strings respected), or null. */
export function jsonAfter(html, marker) {
  const page = String(html ?? "");
  const at = page.indexOf(marker);
  if (at < 0) return null;
  const start = page.indexOf("{", at + marker.length);
  if (start < 0 || start - (at + marker.length) > 8) return null;
  let depth = 0;
  let inStr = false;
  for (let i = start; i < page.length && i - start < 4_000_000; i++) {
    const c = page[i];
    if (inStr) {
      if (c === "\\") i++;
      else if (c === '"') inStr = false;
      continue;
    }
    if (c === '"') inStr = true;
    else if (c === "{") depth++;
    else if (c === "}" && --depth === 0) {
      try { return JSON.parse(page.slice(start, i + 1)); } catch { return null; }
    }
  }
  return null;
}

/**
 * The openings a Phenom career site writes into its own page (`phApp.ddo`,
 * the search's first page: "eagerLoadRefineSearch"), as list entries for
 * takeItems: title, the posting's own page on the employer's site, the
 * application address it names, place, date, type, a teaser. Nothing is
 * asked of Phenom itself: this is the employer's page, as its robots file
 * allows. Empty where the page carries none.
 */
function applyOk(raw, origin) {
  let a, o;
  try { a = new URL(String(raw ?? "")); o = new URL(origin); } catch { return false; }
  if (a.protocol !== "https:" || a.username || a.password) return false;
  return baseDomain(a.hostname) === baseDomain(o.hostname) || !!systemOfUrl(a.href);
}

export function phenomJobs(html, base) {
  const ddo = jsonAfter(html, "phApp.ddo =") ?? jsonAfter(html, "phApp.ddo=");
  if (!ddo || typeof ddo !== "object") return [];
  let origin, prefix = "";
  try {
    const u = new URL(base);
    origin = u.origin;
    const m = u.pathname.match(/^\/([a-z]{2})\/([a-z]{2})(\/|$)/i);
    if (m) prefix = `/${m[1]}/${m[2]}`;
  } catch { return []; }
  const lists = [];
  const walk = (x, depth) => {
    if (!x || typeof x !== "object" || depth > 6) return;
    if (Array.isArray(x.jobs)) lists.push(x.jobs);
    for (const v of Object.values(x)) if (v && typeof v === "object" && !Array.isArray(v)) walk(v, depth + 1);
  };
  walk(ddo.eagerLoadRefineSearch ?? ddo, 0);
  const out = [];
  const seen = new Set();
  for (const j of lists.flat()) {
    const id = String(j?.jobSeqNo ?? j?.jobId ?? j?.reqId ?? "").trim();
    const title = String(j?.title ?? "").trim();
    if (!id || !title || seen.has(id) || !/^[A-Za-z0-9_.-]{2,80}$/.test(id)) continue;
    seen.add(id);
    const slug = title.replace(/[^A-Za-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 80);
    // The application address only where it is the employer's own site or a known hiring system's.
    const apply = applyOk(j?.applyUrl, origin) ? String(j.applyUrl) : null;
    const where = String(j?.cityStateCountry ?? j?.location ?? [j?.city, j?.state, j?.country].filter(Boolean).join(", ")).trim() || null;
    out.push({
      id, title, url: `${origin}${prefix}/job/${encodeURIComponent(id)}/${slug}`, ...(apply ? { apply_url: apply } : {}),
      location: where, remote: /\bremote\b/i.test(`${where ?? ""} ${j?.workplaceType ?? ""}`) || undefined,
      posted: j?.postedDate ?? j?.dateCreated ?? null, employment: j?.type ?? null, description: String(j?.descriptionTeaser ?? "").slice(0, 2000),
    });
  }
  return out;
}
