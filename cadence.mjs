// How often each employer's public job list is read, and how gently.
//
// The quick reader (quick.mjs) comes round every hour, but it does not read
// every employer every hour. Each employer is read about as often as it puts
// up postings someone here wants: an employer with several relevant openings
// a week is read every hour, one with one a month every eight or twelve.
// Reading at intervals in proportion to one over the square root of the
// rate is the spacing that makes the average wait for a new posting least
// for a given number of requests (each employer's share of the wait is its
// rate times half its interval; with the requests fixed, the sum is least
// where the intervals go as one over the root of the rates). Relevant here
// means wanted by somebody's titles and within somebody's reach.
//
// Each read asks as little as it can: the list's validators (ETag and
// Last-Modified) are sent back, so a list that has not changed answers
// "not modified" with no body; a newest-first list is read until a page
// holds nothing new; and an employer read for everyone is asked once.
//
// The polite client below keeps to at most two requests at a time to any
// one host and a pause between them, waits as a host asks (429 or 503 with
// Retry-After), and stops asking a host that keeps failing. It never reads
// past a refusal: an employer that answers 401 or 403 is left alone.
//
// Pure, apart from the client's own fetch, so it is tested (unit.mjs) and
// measured against a mock employer (discobench.mjs). Counts only are printed.
import "./quiet.mjs";
import crypto from "node:crypto";
import zlib from "node:zlib";

const HOUR = 3_600_000;
const DAY = 24 * HOUR;

/** The intervals an employer may be given, in hours. Whole hours, so what is due together is read together. */
export const STEPS = [1, 2, 3, 4, 6, 8, 12];
/** How many hours of postings a cold start (nothing known) looks back over. */
export const COLD_DAYS = 3;
/** The span over which an employer's rate is counted. */
export const RATE_DAYS = 28;

/**
 * Relevant postings a week at one employer: new postings someone wanted,
 * counted over the last four weeks (or over the time it has been read, if
 * less), with one posting a week assumed beforehand and weighed as a week
 * of reading. So an employer not read before starts at about one a week
 * (read every two or three hours), one posting on the first day is not
 * taken for a flood, and four quiet weeks bring it down to one in five
 * weeks (read every six hours).
 */
export const PRIOR = { postings: 1, days: 7 };
export function rateOf(e, now = Date.now()) {
  const hits = (e?.hits ?? []).filter((t) => now - t <= RATE_DAYS * DAY);
  const since = Number.isFinite(e?.first) ? e.first : now;
  const spanDays = Math.max(0, Math.min(RATE_DAYS * DAY, now - since)) / DAY;
  return ((hits.length + PRIOR.postings) * 7) / (spanDays + PRIOR.days);
}

/**
 * The hours between reads of one employer.
 *
 *   rate     relevant postings a week (rateOf)
 *   k        hours at one posting a week (2: four a week is hourly, one a
 *            week two-hourly, one a month about four-hourly)
 *   night    the US night (04:00 to 10:00 UTC), when employers put up
 *            little: the interval is doubled, never past the longest step
 *   errors   failures in a row: an employer failing is asked less often,
 *            doubling each time, up to a day
 *   maxH     the longest interval (8 h): however quiet an employer has
 *            been, what it puts up is found the same working day
 */
export function intervalFor({ rate = 0, k = 2, errors = 0, hourUtc = null, maxH = 8, minH = 1 } = {}) {
  const r = Math.max(Number(rate) || 0, 0.02);
  let h = Math.min(maxH, Math.max(minH, k / Math.sqrt(r)));
  if (hourUtc !== null && hourUtc >= 4 && hourUtc < 10) h = Math.min(maxH, h * 2);
  let step = STEPS.find((s) => s >= h - 1e-9) ?? STEPS[STEPS.length - 1];
  if (step > maxH) step = maxH;
  if (errors > 0) step = Math.max(step, Math.min(24, 2 ** errors));
  return step;
}

/** Ten minutes' grace: a run that comes round a little early still reads what is due within the hour. */
export const GRACE_MS = 10 * 60_000;

/**
 * Whether one employer is due, and how overdue (1 = exactly due). Never
 * read: due at once. Asked to wait (Retry-After, back-off): not before then.
 */
export function dueness(e, now, opts = {}) {
  if (!e || !Number.isFinite(e.last)) return { due: true, over: Infinity, every: 0 };
  if (Number.isFinite(e.wait) && now < e.wait) return { due: false, over: 0, every: null };
  const every = intervalFor({ rate: rateOf(e, now), errors: e.err ?? 0, hourUtc: opts.night === false ? null : new Date(now).getUTCHours(), k: opts.k ?? 2 });
  const age = now - e.last;
  return { due: age >= every * HOUR - GRACE_MS, over: age / (every * HOUR), every };
}

/**
 * Which employers this run reads, most overdue first, within what the run
 * may ask: `cost` is a guess of each read's requests (from its last reads),
 * `budget` the requests the run may spend. What does not fit waits for the
 * next run and is first in line then, being more overdue.
 */
export function plan(keys, state, now, { budget = Infinity, night, k, backBudget = Infinity } = {}) {
  const rows = [];
  for (const key of keys) {
    const e = state.e?.[key];
    const d = dueness(e, now, { night, k });
    if (!d.due) continue;
    rows.push({ key, over: d.over, rate: e ? rateOf(e, now) : Infinity, cost: Math.max(1, Math.round(e?.cost ?? 2)), back: !!e?.back });
  }
  rows.sort((a, b) => b.over - a.over || b.rate - a.rate || (a.key < b.key ? -1 : 1));
  const out = [];
  let spent = 0;
  // A back-read (a board new to the catalogue, quick.mjs) spends at most
  // backBudget of the run; the rest wait, first in line, for the next run.
  let backSpent = 0;
  for (const r of rows) {
    if (spent + r.cost > budget) continue;
    if (r.back && backSpent + r.cost > backBudget) continue;
    spent += r.cost;
    if (r.back) backSpent += r.cost;
    out.push(r.key);
  }
  return { keys: out, due: rows.length, deferred: rows.length - out.length, spent };
}

/** How many intervals' worth each step holds right now (for the run's report: counts only). */
export function tiers(keys, state, now, { k = 2 } = {}) {
  const by = {};
  for (const key of keys) {
    const e = state.e?.[key];
    const h = e && Number.isFinite(e.last) ? intervalFor({ rate: rateOf(e, now), errors: e.err ?? 0, k }) : 0;
    by[`${h}h`] = (by[`${h}h`] ?? 0) + 1;
  }
  return by;
}

/** A short, stable name for a posting within its employer (its address or id), never shown. */
export function postingId(x) {
  return crypto.createHash("sha1").update(String(x ?? "")).digest("base64url").slice(0, 10);
}

/**
 * One page of a newest-first list, judged: which postings are fresh enough
 * to keep, which of those are new (not seen at this employer before), and
 * whether the next page is worth asking for.
 *
 *   days     each posting's age in whole days (null where it gives none)
 *   ids      each posting's id (postingId)
 *   seen     the ids known at this employer
 *   window   days the paging looks back (windowDays)
 *   keepDays days a posting may be old and still be kept (the cold window)
 *   sorted   whether this employer's list has been seen to be newest first
 *   full     whether the page was full (another may follow)
 *
 * Without anything known (a cold start), or where the list is not newest
 * first, the old rule: the next page while this one still held something
 * inside the window. Where it is newest first and something is known: the
 * next page only while this one held something new, or ended still inside
 * yesterday (postings of one day are in no order among themselves, so a new
 * one can sit behind known ones of the same day).
 */
export function judgePage({ days, ids, seen, window = COLD_DAYS, keepDays = COLD_DAYS, sorted = false, full = true }) {
  const fresh = [];
  const unknown = [];
  let inWindow = 0;
  for (let i = 0; i < days.length; i++) {
    const d = days[i];
    if (d === null || d === undefined) continue;
    if (d <= window) inWindow++;
    if (d > keepDays) continue;
    fresh.push(i);
    if (!seen?.has(ids[i])) unknown.push(i);
  }
  let more;
  if (!full || !days.length) more = false;
  else if (!seen?.size || !sorted) more = inWindow > 0;
  else {
    const last = days[days.length - 1];
    more = unknown.length > 0 || (last !== null && last !== undefined && last <= Math.min(1, window));
  }
  return { fresh, unknown, more };
}

/** Whether ages read in order are newest first (each no younger than the one before). */
export function newestFirst(days) {
  const d = days.filter((x) => x !== null && x !== undefined);
  for (let i = 1; i < d.length; i++) if (d[i] < d[i - 1]) return false;
  return true;
}

/** The confidence that an employer's list is newest first: up by one each time it is, down to -3 when it is not. */
export function sortedScore(prev, wasSorted) {
  return wasSorted ? Math.min(5, (prev ?? 0) + 1) : -3;
}

/** How many days a read looks back: the time since the last good read and a day over, never more than the cold start. */
export function windowDays(e, now) {
  if (!e || !Number.isFinite(e.last) || !e.seen || !Object.keys(e.seen).length) return COLD_DAYS;
  return Math.max(1, Math.min(COLD_DAYS, Math.ceil((now - e.last) / DAY) + 1));
}

/**
 * Where the time between a posting going up and being found went:
 *
 *   wait   from when it went up (or from our read before, if that was
 *          later) to the read that found it: ours to shorten
 *   late   from when it went up to our read before, where that read
 *          already came after it and did not see it: the provider showing
 *          it late, or dating it back
 *
 * For a provider that dates in whole days (Workday) the moment it went up
 * is not known: the wait is at most the gap between the two reads, and the
 * late part is not known ("bounded").
 */
export function splitLatency({ posted, found, before, precision }) {
  const H = (x) => Math.round((x / HOUR) * 100) / 100;
  const gap = Number.isFinite(before) ? found - before : null;
  if (precision !== "exact" || !Number.isFinite(posted)) {
    return { wait: gap === null ? null : H(gap), late: null, gap: gap === null ? null : H(gap), bounded: true };
  }
  if (!Number.isFinite(before)) return { wait: H(Math.max(0, found - posted)), late: null, gap: null, bounded: false };
  const late = Math.max(0, before - posted);
  const wait = found - Math.max(posted, before);
  return { wait: H(Math.max(0, wait)), late: H(late), gap: H(gap), bounded: false };
}

/**
 * Keep an employer's seen ids to what can still matter: those seen in the
 * last `days` (the cold window and a day over). An id is kept with the
 * last time it was seen.
 */
export function pruneSeen(seen, now, days = COLD_DAYS + 2) {
  const out = {};
  for (const [id, t] of Object.entries(seen ?? {})) if (now - t <= days * DAY) out[id] = t;
  return out;
}

// ---------------------------------------------------------------------------
// The state between runs: kept in the runner's cache, sealed, so the public
// repository's caches hold nothing anyone can read (which employers are
// read is a list of employers near somebody).

const MAGIC = Buffer.from("QS1");

function keyFrom(secretText) {
  return Buffer.from(crypto.hkdfSync("sha256", Buffer.from(String(secretText)), Buffer.from("applynow-quick-state"), Buffer.from("v1"), 32));
}

/** The state sealed with a key made from the secret (AES-256-GCM over the gzipped JSON). */
export function seal(state, secretText) {
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv("aes-256-gcm", keyFrom(secretText), iv);
  const body = Buffer.concat([c.update(zlib.gzipSync(JSON.stringify(state))), c.final()]);
  return Buffer.concat([MAGIC, iv, c.getAuthTag(), body]);
}

/** The state unsealed, or null where it is missing, damaged or sealed with another key: a cold start. */
export function unseal(buf, secretText) {
  try {
    if (!buf || buf.length < 32 || !buf.subarray(0, 3).equals(MAGIC)) return null;
    const iv = buf.subarray(3, 15);
    const tag = buf.subarray(15, 31);
    const d = crypto.createDecipheriv("aes-256-gcm", keyFrom(secretText), iv);
    d.setAuthTag(tag);
    const plain = Buffer.concat([d.update(buf.subarray(31)), d.final()]);
    const state = JSON.parse(zlib.gunzipSync(plain).toString("utf8"));
    return state && typeof state === "object" && state.v === 1 ? state : null;
  } catch {
    return null;
  }
}

/** An empty state. */
export const emptyState = () => ({ v: 1, e: {}, people: {} });

// ---------------------------------------------------------------------------
// The polite client.

/** Seconds a Retry-After asks for (a number or an HTTP date), or null. */
export function retryAfterMs(value, now = Date.now()) {
  if (value === null || value === undefined || value === "") return null;
  const n = Number(value);
  if (Number.isFinite(n)) return Math.max(0, n * 1000);
  const t = Date.parse(String(value));
  return Number.isFinite(t) ? Math.max(0, t - now) : null;
}

/**
 * A fetch that keeps to each host's limits and counts what it asked.
 *
 *   perHost      requests at once to one host (at most 2)
 *   gapMs        the least time between two requests' starts at one host
 *   total        requests at once overall
 *   maxWaitMs    the longest Retry-After waited out within a run; a host
 *                asking for longer is left until then (`blockedUntil`)
 *   trip         failures in a row after which a host is left for the run
 *   groups       hosts that are one system's machines under many names
 *                (every Workday employer has its own), with a limit for the
 *                lot: [{ test: /…/, limit }]
 *   rewrite      (url) => url, for the benchmark's mock employers only
 *   groupCoolMs  asr/disc: when one host of a group asks to slow down (429,
 *                503), the whole group waits that long before its next
 *                request (Retry-After, else 5 s; at most this): the system
 *                asked, not only the one name it answered under. 0 = off.
 *   groupCoolBudgetMs  the most cool-down a run sets for its groups in all
 *                (2 min): past it, a group is as before (each host alone).
 *
 * `get(url, { validators, method, body, headers, tally, raw, redirect })`
 * answers { status, notModified, json, text, etag, lastModified, retryAt }
 * (with `raw`, the body as bytes in `buf` instead) and never throws; status
 * 0 is no answer. With `redirect: "manual"` an answer that points elsewhere
 * comes back as { status: 30x, location } for the caller to follow.
 */
export const GROUPS = [{ test: /\.myworkdayjobs\.com$/i, limit: 3 }];
export function politeClient({ perHost = 2, gapMs = 400, total = 8, groups = GROUPS, maxWaitMs = 30_000, trip = 3, timeoutMs = 15_000, userAgent = "ApplyNow/1.0 (job search; reads public job lists)", fetchImpl = fetch, rewrite = (u) => u, sleep = (ms) => new Promise((r) => setTimeout(r, ms)), now = () => Date.now(), groupCoolMs = 0, groupCoolBudgetMs = 120_000 } = {}) {
  const lim = Math.max(1, Math.min(2, perHost));
  const hosts = new Map();
  let running = 0;
  const queue = [];
  // `missing` is the part of `errors` that was only "not there" (404, 410):
  // an answer, not a failure. `redirects` are answers that named another
  // address to a caller that asked to follow them itself.
  const counts = { requests: 0, conditional: 0, notModified: 0, limited: 0, errors: 0, missing: 0, refused: 0, tripped: 0, redirects: 0, waitedMs: 0, bytes: 0, maxPerHost: 0 };
  // asr/disc: what a slow-down answer said (429 or 503, with or without Retry-After), and the group's waits.
  counts.limitedBy = { 429: 0, 503: 0, retry_after: 0, group_cools: 0, group_cool_ms: 0, group_waits: 0, group_waited_ms: 0 };
  const group = groups.map((g) => ({ ...g, active: 0, nextAt: 0 }));
  const host = (h) => {
    if (!hosts.has(h)) hosts.set(h, { active: 0, nextAt: 0, fails: 0, blockedUntil: 0, waiting: [], group: group.find((g) => g.test.test(h)) ?? null });
    return hosts.get(h);
  };
  const slot = async (h) => {
    const s = host(h);
    while (s.active >= lim || running >= total || (s.group && s.group.active >= s.group.limit)) await new Promise((r) => (s.active >= lim ? s.waiting : queue).push(r));
    s.active++;
    if (s.group) s.group.active++;
    running++;
    counts.maxPerHost = Math.max(counts.maxPerHost, s.active);
    let wait = s.nextAt - now();
    s.nextAt = Math.max(now(), s.nextAt) + gapMs;
    // asr/disc: a group cooling down after a slow-down answer is waited for as a whole.
    const gw = s.group ? s.group.nextAt - now() : 0;
    if (gw > 0) { counts.limitedBy.group_waits++; counts.limitedBy.group_waited_ms += gw; wait = Math.max(wait, gw); }
    if (wait > 0) await sleep(wait);
  };
  const release = (h) => {
    const s = host(h);
    s.active--;
    if (s.group) s.group.active--;
    running--;
    (s.waiting.shift() ?? queue.shift())?.();
    // Whoever waits for room overall, or in this host's group, looks again.
    if (running < total) { const all = queue.splice(0); for (const r of all) r(); }
  };
  async function get(url, { validators = null, method = "GET", body = undefined, headers = {}, tally = null, raw = false, maxBytes = 0, redirect = undefined } = {}) {
    // Each count kept twice: for the run, and for whoever asked (one employer's read).
    const bump = (k, n = 1) => { counts[k] += n; if (tally) tally[k] = (tally[k] ?? 0) + n; };
    let h;
    try { h = new URL(url).host; } catch { return { status: 0, error: "address" }; }
    const s = host(h);
    if (s.fails >= trip) return { status: 0, skipped: "failing" };
    if (s.blockedUntil > now()) return { status: 0, skipped: "asked to wait", retryAt: s.blockedUntil };
    for (let attempt = 0; attempt < 2; attempt++) {
      await slot(h);
      let res;
      try {
        const hd = { "User-Agent": userAgent, Accept: "application/json", ...headers };
        if (validators?.etag) hd["If-None-Match"] = validators.etag;
        if (validators?.lastModified) hd["If-Modified-Since"] = validators.lastModified;
        if (validators?.etag || validators?.lastModified) bump("conditional");
        bump("requests");
        res = await fetchImpl(rewrite(url), { method, headers: hd, body, signal: AbortSignal.timeout(timeoutMs), ...(redirect ? { redirect } : {}) });
      } catch {
        bump("errors");
        s.fails++;
        if (s.fails === trip) bump("tripped");
        release(h);
        return { status: 0, error: "no answer" };
      }
      release(h);
      const etag = res.headers.get("etag");
      const lastModified = res.headers.get("last-modified");
      if (res.status === 304) {
        s.fails = 0;
        bump("notModified");
        return { status: 304, notModified: true, etag: etag ?? validators?.etag ?? null, lastModified: lastModified ?? validators?.lastModified ?? null };
      }
      if (res.status === 429 || res.status === 503) {
        bump("limited");
        counts.limitedBy[res.status]++;
        const said = retryAfterMs(res.headers.get("retry-after"), now());
        if (said !== null) counts.limitedBy.retry_after++;
        const ms = said ?? (attempt === 0 ? 5_000 : 60_000);
        if (s.group && groupCoolMs > 0 && counts.limitedBy.group_cool_ms < groupCoolBudgetMs) {
          const until = now() + Math.min(ms, groupCoolMs);
          if (until > s.group.nextAt) {
            counts.limitedBy.group_cools++;
            counts.limitedBy.group_cool_ms += until - Math.max(now(), s.group.nextAt);
            s.group.nextAt = until;
          }
        }
        await res.arrayBuffer().catch(() => null);
        if (ms > maxWaitMs || attempt === 1) {
          s.blockedUntil = now() + Math.max(ms, 60_000);
          return { status: res.status, retryAt: s.blockedUntil };
        }
        bump("waitedMs", ms);
        s.nextAt = Math.max(s.nextAt, now() + ms);
        continue;
      }
      if (res.status === 401 || res.status === 403) {
        bump("refused");
        await res.arrayBuffer().catch(() => null);
        return { status: res.status, refused: true };
      }
      // A caller that follows redirects itself (so that each address on the
      // way can be checked against its own site's robots file) is handed
      // where the answer points, and nothing is counted as a failure.
      if (redirect === "manual" && [301, 302, 303, 307, 308].includes(res.status)) {
        s.fails = 0;
        bump("redirects");
        await res.arrayBuffer().catch(() => null);
        return { status: res.status, location: res.headers.get("location") };
      }
      if (!res.ok) {
        bump("errors");
        if (res.status === 404 || res.status === 410) bump("missing");
        if (res.status >= 500) { s.fails++; if (s.fails === trip) bump("tripped"); }
        await res.arrayBuffer().catch(() => null);
        return { status: res.status };
      }
      s.fails = 0;
      // A body that may be binary (a gzipped sitemap): handed back as bytes.
      if (raw) {
        const buf = Buffer.from(await res.arrayBuffer().catch(() => new ArrayBuffer(0)));
        const cut = maxBytes > 0 && buf.length > maxBytes ? buf.subarray(0, maxBytes) : buf;
        bump("bytes", cut.length);
        return { status: res.status, buf: cut, etag, lastModified, type: res.headers.get("content-type") ?? "", url: res.url || url };
      }
      const text = await res.text().catch(() => "");
      bump("bytes", text.length);
      let json = null;
      try { json = JSON.parse(text); } catch { /* not JSON: the caller decides */ }
      return { status: res.status, json, text, etag, lastModified };
    }
    return { status: 0 };
  }
  return { get, counts, hosts, groups: group };
}
