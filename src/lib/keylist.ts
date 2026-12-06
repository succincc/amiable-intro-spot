// ============================================================================
// keylist.ts: a member's own model keys, any number per provider (owner, 6 Dec 2026: "every user should be allowed to
// have multiple keys ... their keys should be used before the communal keys"). The panel's copy of the engine's
// keychain.mjs rules (providers, key shapes, order): the engine asks the member's keys first, in this order, each until
// it is spent, then the shared ones. Stored sealed on the member's own row (user_keys.more_keys, one sealed JSON list);
// the page is only ever told a key's provider, its label and its last four characters.
//
// Pure: no network, no database.
// ============================================================================
export const KEY_PROVIDERS = {
  gemini: { label: "Google Gemini", shape: /^[A-Za-z0-9_.-]{20,160}$/, where: "aistudio.google.com/apikey", needsAccount: false },
  groq: { label: "Groq", shape: /^gsk_[A-Za-z0-9]{20,120}$/, where: "console.groq.com/keys", needsAccount: false },
  cerebras: { label: "Cerebras", shape: /^csk-[A-Za-z0-9]{20,120}$/, where: "cloud.cerebras.ai", needsAccount: false },
  openrouter: { label: "OpenRouter", shape: /^sk-or-[A-Za-z0-9-]{20,160}$/, where: "openrouter.ai/keys", needsAccount: false },
  cloudflare: { label: "Cloudflare Workers AI", shape: /^[A-Za-z0-9_-]{30,80}$/, where: "dash.cloudflare.com (Workers AI token)", needsAccount: true },
} as const;
export type KeyProvider = keyof typeof KEY_PROVIDERS;
export const KEY_PROVIDER_IDS = Object.keys(KEY_PROVIDERS) as KeyProvider[];
/** At most this many keys of the member's own, across every provider. */
export const MAX_KEYS = 20;

export type StoredKey = { id: string; provider: KeyProvider; key: string; account?: string; label?: string; added: string };
export type ShownKey = { id: string; provider: KeyProvider; label: string | null; tail: string; added: string };

const ACCOUNT = /^[0-9a-f]{32}$/;

/** Whether a key has its provider's shape (and an account id where the provider needs one). */
export function validKey(provider: string, key: string, account?: string | null): provider is KeyProvider {
  const p = (KEY_PROVIDERS as Record<string, (typeof KEY_PROVIDERS)[KeyProvider]>)[provider];
  if (!p) return false;
  if (!p.shape.test(String(key ?? "").trim())) return false;
  if (p.needsAccount && !ACCOUNT.test(String(account ?? "").trim())) return false;
  return true;
}

/** The stored list, read back from its JSON text; anything malformed is dropped. */
export function parseKeys(text: string | null | undefined): StoredKey[] {
  if (!text) return [];
  let list: unknown;
  try { list = JSON.parse(text); } catch { return []; }
  if (!Array.isArray(list)) return [];
  return list.filter((e): e is StoredKey => !!e && typeof e === "object" && validKey(String((e as StoredKey).provider), String((e as StoredKey).key), (e as StoredKey).account ?? null) && typeof (e as StoredKey).id === "string");
}

/** What the page may see of each key: never the key. */
export function shownKeys(list: StoredKey[]): ShownKey[] {
  return list.map((e) => ({ id: e.id, provider: e.provider, label: e.label ?? null, tail: e.key.slice(-4), added: e.added }));
}

/** The list with a key added at the end; refused where it is malformed, already there, or the list is full. */
export function addKey(list: StoredKey[], entry: { provider: string; key: string; account?: string | null | undefined; label?: string | null | undefined }, id: string, now = new Date().toISOString()):
  { ok: true; list: StoredKey[] } | { ok: false; message: string } {
  const key = String(entry.key ?? "").trim();
  const account = entry.account ? String(entry.account).trim() : undefined;
  if (!validKey(entry.provider, key, account)) return { ok: false, message: "That does not look like a key for that provider. Copy the whole key and paste it again." };
  if (list.some((e) => e.provider === entry.provider && e.key === key)) return { ok: false, message: "That key is already saved." };
  if (list.length >= MAX_KEYS) return { ok: false, message: `At most ${MAX_KEYS} keys can be saved.` };
  const label = String(entry.label ?? "").trim().slice(0, 40) || undefined;
  return { ok: true, list: [...list, { id, provider: entry.provider as KeyProvider, key, ...(account ? { account } : {}), ...(label ? { label } : {}), added: now }] };
}

/** The list without one key. */
export function removeKey(list: StoredKey[], id: string): StoredKey[] {
  return list.filter((e) => e.id !== id);
}

/** The list with one key moved one place up (-1) or down (+1): the order the engine asks them in. */
export function moveKey(list: StoredKey[], id: string, dir: -1 | 1): StoredKey[] {
  const i = list.findIndex((e) => e.id === id);
  const j = i + dir;
  if (i < 0 || j < 0 || j >= list.length) return list;
  const out = [...list];
  const a = out[i], b = out[j];
  if (!a || !b) return list;
  out[i] = b;
  out[j] = a;
  return out;
}
