/**
 * The member's own model keys, before the shared ones (owner, 6 Dec 2026): "I want there to be 2 keys, or 2 key
 * systems. First is the communal keys ... But I also want there to be user ones, where it would be exclusive to only
 * the user ... every user should be allowed to have multiple keys ... when one key gets exhausted, we move on to the
 * next ... if the user decides to use their own keys, their keys should be used before the communal keys."
 *
 * The communal keys are the runner's (one per provider, from the environment, as before). A member's own keys are any
 * number per provider, kept sealed on their own row (user_keys: gemini_key and groq_key, and more_keys, a sealed list),
 * readable by them and by the runner doing their round. In a round for one member, answers.mjs asks every one of that
 * member's keys first, in the member's own order, each until it is spent; then the communal keys, as before (within
 * the member's share of them). A spent key rests as long as its provider asks and is not asked again until then.
 *
 * Nothing here prints a key; the log names a key only by its provider and a short hash.
 */
import { createHash } from "node:crypto";

/** The providers a member may add keys for, the shape a key of each must have, and whether it needs an account id. */
export const KEY_PROVIDERS = Object.freeze({
  gemini: { shape: /^[A-Za-z0-9_.-]{20,160}$/, label: "Google Gemini" },
  groq: { shape: /^gsk_[A-Za-z0-9]{20,120}$/, label: "Groq" },
  cerebras: { shape: /^csk-[A-Za-z0-9]{20,120}$/, label: "Cerebras" },
  openrouter: { shape: /^sk-or-[A-Za-z0-9-]{20,160}$/, label: "OpenRouter" },
  cloudflare: { shape: /^[A-Za-z0-9_-]{30,80}$/, account: /^[0-9a-f]{32}$/, label: "Cloudflare Workers AI" },
});

/** A key's short name for logs and for its rest: the provider and eight hex of its hash. Never the key. */
export function keyId(provider, key) {
  return `${provider}:${createHash("sha256").update(String(key ?? "")).digest("hex").slice(0, 8)}`;
}

/** Whether a key has its provider's shape (and an account id where the provider needs one). Pure. */
export function validKey(provider, key, account = null) {
  const p = KEY_PROVIDERS[provider];
  if (!p) return false;
  if (!p.shape.test(String(key ?? "").trim())) return false;
  if (p.account && !p.account.test(String(account ?? "").trim())) return false;
  return true;
}

/**
 * The member's keys, in order, from their row as opened: the older single columns first (gemini_key, groq_key), then
 * the list (more_keys: a JSON array of { provider, key, account?, label? }). Invalid or repeated keys are dropped.
 * Pure.
 */
export function memberKeysFrom({ gemini = null, groq = null, more = null } = {}) {
  const out = [];
  const seen = new Set();
  const add = (provider, key, account = null, label = null) => {
    const k = String(key ?? "").trim();
    const a = account == null ? null : String(account).trim();
    if (!validKey(provider, k, a)) return;
    const id = keyId(provider, k);
    if (seen.has(id)) return;
    seen.add(id);
    out.push({ id, provider, key: k, ...(a ? { account: a } : {}), ...(label ? { label: String(label).slice(0, 40) } : {}) });
  };
  add("gemini", gemini);
  add("groq", groq);
  let list = more;
  if (typeof list === "string") { try { list = JSON.parse(list); } catch { list = null; } }
  if (Array.isArray(list)) for (const e of list) if (e && typeof e === "object") add(String(e.provider ?? ""), e.key, e.account ?? null, e.label ?? null);
  return out;
}

const MEMBER = [];
const RESTS = new Map(); // key id -> ms until which it is not asked

/** Set this process's member keys (one member a process: ownkey.mjs). */
export function setMemberKeys(list = []) {
  MEMBER.length = 0;
  for (const e of list ?? []) if (e && validKey(e.provider, e.key, e.account ?? null)) MEMBER.push({ ...e, id: e.id ?? keyId(e.provider, e.key) });
  return MEMBER.length;
}

/** The member's keys for a provider that are not resting now, in their order. */
export function memberKeys(provider, now = Date.now()) {
  return MEMBER.filter((e) => e.provider === provider && !(now < (RESTS.get(e.id) ?? 0)));
}

/** Whether the member has any key (for a provider, or at all), resting or not. */
export function hasMemberKeys(provider = null) {
  return MEMBER.some((e) => !provider || e.provider === provider);
}

/** A key rests (its allowance spent, or refused): not asked again for `seconds`. */
export function restKey(id, seconds) {
  const s = Math.max(30, Math.min(Number(seconds) || 60, 24 * 3600));
  RESTS.set(id, Date.now() + s * 1000);
}

/** How the member's keys stand, by provider: { provider: { keys, resting } }. Counts only. */
export function memberKeyCounts(now = Date.now()) {
  const out = {};
  for (const e of MEMBER) {
    const o = (out[e.provider] ??= { keys: 0, resting: 0 });
    o.keys++;
    if (now < (RESTS.get(e.id) ?? 0)) o.resting++;
  }
  return out;
}

/** For tests: no member keys and no rests, as at the start of a process. */
export function resetKeychain() {
  MEMBER.length = 0;
  RESTS.clear();
}
