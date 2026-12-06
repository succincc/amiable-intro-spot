/**
 * The quick reader: every employer's newest postings, read about as often as
 * that employer puts up postings somebody here wants (cadence.mjs).
 *
 * Measured on 29 Nov (latency.mjs, 14 days): a fresh posting was found a
 * median 21 h after going up, and the rest of the way to an application
 * took five. The readers came round every four hours, and the panel's own
 * round reads each employer for three titles at a time, so most of the time
 * a posting waited was for its employer's turn. This comes round every hour
 * and reads only what is due: an employer with several relevant openings a
 * week every hour, one with one a month every few hours, one failing less
 * and less often. Each read asks as little as it can: a list that has not
 * changed answers "not modified" (its validators are sent back), a
 * newest-first Workday list is read until a page holds nothing new, and
 * each employer is asked once for everyone.
 *
 * Read here: Workday (the employer's own public list, newest first),
 * Greenhouse, Lever and Ashby (their public job-board lists). The readers
 * of the other systems keep their own turns (watch.yml).
 *
 * Each person's titles, exclusions, home and boards are applied as the
 * fresh Workday reader applies them (wdfresh.mjs: keepFor, placeOf), and
 * what is kept is saved as "new" under the address the panel gives the same
 * posting, so nothing is held twice. Only for people whose autopilot is on.
 *
 * What it knows between runs (which postings each employer showed, its
 * validators, its rate) is kept in the runner's cache, sealed with a key
 * from the repository's secrets (QUICK_STATE_KEY): the public repository's
 * caches hold nothing readable. Without the key, or with no cache, it starts
 * cold, which reads as the fresh reader always has.
 *
 * Each run writes one row of counts to discovery_sweeps (requests, answers
 * "not modified", postings new to the reader and where their time went),
 * which discospeed.mjs reports. Nothing printed names an employer or a
 * posting: counts only.
 *
 *   APPLY=true QUICK_STATE_FILE=… QUICK_STATE_KEY=… node quick.mjs
 */
import { actAsFor, signInBody } from "./enginecreds.mjs";
import { guardLogs, hideNames } from "./quiet.mjs";
import fs from "node:fs";
import crypto from "node:crypto";
import {
  COLD_DAYS, emptyState, judgePage, newestFirst, plan, politeClient, postingId, pruneSeen, rateOf, RATE_DAYS,
  seal, sortedScore, splitLatency, tiers, unseal, windowDays,
} from "./cadence.mjs";
import { jobKey } from "./samejob.mjs";
import { allRows } from "./pages.mjs";
import { FRESH_DAYS } from "./fresh.mjs";

process.env.WDFRESH_IMPORT_ONLY = "1";
const { postedDays, postingUrl, wantedTitle, placeOf } = await import("./wdfresh.mjs");
guardLogs();

const HOUR = 3_600_000;
const DAY = 24 * HOUR;

/** The systems read here. */
export const PROVIDERS = ["workday", "greenhouse", "lever", "ashby"];
/** Pages of twenty a Workday read goes to at most. */
const MAX_PAGES = Number(process.env.QUICK_MAX_PAGES || 5);
/** Descriptions asked for at one Greenhouse employer in one read, at most (only for postings someone keeps). */
const DETAILS_PER_EMPLOYER = 5;
/**
 * A board new to the catalogue (resolve.mjs or natcat.mjs added it since the
 * last run) is read back over the whole freshness window on its first read,
 * not the three days a cold start takes: its postings of the last month are
 * as new to everyone as yesterday's, and without this the older ones waited
 * for the sweep's title rotation (three titles every six hours, days for a
 * Workday board). At most BACKFILL_MAX boards in one run are taken this way;
 * more than that at once is a state lost or a person back after days away,
 * and is read as a cold start. A Workday back-read reads up to
 * BACKFILL_PAGES pages of twenty, newest first.
 */
export const BACKFILL_MAX = Number(process.env.QUICK_BACKFILL_MAX || 400);
const BACKFILL_PAGES = Number(process.env.QUICK_BACKFILL_PAGES || 25);
/** Reads of one new board that go back the whole window, at most (when its postings did not all fit). */
const BACKFILL_TRIES = 3;
/** The share of a run's requests back-reads may spend; the rest wait for the next run. */
const BACKFILL_SHARE = Number(process.env.QUICK_BACKFILL_SHARE || 0.4);
/**
 * Beta (5 Dec 2026, the first tester's START): a person catching up had 48 of 2,403 boards read a run (the back share
 * of 1,500 requests, about 12 a board), the rest a run every ~50 minutes: more than a day before their 30 days were in.
 * While anyone is catching up, a run may ask CATCHUP_REQUESTS, most of it for the catch-up, and the next run is
 * started at once (quick.yml) until they are caught up. Hosts keep their own pacing (max per host, waits on 429).
 */
export const CATCHUP_REQUESTS = Number(process.env.QUICK_CATCHUP_REQUESTS || 4000);
export const CATCHUP_SHARE = Number(process.env.QUICK_CATCHUP_SHARE || 0.85);
/**
 * The person's catch-up progress as one row of their own runs (kind catch_up): processed = boards read, found =
 * postings saved, detail { left, total, since }, status running until caught up, then done. Never throws.
 */
export async function catchUpRow(db, { left, total, since, saved = 0, now = Date.now() }) {
  const [open] = (await db("runs?kind=eq.catch_up&status=eq.running&select=id,found&order=started_at.desc&limit=1").catch(() => null)) ?? [];
  const body = {
    processed: Math.max(0, total - left), detail: { left, total, since: new Date(since).toISOString() },
    status: left > 0 ? "running" : "done", message: left > 0 ? `reading ${total - left} of ${total} employer boards` : `read all ${total} employer boards`,
    ...(left > 0 ? {} : { ended_at: new Date(now).toISOString() }),
  };
  if (open) return db(`runs?id=eq.${open.id}`, { method: "PATCH", headers: { Prefer: "return=minimal" }, body: JSON.stringify({ ...body, found: Number(open.found ?? 0) + saved }) });
  return db("runs", { method: "POST", headers: { Prefer: "return=minimal" }, body: JSON.stringify({ ...body, kind: "catch_up", found: saved, started_at: new Date(now).toISOString() }) });
}

/** The run's request budget and the back-reads' part of it: larger while someone is catching up. Pure. */
export function runBudget(catching, base = Number(process.env.QUICK_REQUESTS || 1500)) {
  return catching
    ? { budget: Math.max(base, CATCHUP_REQUESTS), backBudget: Math.round(Math.max(base, CATCHUP_REQUESTS) * CATCHUP_SHARE) }
    : { budget: base, backBudget: Math.round(base * BACKFILL_SHARE) };
}
/** Reads chained one after another while someone catches up, at most, before the timer takes over again. */
export const MAX_CHAIN = 12;
/**
 * Whether the next read starts at once (quick.yml "Read on while someone is catching up"). Only while there is
 * work due now that this run had no room for (deferred), the run moved the catch-up forward, and the chain is
 * still short. On 5 Dec 2026 the last boards of a catch-up were not due (backing off after errors): each run read
 * about twenty, chained the next within seconds, and ~400 runs in five hours signed in to the database for almost
 * nothing until the sign-in itself timed out. What is not due now waits for the timer. Pure.
 */
export function chainAgain({ apply = false, stillCatching = 0, deferred = 0, leftBefore = 0, leftAfter = 0, chain = 0, max = MAX_CHAIN } = {}) {
  if (!apply || !(stillCatching > 0)) return false;
  if (!(deferred > 0)) return false;
  if (!(leftAfter < leftBefore)) return false;
  const n = Number(chain);
  return Number.isFinite(n) && n >= 0 && n < max;
}
/** Days a board is remembered as part of the catalogue after it was last listed. */
const CATALOGUE_MEMORY_DAYS = 30;

/**
 * Which of the boards just listed are new to the catalogue and should be
 * read back over the freshness window. Pure, so it is tested.
 *
 *   known    the board keys known before this run (state.c), a Set
 *   listed   the board keys listed now
 *   e        the employers' state (state.e)
 *   cold     whether this run started without state
 *
 * Answers { keys, skipped }: none on a cold start or with nothing known
 * before (every board would look new), none when more than BACKFILL_MAX are
 * new at once (skipped says how many).
 */
export function newBoards(known, listed, e, cold, max = BACKFILL_MAX) {
  if (cold || !known?.size) return { keys: [], skipped: 0 };
  const keys = [...new Set(listed)].filter((k) => !known.has(k) && !e?.[k]);
  if (keys.length > max) return { keys: [], skipped: keys.length };
  return { keys, skipped: 0 };
}

/**
 * A board's state marked for a back-read: due at once (its last read is
 * forgotten, and its validators, so a full list is read whole), what it has
 * seen kept (so nothing offered before is offered again), at its real cost.
 */
export function markBack(e, key) {
  const next = { ...(e ?? {}), back: 1, cost: String(key).startsWith("workday|") ? BACKFILL_PAGES : 1 };
  delete next.last;
  delete next.val;
  delete next.wait;
  return next;
}

/** A backfill date asked for: YYYY-MM-DD within the last 30 days, else null. */
export function sinceDate(v, now = Date.now()) {
  const s = String(v ?? "").trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return null;
  const t = Date.parse(`${s}T00:00:00Z`);
  return Number.isFinite(t) && t <= now && now - t <= CATALOGUE_MEMORY_DAYS * DAY ? s : null;
}

/** Which saving share a posting is in: "back" for one a back-read found older than a cold start takes, else "fresh". */
export function shareOf(p, back, now) {
  return back && !(Number.isFinite(p?.posted) && now - p.posted <= COLD_DAYS * DAY) ? "back" : "fresh";
}

/**
 * Postings saved for one person in one run, at most: a cold start of a new board is spread over runs. 500 since
 * 5 Dec 2026 (was 150): a new member's catch-up kept 1,309 postings in a run and saved 259, and a board stays on
 * their catch-up list until all it offered them is saved, so the list hardly moved run to run. Saved in chunks
 * (SAVE_CHUNK), each a short statement the database finishes well inside its time limit.
 */
export const SAVE_PER_PERSON = Number(process.env.QUICK_SAVE_PER_PERSON || 500);
/** Postings from back-reads saved for one person in one run, at most: their own share, so a new board never crowds out the hour's fresh postings. */
export const BACKFILL_SAVE_PER_PERSON = Number(process.env.QUICK_BACKFILL_SAVE || 300);
/** Rows in one insert (quick.mjs saving): the database cancelled longer statements on 5 Dec 2026. */
export const SAVE_CHUNK = 100;
/** Pure: rows in chunks of at most `size`, in order. */
export function chunksOf(rows, size = SAVE_CHUNK) {
  const out = [];
  for (let i = 0; i < rows.length; i += Math.max(1, size)) out.push(rows.slice(i, i + Math.max(1, size)));
  return out;
}
/** New postings a run keeps for the report, at most. */
const SAMPLES = 400;

/** One employer's key: its system and its board, the same for everyone who reads it. */
/**
 * Beta acceptance (START, new and returning members): whether a person is catching up, and from when. A person
 * not read in the last run (new, or back after STOP) was left out of every read in between: a board only they read
 * was not read, and a board others read marked its postings "seen" for everyone. Until each of their boards has
 * been read once, what those boards list inside the freshness window is judged again for them alone.
 *   kept     their state from earlier runs (state.people[tag]), or undefined
 *   boards   their boards now
 * Answers { since, left } (left: the boards still to read for them) or null. Pure.
 */
export function catchUpOf(kept, boards, now, gapMs = CATCH_GAP_MS) {
  if (kept?.catch && Array.isArray(kept.catch.left)) {
    const left = kept.catch.left.filter((k) => boards.includes(k));
    return left.length ? { since: kept.catch.since, left } : null;
  }
  const last = kept?.last ?? kept?.at;
  if (Number.isFinite(last) && now - last < gapMs) return null;
  const floor = now - FRESH_DAYS * DAY;
  return { since: Math.max(floor, Number.isFinite(last) ? last - DAY : floor), left: [...boards] };
}
export const CATCH_GAP_MS = 3 * HOUR;

/**
 * The postings of one read to judge for a person catching up: what is new to the reader, and, from the whole list,
 * every posting with a known date inside the window (since, and the freshness rule), seen or not. The database's
 * own unique (person, address) and the person's held list keep anything already theirs from being saved twice. Pure.
 */
export function catchUpPostings(fresh, all, since, now) {
  const out = [...(fresh ?? [])];
  const have = new Set(out.map((p) => p.id));
  for (const p of all ?? []) {
    if (have.has(p.id) || !Number.isFinite(p.posted)) continue;
    if (p.posted < since || now - p.posted > FRESH_DAYS * DAY) continue;
    have.add(p.id);
    out.push(p);
  }
  return out;
}

export function boardKey(c) {
  return c.ats === "workday" ? `workday|${c.token}|${c.site}` : `${c.ats}|${c.token}`;
}

/** Text from a description in HTML, briefly (the panel's own clean() does the same). */
export function plain(html) {
  return String(html ?? "")
    .replace(/<br\s*\/?>/gi, "\n").replace(/<\/(p|div|li|h[1-6])>/gi, "\n").replace(/<li[^>]*>/gi, "• ")
    .replace(/<[^>]+>/g, " ").replace(/&nbsp;/g, " ").replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">")
    .replace(/&#39;|&rsquo;/g, "'").replace(/&quot;|&ldquo;|&rdquo;/g, '"').replace(/[ \t]{2,}/g, " ").replace(/\n{3,}/g, "\n\n").trim().slice(0, 20000);
}

const REMOTE_RE = /\b(remote|anywhere|work from home|wfh|distributed|telecommute)\b/i;

/**
 * One posting as every system's reader gives it here:
 * { id, title, where, url, apply_url, remote, posted (ms or null),
 *   precision ("exact", "days" or "updated"), days (whole days old),
 *   description (or null), ref (the system's own id, for details) }.
 */
export const read = {
  /** Workday: the employer's list, newest first mostly, a page of twenty at a time. */
  async workday(c, e, client, now) {
    const seen = new Set(Object.keys(e?.seen ?? {}));
    // A board new to the catalogue is read back over the freshness window.
    const back = !!e?.back;
    const sorted = !back && (e?.sorted ?? 0) >= 2;
    const window = back ? FRESH_DAYS : sorted ? COLD_DAYS : windowDays(e, now);
    const keepDays = back ? FRESH_DAYS : COLD_DAYS;
    const pages = back ? BACKFILL_PAGES : MAX_PAGES;
    const out = [];
    const ages = [];
    let requests = 0;
    let total = Infinity;
    for (let page = 0; page < pages; page++) {
      requests++;
      const r = await client.get(`https://${c.token}.${c.pod ?? "wd1"}.myworkdayjobs.com/wday/cxs/${c.token}/${c.site}/jobs`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ appliedFacets: {}, limit: 20, offset: page * 20, searchText: "" }),
      });
      if (r.status !== 200 || !r.json) {
        if (page === 0) return { status: r.status, retryAt: r.retryAt, refused: r.refused, requests };
        break;
      }
      const list = r.json.jobPostings ?? [];
      total = Number(r.json.total ?? total);
      const days = list.map((p) => postedDays(p.postedOn));
      const ids = list.map((p) => postingId(p.externalPath));
      ages.push(...days);
      const verdict = judgePage({ days, ids, seen, window, keepDays, sorted, full: list.length >= 20 && (page + 1) * 20 < total });
      for (const i of verdict.fresh) {
        const p = list[i];
        if (!p.externalPath) continue;
        out.push({
          id: ids[i], title: p.title, where: String(p.locationsText ?? ""), url: postingUrl(c, p.externalPath), apply_url: postingUrl(c, p.externalPath),
          remote: /remote|work from home|virtual/i.test(String(p.locationsText ?? "")), posted: now - days[i] * DAY, precision: "days", days: days[i], description: null,
        });
      }
      if (!verdict.more) break;
    }
    return { status: 200, postings: out, requests, sortedNow: newestFirst(ages), full: false };
  },

  /** Greenhouse: the board's list without its texts (the texts asked for only for what someone keeps). */
  async greenhouse(c, e, client) {
    const r = await client.get(`https://boards-api.greenhouse.io/v1/boards/${encodeURIComponent(c.token)}/jobs`, { validators: e?.val });
    if (r.notModified) return { status: 304, requests: 1, validators: { etag: r.etag, lastModified: r.lastModified } };
    if (r.status !== 200 || !r.json) return { status: r.status, retryAt: r.retryAt, refused: r.refused, requests: 1 };
    const postings = (r.json.jobs ?? []).map((j) => {
      const first = Date.parse(j.first_published ?? "");
      const upd = Date.parse(j.updated_at ?? "");
      const posted = Number.isFinite(first) ? first : Number.isFinite(upd) ? upd : null;
      return {
        id: postingId(j.id), ref: j.id, title: j.title, where: String(j.location?.name ?? ""), url: j.absolute_url, apply_url: j.absolute_url,
        remote: REMOTE_RE.test(j.location?.name ?? ""), posted, precision: Number.isFinite(first) ? "exact" : "updated", description: null,
      };
    });
    return { status: 200, postings, requests: 1, validators: { etag: r.etag, lastModified: r.lastModified }, full: true };
  },

  /** Lever: the employer's postings, with their texts. */
  async lever(c, e, client) {
    const r = await client.get(`https://api.lever.co/v0/postings/${encodeURIComponent(c.token)}?mode=json`, { validators: e?.val });
    if (r.notModified) return { status: 304, requests: 1, validators: { etag: r.etag, lastModified: r.lastModified } };
    if (r.status !== 200 || !Array.isArray(r.json)) return { status: r.status, retryAt: r.retryAt, refused: r.refused, requests: 1 };
    const postings = r.json.map((j) => ({
      id: postingId(j.id), title: j.text, where: String(j.categories?.location ?? ""), url: j.hostedUrl, apply_url: j.applyUrl ?? j.hostedUrl,
      remote: REMOTE_RE.test(j.categories?.location ?? "") || REMOTE_RE.test(j.workplaceType ?? ""),
      posted: Number.isFinite(Number(j.createdAt)) ? Number(j.createdAt) : null, precision: "exact", description: plain(j.descriptionPlain ?? j.description) || null,
    }));
    return { status: 200, postings, requests: 1, validators: { etag: r.etag, lastModified: r.lastModified }, full: true };
  },

  /** Ashby: the employer's job board, with its texts. */
  async ashby(c, e, client) {
    const r = await client.get(`https://api.ashbyhq.com/posting-api/job-board/${encodeURIComponent(c.token)}?includeCompensation=true`, { validators: e?.val });
    if (r.notModified) return { status: 304, requests: 1, validators: { etag: r.etag, lastModified: r.lastModified } };
    if (r.status !== 200 || !r.json) return { status: r.status, retryAt: r.retryAt, refused: r.refused, requests: 1 };
    const postings = (r.json.jobs ?? []).map((j) => {
      const t = Date.parse(j.publishedAt ?? "");
      return {
        id: postingId(j.id ?? j.jobUrl), title: j.title, where: String(j.location ?? ""), url: j.jobUrl, apply_url: j.applyUrl ?? j.jobUrl,
        remote: !!j.isRemote || REMOTE_RE.test(j.location ?? ""), posted: Number.isFinite(t) ? t : null, precision: "exact",
        description: plain(j.descriptionPlain ?? j.descriptionHtml) || null,
      };
    });
    return { status: 200, postings, requests: 1, validators: { etag: r.etag, lastModified: r.lastModified }, full: true };
  },
};

/** The description of one Greenhouse posting, for a posting someone keeps; null where it cannot be had. */
async function greenhouseText(c, ref, client) {
  const r = await client.get(`https://boards-api.greenhouse.io/v1/boards/${encodeURIComponent(c.token)}/jobs/${encodeURIComponent(ref)}`);
  return r.status === 200 && r.json ? plain(r.json.content ? r.json.content.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&amp;/g, "&") : "") || null : null;
}

/** Whether a posting is one this person would keep, and where it is: their titles, exclusions and home (wdfresh.mjs's rules). */
export function judgeFor(person, posting) {
  if (!posting.url || !wantedTitle(posting.title, person.titles, person.excludes)) return null;
  const reach = placeOf(posting.where, person.state);
  return reach === "far" ? null : reach;
}

/**
 * Which postings of one read are new to the reader, and the employer's state
 * after it. Pure (apart from the clock it is given), so it is tested.
 *
 *   e        the employer's state before (or undefined: never read)
 *   result   what read[ats] answered
 *   relevant (posting) => whether anyone would keep it
 *
 * Answers { e, fresh, samples }: fresh are the postings to judge for each
 * person (new ones; on a cold start, those of the last three days, which the
 * database's own check makes harmless if already held), samples where each
 * new one's time went (splitLatency).
 */
export function afterRead(e, result, now, relevant = () => true, provider = "workday") {
  const was = e ?? {};
  const next = { ...was, val: was.val, seen: { ...(was.seen ?? {}) }, hits: [...(was.hits ?? [])] };
  // A first read looks three days back, so the rate is counted from then.
  next.first = Number.isFinite(was.first) ? was.first : now - COLD_DAYS * DAY;
  next.cost = Math.round(((Number.isFinite(was.cost) ? was.cost : result.requests ?? 1) * 0.5 + (result.requests ?? 1) * 0.5) * 10) / 10;
  if (result.status === 304) {
    for (const id of Object.keys(next.seen)) next.seen[id] = now;
    next.prev = was.last;
    next.last = now;
    next.err = 0;
    delete next.wait;
    if (result.validators) next.val = result.validators;
    next.hits = next.hits.filter((t) => now - t <= RATE_DAYS * DAY);
    return { e: next, fresh: [], samples: [] };
  }
  if (result.status !== 200) {
    next.err = (was.err ?? 0) + 1;
    if (result.refused) next.wait = now + DAY;
    else if (Number.isFinite(result.retryAt)) next.wait = result.retryAt;
    return { e: next, fresh: [], samples: [] };
  }
  const cold = !Number.isFinite(was.last) || !Object.keys(was.seen ?? {}).length;
  // A board new to the catalogue (newBoards): its first read takes the whole
  // freshness window; its rate and latency count only what a cold start would.
  const back = !!was.back;
  const fresh = [];
  const samples = [];
  for (const p of result.postings ?? []) {
    const known = Object.prototype.hasOwnProperty.call(was.seen ?? {}, p.id);
    next.seen[p.id] = now;
    if (known) continue;
    const age = Number.isFinite(p.posted) ? now - p.posted : null;
    if (age !== null && age > FRESH_DAYS * DAY) continue;
    // A cold start knows nothing, so everything on the list looks new: only
    // the last three days are taken, and none of it is counted as found now.
    if (cold && (age === null || age > (back ? FRESH_DAYS : COLD_DAYS) * DAY)) continue;
    fresh.push(p);
    const rel = relevant(p);
    if (rel && !(back && (age === null || age > COLD_DAYS * DAY))) next.hits.push(cold ? Math.max(now - COLD_DAYS * DAY, p.posted ?? now) : now);
    if (!cold && !(back && (age === null || age > COLD_DAYS * DAY)) && samples.length < SAMPLES) {
      const s = splitLatency({ posted: p.posted, found: now, before: was.last, precision: p.precision });
      samples.push([provider, p.precision, s.wait, s.late, s.gap, p.days ?? null, rel ? 1 : 0]);
    }
  }
  // A full list (Greenhouse, Lever, Ashby) shows everything there is, so
  // what it no longer shows is let go; a paged list keeps what it saw lately.
  next.seen = result.full ? Object.fromEntries(Object.entries(next.seen).filter(([, t]) => t === now)) : pruneSeen(next.seen, now);
  next.hits = next.hits.filter((t) => now - t <= RATE_DAYS * DAY).slice(-200);
  if (result.sortedNow !== undefined) next.sorted = sortedScore(was.sorted, result.sortedNow);
  if (result.validators && (result.validators.etag || result.validators.lastModified)) next.val = result.validators;
  else delete next.val;
  next.prev = was.last;
  next.last = now;
  next.err = 0;
  delete next.wait;
  delete next.back;
  return { e: next, fresh, samples };
}

/**
 * Whether this run hands what it saved on to be measured and scored now.
 *
 * Scoring asks a free model about twenty postings at a time, so a handful
 * handed on every hour would spend several times the requests the same
 * postings cost in one batch. So: at once when five or more are waiting to
 * be scored, and otherwise once two hours have passed since the last hand-on
 * (a posting saved waits two hours at most to be scored). Kept in the
 * state as { pending, at }.
 */
// minGapMs (5 Dec 2026): never more often than every half hour. While the first tester caught up, every chained
// read saved 200+ and handed on at once: measuring (about 100k rows read a run) ran back to back, 9-10 an hour,
// until the database (the smallest instance) stopped answering. What waits is scored with the next hand-on.
export const HANDON = { atOnce: 5, everyMs: 2 * HOUR - 10 * 60_000, minGapMs: 30 * 60_000 };
export function handOn(state, saved, now) {
  const h = (state.h ??= { pending: 0, at: 0 });
  h.pending += Math.max(0, saved || 0);
  if (now - h.at < HANDON.minGapMs) return false;
  if (h.pending >= HANDON.atOnce || (h.pending > 0 && now - h.at >= HANDON.everyMs)) {
    h.pending = 0;
    h.at = now;
    return true;
  }
  return false;
}

/** An empty tally for one system. */
const tallyOf = () => ({ employers: 0, requests: 0, conditional: 0, not_modified: 0, limited: 0, errors: 0, refused: 0, new: 0, relevant: 0, saved: 0, cold: 0 });

/**
 * One run over what is due, for any set of employers and any client: the
 * part the benchmark drives against its mock employers.
 *
 *   employers  [{ key, ats, token, site, pod, name }]
 *   state      the sealed state, opened (mutated in place)
 *   relevant   (c, posting) => whether anyone would keep it
 *   onFresh    async (c, postings, client) => what to do with what is new:
 *              the number saved, or { saved, retry: [ids not saved] }
 *   budget     requests this run may spend; parallel: employers at once
 */
export async function sweepDue({ employers, state, client, now = Date.now(), relevant = () => true, onFresh = async () => {}, onFull = null, budget = 1500, parallel = 6, deadline = Infinity, night, k, backBudget = Infinity, catchUpFor = () => false, refills = REFILLS }) {
  const byKey = new Map(employers.map((c) => [c.key, c]));
  let planned = plan([...byKey.keys()], state, now, { budget, night, k, backBudget });
  const firstDue = planned.due;
  let keys = planned.keys;
  let total = keys.length;
  const tried = new Set();
  const startedReq = client.counts?.requests ?? 0;
  const by = {};
  const samples = [];
  let i = 0;
  const work = async () => {
    while (i < keys.length) {
      if (Date.now() > deadline) return;
      const c = byKey.get(keys[i++]);
      tried.add(c.key);
      const t = (by[c.ats] ??= tallyOf());
      const mine = {};
      const view = { get: (u, o = {}) => client.get(u, { ...o, tally: mine }), counts: client.counts };
      const e = state.e[c.key];
      if (!e || !Number.isFinite(e.last)) t.cold++;
      const result = await read[c.ats](c, e, view, now).catch(() => ({ status: 0, requests: 1 }));
      const after = afterRead(e, result, now, (p) => relevant(c, p), c.ats);
      // asr/disc: a whole list just read (Greenhouse, Lever, Ashby): what it no longer shows is closed (delisted.mjs).
      if (onFull && result.status === 200 && result.full) await onFull(c, result.postings ?? []).catch(() => null);
      state.e[c.key] = after.e;
      t.employers++;
      t.new += after.fresh.length;
      t.relevant += after.fresh.filter((p) => relevant(c, p)).length;
      for (const s of after.samples) if (samples.length < SAMPLES) samples.push(s);
      const catching = result.status === 200 && catchUpFor(c.key);
      if (after.fresh.length || catching) {
        const got = await onFresh(c, after.fresh, view, { back: !!e?.back, all: catching ? result.postings ?? [] : [], read: result.status === 200 });
        t.saved += typeof got === "number" ? got : got?.saved ?? 0;
        // What could not be saved is found again next run.
        // (and its list is asked for whole, not "if changed", so that it is).
        for (const id of got?.retry ?? []) delete state.e[c.key].seen[id];
        if (got?.retry?.length) delete state.e[c.key].val;
        // A back-read whose postings did not all fit is read back again next
        // run (what was saved is known, and skipped), three times at most.
        if (got?.retry?.length && e?.back && e.back < BACKFILL_TRIES) state.e[c.key].back = e.back + 1;
      }
      // The read's requests, the texts asked for what was kept among them.
      t.requests += mine.requests ?? 0;
      t.conditional += mine.conditional ?? 0;
      t.not_modified += mine.notModified ?? 0;
      t.limited += mine.limited ?? 0;
      t.errors += mine.errors ?? 0;
      t.refused += mine.refused ?? 0;
    }
  };
  await Promise.all(Array.from({ length: Math.max(1, parallel) }, work));
  // Speed (owner, 5 Dec 2026: "increase speed heavy"; Linda waited with an empty queue): the plan guesses each read's
  // requests from its last reads, and a catch-up's paged reads made the guesses several times too high: a run planned
  // 220 boards for 4,000 requests, spent 648 and ended after six of its fifteen minutes with 2,416 due boards left.
  // While the run has time and requests left, as counted, the next boards in line are planned and read too.
  for (let n = 0; n < refills; n++) {
    const used = (client.counts?.requests ?? 0) - startedReq;
    const left = budget - used;
    if (Date.now() > deadline - REFILL_MARGIN_MS || left < Math.max(20, budget * 0.05)) break;
    const rest = [...byKey.keys()].filter((key) => !tried.has(key));
    planned = plan(rest, state, now, { budget: left, night, k, backBudget: Math.max(0, backBudget - used) });
    if (!planned.keys.length) break;
    keys = planned.keys;
    i = 0;
    total += keys.length;
    await Promise.all(Array.from({ length: Math.max(1, parallel) }, work));
  }
  return { by, samples, planned: total, due: firstDue, deferred: Math.max(0, firstDue - tried.size), tiers: tiers([...byKey.keys()], state, now, { k: k ?? 2 }) };
}

/** Plans after the first, while the run has time and requests left (sweepDue); a minute kept back for saving. */
export const REFILLS = Number(process.env.QUICK_REFILLS ?? 6);
export const REFILL_MARGIN_MS = 90_000;

// ---------------------------------------------------------------------------
// The run itself: the people, their boards, saving, the state and the row.

const SUPABASE_URL = process.env.SUPABASE_URL;
const ANON_KEY = process.env.SUPABASE_ANON_KEY;
const APPLY = process.env.APPLY === "true";
const BUDGET_MS = Number(process.env.BUDGET_MINUTES || 15) * 60_000;
const STATE_FILE = process.env.QUICK_STATE_FILE || "";
const STATE_KEY = process.env.QUICK_STATE_KEY || "";
/** How long a person's list of boards is used before it is read again (unless its count changes). */
const BOARDS_FOR_MS = 24 * HOUR;

/** A person's place in the state, never their id. */
/** The cadence's constant from its setting: 1 to 4, 2 where it is not set or not a number. */
export const cadenceK = (v) => { const k = Number(v); return Number.isFinite(k) && k >= 1 && k <= 4 ? k : 2; };
const personTag = (id) => (id ? crypto.createHash("sha256").update(`quick:${id}`).digest("hex").slice(0, 16) : "owner");

async function main() {
  const started = Date.now();
  const sign = await fetch(`${SUPABASE_URL}/auth/v1/token?grant_type=password`, {
    method: "POST",
    headers: { apikey: ANON_KEY, "Content-Type": "application/json" },
    body: signInBody(),
  });
  if (!sign.ok) throw new Error(`Sign-in failed ${sign.status}`);
  const ACCESS = (await sign.json()).access_token;
  const dbFor = (who) => async (path, init = {}) => {
    const as = actAsFor(who) ? { "x-act-as": actAsFor(who) } : {};
    const res = await fetch(`${SUPABASE_URL}/rest/v1/${path}`, { ...init, headers: { apikey: ANON_KEY, ...as, Authorization: `Bearer ${ACCESS}`, "Content-Type": "application/json", ...(init.headers || {}) } });
    if (!res.ok) throw new Error(`DB ${res.status}`);
    if (init.method === "HEAD") return res.headers.get("content-range");
    const text = await res.text();
    return text ? JSON.parse(text) : null;
  };

  // Without a key nothing is kept between runs, and every run would read
  // every employer as a first read does: then it reads no more often than
  // the readers before it did, every four hours.
  if (!STATE_KEY) {
    const [lastRow] = (await dbFor(null)("discovery_sweeps?select=started_at&order=started_at.desc&limit=1").catch(() => [])) ?? [];
    const ago = Date.now() - Date.parse(lastRow?.started_at ?? "");
    if (Number.isFinite(ago) && ago < 3.5 * HOUR) {
      console.log(`quick: no key to keep what it knows, and the last run was ${Math.round(ago / 60_000)} min ago; this run reads nothing (every four hours without a key).`);
      if (process.env.QUICK_OUT) fs.writeFileSync(process.env.QUICK_OUT, "saved=0\nhandon=0\n");
      return;
    }
  }
  let state = null;
  if (STATE_FILE && STATE_KEY && fs.existsSync(STATE_FILE)) state = unseal(fs.readFileSync(STATE_FILE), STATE_KEY);
  const coldStart = !state;
  if (!state) state = emptyState();
  state.c ??= {};
  // The catalogue's boards as this reader has known them (last listed),
  // kept apart from who reads them, so a board is "new" only when the
  // catalogue gained it, not when the state let go of a person's boards.
  const hadMemory = !!state.k;
  state.k ??= {};
  const knownBoards = new Set([...Object.keys(state.k), ...Object.keys(state.c)]);
  const listedNow = [];
  console.log(coldStart ? `quick: no state from the last run (${STATE_KEY ? "none kept, or not readable" : "no key to keep it with"}); starting cold.` : `quick: state from the last run, ${Object.keys(state.e).length} employers known.`);

  process.env.FORUSERS_IMPORT_ONLY = "1";
  const { others } = await import("./forusers.mjs");
  const ids = [null, ...(await others())];
  const people = [];
  for (let n = 0; n < ids.length; n++) {
    const db = dbFor(ids[n]);
    const label = `person ${n + 1} of ${ids.length}`;
    const [me] = (await db("profile?select=autopilot,home_state,state&limit=1").catch(() => [])) ?? [];
    if (me?.autopilot !== true) { console.log(`${label}: autopilot is off; not read for them.`); continue; }
    const [cfg] = (await db("search_config?select=titles,exclude_titles,sources&limit=1").catch(() => [])) ?? [];
    const sources = Array.isArray(cfg?.sources) && cfg.sources.length ? PROVIDERS.filter((p) => cfg.sources.includes(p)) : PROVIDERS;
    if (!sources.length) { console.log(`${label}: none of these systems among their sources.`); continue; }
    // Their boards: kept from an earlier run while their count is the same
    // and it is not a day old, so the list is not read every hour (a board
    // switched on or off changes the count, and is read at once).
    const tag = personTag(ids[n]);
    const q = `companies?enabled=eq.true&ats=in.(${sources.join(",")})`;
    const range = await db(`${q}&select=id`, { method: "HEAD", headers: { Prefer: "count=exact", Range: "0-0" } }).catch(() => null);
    const count = Number(String(range ?? "").split("/")[1]);
    const kept = state.people[tag];
    let boards;
    const recent = kept && kept.count === count && Number.isFinite(count) && started - kept.at < BOARDS_FOR_MS && kept.sources === sources.join(",");
    const rows = recent ? null : await allRows(db, `${q}&select=id,name,ats,token,pod,site`).catch(() => null);
    if (rows === null) {
      // Recent enough, or not readable now: the list from before, if any.
      if (!kept) { console.log(`${label}: their boards cannot be read now.`); continue; }
      boards = kept.boards;
      kept.last = started;
    } else {
      boards = [];
      for (const c of rows) {
        if (!c.token || (c.ats === "workday" && !c.site)) continue;
        const key = boardKey(c);
        state.c[key] = { name: c.name, ats: c.ats, token: c.token, pod: c.pod ?? null, site: c.site ?? null };
        boards.push(key);
        listedNow.push(key);
        state.k[key] = started;
      }
      state.people[tag] = { at: started, last: started, count: Number.isFinite(count) ? count : rows.length, sources: sources.join(","), boards, ...(kept?.catch ? { catch: kept.catch } : {}) };
    }
    // Beta acceptance: new, or back after STOP: their boards' freshness window is judged again for them (catchUpOf).
    const catchUp = catchUpOf(kept, boards, started);
    if (catchUp) {
      if (!kept?.catch) for (const k of catchUp.left) if (!state.e[k]?.back) state.e[k] = markBack(state.e[k], k);
      state.people[tag].catch = { since: catchUp.since, left: catchUp.left, total: kept?.catch?.total ?? catchUp.left.length };
      console.log(`${label}: catching up since ${new Date(catchUp.since).toISOString().slice(0, 10)}: ${catchUp.left.length} of ${boards.length} board(s) still to read for them.`);
    } else if (state.people[tag]) delete state.people[tag].catch;
    people.push({
      db, label, tag, state: me?.home_state || me?.state || "", boards: new Set(boards),
      titles: (cfg?.titles ?? []).filter(Boolean), excludes: (cfg?.exclude_titles ?? []).filter(Boolean),
      held: null, heldFor: new Map(), saved: 0, kept: 0, backSaved: 0, delisted: 0,
      catchUp: catchUp ? { since: catchUp.since, left: new Set(catchUp.left), before: catchUp.left.length } : null,
    });
  }
  // A person out of the line for three days (gone, or their autopilot off)
  // is let go from the state, and so is what only they read; a run that
  // could not see the line for a moment loses nothing.
  for (const [tag, p] of Object.entries(state.people)) if (!people.some((x) => x.tag === tag) && !(started - (p.last ?? p.at ?? 0) < 3 * DAY)) delete state.people[tag];
  if (!people.length) { console.log("quick: nobody to read for."); return finish(state, null, started, { people: 0 }); }

  // Boards new to the catalogue since the last run: read back over the
  // freshness window on their first read (newBoards), first in line as any
  // board never read is.
  // (A state from before this memory was kept knows only the boards it read:
  // nothing is taken as new from it on its first run.)
  const added = newBoards(knownBoards, listedNow, state.e, coldStart || !hadMemory);
  for (const k of added.keys) state.e[k] = markBack(undefined, k);
  for (const [k, at] of Object.entries(state.k)) if (!(started - at < CATALOGUE_MEMORY_DAYS * DAY)) delete state.k[k];
  // Asked once (quick.yml backfill_since): the boards the catalogue gained
  // since a date, already read as a cold start before this reader could
  // read back, are read back now. What was offered then is known, and skipped.
  for (const [d, at] of Object.entries(state.bf ?? {})) if (!(started - at < 2 * CATALOGUE_MEMORY_DAYS * DAY)) delete state.bf[d];
  const since0 = sinceDate(process.env.QUICK_BACKFILL_SINCE, started);
  if (since0 && !(state.bf ??= {})[since0]) {
    const rows = await allRows(dbFor(null), `companies?enabled=eq.true&created_at=gte.${since0}&select=ats,token,site`, 5000).catch(() => null);
    if (rows) {
      const listed = new Set(people.flatMap((p) => [...p.boards]));
      const keys = [...new Set(rows.map(boardKey))].filter((k) => listed.has(k) && !state.e[k]?.back);
      if (keys.length <= BACKFILL_MAX) {
        for (const k of keys) state.e[k] = markBack(state.e[k], k);
        state.bf[since0] = started;
      }
      console.log(`quick: ${keys.length} board(s) added to the catalogue since ${since0}${keys.length > BACKFILL_MAX ? `: more than ${BACKFILL_MAX}, none read back` : ", read back"}.`);
    } else console.log("quick: the boards added since the date asked could not be read; asked again next time.");
  }
  if (added.keys.length || added.skipped) console.log(`quick: ${added.keys.length} board(s) new to the catalogue, read back ${FRESH_DAYS} days${added.skipped ? `; ${added.skipped} new at once is more than ${BACKFILL_MAX}, read as a cold start` : ""}.`);

  const keep = new Set(Object.values(state.people).flatMap((p) => p.boards ?? []));
  for (const k of Object.keys(state.e)) if (!keep.has(k)) delete state.e[k];
  for (const k of Object.keys(state.c)) if (!keep.has(k)) delete state.c[k];
  const keys = new Set(people.flatMap((p) => [...p.boards]));
  const employers = [...keys].map((key) => ({ key, ...state.c[key] })).filter((c) => c.ats && read[c.ats]);
  hideNames(employers.map((c) => c.name));

  const since = new Date(started - 60 * DAY).toISOString();
  // Whether this person already holds the same vacancy under another
  // address (samejob.mjs), asked per employer only where something new is
  // to be saved; on a cold start with much to save, read once in bulk.
  const heldAt = async (person, c) => {
    if (person.held) return person.held;
    if (person.heldFor.has(c.name)) return person.heldFor.get(c.name);
    const set = new Set();
    const rows = (await person.db(`jobs?company=eq.${encodeURIComponent(c.name)}&found_at=gte.${encodeURIComponent(since)}&select=title,company,location&limit=1000`).catch(() => null)) ?? [];
    for (const r of rows) { const k = jobKey(r); if (k) set.add(k); }
    person.heldFor.set(c.name, set);
    if (person.heldFor.size > 40 && !person.held) {
      person.held = new Set();
      const all = (await allRows(person.db, `jobs?found_at=gte.${encodeURIComponent(since)}&select=title,company,location`).catch(() => [])) ?? [];
      for (const r of all) { const k = jobKey(r); if (k) person.held.add(k); }
      return person.held;
    }
    return set;
  };

  // The benchmark's mock employers (discobench.mjs) stand in for every
  // system's address when it names one on this machine; nothing else can.
  const mock = /^http:\/\/127\.0\.0\.1:\d+$/.test(process.env.QUICK_MOCK_EMPLOYERS ?? "") ? process.env.QUICK_MOCK_EMPLOYERS : null;
  const rewrite = mock ? (u) => { const x = new URL(u); return `${mock}/${x.host}${x.pathname}${x.search}`; } : (u) => u;
  // asr/disc: Workday's hosts answered 60-87% of this reader's requests with
  // 429/503 on 3 Dec (8 runs, main); a slow-down from one of them now holds
  // the whole system back for the time it asked (5 s where it names none, at
  // most QUICK_GROUP_COOL_MS), instead of the next employer's name being asked
  // at once. QUICK_GROUP_COOL_MS=0 turns it off.
  const groupCoolMs = Math.max(0, Number(process.env.QUICK_GROUP_COOL_MS ?? 10_000) || 0);
  const client = politeClient({ perHost: 2, gapMs: Number(process.env.QUICK_GAP_MS || 400), total: 8, rewrite, groupCoolMs });
  const relevant = (c, p) => people.some((person) => person.boards.has(c.key) && judgeFor(person, p) !== null);
  // What is new is saved for each person who would keep it. A posting that
  // could not be saved for someone (the save failed, or their share of this
  // run was used up) is not counted as seen, so the next run finds it again.
  const onFresh = async (c, postings0, view = client, { back = false, all = [], read = false } = {}) => {
    let saved = 0;
    let details = 0;
    const retry = new Set();
    for (const person of people) {
      if (!person.boards.has(c.key)) continue;
      const catching = read && person.catchUp?.left.has(c.key);
      const postings = catching ? catchUpPostings(postings0, all, person.catchUp.since, started) : postings0;
      const retryBefore = retry.size;
      // Each posting's share: one a back-read found that is older than a
      // cold start would take is the back-read's; anything newer is the
      // hour's own, wherever it was found.
      const groups = { fresh: { keep: [], ids: [] }, back: { keep: [], ids: [] } };
      for (const p of postings) {
        if (judgeFor(person, p) === null) continue;
        const held = await heldAt(person, c);
        const k = jobKey({ title: p.title, company: c.name, location: p.where });
        if (k && held.has(k)) continue;
        if (c.ats === "greenhouse" && p.description === null && p.ref !== undefined && details < DETAILS_PER_EMPLOYER) {
          details++;
          p.description = await greenhouseText(c, p.ref, view).catch(() => null);
        }
        const g = groups[shareOf(p, back, started)];
        g.keep.push({
          url: p.url, apply_url: p.apply_url ?? p.url, title: p.title, company: c.name, location: p.where || null, remote: !!p.remote,
          description: p.description ?? null, source: c.ats, ats: c.ats, posted_at: Number.isFinite(p.posted) ? new Date(p.posted).toISOString() : null, status: "new",
        });
        g.ids.push({ id: p.id, k });
      }
      person.kept += groups.fresh.keep.length + groups.back.keep.length;
      if (!APPLY) continue;
      for (const which of ["fresh", "back"]) {
        const { keep, ids } = groups[which];
        if (!keep.length) continue;
        const room = which === "back" ? Math.max(0, BACKFILL_SAVE_PER_PERSON - person.backSaved) : Math.max(0, SAVE_PER_PERSON - (person.saved - person.backSaved));
        for (const x of ids.slice(room)) retry.add(x.id);
        if (!room) continue;
        const keepN = keep.slice(0, room);
        const idsN = ids.slice(0, room);
        for (let at = 0; at < keepN.length; at += SAVE_CHUNK) {
          const part = keepN.slice(at, at + SAVE_CHUNK);
          const partIds = idsN.slice(at, at + SAVE_CHUNK);
          const rows = await person.db("jobs?on_conflict=user_id,url&select=id", { method: "POST", headers: { Prefer: "resolution=ignore-duplicates,return=representation" }, body: JSON.stringify(part) }).catch(() => null);
          if (rows === null) { for (const x of partIds) retry.add(x.id); continue; }
          const held = await heldAt(person, c);
          for (const x of partIds) if (x.k) held.add(x.k);
          person.saved += rows.length;
          if (which === "back") person.backSaved += rows.length;
          saved += rows.length;
        }
      }
      // Read whole and nothing left over for them: this board is caught up for this person.
      if (catching && retry.size === retryBefore) person.catchUp.left.delete(c.key);
    }
    return { saved, retry: [...retry] };
  };

  // asr/disc: a posting still waiting in someone's queue that its own board's
  // whole list no longer shows is closed now, not when an application finds
  // out (delisted.mjs: board-and-number addresses only, the board just read,
  // at most 25 a board a run; the database moves only a row still new,
  // queued or for review). QUICK_DELISTED=false turns it off; report runs
  // count what they would close.
  const { goneFrom, DELISTED_REASON } = await import("./delisted.mjs");
  // A person's open postings from one system, read once a run and matched to each board here (6 Dec 2026: Lovable's
  // review of the outage counted 13,143 of these reads, one per board per person, each an "ilike *token*" the
  // database answers by going through every open posting; a run now reads each list once, a page at a time).
  const OPEN_BY_SOURCE = new Map();
  const openFrom = (person, ats) => {
    if (!OPEN_BY_SOURCE.has(person)) OPEN_BY_SOURCE.set(person, new Map());
    const mine = OPEN_BY_SOURCE.get(person);
    if (!mine.has(ats)) {
      mine.set(ats, (async () => {
        const all = [];
        for (let page = 0; page < 20; page++) {
          const rows = await person.db(`jobs?source=eq.${encodeURIComponent(ats)}&status=in.(new,queued,review)&select=id,url,apply_url&order=id.asc&limit=1000&offset=${page * 1000}`).catch(() => null);
          if (!Array.isArray(rows)) return page === 0 ? null : all;
          all.push(...rows);
          if (rows.length < 1000) break;
        }
        return all;
      })());
    }
    return mine.get(ats);
  };
  const onFull = process.env.QUICK_DELISTED === "false" ? null : async (c, postings) => {
    for (const person of people) {
      if (!person.boards.has(c.key)) continue;
      // Rows taken from this system's own lists (source), whatever name the employer was saved under; the
      // board's own name in the address is checked exactly by goneFrom. A posting met elsewhere (an
      // employer's page, a feed) may be one its board never listed, and is left alone.
      const token = String(c.token).replace(/[*%_]/g, "").toLowerCase();
      const rows = ((await openFrom(person, c.ats)) ?? []).filter((r) => String(r.url ?? "").toLowerCase().includes(token)).slice(0, 500);
      const gone = goneFrom({ ats: c.ats, token: c.token }, postings, rows);
      if (!gone.length) continue;
      if (!APPLY) { person.delisted += gone.length; continue; }
      const done = await person.db(`jobs?id=in.(${gone.join(",")})&status=in.(new,queued,review)&select=id`, { method: "PATCH", headers: { Prefer: "return=representation" }, body: JSON.stringify({ status: "skipped", skip_reason: DELISTED_REASON }) }).catch(() => null);
      person.delisted += done?.length ?? 0;
    }
  };
  const catching = people.some((person) => person.catchUp && person.catchUp.left.size > 0);
  const budgets = runBudget(catching);
  if (catching) console.log(`quick: someone is catching up: up to ${budgets.budget} request(s) this run, ${budgets.backBudget} of them for catching up`);
  const run = await sweepDue({
    employers, state, client, now: started, relevant, onFresh, onFull,
    budget: budgets.budget, parallel: 6, deadline: started + BUDGET_MS,
    backBudget: budgets.backBudget,
    // Hours at one relevant posting a week (cadence.mjs intervalFor): 2 as
    // first shipped; quick.yml sets 1.4 since 30 Nov, so an employer with a
    // relevant posting every week or two is read every two hours, not three
    // (Workday's wait was median 3.0 h, p90 4.0 h on 30 Nov).
    k: cadenceK(process.env.QUICK_CADENCE_K),
    catchUpFor: (key) => people.some((person) => person.catchUp?.left.has(key)),
  });
  // Beta acceptance: what each person catching up still has to be read for them, kept for the next run; and the
  // person's own progress row (runs, kind catch_up: boards read of the total, postings saved), which Home shows live.
  let stillCatching = 0;
  let leftBefore = 0;
  let leftAfter = 0;
  for (const person of people) {
    if (person.catchUp) { leftBefore += person.catchUp.before ?? 0; leftAfter += person.catchUp.left.size; }
    if (!person.catchUp || !state.people[person.tag]) continue;
    const left = [...person.catchUp.left];
    const total = Math.max(left.length, Number(state.people[person.tag].catch?.total ?? left.length));
    if (left.length) { state.people[person.tag].catch = { since: person.catchUp.since, left, total }; stillCatching++; }
    else delete state.people[person.tag].catch;
    console.log(`${person.label}: ${left.length ? `still catching up: ${left.length} board(s) to read for them next run` : "caught up: every board of theirs read back over the time they were away"}.`);
    if (APPLY) await catchUpRow(person.db, { left: left.length, total, since: person.catchUp.since, saved: person.saved, now: started }).catch(() => null);
  }
  const summary = {
    people: people.length, employers: employers.length, due: run.due, read: run.planned, deferred: run.deferred,
    requests: client.counts.requests, conditional: client.counts.conditional, not_modified: client.counts.notModified,
    limited: client.counts.limited, refused: client.counts.refused, errors: client.counts.errors, hosts_left: client.counts.tripped,
    max_per_host: client.counts.maxPerHost, kb: Math.round(client.counts.bytes / 1024),
    kept: people.reduce((a, p) => a + p.kept, 0), saved: people.reduce((a, p) => a + p.saved, 0), cold: coldStart,
  };
  console.log(`quick: ${JSON.stringify(summary)} in ${Math.round((Date.now() - started) / 1000)}s${APPLY ? "" : " (report only: nothing saved)"}`);
  console.log(`quick, by system: ${JSON.stringify(run.by)}`);
  // asr/disc: what the slow-down answers said, and how long a system that asked was waited for as a whole.
  console.log(`quick, slow-down answers: ${JSON.stringify(client.counts.limitedBy)}; a system waited for as a whole ${groupCoolMs ? `(up to ${groupCoolMs} ms a time)` : "(off)"}`);
  console.log(`quick, employers by interval: ${JSON.stringify(run.tiers)}`);
  for (const p of people) console.log(`  ${p.label}: kept ${p.kept}, saved ${p.saved}${p.backSaved ? ` (${p.backSaved} from boards new to the catalogue)` : ""}; no longer on their board, closed ${APPLY ? "" : "(would close) "}${p.delisted}`);
  // asr/disc: titles let in only under another spelling of a wanted title (titlesyn.mjs); place, age and the rest still judged them.
  console.log(`quick: titles wanted only under another spelling (abbreviation, acronym, synonym): ${(await import("./titlesyn.mjs")).SYNONYM_TALLY.kept}; set aside only by an exclusion's other spelling: ${(await import("./titlesyn.mjs")).SYNONYM_TALLY.excluded}`);
  return finish(state, dbFor(null), started, { ...summary, by: run.by, tiers: run.tiers, samples: run.samples, again: chainAgain({ apply: APPLY, stillCatching, deferred: run.deferred, leftBefore, leftAfter, chain: Number(process.env.QUICK_CHAIN || 0) }) });
}

async function finish(state, db, started, row) {
  const go = APPLY && handOn(state, row.saved ?? 0, started);
  if (process.env.QUICK_OUT) fs.writeFileSync(process.env.QUICK_OUT, `saved=${row.saved ?? 0}\nhandon=${go ? 1 : 0}\nagain=${row.again ? 1 : 0}\n`);
  if (APPLY) console.log(go ? "quick: what was saved is handed on to be measured and scored now." : `quick: ${state.h?.pending ?? 0} saved waiting to be scored with the next hand-on.`);
  // Only a run that saves keeps what it saw: a run that only counts must
  // not mark as seen what nobody saved.
  if (STATE_FILE && STATE_KEY && APPLY) {
    fs.writeFileSync(STATE_FILE, seal(state, STATE_KEY));
    console.log(`quick: state kept for the next run (${Math.round(fs.statSync(STATE_FILE).size / 1024)} KB, sealed).`);
  }
  if (!db || !APPLY) return;
  const ok = await db("discovery_sweeps", {
    method: "POST", headers: { Prefer: "return=minimal" },
    body: JSON.stringify({
      started_at: new Date(started).toISOString(), ms: Date.now() - started, people: row.people ?? 0, employers: row.employers ?? 0,
      due: row.due ?? 0, read: row.read ?? 0, deferred: row.deferred ?? 0, requests: row.requests ?? 0, conditional: row.conditional ?? 0,
      not_modified: row.not_modified ?? 0, limited: row.limited ?? 0, errors: row.errors ?? 0, saved: row.saved ?? 0, cold: !!row.cold,
      by_system: row.by ?? {}, tiers: row.tiers ?? {}, samples: row.samples ?? [],
    }),
  }).then(() => true, () => false);
  console.log(ok ? "quick: this run's counts recorded." : "quick: this run's counts not recorded (the table is not there yet, or refused).");
}

if (process.env.QUICK_IMPORT_ONLY !== "1") main().catch((e) => { console.error(`quick: not read (${String(e?.message ?? e).slice(0, 100)})`); process.exit(1); });
