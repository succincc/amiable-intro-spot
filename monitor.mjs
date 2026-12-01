// The catalogue as a monitored network: every employer with a website in the
// cold tier (natcold.py's public records) is looked at by plain requests,
// re-looked at on a schedule that follows what was found, and what is worth
// acting on is handed to the existing path (resolve.mjs: the board's own list
// is checked, then `companies`, then the quick reader, scoring, the queue and
// the applier, each with its own rules).
//
// What this adds to the cheap pass (careersprobe.mjs), and why:
//   - geographic partitions: the list is cut by state and ZIP3 (NJ's ZIP3s
//     stand in for its counties; the cold tier keeps no county), and the
//     partitions are packed into a bounded number of shards, the priority
//     counties first, so several runners can share one pass (resolve.yml);
//   - one look per registrable domain: every location and employer that
//     shares a domain shares the answer;
//   - a careers-page cache (ETag, Last-Modified, a hash of what the page
//     names): a re-look sends the validators back and stops at "not
//     modified" or an unchanged page, so it costs the robots.txt check and
//     one page, both conditional;
//   - back-off: an employer hiring near somebody is looked at daily, one with
//     nothing 7, 14, 30, then 60 days apart; a change starts it over;
//   - the owner's shares (60% NJ, 20% NY+PA, 15% the rest of the East Coast,
//     5% remote) over each run's looks, with a share no region can use
//     passed to the others;
//   - the browser only for what the plain pass leaves undecided, the
//     employers showing signs of hiring first.
//
// The rules of the cheap pass are kept: robots.txt is obeyed, a 401/403/429
// ends the visit to that site (and backs it off a month), one request at a
// time per host at least 1.5 s apart, an honest User-Agent, no search engine
// is asked anything. Page content is data: only addresses and JobPosting
// markup are read from it.
//
// The cache is a small gzipped file per shard (an Actions cache, not
// database rows): see docs/completion/fc-monitor.md for the sizes.
// Counts only are printed; an employer appears as employer-xxxxx.
import crypto from "node:crypto";
import zlib from "node:zlib";
import { probe, paced, allowed, robotsRules, readPage, addressesOf, jobPostingsIn, UA_PROBE } from "./careersprobe.mjs";
import { seal, unseal, retryAfterMs } from "./cadence.mjs";
import { maskOf, reconsider, FAILURES } from "./discoknow.mjs";

const DAY = 86_400_000;

// ---------------------------------------------------------------------------
// Domains: one look per registrable domain.
// ---------------------------------------------------------------------------
// Second-level suffixes under which a name is registered one label further in
// (a short list: the cold tier is US records, so the US locality names matter).
const MULTI = new Set(["co.uk", "org.uk", "ac.uk", "gov.uk", "com.au", "net.au", "org.au", "co.nz", "co.jp", "com.br", "com.mx", "co.in", "co.za", "com.cn", "co.il", "com.sg"]);
const US_INNER = new Set(["k12", "cc", "lib", "tec", "state", "dst", "cog", "mus", "gen"]);

/** The registrable domain of a host or address ("careers.acme.com" -> "acme.com"; "twp.x.nj.us" -> "x.nj.us"). */
export function registrableDomain(raw) {
  let h = String(raw ?? "").trim().toLowerCase();
  if (!h) return null;
  if (/^[a-z][a-z0-9+.-]*:\/\//.test(h)) {
    try { h = new URL(h).hostname; } catch { return null; }
  }
  h = h.split("/")[0].split(":")[0].replace(/\.$/, "").replace(/^www\d*\./, "");
  if (!/^[a-z0-9-]+(\.[a-z0-9-]+)*\.[a-z]{2,}$/.test(h)) return null;
  const p = h.split(".");
  if (p.length <= 2) return h;
  if (p.at(-1) === "us" && /^[a-z]{2}$/.test(p.at(-2))) {
    // city.nj.us, and k12/cc/lib.nj.us one further in.
    if (US_INNER.has(p.at(-3)) && p.length >= 4) return p.slice(-4).join(".");
    return p.slice(-3).join(".");
  }
  if (MULTI.has(p.slice(-2).join("."))) return p.slice(-3).join(".");
  return p.slice(-2).join(".");
}

/**
 * The list cut to one row per registrable domain: the most promising row
 * stands for the domain, the others ride along (`members`), so one look
 * answers for every location and employer on it.
 */
export function dedupByDomain(rows) {
  const by = new Map();
  let dropped = 0;
  for (const r of rows ?? []) {
    const d = registrableDomain(r?.domain ?? r?.careers_url);
    if (!d) { dropped++; continue; }
    const have = by.get(d);
    if (!have) { by.set(d, { ...r, domain: d, members: 1 }); continue; }
    have.members++;
    if ((Number(r.promise) || 0) > (Number(have.promise) || 0)) by.set(d, { ...r, domain: d, members: have.members });
  }
  return { rows: [...by.values()], shared: [...by.values()].reduce((n, r) => n + r.members - 1, 0), dropped };
}

// ---------------------------------------------------------------------------
// Geography: partitions, priority, the owner's shares.
// ---------------------------------------------------------------------------
// NJ's ZIP3s for its counties (the cold tier keeps ZIP3, not the county).
// tier 0: the priority counties (Monmouth, Middlesex, Ocean, Mercer, Somerset,
// Union); tier 1: the counties around them; tier 2: the rest of NJ.
// A ZIP3 spans county lines; each is put where most of it lies.
export const NJ_ZIP3 = {
  "077": 0, "087": 0, "088": 0, "089": 0, "085": 0, "086": 0, "070": 0, "072": 0,
  "079": 1, "071": 1, "073": 1, "080": 1, "078": 1,
  "074": 2, "075": 2, "076": 2, "081": 2, "082": 2, "083": 2, "084": 2,
};
const EAST = ["CT", "MA", "RI", "NH", "VT", "ME", "DE", "MD", "DC", "VA", "WV", "NC", "SC", "GA", "FL"];

/** The owner's region for a state: nj, ny_pa, east (the rest of the East Coast), remote (anything else). */
export function regionOf(state) {
  const s = String(state ?? "").toUpperCase();
  if (s === "NJ") return "nj";
  if (s === "NY" || s === "PA") return "ny_pa";
  if (EAST.includes(s)) return "east";
  return "remote";
}

/** 0 NJ priority counties, 1 NJ around them, 2 rest of NJ, 3 NY/PA, 4 East Coast, 5 elsewhere. */
export function geoRank(row) {
  const s = String(row?.state ?? "").toUpperCase();
  if (s === "NJ") return NJ_ZIP3[String(row?.zip3 ?? "")] ?? 2;
  const r = regionOf(s);
  return r === "ny_pa" ? 3 : r === "east" ? 4 : 5;
}

/** A row's partition: state and ZIP3. */
export function partitionKey(row) {
  return `${String(row?.state ?? "XX").toUpperCase()}-${/^\d{3}$/.test(String(row?.zip3 ?? "")) ? row.zip3 : "xxx"}`;
}

export const MAX_SHARDS = 8;
/**
 * Partitions packed into at most n shards (never more than MAX_SHARDS), whole
 * partitions only: the largest first, each to the shard holding least so far
 * (ties to the lower shard), so the shards come out about the same size and
 * each holds partitions of every region. Inside a shard the looks are
 * ordered by priority and spread by the owner's shares (orderLooks), so every
 * shard works on the priority counties first and keeps the 60/20/15/5 mix.
 * The same list always gives the same plan.
 * Returns { shards: [{ id, partitions, employers }], of: { partition: shard id } }.
 */
export function planShards(rows, n) {
  const k = Math.max(1, Math.min(MAX_SHARDS, Math.floor(Number(n) || 1)));
  const count = new Map();
  for (const r of rows ?? []) {
    const p = partitionKey(r);
    count.set(p, (count.get(p) ?? 0) + 1);
  }
  const parts = [...count.keys()].sort((a, b) => count.get(b) - count.get(a) || (a < b ? -1 : a > b ? 1 : 0));
  const shards = Array.from({ length: Math.min(k, Math.max(1, parts.length)) }, (_, i) => ({ id: `s${i}`, partitions: [], employers: 0 }));
  for (const p of parts) {
    let best = shards[0];
    for (const sh of shards) if (sh.employers < best.employers) best = sh;
    best.partitions.push(p);
    best.employers += count.get(p);
  }
  for (const sh of shards) sh.partitions.sort();
  const of = {};
  for (const sh of shards) for (const p of sh.partitions) of[p] = sh.id;
  return { shards, of };
}

/** The shard a row belongs to under a plan (null: a partition the plan never saw). */
export function shardOf(row, plan) {
  return plan?.of?.[partitionKey(row)] ?? null;
}

/** The owner's shares of each run's looks. */
export const SHARES = { nj: 0.6, ny_pa: 0.2, east: 0.15, remote: 0.05 };

/**
 * How many looks each region gets out of `budget`: the shares, with what a
 * region cannot use (fewer due than its share) passed to the others in
 * proportion to their shares, so no look is wasted and none is taken from
 * a region that has work.
 *   due  { region: employers due }
 */
export function allocateLooks(budget, due, shares = SHARES) {
  const out = Object.fromEntries(Object.keys(shares).map((r) => [r, 0]));
  let left = Math.max(0, Math.floor(budget));
  let open = Object.keys(shares).filter((r) => (due[r] ?? 0) > 0);
  while (left > 0 && open.length) {
    const w = open.reduce((s, r) => s + shares[r], 0) || open.length;
    let given = 0;
    for (const r of open) {
      const want = Math.max(1, Math.floor((left * (shares[r] || 1 / open.length)) / w));
      const g = Math.min(want, (due[r] ?? 0) - out[r], left - given);
      out[r] += g;
      given += g;
    }
    left -= given;
    open = open.filter((r) => out[r] < (due[r] ?? 0));
    if (!given) break;
  }
  return out;
}

// ---------------------------------------------------------------------------
// Back-off and the order of looks.
// ---------------------------------------------------------------------------
// Verdicts, one letter each (the cache stays small):
//   B a hiring system the applier reads, its own list answered with openings
//   b such a system seen, its list empty or not confirmed
//   S a system with a reader of its own (READ_SYSTEMS)
//   A a system an adapter is being built for (ADP, Paylocity, UKG)
//   O another system (named, not applied through)
//   J JobPosting markup on the employer's own pages within 30 days
//   C a careers page, nothing recognised on it
//   N nothing found
//   R refused (401/403/429)       X robots.txt says no       D no answer
export const ACTIVE = new Set(["B", "S", "J"]);
export const BACKOFF_DAYS = [7, 14, 30, 60];

/** Days until an employer is looked at again. */
export function intervalDays(entry, { near = false } = {}) {
  if (!entry) return 0;
  if (ACTIVE.has(entry.v)) return near ? 1 : 3;
  if (entry.v === "R") return entry.k > 0 ? 60 : 30; // a refusal is honoured: a month, then two
  if (entry.v === "X") return 60;
  return BACKOFF_DAYS[Math.min(BACKOFF_DAYS.length - 1, Math.max(0, entry.k ?? 0))];
}

/** The back-off step after a look: back to the start when hiring or changed, else one step further. */
export function nextStep(prev, verdict, changed) {
  if (ACTIVE.has(verdict) || changed || !prev) return 0;
  if (verdict === "R") return prev.v === "R" ? 1 : 0;
  return Math.min(BACKOFF_DAYS.length - 1, (prev.k ?? 0) + 1);
}

export const dayOf = (ms) => Math.floor(ms / DAY);
/**
 * Whether an employer is due: never looked at; gone for good (p) only when
 * something new can help and it may touch the site; a set day (x: a
 * Retry-After, a circuit opened, a reconsideration); else its interval.
 */
export function isDue(entry, today, opts = {}) {
  if (!entry) return true;
  if (entry.p) { const r = reconsider(knowOf(entry), opts.caps); return r.yes && !r.offsite; }
  if (entry.x != null) return today >= entry.x;
  return today - (entry.t ?? 0) >= intervalDays(entry, opts);
}
/** A cache entry as discoknow's record (system, failure, gone for good, methods tried). */
export function knowOf(e) {
  return e ? { system: e.s ?? null, fail: e.f ? { cat: e.f, n: e.fn ?? 1 } : null, perm: Boolean(e.p), tried: e.mt ?? 0 } : null;
}
/** The failure category of a look (discoknow.FAILURES), or null (found something, or a round cut short). */
export function failOf(verdict, look = {}) {
  switch (verdict) {
    case "R": return look.walls?.length ? "bot-wall" : look.rate ? "rate-limited" : "policy-refusal";
    case "X": return "robots-no";
    case "N": return "no-careers-page";
    case "C": return "no-system";
    case "O": return "unsupported-system";
    case "A": return "adapter-pending";
    case "b": return "board-empty";
    case "D": {
      const k = look.kinds ?? [];
      if (k.includes("circuit")) return null;
      if (k.length && k.every((x) => x === "dns")) return "domain-gone";
      return k.some((x) => x === "timeout" || x === "connect-timeout") ? "timeout" : "unreachable";
    }
    default: return null;
  }
}
/** The methods the network has now: the cheap pass, the browser, by name, and agent U's layers when present. */
export const capsNow = ({ intel = false, systems = [] } = {}) => ({ mask: maskOf(["probe", "browser", "byname", ...(intel ? ["intel"] : [])]), systems });

/**
 * The looks of a run: what is due, hiring first, then the priority counties,
 * the counties around them, the rest of NJ, NY/PA, the East Coast, then
 * promise; spread over the regions by the shares; at most `budget`.
 */
export function orderLooks(rows, cache, { today, budget = Infinity, shares = SHARES, near = () => false, relookAll = false, caps } = {}) {
  const due = [];
  for (const r of rows ?? []) {
    const e = cache.get(r.domain);
    // relookAll (the benchmark's second run only): every cached employer again, nothing new.
    // A refusal and a robots.txt "no" are never asked again early, benchmark or not.
    // (Nothing-found entries are left out of it: their look again is the full pass, measured by the first run.)
    if (relookAll ? Boolean(e) && !["R", "X", "D", "N"].includes(e.v) && !e.p : isDue(e, today, { near: near(r), caps })) due.push({ r, active: e && ACTIVE.has(e.v) ? 1 : 0, fresh: e ? 0 : 1, g: geoRank(r), p: Number(r.promise) || 0 });
  }
  due.sort((a, b) => b.active - a.active || a.g - b.g || b.fresh - a.fresh || b.p - a.p);
  // Hiring employers first, wherever they are (a look again at one is a conditional request or two).
  const lead = due.filter((d) => d.active).slice(0, Number.isFinite(budget) ? budget : undefined).map((d) => d.r);
  const byRegion = {};
  for (const d of due) if (!d.active) (byRegion[regionOf(d.r.state)] ??= []).push(d.r);
  const cap = (Number.isFinite(budget) ? budget : due.length) - lead.length;
  const counts = Object.fromEntries(Object.entries(byRegion).map(([k, v]) => [k, v.length]));
  const take = allocateLooks(cap, counts, shares);
  // Interleaved by share, so a run cut short by its time budget still keeps the mix.
  const queues = Object.fromEntries(Object.keys(take).map((k) => [k, (byRegion[k] ?? []).slice(0, take[k])]));
  const out = [];
  const used = Object.fromEntries(Object.keys(take).map((k) => [k, 0]));
  const total = Object.values(take).reduce((a, b) => a + b, 0);
  while (out.length < total) {
    let best = null;
    for (const k of Object.keys(queues)) {
      if (used[k] >= queues[k].length) continue;
      const lag = (out.length + 1) * (take[k] / total) - used[k];
      if (!best || lag > best.lag) best = { k, lag };
    }
    if (!best) break;
    out.push(queues[best.k][used[best.k]++]);
  }
  return [...lead, ...out];
}

// ---------------------------------------------------------------------------
// Change detection.
// ---------------------------------------------------------------------------
/**
 * A page's fingerprint: what it names (addresses) and its JobPosting count
 * and the visible words, with long numbers (timestamps, build ids, nonces)
 * left out, so a page whose only change is a token reads the same.
 */
export function pageHash(html, url) {
  const text = String(html ?? "");
  const addrs = addressesOf(text, url || "https://x.invalid/").map((u) => u.replace(/[?#].*$/, "")).sort();
  const jp = jobPostingsIn(text);
  const words = text
    .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, " ")
    .replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/\b[0-9a-f]{8,}\b|\d{6,}/gi, " ")
    .replace(/\s+/g, " ")
    .trim();
  return crypto.createHash("sha1").update(`${[...new Set(addrs)].join("\n")}\u0000${jp.count}|${jp.newest}\u0000${words}`).digest("hex").slice(0, 12);
}

/** The validators to send back for a cached page (only for the same address). */
export function condHeaders(entry, url) {
  if (!entry || !entry.u || entry.u !== url) return {};
  const h = {};
  if (entry.e) h["If-None-Match"] = entry.e;
  if (entry.m) h["If-Modified-Since"] = entry.m;
  return h;
}

/** What a fresh answer says against the cache: new, same (304 or same validator or same fingerprint), or changed. */
export function changeOf(entry, resp) {
  if (!entry || !entry.h) return "new";
  if (resp.status === 304) return "same";
  if (entry.e && resp.etag && entry.e === resp.etag) return "same";
  if (resp.hash && resp.hash === entry.h) return "same";
  return "changed";
}

// ---------------------------------------------------------------------------
// Verdicts and routes.
// ---------------------------------------------------------------------------
const READ = new Set(["oracle", "successfactors", "icims", "bamboohr", "jazzhr", "recruitee", "pinpoint", "teamtailor", "eightfold"]);
const ADAPTER = new Set(["adp", "paylocity", "ukg"]);

/** One letter for what the plain look found (see ACTIVE above). boardCount: the board's own list (null: not answered). */
export function verdictOf(res, { boardCount = null, since = Date.now() - 30 * DAY } = {}) {
  if (res.refused) return "R";
  if (res.answered === 0) return "D";
  if (res.feeds?.length) return boardCount > 0 ? "B" : "b";
  if (res.others?.size) {
    const top = [...res.others.entries()].sort((a, b) => b[1] - a[1])[0][0];
    return READ.has(top) ? "S" : ADAPTER.has(top) ? "A" : "O";
  }
  if (res.postings?.count && res.postings.newest && Date.parse(res.postings.newest) >= since) return "J";
  if (res.robotsNo && !res.careersUrl) return "X";
  if (res.careersUrl || res.postings?.count) return "C";
  if ((res.requests ?? 0) <= 1) return "D";
  return "N";
}

/**
 * Where each verdict goes in the existing path. Nothing here writes: the
 * resolver (resolve.mjs, MONITOR_FOUND) takes what is handed on, checks a
 * board against its own list and the employer's name (bestFeed), and saves
 * through its own path; scoring, eligibility, places, caps, STOP and the
 * human-check rules are the existing ones after that.
 */
export const ROUTES = {
  B: "hand on: the resolver checks the board's own list and the name, then companies -> quick reader -> scoring -> queue -> apply",
  b: "hand on: the browser (board seen, list empty or unconfirmed)",
  S: "hand on: the resolver notes the system; its own reader reads it",
  A: "hand on: the resolver notes it for its adapter's queue",
  J: "hand on: the browser first (hiring on its own pages); else the own-site reader",
  C: "browser when there is room (undecided), else looked at again later",
  N: "looked at again later (backing off)",
  O: "counted (a system the applier does not handle); looked at again later",
  R: "left alone (refused), a month",
  X: "left alone (robots.txt), two months",
  D: "looked at again later (no answer)",
};
/** Whether a look is handed to the resolver now: a system or hiring seen, new or changed since the last look. */
export function handOn(verdict, change) {
  return ["B", "b", "S", "A", "J"].includes(verdict) && change !== "same";
}
/** The browser's order for what the plain look left open: hiring signs first, then a careers page, then the rest. */
export function browserRank(verdict) {
  return { J: 0, b: 1, C: 2, N: 3 }[verdict] ?? 4;
}

// ---------------------------------------------------------------------------
// The cache file: one line per domain, gzipped.
// ---------------------------------------------------------------------------
// With a key (the repository's secret, never printed) the file is sealed
// (AES-256-GCM, cadence.seal): an Actions cache of a public repository can
// be restored by others' runs, and the cache names employers' domains.
// Without a key nothing is kept between runs (a cold start each time).
const sealKey = (key) => `monitor-cache:${key}`;
export function encodeCache(map, key = "") {
  const lines = [];
  for (const [d, e] of map) lines.push(JSON.stringify({ d, ...e }));
  if (key) return seal({ v: 1, lines }, sealKey(key));
  return zlib.gzipSync(lines.join("\n"), { level: 9 });
}
export function decodeCache(buf, key = "") {
  const map = new Map();
  if (!buf || !buf.length) return map;
  let text = "";
  const opened = key ? unseal(buf, sealKey(key)) : null;
  if (opened && Array.isArray(opened.lines)) text = opened.lines.join("\n");
  else {
    // A file from before the cache was sealed (gzip's magic number) is read once and sealed when saved.
    if (!(buf[0] === 0x1f && buf[1] === 0x8b)) return map;
    try { text = zlib.gunzipSync(buf, { maxOutputLength: 256 << 20 }).toString("utf8"); } catch { return map; }
  }
  for (const l of text.split("\n")) {
    if (!l) continue;
    try { const { d, ...e } = JSON.parse(l); if (d) map.set(d, e); } catch { /* a broken line is skipped */ }
  }
  return map;
}

// ---------------------------------------------------------------------------
// The looks themselves.
// ---------------------------------------------------------------------------
/** A plain fetch that sends validators and returns them: { status, url, text, etag, lastModified }. */
export function condFetch({ timeoutMs = 12_000, maxBytes = 1_500_000 } = {}) {
  return async (url, headers = {}) => {
    const r = await fetch(url, { headers: { "User-Agent": UA_PROBE, Accept: "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.5", ...headers }, redirect: "follow", signal: AbortSignal.timeout(timeoutMs) });
    const ct = r.headers.get("content-type") ?? "";
    let text = "";
    // A refusal's first 16 kB are read too: what kind of wall it is (counted, never shown).
    const blocked = [401, 403, 429, 503].includes(r.status);
    if ((r.ok && /text|html|xml|json/i.test(ct || "text")) || blocked) {
      const cap = r.ok ? maxBytes : 16_000;
      const reader = r.body?.getReader();
      let got = 0;
      const parts = [];
      if (reader) {
        for (;;) {
          const { done, value } = await reader.read();
          if (done) break;
          got += value.length;
          parts.push(Buffer.from(value));
          if (got > cap) { reader.cancel().catch(() => {}); break; }
        }
      }
      text = Buffer.concat(parts).toString("utf8");
    } else {
      r.body?.cancel?.().catch(() => {});
    }
    const h = Object.fromEntries(WALL_HEADERS.map((k) => [k, r.headers.get(k)]));
    const wall = blocked ? wallOf(r.status, h, text) : null;
    return { status: r.status, url: r.url || url, text: r.ok ? text : "", etag: r.headers.get("etag"), lastModified: r.headers.get("last-modified"), retryAfter: r.headers.get("retry-after"), wall };
  };
}

// ---------------------------------------------------------------------------
// Resilient access: what a refusal is, retries, Retry-After, a circuit breaker.
// ---------------------------------------------------------------------------
const WALL_HEADERS = ["server", "cf-mitigated", "cf-ray", "x-iinfo", "x-cdn", "x-datadome", "x-sucuri-id", "x-amzn-waf-action", "set-cookie"];
/**
 * Which bot wall answered a refusal, by its headers and the first part of its
 * page (Cloudflare, Akamai, Imperva, DataDome, PerimeterX, Sucuri, AWS WAF),
 * or null: a refusal with no wall's signature is the site's own policy (or a
 * wall that does not say so). Counted only.
 */
export function wallOf(status, h = {}, head = "") {
  const g = (k) => String(h?.[k] ?? "").toLowerCase();
  const b = String(head ?? "").slice(0, 16_000);
  if (status < 400) return null;
  if (g("cf-mitigated") === "challenge" || /cf-chl-|challenge-platform|<title>just a moment\.\.\.<\/title>/i.test(b)) return "cloudflare";
  if (g("server").includes("cloudflare") && /attention required|cloudflare ray id|cf-error-details|error code: 10\d\d/i.test(b)) return "cloudflare";
  if (g("x-iinfo") || /incapsula|imperva/.test(g("x-cdn")) || /incap_ses|visid_incap/.test(g("set-cookie")) || /_incapsula_resource|incapsula incident id/i.test(b)) return "imperva";
  if (/errors\.edgesuite\.net|reference&#32;&#35;/i.test(b) || (g("server").includes("akamaighost") && /access denied/i.test(b))) return "akamai";
  if (g("x-datadome") || g("server").includes("datadome") || /captcha-delivery\.com/i.test(b)) return "datadome";
  if (/px-captcha|_pxhd|perimeterx/i.test(b)) return "perimeterx";
  if (g("x-sucuri-id") || g("server").includes("sucuri")) return "sucuri";
  if (g("x-amzn-waf-action") || /awswaf/i.test(b)) return "aws-waf";
  return null;
}

/** What went wrong with a request that got no answer: dns, tls, connect-timeout, refused, reset, timeout, circuit, other. */
export function errorKind(e) {
  if (e?.code === "CIRCUIT") return "circuit";
  const c = String(e?.cause?.code ?? e?.code ?? "");
  const text = `${c} ${e?.cause?.message ?? ""} ${e?.message ?? ""}`;
  if (["ENOTFOUND", "EAI_AGAIN", "EAI_NODATA", "EAI_NONAME", "EAI_FAIL"].includes(c)) return "dns";
  if (/CERT|TLS|SSL|EPROTO|UNABLE_TO_VERIFY|SELF_SIGNED|ALTNAME|HOSTNAME_MISMATCH/i.test(text)) return "tls";
  if (["UND_ERR_CONNECT_TIMEOUT", "ETIMEDOUT"].includes(c)) return "connect-timeout";
  if (["ECONNREFUSED", "EHOSTUNREACH", "ENETUNREACH"].includes(c)) return "refused";
  if (["ECONNRESET", "UND_ERR_SOCKET", "EPIPE"].includes(c)) return "reset";
  if (e?.name === "TimeoutError" || e?.name === "AbortError" || ["UND_ERR_HEADERS_TIMEOUT", "UND_ERR_BODY_TIMEOUT"].includes(c)) return "timeout";
  return "other";
}
const RETRY_KINDS = new Set(["timeout", "connect-timeout"]);
export const newNet = () => ({ requests: 0, errors: {}, status: {}, walls: {}, retries: 0, waited_retry_after: 0, deferred: 0, circuit_opened: 0, circuit_skipped: 0 });
const bucket = (s) => (s === 304 ? "304" : [401, 403, 404, 410, 429].includes(s) ? String(s) : s >= 500 ? "5xx" : s >= 400 ? "4xx" : s >= 300 ? "3xx" : s >= 200 ? "2xx" : "other");

/**
 * Around a (paced) fetch: bounded retries with jitter for timeouts and 5xx
 * only (never for 401/403/429 or a wall's challenge); a Retry-After of up to
 * 120 s waited for, a longer one deferred to a later round (deferMs on the
 * answer); a 429 ends this round for its host; a circuit per host that opens
 * after `breakAfter` failures in a row and stays open for the round (requests
 * to it then fail at once with code CIRCUIT). Counts go to `net`.
 */
export function resilient(fetchFn, { net = newNet(), retries = 2, baseMs = 1000, maxWaitMs = 120_000, breakAfter = 3, sleep = (ms) => new Promise((r) => setTimeout(r, ms)), random = Math.random, now = () => Date.now() } = {}) {
  const fails = new Map();
  const open = new Set();
  const backoff = (attempt) => Math.round(baseMs * 2 ** attempt * (0.5 + random()));
  const call = async (url, ...rest) => {
    let host;
    try { host = new URL(url).hostname.toLowerCase(); } catch { return fetchFn(url, ...rest); }
    const failed = () => {
      const n = (fails.get(host) ?? 0) + 1;
      fails.set(host, n);
      if (n >= breakAfter && !open.has(host)) { open.add(host); net.circuit_opened++; }
    };
    for (let attempt = 0; ; attempt++) {
      if (open.has(host)) { net.circuit_skipped++; throw Object.assign(new Error("circuit open"), { code: "CIRCUIT" }); }
      let r;
      net.requests++;
      try {
        r = await fetchFn(url, ...rest);
      } catch (e) {
        const kind = errorKind(e);
        net.errors[kind] = (net.errors[kind] ?? 0) + 1;
        if (RETRY_KINDS.has(kind) && attempt < retries) { net.retries++; await sleep(backoff(attempt)); continue; }
        failed();
        throw e;
      }
      const s = r.status;
      net.status[bucket(s)] = (net.status[bucket(s)] ?? 0) + 1;
      if (r.wall) net.walls[r.wall] = (net.walls[r.wall] ?? 0) + 1;
      if (s >= 500 && !r.wall) {
        const ra = retryAfterMs(r.retryAfter, now());
        if (ra != null && ra > maxWaitMs) { net.deferred++; failed(); return { ...r, deferMs: ra }; }
        if (attempt < retries) {
          net.retries++;
          if (ra != null) net.waited_retry_after++;
          await sleep(ra ?? backoff(attempt));
          continue;
        }
        failed();
        return r;
      }
      if (s === 429) {
        // Honoured: nothing more is asked of this host this round; the next look waits at least as long as asked.
        open.add(host);
        net.circuit_opened++;
        net.deferred++;
        return { ...r, deferMs: retryAfterMs(r.retryAfter, now()) ?? 86_400_000 };
      }
      fails.set(host, 0);
      return r;
    }
  };
  call.net = net;
  call.isOpen = (h) => open.has(String(h).toLowerCase());
  return call;
}

/**
 * A look again at an employer whose careers page is known: robots.txt (sent
 * back its validators) and the page (its validators); "not modified" or an
 * unchanged fingerprint ends it. A page gone (404/410/5xx/no answer) is
 * looked for afresh by the full pass. Returns null when the full pass is needed.
 */
export async function relook(entry, { fetchCond, atsFrom, today }) {
  const out = { requests: 0, refused: null, robotsNo: false, change: "same", page: null, entry: { ...entry } };
  let origin;
  let path;
  try { const u = new URL(entry.u); origin = u.origin; path = u.pathname + u.search; } catch { return null; }
  if (entry.rd !== today) {
    out.requests++;
    let r;
    try { r = await fetchCond(`${origin}/robots.txt`, entry.re ? { "If-None-Match": entry.re } : {}); } catch { r = null; }
    if (r && [401, 403, 429].includes(r.status)) { out.refused = `HTTP ${r.status}`; return out; }
    if (r && r.status >= 200 && r.status < 300 && !/<html/i.test(r.text.slice(0, 300))) {
      out.entry.ra = allowed(robotsRules(r.text).rules, path) ? 1 : 0;
      out.entry.re = r.etag || null;
    } else if (r && r.status !== 304) {
      out.entry.ra = 1; // no robots.txt: nothing forbidden
      out.entry.re = null;
    }
    out.entry.rd = today;
  }
  if (out.entry.ra === 0) { out.robotsNo = true; return out; }
  out.requests++;
  let p;
  try { p = await fetchCond(entry.u, condHeaders(entry, entry.u)); } catch { return null; }
  if ([401, 403, 429].includes(p.status)) { out.refused = `HTTP ${p.status}`; return out; }
  if (p.status === 304) return out;
  if (p.status < 200 || p.status >= 300) return null;
  const hash = pageHash(p.text, p.url);
  out.change = changeOf(entry, { status: p.status, etag: p.etag, hash });
  out.entry.e = p.etag || null;
  out.entry.m = p.lastModified || null;
  out.entry.h = hash;
  if (out.change === "changed") out.page = readPage(p.text, p.url, atsFrom);
  return out;
}

/**
 * Openings on a board's own public list, asked with this tool's own name;
 * `fetchJson(url, init)` is paced (the lists' hosts are shared by every
 * shard: their gap is the per-host gap times the shards). null: no answer.
 */
export const BOARD_LIST = {
  greenhouse: (t) => [`https://boards-api.greenhouse.io/v1/boards/${encodeURIComponent(t.token)}/jobs`, (j) => (Array.isArray(j?.jobs) ? j.jobs.length : null)],
  lever: (t) => [`https://api.lever.co/v0/postings/${encodeURIComponent(t.token)}?mode=json&limit=50`, (j) => (Array.isArray(j) ? j.length : null)],
  ashby: (t) => [`https://api.ashbyhq.com/posting-api/job-board/${encodeURIComponent(t.token)}`, (j) => (Array.isArray(j?.jobs) ? j.jobs.length : null)],
  smartrecruiters: (t) => [`https://api.smartrecruiters.com/v1/companies/${encodeURIComponent(t.token)}/postings?limit=1`, (j) => (typeof j?.totalFound === "number" ? j.totalFound : null)],
  workable: (t) => [`https://apply.workable.com/api/v1/widget/accounts/${encodeURIComponent(t.token)}`, (j) => (Array.isArray(j?.jobs) ? j.jobs.length : null)],
};
export async function boardCount(t, fetchJson) {
  try {
    if (t.ats === "workday") {
      const j = await fetchJson(`https://${t.token}.${t.pod}.myworkdayjobs.com/wday/cxs/${t.token}/${t.site}/jobs`, { method: "POST", body: JSON.stringify({ appliedFacets: {}, limit: 1, offset: 0, searchText: "" }) });
      return typeof j?.total === "number" ? j.total : null;
    }
    const spec = BOARD_LIST[t.ats]?.(t);
    if (!spec) return null;
    return spec[1](await fetchJson(spec[0], {}));
  } catch {
    return null;
  }
}
/** The plain JSON fetch for boardCount: own User-Agent; a refusal or error answers null. */
export function jsonFetch({ timeoutMs = 12_000 } = {}) {
  return async (url, init = {}) => {
    const r = await fetch(url, { ...init, headers: { "User-Agent": UA_PROBE, Accept: "application/json", ...(init.body ? { "Content-Type": "application/json" } : {}) }, signal: AbortSignal.timeout(timeoutMs) });
    if (!r.ok) { r.body?.cancel?.().catch(() => {}); return null; }
    return await r.json().catch(() => null);
  };
}

/**
 * One shard's run: the due employers in order, `concurrency` at a time, within
 * the time budget. Returns { stats, found, cache }; `found` is what is handed on
 * (with the plain look's answer, so the resolver does not ask again).
 *   listCount(feed) -> openings on the board's own list, or null
 */
export async function runShard(rows, { cache = new Map(), fetchCond, atsFrom, listCount = async () => null, concurrency = 24, budgetMs = 30 * 60_000, now = () => Date.now(), maxLooks = Infinity, near = () => false, relookAll = false, browserRoom = 0, gapMs = 1500, caps = capsNow(), net = newNet(), sleep, random, retries = 1 } = {}) {
  const started = now();
  const today = dayOf(started);
  const order = orderLooks(rows, cache, { today, budget: maxLooks, near, relookAll, caps });
  // One retry a request (run 3, two retries: 2,734 retries in 11,668 looks, a fifth slower than run 1 for little).
  const pf = resilient(paced(fetchCond, { gapMs }), { net, retries, ...(sleep ? { sleep } : {}), ...(random ? { random } : {}), now });
  const stats = { listed: rows.length, due: order.length, looked: 0, relooks: 0, full: 0, requests: 0, unchanged: 0, changed: 0, fresh: 0, refused: 0, robots_no: 0, verdicts: {}, failures: {}, gone_for_good: 0, handed_on: 0, browser_wanted: 0, board_lists: 0, by_region: {}, blocked: { bot_wall: 0, policy: 0, robots: 0, rate_limited: 0, network: 0 } };
  const found = [];
  let i = 0;
  const worker = async () => {
    for (;;) {
      if (now() - started > budgetMs) return;
      const r = order[i++];
      if (!r) return;
      const prev = cache.get(r.domain);
      let verdict = prev?.v ?? null;
      let change = "new";
      let entry = { ...(prev ?? {}) };
      let res = null;
      let fullPass = false;
      // What this employer's requests met: errors by kind, walls, a deferral, a 429.
      const look = { kinds: [], walls: [], deferMs: 0, rate: false, answered: 0 };
      const pages = new Map();
      const rec = async (u, h) => {
        // Past the budget (and a minute's grace) nothing more is asked: the look ends as cut short, and comes again the next day.
        if (now() - started > budgetMs + 60_000) { look.kinds.push("circuit"); throw Object.assign(new Error("out of time"), { code: "CIRCUIT" }); }
        try {
          const x = await pf(u, h);
          look.answered++;
          if (x.wall) look.walls.push(x.wall);
          if (x.status === 429) look.rate = true;
          if (x.deferMs) look.deferMs = Math.max(look.deferMs, x.deferMs);
          if (x.status >= 200 && x.status < 300 && x.text) pages.set(x.url, { e: x.etag || null, m: x.lastModified || null, h: pageHash(x.text, x.url) });
          return x;
        } catch (e) {
          look.kinds.push(errorKind(e));
          throw e;
        }
      };
      try {
        // A look again: the known page, conditionally.
        const again = prev?.u && !["R", "X", "D", "N"].includes(prev.v) ? await relook(prev, { fetchCond: rec, atsFrom, today }) : null;
        if (again) {
          stats.relooks++;
          stats.requests += again.requests;
          entry = again.entry;
          if (again.refused) { verdict = "R"; change = prev.v === "R" ? "same" : "changed"; }
          else if (again.robotsNo) { verdict = "X"; change = prev.v === "X" ? "same" : "changed"; }
          else if (again.change === "same") { change = "same"; }
          else {
            change = "changed";
            const pg = again.page;
            res = { feeds: pg.feeds, others: pg.others, hosts: pg.hosts, postings: pg.postings, careersUrl: prev.u, requests: again.requests, refused: null, robotsNo: false, answered: look.answered };
          }
        } else {
          // The full plain pass (careersprobe.probe), the validators of the page that answered kept.
          stats.full++;
          fullPass = true;
          res = await probe({ careers_url: r.careers_url ?? `https://${r.domain}/careers` }, { fetchText: rec, atsFrom });
          res.answered = look.answered;
          stats.requests += res.requests;
          const pg = res.careersUrl ? pages.get(res.careersUrl) : null;
          entry = { u: res.careersUrl ?? null, e: pg?.e ?? null, m: pg?.m ?? null, rd: today, ra: res.robotsNo && !res.careersUrl ? 0 : 1, re: null, f: prev?.f, fn: prev?.fn, mt: prev?.mt };
          entry.h = pg?.h ?? null;
          if (prev?.hb != null && entry.h === prev.h) entry.hb = prev.hb;
        }
        if (res) {
          let count = null;
          if (res.feeds.length) {
            for (const f of res.feeds.slice(0, 2)) {
              stats.board_lists++;
              stats.requests++;
              count = await listCount(f).catch(() => null);
              if (count != null) break;
            }
          }
          verdict = verdictOf(res, { boardCount: count, since: started - 30 * DAY });
          // Unchanged: the same verdict and the same page (a full pass that finds nothing again is unchanged, and backs off).
          if (!prev) change = "new";
          else if (fullPass) change = prev.v === verdict && (prev.h ?? null) === (entry.h ?? null) ? "same" : "changed";
          else if (prev.v !== verdict) change = "changed";
          entry.s = res.feeds[0] ? `${res.feeds[0].ats}` : res.others.size ? [...res.others.entries()].sort((a, b) => b[1] - a[1])[0][0] : null;
          entry.n = count ?? res.postings?.count ?? 0;
          if (handOn(verdict, change)) {
            found.push({
              name: r.name, domain: r.domain, state: r.state, zip3: r.zip3 ?? null, promise: r.promise ?? 0, careers_url: r.careers_url ?? `https://${r.domain}/careers`, v: verdict,
              probe: { feeds: res.feeds, others: [...res.others.entries()], hosts: [...res.hosts.entries()], postings: res.postings, careersUrl: res.careersUrl, requests: res.requests },
            });
            stats.handed_on++;
          } else if (["C", "N"].includes(verdict) && change !== "same") stats.browser_wanted++;
        }
      } catch {
        verdict = verdict ?? "D";
      }
      if (change === "same") stats.unchanged++;
      else if (change === "new") stats.fresh++;
      else stats.changed++;
      if (verdict === "R") stats.refused++;
      if (verdict === "X") stats.robots_no++;
      stats.looked++;
      stats.verdicts[verdict] = (stats.verdicts[verdict] ?? 0) + 1;
      const reg = regionOf(r.state);
      stats.by_region[reg] = (stats.by_region[reg] ?? 0) + 1;
      // A page that changed may be offered to the browser again.
      if (change === "changed") delete entry.hb;
      // What discovery now knows: the failure (counted when repeated), gone for good past its limit, the methods it was judged with, a set day where one is owed.
      // A look cut short (out of time, or its host's circuit open) is not counted against the employer: it comes again the next day.
      const cut = look.kinds.includes("circuit");
      const fail = cut && ["N", "D", "C"].includes(verdict) ? null : failOf(verdict, look);
      const known = { ...entry, v: verdict, t: today, k: nextStep(prev, verdict, change === "changed"), mt: (prev?.mt ?? 0) | caps.mask };
      delete known.x;
      if (fail) {
        known.f = fail;
        known.fn = prev?.f === fail ? (prev.fn ?? 1) + 1 : 1;
        const limit = FAILURES[fail]?.perm ?? 0;
        if (limit > 0 && known.fn >= limit) known.p = 1;
        else delete known.p;
        stats.failures[fail] = (stats.failures[fail] ?? 0) + 1;
      } else {
        delete known.f;
        delete known.fn;
        delete known.p;
      }
      if (known.p) stats.gone_for_good++;
      if (look.deferMs) known.x = today + Math.max(1, Math.ceil(look.deferMs / DAY));
      if (cut) known.x = today + 1;
      // Of what was refused, how much is a wall (the runner's network reputation or a bot score) and how much the site's own say.
      if (fail === "bot-wall") stats.blocked.bot_wall++;
      else if (fail === "policy-refusal") stats.blocked.policy++;
      else if (fail === "robots-no") stats.blocked.robots++;
      else if (fail === "rate-limited") stats.blocked.rate_limited++;
      else if (verdict === "D") stats.blocked.network++;
      cache.set(r.domain, known);
    }
  };
  await Promise.all(Array.from({ length: Math.max(1, concurrency) }, worker));
  // The resolver's share: careers pages the plain look could not read (for
  // the browser), and sites that refused or said no in robots.txt (for the
  // ways that never touch the site: the hiring systems' public APIs asked by
  // name, agent U's layers), each offered once, the priority counties and
  // the most promising first; the rest wait for a later run.
  const offer = pickForResolver(rows, cache, browserRoom, caps);
  for (const r of offer) {
    const e = cache.get(r.domain);
    const v = e.v === "C" ? "C" : e.v === "X" ? "X" : "R";
    found.push({ name: r.name, domain: r.domain, state: r.state, zip3: r.zip3 ?? null, promise: r.promise ?? 0, careers_url: e.u ?? r.careers_url ?? `https://${r.domain}/careers`, v, probe: null });
    cache.set(r.domain, { ...e, hb: today, mt: (e.mt ?? 0) | caps.mask });
  }
  stats.to_browser = offer.filter((r) => cache.get(r.domain).v === "C").length;
  stats.offsite = offer.length - stats.to_browser;
  stats.net = net;
  stats.seconds = Math.round((now() - started) / 1000);
  stats.left_due = Math.max(0, order.length - stats.looked);
  return { stats, found, cache };
}

/**
 * What goes to the resolver beyond what was found: careers pages the plain
 * look left undecided (C), up to `room`; and sites that refused (not a 429)
 * or said no in robots.txt, or are gone for good but now have a new way in
 * that never touches the site, up to `room` more, for the off-site ways.
 * Each offered once (hb) until its page changes; best first.
 */
export function pickForResolver(rows, cache, room, caps = capsNow()) {
  if (!(room > 0)) return [];
  const best = (a, b) => geoRank(a) - geoRank(b) || (Number(b.promise) || 0) - (Number(a.promise) || 0);
  const browser = [];
  const offsite = [];
  for (const r of rows ?? []) {
    const e = cache.get(r.domain);
    if (!e) continue;
    if (e.p) {
      const why = reconsider(knowOf(e), caps);
      if (why.yes && why.offsite) offsite.push(r);
      continue;
    }
    if (e.hb != null) continue;
    if (e.v === "C") browser.push(r);
    else if ((e.v === "R" && e.f !== "rate-limited") || e.v === "X") offsite.push(r);
  }
  return [...browser.sort(best).slice(0, room), ...offsite.sort(best).slice(0, room)];
}
/** Back-compatible name: the browser's part of pickForResolver. */
export function pickForBrowser(rows, cache, room) {
  return pickForResolver(rows, cache, room).filter((r) => cache.get(r.domain)?.v === "C");
}

/**
 * What the shards handed on, for the resolver: one row per employer, and the
 * plain look's answer in the shape careersprobe.probe gives it (null where the
 * browser is to look). Reads every found-*.ndjson in a directory.
 */
const foundKey = (key) => `monitor-found:${key}`;
/** The shard's hand-on, sealed (an artifact of a public repository is public): null without a key. */
export function sealFound(rows, key) {
  return key ? seal({ v: 1, rows }, foundKey(key)) : null;
}
export function readFound(dir, fs, key = "") {
  const out = [];
  const seen = new Set();
  let files = [];
  try { files = fs.readdirSync(dir).filter((f) => /^found-.*\.(bin|ndjson)$/.test(f)); } catch { return out; }
  for (const f of files.sort()) {
    let rows = [];
    if (f.endsWith(".bin")) rows = (key ? unseal(fs.readFileSync(`${dir}/${f}`), foundKey(key))?.rows : null) ?? [];
    else for (const l of fs.readFileSync(`${dir}/${f}`, "utf8").split("\n")) { try { if (l) rows.push(JSON.parse(l)); } catch { /* a broken line */ } }
    for (const r of rows) {
      if (!r?.name || !r?.careers_url || seen.has(r.domain)) continue;
      seen.add(r.domain);
      // A careers page for the browser: an empty look, so the resolver does not ask the site again before opening it.
      // A site that refused or said no: the same, marked, so the resolver tries only the ways that never touch it.
      const empty = r.v === "C" ? seedOf({ careersUrl: r.careers_url }) : r.v === "R" ? { ...seedOf({}), refused: "refused before (monitor)" } : r.v === "X" ? { ...seedOf({}), robotsNo: true } : null;
      out.push({ ...r, probe: seedOf(r.probe) ?? empty });
    }
  }
  return out;
}
/** A handed-on look back in careersprobe.probe's shape (Maps restored). */
export function seedOf(p) {
  if (!p) return null;
  return { feeds: Array.isArray(p.feeds) ? p.feeds : [], others: new Map(Array.isArray(p.others) ? p.others : []), hosts: new Map(Array.isArray(p.hosts) ? p.hosts : []), postings: p.postings ?? { count: 0, newest: null }, careersUrl: p.careersUrl ?? null, requests: Number(p.requests) || 0, refused: null, robotsNo: false };
}
/** The resolver's order for handed-on employers: settled without a browser first, then hiring signs, then careers pages. */
export function handedRank(v) {
  return { B: 0, S: 0, A: 0, J: 1, b: 2, R: 2, X: 2, C: 3 }[v] ?? 4;
}

/** An employer's public label in logs: employer- and five letters of a hash, never its name or domain. */
export function label(domain) {
  return `employer-${crypto.createHash("sha1").update(String(domain)).digest("hex").slice(0, 5)}`;
}

// ---------------------------------------------------------------------------
// Command line (resolve.yml):
//   node monitor.mjs --plan list.ndjson.gz --shards 4 --out plan.json
//   node monitor.mjs --shard s0 --list list.ndjson.gz --plan plan.json --cache c.gz --minutes 40 --found found.ndjson --stats stats.json
//   node monitor.mjs --report DIR      (the shards' stats, added up)
// ---------------------------------------------------------------------------
if (process.argv[1]?.endsWith("monitor.mjs")) {
  main().then(() => process.exit(0), (e) => { console.error(`monitor: ${String(e?.message ?? e).slice(0, 160)}`); process.exit(1); });
}

// The hiring systems' own public hosts: does robots.txt let this tool read
// them, and does any name a sitemap (a published list of boards or jobs)?
// Counts only; nothing a sitemap lists is printed. Whether the terms allow
// bulk use is a reading of each system's terms (docs/completion/fc-monitor.md).
export const PLATFORM_HOSTS = {
  greenhouse: ["boards.greenhouse.io", "job-boards.greenhouse.io"],
  lever: ["jobs.lever.co"],
  ashby: ["jobs.ashbyhq.com"],
  smartrecruiters: ["jobs.smartrecruiters.com", "careers.smartrecruiters.com"],
  workday: ["www.myworkdayjobs.com"],
  icims: ["jobs.icims.com"],
  recruitee: ["recruitee.com"],
  workable: ["apply.workable.com", "jobs.workable.com"],
  bamboohr: ["www.bamboohr.com"],
  jazzhr: ["www.applytojob.com"],
  breezy: ["breezy.hr"],
};
/** A sitemap's shape: an index of sitemaps or a list of pages, and how many. */
export function sitemapShape(xml) {
  const t = String(xml ?? "");
  return { index: /<sitemapindex\b/i.test(t), locs: (t.match(/<loc>/gi) ?? []).length };
}
async function platformsCheck() {
  const get = paced(condFetch({ maxBytes: 8_000_000 }));
  for (const [sys, hosts] of Object.entries(PLATFORM_HOSTS)) {
    for (const h of hosts) {
      const row = { system: sys, host_n: hosts.indexOf(h) + 1 };
      try {
        const r = await get(`https://${h}/robots.txt`);
        row.robots = r.status;
        const rules = r.status === 200 ? robotsRules(r.text) : { rules: [], sitemaps: [] };
        row.root_allowed = allowed(rules.rules, "/");
        row.sitemaps = rules.sitemaps.length;
        const sm = rules.sitemaps[0] ?? (r.status === 200 ? null : `https://${h}/sitemap.xml`);
        if (sm) {
          let x = await get(sm);
          row.sitemap = x.status;
          let shape = sitemapShape(x.text);
          row.sitemap_index = shape.index;
          row.sitemap_entries = shape.locs;
          if (shape.index && x.status === 200) {
            const first = String(x.text).match(/<loc>\s*([^<\s]+)\s*<\/loc>/i)?.[1];
            let path = "/";
            try { path = new URL(first).pathname; } catch { /* not an address */ }
            if (first && allowed(rules.rules, path)) {
              x = await get(first);
              shape = sitemapShape(x.text);
              row.first_child = x.status;
              row.first_child_entries = shape.locs;
            }
          }
        }
      } catch (e) {
        row.error = String(e?.name ?? "error");
      }
      console.log(`platform ${JSON.stringify(row)}`);
    }
  }
}

async function readList(file) {
  const fs = await import("node:fs");
  process.env.NATCAT_IMPORT_ONLY = "1";
  const { coldEmployers } = await import("./natcat.mjs");
  const text = zlib.gunzipSync(fs.readFileSync(file), { maxOutputLength: 512 << 20 }).toString("utf8");
  const rows = [];
  for (const l of text.split("\n")) {
    if (!l) continue;
    let r;
    try { r = JSON.parse(l); } catch { continue; }
    // natcat's own reading of a cold record (hiring systems' and job boards' domains left out).
    const [e] = coldEmployers([r]);
    if (e) rows.push({ name: e.name, domain: e.domain, careers_url: e.site, state: e.state, zip3: r.zip3 ?? null, promise: e.promise });
  }
  return dedupByDomain(rows);
}

async function main() {
  (await import("./quiet.mjs")).guardLogs();
  const fs = await import("node:fs");
  const arg = (k, d) => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : d; };
  if (process.argv.includes("--plan") && !process.argv.includes("--shard")) {
    const { rows, shared, dropped } = await readList(arg("--plan"));
    const plan = planShards(rows, Number(arg("--shards", 4)));
    fs.writeFileSync(arg("--out", "plan.json"), JSON.stringify(plan));
    const tiers = [0, 0, 0, 0, 0, 0];
    for (const r of rows) tiers[geoRank(r)]++;
    console.log(`plan: ${rows.length} domain(s) (${shared} more record(s) share one; ${dropped} without a usable domain); by priority: nj counties ${tiers[0]}, around ${tiers[1]}, rest of nj ${tiers[2]}, ny/pa ${tiers[3]}, east ${tiers[4]}, other ${tiers[5]}`);
    for (const s of plan.shards) console.log(`  ${s.id}: ${s.employers} domain(s) in ${s.partitions.length} partition(s)`);
    if (arg("--matrix")) fs.writeFileSync(arg("--matrix"), JSON.stringify(plan.shards.map((s) => s.id)));
    return;
  }
  if (process.argv.includes("--platforms")) {
    await platformsCheck();
    return;
  }
  if (process.argv.includes("--report")) {
    const dir = arg("--report");
    const all = [];
    for (const f of fs.readdirSync(dir, { recursive: true })) if (/(^|\/)stats-[^/]*\.json$/.test(String(f))) all.push(JSON.parse(fs.readFileSync(`${dir}/${f}`, "utf8")));
    const sum = {};
    const add = (into, from) => {
      for (const [k, v] of Object.entries(from)) {
        if (typeof v === "number") into[k] = (into[k] ?? 0) + v;
        else if (v && typeof v === "object") add((into[k] ??= {}), v);
      }
    };
    for (const s of all) add(sum, s);
    const secs = Math.max(...all.map((s) => s.seconds || 0), 1);
    console.log(`monitor: ${all.length} shard(s); ${sum.looked ?? 0} domain(s) looked at in ${secs} s wall (${Math.round(((sum.looked ?? 0) / secs) * 3600)} an hour all shards), ${sum.requests ?? 0} request(s) (${((sum.requests ?? 0) / Math.max(1, sum.looked ?? 0)).toFixed(2)} a domain)`);
    console.log(`  ${JSON.stringify(sum)}`);
    return;
  }
  const shard = arg("--shard");
  const { rows } = await readList(arg("--list"));
  const plan = JSON.parse(fs.readFileSync(arg("--plan"), "utf8"));
  const mine = rows.filter((r) => shardOf(r, plan) === shard);
  const cacheFile = arg("--cache");
  // The repository's secret (never printed): seals the cache and the hand-on. Without it, nothing is kept or handed on.
  const KEY = process.env.MONITOR_STATE_KEY || "";
  const cache = KEY ? decodeCache(cacheFile && fs.existsSync(cacheFile) ? fs.readFileSync(cacheFile) : null, KEY) : new Map();
  const before = cache.size;
  process.env.RESOLVE_IMPORT_ONLY = "1";
  const { atsFrom, READ_SYSTEMS } = await import("./resolve.mjs");
  const intel = fs.existsSync(new URL("./employerintel.mjs", import.meta.url));
  const caps = capsNow({ intel, systems: [...READ_SYSTEMS, "workday", "greenhouse", "lever", "ashby", "smartrecruiters", "workable"] });
  const shards = Math.max(1, (plan.shards ?? []).length);
  const boardFetch = paced(jsonFetch(), { gapMs: 1500 * shards });
  const nearStates = new Set(String(process.env.MONITOR_NEAR || "NJ").toUpperCase().split(/[,\s]+/).filter(Boolean));
  const t0 = Date.now();
  const { stats, found } = await runShard(mine, {
    cache, fetchCond: condFetch(), atsFrom,
    listCount: (f) => boardCount(f, boardFetch),
    concurrency: Number(arg("--concurrency", 24)), budgetMs: Number(arg("--minutes", 40)) * 60_000,
    maxLooks: Number(arg("--max", Infinity)), near: (r) => nearStates.has(String(r.state).toUpperCase()),
    relookAll: process.argv.includes("--relook-all"), caps,
    browserRoom: Number(arg("--browser-room", 0)),
  });
  stats.shard = shard;
  stats.cache_before = before;
  stats.cache_after = cache.size;
  stats.wall_seconds = Math.round((Date.now() - t0) / 1000);
  if (cacheFile && KEY) fs.writeFileSync(cacheFile, encodeCache(cache, KEY));
  stats.cache_bytes = cacheFile && KEY && fs.existsSync(cacheFile) ? fs.statSync(cacheFile).size : 0;
  stats.sealed = KEY ? 1 : 0;
  // The hand-on names employers: sealed, or not written at all.
  const sealed = sealFound(found, KEY);
  if (arg("--found") && sealed) fs.writeFileSync(arg("--found"), sealed);
  stats.handed_on_rows = sealed ? found.length : 0;
  if (arg("--stats")) fs.writeFileSync(arg("--stats"), JSON.stringify(stats));
  const { shard: _s, ...rest } = stats;
  console.log(`shard ${shard}: ${mine.length} domain(s) in it, ${stats.due} due, ${stats.looked} looked at in ${stats.seconds} s (${Math.round((stats.looked / Math.max(1, stats.seconds)) * 3600)} an hour), ${stats.requests} request(s)`);
  console.log(`  ${JSON.stringify(rest)}`);
}
