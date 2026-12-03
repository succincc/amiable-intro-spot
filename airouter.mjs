// airouter.mjs: one router for every model request a workload makes
// (NEXUS, 3 Dec 2026). docs/NEXUS-INTELLIGENCE-2026-12-03.md.
//
// Order, for every request:
//   Tier 1  the record / deterministic rules (no model at all)
//   Tier 2  the free models and the in-house writer (answers.mjs client,
//           resumecraft): nothing to pay
//   Tier 3  a provider the MEMBER connected with their own key, only with a
//           monthly limit above zero, a validator for what comes back, and
//           a workload that may use one
//   Tier 4  hand-off to the person: nothing is guessed
//
// The guarded classes (citizenship, work authorization, sponsorship,
// clearance, disability, veteran, criminal, prior employment, termination,
// conflict of interest, non-compete, self-identification, SSN/DOB) are
// answered from the record (Tier 1) or by the person (Tier 4), never by a
// model of any tier: the router checks it here, centrally, before Tier 2.
//
// What this module never does: buy credits, call a paid provider without the
// member's own key and limit, use one member's connection for another
// member's request, print a key, a personal fact or a cost in a public log.
// Connections live only in this run's memory; keys are opened by the engine
// from user_keys (sealed, own-row RLS) and handed in.

import { protectedAsk } from "./legalguard.mjs";
import { sensitiveQuestion } from "./deident.mjs";

export const TIER = Object.freeze({ RECORD: 1, FREE: 2, MEMBER: 3, PERSON: 4 });

/**
 * What each workload may use. `external`: a member-connected provider may be
 * asked (Tier 3). `free`: the free models may be asked (Tier 2).
 * `consequential`: what comes back reaches an employer (a form, a resume, a
 * letter, a mail), so a validator is required before anything is used.
 */
export const WORKLOADS = Object.freeze({
  answer: { free: true, external: true, consequential: true },
  tailor: { free: true, external: true, consequential: true },
  cover: { free: true, external: true, consequential: true },
  mail: { free: true, external: true, consequential: true },
  research: { free: true, external: true, consequential: false },
  prep: { free: true, external: true, consequential: false },
  // Picks on a form and ranking stay on the record and the free models:
  // decided in bulk, checked by rules built for them, never worth paying for.
  pick: { free: true, external: false, consequential: true },
  ranking: { free: true, external: false, consequential: false },
  // Failure diagnosis reads employer pages and run logs: in-house only.
  diagnose: { free: false, external: false, consequential: false },
});

/** Providers a member may connect with their own key (Tier 3). Paid per use, billed to the member. */
export const MEMBER_PROVIDERS = Object.freeze({
  openai: { keyShape: /^sk-[A-Za-z0-9_-]{20,200}$/, models: "https://api.openai.com/v1/models" },
  anthropic: { keyShape: /^sk-ant-[A-Za-z0-9_-]{20,250}$/, models: "https://api.anthropic.com/v1/models" },
});

/** The guarded kind a question is of, or null. Pure. */
export function guardOf(question, company = "") {
  const q = String(question ?? "");
  if (!q.trim()) return null;
  let kind = null;
  try { kind = protectedAsk(q, company); } catch { kind = null; }
  if (kind) return kind;
  if (/\b(non-?compete|non-?solicit|restrictive covenant)\b/i.test(q)) return "restrictive";
  return sensitiveQuestion(q) ? "sensitive" : null;
}

// --- checks on what a model returns ------------------------------------------

const NUM = /\$?\d[\d,]*(?:\.\d+)?%?/g;
const EMAIL = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g;
const URL_RE = /\bhttps?:\/\/[^\s)]+/gi;
const PLACEHOLDER = /\[\[[A-Z_]+\d*\]\]/;

/**
 * Whether `text` states no number, e-mail address or link that `source`
 * (the record and the posting the model was given) does not. A conservative
 * floor under every workload's own validator: a model that writes a new
 * figure, a new address or a new link has invented it. Pure.
 */
export function noNewFacts(text, source) {
  const t = String(text ?? "");
  const s = String(source ?? "");
  if (!t.trim() || PLACEHOLDER.test(t)) return false;
  const norm = (x) => x.replace(/[$,%]/g, "").replace(/\.0+$/, "");
  const have = new Set((s.match(NUM) ?? []).map(norm));
  for (const n of t.match(NUM) ?? []) if (!have.has(norm(n))) return false;
  const low = s.toLowerCase();
  for (const e of t.match(EMAIL) ?? []) if (!low.includes(e.toLowerCase())) return false;
  for (const u of t.match(URL_RE) ?? []) if (!low.includes(u.toLowerCase().replace(/[.,;]+$/, ""))) return false;
  return true;
}

// --- cost ---------------------------------------------------------------------

/** Dollars for reported usage at the member's own prices (per million tokens). Pure. */
export const costOf = ({ inputTokens = 0, outputTokens = 0 } = {}, { priceIn = 0, priceOut = 0 } = {}) => (inputTokens * priceIn + outputTokens * priceOut) / 1_000_000;

/** The most one call can cost: input at four characters a token plus a quarter, and every output token. Pure. */
export function estimateCost({ inputChars = 0, maxOutputTokens = 0, priceIn = 0, priceOut = 0 }) {
  return (Math.ceil((inputChars / 4) * 1.25) * priceIn + maxOutputTokens * priceOut) / 1_000_000;
}

// --- provider adapters (member keys only; the free models stay in answers.mjs) ---

/** The models a member's key may use, or null where the provider did not say. Spends nothing. */
export async function listModels(provider, key, fetchImpl = fetch) {
  const p = MEMBER_PROVIDERS[provider];
  if (!p || !key) return null;
  const headers = provider === "anthropic" ? { "x-api-key": key, "anthropic-version": "2023-06-01" } : { Authorization: `Bearer ${key}` };
  try {
    const res = await fetchImpl(p.models, { headers, signal: AbortSignal.timeout(10_000) });
    if (res.status === 401 || res.status === 403) return { revoked: true, ids: [] };
    if (!res.ok) return null;
    const ids = ((await res.json())?.data ?? []).map((m) => String(m?.id ?? "")).filter(Boolean);
    return { revoked: false, ids };
  } catch {
    return null;
  }
}

/** One call to Anthropic's Messages API on the member's own key. Errors name the status only. */
export async function anthropicMessage({ key, model, input, maxOutputTokens = 2000, fetchImpl = fetch, timeoutMs = 60_000 }) {
  const res = await fetchImpl("https://api.anthropic.com/v1/messages", {
    method: "POST",
    headers: { "x-api-key": key, "anthropic-version": "2023-06-01", "content-type": "application/json" },
    body: JSON.stringify({ model, max_tokens: maxOutputTokens, messages: [{ role: "user", content: input }] }),
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (!res.ok) throw new Error(`anthropic ${res.status}`);
  const j = await res.json();
  const text = (j?.content ?? []).filter((b) => b?.type === "text").map((b) => b.text).join("").trim();
  return { text, usage: { inputTokens: Number(j?.usage?.input_tokens) || 0, outputTokens: Number(j?.usage?.output_tokens) || 0 } };
}

/** The adapter for a connection: OpenAI through resumemode.mjs's own client (no second copy), Anthropic above. */
async function callProvider(conn, { input, maxOutputTokens }, fetchImpl) {
  if (conn.provider === "openai") {
    const { openaiResponse } = await import("./resumemode.mjs");
    return openaiResponse({ key: conn.key, model: conn.model, input, maxOutputTokens, fetchImpl });
  }
  if (conn.provider === "anthropic") return anthropicMessage({ key: conn.key, model: conn.model, input, maxOutputTokens, fetchImpl });
  throw new Error("unknown provider");
}

// --- the router -----------------------------------------------------------------

/**
 * One router per run. `fetchImpl` is the network (tests pass a mock);
 * `record(memberId, row)` writes a usage row to the member's own ledger
 * (resume_usage in the engine) and may throw: a ledger that cannot be written
 * stops Tier 3 for that member (spending it cannot count is spending without
 * a limit).
 */
export function makeRouter({ fetchImpl = fetch, record = async () => {}, enabled = true } = {}) {
  const conns = new Map(); // memberId -> Map(provider -> connection)
  const counts = { 1: 0, 2: 0, 3: 0, 4: 0, guarded: 0, refused: 0, fallback: 0, isolation: 0 };
  const usage = new Map(); // memberId -> { calls, inputTokens, outputTokens, costUsd }

  const usageOf = (m) => usage.get(m) ?? { calls: 0, inputTokens: 0, outputTokens: 0, costUsd: 0 };

  /**
   * A member's own connection for this run. `spentUsd` is what their ledger
   * says they spent this month; `limitUsd` their own monthly limit. Refused
   * (false) for an unknown provider, a key of the wrong shape, no model, no
   * limit or no prices: nothing is spent that cannot be counted.
   */
  function connect(memberId, { provider, key, model, limitUsd = 0, priceIn = 0, priceOut = 0, spentUsd = 0, ledger = null } = {}) {
    const p = MEMBER_PROVIDERS[provider];
    if (!memberId || !p || !p.keyShape.test(String(key ?? ""))) return false;
    if (!/^[A-Za-z0-9._:-]{1,64}$/.test(String(model ?? ""))) return false;
    if (!(limitUsd > 0) || !(priceIn > 0) || !(priceOut > 0)) return false;
    const mine = conns.get(memberId) ?? new Map();
    mine.set(provider, { memberId, provider, key: String(key), model: String(model), limitUsd: Math.min(500, Number(limitUsd)), priceIn: Number(priceIn), priceOut: Number(priceOut), spentUsd: Number(spentUsd) || 0, ledger: typeof ledger === "function" ? ledger : null, revoked: false, available: null, ledgerBroken: false });
    conns.set(memberId, mine);
    return true;
  }

  /** Take a connection away for the rest of the run (the member revoked it, or the provider refused the key). */
  function revoke(memberId, provider) {
    const c = conns.get(memberId)?.get(provider);
    if (c) { c.revoked = true; c.key = ""; }
  }

  /** Whether the connection's model is offered to the key; a refused key is revoked. Spends nothing. */
  async function detect(memberId, provider) {
    const c = conns.get(memberId)?.get(provider);
    if (!c || c.revoked) return false;
    const got = await listModels(provider, c.key, fetchImpl);
    if (got?.revoked) { revoke(memberId, provider); return false; }
    c.available = got ? got.ids.includes(c.model) : null; // null: could not tell; the call itself will say
    return c.available !== false;
  }

  /** The member's own connections that may be asked now (the per-call limit is checked in tryOne). */
  function usable(memberId) {
    const out = [];
    for (const c of (conns.get(memberId) ?? new Map()).values()) {
      if (c.memberId !== memberId) { counts.isolation++; continue; }
      if (c.revoked || c.ledgerBroken || c.available === false) continue;
      out.push(c);
    }
    return out;
  }

  /**
   * Route one request.
   *   req:   { member, workload, question?, company?, source?, input?, maxOutputTokens? }
   *   steps: { record?: () => value|null, free?: () => value|null,
   *            validate?: (value) => value|null }
   * Returns { tier, value, why } where tier 4 means: left for the person.
   * `source` is what the model was given (the record and the posting): every
   * model reply must state nothing new against it (noNewFacts).
   */
  async function route(req = {}, steps = {}) {
    const w = WORKLOADS[req.workload];
    if (!w) { counts[4]++; return { tier: TIER.PERSON, value: null, why: "unknown workload" }; }
    const validate = (v) => {
      if (v === null || v === undefined || v === "") return null;
      if (typeof v === "string" && req.source !== undefined && !noNewFacts(v, req.source)) return null;
      return steps.validate ? steps.validate(v) : v;
    };
    // Tier 1: the record. A guarded question is answered here or nowhere.
    if (steps.record) {
      try {
        const v = await steps.record();
        if (v !== null && v !== undefined && v !== "") { counts[1]++; return { tier: TIER.RECORD, value: v, why: "the record" }; }
      } catch { /* the record could not say; the next tier is asked */ }
    }
    const guard = guardOf(req.question, req.company);
    if (guard) { counts.guarded++; counts[4]++; return { tier: TIER.PERSON, value: null, why: `guarded: ${guard}` }; }
    // Tier 2: free.
    if (w.free && steps.free) {
      try {
        const v = validate(await steps.free());
        if (v !== null) { counts[2]++; return { tier: TIER.FREE, value: v, why: "free" }; }
      } catch { /* spent, busy or refused: the next tier is asked */ }
    }
    // Tier 3: the member's own provider, within their limit, validated.
    if (enabled && w.external && req.input) {
      if (w.consequential && !steps.validate && req.source === undefined) {
        counts.refused++;
        counts[4]++;
        return { tier: TIER.PERSON, value: null, why: "no validator for a consequential request" };
      }
      {
        const maxOutputTokens = Math.max(1, Math.min(8000, Number(req.maxOutputTokens) || 1500));
        const tryOne = async (c) => {
          const estimate = estimateCost({ inputChars: String(req.input).length, maxOutputTokens, priceIn: c.priceIn, priceOut: c.priceOut });
          // `ledger`: what the member's own ledger says was spent this month, read before every call
          // (it holds every paid call of theirs, mode D's too); unreadable stops paid calls for them.
          let base = c.spentUsd + usageOf(req.member).costUsd;
          if (c.ledger) {
            const fresh = await c.ledger().catch(() => null);
            if (!(typeof fresh === "number" && fresh >= 0)) { c.ledgerBroken = true; return null; }
            // Never below what this run itself spent (a row still in flight or not written is not yet on the ledger).
            base = Math.max(fresh, base);
          }
          if (base + estimate > c.limitUsd) return null;
          if (c.memberId !== req.member) { counts.isolation++; return null; }
          let got;
          try {
            got = await callProvider(c, { input: String(req.input), maxOutputTokens }, fetchImpl);
          } catch (e) {
            const m = /^(openai|anthropic) (\d{3})$/.exec(String(e?.message ?? ""));
            if (m && (m[2] === "401" || m[2] === "403")) revoke(c.memberId, c.provider);
            // A refusal by status is not billed; a call cut off may have been.
            if (!m) await charge(c, { inputTokens: 0, outputTokens: 0 }, estimate, req);
            return null;
          }
          const reported = got.usage.inputTokens > 0 || got.usage.outputTokens > 0;
          await charge(c, got.usage, reported ? costOf(got.usage, c) : estimate, req);
          return validate(got.text);
        };
        // Each of the member's own connections in turn (one provider over its limit or failing does not stop the next).
        for (const c of usable(req.member)) {
          const v = await tryOne(c);
          if (v !== null) { counts[3]++; return { tier: TIER.MEMBER, value: v, why: `the member's own ${c.provider}` }; }
          counts.fallback++;
        }
      }
    }
    counts[4]++;
    return { tier: TIER.PERSON, value: null, why: "no tier could answer" };
  }

  async function charge(c, u, cost, req) {
    const mine = usageOf(c.memberId);
    usage.set(c.memberId, { calls: mine.calls + 1, inputTokens: mine.inputTokens + (u.inputTokens || 0), outputTokens: mine.outputTokens + (u.outputTokens || 0), costUsd: mine.costUsd + cost });
    try {
      await record(c.memberId, { workload: req.workload, provider: c.provider, model: c.model, input_tokens: u.inputTokens || 0, output_tokens: u.outputTokens || 0, cost_usd: Math.round(cost * 1e6) / 1e6 });
    } catch {
      c.ledgerBroken = true;
    }
  }

  return {
    connect, revoke, detect, route,
    /** This member's own usage this run (private: never printed in a public log). */
    usageFor: (m) => ({ ...usageOf(m) }),
    /** Counts only, for the public log. */
    publicSummary: () => `airouter: record ${counts[1]}, free ${counts[2]}, member ${counts[3]}, left for the person ${counts[4]} (guarded ${counts.guarded}); member fallbacks ${counts.fallback}, refused without a validator ${counts.refused}, isolation refusals ${counts.isolation}`,
    counts: () => ({ ...counts }),
  };
}

/**
 * The gate mode D (resumemode.mjs premiumTailor) passes before it spends on
 * the member's own key: the workload may use a member provider, and the
 * request is not of a guarded kind. Pure.
 */
export function externalAllowed({ workload, question = "", company = "" }) {
  const w = WORKLOADS[workload];
  if (!w?.external) return { ok: false, why: "this workload stays on the free models" };
  const g = guardOf(question, company);
  if (g) return { ok: false, why: `guarded: ${g}` };
  return { ok: true, why: "" };
}
