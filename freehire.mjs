/**
 * FreeHire public search adapter (strelov1/freehire, MIT license).
 *
 * Calls FreeHire's public, unauthenticated search endpoint
 * (https://freehire.me/api/v1/jobs/search, 300 req/min rate limit, $0 cost)
 * to discover fresh employer-direct ATS listings across 168+ ATS platforms.
 *
 * Policy & safety:
 * - Never signs in to or applies on LinkedIn, Indeed, ZipRecruiter, Monster,
 *   or Glassdoor. Postings whose source is a restricted job board are either
 *   resolved to a direct employer ATS URL or excluded from direct application.
 * - Honors START/STOP (`autopilotOn`), member-specific preferences (titles,
 *   exclusions, country/state/remote, freshness, employment type, salary floor),
 *   and cross-source deduplication.
 * - Shares identical query results across all 30 approved members via a
 *   per-round query cache so FreeHire is called once per unique search key.
 */

import { FRESH_DAYS } from "./fresh.mjs";
import { normalizeEmployment, employmentVerdict } from "./employment.mjs";
import { stateCode, stateName } from "./near.mjs";

function wanted(title, titles, excludes) {
  const t = String(title ?? "").toLowerCase();
  if (!t) return false;
  if ((excludes ?? []).some((e) => e && t.includes(String(e).toLowerCase()))) return false;
  return (titles ?? []).some((q) => q && t.includes(String(q).toLowerCase()));
}

export const FREEHIRE_API = "https://freehire.me/api/v1/jobs/search";
export const DEFAULT_TIMEOUT_MS = 15_000;

/** Restricted major job boards that ApplyNow never submits on directly. */
export const RESTRICTED_BOARD_SOURCES = new Set([
  "linkedin", "indeed", "ziprecruiter", "monster", "glassdoor",
]);

/** Known employer-direct ATS sources indexed by FreeHire. */
export const DIRECT_ATS_SOURCES = new Set([
  "greenhouse", "lever", "ashby", "workday", "smartrecruiters", "workable",
  "bamboohr", "paylocity", "icims", "adp", "ukg", "dayforce", "taleo",
  "avature", "brassring", "cornerstone", "rippling", "breezy", "personio",
  "jazzhr", "jobvite", "recruitee", "pinpoint", "teamtailor", "eightfold",
  "successfactors", "oracle", "paycom", "phenom", "gem", "fountain",
  "comeet", "clearcompany", "hireology", "isolved", "careerplug",
]);

const RESTRICTED_HOST_RE = /(?:^|\.)(linkedin|indeed|ziprecruiter|monster|glassdoor)\./i;

/** True when a URL points to a restricted job board rather than an employer ATS. */
export function isRestrictedBoardUrl(url) {
  if (!url) return false;
  try {
    return RESTRICTED_HOST_RE.test(new URL(url).hostname);
  } catch {
    return false;
  }
}

/** Resolve a FreeHire redirect link (`/api/v1/go/...`) to the employer's direct URL without downloading HTML. */
export async function resolveDirectUrl(applyUrl, { fetchImpl = fetch, timeoutMs = 8000 } = {}) {
  const raw = String(applyUrl ?? "").trim();
  if (!raw || !/^https?:\/\//i.test(raw)) return null;
  if (!/freehire\.me\/api\/v1\/go\//i.test(raw)) {
    return isRestrictedBoardUrl(raw) ? null : raw;
  }
  try {
    const res = await fetchImpl(raw, {
      method: "HEAD",
      redirect: "manual",
      headers: { "User-Agent": "ApplyNow" },
      signal: AbortSignal.timeout(timeoutMs),
    });
    const loc = res.headers?.get?.("location");
    if (loc && /^https?:\/\//i.test(loc) && !isRestrictedBoardUrl(loc)) {
      return loc;
    }
    return null;
  } catch {
    return null;
  }
}

/** Build a normalized deduplication key for a FreeHire listing. */
export function freehireDedupeKey(item) {
  const title = String(item?.title ?? "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
  const company = String(item?.company ?? "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
  const loc = String(item?.location ?? "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
  return `fh|${company}|${title}|${loc}`;
}

/** Normalize one FreeHire API job record into ApplyNow's standard listing shape. */
export function normalizeFreehireJob(raw) {
  if (!raw || typeof raw !== "object") return null;
  const title = String(raw.title ?? "").trim();
  const company = String(raw.company ?? "").trim();
  if (!title || !company) return null;
  const source = String(raw.source ?? "freehire").toLowerCase().trim();
  const location = String(raw.location ?? "").trim() || null;
  const remote = raw.remote === true || String(raw.work_mode ?? "").toLowerCase() === "remote" || /\bremote\b/i.test(`${title} ${location ?? ""}`);
  const countries = Array.isArray(raw.countries) ? raw.countries.map((c) => String(c).toLowerCase()) : [];
  const directUrl = raw.url && /^https?:\/\//i.test(raw.url) && !isRestrictedBoardUrl(raw.url) ? raw.url : null;
  const applyUrl = directUrl ?? (raw.apply_url && /^https?:\/\//i.test(raw.apply_url) ? raw.apply_url : null);
  return {
    id: raw.public_slug ?? raw.external_id ?? null,
    source,
    ats: DIRECT_ATS_SOURCES.has(source) ? source : "direct",
    direct_ats: DIRECT_ATS_SOURCES.has(source),
    restricted_board: RESTRICTED_BOARD_SOURCES.has(source) || isRestrictedBoardUrl(applyUrl),
    title,
    company,
    location,
    countries,
    remote,
    work_mode: raw.work_mode ?? (remote ? "remote" : null),
    employment_type: Array.isArray(raw.engagement) && raw.engagement.length ? String(raw.engagement[0]) : null,
    salary_min: Number.isFinite(Number(raw.salary_min)) ? Number(raw.salary_min) : null,
    salary_max: Number.isFinite(Number(raw.salary_max)) ? Number(raw.salary_max) : null,
    posted_at: raw.posted_at ?? raw.created_at ?? null,
    url: directUrl,
    apply_url: applyUrl,
    description: typeof raw.description === "string" ? raw.description.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim().slice(0, 4000) : "",
  };
}

/** Filter a normalized FreeHire listing against one member's independent preferences. */
export function filterFreehireListing(item, prefs = {}, { seenKeys = null, now = Date.now(), directAtsOnly = true } = {}) {
  if (!item?.title || !item?.company) return { keep: false, reason: "incomplete" };
  if (directAtsOnly && (item.restricted_board || !item.direct_ats)) {
    return { keep: false, reason: item.restricted_board ? "restricted_board" : "non_ats_source" };
  }
  const dedupeKey = freehireDedupeKey(item);
  if (seenKeys?.has(dedupeKey)) return { keep: false, reason: "duplicate", dedupeKey };

  // 1. Freshness window
  const maxDays = Number(prefs.fresh_days) > 0 ? Number(prefs.fresh_days) : FRESH_DAYS;
  if (item.posted_at) {
    const ts = Date.parse(item.posted_at);
    if (Number.isFinite(ts) && now - ts > maxDays * 86_400_000) {
      return { keep: false, reason: "stale", dedupeKey };
    }
  }

  // 2. Title & exclusions
  const titles = Array.isArray(prefs.titles) ? prefs.titles : [];
  const excludes = Array.isArray(prefs.excludes) ? prefs.excludes : [];
  if (titles.length && !wanted(item.title, titles, excludes)) {
    return { keep: false, reason: "title", dedupeKey };
  }

  // 3. Location / country / remote / state
  const loc = String(item.location ?? "");
  if (prefs.remote_only === true && !item.remote) {
    return { keep: false, reason: "not_remote", dedupeKey };
  }
  if (prefs.include_remote === false && item.remote) {
    return { keep: false, reason: "remote_excluded", dedupeKey };
  }
  if (prefs.same_country_only !== false && item.countries.length > 0 && !item.countries.includes("us")) {
    return { keep: false, reason: "country", dedupeKey };
  }
  if (prefs.same_state_only === true && !item.remote && prefs.state) {
    const code = stateCode(prefs.state);
    const name = stateName(prefs.state);
    if (code && loc) {
      const codeRe = new RegExp(`(?:^|[,\\s])${code}(?:\\b|\\s|$)`, "i");
      const nameRe = name ? new RegExp(`\\b${name}\\b`, "i") : null;
      if (!codeRe.test(loc) && !(nameRe && nameRe.test(loc))) {
        return { keep: false, reason: "state", dedupeKey };
      }
    }
  }

  // 4. Employment type
  if (Array.isArray(prefs.employment_types) && prefs.employment_types.length > 0) {
    const detected = normalizeEmployment([item.employment_type, item.title].filter(Boolean).join(" "));
    const verdict = employmentVerdict(detected, prefs.employment_types, prefs.employment_unknown !== false);
    if (!verdict.keep) return { keep: false, reason: "employment_type", dedupeKey };
  }

  // 5. Salary floor
  const floor = Number(prefs.salary_floor) || 0;
  if (floor > 0) {
    const ceiling = item.salary_max ?? item.salary_min ?? null;
    if (typeof ceiling === "number" && ceiling > 0 && ceiling < floor) {
      return { keep: false, reason: "salary", dedupeKey };
    }
  }

  seenKeys?.add(dedupeKey);
  return { keep: true, reason: null, dedupeKey };
}

/**
 * Execute one FreeHire search query (with optional shared cache across members).
 * Never throws; returns `{ ok, status, total, items, rateRemaining, cached }`.
 */
export async function searchFreehire({
  query,
  countries = "us",
  limit = 50,
  offset = 0,
  fetchImpl = fetch,
  cache = null,
  timeoutMs = DEFAULT_TIMEOUT_MS,
} = {}) {
  const q = String(query ?? "").trim();
  if (!q) return { ok: false, status: 0, total: 0, items: [], rateRemaining: null, cached: false };
  const key = `${q.toLowerCase()}|${countries}|${limit}|${offset}`;
  if (cache?.has(key)) {
    return { ...cache.get(key), cached: true };
  }
  const u = new URL(FREEHIRE_API);
  u.searchParams.set("q", q);
  if (countries) u.searchParams.set("countries", countries);
  u.searchParams.set("sort", "posted_at");
  u.searchParams.set("order", "desc");
  u.searchParams.set("limit", String(Math.max(1, Math.min(100, Number(limit) || 50))));
  if (offset > 0) u.searchParams.set("offset", String(offset));

  try {
    const res = await fetchImpl(u.toString(), {
      headers: { Accept: "application/json", "User-Agent": "ApplyNow" },
      signal: AbortSignal.timeout(timeoutMs),
    });
    const rateRemaining = Number(res.headers?.get?.("x-ratelimit-remaining"));
    if (!res.ok) {
      return {
        ok: false,
        status: res.status,
        total: 0,
        items: [],
        rateRemaining: Number.isFinite(rateRemaining) ? rateRemaining : null,
        cached: false,
      };
    }
    const json = await res.json().catch(() => ({}));
    const items = (Array.isArray(json?.data) ? json.data : []).map(normalizeFreehireJob).filter(Boolean);
    const result = {
      ok: true,
      status: res.status,
      total: Number(json?.meta?.total) || items.length,
      items,
      rateRemaining: Number.isFinite(rateRemaining) ? rateRemaining : null,
      cached: false,
    };
    cache?.set(key, result);
    return result;
  } catch {
    return { ok: false, status: 0, total: 0, items: [], rateRemaining: null, cached: false };
  }
}

/**
 * Shared multi-member FreeHire discovery round (up to 30 members).
 * Fetches each unique title query once and fans results out per member,
 * respecting each member's START/STOP autopilot state and independent filters.
 */
export async function runSharedFreehireDiscovery({
  members = [],
  fetchImpl = fetch,
  limitPerQuery = 50,
  directAtsOnly = true,
  now = Date.now(),
} = {}) {
  const cache = new Map();
  const perMember = new Map();
  let networkCalls = 0;
  let cacheHits = 0;
  let rateLimited = false;

  for (const m of members) {
    const id = m.user_id ?? m.id;
    if (m.autopilot !== true) {
      perMember.set(id, { skipped: true, reason: "autopilot_off", items: [], filteredBy: {} });
      continue;
    }
    const titles = Array.isArray(m.titles) ? m.titles : [];
    const seenKeys = new Set(m.existingKeys ?? []);
    const kept = [];
    const filteredBy = {};

    for (const title of titles.slice(0, 6)) {
      if (rateLimited) break;
      const res = await searchFreehire({
        query: title,
        countries: m.same_country_only === false ? "" : "us",
        limit: limitPerQuery,
        fetchImpl,
        cache,
      });
      if (res.cached) cacheHits++;
      else networkCalls++;
      if (res.status === 429) { rateLimited = true; break; }
      if (!res.ok) continue;
      for (const item of res.items) {
        const v = filterFreehireListing(item, m, { seenKeys, now, directAtsOnly });
        if (!v.keep) {
          filteredBy[v.reason] = (filteredBy[v.reason] ?? 0) + 1;
          continue;
        }
        kept.push(item);
      }
    }
    perMember.set(id, { skipped: false, items: kept, filteredBy });
  }

  return { perMember, networkCalls, cacheHits, uniqueQueries: cache.size, rateLimited };
}