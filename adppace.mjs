// Asking ADP's public career-centre address at the pace it allows, once a job.
//
// Production, 30 Nov (adp.yml 46525228965): the owner's round read 54 career
// centres and then met "429 Too Many Requests" on the last 21; the next
// person's round, started straight after on the same runner, asked the same
// 82 centres again and every one answered 429. The lists are public and the
// same for everyone, so they are asked for once a job and kept in the
// runner's own temporary folder for the rounds after it; the asking is
// spaced; a 429 is waited out once, as long as ADP's Retry-After says
// (bounded), and a second one ends the asking for this round rather than
// pressing on. Nothing here signs in, and nothing is printed but counts.

import fs from "node:fs";
import os from "node:os";
import path from "node:path";

/** How long ADP asked to be left, in ms: Retry-After as seconds or a date; bounded. */
export function retryAfterMs(value, { fallback = 60_000, max = 120_000, now = Date.now() } = {}) {
  const s = String(value ?? "").trim();
  if (!s) return fallback;
  if (/^\d+(\.\d+)?$/.test(s)) return Math.min(max, Math.max(1000, Math.round(Number(s) * 1000)));
  const t = Date.parse(s);
  return Number.isFinite(t) ? Math.min(max, Math.max(1000, t - now)) : fallback;
}

/** One career centre's key: its two numbers. */
export const centreKey = (c) => `${String(c?.cid ?? "").toLowerCase()}|${c?.ccId ?? ""}`;

/** The file the job's rounds share; null where nothing may be written. */
export function cacheFile(env = process.env) {
  const dir = env.ADP_CACHE_DIR || env.RUNNER_TEMP || os.tmpdir();
  return dir ? path.join(dir, "adp-centres.json") : null;
}

/**
 * The lists already asked for in this job: { get(key), put(key, value), save() }.
 * Entries older than ttl are not used. A file that cannot be read or written
 * is no cache, never an error.
 */
export function openCache(file, { ttl = 3 * 3600_000, now = () => Date.now() } = {}) {
  let held = {};
  try { if (file && fs.existsSync(file)) held = JSON.parse(fs.readFileSync(file, "utf8")) ?? {}; } catch { held = {}; }
  let dirty = false;
  return {
    get(key) {
      const e = held[key];
      return e && now() - Number(e.at ?? 0) < ttl ? e.v : undefined;
    },
    put(key, v) { held[key] = { at: now(), v }; dirty = true; },
    save() {
      if (!dirty || !file) return false;
      try { fs.writeFileSync(file, JSON.stringify(held)); dirty = false; return true; } catch { return false; }
    },
    size: () => Object.keys(held).length,
  };
}

/**
 * A paced asker: ask(url) -> { status, j, bytes, slowed }.
 * At least `gap` ms between two requests; a 429 waited out once
 * (Retry-After, bounded); a second 429 in a row, or any 429 once the round
 * has already waited `maxWaits` times, sets `state.slowed` and every later
 * ask answers { status: 429, slowed: true } without asking.
 */
export function pacedAsker({ fetchImpl = fetch, sleep = (ms) => new Promise((r) => setTimeout(r, ms)), gap = 1500, maxWaits = 2, headers = {}, timeout = 25_000, now = () => Date.now() } = {}) {
  const state = { asked: 0, waited: 0, slowed: false, lastAt: 0, refusedAfterWait: 0 };
  async function once(url) {
    const since = now() - state.lastAt;
    if (state.lastAt && since < gap) await sleep(gap - since);
    state.lastAt = now();
    state.asked++;
    const res = await fetchImpl(url, { headers, redirect: "follow", signal: AbortSignal.timeout(timeout) });
    const text = await res.text();
    let j = null;
    try { j = JSON.parse(text); } catch { /* not data */ }
    return { status: res.status, j, bytes: text.length, retryAfter: res.headers?.get?.("retry-after") ?? null };
  }
  async function ask(url) {
    if (state.slowed) return { status: 429, j: null, bytes: 0, slowed: true };
    let r = await once(url);
    if (r.status !== 429) return r;
    if (state.waited >= maxWaits) { state.slowed = true; return { ...r, slowed: true }; }
    state.waited++;
    await sleep(retryAfterMs(r.retryAfter));
    r = await once(url);
    if (r.status === 429) { state.refusedAfterWait++; state.slowed = true; return { ...r, slowed: true }; }
    return r;
  }
  return { ask, state };
}
