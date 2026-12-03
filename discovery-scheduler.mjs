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
import { ATS_CAPABILITY_MATRIX } from "./activation.mjs";
import { normalizeEmployment, employmentVerdict } from "./employment.mjs";
import fs from "node:fs";
import path from "node:path";
import { boardUrl } from "./seedboards.mjs";
import crypto from "node:crypto";

let _boardsMod = null;
async function loadBoardsParsers() {
  if (_boardsMod) return _boardsMod;
  process.env.BOARDS_IMPORT_ONLY = "1";
  _boardsMod = await import("./boards.mjs");
  return _boardsMod;
}

function wanted(title, titles, excludes) {
  const t = String(title ?? "").toLowerCase();
  if (!t) return false;
  if ((excludes ?? []).some((e) => e && t.includes(String(e).toLowerCase()))) return false;
  return (titles ?? []).some((q) => q && t.includes(String(q).toLowerCase()));
}

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const MAX_STATE_AGE_MS = 60 * DAY;
const MAX_CACHED_JOBS_PER_BOARD = 100;
const WORKDAY_MAX_PAGES = 3;

/** Compact fingerprint of a member's search preferences so 304 boards still fan out to new/updated members. */
export function memberPrefHash(m) {
  const key = JSON.stringify({
    t: (m?.titles ?? []).slice().sort(),
    e: (m?.excludes ?? []).slice().sort(),
    r: Boolean(m?.remote_only),
    ir: m?.include_remote !== false,
    s: m?.state ?? null,
    ss: Boolean(m?.same_state_only),
    sc: m?.same_country_only !== false,
    et: Array.isArray(m?.employment_types) ? m.employment_types.slice().sort() : null,
    eu: m?.employment_unknown !== false,
    f: Number(m?.salary_floor) || 0,
    ec: Array.isArray(m?.exclude_companies) ? m.exclude_companies.slice().sort() : [],
    ng: Array.isArray(m?.no_go_patterns) ? m.no_go_patterns.slice().sort() : [],
  });
  return crypto.createHash("sha256").update(key).digest("hex").slice(0, 12);
}

/** Load persisted scheduler state + deferred per-member queue from disk. */
export function loadSchedulerBundle(filePath) {
  const stateMap = new Map();
  const deferred = new Map();
  if (!filePath) return { stateMap, deferred };
  try {
    if (!fs.existsSync(filePath)) return { stateMap, deferred };
    const raw = JSON.parse(fs.readFileSync(filePath, "utf8"));
    if (raw?.boards && typeof raw.boards === "object") {
      for (const [k, v] of Object.entries(raw.boards)) {
        if (k && v && typeof v === "object") stateMap.set(k, v);
      }
    }
    if (raw?.deferred && typeof raw.deferred === "object") {
      for (const [mid, list] of Object.entries(raw.deferred)) {
        if (mid && Array.isArray(list) && list.length) deferred.set(mid, list);
      }
    }
  } catch {
    // Start fresh on unreadable cache.
  }
  return { stateMap, deferred };
}

/** Load persisted per-board scheduler state (ETag, Last-Modified, tier, backoff) from disk. */
export function loadSchedulerState(filePath) {
  return loadSchedulerBundle(filePath).stateMap;
}

/** Atomically persist per-board scheduler state to disk, pruning entries untouched for 60+ days. */
export function saveSchedulerState(filePath, stateMap, now = Date.now(), deferred = null) {
  if (!filePath || !(stateMap instanceof Map)) return false;
  try {
    const dir = path.dirname(filePath);
    if (dir && dir !== ".") fs.mkdirSync(dir, { recursive: true });
    const boards = {};
    for (const [k, v] of stateMap.entries()) {
      if (!v || typeof v !== "object") continue;
      if (v.lastCheckedAt && now - v.lastCheckedAt > MAX_STATE_AGE_MS) continue;
      boards[k] = v;
    }
    const deferredObj = {};
    if (deferred instanceof Map) {
      for (const [mid, list] of deferred.entries()) {
        if (Array.isArray(list) && list.length) deferredObj[mid] = list.slice(0, 300);
      }
    }
    const tmp = `${filePath}.tmp.${process.pid}`;
    fs.writeFileSync(tmp, JSON.stringify({ v: 2, savedAt: new Date(now).toISOString(), boards, deferred: deferredObj }), "utf8");
    fs.renameSync(tmp, filePath);
    return true;
  } catch {
    return false;
  }
}

/** Durable acknowledgment: mark boards as delivered for a member ONLY after queue ingestion succeeds. */
export function acknowledgeDelivered(stateMap, memberId, entries = []) {
  if (!(stateMap instanceof Map) || !memberId) return 0;
  let count = 0;
  for (const { boardKey: bk, prefHash } of entries) {
    const meta = stateMap.get(bk);
    if (!meta) continue;
    meta.deliveredPrefs = { ...(meta.deliveredPrefs ?? {}), [memberId]: prefHash };
    count++;
  }
  return count;
}

/**
 * Fetch and parse one employer ATS board across all supported ATS platforms
 * with conditional ETag / Last-Modified headers (304 short-circuit).
 */
export async function fetchAtsBoard(board, { headers = {}, fetchImpl = fetch, timeoutMs = 12_000 } = {}) {
  const ats = String(board?.ats ?? "").toLowerCase();
  const token = String(board?.token ?? "").trim();
  if (!ats || !token) return { status: 0, error: "invalid_board", jobs: [] };

  const reqHeaders = { Accept: "application/json, text/xml, text/html;q=0.8", "User-Agent": "ApplyNow", ...headers };
  let url = null;
  let mode = "json";
  let host = "";

  switch (ats) {
    case "workday": {
      const pod = String(board.pod ?? "wd1").trim();
      const site = String(board.site ?? "").trim();
      if (!site) return { status: 0, error: "workday_missing_site", jobs: [] };
      url = `https://${encodeURIComponent(token)}.${encodeURIComponent(pod)}.myworkdayjobs.com/wday/cxs/${encodeURIComponent(token)}/${encodeURIComponent(site)}/jobs`;
      try {
        const baseHost = `https://${token}.${pod}.myworkdayjobs.com/${site}`;
        const jobs = [];
        let etag = null;
        let lastModified = null;
        let total = Infinity;
        for (let page = 0; page < WORKDAY_MAX_PAGES; page++) {
          const res = await fetchImpl(url, {
            method: "POST",
            headers: { "Content-Type": "application/json", Accept: "application/json", "User-Agent": "ApplyNow", ...(page === 0 ? headers : {}) },
            body: JSON.stringify({ appliedFacets: {}, limit: 20, offset: page * 20, searchText: "" }),
            signal: AbortSignal.timeout(timeoutMs),
          });
          if (page === 0) {
            etag = res.headers?.get?.("etag") ?? null;
            lastModified = res.headers?.get?.("last-modified") ?? null;
            if (res.status === 304) return { notModified: true, status: 304, etag, lastModified, jobs: [] };
          }
          if (res.status === 429) {
            return { status: 429, error: "http_429", etag, lastModified, jobs };
          }
          if (!res.ok) {
            if (page === 0) return { status: res.status, error: `http_${res.status}`, etag, lastModified, jobs: [] };
            break;
          }
          const raw = await res.json().catch(() => null);
          const list = Array.isArray(raw?.jobPostings) ? raw.jobPostings : [];
          total = Number(raw?.total ?? total);
          for (const p of list) {
            const extPath = String(p.externalPath ?? "");
            const jobUrl = extPath.startsWith("http") ? extPath : `${baseHost}${extPath.startsWith("/") ? extPath : `/${extPath}`}`;
            if (!p.title || !jobUrl) continue;
            jobs.push({
              id: String(p.bulletFields?.[0] ?? extPath),
              title: String(p.title ?? "").trim(),
              location: String(p.locationsText ?? "").trim(),
              url: jobUrl,
              apply_url: jobUrl,
              posted_at: null,
              remote: /\bremote\b/i.test(`${p.title ?? ""} ${p.locationsText ?? ""}`),
            });
          }
          if (list.length < 20 || (page + 1) * 20 >= total) break;
        }
        return { status: 200, etag, lastModified, jobs };
      } catch (e) {
        return { status: 0, error: String(e?.message ?? e).slice(0, 80), jobs: [] };
      }
    }
    case "greenhouse":
      url = `https://boards-api.greenhouse.io/v1/boards/${encodeURIComponent(token)}/jobs`;
      break;
    case "lever":
      url = `https://api.lever.co/v0/postings/${encodeURIComponent(token)}?mode=json`;
      break;
    case "ashby":
      url = `https://api.ashbyhq.com/posting-api/job-board/${encodeURIComponent(token)}`;
      break;
    case "smartrecruiters":
      url = `https://api.smartrecruiters.com/v1/companies/${encodeURIComponent(token)}/postings?limit=100`;
      break;
    case "workable":
      url = `https://apply.workable.com/api/v1/widget/accounts/${encodeURIComponent(token)}`;
      break;
    case "bamboohr":
      host = `${token}.bamboohr.com`;
      url = `https://${host}/careers/list`;
      break;
    case "breezy":
      host = `${token}.breezy.hr`;
      url = `https://${host}/json`;
      break;
    case "personio":
      host = `${token}.jobs.personio.${board.pod || "com"}`;
      url = `https://${host}/xml`;
      mode = "text";
      break;
    case "rippling":
      url = `https://api.rippling.com/platform/api/ats/v1/board/${encodeURIComponent(token)}/jobs`;
      break;
    case "recruitee":
      url = `https://${token}.recruitee.com/api/offers/`;
      break;
    case "pinpoint":
      url = `https://${token}.pinpointhq.com/postings.json`;
      break;
    case "teamtailor":
      url = `https://${token}.teamtailor.com/jobs.rss`;
      mode = "text";
      break;
    case "jazzhr":
      host = `${token}.applytojob.com`;
      url = `https://${host}/apply`;
      mode = "text";
      break;
    case "jobvite":
      url = `https://jobs.jobvite.com/${encodeURIComponent(token)}`;
      mode = "text";
      break;
    case "paylocity":
      url = `https://recruiting.paylocity.com/Recruiting/Jobs/All/${encodeURIComponent(token)}`;
      mode = "text";
      break;
    case "eightfold":
      host = `${token}.eightfold.ai`;
      url = `https://${host}/api/apply/v2/jobs?domain=${encodeURIComponent(token)}&start=0&num=50`;
      break;
    default:
      url = boardUrl(board);
      mode = "text";
      try { host = url ? new URL(url).hostname : ""; } catch { host = ""; }
      break;
  }

  if (!url) return { status: 0, error: "no_url", jobs: [] };
  try {
    const res = await fetchImpl(url, { headers: reqHeaders, signal: AbortSignal.timeout(timeoutMs) });
    const etag = res.headers?.get?.("etag") ?? null;
    const lastModified = res.headers?.get?.("last-modified") ?? null;
    if (res.status === 304) return { notModified: true, status: 304, etag, lastModified, jobs: [] };
    if (!res.ok) return { status: res.status, error: `http_${res.status}`, etag, lastModified, jobs: [] };
    const raw = mode === "json" ? await res.json().catch(() => null) : await res.text().catch(() => "");
    const B = ["greenhouse", "lever", "ashby", "smartrecruiters", "workable"].includes(ats)
      ? null
      : await loadBoardsParsers();
    let jobs = [];
    switch (ats) {
      case "greenhouse":
        jobs = (Array.isArray(raw?.jobs) ? raw.jobs : []).map((j) => ({ id: String(j.id ?? ""), title: j.title ?? "", location: j.location?.name ?? "", url: j.absolute_url ?? "", apply_url: j.absolute_url ?? "", description: typeof j.content === "string" ? j.content.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim().slice(0, 4000) : "", posted_at: j.updated_at ?? j.first_published ?? null }));
        break;
      case "lever":
        jobs = (Array.isArray(raw) ? raw : []).map((j) => ({ id: String(j.id ?? ""), title: j.text ?? "", location: j.categories?.location ?? "", url: j.hostedUrl ?? "", apply_url: j.applyUrl ?? j.hostedUrl ?? "", description: String(j.descriptionPlain ?? "").slice(0, 4000), employment_type: j.categories?.commitment ?? null, posted_at: j.createdAt ? new Date(j.createdAt).toISOString() : null }));
        break;
      case "ashby":
        jobs = (Array.isArray(raw?.jobs) ? raw.jobs : []).map((j) => ({ id: String(j.id ?? ""), title: j.title ?? "", location: j.location ?? "", url: j.jobUrl ?? "", apply_url: j.applyUrl ?? j.jobUrl ?? "", description: String(j.descriptionPlain ?? "").slice(0, 4000), employment_type: j.employmentType ?? null, remote: j.isRemote === true, posted_at: j.publishedAt ?? null }));
        break;
      case "smartrecruiters":
        jobs = (Array.isArray(raw?.content) ? raw.content : []).map((j) => ({ id: String(j.id ?? ""), title: j.name ?? "", location: [j.location?.city, j.location?.region, j.location?.country].filter(Boolean).join(", "), url: j.ref ?? `https://jobs.smartrecruiters.com/${token}/${j.id}`, apply_url: j.ref ?? `https://jobs.smartrecruiters.com/${token}/${j.id}`, employment_type: j.typeOfEmployment?.label ?? null, posted_at: j.releasedDate ?? null }));
        break;
      case "workable":
        jobs = (Array.isArray(raw?.jobs) ? raw.jobs : []).map((j) => ({ id: String(j.shortcode ?? ""), title: j.title ?? "", location: [j.city, j.state, j.country].filter(Boolean).join(", "), url: j.url ?? "", apply_url: j.application_url ?? j.url ?? "", employment_type: j.employment_type ?? null, remote: j.telecommuting === true, posted_at: j.published_on ?? null }));
        break;
      case "bamboohr": jobs = B.readBamboo(raw, host); break;
      case "breezy": jobs = B.readBreezy(raw, host); break;
      case "personio": jobs = B.readPersonio(raw, host); break;
      case "rippling": jobs = B.readRippling(raw, token); break;
      case "recruitee": jobs = B.readRecruitee(raw); break;
      case "pinpoint": jobs = B.readPinpoint(raw); break;
      case "teamtailor": jobs = B.readTeamtailor(raw); break;
      case "jazzhr": jobs = B.readJazz(raw, host); break;
      case "jobvite": jobs = B.readJobvite(raw, token); break;
      case "paylocity": jobs = B.readPaylocity(raw); break;
      case "icims": jobs = B.readIcims(raw, host); break;
      case "adp": jobs = B.readAdp(raw, token, board.site || "19000101_000001"); break;
      case "ukg": jobs = B.readUkg(raw, host, board.site || ""); break;
      case "dayforce": jobs = B.readDayforce(raw, host); break;
      case "taleo": jobs = B.readTaleo(raw, host); break;
      case "avature": jobs = B.readAvature(raw, host); break;
      case "brassring": jobs = B.readBrassRing(raw); break;
      case "cornerstone": jobs = B.readCornerstone(raw, host); break;
      case "eightfold": jobs = B.readEightfold(raw, host); break;
      default: jobs = []; break;
    }
    return { status: res.status, etag, lastModified, jobs };
  } catch (e) {
    return { status: 0, error: String(e?.message ?? e).slice(0, 80), jobs: [] };
  }
}

/**
 * Unify and deduplicate opportunities across all five ApplyNow discovery channels:
 *   1. cold_catalog (3.42M-employer cold tier shortlist / activated sites)
 *   2. ats_catalog  (115,437-board ATS catalog via scheduler)
 *   3. freehire     (FreeHire public employer-direct ATS search)
 *   4. employer_direct (existing direct careers / company_candidates discovery)
 *   5. external_feeds  (supported public feeds & ZipRecruiter)
 *
 * Deduplicates by canonical URL and normalized (company, title, location) key,
 * prioritizing application-ready direct ATS listings and fresher postings.
 */
export function unifyDiscoverySources({
  coldCatalog = [],
  atsCatalog = [],
  freehire = [],
  employerDirect = [],
  externalFeeds = [],
  existingKeys = [],
} = {}) {
  const channels = [
    ["ats_catalog", atsCatalog, 5],
    ["employer_direct", employerDirect, 4],
    ["freehire", freehire, 3],
    ["external_feeds", externalFeeds, 2],
    ["cold_catalog", coldCatalog, 1],
  ];
  const seenUrl = new Set();
  const seenTuple = new Set(existingKeys);
  const items = [];
  const byChannel = {};
  let duplicatesDropped = 0;

  for (const [channel, list, rank] of channels) {
    let kept = 0;
    for (const raw of list ?? []) {
      if (!raw || typeof raw !== "object") continue;
      const company = String(raw.company ?? raw.name ?? "").trim();
      const title = String(raw.title ?? "").trim();
      const url = String(raw.apply_url ?? raw.url ?? raw.careers_url ?? "").trim();
      const normUrl = url ? url.replace(/#.*$/, "").replace(/\/+$/, "").toLowerCase() : "";
      const normCo = company.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
      const normTitle = title.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
      const normLoc = String(raw.location ?? "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
      const tupleKey = normTitle ? `${normCo}|${normTitle}|${normLoc}` : normCo ? `employer|${normCo}` : normUrl;
      if (!tupleKey) continue;

      if ((normUrl && seenUrl.has(normUrl)) || seenTuple.has(tupleKey)) {
        duplicatesDropped++;
        continue;
      }
      if (normUrl) seenUrl.add(normUrl);
      seenTuple.add(tupleKey);
      kept++;
      items.push({
        ...raw,
        channel,
        channelRank: rank,
        dedupeKey: tupleKey,
        hasCanonicalUrl: Boolean(normUrl && /^https?:\/\//.test(normUrl)),
        routeResolved: Boolean(normUrl && /^https?:\/\//.test(normUrl) && title),
        directAtsSupported: Boolean(raw.ats && ATS_CAPABILITY_MATRIX[String(raw.ats).toLowerCase()]?.applyAdapter),
        formVerified: false, // never claim form accessibility without an actual form verification pass
      });
    }
    byChannel[channel] = kept;
  }

  items.sort((a, b) =>
    Number(b.directAtsSupported) - Number(a.directAtsSupported) ||
    Number(b.routeResolved) - Number(a.routeResolved) ||
    b.channelRank - a.channelRank ||
    (Date.parse(b.posted_at ?? "") || 0) - (Date.parse(a.posted_at ?? "") || 0),
  );
  return { items, byChannel, duplicatesDropped, totalUnique: items.length };
}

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
    cachedJobs: Array.isArray(prev?.cachedJobs) ? prev.cachedJobs : [],
    cachedTruncated: Boolean(prev?.cachedTruncated),
    deliveredPrefs: prev?.deliveredPrefs && typeof prev.deliveredPrefs === "object" ? { ...prev.deliveredPrefs } : {},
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
  if (Array.isArray(outcome.cachedJobs)) cur.cachedJobs = outcome.cachedJobs.slice(0, MAX_CACHED_JOBS_PER_BOARD);
  if (typeof outcome.cachedTruncated === "boolean") cur.cachedTruncated = outcome.cachedTruncated;
  if (outcome.deliveredPrefs) cur.deliveredPrefs = outcome.deliveredPrefs;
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
  const pendingDeliveries = new Map();
  for (const m of members) {
    const mid = m.user_id ?? m.id;
    perMember.set(mid, {
      skipped: m.autopilot !== true,
      items: [],
      seen: new Set(m.existingKeys ?? []),
    });
    pendingDeliveries.set(mid, []);
  }

  const stats = {
    catalogTotal: boards.length,
    selected: selected.length,
    fetched: 0,
    notModified: 0,
    notModifiedReplayed: 0,
    inactiveDetected: 0,
    errors: 0,
    rawListings: 0,
    uniqueListings: 0,
    qualifiedListings: 0,
    routeResolvedListings: 0,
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
      // If the cached snapshot was truncated and an active member hasn't seen this board yet,
      // force an unconditional refetch so newly onboarded / updated members never miss overflow jobs.
      const needsFullRefetch = Boolean(
        meta?.cachedTruncated &&
        activeMembers.some((m) => (meta?.deliveredPrefs ?? {})[m.user_id ?? m.id] !== memberPrefHash(m)),
      );
      if (!needsFullRefetch) {
        if (meta?.etag) headers["If-None-Match"] = meta.etag;
        if (meta?.lastModified) headers["If-Modified-Since"] = meta.lastModified;
      }

      let res;
      try {
        res = await fetchBoard(board, { headers, meta });
      } catch (e) {
        res = { error: String(e?.message ?? e), status: 0, jobs: [] };
      }

      stats.fetched++;
      if (res?.notModified) {
        stats.notModified++;
        const delivered = { ...(meta?.deliveredPrefs ?? {}) };
        const cached = Array.isArray(meta?.cachedJobs) ? meta.cachedJobs : [];
        // Fan out cached open postings to newly onboarded or preference-updated active members
        // without marking delivered until downstream ingestion acknowledges (acknowledgeDelivered).
        if (cached.length) {
          for (const m of activeMembers) {
            const mid = m.user_id ?? m.id;
            const ph = memberPrefHash(m);
            if (delivered[mid] === ph) continue;
            const bucket = perMember.get(mid);
            if (!bucket) continue;
            for (const job of cached) {
              const dedupeKey = `${String(board.ats).toLowerCase()}|${String(job.url ?? job.id ?? `${board.token}:${job.title}`).toLowerCase()}`;
              if (bucket.seen.has(dedupeKey)) continue;
              if (!matchesMemberPrefs(job, m, now)) continue;
              bucket.seen.add(dedupeKey);
              bucket.items.push({ ...job, ats: board.ats, company: job.company ?? board.name ?? board.token, source: `catalog:${board.ats}` });
              stats.qualifiedListings++;
              stats.notModifiedReplayed++;
              if (job.url && /^https?:\/\//i.test(job.url) && job.title) stats.routeResolvedListings++;
            }
            pendingDeliveries.get(mid)?.push({ boardKey: key, prefHash: ph });
          }
        }
        const next304 = recordBoardOutcome(meta, { notModified: true }, now);
        next304.deliveredPrefs = delivered;
        stateMap.set(key, next304);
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
          bucket.items.push({ ...job, ats: board.ats, company: job.company ?? board.name ?? board.token, source: `catalog:${board.ats}` });
          boardMatches++;
          stats.qualifiedListings++;
          if (isReady) stats.routeResolvedListings++;
        }
      }

      for (const m of activeMembers) {
        const mid = m.user_id ?? m.id;
        pendingDeliveries.get(mid)?.push({ boardKey: key, prefHash: memberPrefHash(m) });
      }
      const compactJobs = jobs.slice(0, MAX_CACHED_JOBS_PER_BOARD).map((j) => ({
        id: j.id ?? null,
        title: j.title ?? "",
        location: j.location ?? "",
        url: j.url ?? "",
        apply_url: j.apply_url ?? j.url ?? "",
        description: String(j.description ?? "").slice(0, 1200),
        posted_at: j.posted_at ?? null,
        remote: Boolean(j.remote),
        employment_type: j.employment_type ?? null,
        salary_text: j.salary_text ?? null,
        salary_min: j.salary_min ?? null,
        salary_max: j.salary_max ?? null,
        country: j.country ?? null,
      }));
      const next = recordBoardOutcome(meta, {
        etag: res?.etag ?? null,
        lastModified: res?.lastModified ?? null,
        totalJobs: jobs.length,
        matchedJobs: boardMatches,
        cachedJobs: compactJobs,
        cachedTruncated: jobs.length > MAX_CACHED_JOBS_PER_BOARD,
      }, now);
      if (next.inactive && !meta?.inactive) stats.inactiveDetected++;
      stateMap.set(key, next);
    }
  };

  const poolSize = Math.max(1, Math.min(maxConcurrency, selected.length || 1));
  await Promise.all(Array.from({ length: poolSize }, () => worker()));
  stats.durationMs = Date.now() - started;
  return { stats, perMember, stateMap, pendingDeliveries };
}

/** Pure member-preference matcher used by shared discovery fan-out. */
export function matchesMemberPrefs(job, prefs = {}, now = Date.now()) {
  const title = String(job?.title ?? "").trim();
  if (!title) return false;
  const titles = Array.isArray(prefs.titles) ? prefs.titles : [];
  const excludes = Array.isArray(prefs.excludes) ? prefs.excludes : [];
  if (titles.length && !wanted(title, titles, excludes)) return false;

  const coLower = String(job?.company ?? "").toLowerCase();
  if (coLower && Array.isArray(prefs.exclude_companies) && prefs.exclude_companies.some((c) => c && coLower.includes(String(c).toLowerCase()))) {
    return false;
  }
  if (Array.isArray(prefs.no_go_patterns) && prefs.no_go_patterns.length) {
    const hay = `${title} ${job?.description ?? ""}`.toLowerCase();
    if (prefs.no_go_patterns.some((p) => p && hay.includes(String(p).toLowerCase()))) return false;
  }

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

  if (Array.isArray(prefs.employment_types) && prefs.employment_types.length > 0) {
    const detected = normalizeEmployment([job.employment_type, title].filter(Boolean).join(" "));
    const verdict = employmentVerdict(detected, prefs.employment_types, prefs.employment_unknown !== false);
    if (!verdict.keep) return false;
  }

  const floor = Number(prefs.salary_floor) || 0;
  if (floor > 0) {
    const ceiling = job.salary_max ?? job.salary_min ?? null;
    if (typeof ceiling === "number" && ceiling > 0 && ceiling < floor) return false;
  }

  return true;
}