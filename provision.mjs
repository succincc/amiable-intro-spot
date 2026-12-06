// ============================================================================
// provision.mjs — the free models, shared fairly, with no key asked of anyone.
//
// Every approved person (up to 30) is served without a key of their own: the
// runner's shared keys (GEMINI_API_KEY, GROQ_API_KEY, OPENROUTER_API_KEY, as
// Actions secrets) form one pool; a person who has saved an optional key in
// Advanced Settings has it used first, and only for their own rounds
// (ownkey.mjs puts it in this process, which serves that one person). When
// nothing is left the engine carries on without a model: list questions are
// settled by the record and the meaning of the options (options.mjs), facts
// come from the profile, and anything that truly needs writing waits for the
// person, never guessed.
//
// What this module keeps, per process (one person's round):
//   - the health of each provider, from the real answers it gave:
//     401/403 = revoked (not asked again this round), 429 = quota (cool-down
//     from Retry-After, else growing), 5xx or no answer = outage (cool-down);
//   - this person's share of the shared pool for the day, from the
//     documented free limits and the number of active people, and how much
//     of it they have used (read back from today's rounds where it can be);
//   - a cache of identical requests, per person, so the same question with
//     the same posting and resume is never paid for twice.
// Counts only leave here; never a key, a prompt or a reply.
// ============================================================================

/**
 * Free limits, as each provider documents them for one account (requests a
 * day). More keys under the same account or project do NOT add to these:
 * Gemini's limits are per project, Groq's per organization, OpenRouter's per
 * account. The figures are the documented free-tier ceilings for the model
 * class the engine uses; a provider may lower them, and the health record
 * then says so from the 429s.
 */
export const DOCUMENTED_FREE = {
  // ai.google.dev/gemini-api/docs/rate-limits: free tier, per project, per
  // model; the engine moves between the free flash models on a 429.
  gemini: { perDay: 250, perMinute: 10, models: 2, docs: "https://ai.google.dev/gemini-api/docs/rate-limits" },
  // console.groq.com/docs/rate-limits: free plan, per organization (70B class).
  groq: { perDay: 1000, perMinute: 30, models: 1, docs: "https://console.groq.com/docs/rate-limits" },
  // openrouter.ai/docs/api-reference/limits: ":free" models, 50 a day on an
  // account that has bought less than 10 credits (never bought: billing stays off).
  openrouter: { perDay: 50, perMinute: 20, models: 1, docs: "https://openrouter.ai/docs/api-reference/limits" },
  // inference-docs.cerebras.ai/support/rate-limits: free tier, per organization (about a million tokens a day).
  cerebras: { perDay: 900, perMinute: 30, models: 1, docs: "https://inference-docs.cerebras.ai/support/rate-limits" },
  // developers.cloudflare.com/workers-ai/platform/pricing: 10,000 Neurons a day free (a few hundred 70B answers).
  cloudflare: { perDay: 300, perMinute: 30, models: 1, docs: "https://developers.cloudflare.com/workers-ai/platform/pricing/" },
  // A model on the machine itself (LOCAL_AI_URL): no outside limit.
  local: { perDay: Infinity, perMinute: Infinity, models: 1, docs: "" },
};

/** Requests a day the shared pool documents, given which shared keys are set. */
export function poolPerDay(present) {
  let n = 0;
  for (const [name, on] of Object.entries(present ?? {})) {
    const d = DOCUMENTED_FREE[name];
    if (on && d && Number.isFinite(d.perDay)) n += d.perDay * d.models;
  }
  return n;
}

/**
 * Each active person's share of the shared pool for a day: equal shares,
 * with a reserve kept back for the panel's own writing (letters, replies)
 * so a busy engine never starves it. At least 1 where there is any pool.
 */
export function fairShare({ perDay, people, reserve = 0.1 }) {
  const n = Math.max(1, Math.floor(Number(people) || 1));
  const usable = Math.max(0, Math.floor((Number(perDay) || 0) * (1 - reserve)));
  if (!usable) return 0;
  return Math.max(1, Math.floor(usable / n));
}

/** What an answer from a provider says about it: "ok", "revoked", "quota" or "outage". */
export function classify(statusOrError) {
  const s = Number(statusOrError);
  if (Number.isFinite(s) && s > 0) {
    if (s >= 200 && s < 300) return "ok";
    if (s === 401 || s === 403) return "revoked";
    if (s === 429) return "quota";
    if (s >= 500 || s === 408) return "outage";
    return "ok"; // a 400 or 404 is about the request, not the provider
  }
  return "outage"; // no answer at all: timeout, reset, DNS
}

const HEALTH = new Map(); // name -> { state, until, strikes, last }
const COOL = { quota: 60_000, outage: 30_000 };
const OUTAGE_AFTER = 3;

/** Record what a provider's real answer said. retryAfterS from its header, where given. */
export function recordOutcome(name, statusOrError, { now = Date.now(), retryAfterS = 0 } = {}) {
  const kind = classify(statusOrError);
  const h = HEALTH.get(name) ?? { state: "valid", until: 0, strikes: 0, counts: { ok: 0, revoked: 0, quota: 0, outage: 0 } };
  h.counts[kind]++;
  if (kind === "ok") {
    h.state = "valid";
    h.until = 0;
    h.strikes = 0;
    h.outages = 0;
  } else if (kind === "revoked") {
    h.state = "revoked";
    h.until = Infinity; // not asked again in this round; the owner is told
  } else if (kind === "quota") {
    // As long as the provider asks (Retry-After), else a minute: the free
    // allowances refill by the minute as well as by the day.
    h.strikes++;
    h.state = "quota-exhausted";
    h.until = now + Math.max(COOL.quota, Math.min(Number(retryAfterS) || 0, 3600) * 1000);
  } else {
    // One failed answer is not an outage (the request was already retried
    // inside); from the third in a row the provider is rested, longer each time.
    h.strikes++;
    h.outages = (h.outages ?? 0) + 1;
    if (h.outages >= OUTAGE_AFTER) {
      h.state = "outage";
      h.until = now + COOL.outage * 2 ** Math.min(h.outages - OUTAGE_AFTER, 5);
    }
  }
  HEALTH.set(name, h);
  return h.state;
}

/** Whether a provider may be asked now. */
export function available(name, now = Date.now()) {
  const h = HEALTH.get(name);
  return !h || h.state === "valid" || now >= h.until;
}

/**
 * Whether a provider is out for a reason its own retry logic does not
 * already handle: revoked, or in an outage. (Gemini's quota is handled by
 * answers.mjs moving between its free models and pausing when all are spent.)
 */
export function outOfService(name, now = Date.now()) {
  const h = HEALTH.get(name);
  return Boolean(h) && (h.state === "revoked" || (h.state === "outage" && now < h.until));
}

/** The health of each provider asked so far: state and counts, never a key. */
export function health(now = Date.now()) {
  const out = {};
  for (const [name, h] of HEALTH) out[name] = { state: h.state === "valid" || now >= h.until ? (h.state === "revoked" ? "revoked" : h.state === "valid" ? "valid" : "cooled-down") : h.state, ...h.counts };
  return out;
}

// ---------------------------------------------------------------------------
// The person's share, and whose key a provider is on.
// ---------------------------------------------------------------------------
const OWN = new Set(); // providers on this person's own key, in this process
const SHARE = { perDay: Infinity, usedToday: 0, usedHere: 0, people: 1 };

/** ownkey.mjs: this provider is on the person's own key in this process. */
export function markOwn(name) {
  OWN.add(name);
}
export const isOwn = (name) => OWN.has(name);

/** Set this person's share for the day, and what they have already used of it. */
export function setShare({ people, present, usedToday = 0, perDayOverride }) {
  const perDay = Number.isFinite(Number(perDayOverride)) && Number(perDayOverride) > 0 ? Number(perDayOverride) : poolPerDay(present);
  SHARE.people = Math.max(1, Math.floor(Number(people) || 1));
  SHARE.perDay = perDay > 0 ? fairShare({ perDay, people: SHARE.people }) : Infinity;
  SHARE.usedToday = Math.max(0, Number(usedToday) || 0);
  SHARE.usedHere = 0;
  return { ...SHARE };
}

/**
 * Gemini's own ceiling for the day (6 Dec 2026: the owner's Gemini key may carry billing, paid from the AI Pro plan's
 * monthly credit, where no free limit stops it): GEMINI_PER_DAY requests a day across everybody, this person's fair
 * share of it. Unset: 300 (about 9,000 a month). "0" or "off": no ceiling but the provider's own. Past it, the free
 * providers answer, as when Gemini's free allowance is spent.
 */
const GEM = { perDay: Infinity, usedToday: 0, usedHere: 0 };
export function geminiCeiling(env = process.env) {
  const v = String(env?.GEMINI_PER_DAY ?? "").trim().toLowerCase();
  if (v === "0" || v === "off") return Infinity;
  const n = Number(v);
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : 300;
}
export function setGeminiShare({ people = 1, usedToday = 0, env = process.env } = {}) {
  const all = geminiCeiling(env);
  GEM.perDay = Number.isFinite(all) ? fairShare({ perDay: all, people: Math.max(1, Math.floor(Number(people) || 1)), reserve: 0 }) : Infinity;
  GEM.usedToday = Math.max(0, Number(usedToday) || 0);
  GEM.usedHere = 0;
  return { ...GEM };
}

/** Whether a request may go to this provider's SHARED key for this person. Own keys are never held to the share. */
export function withinShare(name) {
  if (OWN.has(name) || name === "local") return true;
  if (name === "gemini" && GEM.usedToday + GEM.usedHere >= GEM.perDay) return false;
  return SHARE.usedToday + SHARE.usedHere < SHARE.perDay;
}

/** Count one ANSWERED request to a provider against this person's share (shared keys only; a refusal spends nothing). */
export function spend(name) {
  if (OWN.has(name) || name === "local") return;
  SHARE.usedHere++;
  if (name === "gemini") GEM.usedHere++;
}

/** This person's allocation, in counts. */
export function allocation() {
  const used = SHARE.usedToday + SHARE.usedHere;
  return { people: SHARE.people, share: Number.isFinite(SHARE.perDay) ? SHARE.perDay : null, used, left: Number.isFinite(SHARE.perDay) ? Math.max(0, SHARE.perDay - used) : null, ownKeys: [...OWN].sort() };
}

/**
 * The order to ask in: the person's own keys first (theirs alone), then the
 * shared ones within the person's share, each only while healthy. An empty
 * list means: no model, the deterministic path.
 */
export function chooseOrder(candidates, now = Date.now()) {
  const usable = candidates.filter((c) => c.present && available(c.name, now) && withinShare(c.name));
  return [...usable.filter((c) => OWN.has(c.name)), ...usable.filter((c) => !OWN.has(c.name))].map((c) => c.name);
}

// ---------------------------------------------------------------------------
// Identical requests, answered once.
// ---------------------------------------------------------------------------
import { createHash } from "node:crypto";
const CACHE = new Map();
const CACHE_MAX = 400;
let HITS = 0;

/** The cache key: the person, the exact request and its settings. Never the text itself. */
export function cacheKey(person, prompt, maxTokens, temperature) {
  return createHash("sha256").update(`${person ?? "owner"}\u0000${maxTokens}\u0000${temperature}\u0000${prompt}`).digest("hex");
}
export function cached(key) {
  if (!CACHE.has(key)) return null;
  HITS++;
  const v = CACHE.get(key);
  CACHE.delete(key);
  CACHE.set(key, v);
  return v;
}
export function remember(key, text) {
  if (!text) return;
  CACHE.set(key, text);
  while (CACHE.size > CACHE_MAX) CACHE.delete(CACHE.keys().next().value);
}
export const cacheHits = () => HITS;

/** For tests: as at the start of a round. */
export function resetProvision() {
  HEALTH.clear();
  OWN.clear();
  CACHE.clear();
  HITS = 0;
  Object.assign(SHARE, { perDay: Infinity, usedToday: 0, usedHere: 0, people: 1 });
  Object.assign(GEM, { perDay: Infinity, usedToday: 0, usedHere: 0 });
}

/** Which shared providers this runner has, as yes/no (never the keys). */
export function sharedPresent(env = process.env) {
  return {
    gemini: Boolean(env.GEMINI_API_KEY) && env.GEMINI_API_KEY !== "local" && !OWN.has("gemini"),
    groq: Boolean(env.GROQ_API_KEY) && !OWN.has("groq"),
    openrouter: Boolean(env.OPENROUTER_API_KEY) && !OWN.has("openrouter"),
    cerebras: Boolean(env.CEREBRAS_API_KEY) && !OWN.has("cerebras"),
    cloudflare: Boolean(env.CLOUDFLARE_AI_TOKEN && env.CLOUDFLARE_ACCOUNT_ID) && !OWN.has("cloudflare"),
  };
}

/**
 * Requests this person's rounds had ANSWERED today on the shared keys, from
 * the lane records (runs.detail.lanes[*].parts, apply.mjs; the counters
 * modeluse.mjs reads). A request refused at the free limit spent nothing,
 * so only answered ones count; requests on the person's own keys are left
 * out ("model request to another free provider" is the second provider's
 * share of them). 0 where not recorded.
 */
export function usedTodayFromRuns(rows, own = {}) {
  let n = 0;
  for (const r of rows ?? []) {
    const lanes = r?.detail?.lanes;
    const list = Array.isArray(lanes) ? lanes : lanes && typeof lanes === "object" ? Object.values(lanes) : [];
    for (const l of list) {
      const parts = l?.parts ?? {};
      const total = Number(parts["model request"]) || 0;
      if (!total) continue;
      const second = Math.min(total, Number(parts["model request to another free provider"]) || 0);
      const ok = Math.min(total, Number(parts["model request answered"] ?? total) || 0);
      const shared = (own.gemini ? 0 : total - second) + (own.second ? 0 : second);
      n += (ok * shared) / total;
    }
  }
  return Math.round(n);
}

/**
 * Once a round, after the person's own keys are in place: the person's
 * share of the shared pool, and what they have used today. The number of
 * active people comes from forusers.mjs (AP_PEOPLE); the day's use from the
 * person's own rounds (their RLS). Never fails a round.
 */
export async function provisionRound(db, env = process.env) {
  let usedToday = 0;
  try {
    const since = new Date(new Date().toISOString().slice(0, 10) + "T00:00:00Z").toISOString();
    const rows = await db(`runs?select=detail&kind=eq.apply&started_at=gte.${since}&limit=200`);
    usedToday = usedTodayFromRuns(rows, { gemini: OWN.has("gemini"), second: OWN.has("groq") });
    // Gemini's own share of today (geminiCeiling): its requests are the rounds' model requests less those that went to
    // another provider.
    setGeminiShare({ people: Number(env.AP_PEOPLE) || 1, usedToday: OWN.has("gemini") ? 0 : usedTodayFromRuns(rows, { gemini: false, second: true }), env });
  } catch {
    /* not readable here: the share counts from this round */
    setGeminiShare({ people: Number(env.AP_PEOPLE) || 1, usedToday: 0, env });
  }
  return setShare({ people: Number(env.AP_PEOPLE) || 1, present: sharedPresent(env), usedToday, perDayOverride: env.MODEL_POOL_PER_DAY });
}
