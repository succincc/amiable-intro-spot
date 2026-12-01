// The cheap pass before the browser (resolve.mjs): plain requests, many
// employers at once (one request at a time to any one host, paced), the
// cheapest look first. An employer settled here never needs a browser
// visit of a minute or more; only what this pass leaves open goes on to it.
//
// Per employer, in order, stopping at the first answer:
//   1. robots.txt (honoured for this tool's own name and "*"; its Sitemap lines kept)
//   2. the careers address the employer was listed with (natcat: https://domain/careers)
//   3. the front page, and up to two careers links on it (same site)
//   4. the usual careers paths (/careers, /jobs, /employment, ...)
//   5. the sitemap: the first careers address it lists
// Each page is read for: links/frames/scripts/forms to a hiring system
// (the resolver's own atsFrom), and schema.org JobPosting in its JSON-LD
// (posting dates: the evidence of active hiring on an employer's own site).
// A site that refuses (401/403/429, or robots.txt says no) is left alone:
// no other path on it is tried in this pass.
//
// Honest: its own User-Agent, nothing signed in to, no human check touched.
// Pure helpers plus probe()/prepass() with the fetch injected (unit.mjs).

export const UA_PROBE = "ApplyNow/1.0 (job search tool; looks for public careers pages; respects robots.txt)";
export const PATHS = ["/careers", "/jobs", "/careers/", "/employment", "/join-us", "/about/careers", "/company/careers", "/work-with-us"];
const CAREERISH = /(^|[/._-])(careers?|jobs?|employment|join-?us|join-our-team|work-?with-?us|opportunities|openings|vacancies|hiring|job-?openings)([/._?#-]|$)/i;
const ADAPTER_QUEUE = new Set(["adp", "paylocity", "ukg"]);

/** robots.txt: the rules for this tool ("applynow") or else "*", and the sitemaps. */
export function robotsRules(text) {
  const groups = [];
  let cur = null;
  const sitemaps = [];
  for (const raw of String(text ?? "").split(/\r?\n/)) {
    const line = raw.replace(/#.*/, "").trim();
    const m = line.match(/^([A-Za-z-]+)\s*:\s*(.*)$/);
    if (!m) continue;
    const k = m[1].toLowerCase();
    const v = m[2].trim();
    if (k === "sitemap") { if (/^https?:\/\//i.test(v) && sitemaps.length < 5) sitemaps.push(v); continue; }
    if (k === "user-agent") {
      if (!cur || cur.rules.length) { cur = { agents: [], rules: [] }; groups.push(cur); }
      cur.agents.push(v.toLowerCase());
      continue;
    }
    if (!cur) continue;
    // A hostile robots.txt cannot make the matcher slow: short rules, few wildcards, a bounded list.
    if ((k === "disallow" || k === "allow") && v.length <= 200 && (v.match(/\*/g) ?? []).length <= 6 && cur.rules.length < 500) cur.rules.push({ allow: k === "allow", path: v });
  }
  const mine = groups.find((g) => g.agents.some((a) => a.includes("applynow"))) ?? groups.find((g) => g.agents.includes("*"));
  return { rules: mine?.rules ?? [], sitemaps };
}

/** Whether robots.txt lets this path be read (longest match wins; Allow wins a tie). */
export function allowed(rules, path) {
  let best = null;
  for (const r of rules ?? []) {
    if (!r.path) continue; // "Disallow:" with nothing: everything allowed
    const re = new RegExp("^" + r.path.replace(/[.+?^${}()|[\]\\]/g, "\\$&").replace(/\*/g, ".*").replace(/\\\$$/, "$"));
    if (!re.test(path)) continue;
    if (!best || r.path.length > best.path.length || (r.path.length === best.path.length && r.allow)) best = r;
  }
  return !best || best.allow;
}

/**
 * A hiring system's address written anywhere in a page (a careers widget's
 * script, a page's own JSON): every system resolve.mjs atsFrom reads or
 * names. Only what atsFrom then recognises counts, and a board is still
 * checked against the employer's name before it is kept (bestFeed).
 */
export const SYSTEM_ADDRESS = /https?:\/\/[a-z0-9.-]+\.(?:greenhouse\.io|lever\.co|ashbyhq\.com|myworkdayjobs\.com|myworkdaysite\.com|smartrecruiters\.com|workable\.com|icims\.com|adp\.com|paylocity\.com|ultipro\.com|ukg\.com|bamboohr\.com|applytojob\.com|dayforcehcm\.com|paycomonline\.net|oraclecloud\.com|successfactors\.(?:com|eu)|sapsf\.(?:com|eu)|jobs2web\.com|taleo\.net|jobvite\.com|eightfold\.ai|brassring\.com|avature\.net|teamtailor\.com|recruitee\.com|pinpointhq\.com|csod\.com|hirebridge\.com|breezy\.hr|rippling\.com|recruitingbypaycor\.com|paycor\.com|isolvedhire\.com|applicantpro\.com|hireology\.com|clearcompany\.com|zohorecruit\.(?:com|eu|in)|personio\.(?:com|de)|harri\.com|fountain\.com|paradox\.ai|governmentjobs\.com)(?![a-z0-9-])[^\s"'<>\\)]*/gi;

/** Every address a page names (links, frames, scripts, forms), absolute. */
export function addressesOf(html, base) {
  const out = new Set();
  const re = /<(?:a|form|iframe|script|link|meta|div|button|span)\b[^>]*?\s(?:href|action|src|content|data-src|data-url|data-href|data-link)\s*=\s*["']([^"']+)["']/gi;
  for (const m of String(html ?? "").matchAll(re)) {
    try {
      const u = new URL(m[1].replace(/&amp;/g, "&").trim(), base).href;
      if (/^https?:/i.test(u)) out.add(u);
    } catch { /* not an address */ }
    if (out.size >= 3000) break;
  }
  // Addresses written into scripts (a careers widget's board URL).
  // Written inside JSON too (a page's own data, "https:\/\/jobs.lever.co\/acme"),
  // so escaped slashes are read as slashes first.
  const text = String(html ?? "").replace(/\\u002[fF]/g, "/").replace(/\\\//g, "/");
  for (const m of text.matchAll(SYSTEM_ADDRESS)) {
    out.add(m[0]);
    if (out.size >= 3200) break;
  }
  return [...out];
}

/** schema.org JobPosting in a page's JSON-LD: how many, and the newest datePosted. */
export function jobPostingsIn(html) {
  let count = 0;
  let newest = null;
  const visit = (x) => {
    if (!x || typeof x !== "object") return;
    if (Array.isArray(x)) { for (const y of x) visit(y); return; }
    // "JobPosting", "schema:JobPosting" or "https://schema.org/JobPosting".
    const isJob = (v) => typeof v === "string" && /^(?:(?:https?:\/\/)?schema\.org\/|schema:)?JobPosting$/.test(v);
    const t = x["@type"];
    if (isJob(t) || (Array.isArray(t) && t.some(isJob))) {
      count++;
      const d = Date.parse(String(x.datePosted ?? ""));
      if (Number.isFinite(d) && (!newest || d > newest)) newest = d;
    }
    if (x["@graph"]) visit(x["@graph"]);
    if (x.itemListElement) visit(x.itemListElement);
    if (x.item) visit(x.item);
    if (x.mainEntity) visit(x.mainEntity);
  };
  for (const m of String(html ?? "").matchAll(/<script[^>]+type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi)) {
    try { visit(JSON.parse(m[1].trim())); } catch { /* a broken block is skipped */ }
  }
  // Microdata (itemtype="https://schema.org/JobPosting", alone or among other
  // types), where the page has no JSON-LD of its own: each one counted, and
  // the datePosted read only from within it (up to the next item's type).
  if (!count) {
    const text = String(html ?? "");
    const types = [...text.matchAll(/\sitemtype\s*=\s*["']([^"']*)["']/gi)];
    for (let i = 0; i < types.length && count < 500; i++) {
      if (!/(^|\s)https?:\/\/schema\.org\/JobPosting(\s|$)/i.test(types[i][1].trim())) continue;
      count++;
      const part = text.slice(types[i].index, types[i + 1]?.index ?? text.length).slice(0, 200_000);
      const m = part.match(/<([a-z]+)\b([^>]*\sitemprop\s*=\s*["']datePosted["'][^>]*)>([^<]{0,40})/i);
      if (!m) continue;
      const v = m[2].match(/\s(?:content|datetime)\s*=\s*["']([^"']+)["']/i)?.[1] ?? m[3];
      const d = Date.parse(String(v ?? "").trim());
      if (Number.isFinite(d) && (!newest || d > newest)) newest = d;
    }
  }
  return { count, newest: newest ? new Date(newest).toISOString().slice(0, 10) : null };
}

/** Same-site careers links on a page, the likeliest first. */
export function careersLinks(urls, host) {
  const base = String(host ?? "").replace(/^www\./, "");
  const out = [];
  for (const u of urls) {
    let x;
    try { x = new URL(u); } catch { continue; }
    const h = x.hostname.toLowerCase().replace(/^www\./, "");
    if (h !== base && !h.endsWith(`.${base}`)) continue;
    if (!CAREERISH.test(x.pathname) && !CAREERISH.test(h.split(".")[0])) continue;
    if (/\.(pdf|jpe?g|png|gif|svg|css|js|xml|zip|docx?)$/i.test(x.pathname)) continue;
    const k = `${x.origin}${x.pathname}`.replace(/\/+$/, "");
    if (!out.includes(k)) out.push(k);
  }
  return out.sort((a, b) => a.length - b.length).slice(0, 4);
}

/** The careers addresses a sitemap lists (first ones only). */
export function sitemapCareers(xml) {
  const out = [];
  for (const m of String(xml ?? "").matchAll(/<loc>\s*([^<\s]+)\s*<\/loc>/gi)) {
    let path;
    try { path = new URL(m[1], "https://x.invalid").pathname; } catch { continue; }
    if (CAREERISH.test(path)) out.push(m[1]);
    if (out.length >= 5) break;
  }
  return out;
}

/** What a page tells: systems by atsFrom (feeds it can read, others it can only name), postings. */
export function readPage(html, url, atsFrom) {
  const feeds = [];
  const others = new Map();
  const hosts = new Map();
  const urls = addressesOf(html, url);
  for (const u of [url, ...urls]) {
    const t = atsFrom(u);
    if (!t) continue;
    if (t.other) {
      others.set(t.other, (others.get(t.other) ?? 0) + 1);
      if (!hosts.has(t.other)) hosts.set(t.other, t.host);
    } else if (!feeds.some((f) => f.ats === t.ats && f.token === t.token && f.site === t.site)) feeds.push(t);
  }
  return { feeds, others, hosts, urls, postings: jobPostingsIn(html) };
}

/**
 * One employer, by plain requests. fetchText(url) -> { status, url (final), text } or throws.
 * Returns { feeds, others, hosts, postings: { count, newest }, careersUrl, requests, refused, robotsNo }.
 */
export async function probe({ careers_url: start }, { fetchText, atsFrom, maxRequests = 8 }) {
  const res = { feeds: [], others: new Map(), hosts: new Map(), postings: { count: 0, newest: null }, careersUrl: null, requests: 0, refused: null, robotsNo: false };
  let origin;
  try { origin = new URL(start).origin; } catch { return res; }
  const host = new URL(origin).hostname.toLowerCase();
  const tried = new Set();
  let rules = [];
  let sitemaps = [];
  const get = async (u) => {
    if (res.refused || res.requests >= maxRequests) return null;
    const k = u.replace(/\/+$/, "").toLowerCase();
    if (tried.has(k)) return null;
    tried.add(k);
    let path;
    try { const x = new URL(u); path = x.pathname + x.search; } catch { return null; }
    if (new URL(u).origin === origin && !allowed(rules, path)) { res.robotsNo = true; return null; }
    res.requests++;
    try {
      const r = await fetchText(u);
      if ([401, 403, 429].includes(r.status)) { res.refused = `HTTP ${r.status}`; return null; }
      return r.status >= 200 && r.status < 300 ? r : null;
    } catch {
      return null;
    }
  };
  const take = (page) => {
    if (!page) return false;
    const seen = readPage(page.text, page.url, atsFrom);
    for (const f of seen.feeds) if (!res.feeds.some((x) => x.ats === f.ats && x.token === f.token && x.site === f.site)) res.feeds.push(f);
    for (const [k, n] of seen.others) { res.others.set(k, (res.others.get(k) ?? 0) + n); if (!res.hosts.has(k)) res.hosts.set(k, seen.hosts.get(k)); }
    if (seen.postings.count) {
      res.postings.count += seen.postings.count;
      if (seen.postings.newest && (!res.postings.newest || seen.postings.newest > res.postings.newest)) res.postings.newest = seen.postings.newest;
      res.careersUrl ??= page.url;
    }
    page.links = careersLinks(seen.urls, host);
    return Boolean(res.feeds.length || res.others.size);
  };
  // 1. robots.txt
  try {
    res.requests++;
    const r = await fetchText(`${origin}/robots.txt`);
    if (r.status >= 200 && r.status < 300 && !/<html/i.test(r.text.slice(0, 300))) ({ rules, sitemaps } = robotsRules(r.text));
    if ([401, 403, 429].includes(r.status)) { res.refused = `HTTP ${r.status}`; return res; }
  } catch { /* no robots.txt: nothing forbidden */ }
  tried.add(`${origin}/robots.txt`.toLowerCase());
  // 2. the listed careers address
  const first = await get(start);
  if (first && first.url && CAREERISH.test(new URL(first.url).pathname)) res.careersUrl ??= first.url;
  if (take(first)) { res.careersUrl ??= first.url; return res; }
  // 3. the front page and its careers links
  const front = await get(`${origin}/`);
  if (take(front)) return res;
  for (const l of [...(first?.links ?? []), ...(front?.links ?? [])].slice(0, 2)) {
    const p = await get(l);
    if (p) res.careersUrl ??= p.url;
    if (take(p)) { res.careersUrl = p.url; return res; }
  }
  // 4. the usual paths
  for (const p of PATHS) {
    if (res.requests >= maxRequests - 1 || res.refused) break;
    const page = await get(`${origin}${p}`);
    if (page) res.careersUrl ??= page.url;
    if (take(page)) { res.careersUrl = page.url; return res; }
  }
  // 5. the sitemap's first careers address
  if (sitemaps.length && !res.refused) {
    const sm = await get(sitemaps[0]);
    for (const u of sitemapCareers(sm?.text).slice(0, 1)) {
      const page = await get(u);
      if (page) res.careersUrl ??= page.url;
      if (take(page)) { res.careersUrl = page.url; return res; }
    }
  }
  return res;
}

/** A plain fetch for probe(): own User-Agent, size and time capped, redirects followed. */
export function plainFetch({ timeoutMs = 12_000, maxBytes = 1_500_000 } = {}) {
  return async (url) => {
    const r = await fetch(url, { headers: { "User-Agent": UA_PROBE, Accept: "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.5" }, redirect: "follow", signal: AbortSignal.timeout(timeoutMs) });
    const ct = r.headers.get("content-type") ?? "";
    let text = "";
    if (r.ok && /text|html|xml|json/i.test(ct || "text")) {
      const reader = r.body?.getReader();
      let got = 0;
      const parts = [];
      if (reader) {
        for (;;) {
          const { done, value } = await reader.read();
          if (done) break;
          got += value.length;
          parts.push(Buffer.from(value));
          if (got > maxBytes) { reader.cancel().catch(() => {}); break; }
        }
      }
      text = Buffer.concat(parts).toString("utf8");
    } else {
      r.body?.cancel?.().catch(() => {});
    }
    return { status: r.status, url: r.url || url, text };
  };
}

/**
 * Pacing per host: one request at a time to a host, at least gapMs apart.
 * Wraps a fetchText.
 */
export function paced(fetchText, { gapMs = 1500, now = () => Date.now(), sleep = (ms) => new Promise((r) => setTimeout(r, ms)) } = {}) {
  const next = new Map();
  const chain = new Map();
  // Anything after the address (validators, a request's method and body) is passed on as given.
  return (url, ...rest) => {
    let h;
    try { h = new URL(url).hostname.toLowerCase(); } catch { return fetchText(url, ...rest); }
    const run = async () => {
      const wait = (next.get(h) ?? 0) - now();
      if (wait > 0) await sleep(wait);
      try { return await fetchText(url, ...rest); } finally { next.set(h, now() + gapMs); }
    };
    const p = (chain.get(h) ?? Promise.resolve()).then(run, run);
    chain.set(h, p.catch(() => {}));
    return p;
  };
}

/**
 * The cheap pass over a list, `concurrency` employers at once, within a time
 * budget. Returns Map(id -> probe result). An employer whose address is a
 * hiring system already, or on a host already being probed, is left to the
 * resolver as before (no host is asked twice at once).
 */
export async function prepass(list, { fetchText, atsFrom, concurrency = 12, budgetMs = 15 * 60_000, now = () => Date.now() } = {}) {
  const out = new Map();
  const started = now();
  const pf = paced(fetchText);
  const busy = new Set();
  let i = 0;
  const worker = async () => {
    for (;;) {
      if (now() - started > budgetMs) return;
      const c = list[i++];
      if (!c) return;
      let host;
      try { host = new URL(c.careers_url).hostname.toLowerCase().replace(/^www\./, ""); } catch { continue; }
      const named = atsFrom(c.careers_url);
      if ((named && !named.other) || busy.has(host)) continue;
      busy.add(host);
      try {
        out.set(c.id, await probe(c, { fetchText: pf, atsFrom }));
      } catch { /* left to the browser */ } finally {
        busy.delete(host);
      }
    }
  };
  await Promise.all(Array.from({ length: Math.max(1, concurrency) }, worker));
  return out;
}

/**
 * The resolver's order: never looked at first (as before), and among those
 * the people's regions first (NJ, then NY/PA, then the rest of the East
 * Coast, then elsewhere), then natcat's catalogue priority. Reads only the
 * record's note ("list: cold-overture NJ; catalogue priority 71.2").
 */
export function regionRank(note) {
  const st = String(note ?? "").match(/\b(?:list|found):[^;]*?\b([A-Z]{2})\b(?=;|$)/)?.[1] ?? null;
  if (st === "NJ") return 3;
  if (st === "NY" || st === "PA") return 2;
  if (st && ["CT", "MA", "RI", "NH", "VT", "ME", "DE", "MD", "DC", "VA", "WV", "NC", "SC", "GA", "FL"].includes(st)) return 1;
  return 0;
}
export function orderForResolver(list) {
  const prio = (n) => Number(String(n ?? "").match(/catalogue priority (\d+(?:\.\d+)?)/)?.[1] ?? 0);
  return list
    .map((c, i) => ({ c, i, fresh: c.status === "pending" || c.checked_at == null ? 1 : 0, r: regionRank(c.note), p: prio(c.note) }))
    .sort((a, b) => b.fresh - a.fresh || b.r - a.r || b.p - a.p || a.i - b.i)
    .map((x) => x.c);
}

/** The note for an employer seen on a system an adapter is being built for (ADP, Paylocity, UKG): queued, not dropped. */
export function queueNote(system, host) {
  return ADAPTER_QUEUE.has(system) ? `runs on ${system}${host ? ` at ${host}` : ""}, queued for its adapter` : null;
}

/** The adapter queue from the shared list's notes: { system: count } for ADP, Paylocity and UKG. */
export function adapterQueue(rows) {
  const q = { adp: 0, paylocity: 0, ukg: 0 };
  for (const r of rows ?? []) {
    const m = String(r?.note ?? "").match(/runs on (adp|paylocity|ukg)\b/i);
    if (m) q[m[1].toLowerCase()]++;
  }
  return q;
}

// ---------------------------------------------------------------------------
// Bench on public records (no database): the cold tier's shortlist, the
// people's states first, through the cheap pass; a board seen is checked
// against its own public list (Greenhouse, Lever, Ashby, SmartRecruiters,
// Workable). Counts only; no employer is named.
//   node careersprobe.mjs --bench shortlist.ndjson.gz [--n 300] [--states NJ,NY,PA] [--concurrency 12]
const LIST_URL = {
  greenhouse: (t) => `https://boards-api.greenhouse.io/v1/boards/${encodeURIComponent(t.token)}/jobs`,
  lever: (t) => `https://api.lever.co/v0/postings/${encodeURIComponent(t.token)}?mode=json`,
  ashby: (t) => `https://api.ashbyhq.com/posting-api/job-board/${encodeURIComponent(t.token)}`,
  smartrecruiters: (t) => `https://api.smartrecruiters.com/v1/companies/${encodeURIComponent(t.token)}/postings?limit=1`,
  workable: (t) => `https://apply.workable.com/api/v1/widget/accounts/${encodeURIComponent(t.token)}`,
};
async function listCount(t) {
  if (t.ats === "workday") {
    const r = await fetch(`https://${t.token}.${t.pod}.myworkdayjobs.com/wday/cxs/${t.token}/${t.site}/jobs`, { method: "POST", headers: { "User-Agent": UA_PROBE, "Content-Type": "application/json", Accept: "application/json" }, body: JSON.stringify({ appliedFacets: {}, limit: 1, offset: 0, searchText: "" }), signal: AbortSignal.timeout(12_000) });
    return r.ok ? Number((await r.json()).total ?? 0) : null;
  }
  const u = LIST_URL[t.ats]?.(t);
  if (!u) return null;
  const r = await fetch(u, { headers: { "User-Agent": UA_PROBE, Accept: "application/json" }, signal: AbortSignal.timeout(12_000) });
  if (!r.ok) return null;
  const j = await r.json().catch(() => null);
  return Array.isArray(j?.jobs) ? j.jobs.length : Array.isArray(j) ? j.length : Number(j?.totalFound ?? j?.jobs?.length ?? 0);
}
// No top-level await: resolve.mjs imports this module, and loads only once this one has finished loading.
if (process.argv[1]?.endsWith("careersprobe.mjs") && process.argv.includes("--bench")) {
  bench().then(() => process.exit(0), (e) => { console.error(`bench: ${String(e?.message ?? e).slice(0, 120)}`); process.exit(1); });
}
async function bench() {
  // Nothing this prints names an employer or a place: see quiet.mjs.
  (await import("./quiet.mjs")).guardLogs();
  const arg = (k, d) => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : d; };
  const fs = await import("node:fs");
  const zlib = await import("node:zlib");
  const read = await benchAtsFrom();
  const n = Number(arg("--n", 300));
  const states = String(arg("--states", "NJ,NY,PA")).split(",");
  const lines = zlib.gunzipSync(fs.readFileSync(arg("--bench")), { maxOutputLength: 64 << 20 }).toString("utf8").split("\n").filter(Boolean);
  const rows = [];
  const seenDomain = new Set();
  for (const l of lines) {
    let r; try { r = JSON.parse(l); } catch { continue; }
    if (!r.domain || !states.includes(r.state) || seenDomain.has(r.domain)) continue;
    seenDomain.add(r.domain);
    rows.push({ id: rows.length, careers_url: `https://${r.domain}/careers`, state: r.state, cls: r.class });
    if (rows.length >= n) break;
  }
  const t0 = Date.now();
  const res = await prepass(rows, { fetchText: plainFetch(), atsFrom: read, concurrency: Number(arg("--concurrency", 12)), budgetMs: 20 * 60_000 });
  const secs = (Date.now() - t0) / 1000;
  const by = {};
  const add = (st, k, v = 1) => { (by[st] ??= { probed: 0, requests: 0, board_seen: 0, board_verified: 0, board_with_openings: 0, other_system: 0, adapter_queue: 0, jobposting_markup: 0, jobposting_30d: 0, careers_page: 0, refused: 0, robots_no: 0, nothing: 0 })[k] += v; };
  const since = Date.now() - 30 * 86_400_000;
  const others = {};
  await Promise.all([...res.entries()].map(async ([id, r]) => {
    const st = String(rows[id].state).toLowerCase(); // lowercase: the log guard masks state codes
    add(st, "probed"); add(st, "requests", r.requests);
    if (r.careersUrl) add(st, "careers_page");
    if (r.postings.count) add(st, "jobposting_markup");
    if (r.postings.newest && Date.parse(r.postings.newest) >= since) add(st, "jobposting_30d");
    if (r.refused) add(st, "refused");
    if (r.robotsNo) add(st, "robots_no");
    if (r.feeds.length) {
      add(st, "board_seen");
      for (const f of r.feeds.slice(0, 3)) {
        const c = await listCount(f).catch(() => null);
        if (c != null) { add(st, "board_verified"); if (c > 0) add(st, "board_with_openings"); break; }
      }
    } else if (r.others.size) {
      add(st, "other_system");
      const top = [...r.others.entries()].sort((a, b) => b[1] - a[1])[0][0];
      others[top] = (others[top] ?? 0) + 1;
      if (ADAPTER_QUEUE.has(top)) add(st, "adapter_queue");
    } else if (!r.postings.count && !r.refused) add(st, "nothing");
  }));
  const all = Object.values(by).reduce((a, b) => { for (const [k, v] of Object.entries(b)) a[k] = (a[k] ?? 0) + v; return a; }, {});
  console.log(`cheap pass bench: ${res.size} of ${rows.length} employer(s) from the cold shortlist (${states.join("/").toLowerCase()}) in ${Math.round(secs)} s (${(res.size / Math.max(1, secs) * 60).toFixed(1)} a minute), ${all.requests ?? 0} request(s)`);
  for (const [st, v] of Object.entries(by).sort()) console.log(`  ${st}: ${JSON.stringify(v)}`);
  console.log(`  all: ${JSON.stringify(all)}`);
  console.log(`  other systems: ${JSON.stringify(others)}`);
}

/** resolve.mjs's own atsFrom, loaded with its main switched off (playwright installed, no browser needed). */
async function benchAtsFrom() {
  process.env.RESOLVE_IMPORT_ONLY = "1";
  const m = await import("./resolve.mjs");
  return m.atsFrom;
}
