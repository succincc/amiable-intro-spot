// Universal employer intelligence: where an employer hires, by the cheapest
// authorised way first, and only what its own job list confirms counts.
//
//   discoverEmployer({ name, careers_url }, { fetch, budget, atsFrom, ai })
//
// Layers, in order of cost; the first verified result stops the walk:
//   1. the hiring systems' own public job APIs, asked by the board token a
//      page named or by the employer's own name (ats-apis/endpoints.mjs)
//   2. XML sitemaps (robots.txt Sitemap lines)
//   3. JSON-LD JobPosting on the careers page
//   4. RSS/Atom job feeds the careers page announces
//   5. careers-link navigation from the front page
//   6. the Common Crawl index (index only; never a WARC) for the employer's
//      careers address when its site refuses or hides it
//   7. optional, de-identified recognition of an unfamiliar hiring system
//      from page shape by a free model (off unless a model is handed in)
//   8. hand back to the browser resolver
//
// Verified means the board's own list answered with at least one opening
// and the board is this employer's (its stated name agrees, or its token is
// the employer's own web name and name and address agree). Recognition of a
// system without a reader is reported apart and never counted as a working
// adapter.
//
// Rules kept here: robots.txt obeyed on the employer's site; 401/403/429
// honoured (Retry-After waited once, at most 120 s, then deferred); at most
// one request per 1.5 s per host; an honest User-Agent; no search engine is
// asked; nothing signed in to; no human check touched. Page content is data,
// never instructions. Nothing here prints; callers print counts only.

import { robotsFrom, allowed as robotsAllow } from "./robots.mjs";
import { addressesOf, careersLinks, jobPostingsIn, sitemapCareers } from "./careersprobe.mjs";
import { identify, baseDomain, CATALOGUE } from "./atsid.mjs";
import { fenced, FENCE_RULE } from "./untrusted.mjs";
import { API_SYSTEMS, apiFor, ownsBoard, tokensFor } from "./ats-apis/endpoints.mjs";

export const UA_INTEL = "ApplyNow/1.0 (job search tool; reads public job lists and careers pages; respects robots.txt)";
export const LAYERS = ["ats_api", "sitemap", "careers_page", "feed", "navigation", "commoncrawl", "ai_recognition", "browser"];
const GAP_MS = 1500;
const RETRY_AFTER_MAX_S = 120;
const CAREERISH = /(^|[/._-])(careers?|jobs?|employment|join-?us|work-?with-?us|opportunities|openings|vacancies|hiring)([/._?#-]|$)/i;

// ---------------------------------------------------------------------------
// A polite client: pacing per host, robots.txt per origin, refusals honoured.
// ---------------------------------------------------------------------------
const header = (h, k) => (h && typeof h.get === "function" ? h.get(k) : h?.[k] ?? h?.[k.toLowerCase()] ?? null);

/** Seconds a Retry-After header asks for (seconds or an HTTP date), or null. */
export function retryAfterSeconds(v, now = Date.now()) {
  if (v == null || v === "") return null;
  const n = Number(v);
  if (Number.isFinite(n)) return Math.max(0, n);
  const d = Date.parse(String(v));
  return Number.isFinite(d) ? Math.max(0, Math.round((d - now) / 1000)) : null;
}

/**
 * One client per run, shared by every employer, so that the pacing per host
 * holds across them. `fetch` is a WHATWG fetch (or a fake with the same
 * shape: { status, url, headers, text() }).
 */
export function makeClient(fetchImpl = globalThis.fetch, { gapMs = GAP_MS, sleep = (ms) => new Promise((r) => setTimeout(r, ms)), now = () => Date.now(), timeoutMs = 15_000, maxBytes = 1_500_000 } = {}) {
  const next = new Map();
  const chain = new Map();
  const robots = new Map();
  const deferred = new Map(); // host -> why (a refusal honoured for the rest of the run)
  const stats = { requests: 0, byHost: new Map(), refusals: 0, retryAfterWaits: 0 };
  const raw = async (url, { method = "GET", body = null, accept = "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.5", headers = {} } = {}) => {
    const h = new URL(url).hostname.toLowerCase();
    const run = async () => {
      const wait = (next.get(h) ?? 0) - now();
      if (wait > 0) await sleep(wait);
      stats.requests++;
      stats.byHost.set(h, (stats.byHost.get(h) ?? 0) + 1);
      try {
        const signal = typeof AbortSignal?.timeout === "function" ? AbortSignal.timeout(timeoutMs) : undefined;
        const r = await fetchImpl(url, { method, body, redirect: "follow", signal, headers: { "User-Agent": UA_INTEL, Accept: accept, ...headers } });
        let text = "";
        try { text = String(await r.text()).slice(0, maxBytes); } catch { text = ""; }
        return { status: r.status, url: r.url || url, text, headers: r.headers ?? {} };
      } finally {
        next.set(h, now() + gapMs);
      }
    };
    const p = (chain.get(h) ?? Promise.resolve()).then(run, run);
    chain.set(h, p.catch(() => {}));
    return p;
  };
  /** A request that honours a refusal: Retry-After waited once (at most 120 s), then the host is deferred. */
  const get = async (url, opts = {}) => {
    let host;
    try { host = new URL(url).hostname.toLowerCase(); } catch { return { status: 0, error: "bad address" }; }
    if (deferred.has(host)) return { status: 0, deferred: deferred.get(host) };
    let r;
    try { r = await raw(url, opts); } catch (e) { return { status: 0, error: netError(e) }; }
    if ([401, 403, 429].includes(r.status)) {
      const ra = retryAfterSeconds(header(r.headers, "retry-after"), now());
      if (r.status === 429 && ra != null && ra <= RETRY_AFTER_MAX_S && !opts.retried) {
        stats.retryAfterWaits++;
        await sleep(ra * 1000);
        return get(url, { ...opts, retried: true });
      }
      stats.refusals++;
      deferred.set(host, { status: r.status, retryAfter: ra, wall: botWall(r) });
    }
    return r;
  };
  /** robots.txt for an origin, read once a run. */
  const robotsFor = async (origin) => {
    if (robots.has(origin)) return robots.get(origin);
    const p = (async () => {
      const r = await get(`${origin}/robots.txt`, { accept: "text/plain,*/*;q=0.5" });
      if (r.status === 0 && r.error) return { none: true, groups: [], sitemaps: [], error: r.error };
      if ([401, 403, 429].includes(r.status) || r.deferred) return { none: true, groups: [], sitemaps: [], refused: r.status || r.deferred?.status };
      // An HTML page served for robots.txt is no robots.txt.
      if (r.status >= 200 && r.status < 300 && /<html/i.test(r.text.slice(0, 400))) return { all: true, groups: [], sitemaps: [] };
      return robotsFrom(r.status, r.text);
    })();
    robots.set(origin, p);
    return p;
  };
  /** A page on an employer's own site: robots.txt first. */
  const page = async (url) => {
    let u;
    try { u = new URL(url); } catch { return { status: 0, error: "bad address" }; }
    const rb = await robotsFor(u.origin);
    if (!robotsAllow(rb, u.href)) return { status: 0, robotsNo: true, robots: rb };
    return get(u.href);
  };
  return { get, page, robotsFor, stats, deferred, raw };
}

const CLIENTS = new WeakMap();
function clientFor(fetchImpl) {
  if (fetchImpl && typeof fetchImpl.get === "function" && typeof fetchImpl.page === "function") return fetchImpl;
  const f = fetchImpl ?? globalThis.fetch;
  if (!CLIENTS.has(f)) CLIENTS.set(f, makeClient(f));
  return CLIENTS.get(f);
}

/** A network failure, by kind: dns, tls, timeout, refused, reset, other. */
export function netError(e) {
  const code = String(e?.cause?.code ?? e?.code ?? "");
  const msg = String(e?.cause?.message ?? e?.message ?? e ?? "");
  if (/ENOTFOUND|EAI_AGAIN|ENODATA|NAME_NOT_RESOLVED/i.test(code + msg)) return "dns";
  if (/CERT|SSL|TLS|SELF_SIGNED|UNABLE_TO_VERIFY|ALTNAME|EPROTO/i.test(code + msg)) return "tls";
  if (/Timeout|AbortError|ETIMEDOUT|UND_ERR_CONNECT_TIMEOUT|UND_ERR_HEADERS_TIMEOUT|timed out/i.test(code + msg + String(e?.name ?? ""))) return "timeout";
  if (/ECONNREFUSED/i.test(code + msg)) return "refused";
  if (/ECONNRESET|UND_ERR_SOCKET|socket hang up/i.test(code + msg)) return "reset";
  return "other";
}

/** A bot wall's vendor, by the signature it leaves (headers or page), or null. */
export function botWall(r) {
  const t = String(r?.text ?? "").slice(0, 20_000);
  const h = (k) => String(header(r?.headers, k) ?? "");
  if (/challenge/i.test(h("cf-mitigated")) || /Just a moment\.\.\.|cf-chl-|challenge-platform|Attention Required! \| Cloudflare/i.test(t)) return "cloudflare";
  if (/_Incapsula_Resource|Incapsula incident|visid_incap/i.test(t + h("set-cookie"))) return "imperva";
  if (/Reference #\d+\.[0-9a-f]+|AkamaiGHost|errors\.edgesuite\.net/i.test(t + h("server"))) return "akamai";
  if (/px-captcha|_pxhd|perimeterx/i.test(t)) return "perimeterx";
  if (/datadome/i.test(t + h("server") + h("set-cookie"))) return "datadome";
  if (/sucuri/i.test(t + h("server") + h("x-sucuri-id"))) return "sucuri";
  if (/awswaf|aws-waf-token/i.test(t + h("set-cookie"))) return "aws-waf";
  if (/^cloudflare$/i.test(h("server"))) return "cloudflare";
  return null;
}

// ---------------------------------------------------------------------------
// Page readers (pure)
// ---------------------------------------------------------------------------

/** RSS/Atom feeds a page announces, absolute. */
export function feedLinksIn(html, base) {
  const out = [];
  for (const m of String(html ?? "").matchAll(/<link\b[^>]*>/gi)) {
    const tag = m[0];
    if (!/rel=["']?alternate/i.test(tag) || !/type=["']?application\/(rss|atom)\+xml/i.test(tag)) continue;
    const href = tag.match(/href=["']([^"']+)["']/i)?.[1];
    if (!href) continue;
    try { const u = new URL(href.replace(/&amp;/g, "&"), base).href; if (!out.includes(u)) out.push(u); } catch { /* skip */ }
  }
  return out.slice(0, 4);
}

/** Items of an RSS or Atom feed that look like job postings: [{ title, link, date }]. */
export function feedItems(xml) {
  const text = String(xml ?? "");
  const out = [];
  const tag = (block, name) => {
    const m = block.match(new RegExp(`<${name}\\b[^>]*>([\\s\\S]*?)</${name}>`, "i"));
    return m ? m[1].replace(/^\s*<!\[CDATA\[|\]\]>\s*$/g, "").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim() : "";
  };
  for (const m of text.matchAll(/<(item|entry)\b[^>]*>([\s\S]*?)<\/\1>/gi)) {
    const b = m[2];
    const title = tag(b, "title");
    const link = tag(b, "link") || (b.match(/<link\b[^>]*href=["']([^"']+)["']/i)?.[1] ?? "");
    const date = tag(b, "pubDate") || tag(b, "published") || tag(b, "updated") || null;
    if (!title) continue;
    out.push({ title: title.slice(0, 160), link, date });
    if (out.length >= 500) break;
  }
  return out;
}

/** Does a feed read as job postings (a job feed), not a blog's? */
export function isJobFeed(xml, url = "") {
  const items = feedItems(xml);
  if (!items.length) return false;
  if (/job|career|vacanc|position|opening/i.test(url)) return true;
  const jobby = items.filter((i) => /\/(jobs?|careers?|positions?|openings?|vacanc(y|ies)|job_listing)\//i.test(i.link) || /job_listing|<job:|<tt:|jobType|<category>\s*(full|part)[- ]time/i.test(xml)).length;
  return jobby >= Math.max(1, Math.ceil(items.length / 2));
}

/** Sitemap index children and URLs: { sitemaps: [...], urls: [...] } (first ones only). */
export function sitemapEntries(xml) {
  const t = String(xml ?? "");
  const locs = [...t.matchAll(/<loc>\s*([^<\s]+)\s*<\/loc>/gi)].map((m) => m[1].replace(/&amp;/g, "&"));
  if (/<sitemapindex\b/i.test(t)) return { sitemaps: locs.slice(0, 200), urls: [] };
  return { sitemaps: [], urls: locs.slice(0, 50_000) };
}

/** Child sitemaps worth reading first: the ones named for jobs or careers. */
export function jobSitemaps(list) {
  return [...list].sort((a, b) => Number(CAREERISH.test(b) || /job/i.test(b)) - Number(CAREERISH.test(a) || /job/i.test(a))).filter((u) => CAREERISH.test(u) || /job|career|vacanc|position/i.test(u)).slice(0, 3);
}

/** Hiring-system boards a list of addresses names: feeds atsFrom can read, and others it can only name. */
export function boardsIn(urls, atsFrom) {
  const feeds = [];
  const others = new Map();
  for (const u of urls) {
    const t = atsFrom ? atsFrom(u) : null;
    if (t && !t.other) { if (!feeds.some((f) => f.ats === t.ats && f.token === t.token && (f.site ?? "") === (t.site ?? ""))) feeds.push(t); continue; }
    // A system the resolver only names may still have a public list read here.
    const api = apiFor(u);
    if (api) { if (!feeds.some((f) => f.ats === api.ats && f.token === api.token)) feeds.push(api); continue; }
    if (t?.other && !others.has(t.other)) others.set(t.other, t.host);
  }
  return { feeds, others };
}

/** The visible words of a page (scripts and styles out), for a length check. */
export function visibleText(html) {
  return String(html ?? "").replace(/<(script|style|noscript|template)[\s\S]*?<\/\1>/gi, " ").replace(/<[^>]+>/g, " ").replace(/&[a-z#0-9]+;/gi, " ").replace(/\s+/g, " ").trim();
}

/** A page that draws itself with script: little to read, a script mount point, or a plea to enable JavaScript. */
export function needsScript(html) {
  const t = String(html ?? "");
  const words = visibleText(t).length;
  const scripts = (t.match(/<script\b/gi) ?? []).length;
  const mount = /<div[^>]+id=["'](root|app|__next|__nuxt|svelte|ember-app)["'][^>]*>\s*<\/div>|<app-root|ng-version=|data-reactroot/i.test(t);
  const plea = /<noscript>[\s\S]{0,400}(enable|turn on)\s+javascript/i.test(t) || /you need to enable javascript/i.test(t);
  return (words < 400 && scripts >= 3) || (mount && words < 1500) || (plea && words < 1500);
}

// ---------------------------------------------------------------------------
// Layer 7: recognition by a free model, de-identified and fenced (optional)
// ---------------------------------------------------------------------------
const KNOWN_SYSTEMS = [...new Set([...CATALOGUE.map((e) => e.name), ...API_SYSTEMS.map((s) => s.ats)])];

/**
 * What a page is shaped like, with nothing of the employer in it: the
 * hosts its scripts, frames, forms and links reach (the employer's own as
 * "[employer]"), its generator tag, and its paths reduced to shapes.
 */
export function pageShape(html, url) {
  let own = "";
  try { own = baseDomain(new URL(url).hostname); } catch { /* none */ }
  const hosts = new Map();
  for (const m of String(html ?? "").matchAll(/<(script|iframe|form|a|link)\b[^>]*?\s(?:src|href|action)\s*=\s*["']([^"']+)["']/gi)) {
    let h;
    try { h = new URL(m[2], url).hostname.toLowerCase(); } catch { continue; }
    const key = `${m[1].toLowerCase()} ${own && baseDomain(h) === own ? "[employer]" : h}`;
    hosts.set(key, (hosts.get(key) ?? 0) + 1);
  }
  const generator = String(html ?? "").match(/<meta[^>]+name=["']generator["'][^>]+content=["']([^"']{1,60})["']/i)?.[1] ?? "";
  return [...hosts.entries()].sort((a, b) => b[1] - a[1]).slice(0, 40).map(([k, n]) => `${k} x${n}`).concat(generator ? [`generator ${generator}`] : []).join("\n");
}

/** The prompt for layer 7: fixed schema, no tools, the shape fenced as untrusted data. */
export function recognitionPrompt(shape) {
  return [
    "You name the hiring system (applicant tracking system) a careers page is built on, from the page's shape only.",
    FENCE_RULE,
    `Answer with one line of JSON and nothing else: {"system": "<one of: ${KNOWN_SYSTEMS.join(", ")}, unknown>", "host": "<the one host in the shape that shows it, or empty>"}`,
    fenced("PAGE_SHAPE", shape, 3000),
  ].join("\n\n");
}

/** A model's answer, checked in code: a known system, shown by a host that is in the shape. Else null. */
export function parseRecognition(answer, shape) {
  const m = String(answer ?? "").match(/\{[^{}]{0,300}\}/);
  if (!m) return null;
  let j;
  try { j = JSON.parse(m[0]); } catch { return null; }
  const system = String(j?.system ?? "").toLowerCase().trim();
  const host = String(j?.host ?? "").toLowerCase().trim();
  if (!KNOWN_SYSTEMS.includes(system) || !host || host === "[employer]") return null;
  if (!String(shape).toLowerCase().split("\n").some((l) => l.split(" ")[1] === host)) return null;
  return { system, host };
}

// ---------------------------------------------------------------------------
// Verification against the board's own list
// ---------------------------------------------------------------------------

/** Ask a board's own public list. { answered, status, count, stated, jobs } */
export async function readBoard(client, feed) {
  const spec = API_SYSTEMS.find((s) => s.ats === feed.ats);
  if (!spec) return { answered: false, status: 0, count: null, stated: null, jobs: [] };
  const req = spec.list(feed);
  const r = await client.get(req.url, { method: req.method ?? "GET", body: req.body ?? null, accept: req.accept ?? "application/json", headers: req.headers ?? {} });
  if (!(r.status >= 200 && r.status < 300)) return { answered: false, status: r.status, count: null, stated: null, jobs: [], error: r.error ?? null, deferred: r.deferred ?? null };
  let parsed = null;
  try { parsed = await spec.parse(r.text, feed, r.url); } catch { parsed = null; }
  if (!parsed) return { answered: false, status: r.status, count: null, stated: null, jobs: [] };
  let stated = parsed.stated ?? null;
  if (stated == null && spec.about) {
    const a = spec.about(feed);
    const ar = await client.get(a.url, { accept: "application/json" });
    if (ar.status >= 200 && ar.status < 300) { try { stated = spec.aboutName(JSON.parse(ar.text)) ?? null; } catch { /* unstated */ } }
  }
  return { answered: true, status: r.status, count: parsed.count, stated, jobs: parsed.jobs ?? [] };
}

/**
 * Verify candidate feeds: the first that answers with openings and is this
 * employer's. Returns { verified, feed, count, jobs, owner, tried: [...] }.
 */
export async function verifyFeeds(client, employer, feeds, { how = "page", spend = () => true } = {}) {
  const tried = [];
  for (const f of feeds) {
    if (!API_SYSTEMS.some((s) => s.ats === f.ats)) continue;
    if (!spend()) break;
    const b = await readBoard(client, f);
    const owner = ownsBoard(employer, f, b.stated, how);
    tried.push({ ats: f.ats, answered: b.answered, status: b.status, count: b.count, owner: owner.ok, why: owner.why, deferred: Boolean(b.deferred) });
    if (b.answered && owner.ok && (b.count ?? 0) > 0) return { verified: true, feed: f, count: b.count, jobs: b.jobs, owner, tried };
    // An empty answer to a name asked for proves nothing unless the system says whose board it is:
    // SmartRecruiters answers 200 with nothing for any name at all, Personio an empty feed.
    if (b.answered && owner.ok && b.count === 0 && (how === "page" || b.stated)) return { verified: false, emptyBoard: true, feed: f, count: 0, jobs: [], owner, tried };
  }
  return { verified: false, feed: null, count: null, jobs: [], tried };
}

// ---------------------------------------------------------------------------
// The walk
// ---------------------------------------------------------------------------

/**
 * discoverEmployer({ name, careers_url }, opts) -> result
 *   opts.fetch    WHATWG fetch, or a client from makeClient (shared pacing)
 *   opts.budget   { requests: 40, ms: 90000 }
 *   opts.atsFrom  resolve.mjs's atsFrom (read addresses as the resolver does)
 *   opts.cc       Common Crawl: { index: "https://index.commoncrawl.org/CC-MAIN-…-index" } or false
 *   opts.ai       async (prompt) -> text; optional, never required
 *   opts.byName   ask the systems by the employer's name (default true)
 *   employer.offsite / opts.offsite   the site refused or its robots.txt said no: only the ways that never
 *                 touch the employer's own site are used (hiring systems by name, the Common Crawl index); its
 *                 pages, robots.txt and sitemaps are not requested at all
 * result: { status: verified | empty_board | recognised | refused | none, layer, feed, count,
 *           jobs, system, careersUrl, evidence, requests, ms, handBack }
 */
export async function discoverEmployer(employer, opts = {}) {
  const started = Date.now();
  const shared = clientFor(opts.fetch);
  const budget = { requests: 40, ms: 90_000, ...(opts.budget ?? {}) };
  // This employer's own requests (the client and its pacing are shared by the run).
  const mine = { n: 0 };
  const client = {
    get: (u, o) => { mine.n++; return shared.get(u, o); },
    page: (u) => { mine.n++; return shared.page(u); },
    robotsFor: (o) => shared.robotsFor(o),
    deferred: shared.deferred,
  };
  const spent = () => mine.n;
  const spend = () => spent() < budget.requests && Date.now() - started < budget.ms;
  const atsFrom = opts.atsFrom ?? null;
  const offsite = Boolean(employer?.offsite || opts.offsite);
  const ev = { layers: [], statuses: [], refused: null, robotsNo: false, net: null, jsShell: false, jsonld: 0, jsonldNewest: null, feedItems: 0, sitemapCareers: 0, ccCareers: 0, ccBoards: 0, others: {}, emptyBoard: false, tried: [], careersFound: false, finalHost: null, aiSystem: null };
  const out = (status, extra = {}) => ({ status, layer: extra.layer ?? null, feed: extra.feed ?? null, count: extra.count ?? null, jobs: extra.jobs ?? [], system: extra.system ?? null, careersUrl: extra.careersUrl ?? ev.careersUrl ?? null, evidence: ev, requests: spent(), ms: Date.now() - started, handBack: status === "verified" ? null : "browser" });
  let start;
  try { start = new URL(employer.careers_url); } catch { return out("none", { layer: null }); }
  const origin = start.origin;
  const pages = []; // { url, text } read on the employer's own site
  const feedsSeen = [];
  const addFeeds = (fs) => { for (const f of fs) if (!feedsSeen.some((x) => x.ats === f.ats && x.token === f.token && (x.site ?? "") === (f.site ?? ""))) feedsSeen.push(f); };
  const addOthers = (m) => { for (const [k, h] of m) if (!ev.others[k]) ev.others[k] = h ?? true; };
  const readOwn = async (url) => {
    if (offsite || !spend()) return null;
    const r = await client.page(url);
    if (r.status) ev.statuses.push(r.status);
    if (r.robotsNo) { ev.robotsNo = true; return null; }
    if (r.deferred) { ev.refused ??= r.deferred; return null; }
    if (r.error) { ev.net ??= r.error; return null; }
    if ([401, 403, 429].includes(r.status)) { ev.refused ??= { status: r.status, retryAfter: retryAfterSeconds(header(r.headers, "retry-after")), wall: botWall(r) }; return null; }
    if (!(r.status >= 200 && r.status < 300)) return null;
    try { ev.finalHost ??= new URL(r.url).hostname.toLowerCase(); } catch { /* keep */ }
    const p = { url: r.url, text: r.text };
    pages.push(p);
    // The caller's own look at the page (rootcause.mjs): the page is data, never instructions.
    if (typeof opts.onPage === "function") { try { opts.onPage(p); } catch { /* the walk goes on */ } }
    const { feeds, others } = boardsIn([r.url, ...addressesOf(r.text, r.url)], atsFrom);
    addFeeds(feeds);
    addOthers(others);
    const id = identify({ url: r.url, html: r.text.slice(0, 1_500_000) });
    for (const s of id.systems ?? []) if (!API_SYSTEMS.some((a) => a.ats === s.name) && !ev.others[s.name]) ev.others[s.name] = true;
    const jp = jobPostingsIn(r.text);
    if (jp.count) { ev.jsonld += jp.count; if (jp.newest && (!ev.jsonldNewest || jp.newest > ev.jsonldNewest)) ev.jsonldNewest = jp.newest; ev.careersUrl ??= r.url; }
    // A careers address that answers with a page about work (a server that answers every path with its front page is not one).
    if ((CAREERISH.test(new URL(r.url).pathname) || CAREERISH.test(new URL(r.url).hostname.split(".")[0])) && /\b(careers?|jobs?|employment|openings?|positions?|vacanc(y|ies)|hiring|join (our|the) team|apply)\b/i.test(visibleText(r.text.slice(0, 200_000)).slice(0, 20_000))) { ev.careersFound = true; ev.careersUrl ??= r.url; if (needsScript(r.text)) ev.jsShell = true; }
    return p;
  };
  const tryVerify = async (layer, how = "page") => {
    const v = await verifyFeeds(client, employer, feedsSeen.filter((f) => !ev.tried.some((t) => t.key === `${f.ats}|${f.token}|${f.site ?? ""}`)), { how, spend });
    for (const f of feedsSeen) if (!ev.tried.some((t) => t.key === `${f.ats}|${f.token}|${f.site ?? ""}`)) ev.tried.push({ key: `${f.ats}|${f.token}|${f.site ?? ""}`, layer });
    if (v.emptyBoard) ev.emptyBoard = true;
    for (const t of v.tried) (ev.boardChecks ??= []).push({ ats: t.ats, answered: t.answered, status: t.status, count: t.count, owner: t.owner, layer });
    return v;
  };

  // 1a. The listed address is itself a board: its own list says.
  addFeeds(boardsIn([start.href], atsFrom).feeds);
  ev.layers.push("ats_api");
  let v = await tryVerify("ats_api");
  if (v.verified) return out("verified", { layer: "ats_api", ...v });

  // 1b. The systems asked by the employer's own name (a token per system).
  if (opts.byName !== false) {
    const named = tokensFor(employer.name, start.href);
    const guesses = [];
    // A system that states whose board it is may be asked by either name; one
    // that does not, only by the employer's own web name where its name agrees.
    for (const spec of API_SYSTEMS.filter((s) => s.byName)) {
      for (const token of named.tokens) if (spec.states || (named.agree && token === named.label && token.length >= 5)) guesses.push({ ats: spec.ats, token, byName: true });
    }
    const vv = await verifyFeeds(client, employer, guesses, { how: named.agree ? "name-agree" : "name", spend });
    ev.byName = { asked: vv.tried.length, answered: vv.tried.filter((t) => t.answered).length, rejected: vv.tried.filter((t) => t.answered && !t.owner).length };
    if (vv.emptyBoard) ev.emptyBoard = true;
    if (vv.verified) return out("verified", { layer: "ats_api", ...vv });
  }

  // 2. Sitemaps (robots.txt Sitemap lines).
  ev.layers.push("sitemap");
  const rb = spend() && !offsite ? await client.robotsFor(origin) : { all: true, sitemaps: [] };
  if (rb.refused) ev.refused ??= { status: rb.refused, retryAfter: null, wall: null };
  if (rb.error) ev.net ??= rb.error;
  const careersCandidates = [];
  for (const sm of (rb.sitemaps ?? []).slice(0, 2)) {
    if (!spend() || ev.refused) break;
    const r = await client.get(sm, { accept: "application/xml,text/xml;q=0.9,*/*;q=0.5" });
    if (!(r.status >= 200 && r.status < 300)) continue;
    let { sitemaps, urls } = sitemapEntries(r.text);
    for (const child of jobSitemaps(sitemaps).slice(0, 1)) {
      if (!spend()) break;
      const c = await client.get(child, { accept: "application/xml,text/xml;q=0.9,*/*;q=0.5" });
      if (c.status >= 200 && c.status < 300) urls = urls.concat(sitemapEntries(c.text).urls);
    }
    const { feeds, others } = boardsIn(urls.slice(0, 5000), atsFrom);
    addFeeds(feeds);
    addOthers(others);
    const cs = sitemapCareers(urls.map((u) => `<loc>${u}</loc>`).join(""));
    ev.sitemapCareers += cs.length;
    for (const u of cs) if (!careersCandidates.includes(u)) careersCandidates.push(u);
  }
  v = await tryVerify("sitemap");
  if (v.verified) return out("verified", { layer: "sitemap", ...v });

  // 3. JSON-LD JobPosting on the careers page (the listed address, then a sitemap's careers address).
  ev.layers.push("careers_page");
  if (!ev.refused) {
    await readOwn(start.href);
    if (!ev.careersFound && careersCandidates[0]) await readOwn(careersCandidates[0]);
  }
  v = await tryVerify("careers_page");
  if (v.verified) return out("verified", { layer: "careers_page", ...v });

  // 4. RSS/Atom job feeds the pages announce.
  ev.layers.push("feed");
  for (const p of pages.slice(0, 2)) {
    for (const f of feedLinksIn(p.text, p.url).slice(0, 2)) {
      if (!spend() || ev.refused) break;
      const r = await client.page(f);
      if (r.status >= 200 && r.status < 300 && isJobFeed(r.text, f)) {
        ev.feedItems += feedItems(r.text).length;
        const { feeds, others } = boardsIn(feedItems(r.text).map((i) => i.link).filter(Boolean), atsFrom);
        addFeeds(feeds);
        addOthers(others);
      }
    }
  }
  v = await tryVerify("feed");
  if (v.verified) return out("verified", { layer: "feed", ...v });

  // 5. Careers links from the front page (same site), then the usual paths.
  ev.layers.push("navigation");
  if (!ev.refused) {
    const front = await readOwn(`${origin}/`);
    const host = new URL(origin).hostname.toLowerCase();
    const links = careersLinks([...(pages[0] ? addressesOf(pages[0].text, pages[0].url) : []), ...(front ? addressesOf(front.text, front.url) : [])], host);
    for (const l of links.slice(0, 2)) {
      if (ev.refused || !spend()) break;
      if (pages.some((p) => p.url.replace(/\/+$/, "") === l.replace(/\/+$/, ""))) continue;
      await readOwn(l);
      if (feedsSeen.length) break;
    }
  }
  v = await tryVerify("navigation");
  if (v.verified) return out("verified", { layer: "navigation", ...v });

  // 6. The Common Crawl index: the employer's careers addresses it has seen,
  // when the site refused, hid them, or named no board.
  ev.layers.push("commoncrawl");
  if (offsite) ev.offsite = true;
  if (opts.cc && opts.cc.index && spend() && (ev.refused || !ev.careersFound || !feedsSeen.length)) {
    const domain = baseDomain(start.hostname);
    const q = `${opts.cc.index}?url=${encodeURIComponent(domain)}&matchType=domain&output=json&fl=url,status&filter=status:200&filter=${encodeURIComponent("url:.*(careers?|jobs?|employment|join-?us|opportunities|vacancies).*")}&limit=60`;
    const r = await client.get(q, { accept: "application/json,text/plain;q=0.9" });
    if (r.status >= 200 && r.status < 300) {
      const urls = [];
      for (const line of r.text.split("\n")) { try { const u = JSON.parse(line)?.url; if (u) urls.push(u); } catch { /* skip */ } }
      const careers = [...new Set(urls.map((u) => u.split("?")[0]).filter((u) => CAREERISH.test(u)))].sort((a, b) => a.length - b.length);
      // Boards the archived addresses name (a careers address that is a hiring system's own): asked of the system, never the site.
      addFeeds(boardsIn(urls.slice(0, 60), atsFrom).feeds);
      ev.ccCareers = careers.length;
      ev.ccStatus = "answered";
      if (careers.length) ev.ccCareersUrl = careers[0];
      // Read the shortest careers address the index names, where the site lets it be read.
      for (const u of careers.slice(0, 1)) {
        let h = "";
        try { h = new URL(u).hostname.toLowerCase(); } catch { continue; }
        if (client.deferred.has(h)) continue;
        await readOwn(u);
      }
    } else ev.ccStatus = r.deferred ? "deferred" : r.error ? `error ${r.error}` : `HTTP ${r.status}`;
    v = await tryVerify("commoncrawl");
    if (v.verified) return out("verified", { layer: "commoncrawl", ...v });
  }

  // 7. Recognition by a free model, of the page's shape, de-identified (optional).
  const others = Object.keys(ev.others);
  if (typeof opts.ai === "function" && !others.length && !feedsSeen.length && pages.length) {
    ev.layers.push("ai_recognition");
    const p = pages.find((x) => CAREERISH.test(x.url)) ?? pages[0];
    const shape = pageShape(p.text, p.url);
    try {
      const got = parseRecognition(await opts.ai(recognitionPrompt(shape)), shape);
      if (got) { ev.aiSystem = got.system; ev.others[got.system] = got.host; }
    } catch { /* optional */ }
  }

  // 8. Hand back to the browser resolver.
  ev.layers.push("browser");
  if (ev.emptyBoard) return out("empty_board", { layer: "ats_api" });
  const top = Object.keys(ev.others)[0];
  if (top) return out("recognised", { system: top, layer: ev.aiSystem === top ? "ai_recognition" : "page" });
  if (ev.refused) return out("refused");
  return out("none");
}

// ---------------------------------------------------------------------------
// For the resolver's call point (resolve.mjs, after the cheap pass, before
// the browser): a result in the shape the resolver's worker reads ("seen").
// A board on a system the resolver reads as a feed is handed over as a feed
// (its bestFeed checks it again before saving); a board on a system read by
// a job of its own (boards.mjs, icims.mjs) or with no reader yet is handed
// over as that system at its host, so the resolver's own note says "runs on
// X at host" and READ_SYSTEMS decides, as for any page. Recognition is never
// passed off as a working reader.
// ---------------------------------------------------------------------------
const RESOLVER_FEEDS = new Set(["workday", "greenhouse", "lever", "ashby", "smartrecruiters", "workable"]);
const BOARD_HOST = { bamboohr: "bamboohr.com", jazzhr: "applytojob.com", recruitee: "recruitee.com", pinpoint: "pinpointhq.com", teamtailor: "teamtailor.com", breezy: "breezy.hr", personio: "jobs.personio.de" };

/** discoverEmployer's result as the resolver's `seen`, or null (the browser goes on as before). */
export function resolverSeen(d, careersUrl) {
  if (!d) return null;
  const base = { feeds: [], others: new Map(), hosts: new Map(), ways: new Map(), pages: d.requests ?? 0, final: d.careersUrl ?? careersUrl, blocked: null, via: "intel" };
  if (d.status === "verified" && d.feed) {
    if (RESOLVER_FEEDS.has(d.feed.ats)) return { ...base, feeds: [d.feed] };
    const f = d.feed;
    const host = f.host ?? (BOARD_HOST[f.ats] ? `${f.token}.${BOARD_HOST[f.ats]}` : f.ats === "jobvite" ? `jobs.jobvite.com/${f.token}` : f.ats === "rippling" ? `ats.rippling.com/${f.token}` : "");
    return { ...base, others: new Map([[f.ats, 1]]), hosts: new Map([[f.ats, host]]) };
  }
  if (d.status === "recognised" && d.system) {
    const at = d.evidence?.others?.[d.system];
    return { ...base, others: new Map([[d.system, 1]]), hosts: new Map([[d.system, typeof at === "string" ? at : ""]]) };
  }
  if (d.status === "refused" && d.evidence?.refused?.status) return { ...base, blocked: `HTTP ${d.evidence.refused.status}` };
  return null;
}
