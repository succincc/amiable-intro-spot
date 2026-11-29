/**
 * Discovery beyond the hiring systems already read: employers' own careers
 * sites by their public maps and the JobPosting data on their pages, job
 * feeds (RSS, Atom, XML, JSON) from government portals, associations and
 * niche boards, and open-data portals' job rows.
 *
 * The production picture it answers (29 Nov): Workday supplies most
 * postings; Greenhouse, Lever and Ashby little near home; and about two
 * thousand employers' own sites were never placed on a system at all. For
 * those, a site that publishes a map and marks its postings up is read
 * here directly, and what drives a site that does neither is named
 * (atsid.mjs) so the next reader worth writing is known by count.
 *
 * In order, cheapest first:
 *   1. the robots file of every site, before anything else is asked of it
 *      (robots.mjs): a path it forbids is never fetched, its Crawl-delay is
 *      kept to;
 *   2. maps and feeds, asked "only if changed" (their validators are kept
 *      between runs, sealed: cadence.mjs);
 *   3. each listed posting judged on what the list says (prefilter.mjs:
 *      title, age, place) before its page is fetched;
 *   4. only those pages fetched, at most two requests at once to a host and
 *      a second apart, a host that asks to wait waited for or left;
 *   5. each posting normalised (postingnorm.mjs), judged again on what its
 *      page says, and the same job from several sources made one row,
 *      the employer's own address kept (samejob.mjs).
 * No model is asked anything here; scoring is the measuring step's, later.
 *
 * Switch: DISCOVER_MODE=report (the default) reads and counts and saves no
 * posting; DISCOVER_MODE=save saves what passes as "new", as every other
 * reader does. A run's counts are written to discovery_rounds either way
 * (migration 20261130120000), and discoreport.mjs reports them.
 *
 *   node forusers.mjs discover.mjs
 *
 * Counts only in what it prints: see quiet.mjs.
 */
import { guardLogs, hideNames } from "./quiet.mjs";
import fs from "node:fs";
import crypto from "node:crypto";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { politeClient, seal, unseal } from "./cadence.mjs";
import { allowed, crawlDelay, robotsFrom, AGENT } from "./robots.mjs";
import { identify } from "./atsid.mjs";
import { bodyText, feedItems, feedLinks, jobUrlScore, jobsMap, jsonItems, sitemapEntries, slugWords } from "./jobfeed.mjs";
import { dateOf, normalizePosting, rawFromJobPosting } from "./postingnorm.mjs";
import { eligible, listing, personFrom } from "./prefilter.mjs";
import { canonicalUrl, jobKey, mergeSame } from "./samejob.mjs";
import { postedFrom } from "./postdate.mjs";
import { readLocation } from "./geo.mjs";
import { allRows } from "./pages.mjs";

process.env.JOBPOSTING_IMPORT_ONLY = "1";
const { postingsIn, jobLinks } = await import("./jobposting.mjs");
guardLogs();

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
export const USER_AGENT = `ApplyNow/1.0 (${AGENT}; job search for its members; reads public job pages, honours robots.txt)`;

/** What one run may spend, at most. */
export const LIMITS = {
  sites: Number(process.env.DISCOVER_SITES || 40),
  mapsPerSite: Number(process.env.DISCOVER_MAPS_PER_SITE || 6),
  pagesPerSite: Number(process.env.DISCOVER_PAGES_PER_SITE || 10),
  feeds: Number(process.env.DISCOVER_FEEDS || 30),
  requests: Number(process.env.DISCOVER_REQUESTS || 1200),
  mapBytes: 12 * 1024 * 1024,
  pageBytes: 3 * 1024 * 1024,
};

// ---------------------------------------------------------------------------
// The robots gate

/**
 * A fetch that asks each site's robots file first and keeps to it, over the
 * polite client (at most two at once to a host, Retry-After kept to). The
 * file is kept for a day in the state, and asked for again "only if
 * changed". `get` answers as the client does, or { status: 0, robots: true }
 * for an address the file forbids.
 */
export function robotsGate(client, state, { now = () => Date.now(), sleep = (ms) => new Promise((r) => setTimeout(r, ms)), agent = AGENT } = {}) {
  state.r ??= {};
  const parsed = new Map();
  const nextAt = new Map();
  const counts = { forbidden: 0, robots_read: 0, robots_kept: 0, delayed_ms: 0 };
  async function rules(origin) {
    if (parsed.has(origin)) return parsed.get(origin);
    const p = (async () => {
      const kept = state.r[origin];
      if (kept && now() - kept.at < DAY) {
        counts.robots_kept++;
        return robotsFrom(kept.status, kept.text);
      }
      const r = await client.get(`${origin}/robots.txt`, { validators: kept?.val, headers: { Accept: "text/plain,*/*;q=0.5" } });
      counts.robots_read++;
      if (r.notModified && kept) {
        state.r[origin] = { ...kept, at: now() };
        return robotsFrom(kept.status, kept.text);
      }
      // A refusal (401/403) is a 4xx: the standard reads it as no file.
      const status = r.status || 0;
      const text = status >= 200 && status < 300 ? String(r.text ?? "").slice(0, 256 * 1024) : "";
      state.r[origin] = { at: now(), status, text, val: r.etag || r.lastModified ? { etag: r.etag, lastModified: r.lastModified } : undefined };
      return robotsFrom(status, text);
    })();
    parsed.set(origin, p);
    return p;
  }
  async function get(url, opts = {}) {
    let u;
    try { u = new URL(url); } catch { return { status: 0, error: "address" }; }
    const robots = await rules(u.origin);
    if (!allowed(robots, url, agent)) {
      counts.forbidden++;
      return { status: 0, robots: true };
    }
    const delay = crawlDelay(robots, agent);
    if (delay) {
      const at = nextAt.get(u.host) ?? 0;
      const wait = at - now();
      nextAt.set(u.host, Math.max(now(), at) + delay * 1000);
      if (wait > 0) { counts.delayed_ms += wait; await sleep(wait); }
    }
    return client.get(url, opts);
  }
  return { get, rules, counts, client };
}

// ---------------------------------------------------------------------------
// Reading one employer's site

const pageHeaders = { Accept: "text/html,application/xhtml+xml;q=0.9,*/*;q=0.5" };

/** A fresh tally for one kind of source. */
export const tallyOf = () => ({ sources: 0, listed: 0, listed_out: 0, fetched: 0, postings: 0, eligible: 0, out: {}, merged: 0, held: 0, qualified: 0, saved: 0, not_modified: 0, errors: 0, forbidden: 0 });
const bump = (t, why) => { t.out[why] = (t.out[why] ?? 0) + 1; };

/**
 * One employer's site: its careers page, its maps, and the postings they
 * list that could be wanted.
 *
 *   site   { name, url, domain }
 *   ctx    { get (robotsGate's), person, state, now, limits, tally, seenFor }
 *
 * Answers { raws: [raw postings], system: identify()'s answer, feeds: [found feed addresses] }.
 */
export async function readSite(site, ctx) {
  const { get, person, now, limits, tally } = ctx;
  const st = (ctx.state.s ??= {});
  const mine = (st[site.key ?? site.url] ??= { maps: {}, seen: {} });
  const raws = [];
  const take = (html, url) => {
    for (const p of postingsIn(html)) {
      const raw = rawFromJobPosting(p, url, site.name);
      if (!raw.posted) raw.posted = postedFrom(html, now)?.at ?? null;
      raws.push({ ...raw, source_kind: "employer_site", source: "jobposting", employer_domain: site.domain });
    }
  };
  let system = null;
  let feeds = [];
  let links = [];
  let origin;
  try { origin = new URL(site.url).origin; } catch { return { raws, system, feeds }; }

  // 1. The careers page itself, "only if changed"; unchanged, what it said
  // last time stands.
  const first = await get(site.url, { headers: pageHeaders, validators: mine.page?.val });
  if (first.robots) tally.forbidden++;
  else if (first.notModified) {
    tally.not_modified++;
    system = mine.page?.system ?? null;
  } else if (first.status === 200 && typeof first.text === "string") {
    tally.fetched++;
    const html = first.text.slice(0, limits.pageBytes);
    system = identify({ url: site.url, html });
    feeds = feedLinks(html, site.url);
    take(html, site.url);
    links = jobLinks(html, site.url, person.titles, person.excludes).filter((u) => !(now - (mine.seen[u] ?? -Infinity) < 7 * DAY)).slice(0, limits.pagesPerSite);
    mine.page = { at: now, val: first.etag || first.lastModified ? { etag: first.etag, lastModified: first.lastModified } : undefined, system: { best: system.best, unfamiliar: system.unfamiliar } };
  } else tally.errors++;

  // 2. The site's maps: those its robots file names, and the usual one.
  const robots = await ctx.rules(origin);
  const queue = [...new Set([...(robots.sitemaps ?? []), `${origin}/sitemap.xml`])].slice(0, limits.mapsPerSite);
  const candidates = [];
  let maps = 0;
  const late = () => Date.now() > (ctx.deadline ?? Infinity);
  while (queue.length && maps < limits.mapsPerSite && !late()) {
    const m = queue.shift();
    maps++;
    const kept = mine.maps[m];
    // A map that was not there is not asked for again within the week.
    if (kept?.missing && now - kept.at < 7 * DAY) continue;
    const r = await get(m, { validators: kept?.val, raw: true, maxBytes: limits.mapBytes, headers: { Accept: "application/xml,text/xml,*/*;q=0.5" } });
    if (r.robots) { tally.forbidden++; continue; }
    if (r.notModified) { tally.not_modified++; mine.maps[m] = { ...kept, at: now }; continue; }
    if (r.status === 404 || r.status === 410) { mine.maps[m] = { at: now, missing: true }; continue; }
    if (r.status !== 200 || !r.buf) continue;
    mine.maps[m] = { at: now, val: r.etag || r.lastModified ? { etag: r.etag, lastModified: r.lastModified } : undefined };
    const map = sitemapEntries(bodyText(r.buf));
    if (map.kind === "index") {
      // Newest first, and only maps about jobs.
      for (const e of map.entries.filter((x) => jobsMap(x.loc)).sort((a, b) => (b.lastmod ?? 0) - (a.lastmod ?? 0))) {
        if (Number.isFinite(e.lastmod) && now - e.lastmod > 31 * DAY) continue;
        if (!queue.includes(e.loc)) queue.push(e.loc);
      }
      continue;
    }
    for (const e of map.entries) {
      if (jobUrlScore(e.loc) < 2) continue;
      tally.listed++;
      // Already read, and unchanged since: not read again.
      const prev = mine.seen[e.loc];
      if (prev !== undefined && (e.lastmod === null || prev >= e.lastmod)) { bump(tally, "unchanged since read"); tally.listed_out++; continue; }
      const v = listing(person, { words: slugWords(e.loc), lastmod: e.lastmod }, now);
      if (!v.keep) { bump(tally, v.why); tally.listed_out++; continue; }
      candidates.push(e);
    }
  }
  // Newest first; the links on the careers page after.
  candidates.sort((a, b) => (b.lastmod ?? 0) - (a.lastmod ?? 0));
  // A site that asks for long pauses between requests is asked for fewer pages.
  const slow = (crawlDelay(robots) ?? 0) > 10;
  const pages = [...new Set([...candidates.map((c) => c.loc), ...links])].slice(0, slow ? Math.min(3, limits.pagesPerSite) : limits.pagesPerSite);

  // 3. Only those pages.
  for (const u of pages) {
    if (u === site.url) continue;
    if (late()) break;
    const r = await get(u, { headers: pageHeaders });
    if (r.robots) { tally.forbidden++; continue; }
    mine.seen[u] = now;
    if (r.status !== 200 || typeof r.text !== "string") { tally.errors++; continue; }
    tally.fetched++;
    take(r.text.slice(0, limits.pageBytes), u);
  }
  // What was seen more than five weeks ago is let go.
  for (const [u, t] of Object.entries(mine.seen)) if (now - t > 35 * DAY) delete mine.seen[u];
  return { raws, system, feeds };
}

/**
 * One feed: RSS, Atom, an XML job feed, JSON, or an open-data portal's
 * rows. `src` { url, kind: rss|atom|xml|json, source_kind, map, splitTitle }.
 * Asked "only if changed"; a feed that has not changed lists nothing.
 */
export async function readFeed(src, ctx) {
  const { get, tally, now, person } = ctx;
  const st = (ctx.state.f ??= {});
  const kept = st[src.url];
  const r = await get(src.url, { validators: kept?.val, raw: true, maxBytes: LIMITS.mapBytes, headers: { Accept: src.kind === "json" ? "application/json" : "application/rss+xml,application/atom+xml,application/xml,text/xml,*/*;q=0.5" } });
  if (r.robots) { tally.forbidden++; return []; }
  if (r.notModified) { tally.not_modified++; st[src.url] = { ...kept, at: now }; return []; }
  if (r.status !== 200 || !r.buf) { tally.errors++; return []; }
  st[src.url] = { at: now, val: r.etag || r.lastModified ? { etag: r.etag, lastModified: r.lastModified } : undefined };
  const text = bodyText(r.buf);
  let items;
  if (src.kind === "json" || /^\s*[[{]/.test(text)) {
    try { items = jsonItems(JSON.parse(text), src.map ?? {}); } catch { tally.errors++; return []; }
  } else items = feedItems(text, { splitTitle: !!src.splitTitle });
  const out = [];
  for (const it of items) {
    tally.listed++;
    const place = it.location ? readLocation(it.location, { title: it.title, remote: it.remote === true }) : null;
    const v = listing(person, { words: it.title, posted: dateOf(it.posted, now), closes: dateOf(it.closes, now), place, remote: it.remote === true }, now);
    if (!v.keep) { bump(tally, v.why); tally.listed_out++; continue; }
    out.push({ ...it, company: it.company ?? src.company ?? null, source_kind: src.source_kind ?? "feed", source: `feed:${src.kind ?? "xml"}` });
  }
  return out;
}

/**
 * One run over sites and feeds for one person. Pure apart from `get`.
 *
 *   sites  [{ key, name, url, domain }]   employers' own careers addresses
 *   feeds  [{ url, kind, source_kind, map, splitTitle, company }]
 *   held   { urls: Set(canonical), keys: Set(jobKey) } already in the queue
 *
 * Answers { postings (to save), by (tallies by source kind), systems
 * (named per site, counts), unfamiliar (hosts, counts), feedsFound }.
 */
export async function discoverRound({ sites = [], feeds = [], person, gate, state, now = Date.now(), limits = LIMITS, held = { urls: new Set(), keys: new Set() }, deadline = Infinity }) {
  const by = {};
  const tallyFor = (k) => (by[k] ??= tallyOf());
  const systems = {};
  const unfamiliar = {};
  const feedsFound = [];
  const raws = [];
  const ctxFor = (k) => ({ get: gate.get, rules: gate.rules, person, state, now, limits, tally: tallyFor(k), deadline });
  for (const site of sites.slice(0, limits.sites)) {
    if (Date.now() > deadline) break;
    const t = tallyFor("employer_site");
    t.sources++;
    const got = await readSite(site, ctxFor("employer_site")).catch(() => ({ raws: [], system: null, feeds: [] }));
    raws.push(...got.raws);
    if (got.system?.best) systems[got.system.best.name] = (systems[got.system.best.name] ?? 0) + 1;
    else if (got.system) for (const u of got.system.unfamiliar.slice(0, 1)) unfamiliar[u.host] = (unfamiliar[u.host] ?? 0) + 1;
    for (const f of got.feeds) if (!feedsFound.includes(f)) feedsFound.push(f);
  }
  for (const src of feeds.slice(0, limits.feeds)) {
    if (Date.now() > deadline) break;
    const k = src.source_kind ?? "feed";
    tallyFor(k).sources++;
    raws.push(...(await readFeed(src, ctxFor(k)).catch(() => [])));
  }
  // Normalised, judged on what each page or item says.
  const pass = [];
  for (const raw of raws) {
    const t = tallyFor(raw.source_kind ?? "feed");
    const p = normalizePosting(raw, { now });
    t.postings++;
    if (!p) { bump(t, "unreadable"); continue; }
    const v = eligible(person, p, now);
    if (!v.keep) { bump(t, v.why); continue; }
    t.eligible++;
    pass.push(p);
  }
  // One per job across sources, then what the queue already holds.
  const { kept, groups } = mergeSame(pass);
  for (const g of groups) for (const k of g.slice(1)) tallyFor(k).merged++;
  const postings = [];
  for (const p of kept) {
    const t = tallyFor(p.source_kind ?? "feed");
    const k = jobKey(p);
    if (held.urls.has(canonicalUrl(p.url)) || (k && held.keys.has(k))) { t.held++; continue; }
    // Qualified for the queue: a direct address and words enough to score.
    if (String(p.description ?? "").length < 200) { bump(t, "too little text to judge"); continue; }
    t.qualified++;
    postings.push(p);
  }
  return { postings, by, systems, unfamiliar, feedsFound };
}

/** A normalised posting as a row of the jobs table. */
export function asJobRow(p) {
  const text = p.qualifications && !String(p.description ?? "").includes(p.qualifications.slice(0, 60)) ? `${p.description}\n\nQualifications:\n${p.qualifications}` : p.description;
  return {
    url: p.url, apply_url: p.apply_url ?? p.url, title: p.title, company: p.company, location: p.location, remote: !!p.remote,
    description: String(text ?? "").slice(0, 20_000), source: `discover:${p.source_kind ?? "feed"}`, ats: null,
    posted_at: p.posted_at, status: "new",
    salary_text: p.salary?.text ?? null, salary_min: p.salary?.annual_min ?? null, salary_max: p.salary?.annual_max ?? null,
    employment_type: p.employment_type ?? [],
  };
}

// ---------------------------------------------------------------------------
// Budgets: what a run costs, and what a month of runs costs.

/**
 * A month's cost from one run's counts, for the report.
 *   run { requests, kb (from sites), db_kb (read from the database), rows (saved), minutes }
 * Supabase's free plan allows 5 GB of egress a month (its pricing page);
 * a public repository's GitHub-hosted runner minutes are not billed.
 */
export function monthly(run, { runsPerDay = 4, people = 1 } = {}) {
  const runs = runsPerDay * 30;
  const egressMb = ((run.db_kb ?? 0) * runs * people) / 1024;
  return {
    runs_a_month: runs * people,
    site_requests: Math.round((run.requests ?? 0) * runs * people),
    site_mb: Math.round(((run.kb ?? 0) * runs * people) / 1024),
    supabase_egress_mb: Math.round(egressMb),
    supabase_egress_share: `${Math.round((egressMb / 5120) * 1000) / 10}% of 5 GB`,
    actions_minutes: Math.round((run.minutes ?? 0) * runs * people),
  };
}

// ---------------------------------------------------------------------------
// The run itself

const SUPABASE_URL = process.env.SUPABASE_URL;
const ANON_KEY = process.env.SUPABASE_ANON_KEY;
const ACT_AS = process.env.AP_ACT_AS ? { "x-act-as": process.env.AP_ACT_AS } : {};
export const MODE = process.env.DISCOVER_MODE === "save" ? "save" : "report";
const BUDGET_MS = Number(process.env.BUDGET_MINUTES || 12) * 60_000;
const STATE_DIR = process.env.DISCOVER_STATE_DIR || "";
const STATE_KEY = process.env.DISCOVER_STATE_KEY || process.env.QUICK_STATE_KEY || "";
const tagOf = (id) => crypto.createHash("sha256").update(`discover:${id ?? "owner"}`).digest("hex").slice(0, 16);

async function main() {
  const started = Date.now();
  let dbKb = 0;
  const sign = await fetch(`${SUPABASE_URL}/auth/v1/token?grant_type=password`, {
    method: "POST",
    headers: { apikey: ANON_KEY, "Content-Type": "application/json" },
    body: JSON.stringify({ email: process.env.APPLYPILOT_EMAIL, password: process.env.APPLYPILOT_PASSWORD }),
  });
  if (!sign.ok) throw new Error(`Sign-in failed ${sign.status}`);
  const ACCESS = (await sign.json()).access_token;
  const db = async (path, init = {}) => {
    const res = await fetch(`${SUPABASE_URL}/rest/v1/${path}`, { ...init, headers: { apikey: ANON_KEY, ...ACT_AS, Authorization: `Bearer ${ACCESS}`, "Content-Type": "application/json", ...(init.headers || {}) } });
    const text = await res.text();
    dbKb += text.length / 1024;
    if (!res.ok) throw new Error(`DB ${res.status}`);
    return text ? JSON.parse(text) : null;
  };

  const [profile] = (await db("profile?select=autopilot,home_lat,home_lon,home_state,state&limit=1").catch(() => [])) ?? [];
  const [config] = (await db("search_config?select=titles,exclude_titles,radius_miles,include_remote,include_unknown_location,employment_types,employment_unknown,sources&limit=1").catch(() => [])) ?? [];
  if (!profile) { console.log("discover: no profile to read for; nothing done."); return; }
  const person = personFrom(profile, config ?? {});
  if (!person.titles.length) { console.log("discover: no titles chosen; nothing done."); return; }

  // Employers' own sites: those the resolver could not place on a system,
  // or placed on one with no reader (jobposting.mjs's list), longest
  // unread first, a different part each run.
  const rows = await allRows(db, "company_candidates?or=(status.eq.failed,note.ilike.*list%20not%20read*)&select=id,name,careers_url,resolved_url,note&order=checked_at.asc.nullsfirst", 20000).catch(() => []);
  hideNames(rows.map((r) => r.name));
  const turn = Math.floor(started / (6 * HOUR));
  const at = rows.length ? (turn * LIMITS.sites) % rows.length : 0;
  const sites = [...rows.slice(at), ...rows.slice(0, at)].slice(0, LIMITS.sites).map((r) => {
    const url = r.resolved_url || r.careers_url;
    let domain = null;
    try { domain = new URL(url).hostname.replace(/^www\./, ""); } catch { /* not an address */ }
    return { key: crypto.createHash("sha256").update(String(url)).digest("hex").slice(0, 20), name: r.name, url, domain };
  }).filter((s) => s.domain);
  // Feeds the person has added (discovery_sources); none until the table is there.
  const sources = (await db("discovery_sources?enabled=eq.true&select=id,url,kind,source_kind,label,field_map,split_title&limit=200").catch(() => [])) ?? [];
  const feeds = sources.map((s) => ({ id: s.id, url: s.url, kind: s.kind, source_kind: s.source_kind, map: s.field_map ?? {}, splitTitle: !!s.split_title, company: s.label ?? null }));
  hideNames(sources.map((s) => s.label).filter(Boolean));

  // What the queue already holds, for the same job from another address.
  const since = new Date(started - 60 * DAY).toISOString();
  const heldRows = await allRows(db, `jobs?found_at=gte.${encodeURIComponent(since)}&select=url,title,company,location`, 50000).catch(() => []);
  const held = { urls: new Set(heldRows.map((r) => canonicalUrl(r.url)).filter(Boolean)), keys: new Set(heldRows.map((r) => jobKey(r)).filter(Boolean)) };

  // What the last run knew, sealed; a run in a different mode starts over,
  // so a report-only run never hides a posting from the first saving run.
  const file = STATE_DIR ? `${STATE_DIR}/discover-${tagOf(process.env.AP_ACT_AS)}.bin` : "";
  let state = file && STATE_KEY && fs.existsSync(file) ? unseal(fs.readFileSync(file), STATE_KEY) : null;
  if (!state || state.mode !== MODE) state = { v: 1, mode: MODE };

  // The synthetic sites (loadtest/discover) stand in for every site's address
  // when a local server is named; nothing else can be.
  const mock = /^http:\/\/127\.0\.0\.1:\d+$/.test(process.env.DISCOVER_MOCK_SITES ?? "") ? process.env.DISCOVER_MOCK_SITES : null;
  const rewrite = mock ? (u) => { const x = new URL(u); return `${mock}/${x.protocol.replace(":", "")}/${x.host}${x.pathname}${x.search}`; } : (u) => u;
  const client = politeClient({ perHost: 2, gapMs: mock ? 0 : 1000, total: 6, userAgent: USER_AGENT, timeoutMs: 20_000, groups: [], rewrite });
  const gate = robotsGate(client, state);
  const round = await discoverRound({ sites, feeds, person, gate, state, now: started, held, deadline: started + BUDGET_MS });

  let saved = 0;
  if (MODE === "save" && round.postings.length) {
    const rowsOut = round.postings.slice(0, 150).map(asJobRow);
    for (let i = 0; i < rowsOut.length; i += 50) {
      const got = await db("jobs?on_conflict=user_id,url&select=id", { method: "POST", headers: { Prefer: "resolution=ignore-duplicates,return=representation" }, body: JSON.stringify(rowsOut.slice(i, i + 50)) }).catch(() => null);
      saved += got?.length ?? 0;
    }
    const t = round.by;
    for (const p of round.postings.slice(0, 150)) t[p.source_kind ?? "feed"].saved++;
  }
  // Each feed's own counts, for the person's list of sources.
  if (STATE_DIR && STATE_KEY) {
    fs.mkdirSync(STATE_DIR, { recursive: true });
    fs.writeFileSync(file, seal(state, STATE_KEY));
  }
  const minutes = (Date.now() - started) / 60_000;
  const run = { requests: client.counts.requests, kb: Math.round(client.counts.bytes / 1024), db_kb: Math.round(dbKb), rows: saved, minutes };
  const cost = monthly(run, { runsPerDay: Number(process.env.DISCOVER_RUNS_A_DAY || 4) });
  const summary = {
    mode: MODE, sites: Math.min(sites.length, LIMITS.sites), feeds: feeds.length, requests: client.counts.requests, not_modified: client.counts.notModified,
    conditional: client.counts.conditional, limited: client.counts.limited, refused: client.counts.refused, errors: client.counts.errors,
    max_per_host: client.counts.maxPerHost, robots: gate.counts, kb: run.kb, db_kb: run.db_kb, qualified: round.postings.length, saved,
  };
  console.log(`discover: ${JSON.stringify(summary)} in ${Math.round(minutes * 60)}s${MODE === "save" ? "" : " (report only: no posting saved)"}`);
  for (const [k, t] of Object.entries(round.by)) console.log(`  ${k}: ${JSON.stringify(t)}`);
  console.log(`  systems named on employers' pages: ${JSON.stringify(Object.values(round.systems).length)} kinds, ${Object.values(round.systems).reduce((a, b) => a + b, 0)} sites; unfamiliar hosts: ${Object.keys(round.unfamiliar).length}`);
  console.log(`  a month of such runs, for this person: ${JSON.stringify(cost)}`);
  // The run's counts, for the report; names of systems and hosts are kept in
  // the database (the person's own row), never printed.
  const ok = await db("discovery_rounds", {
    method: "POST", headers: { Prefer: "return=minimal" },
    body: JSON.stringify({
      started_at: new Date(started).toISOString(), ms: Date.now() - started, mode: MODE, sites: summary.sites, feeds: feeds.length,
      requests: summary.requests, not_modified: summary.not_modified, forbidden: gate.counts.forbidden, errors: summary.errors,
      kb: run.kb, db_kb: run.db_kb, qualified: round.postings.length, saved, by_source: round.by,
      systems: round.systems, unfamiliar: Object.fromEntries(Object.entries(round.unfamiliar).slice(0, 50)), feeds_found: round.feedsFound.length,
    }),
  }).then(() => true, () => false);
  console.log(ok ? "discover: this run's counts recorded." : "discover: this run's counts not recorded (the table is not there yet, or refused).");
}

// Run only when started itself, never when another script imports its parts.
const startedHere = process.argv[1] ? pathToFileURL(resolve(process.argv[1])).href === import.meta.url : false;
if (process.env.DISCOVER_IMPORT_ONLY !== "1" && startedHere) main().catch((e) => { console.error(`discover: not read (${String(e?.message ?? e).slice(0, 100)})`); process.exit(1); });
