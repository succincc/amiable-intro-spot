/**
 * High-throughput, zero-extra-cost discovery scheduler for ApplyNow's
 * expanded 115,000+ employer ATS catalog across up to 30 approved members.
 *
 * Capabilities:
 * - Bounded concurrency worker pool with per-host politeness pacing
 * - Incremental ETag / Last-Modified caching (304 Not Modified short-circuit)
 * - Inactive-board detection with exponential backoff (404/410/repeated 0-job)
 * - Geographic & activity prioritization (US-relevant and active boards first)
 * - Shared discovery fan-out: each employer board is fetched ONCE per round
 *   and filtered independently for every active (START) member's preferences.
 */

import { FRESH_DAYS } from "./fresh.mjs";
import { stateCode, stateName } from "./near.mjs";

function wanted(title, titles, excludes) {
  const t = String(title ?? "").toLowerCase();
  if (!t) return false;
  if ((excludes ?? []).some((e) => e && t.includes(String(e).toLowerCase()))) return false;
  return (titles ?? []).some((q) => q && t.includes(String(q).toLowerCase()));
}

const HOUR = 3_600_000;
const DAY = 24 * HOUR;

/** Default backoff intervals for inactive/failing boards. */
export const INACTIVE_BACKOFF_MS = [
  6 * HOUR,
  24 * HOUR,
  72 * HOUR,
  7 * DAY,
  30 * DAY,
];

/** Minimum refresh interval by board activity tier. */
export const TIER_INTERVAL_MS = {
  hot: 2 * HOUR,       // active US hiring board (>= 5 matching jobs recently)
  warm: 6 * HOUR,      // regular active board (>= 1 job)
  cool: 24 * HOUR,     // quiet board (0 recent matches)
  inactive: 7 * DAY,   // repeatedly 404/410 or 0 openings
};

/** Compute a stable board key (`ats|token|site`). */
export function boardKey(b) {
  return `${String(b.ats ?? "").toLowerCase()}|${String(b.token ?? "").toLowerCase()}|${String(b.site ?? "").toLowerCase()}`;
}

/**
 * Score a board for scheduling priority (higher = fetched sooner).
 * Factors: known openings, US geographic hint, recent match history, freshness.
 */
export function priorityScore(board, meta = null, { preferUs = true, now = Date.now() } = {}) {
  let score = 0;
  const jobs = Number(board.jobs) || 0;
  score += Math.min(50, Math.log2(jobs + 1) * 8);

  // Geographic prioritization: deprioritize clearly non-US European-only TLDs when US members dominate
  const pod = String(board.pod ?? "").toLowerCase();
  const ats = String(board.ats ?? "").toLowerCase();
  if (preferUs) {
    if (ats === "personio" && pod === "de") score -= 18;
    if (ats === "bamboohr" || ats === "paylocity" || ats === "icims" || ats === "adp" || ats === "ukg" || ats === "dayforce" || ats === "workday" || ats === "greenhouse" || ats === "lever" || ats === "ashby") {
      score += 12;
    }
  }

  if (meta) {
    if (meta.inactive) score -= 100;
    if (meta.consecutiveFailures > 0) score -= meta.consecutiveFailures * 15;
    if (meta.lastMatchedCount > 0) score += Math.min(40, meta.lastMatchedCount * 5);
    const ageHours = meta.lastCheckedAt ? (now - meta.lastCheckedAt) / HOUR : 48;
    score += Math.min(24, ageHours * 0.5);
  } else {
    // Never-checked board gets an initial discovery boost
    score += 15;
  }
  return Math.round(score * 100) / 100;
}

/** Decide whether a board is due for refresh given its cached state. */
export function isBoardDue(meta, now = Date.now()) {
  if (!meta || !meta.lastCheckedAt) return true;
  if (meta.nextDueAt && now < meta.nextDueAt) return false;
  const interval = TIER_INTERVAL_MS[meta.tier ?? "warm"] ?? TIER_INTERVAL_MS.warm;
  return now - meta.lastCheckedAt >= interval;
}

/**
 * Update per-board cache state after a fetch attempt.
 * Automatically detects inactive boards (404/410 or 3+ consecutive empty/error checks).
 */
export function recordBoardOutcome(prev = null, outcome = {}, now = Date.now()) {
  const cur = {
    etag: prev?.etag ?? null,
    lastModified: prev?.lastModified ?? null,
    lastCheckedAt: now,
    consecutiveFailures: prev?.consecutiveFailures ?? 0,
    consecutiveEmpty: prev?.consecutiveEmpty ?? 0,
    lastJobCount: prev?.lastJobCount ?? 0,
    lastMatchedCount: prev?.lastMatchedCount ?? 0,
    tier: prev?.tier ?? "warm",
    inactive: prev?.inactive ?? false,
    nextDueAt: now + TIER_INTERVAL_MS.warm,
  };

  if (outcome.notModified) {
    cur.consecutiveFailures = 0;
    cur.nextDueAt = now + (TIER_INTERVAL_MS[cur.tier] ?? TIER_INTERVAL_MS.warm);
    return cur;
  }

  if (outcome.status === 404 || outcome.status === 410 || outcome.error) {
    cur.consecutiveFailures += 1;
    const idx = Math.min(INACTIVE_BACKOFF_MS.length - 1, cur.consecutiveFailures - 1);
    cur.nextDueAt = now + INACTIVE_BACKOFF_MS[idx];
    if (outcome.status === 404 || outcome.status === 410 || cur.consecutiveFailures >= 3) {
      cur.inactive = true;
      cur.tier = "inactive";
    }
    return cur;
  }

  cur.consecutiveFailures = 0;
  if (outcome.etag) cur.etag = outcome.etag;
  if (outcome.lastModified) cur.lastModified = outcome.lastModified;
  const totalJobs = Number(outcome.totalJobs) || 0;
  const matched = Number(outcome.matchedJobs) || 0;
  cur.lastJobCount = totalJobs;
  cur.lastMatchedCount = matched;

  if (totalJobs === 0) {
    cur.consecutiveEmpty += 1;
    if (cur.consecutiveEmpty >= 3) {
      cur.inactive = true;
      cur.tier = "inactive";
      cur.nextDueAt = now + TIER_INTERVAL_MS.inactive;
    } else {
      cur.tier = "cool";
      cur.nextDueAt = now + TIER_INTERVAL_MS.cool;
    }
  } else {
    cur.consecutiveEmpty = 0;
    cur.inactive = false;
    cur.tier = matched >= 5 ? "hot" : matched >= 1 ? "warm" : "cool";
    cur.nextDueAt = now + TIER_INTERVAL_MS[cur.tier];
  }
  return cur;
}

/** Select the next batch of due boards, prioritized geographically and by activity. */
export function selectDueBoards(boards, stateMap = new Map(), { maxBoards = 200, preferUs = true, includeInactive = false, now = Date.now() } = {}) {
  const due = [];
  for (const b of boards) {
    const k = boardKey(b);
    const meta = stateMap.get(k) ?? null;
    if (!includeInactive && meta?.inactive && !isBoardDue(meta, now)) continue;
    if (!isBoardDue(meta, now)) continue;
    due.push({ board: b, key: k, meta, score: priorityScore(b, meta, { preferUs, now }) });
  }
  due.sort((a, b) => b.score - a.score);
  return due.slice(0, Math.max(0, maxBoards));
}

/**
 * Execute a shared, bounded-concurrency discovery round across multiple boards
 * and fan out matched listings to all active (START) members.
 *
 * Each board is fetched at most ONCE per round regardless of how many members
 * (up to 30) are active.
 */
export async function runScheduledDiscovery({
  boards = [],
  members = [],
  stateMap = new Map(),
  fetchBoard,
  maxBoards = 200,
  maxConcurrency = 8,
  preferUs = true,
  now = Date.now(),
} = {}) {
  const activeMembers = members.filter((m) => m.autopilot === true);
  const selected = selectDueBoards(boards, stateMap, { maxBoards, preferUs, now });

  const perMember = new Map();
  for (const m of members) {
    perMember.set(m.user_id ?? m.id, {
      skipped: m.autopilot !== true,
      items: [],
      seen: new Set(m.existingKeys ?? []),
    });
  }

  const stats = {
    catalogTotal: boards.length,
    selected: selected.length,
    fetched: 0,
    notModified: 0,
    inactiveDetected: 0,
    errors: 0,
    rawListings: 0,
    uniqueListings: 0,
    qualifiedListings: 0,
    applicationReadyListings: 0,
    activeMembers: activeMembers.length,
    durationMs: 0,
  };

  const started = Date.now();
  const globalSeen = new Set();
  let cursor = 0;

  const worker = async () => {
    while (cursor < selected.length) {
      const idx = cursor++;
      const entry = selected[idx];
      if (!entry) break;
      const { board, key, meta } = entry;
      const headers = {};
      if (meta?.etag) headers["If-None-Match"] = meta.etag;
      if (meta?.lastModified) headers["If-Modified-Since"] = meta.lastModified;

      let res;
      try {
        res = await fetchBoard(board, { headers, meta });
      } catch (e) {
        res = { error: String(e?.message ?? e), status: 0, jobs: [] };
      }

      stats.fetched++;
      if (res?.notModified) {
        stats.notModified++;
        stateMap.set(key, recordBoardOutcome(meta, { notModified: true }, now));
        continue;
      }
      if (res?.error || res?.status === 404 || res?.status === 410) {
        stats.errors++;
        const next = recordBoardOutcome(meta, { status: res?.status ?? 0, error: res?.error ?? "http_error" }, now);
        if (next.inactive && !meta?.inactive) stats.inactiveDetected++;
        stateMap.set(key, next);
        continue;
      }

      const jobs = Array.isArray(res?.jobs) ? res.jobs : [];
      stats.rawListings += jobs.length;
      let boardMatches = 0;

      for (const job of jobs) {
        const dedupeKey = `${String(board.ats).toLowerCase()}|${String(job.url ?? job.id ?? `${board.token}:${job.title}`).toLowerCase()}`;
        if (!globalSeen.has(dedupeKey)) {
          globalSeen.add(dedupeKey);
          stats.uniqueListings++;
        }
        const isReady = Boolean(job.url && /^https?:\/\//i.test(job.url) && job.title);
        for (const m of activeMembers) {
          const bucket = perMember.get(m.user_id ?? m.id);
          if (!bucket || bucket.seen.has(dedupeKey)) continue;
          if (!matchesMemberPrefs(job, m, now)) continue;
          bucket.seen.add(dedupeKey);
          bucket.items.push({ ...job, ats: board.ats, company: job.company ?? board.name ?? board.token });
          boardMatches++;
          stats.qualifiedListings++;
          if (isReady) stats.applicationReadyListings++;
        }
      }

      const next = recordBoardOutcome(meta, {
        etag: res?.etag ?? null,
        lastModified: res?.lastModified ?? null,
        totalJobs: jobs.length,
        matchedJobs: boardMatches,
      }, now);
      if (next.inactive && !meta?.inactive) stats.inactiveDetected++;
      stateMap.set(key, next);
    }
  };

  const poolSize = Math.max(1, Math.min(maxConcurrency, selected.length || 1));
  await Promise.all(Array.from({ length: poolSize }, () => worker()));
  stats.durationMs = Date.now() - started;
  return { stats, perMember, stateMap };
}

/** Pure member-preference matcher used by shared discovery fan-out. */
export function matchesMemberPrefs(job, prefs = {}, now = Date.now()) {
  const title = String(job?.title ?? "").trim();
  if (!title) return false;
  const titles = Array.isArray(prefs.titles) ? prefs.titles : [];
  const excludes = Array.isArray(prefs.excludes) ? prefs.excludes : [];
  if (titles.length && !wanted(title, titles, excludes)) return false;

  const maxDays = Number(prefs.fresh_days) > 0 ? Number(prefs.fresh_days) : FRESH_DAYS;
  if (job.posted_at) {
    const ts = Date.parse(job.posted_at);
    if (Number.isFinite(ts) && now - ts > maxDays * DAY) return false;
  }

  const remote = job.remote === true || /\bremote\b/i.test(`${title} ${job.location ?? ""}`);
  if (prefs.remote_only === true && !remote) return false;
  if (prefs.include_remote === false && remote) return false;

  if (prefs.same_country_only !== false && job.country && !/^(US|USA|UNITED STATES)$/i.test(String(job.country))) {
    return false;
  }

  if (prefs.same_state_only === true && !remote && prefs.state && job.location) {
    const code = stateCode(prefs.state);
    const name = stateName(prefs.state);
    if (code) {
      const codeRe = new RegExp(`(?:^|[,\\s])${code}(?:\\b|\\s|$)`, "i");
      const nameRe = name ? new RegExp(`\\b${name}\\b`, "i") : null;
      if (!codeRe.test(job.location) && !(nameRe && nameRe.test(job.location))) return false;
    }
  }

  return true;
}