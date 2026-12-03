/**
 * Discovery beyond the hiring systems already read: employers' own careers
 * sites by their public maps and the JobPosting data on their pages, the
 * hiring systems that publish their openings as a feed or a public list
 * (sysread.mjs: universities' PeopleAdmin, Taleo Business Edition, staffing
 * firms' Bullhorn and JobDiva, Breezy, Jibe, Personio), job feeds (RSS,
 * Atom, XML, JSON) from government portals, associations and niche boards,
 * and open-data portals' job rows.
 *
 * The production picture it answers (29 Nov): Workday supplies most
 * postings; Greenhouse, Lever and Ashby little near home; and about two
 * thousand employers' own sites were never placed on a system at all. For
 * those, a site that publishes a map and marks its postings up is read
 * here directly, one whose system publishes a list is read by that list,
 * and what drives a site that does neither is named (atsid.mjs) so the
 * next reader worth writing is known by count.
 *
 * In order, cheapest first:
 *   0. never a host whose own terms forbid a program (terms.mjs), whatever
 *      its robots file says and whoever added it;
 *   1. the robots file of every site, before anything else is asked of it
 *      (robots.mjs): a path it forbids is never fetched, its Crawl-delay is
 *      kept to, and an answer that points to another site is followed only
 *      after that site's own file has been asked;
 *   2. maps, lists and feeds, asked "only if changed" (their validators are
 *      kept between runs, sealed: cadence.mjs), and each asked once for
 *      everyone a run reads for;
 *   3. each listed posting judged on what the list says (prefilter.mjs:
 *      title, age, place), newest first, and against what the queue already
 *      holds (additional.mjs), before its page is fetched;
 *   4. only those pages fetched, at most two requests at once to a host and
 *      a second apart, a host that asks to wait waited for or left, and no
 *      more of a run's requests to one host than its share;
 *   5. each posting normalised (postingnorm.mjs), judged again on what its
 *      page says, and the same job from several sources made one row,
 *      the employer's own address kept (samejob.mjs).
 * No model is asked anything here; scoring is the measuring step's, later.
 *
 * Whether a run saves is decided from its own record (discogate.mjs): each
 * kind of source reports only until its report rounds have shown it sound
 * and useful, then saves what passes as "new", as every other reader does.
 * DISCOVER_MODE=report or save asks for one or the other by hand;
 * DISCOVER_SAVE=false switches saving off. A run's counts are written to
 * discovery_rounds either way (migration 20261130120000), and
 * discoreport.mjs reports them.
 *
 *   node forusers.mjs discover.mjs
 *
 * Counts only in what it prints: see quiet.mjs.
 */
import { memberActAs, signInBody } from "./enginecreds.mjs";
import { guardLogs, hideNames } from "./quiet.mjs";
import fs from "node:fs";
import crypto from "node:crypto";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { politeClient, seal, unseal } from "./cadence.mjs";
import { allowed, crawlDelay, robotsFrom, AGENT } from "./robots.mjs";
import { baseDomain, identify, systemOfUrl } from "./atsid.mjs";
import { bodyText, feedItems, feedLinks, jobUrlScore, jobsMap, jsonItems, labelledRows, newestFirstUrl, rawFromRows, sitemapEntries, slugWords } from "./jobfeed.mjs";
import { dateOf, normalizePosting, rawFromJobPosting } from "./postingnorm.mjs";
import { eligible, listing, personFrom, titleTest } from "./prefilter.mjs";
import { canonicalUrl, mergeSame } from "./samejob.mjs";
import { postedFrom } from "./postdate.mjs";
import { normalizeEmployment } from "./employment.mjs";
import { readLocation } from "./geo.mjs";
import { allRows } from "./pages.mjs";
import { neverRead } from "./terms.mjs";
import { READERS, locate } from "./sysread.mjs";
import { countedBefore, emptyHeld, heldFromSets, holderOf, pruneCounted, readBoards, remember, HELD_DAYS } from "./additional.mjs";
import { decideMode, gateFor, savesKind } from "./discogate.mjs";
import { FOCUS, HANDON_OUTCOME, OUT_OF_REACH, handOn, hotSites, hotTiers, noteOutcome, noteRound, phenomJobs, placeOfUrl, plausibleBoard, postingLinks, resting, turnOf } from "./discofocus.mjs";
// asr/d2: employer-direct discovery on pages where no system was recognised.
import { applyRoute, careerLink, microdataPostings, widgetsIn } from "./empdirect.mjs";

process.env.JOBPOSTING_IMPORT_ONLY = "1";
const { postingsIn, jobLinks, listLink } = await import("./jobposting.mjs");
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
  // Of a run's requests, the most that go to any one host, and the most
  // kilobytes a run takes from sites altogether.
  perHost: Number(process.env.DISCOVER_PER_HOST || 30),
  kb: Number(process.env.DISCOVER_KB || 80_000),
  hops: 5,
  // Sites known to be on a system that publishes its list, asked for that list every run.
  systemSites: Number(process.env.DISCOVER_SYSTEM_SITES || 60),
  genericMaps: 2,
  otherOrigins: 1,
  mapBytes: 12 * 1024 * 1024,
  pageBytes: 3 * 1024 * 1024,
};

// ---------------------------------------------------------------------------
// Answers kept for everyone a run reads for

/**
 * One site's answer, kept for the rest of the run: the second person's
 * round is given what the first person's round was told, and the site is
 * not asked again. Kept in a sealed file that lasts the run (never between
 * runs): an entry older than `ttlMs` is not used.
 *
 *   get(url, validators)  the kept answer, "not modified" where the
 *                         caller's validator is the kept one's, or null
 *   put(url, answer)      keeps a whole answer, a "not modified" with the
 *                         validator it was said of, a redirect or a "not there"
 */
export function sharedAnswers(file, key, { ttlMs = 45 * 60_000, now = () => Date.now(), maxBody = 2 * 1024 * 1024 } = {}) {
  let kept = {};
  try {
    const got = file && key && fs.existsSync(file) ? unseal(fs.readFileSync(file), key) : null;
    if (got?.a && typeof got.a === "object") kept = got.a;
  } catch { /* nothing kept */ }
  for (const [u, e] of Object.entries(kept)) if (!(now() - e.at < ttlMs)) delete kept[u];
  return {
    size: () => Object.keys(kept).length,
    get(url, validators = null) {
      const e = kept[url];
      if (!e || !(now() - e.at < ttlMs)) return null;
      if (e.status === 200 && ((validators?.etag && validators.etag === e.etag) || (validators?.lastModified && validators.lastModified === e.lastModified))) {
        return { status: 304, notModified: true, etag: e.etag ?? null, lastModified: e.lastModified ?? null };
      }
      if (e.status === 200) return e.b64 !== undefined ? { status: 200, buf: Buffer.from(e.b64, "base64"), etag: e.etag, lastModified: e.lastModified } : { status: 200, text: e.text, etag: e.etag, lastModified: e.lastModified };
      // "Not modified" was said of one validator: it answers a caller holding the same one, nobody else.
      if (e.status === 304) return (validators?.etag && validators.etag === e.etag) || (validators?.lastModified && validators.lastModified === e.lastModified) ? { status: 304, notModified: true, etag: e.etag ?? null, lastModified: e.lastModified ?? null } : null;
      return { status: e.status, location: e.location ?? undefined, refused: e.refused || undefined };
    },
    put(url, r) {
      if (!r || !file || !key) return;
      const base = { at: now(), status: r.status, etag: r.etag ?? null, lastModified: r.lastModified ?? null };
      if (r.status === 200 && r.buf && r.buf.length <= maxBody) kept[url] = { ...base, b64: Buffer.from(r.buf).toString("base64") };
      else if (r.status === 200 && typeof r.text === "string" && r.text.length <= maxBody) kept[url] = { ...base, text: r.text };
      else if (r.notModified && (r.etag || r.lastModified)) kept[url] = { ...base, status: 304 };
      else if ([301, 302, 303, 307, 308].includes(r.status) && r.location) kept[url] = { ...base, location: r.location };
      else if ([401, 403, 404, 410].includes(r.status)) kept[url] = { ...base, refused: r.refused === true };
    },
    save() {
      if (!file || !key) return;
      try { fs.writeFileSync(file, seal({ v: 1, a: kept }, key)); } catch { /* the next round asks again */ }
    },
  };
}

// ---------------------------------------------------------------------------
// The robots gate

/**
 * Whether an address is a public site's: a name with a dot in it, over
 * http(s). Never a number for an address, this machine, or a name that
 * only means something inside a network: a feed or a page is somebody
 * else's words, and an address in it is never followed to the inside of
 * the machine the run is on.
 */
export function publicAddress(raw) {
  let u;
  try { u = new URL(String(raw ?? "")); } catch { return false; }
  if (!/^https?:$/.test(u.protocol) || u.username || u.password) return false;
  const h = u.hostname.toLowerCase();
  if (!h.includes(".") || h.endsWith(".")) return false;
  if (/^\[|^[0-9.]+$|^0x/i.test(h)) return false;
  return !/(^|\.)(localhost|local|internal|intranet|lan|home|corp|localdomain|home\.arpa)$/.test(h);
}

/**
 * A fetch that asks each site's robots file first and keeps to it, over the
 * polite client (at most two at once to a host, Retry-After kept to). The
 * file is kept for a day in the state, and asked for again "only if
 * changed". `get` answers as the client does (with `url`, where the answer
 * came from after any redirects), or with status 0 and why nothing was
 * asked: { robots: true } for an address a file forbids (`unreachable`
 * where the file could not be had), { terms: true } for a host whose terms
 * forbid a program, { budget: true } once the run's share is spent.
 *
 * An answer that points to another address is followed here, one step at a
 * time, each step put to the same questions: its site's own robots file is
 * asked before its page is.
 *
 * `opts.tally` is the kind of source asking: what was asked for it, and
 * what came of it, is counted there too (`tally.http`, as the client counts).
 *
 * Every request leaves through `send`, which checks it once more against
 * the file it was allowed by; `counts.violations` is how often that second
 * check disagreed, and is 0 unless this gate is wrong.
 */
export function robotsGate(client, state, { now = () => Date.now(), sleep = (ms) => new Promise((r) => setTimeout(r, ms)), agent = AGENT, limits = {}, share = null, never = neverRead } = {}) {
  state.r ??= {};
  const parsed = new Map();
  const known = new Map();
  const nextAt = new Map();
  const perHost = new Map();
  const counts = { forbidden: 0, robots_read: 0, robots_kept: 0, delayed_ms: 0, unreachable: 0, terms: 0, over_budget: 0, shared: 0, redirects: 0, violations: 0 };
  const spent = (host) => {
    if (limits.requests && client.counts.requests >= limits.requests) return true;
    if (limits.kb && client.counts.bytes / 1024 >= limits.kb) return true;
    return !!limits.perHost && (perHost.get(host) ?? 0) >= limits.perHost;
  };
  const send = async (url, opts) => {
    const u = new URL(url);
    if (u.pathname !== "/robots.txt") {
      const file = known.get(u.origin);
      if (!file || !allowed(file, url, agent) || never(url)) { counts.violations++; return { status: 0, robots: true }; }
    }
    perHost.set(u.host, (perHost.get(u.host) ?? 0) + 1);
    return client.get(url, opts);
  };
  async function rules(origin, t = null) {
    if (parsed.has(origin)) return parsed.get(origin);
    const p = (async () => {
      const kept = state.r[origin];
      if (kept && now() - kept.at < DAY) {
        counts.robots_kept++;
        return robotsFrom(kept.status, kept.text);
      }
      const address = `${origin}/robots.txt`;
      let r = share?.get(address, kept?.val) ?? null;
      if (r) counts.shared++;
      else {
        r = await send(address, { validators: kept?.val, headers: { Accept: "text/plain,*/*;q=0.5" }, tally: t?.http });
        share?.put(address, r);
      }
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
    })().then((file) => { known.set(origin, file); return file; });
    parsed.set(origin, p);
    return p;
  }
  async function get(url, opts = {}) {
    const { tally: t = null, ...rest } = opts;
    const bump = (k) => { counts[k]++; if (t) t[k] = (t[k] ?? 0) + 1; };
    let at = url;
    for (let hop = 0; hop <= (limits.hops ?? 5); hop++) {
      let u;
      try { u = new URL(at); } catch { return { status: 0, error: "address" }; }
      if (!publicAddress(at)) return { status: 0, error: "address" };
      if (never(at)) { bump("terms"); return { status: 0, terms: true }; }
      // Over the run's share: not even a new site's robots file is asked for.
      if (!parsed.has(u.origin) && spent(u.host)) { bump("over_budget"); return { status: 0, budget: true }; }
      const robots = await rules(u.origin, t);
      if (!allowed(robots, at, agent)) {
        bump("forbidden");
        if (robots.none) bump("unreachable");
        return { status: 0, robots: true, unreachable: !!robots.none };
      }
      const plain = !rest.method || rest.method === "GET";
      let r = plain ? share?.get(at, rest.validators) ?? null : null;
      if (r) {
        bump("shared");
        // Kept as it was first asked for: handed back as this caller asks for it.
        if (rest.raw && !r.buf && typeof r.text === "string") r = { ...r, buf: Buffer.from(r.text) };
        else if (!rest.raw && r.buf && typeof r.text !== "string") r = { ...r, text: bodyText(r.buf) };
      } else {
        if (spent(u.host)) { bump("over_budget"); return { status: 0, budget: true }; }
        const delay = crawlDelay(robots, agent);
        if (delay) {
          const due = nextAt.get(u.host) ?? 0;
          const wait = due - now();
          nextAt.set(u.host, Math.max(now(), due) + delay * 1000);
          if (wait > 0) { counts.delayed_ms += wait; await sleep(wait); }
        }
        r = await send(at, { ...rest, redirect: "manual", tally: t?.http });
        if (plain) share?.put(at, r);
      }
      if (r.location && [301, 302, 303, 307, 308].includes(r.status)) {
        bump("redirects");
        try { at = new URL(r.location, at).href; } catch { return { status: 0, error: "address" }; }
        continue;
      }
      return { ...r, url: at };
    }
    return { status: 0, error: "redirects" };
  }
  return { get, rules, counts, client };
}

// ---------------------------------------------------------------------------
// Reading one employer's site

const pageHeaders = { Accept: "text/html,application/xhtml+xml;q=0.9,*/*;q=0.5" };
const feedHeaders = { Accept: "application/rss+xml,application/atom+xml,application/xml,text/xml,*/*;q=0.5" };
const valOf = (r) => (r.etag || r.lastModified ? { etag: r.etag, lastModified: r.lastModified } : undefined);
const blocked = (r) => !!(r?.robots || r?.terms || r?.budget);

/** A fresh tally for one kind of source. */
export const tallyOf = () => ({
  sources: 0, listed: 0, listed_out: 0, fetched: 0, postings: 0, eligible: 0, out: {}, merged: 0, held: 0, qualified: 0, saved: 0, not_modified: 0, errors: 0, forbidden: 0,
  // For the gate and the report: readers stopped by their own error, lists
  // that could not be read, and what of the postings read was additional.
  crashed: 0, unreadable: 0, dup_source: 0, dup_own: 0, dup_round: 0, counted_before: 0, additional: 0, additional_eligible: 0, sites: {}, http: {},
});
const bump = (t, why) => { t.out[why] = (t.out[why] ?? 0) + 1; };

/** The text of a page's own main part, where it marks one; "" where it does not. */
function mainText(html) {
  const page = String(html ?? "").replace(/<(script|style|noscript|nav|header|footer|form)\b[\s\S]*?<\/\1>/gi, " ");
  const m = page.match(/<main\b[^>]*>([\s\S]*?)<\/main>/i) ?? page.match(/<article\b[^>]*>([\s\S]*?)<\/article>/i) ?? page.match(/<[a-z]+\b[^>]*(?:id=["']main-content["']|role=["']main["'])[^>]*>([\s\S]*)/i);
  if (!m) return "";
  return m[1].replace(/<(br|\/p|\/li|\/div|\/h\d|\/tr)\s*\/?>/gi, "\n").replace(/<[^>]+>/g, " ").replace(/&nbsp;/g, " ").replace(/&amp;/g, "&").replace(/[ \t]+/g, " ").replace(/\n\s*\n+/g, "\n").trim().slice(0, 12_000);
}

/**
 * A listed posting filled in from its own page: its JobPosting data where
 * the page carries it, else its labelled rows (jobfeed.mjs), else the text
 * of the page's own main part. Only what the list left out is taken.
 */
export function completeFrom(raw, html, url, now = Date.now()) {
  const out = { ...raw };
  const fill = (k, v) => { if ((out[k] === null || out[k] === undefined || out[k] === "") && v !== null && v !== undefined && v !== "") out[k] = v; };
  const longer = (v) => { if (String(v ?? "").length > String(out.description ?? "").length) out.description = v; };
  const p = postingsIn(html)[0];
  if (p) {
    const j = rawFromJobPosting(p, url, raw.company);
    for (const k of ["location", "country", "posted", "closes", "employment", "salary", "id"]) fill(k, j[k]);
    if (j.remote === true) out.remote = true;
    longer(j.description);
    out.jsonld = p;
  } else {
    const rows = rawFromRows(labelledRows(html));
    for (const k of ["location", "posted", "closes", "employment", "salary", "qualifications", "id"]) fill(k, rows[k]);
    longer(rows.description);
    if (String(out.description ?? "").length < 200) longer(mainText(html));
  }
  if (!out.posted) out.posted = postedFrom(html, now)?.at ?? null;
  return out;
}

/** A posting's page kept for the rest of the round, by its one address (a few hundred at most). */
function keepPage(ctx, url, html, at) {
  if (!ctx.pages || ctx.pages.size >= 400) return;
  const k = canonicalUrl(url);
  if (k) ctx.pages.set(k, { html, url: at });
}

/**
 * A list's entries (jobfeed.mjs's fields) to raw postings: each judged on
 * what the list says, newest first; one the queue already holds is not
 * looked at again; one that names no place, or carries too little text to
 * judge, is filled in from its own page (at most `pages` of them).
 *
 *   src   { source_kind, source, company, ats, employer_domain }
 *   seen  { address: when its page was read } so a page is read once a week
 */
export async function takeItems(items, src, ctx, { complete = true, pages = ctx.limits?.pagesPerSite ?? 10, seen = null } = {}) {
  const { tally, person, now } = ctx;
  const out = [];
  // Wanted entries whose pages were over this round's share: the caller
  // asks for the list again next run, so they are not lost with it unchanged.
  out.left = 0;
  const when = (it) => dateOf(it.posted, now) ?? 0;
  let fetched = 0;
  for (const it of [...items].sort((a, b) => when(b) - when(a))) {
    tally.listed++;
    const place = it.location ? readLocation(it.location, { title: it.title, remote: it.remote === true }) : null;
    const v = listing(person, { words: it.title, posted: dateOf(it.posted, now), closes: dateOf(it.closes, now), place, remote: it.remote === true, types: it.employment ? normalizeEmployment(it.employment) : null }, now);
    if (!v.keep) { bump(tally, v.why); tally.listed_out++; continue; }
    let raw = { ...it, company: it.company ?? src.company ?? null, source_kind: src.source_kind ?? "feed", source: src.source ?? `feed:${src.kind ?? "xml"}`, ats: src.ats ?? null, employer_domain: src.employer_domain ?? null, site_key: src.site_key ?? null };
    // Its own page only where the list left out its place or its text, its
    // title is one that is wanted (a whole title, unlike an address's
    // words, decides), and the queue does not hold it already.
    const thin = !complete || !it.location || String(it.description ?? "").length < 200;
    if (thin && /^https?:\/\//i.test(String(it.url ?? "")) && titleTest(person, it.title).keep && !holderOf({ ...raw, ids: [raw.id].filter(Boolean) }, ctx.held, ctx.boards)) {
      // A page this round has read already (the employer's own site lists it too) is not asked for twice.
      const had = ctx.pages?.get(canonicalUrl(it.url));
      if (had) raw = completeFrom(raw, had.html, had.url, now);
      else {
        if (seen && now - (seen[it.url] ?? -Infinity) < 7 * DAY) { bump(tally, "read within the week"); tally.listed_out++; continue; }
        if (!(fetched < pages && Date.now() <= (ctx.deadline ?? Infinity))) out.left++;
        else {
          fetched++;
          const r = await ctx.get(it.url, { headers: pageHeaders, tally });
          if (seen && !blocked(r)) seen[it.url] = now;
          if (r.status === 200 && typeof r.text === "string") {
            tally.fetched++;
            const html = r.text.slice(0, ctx.limits?.pageBytes ?? LIMITS.pageBytes);
            keepPage(ctx, it.url, html, r.url ?? it.url);
            raw = completeFrom(raw, html, r.url ?? it.url, now);
          } else if (!blocked(r) && r.status !== 404 && r.status !== 410) tally.errors++;
        }
      }
    }
    out.push(raw);
  }
  return out;
}

/**
 * A list or a feed asked "only if changed", its validators kept in `store`;
 * `keep` keeps a small body too. One that was not there is not asked for
 * again within the week, unless `again` (a source a person added is asked
 * every run: they may have mended it).
 */
function lister(ctx, store, { again = false } = {}) {
  return async (url, { headers = feedHeaders, keep = false } = {}) => {
    const kept = store[url];
    if (!again && kept?.missing && ctx.now - kept.at < 7 * DAY) return { status: 404, missing: true };
    const r = await ctx.get(url, { validators: kept?.val, raw: true, maxBytes: ctx.limits?.mapBytes ?? LIMITS.mapBytes, headers, tally: ctx.tally });
    if (blocked(r)) return { status: 0, blocked: true };
    if (r.notModified) { ctx.tally.not_modified++; store[url] = { ...kept, at: ctx.now }; return { status: 304, notModified: true, text: keep ? kept?.text : undefined }; }
    if (!again && (r.status === 404 || r.status === 410)) { store[url] = { at: ctx.now, missing: true }; return { status: r.status, missing: true }; }
    if (r.status !== 200 || !r.buf) { ctx.tally.errors++; return { status: r.status ?? 0 }; }
    const text = bodyText(r.buf);
    store[url] = { at: ctx.now, val: valOf(r), ...(keep ? { text: text.slice(0, 32768) } : {}) };
    return { status: 200, text };
  };
}

/** A system's own list read (sysread.mjs), under the kind of source it counts as. */
async function readSystem(name, where, site, ctx, mine, kind = null) {
  const reader = READERS[name];
  const k = kind ?? reader.kind;
  const t = ctx.tallyFor(k);
  t.sources++;
  const sctx = { ...ctx, tally: t };
  const got = await reader.read(where, site, { list: lister(sctx, (mine.lists ??= {})) });
  if (got.answer?.unreadable) t.unreadable++;
  const out = await takeItems(got.items ?? [], { source_kind: k, source: `system:${name}`, company: site.name ?? null, ats: name, employer_domain: site.domain ?? null, site_key: site.key ?? null }, sctx, { complete: got.complete !== false, seen: (mine.seen ??= {}) });
  if (out.left) for (const kept of Object.values(mine.lists)) delete kept.val;
  return out;
}

// Maps that are plainly about something else.
const NOT_JOBS = /(blog|news|product|post|article|press|event|categor|tag|author|image|video|media|store|shop|recipe|location)/i;

/**
 * One employer's site: its careers page, the list its hiring system
 * publishes where there is one, its maps, and the postings they list that
 * could be wanted.
 *
 *   site   { key, name, url, domain, system (the resolver's word for what
 *            it runs on), systemUrl }
 *   ctx    { get (robotsGate's), rules, person, state, now, limits, tally,
 *            tallyFor, held, boards }
 *
 * Answers { raws: [raw postings], system: identify()'s answer, feeds:
 * [found feed addresses], outcome: where the site's reading ended }.
 */
export async function readSite(site, ctx) {
  const { get, person, now, limits, tally } = ctx;
  const st = (ctx.state.s ??= {});
  const mine = (st[site.key ?? site.url] ??= { maps: {}, seen: {} });
  mine.lists ??= {};
  // Who the site is, so a site that shows something wanted can be read
  // again on its own cadence (discofocus.mjs), not only on its turn.
  if (!site.listOnly && site.url) mine.site = { name: site.name ?? mine.site?.name ?? null, url: site.url, domain: site.domain ?? null, id: site.id ?? mine.site?.id ?? null };
  const raws = [];
  // asr/d2 (empdirect.mjs): microdata, embedded widgets, the careers link,
  // each posting's own application route. `limits.empdirect` false or
  // DISCOVER_EMPDIRECT=false: as before. `via` is how a posting was reached.
  const direct = limits.empdirect !== false && process.env.DISCOVER_EMPDIRECT !== "false";
  // A widget's board is taken only where its name looks like the employer's
  // (the resolver's rule); Workday tenants and Paylocity's numbers are codes.
  const widgetUrls = new Set();
  const widgetsOf = (h, s) => widgetsIn(h).filter((w) => ["workday", "paylocity"].includes(w.system) || plausibleBoard(s.name, w.system, w.token)).slice(0, 4).map((w) => { widgetUrls.add(w.url); return w.url; });
  const byWidget = (sys) => !!sys?.best?.urls?.some((u) => widgetUrls.has(u));
  const take = (html, url, via = null) => {
    const ld = postingsIn(html).map((p) => [p, "jsonld"]);
    const md = direct && !ld.length ? microdataPostings(html).map((p) => [p, "microdata"]) : [];
    const found = [...ld, ...md];
    for (const [p, how] of found) {
      const raw = rawFromJobPosting(p, url, site.name);
      if (!raw.posted) raw.posted = postedFrom(html, now)?.at ?? null;
      if (direct && raw.apply_url !== null) {
        // The page's own "Apply" link speaks for its posting only where the
        // page carries that one posting and is the posting's own page.
        const own = found.length === 1 && canonicalUrl(raw.url) === canonicalUrl(url);
        const route = applyRoute(p, url, own ? html : "");
        if (route.how !== "posting_page") { raw.apply_url = route.url; tally.apply_route = { ...(tally.apply_route ?? {}), [route.how]: (tally.apply_route?.[route.how] ?? 0) + 1 }; }
      }
      raws.push({ ...raw, source_kind: "employer_site", source: "jobposting", employer_domain: site.domain, site_key: site.key ?? null, ...(direct ? { via: via ?? how } : {}) });
    }
  };
  let handon = null;
  // A read cut short by the run's deadline or its request budget says
  // nothing about what the site holds: it is not counted as empty.
  const budgetAt = tally.over_budget ?? 0;
  const end = (outcome, system = null, feeds = []) => {
    tally.sites[outcome] = (tally.sites[outcome] ?? 0) + 1;
    // asr/d2: by which way this site yielded something: postings read, or
    // its board handed to the reader of its system.
    if (direct) {
      const m = raws.length ? raws[0].via ?? (byWidget(system) ? "widget" : "system_list")
        : handon && (handon.how === "board" || handon.how === "note") ? (byWidget(system) ? "widget" : "page_address") : null;
      if (m) tally.direct = { ...(tally.direct ?? {}), [m]: (tally.direct?.[m] ?? 0) + 1 };
    }
    if (site.hot) tally.hot = (tally.hot ?? 0) + 1;
    mine.read = now;
    if (!late() && (tally.over_budget ?? 0) === budgetAt) noteOutcome(mine, outcome);
    return { raws, system, feeds, outcome, handon };
  };
  const late = () => Date.now() > (ctx.deadline ?? Infinity);
  let system = null;
  let feeds = [];
  let links = [];
  let html = null;
  try { new URL(site.url); } catch { return end("not an address"); }

  // 0. A site already known to be on a system that publishes its list is
  // asked for that list alone, every run: one request, "only if changed".
  if (site.listOnly && mine.sys?.where && READERS[mine.sys.name]) {
    raws.push(...(await readSystem(mine.sys.name, mine.sys.where, site, ctx, mine)));
    return end("its system's own list read", mine.page?.system ?? null, []);
  }

  // 1. The careers page itself, "only if changed"; unchanged, what it said
  // last time stands. `base` is where it was answered from.
  const first = await get(site.url, { headers: pageHeaders, validators: mine.page?.val, tally });
  let base = first.url ?? site.url;
  let stop = null;
  if (first.terms) stop = "its terms forbid programs";
  else if (first.robots) stop = first.unreachable ? "its robots file could not be had" : "its robots file forbids the page";
  else if (first.budget) stop = "left for a later run";
  else if (first.notModified) {
    tally.not_modified++;
    system = mine.page?.system ?? null;
    base = mine.page?.base ?? base;
  } else if (first.status === 200 && typeof first.text === "string") {
    tally.fetched++;
    html = first.text.slice(0, limits.pageBytes);
    system = identify({ url: base, html, extra: direct ? widgetsOf(html, site) : [] });
    feeds = feedLinks(html, base);
    take(html, base);
    links = jobLinks(html, base, person.titles, person.excludes);
    mine.page = { at: now, val: valOf(first), system: { best: system.best, unfamiliar: system.unfamiliar }, base };
  } else {
    tally.errors++;
    stop = first.refused ? "refused the visit" : first.status === 404 || first.status === 410 ? "its page is not there" : "no answer, or an error";
  }
  // Nothing more is asked of a site that may not be read, could not say
  // what it allows, or refused the visit: a refusal is never read past.
  if (stop && (first.terms || first.unreachable || first.budget || first.refused)) return end(stop, system, feeds);

  // 2. Its hiring system's own list, where the system publishes one.
  // (Where the page itself could not be read, the resolver's word for the
  // system, and where it is, still leads to the system's own list.)
  const named = system?.best?.name ?? site.system ?? null;
  if (named && READERS[named] && (!stop || site.systemUrl)) {
    const where = html !== null || !mine.sys
      ? locate(named, { pageUrl: base, urls: [...(system?.best?.urls ?? []), ...(site.systemUrl ? [site.systemUrl] : [])], html: html ?? "" })
      : mine.sys.where;
    if (where) {
      mine.sys = { name: named, where };
      mine.site = { name: site.name ?? null, url: site.url, domain: site.domain ?? null };
      raws.push(...(await readSystem(named, where, site, ctx, mine)));
      return end("its system's own list read", system, feeds);
    }
  }

  // 3. One press further in: a landing page with nothing on it but a way
  // to the list. Not where a known system is named: its list is its own.
  let listed = 0;
  let same = first.notModified ? 1 : 0;

  // 2b. A Phenom career site (the employer's own site, which no reader
  // here asks for its list): its openings are written into its own page's
  // data, the search's first page; the person's titles are asked of the
  // site's own search, two at most (discofocus.mjs phenomJobs).
  if (!stop && !late() && ((html !== null && (system?.best?.name === "phenom" || /phApp\.ddo\s*=/.test(html))) || (html === null && mine.phenom))) {
    let items = html !== null ? phenomJobs(html, base) : [];
    let listAt = items.length ? base : mine.phenom ?? null;
    if (!items.length && html !== null && !listAt) {
      const list = listLink(html, base);
      if (list && list !== base && !neverRead(list)) listAt = list;
    }
    if (!items.length && listAt) {
      const r = await get(listAt, { headers: pageHeaders, tally });
      if (r.status === 200 && typeof r.text === "string") {
        tally.fetched++;
        listAt = r.url ?? listAt;
        items = phenomJobs(r.text.slice(0, limits.pageBytes), listAt);
      } else if (!blocked(r) && r.status !== 404 && r.status !== 410) tally.errors++;
    }
    if (items.length || listAt) {
      let u = null;
      try { u = new URL(listAt ?? base); } catch { /* not an address */ }
      for (const t of u && /search/i.test(u.pathname) ? person.titles.slice(0, 2) : []) {
        if (late()) break;
        u.searchParams.set("keywords", t);
        const r = await get(u.href, { headers: pageHeaders, tally });
        if (r.status !== 200 || typeof r.text !== "string") continue;
        tally.fetched++;
        for (const it of phenomJobs(r.text.slice(0, limits.pageBytes), u.href)) if (!items.some((x) => x.id === it.id)) items.push(it);
      }
    }
    if (items.length) {
      mine.phenom = listAt ?? base;
      raws.push(...(await takeItems(items, { source_kind: "employer_site", source: "phenom", company: site.name ?? null, employer_domain: site.domain ?? null, site_key: site.key ?? null }, ctx, { seen: mine.seen })));
      return end(raws.length ? "postings read" : "listed, none could be wanted or none read", system, feeds);
    }
  }
  let viaCareer = false;
  if (html !== null && !raws.length && !links.length && !system?.best) {
    let list = listLink(html, base);
    if (!list && direct) { list = careerLink(html, base); viaCareer = !!list; }
    if (list && list !== base && !neverRead(list) && !late()) {
      const kept = mine.lists[list];
      const r = await get(list, { headers: pageHeaders, validators: kept?.val, tally });
      if (r.notModified) { tally.not_modified++; same++; mine.lists[list] = { ...kept, at: now }; }
      else if (r.status === 200 && typeof r.text === "string") {
        tally.fetched++;
        const page = r.text.slice(0, limits.pageBytes);
        const at = r.url ?? list;
        mine.lists[list] = { at: now, val: valOf(r) };
        take(page, at, viaCareer ? "career_link" : null);
        links = jobLinks(page, at, person.titles, person.excludes);
        for (const f of feedLinks(page, at)) if (!feeds.includes(f)) feeds.push(f);
        const sys2 = identify({ url: at, html: page, extra: direct ? widgetsOf(page, site) : [] });
        if (sys2.best) {
          system = sys2;
          mine.page.system = { best: sys2.best, unfamiliar: sys2.unfamiliar };
          const where = READERS[sys2.best.name] ? locate(sys2.best.name, { pageUrl: at, urls: sys2.best.urls ?? [], html: page }) : null;
          if (where) {
            mine.sys = { name: sys2.best.name, where };
            mine.site = { name: site.name ?? null, url: site.url, domain: site.domain ?? null };
            raws.push(...(await readSystem(sys2.best.name, where, site, ctx, mine)));
            return end("its system's own list read", system, feeds);
          }
        }
        html = `${html}\n${page}`;
        base = at;
      } else if (!blocked(r)) tally.errors++;
    }
  }
  links = links.filter((u) => !(now - (mine.seen[u] ?? -Infinity) < 7 * DAY));
  // A link whose address names a place out of reach is not followed.
  links = links.filter((u) => {
    const place = placeOfUrl(u);
    const v = place ? listing(person, { place }, now) : null;
    if (v && !v.keep) { bump(tally, v.why); return false; }
    return true;
  }).slice(0, limits.pagesPerSite);

  // 4. The site's maps: those its robots file names, and the usual one;
  // then those of the employer's other addresses its page links to (its
  // careers or jobs site), where its own listed nothing.
  let origin;
  try { origin = new URL(base).origin; } catch { return end(stop ?? "not an address", system, feeds); }
  const candidates = [];
  const readMaps = async (o) => {
    const robots = await ctx.rules(o, tally);
    const queue = [...new Set([...(robots.sitemaps ?? []), `${o}/sitemap.xml`])].slice(0, limits.mapsPerSite);
    let maps = 0;
    while (queue.length && maps < limits.mapsPerSite && !late()) {
      const m = queue.shift();
      maps++;
      const kept = mine.maps[m];
      // A map that was not there is not asked for again within the week.
      if (kept?.missing && now - kept.at < 7 * DAY) continue;
      const r = await get(m, { validators: kept?.val, raw: true, maxBytes: limits.mapBytes, headers: { Accept: "application/xml,text/xml,*/*;q=0.5" }, tally });
      if (blocked(r)) continue;
      if (r.notModified) { tally.not_modified++; same++; mine.maps[m] = { ...kept, at: now }; continue; }
      if (r.status === 404 || r.status === 410) { mine.maps[m] = { at: now, missing: true }; continue; }
      if (r.status !== 200 || !r.buf) continue;
      mine.maps[m] = { at: now, val: valOf(r) };
      const map = sitemapEntries(bodyText(r.buf));
      if (map.kind === "index") {
        // Newest first, and only maps about jobs; where a map of maps names
        // none for jobs, its newest few of whatever else it has (pages are
        // often listed under a name that says nothing).
        const fresh = map.entries.filter((e) => !(Number.isFinite(e.lastmod) && now - e.lastmod > 31 * DAY)).sort((a, b) => (b.lastmod ?? 0) - (a.lastmod ?? 0));
        const about = fresh.filter((x) => jobsMap(x.loc));
        const follow = about.length ? about : fresh.filter((x) => !NOT_JOBS.test(x.loc)).slice(0, limits.genericMaps ?? 0);
        for (const e of follow) if (!queue.includes(e.loc) && !mine.maps[e.loc]?.missing) queue.push(e.loc);
        continue;
      }
      for (const e of map.entries) {
        if (jobUrlScore(e.loc) < 2) continue;
        tally.listed++;
        listed++;
        // Already read, and unchanged since: not read again.
        const prev = mine.seen[e.loc];
        if (prev !== undefined && (e.lastmod === null || prev >= e.lastmod)) { bump(tally, "unchanged since read"); tally.listed_out++; continue; }
        // The place its address names, where it names one (discofocus.mjs slugPlace).
        const v = listing(person, { words: slugWords(e.loc), lastmod: e.lastmod, place: placeOfUrl(e.loc) }, now);
        if (!v.keep) { bump(tally, v.why); tally.listed_out++; continue; }
        candidates.push(e);
      }
    }
    return robots;
  };
  const robots = await readMaps(origin);
  if (!listed && !raws.length && !links.length && html !== null && !late()) {
    // The employer's own other addresses, as its page names them: never a guess.
    const mineBase = baseDomain(new URL(origin).hostname);
    const others = [];
    for (const m of html.matchAll(/<a\b[^>]*href=["'](https?:\/\/[^"'#\s]+)["']/gi)) {
      let u;
      try { u = new URL(m[1].replace(/&amp;/g, "&")); } catch { continue; }
      if (u.origin === origin || baseDomain(u.hostname) !== mineBase || systemOfUrl(u.href) || neverRead(u.href)) continue;
      if (!/^(careers?|jobs?|work|join|employment|apply|talent|hiring)\b/i.test(u.hostname) && !/\/(careers?|jobs?|employment|openings)\b/i.test(u.pathname)) continue;
      if (!others.includes(u.origin)) others.push(u.origin);
    }
    for (const o of others.slice(0, limits.otherOrigins ?? 0)) await readMaps(o);
  }
  // Newest first; the links on the careers page after.
  candidates.sort((a, b) => (b.lastmod ?? 0) - (a.lastmod ?? 0));
  // A site that asks for long pauses between requests is asked for fewer pages.
  const slow = (crawlDelay(robots) ?? 0) > 10;
  const pages = [...new Set([...candidates.map((c) => c.loc), ...links])].slice(0, slow ? Math.min(3, limits.pagesPerSite) : limits.pagesPerSite);
  const fromMap = new Set(candidates.map((c) => c.loc));

  // 5. Only those pages; one the queue already holds by its address is not asked for.
  for (const u of pages) {
    if (u === site.url || u === base) continue;
    if (late()) break;
    if (holderOf({ url: u }, ctx.held, ctx.boards)) { mine.seen[u] = now; bump(tally, "already held, not fetched"); continue; }
    const r = await get(u, { headers: pageHeaders, tally });
    if (blocked(r)) continue;
    mine.seen[u] = now;
    if (r.status !== 200 || typeof r.text !== "string") { tally.errors++; continue; }
    tally.fetched++;
    const page = r.text.slice(0, limits.pageBytes);
    keepPage(ctx, u, page, r.url ?? u);
    take(page, r.url ?? u, !direct ? null : fromMap.has(u) ? "sitemap" : viaCareer ? "career_link" : "links");
  }
  // 6. A feed of its openings the page itself offers: published to be read.
  for (const f of feeds.slice(0, 1)) {
    if (late() || neverRead(f)) break;
    const got = await readFeed({ url: f, kind: "rss", source_kind: "employer_site", company: site.name }, ctx, mine.lists);
    raws.push(...got.map((x) => ({ ...x, employer_domain: site.domain, site_key: site.key ?? null, ...(direct ? { via: "feed" } : {}) })));
  }
  // What was seen more than five weeks ago is let go.
  for (const [u, t] of Object.entries(mine.seen)) if (now - t > 35 * DAY) delete mine.seen[u];
  // A known system discover does not read: the job that reads it is handed
  // the site, where the page gives the system's address (discofocus.mjs).
  if (!stop && !raws.length && !listed && !links.length && system?.best && READERS[system.best.name]) return end("its system's list not found on the page", system, feeds);
  if (!stop && !raws.length && !listed && !links.length && system?.best) {
    handon = { ...handOn(system.best, { name: site.name, note: site.note }, ctx.boards), system: system.best.name, id: site.id ?? null };
    return end(HANDON_OUTCOME[handon.how], system, feeds);
  }
  const outcome = stop ?? (raws.length ? "postings read"
    : listed || links.length ? "listed, none could be wanted or none read"
    : same ? "not changed since read"
    : html !== null && postingLinks(html, base) ? "links to postings, none for a wanted title"
    : "nothing listed: no map of postings, no links, no data");
  return end(outcome, system, feeds);
}

/**
 * One feed: RSS, Atom, an XML job feed, JSON, or an open-data portal's
 * rows. `src` { url, kind: rss|atom|xml|json, source_kind, map, splitTitle }.
 * Asked "only if changed"; a feed that has not changed lists nothing. An
 * open-data portal's rows are asked newest first. `store` is where its
 * validators are kept (the run's state by default).
 */
export async function readFeed(src, ctx, store = null) {
  const { tally } = ctx;
  const st = store ?? (ctx.state.f ??= {});
  const address = newestFirstUrl(src.url, src.map?.posted);
  const r = await lister(ctx, st, { again: store === null })(address, { headers: src.kind === "json" ? { Accept: "application/json" } : feedHeaders });
  if (typeof r.text !== "string") return [];
  let items;
  if (src.kind === "json" || /^\s*[[{]/.test(r.text)) {
    try { items = jsonItems(JSON.parse(r.text), src.map ?? {}); } catch { tally.errors++; tally.unreadable++; return []; }
  } else {
    items = feedItems(r.text, { splitTitle: !!src.splitTitle });
    // An answer that is no feed at all (a page, a sign-in) is a list that could not be read.
    if (!items.length && !/<(rss|feed|channel|urlset|source|jobs?)\b/i.test(r.text.slice(0, 4000))) tally.unreadable++;
  }
  const out = await takeItems(items, { source_kind: src.source_kind ?? "feed", source: `feed:${src.kind ?? "xml"}`, company: src.company ?? null, kind: src.kind }, ctx, { seen: (ctx.state.p ??= {}) });
  if (out.left && st[address]) delete st[address].val;
  return out;
}

/**
 * One run over sites and feeds for one person. Pure apart from `get`.
 *
 *   sites      [{ key, name, url, domain, system, systemUrl }]  employers' own careers addresses
 *   feeds      [{ url, kind, source_kind, map, splitTitle, company }]
 *   held       { urls: Set(canonical), keys: Set(jobKey) } already in the queue, or
 *   heldIndex  additional.mjs's memory of the queue (address, number, role-employer-place)
 *   boards     additional.mjs's readBoards(): what the known-system readers read for this person
 *
 * Answers { postings (to save), by (tallies by source kind), run (the
 * run's own audit, for the gate), systems (named per site, counts),
 * unfamiliar (hosts, counts), feedsFound }.
 */
export async function discoverRound({ sites = [], feeds = [], person, gate, state, now = Date.now(), limits = LIMITS, held = { urls: new Set(), keys: new Set() }, heldIndex = null, boards = null, deadline = Infinity }) {
  const by = {};
  const tallyFor = (k) => (by[k] ??= tallyOf());
  const index = heldIndex ?? heldFromSets(held, now);
  const systems = {};
  const unfamiliar = {};
  const feedsFound = [];
  const raws = [];
  const handons = [];
  const pages = new Map();
  // asr/d2: the same switch readSite keeps (empdirect.mjs).
  const directOn = limits.empdirect !== false && process.env.DISCOVER_EMPDIRECT !== "false";
  const ctxFor = (k) => ({ get: gate.get, rules: gate.rules, person, state, now, limits, tally: tallyFor(k), tallyFor, deadline, held: index, boards, pages });
  for (const site of sites.slice(0, limits.sites)) {
    if (Date.now() > deadline) break;
    const t = tallyFor("employer_site");
    t.sources++;
    const got = await readSite(site, ctxFor("employer_site")).catch(() => { t.crashed++; return { raws: [], system: null, feeds: [] }; });
    raws.push(...got.raws);
    if (got.handon) handons.push(got.handon);
    if (got.system?.best) systems[got.system.best.name] = (systems[got.system.best.name] ?? 0) + 1;
    else if (got.system) for (const u of got.system.unfamiliar.slice(0, 1)) unfamiliar[u.host] = (unfamiliar[u.host] ?? 0) + 1;
    for (const f of got.feeds) if (!feedsFound.includes(f)) feedsFound.push(f);
  }
  for (const src of feeds.slice(0, limits.feeds)) {
    if (Date.now() > deadline) break;
    // A source that is a known system's address is read by that system's own list.
    const sys = systemOfUrl(src.url)?.name;
    const where = sys && READERS[sys] ? locate(sys, { pageUrl: src.url, urls: [src.url], html: "" }) : null;
    const k = where && (!src.source_kind || src.source_kind === "feed") ? READERS[sys].kind : src.source_kind ?? "feed";
    if (where) {
      const mine = ((state.y ??= {})[src.url] ??= {});
      raws.push(...(await readSystem(sys, where, { name: src.company ?? null, domain: null }, ctxFor(k), mine, k).catch(() => { tallyFor(k).crashed++; return []; })));
      continue;
    }
    tallyFor(k).sources++;
    raws.push(...(await readFeed(src, ctxFor(k)).catch(() => { tallyFor(k).crashed++; return []; })));
  }
  // Normalised, judged on what each page or item says; what each site
  // gave is kept with it, for its own cadence (discofocus.mjs).
  const all = [];
  const pass = [];
  const bySite = {};
  const ages = {};
  for (const raw of raws) {
    const t = tallyFor(raw.source_kind ?? "feed");
    const p = normalizePosting(raw, { now });
    t.postings++;
    // asr/d2: how each posting was reached, and how many of those were eligible.
    const via = directOn && raw.source_kind === "employer_site" ? raw.via ?? "system_list" : null;
    if (via) t.via_read = { ...(t.via_read ?? {}), [via]: (t.via_read?.[via] ?? 0) + 1 };
    const g = raw.site_key ? (bySite[raw.site_key] ??= { read: 0, eligible: 0, far: 0 }) : null;
    if (g) g.read++;
    if (!p) { bump(t, "unreadable"); continue; }
    if (via) p.via = via;
    all.push(p);
    const v = eligible(person, p, now);
    if (!v.keep) { bump(t, v.why); if (g && OUT_OF_REACH.has(v.why)) g.far++; continue; }
    t.eligible++;
    if (via) t.via_eligible = { ...(t.via_eligible ?? {}), [via]: (t.via_eligible?.[via] ?? 0) + 1 };
    if (g) g.eligible++;
    // How old an eligible posting was when this reader met it, by kind.
    const posted = Date.parse(p.posted_at ?? "");
    if (Number.isFinite(posted) && posted <= now) (ages[raw.source_kind ?? "feed"] ??= []).push((now - posted) / HOUR);
    pass.push(p);
  }
  for (const [key, g] of Object.entries(bySite)) noteRound(state.s?.[key], { now, ...g });
  for (const [k, list] of Object.entries(ages)) {
    const sorted = [...list].sort((a, b) => a - b);
    tallyFor(k).age_h = Math.round(sorted[Math.floor((sorted.length - 1) / 2)] * 10) / 10;
  }
  // One per job across sources, then what the queue already holds, and
  // what a known-system reader reads for this person itself.
  const { kept, groups } = mergeSame(pass);
  for (const g of groups) for (const k of g.slice(1)) tallyFor(k).merged++;
  const postings = [];
  for (const p of kept) {
    const t = tallyFor(p.source_kind ?? "feed");
    const who = holderOf(p, index, boards);
    if (who === "source" || who === "own") { t.held++; continue; }
    if (who === "board") { bump(t, "on a board already read"); continue; }
    // Qualified for the queue: a direct address and words enough to score.
    if (String(p.description ?? "").length < 200) { bump(t, "too little text to judge"); continue; }
    t.qualified++;
    if (p.via) t.via_qualified = { ...(t.via_qualified ?? {}), [p.via]: (t.via_qualified?.[p.via] ?? 0) + 1 };
    postings.push(p);
  }
  // What of everything read was additional (additional.mjs): not another
  // source's, not ours already, not the same job twice, and counted once.
  const family = mergeSame(all);
  for (const g of family.groups) for (const k of g.slice(1)) tallyFor(k).dup_round++;
  const counted = (state.a ??= {});
  for (const p of family.kept) {
    const t = tallyFor(p.source_kind ?? "feed");
    const who = holderOf(p, index, boards);
    if (who === "own") { t.dup_own++; continue; }
    if (who) { t.dup_source++; continue; }
    if (countedBefore(p, counted, now)) { t.counted_before++; continue; }
    t.additional++;
    if (eligible(person, p, now).keep) {
      t.additional_eligible++;
      if (p.via) t.via_additional_eligible = { ...(t.via_additional_eligible ?? {}), [p.via]: (t.via_additional_eligible?.[p.via] ?? 0) + 1 };
    }
  }
  pruneCounted(counted, now);
  for (const [u, t] of Object.entries(state.p ?? {})) if (now - t > 35 * DAY) delete state.p[u];
  // What each kind asked of sites, as the gate reads it.
  for (const t of Object.values(by)) {
    const h = t.http ?? {};
    t.asked = h.requests ?? 0;
    t.failed = Math.max(0, (h.errors ?? 0) - (h.missing ?? 0));
    t.missing = h.missing ?? 0;
    t.refused = h.refused ?? 0;
    t.limited = h.limited ?? 0;
    t.kb = Math.round((h.bytes ?? 0) / 1024);
    delete t.http;
  }
  const c = gate.counts ?? {};
  const run = {
    crashed: 0, violations: c.violations ?? 0, robots_asked: (c.robots_read ?? 0) + (c.robots_kept ?? 0), requests: gate.client?.counts?.requests ?? 0,
    max_per_host: gate.client?.counts?.maxPerHost ?? 0, forbidden: c.forbidden ?? 0, unreachable: c.unreachable ?? 0, terms: c.terms ?? 0,
    over_budget: c.over_budget ?? 0, shared: c.shared ?? 0, redirects: c.redirects ?? 0,
  };
  return { postings, by, run, systems, unfamiliar, feedsFound, handons };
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

/**
 * A count as it is recorded: without what is nought or empty, so a round's
 * record stays small (the panel reads fourteen days of them). Whoever reads
 * a record takes a missing number for nought.
 */
export function compact(t) {
  const out = {};
  for (const [k, v] of Object.entries(t ?? {})) {
    if (v === 0 || v === null || v === undefined) continue;
    if (v && typeof v === "object" && !Array.isArray(v)) {
      const inner = compact(v);
      if (Object.keys(inner).length) out[k] = inner;
    } else out[k] = v;
  }
  return out;
}

/** The employers' sites a run reads: a row of the shared list as a site, with what the resolver said it runs on. */
export function siteOf(r) {
  const url = r.resolved_url || r.careers_url;
  let domain = null;
  try { domain = new URL(url).hostname.replace(/^www\./, ""); } catch { /* not an address */ }
  const on = String(r.note ?? "").match(/runs on ([a-z0-9 .()-]+?) at ([a-z0-9.-]+\.[a-z]{2,})/i);
  return {
    key: crypto.createHash("sha256").update(String(url)).digest("hex").slice(0, 20), name: r.name, url, domain,
    system: on ? on[1].toLowerCase().trim() : null, systemUrl: on ? `https://${on[2].toLowerCase()}/` : null,
    id: r.id ?? null, note: r.note ?? null,
  };
}

/**
 * The sites a run already knows to be on a system that publishes its list
 * (from what earlier runs kept), as sites to ask for that list alone: at
 * most `max`, none of those this run reads in full anyway.
 */
export function knownLists(state, reading = [], max = 60) {
  const out = [];
  for (const [key, m] of Object.entries(state?.s ?? {})) {
    if (!m?.sys?.where || !m.site?.url || !READERS[m.sys.name] || reading.some((x) => x.key === key)) continue;
    out.push({ key, name: m.site.name, url: m.site.url, domain: m.site.domain, listOnly: true });
    if (out.length >= max) break;
  }
  return out;
}

/**
 * asr/disc: Phenom career sites where discovery has already met openings
 * (`m.phenom`, the address its openings answered from). Phenom has no reader
 * of its own here: its sites are read as the employer's own site, and so
 * came round only on their turn (every few days) or once they had shown a
 * posting the person could want. These are big employers' sites whose
 * application goes on to the hiring system behind them (Workday and the
 * like, which the applier knows): their openings are read every run, from
 * the page's own data, "only if changed" where the page allows. At most
 * `max`; not a site this run reads already.
 */
export function phenomSites(state, reading = [], max = 20) {
  const out = [];
  const skip = new Set(reading.map((x) => x.key));
  for (const [key, m] of Object.entries(state?.s ?? {})) {
    if (out.length >= max) break;
    if (skip.has(key) || !m?.phenom || !m.site?.url || m.sys?.where) continue;
    out.push({ key, name: m.site.name ?? null, url: m.site.url, domain: m.site.domain ?? null, id: m.site.id ?? null, phenom: true });
  }
  return out;
}

/** Which rows of a list of `count` a run takes: `take` of them, a different part each turn, never past the end. */
export function turnSlice(count, take, turn) {
  if (!(count > 0) || !(take > 0)) return { offset: 0, limit: 0 };
  const n = Math.min(take, count);
  return { offset: (turn * n) % count, limit: n };
}

// ---------------------------------------------------------------------------
// The run itself

const SUPABASE_URL = process.env.SUPABASE_URL;
const ANON_KEY = process.env.SUPABASE_ANON_KEY;
const ACT_AS = process.env.AP_ACT_AS ? { "x-act-as": process.env.AP_ACT_AS } : {};
/** What was asked for: "auto" (the gate decides), "report" or "save". */
export const ASKED = ["save", "report"].includes(process.env.DISCOVER_MODE) ? process.env.DISCOVER_MODE : "auto";
/** What a run does before the gate has been read: saving only where asked for by hand. */
export const MODE = ASKED === "save" ? "save" : "report";
const OFF = String(process.env.DISCOVER_SAVE ?? "").toLowerCase() === "false";
const BUDGET_MS = Number(process.env.BUDGET_MINUTES || 12) * 60_000;
/** Runs a day (discover.yml says), for the rotation's turn and the month's cost. */
const RUNS_A_DAY = Number(process.env.DISCOVER_RUNS_A_DAY || 4);
/** Of a run's sites from the rotation, the share taken from those found near somebody. */
const NEAR_SHARE = Math.min(1, Math.max(0, Number(process.env.DISCOVER_NEAR_SHARE || 0.75)));
const STATE_DIR = process.env.DISCOVER_STATE_DIR || "";
const SHARE_DIR = process.env.DISCOVER_SHARE_DIR || "";
const STATE_KEY = process.env.DISCOVER_STATE_KEY || process.env.QUICK_STATE_KEY || "";
const tagOf = (id) => crypto.createHash("sha256").update(`discover:${id ?? "owner"}`).digest("hex").slice(0, 16);

async function main() {
  const started = Date.now();
  let dbKb = 0;
  const sign = await fetch(`${SUPABASE_URL}/auth/v1/token?grant_type=password`, {
    method: "POST",
    headers: { apikey: ANON_KEY, "Content-Type": "application/json" },
    body: signInBody(),
  });
  if (!sign.ok) throw new Error(`Sign-in failed ${sign.status}`);
  const ACCESS = (await sign.json()).access_token;
  const head = { apikey: ANON_KEY, ...ACT_AS, Authorization: `Bearer ${ACCESS}`, "Content-Type": "application/json" };
  const db = async (path, init = {}) => {
    const res = await fetch(`${SUPABASE_URL}/rest/v1/${path}`, { ...init, headers: { ...head, ...(init.headers || {}) } });
    const text = await res.text();
    dbKb += text.length / 1024;
    if (!res.ok) throw new Error(`DB ${res.status}`);
    return text ? JSON.parse(text) : null;
  };
  /** How many rows a question has, without reading them. */
  const count = async (path) => {
    const res = await fetch(`${SUPABASE_URL}/rest/v1/${path}`, { method: "HEAD", headers: { ...head, Prefer: "count=exact", Range: "0-0" } });
    const n = Number(String(res.headers.get("content-range") ?? "").split("/")[1]);
    return Number.isFinite(n) ? n : 0;
  };
  const record = (row) => db("discovery_rounds", { method: "POST", headers: { Prefer: "return=minimal" }, body: JSON.stringify(row) }).then(() => true, () => false);

  try {
    await round({ started, db, count, record, dbKbSoFar: () => dbKb });
  } catch (e) {
    // A run that stops says so in its record: the gate reads it (discogate.mjs).
    await record({ started_at: new Date(started).toISOString(), ms: Date.now() - started, mode: "report", by_source: { stopped: { crashed: 1 } } });
    throw e;
  }
}

async function round({ started, db, count, record, dbKbSoFar }) {
  const [profile] = (await db("profile?select=autopilot,home_lat,home_lon,home_state,state&limit=1").catch(() => [])) ?? [];
  const [config] = (await db("search_config?select=titles,exclude_titles,radius_miles,include_remote,include_unknown_location,employment_types,employment_unknown,sources&limit=1").catch(() => [])) ?? [];
  if (!profile) { console.log("discover: no profile to read for; nothing done."); return; }
  const person = personFrom(profile, config ?? {});
  if (!person.titles.length) { console.log("discover: no titles chosen; nothing done."); return; }

  // What the last run knew, sealed. What every person's round shares (the
  // robots files, kept a day) is kept apart from what is each person's own.
  const file = STATE_DIR ? `${STATE_DIR}/discover-${tagOf(memberActAs() || undefined)}.bin` : "";
  const robotsFile = STATE_DIR ? `${STATE_DIR}/discover-robots.bin` : "";
  let state = file && STATE_KEY && fs.existsSync(file) ? unseal(fs.readFileSync(file), STATE_KEY) : null;
  if (!state) state = { v: 1 };
  const shared = (robotsFile && STATE_KEY && fs.existsSync(robotsFile) ? unseal(fs.readFileSync(robotsFile), STATE_KEY) : null) ?? { v: 1, r: state.r ?? {} };
  delete state.r;

  // Whether this run saves, and for which kinds of source: from the last
  // rounds' own record.
  const since96 = new Date(started - 96 * HOUR).toISOString();
  const rounds = (await db(`discovery_rounds?started_at=gte.${encodeURIComponent(since96)}&select=started_at,mode,by_source&order=started_at.desc&limit=12`).catch(() => [])) ?? [];
  const gateNow = gateFor(rounds, { now: started });
  // The synthetic sites (loadtest/discover) stand in for every site's address
  // when a local server is named; nothing else can be. Only against them
  // may a run be told what a passing kind does (to check the gate end to
  // end): everywhere else that is discogate.mjs's one line.
  const mock = /^http:\/\/127\.0\.0\.1:\d+$/.test(process.env.DISCOVER_MOCK_SITES ?? "") ? process.env.DISCOVER_MOCK_SITES : null;
  const decision = decideMode({ asked: ASKED, off: OFF, gate: gateNow, ...(mock && process.env.DISCOVER_WHEN_VALIDATED === "save" ? { whenValidated: "save" } : {}) });
  // A kind that changes between reporting and saving starts over, so a
  // report-only run never hides a posting from the first saving run.
  const modes = Object.fromEntries(Object.keys(gateNow.kinds).map((k) => [k, savesKind(decision, k) ? "save" : "report"]));
  const was = state.modes ?? (state.mode ? { "*": state.mode } : null);
  const all = decision.saves === null ? "save" : "report";
  const flipped = was && (Object.keys({ ...was, ...modes }).some((k) => k !== "*" && (was[k] ?? was["*"] ?? "report") !== (modes[k] ?? all)));
  if (flipped) {
    // What each site and feed last showed is let go; which sites are on a system that publishes its list is kept.
    for (const m of Object.values(state.s ?? {})) { m.maps = {}; m.seen = {}; m.lists = {}; delete m.page; }
    state.f = {}; state.y = {}; state.p = {};
  }
  state.modes = { ...modes, "*": all };
  delete state.mode;

  // Employers' own sites: those the resolver could not place on a system,
  // or placed on one with no reader, longest unread first, a different
  // part each run; half of a run's sites from those found near somebody.
  // Only the rows a run reads are asked for.
  const base = "company_candidates?or=(status.eq.failed,note.ilike.*list%20not%20read*)";
  const near = `${base}&or=(note.ilike.*in%20reach*,note.ilike.*near%20home*)`;
  const cols = "select=id,name,careers_url,resolved_url,note&order=checked_at.asc.nullsfirst,id.asc";
  // One turn a run (discofocus.mjs turnOf), however many runs a day.
  const turn = turnOf(started, RUNS_A_DAY);
  const rows = [];
  const rested = new Set();
  const ahead = new Set();
  // A site resting (discofocus.mjs resting: nothing on it, or nothing in
  // reach, twice) is passed over, and the sites after the turn's slice take
  // its place, at most as many again as the slice. A site so read ahead of
  // its turn is marked, and passed over when its own turn comes within a
  // day, so it is not read twice running.
  const keyOf = (r) => { const s = siteOf(r); return s.domain ? s.key : null; };
  const part = async (q, take) => {
    const n = await count(q).catch(() => 0);
    const s = turnSlice(n, take, turn);
    if (!s.limit) return;
    const ask = Math.min(n, s.limit * 2);
    const got = [];
    for (const r of (await db(`${q}&${cols}&offset=${s.offset}&limit=${ask}`).catch(() => [])) ?? []) got.push(r);
    // Past the end of the list: the rest from its start.
    if (s.offset + ask > n) for (const r of (await db(`${q}&${cols}&offset=0&limit=${s.offset + ask - n}`).catch(() => [])) ?? []) got.push(r);
    let kept = 0;
    for (const [i, r] of got.entries()) {
      if (kept >= s.limit) break;
      if (rows.some((x) => x.id === r.id)) continue;
      const key = keyOf(r);
      const m = key ? state.s?.[key] : null;
      if (key && resting(m, started)) { rested.add(key); continue; }
      if (key && Number.isFinite(m?.ahead) && started - m.ahead < DAY) { ahead.add(key); continue; }
      if (key && i >= s.limit) ((state.s ??= {})[key] ??= { maps: {}, seen: {} }).ahead = started;
      rows.push(r);
      kept++;
    }
  };
  // Near home first: three in four of a run's sites from those found near
  // somebody (DISCOVER_NEAR_SHARE), the rest from the whole list.
  await part(near, Math.floor(LIMITS.sites * NEAR_SHARE));
  await part(base, LIMITS.sites - rows.length);
  hideNames(rows.map((r) => r.name));
  // Resting sites were passed over above; none is read here either.
  const turnAll = rows.slice(0, LIMITS.sites).map(siteOf).filter((s) => s.domain);
  const turnSites = turnAll.filter((x) => !resting(state.s?.[x.key], started));
  for (const x of turnAll) if (!turnSites.includes(x)) rested.add(x.key);
  // And every run, the list of each site already known to be on a system that publishes one.
  const lists = knownLists(state, turnSites, LIMITS.systemSites);
  // asr/disc: Phenom sites with openings met before, every run (DISCOVER_PHENOM_SITES, 20; 0 = off).
  lists.push(...phenomSites(state, [...turnSites, ...lists], Math.max(0, Number(process.env.DISCOVER_PHENOM_SITES ?? 20) || 0)));
  // And each site that has shown something wanted, on its own cadence.
  const hot = hotSites(state, [...turnSites, ...lists], { max: FOCUS.maxHot, now: started, hourUtc: new Date(started).getUTCHours() });
  hideNames([...lists, ...hot].map((x) => x.name).filter(Boolean));
  const sites = [...hot, ...turnSites, ...lists];
  // Feeds the person has added (discovery_sources); none until the table is there.
  const sources = (await db("discovery_sources?enabled=eq.true&select=id,url,kind,source_kind,label,field_map,split_title&limit=200").catch(() => [])) ?? [];
  const feeds = sources.map((s) => ({ id: s.id, url: s.url, kind: s.kind, source_kind: s.source_kind, map: s.field_map ?? {}, splitTitle: !!s.split_title, company: s.label ?? null }));
  hideNames(sources.map((s) => s.label).filter(Boolean));

  // What the queue already holds, for the same job from another address:
  // kept between runs as short hashes, so only what was added since the
  // last run is read (the whole of sixty days only the first time).
  const heldIndex = state.h && typeof state.h.other === "object" ? state.h : emptyHeld();
  const from = Math.max(started - HELD_DAYS * DAY, (heldIndex.at || 0) - 15 * 60_000);
  const heldRows = await allRows(db, `jobs?found_at=gte.${encodeURIComponent(new Date(from).toISOString())}&select=url,apply_url,title,company,location,source,found_at`, 50000).catch(() => null);
  if (heldRows) { remember(heldIndex, heldRows, started); heldIndex.at = started; }
  state.h = heldIndex;
  // What the known-system readers read for this person: read once a day.
  if (!state.b || !(started - state.b.at < DAY)) {
    const boards = await allRows(db, "companies?enabled=eq.true&select=ats,token", 20000).catch(() => null);
    const placed = await allRows(db, "company_candidates?status=eq.ok&select=note,resolved_url", 20000).catch(() => null);
    if (boards && placed) state.b = { at: started, keys: [...readBoards(boards, placed)] };
  }
  const boards = new Set(state.b?.keys ?? []);

  const rewrite = mock ? (u) => { const x = new URL(u); return `${mock}/${x.protocol.replace(":", "")}/${x.host}${x.pathname}${x.search}`; } : (u) => u;
  const client = politeClient({ perHost: 2, gapMs: mock ? 0 : 1000, total: 6, userAgent: USER_AGENT, timeoutMs: 20_000, groups: [], rewrite });
  // One site's answers, for everyone this run reads for: the job's own length, no longer.
  const share = sharedAnswers(SHARE_DIR ? `${SHARE_DIR}/discover-answers.bin` : "", STATE_KEY, { ttlMs: 90 * 60_000 });
  const gate = robotsGate(client, shared, { limits: LIMITS, share });
  const found = await discoverRound({ sites, feeds, person, gate, state, now: started, heldIndex, boards, deadline: started + BUDGET_MS, limits: { ...LIMITS, sites: sites.length } });
  share.save();

  // Sites on a system another job reads, handed to that job (discofocus.mjs):
  // only in a round that saves for employer sites; a report round counts.
  const handed = { would: 0, board: 0, note: 0, there: 0, refused: 0, owners: 0 };
  const handing = savesKind(decision, "employer_site") && String(process.env.DISCOVER_HANDON ?? "").toLowerCase() !== "false";
  for (const h of found.handons.filter((x) => x.how === "board" || x.how === "note")) {
    handed.would++;
    if (!handing) continue;
    try {
      if (h.how === "board") {
        const r = h.row;
        const where = `ats=eq.${encodeURIComponent(r.ats)}&token=eq.${encodeURIComponent(r.token)}&${r.site ? `site=eq.${encodeURIComponent(r.site)}` : "site=is.null"}`;
        const have = (await db(`companies?${where}&select=id&limit=1`)) ?? [];
        // Known from now on as read by its job, until the day's list of boards is read again.
        const known = () => { if (state.b?.keys && !state.b.keys.includes(`${r.ats}|${r.token}`)) state.b.keys.push(`${r.ats}|${r.token}`); };
        if (have.length) { handed.there++; known(); continue; }
        const site = sites.find((x) => x.id && x.id === h.id);
        await db("companies", { method: "POST", headers: { Prefer: "return=minimal" }, body: JSON.stringify([{ ats: r.ats, token: r.token, pod: r.pod ?? null, site: r.site ?? null, name: site?.name ?? r.token, enabled: true, careers_url: site?.url ?? null, last_error: null }]) });
        handed.board++;
        known();
      } else if (h.id && memberActAs()) {
        // The shared list is the owner's to write (its row-level security):
        // the owner's round, first in every run, hands it on for everyone.
        handed.owners++;
      } else if (h.id) {
        await db(`company_candidates?id=eq.${encodeURIComponent(h.id)}`, { method: "PATCH", headers: { Prefer: "return=minimal" }, body: JSON.stringify({ note: h.note }) });
        handed.note++;
      }
    } catch { handed.refused++; }
  }

  let saved = 0;
  const toSave = found.postings.filter((p) => savesKind(decision, p.source_kind ?? "feed")).slice(0, 150);
  if (toSave.length) {
    const rowsOut = toSave.map(asJobRow);
    for (let i = 0; i < rowsOut.length; i += 50) {
      const got = await db("jobs?on_conflict=user_id,url&select=id", { method: "POST", headers: { Prefer: "resolution=ignore-duplicates,return=representation" }, body: JSON.stringify(rowsOut.slice(i, i + 50)) }).catch(() => null);
      saved += got?.length ?? 0;
      // Saved: ours from now on, whatever the next run reads.
      if (got) remember(heldIndex, rowsOut.slice(i, i + 50).map((r) => ({ ...r, found_at: new Date(started).toISOString() })), started);
    }
    for (const p of toSave) found.by[p.source_kind ?? "feed"].saved++;
  }
  for (const [k, t] of Object.entries(found.by)) t.mode = savesKind(decision, k) ? "save" : "report";
  if (STATE_DIR && STATE_KEY) {
    fs.mkdirSync(STATE_DIR, { recursive: true });
    fs.writeFileSync(file, seal(state, STATE_KEY));
    fs.writeFileSync(robotsFile, seal(shared, STATE_KEY));
  }
  const minutes = (Date.now() - started) / 60_000;
  const dbKb = dbKbSoFar();
  const run = { requests: client.counts.requests, kb: Math.round(client.counts.bytes / 1024), db_kb: Math.round(dbKb), rows: saved, minutes };
  const cost = monthly(run, { runsPerDay: Number(process.env.DISCOVER_RUNS_A_DAY || 4) });
  const failed = Math.max(0, client.counts.errors - client.counts.missing);
  const summary = {
    mode: decision.mode, sites: turnSites.length, lists: lists.length, feeds: feeds.length, requests: client.counts.requests, not_modified: client.counts.notModified,
    conditional: client.counts.conditional, limited: client.counts.limited, refused: client.counts.refused, errors: failed, not_there: client.counts.missing,
    max_per_host: client.counts.maxPerHost, robots: gate.counts, kb: run.kb, db_kb: run.db_kb, qualified: found.postings.length, saved,
  };
  console.log(`discover: ${JSON.stringify(summary)} in ${Math.round(minutes * 60)}s${decision.mode === "save" ? "" : " (report only: no posting saved)"}`);
  console.log(`  whether it saves: ${decision.why}; kinds that save: ${JSON.stringify(decision.saves === null ? "every kind" : decision.saves)}`);
  for (const [k, v] of Object.entries(gateNow.kinds)) console.log(`  gate, ${k}: ${v.pass ? "passes" : "does not pass"} over ${v.rounds} round(s) (eligible ${v.eligible}, asked ${v.asked}, failures ${Math.round(v.fail_share * 100)}%)${v.why.length ? `; ${JSON.stringify(v.why)}` : ""}`);
  for (const [k, t] of Object.entries(found.by)) console.log(`  ${k}: ${JSON.stringify(compact(t))}`);
  // What the round gave, in the terms that matter: additional and eligible, saved, and how old.
  for (const [k, t] of Object.entries(found.by)) console.log(`  result, ${k}: listed ${t.listed}, postings read ${t.postings}, eligible ${t.eligible}, additional ${t.additional}, additional and eligible ${t.additional_eligible}, saved ${t.saved}, median age of the eligible when met ${t.age_h ?? "-"} h`);
  // asr/d2: employer-direct discovery, by method (counts only).
  const ed = found.by.employer_site;
  if (ed) console.log(`  employer-direct: sites yielding by method ${JSON.stringify(ed.direct ?? {})}; postings read by method ${JSON.stringify(ed.via_read ?? {})}; eligible ${JSON.stringify(ed.via_eligible ?? {})}; qualified (unique, not held) ${JSON.stringify(ed.via_qualified ?? {})}; additional and eligible ${JSON.stringify(ed.via_additional_eligible ?? {})}; own application route ${JSON.stringify(ed.apply_route ?? {})}${process.env.DISCOVER_EMPDIRECT === "false" ? " (switched off: DISCOVER_EMPDIRECT=false)" : ""}`);
  // asr/disc: entries let past the title test only under another spelling of a wanted title (titlesyn.mjs).
  console.log(`  titles wanted only under another spelling (abbreviation, acronym, synonym): ${(await import("./titlesyn.mjs")).SYNONYM_TALLY.kept}; set aside only by an exclusion's other spelling: ${(await import("./titlesyn.mjs")).SYNONYM_TALLY.excluded}`);
  const tiers = hotTiers(state, started);
  console.log(`  sites read again for what they showed: ${hot.length} this run; sites on each cadence ${JSON.stringify(tiers.every)}; resting (nothing in reach, or nothing on the page, twice) ${tiers.resting}, passed over this run ${rested.size}, read ahead of their turn and passed over ${ahead.size}`);
  console.log(`  handed to the job that reads their system: ${handing ? `${handed.board} board(s) added, ${handed.note} note(s) written, ${handed.there} already there, ${handed.owners} left to the owner's round, ${handed.refused} refused` : `none (${savesKind(decision, "employer_site") ? "switched off: DISCOVER_HANDON=false" : "report only for employer sites"}); would hand on ${handed.would}`}; by what was found ${JSON.stringify(found.handons.reduce((a, h) => ({ ...a, [h.how]: (a[h.how] ?? 0) + 1 }), {}))}`);
  console.log(`  budgets: requests ${client.counts.requests} of ${LIMITS.requests}, to one host at most ${LIMITS.perHost} and ${client.counts.maxPerHost} at once (limit 2); from sites ${run.kb} KB of ${LIMITS.kb}; from the database ${run.db_kb} KB; left unasked over a budget ${gate.counts.over_budget}; answered from another person's round ${gate.counts.shared}`);
  console.log(`  systems named on employers' pages: ${JSON.stringify(Object.values(found.systems).length)} kinds, ${Object.values(found.systems).reduce((a, b) => a + b, 0)} sites; hosts of systems not known here: ${Object.keys(found.unfamiliar).length}`);
  console.log(`  a month of such runs, for this person: ${JSON.stringify(cost)}`);
  // The run's counts, for the report; names of systems and hosts are kept in
  // the database (the person's own row), never printed.
  const ok = await record({
    started_at: new Date(started).toISOString(), ms: Date.now() - started, mode: decision.mode, sites: summary.sites, feeds: feeds.length,
    requests: summary.requests, not_modified: summary.not_modified, forbidden: gate.counts.forbidden, errors: failed,
    // Each kind's count carries the run's own audit, for the gate (discogate.mjs).
    kb: run.kb, db_kb: run.db_kb, qualified: found.postings.length, saved, by_source: Object.fromEntries(Object.entries(found.by).map(([k, t]) => [k, { ...compact(t), run: { requests: found.run.requests, robots_asked: found.run.robots_asked, ...compact(found.run) } }])),
    systems: found.systems, unfamiliar: Object.fromEntries(Object.entries(found.unfamiliar).slice(0, 50)), feeds_found: found.feedsFound.length,
  });
  console.log(ok ? "discover: this run's counts recorded." : "discover: this run's counts not recorded (the table is not there yet, or refused).");
  // What was saved goes to be measured and scored at once (discover.yml's
  // last step), not at measuring's next turn: the run says so in a file.
  if (process.env.DISCOVER_OUT && saved > 0) { try { fs.appendFileSync(process.env.DISCOVER_OUT, `saved=${saved}\n`); } catch { /* measured at its next turn */ } }
}

// Run only when started itself, never when another script imports its parts.
const startedHere = process.argv[1] ? pathToFileURL(resolve(process.argv[1])).href === import.meta.url : false;
if (process.env.DISCOVER_IMPORT_ONLY !== "1" && startedHere) main().catch((e) => { console.error(`discover: not read (${String(e?.message ?? e).slice(0, 100)})`); process.exit(1); });
