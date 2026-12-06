import { createServerFn } from "@tanstack/react-start";

import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

/** Whether this person has saved a key of their own. Never the key. */
export const aiKeyStatus = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    // user_keys is newer than the generated types.
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const { data, error } = await (context.supabase as any).from("user_keys").select("*").limit(1).maybeSingle();
    if (error) return { ok: false as const, message: error.message };
    return { ok: true as const, set: Boolean(data?.gemini_key), backup: Boolean(data?.groq_key), since: (data?.updated_at as string | null) ?? null };
  });

/**
 * Save a key, once it has been seen to be one. It is checked by asking
 * Google which models it may use: that answers yes or no and spends none of
 * the key's allowance.
 */
export const saveAiKey = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { key: string }) => d)
  .handler(async ({ context, data }) => {
    const key = String(data.key ?? "").trim();
    if (!/^[A-Za-z0-9_-]{20,80}$/.test(key)) return { ok: false as const, message: "That does not look like a key. Copy the whole key from Google AI Studio and paste it here." };
    try {
      const res = await fetch("https://generativelanguage.googleapis.com/v1beta/models?pageSize=1", { headers: { "x-goog-api-key": key }, signal: AbortSignal.timeout(15_000) });
      if (res.status === 400 || res.status === 401 || res.status === 403) return { ok: false as const, message: "Google did not accept that key. Make a new one in Google AI Studio and paste it again." };
    } catch {
      /* Google not answering is no reason to turn a key away */
    }
    // Sealed where a key is set (sealed.ts); the browser only ever learns whether one is saved.
    const { seal } = await import("@/lib/sealed");
    const geminiSealed = await seal(key, "user_keys.gemini_key");
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const { error } = await (context.supabase as any).from("user_keys").upsert({ user_id: context.userId, gemini_key: geminiSealed, updated_at: new Date().toISOString() }, { onConflict: "user_id" });
    return error ? { ok: false as const, message: error.message } : { ok: true as const };
  });

/** Take the key away again; the shared one is used from then on. */
export const clearAiKey = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const { error } = await (context.supabase as any).from("user_keys").update({ gemini_key: null, updated_at: new Date().toISOString() }).eq("user_id", context.userId);
    return error ? { ok: false as const, message: error.message } : { ok: true as const };
  });

/**
 * Save the second key: Groq's, asked only when the first has no allowance
 * left. Checked by asking Groq which models it may use, which spends nothing.
 */
export const saveBackupKey = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { key: string }) => d)
  .handler(async ({ context, data }) => {
    const key = String(data.key ?? "").trim();
    if (!/^gsk_[A-Za-z0-9]{20,120}$/.test(key)) return { ok: false as const, message: "That does not look like a Groq key. It starts with gsk_ — copy the whole key from console.groq.com." };
    try {
      const res = await fetch("https://api.groq.com/openai/v1/models", { headers: { Authorization: `Bearer ${key}` }, signal: AbortSignal.timeout(10_000) });
      if (res.status === 401 || res.status === 403) return { ok: false as const, message: "Groq did not accept that key. Make a new one and paste it whole." };
    } catch {
      /* Groq not answering is no reason to turn a key away */
    }
    // Sealed where a key is set (sealed.ts); the browser only ever learns whether one is saved.
    const { seal } = await import("@/lib/sealed");
    const groqSealed = await seal(key, "user_keys.groq_key");
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const { error } = await (context.supabase as any).from("user_keys").upsert({ user_id: context.userId, groq_key: groqSealed, updated_at: new Date().toISOString() }, { onConflict: "user_id" });
    return error ? { ok: false as const, message: error.message } : { ok: true as const };
  });

/** Take the second key away again. */
export const clearBackupKey = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const { error } = await (context.supabase as any).from("user_keys").update({ groq_key: null, updated_at: new Date().toISOString() }).eq("user_id", context.userId);
    return error ? { ok: false as const, message: error.message } : { ok: true as const };
  });

// ---------------------------------------------------------------------------
// The member's own keys, any number per provider (keylist.ts; owner, 6 Dec 2026): asked by the engine before the
// shared keys, in this order, each until it is spent. Sealed on the member's own row (user_keys.more_keys); the page is
// told a key's provider, its label and its last four characters, never the key.
// ---------------------------------------------------------------------------

// eslint-disable-next-line @typescript-eslint/no-explicit-any
async function readKeyList(sb: any): Promise<{ ok: true; list: import("@/lib/keylist").StoredKey[] } | { ok: false; message: string }> {
  const { parseKeys } = await import("@/lib/keylist");
  const { data, error } = await sb.from("user_keys").select("more_keys").limit(1).maybeSingle();
  if (error) return { ok: false, message: error.message };
  const { openOrNull } = await import("@/lib/sealed");
  const text = await openOrNull(data?.more_keys ?? null, "user_keys.more_keys");
  return { ok: true, list: parseKeys(text) };
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
async function writeKeyList(sb: any, userId: string, list: import("@/lib/keylist").StoredKey[]) {
  const { seal } = await import("@/lib/sealed");
  const sealed = list.length ? await seal(JSON.stringify(list), "user_keys.more_keys") : null;
  const { error } = await sb.from("user_keys").upsert({ user_id: userId, more_keys: sealed, updated_at: new Date().toISOString() }, { onConflict: "user_id" });
  return error ? { ok: false as const, message: error.message } : { ok: true as const };
}

/** Whether the provider accepts the key: a list of models, which spends none of its allowance. Unanswered is no refusal. */
async function providerAccepts(provider: string, key: string, account?: string): Promise<boolean> {
  const url: Record<string, string> = {
    gemini: "https://generativelanguage.googleapis.com/v1beta/models?pageSize=1",
    groq: "https://api.groq.com/openai/v1/models",
    cerebras: "https://api.cerebras.ai/v1/models",
    openrouter: "https://openrouter.ai/api/v1/key",
    cloudflare: `https://api.cloudflare.com/client/v4/accounts/${encodeURIComponent(account ?? "")}/ai/models/search?per_page=1`,
  };
  const headers: Record<string, string> = provider === "gemini" ? { "x-goog-api-key": key } : { Authorization: `Bearer ${key}` };
  try {
    const target = url[provider];
    if (!target) return false;
    const res = await fetch(target, { headers, signal: AbortSignal.timeout(12_000) });
    return !(res.status === 400 && provider === "gemini") && res.status !== 401 && res.status !== 403;
  } catch {
    return true;
  }
}

/** The member's own keys, in the order they are asked. Never a key. */
export const listMyKeys = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const r = await readKeyList(context.supabase);
    if (!r.ok) return r;
    const { shownKeys } = await import("@/lib/keylist");
    return { ok: true as const, keys: shownKeys(r.list) };
  });

/** Add a key at the end of the member's list, once its provider has accepted it. */
export const addMyKey = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { provider: string; key: string; account?: string; label?: string }) => d)
  .handler(async ({ context, data }) => {
    const { addKey, validKey, KEY_PROVIDERS } = await import("@/lib/keylist");
    const key = String(data.key ?? "").trim();
    const account = data.account ? String(data.account).trim() : undefined;
    if (!validKey(String(data.provider), key, account)) return { ok: false as const, message: "That does not look like a key for that provider. Copy the whole key and paste it again." };
    if (!(await providerAccepts(data.provider, key, account))) return { ok: false as const, message: `${KEY_PROVIDERS[data.provider as keyof typeof KEY_PROVIDERS].label} did not accept that key. Make a new one and paste it whole.` };
    const r = await readKeyList(context.supabase);
    if (!r.ok) return r;
    const added = addKey(r.list, { provider: data.provider, key, account, label: data.label ?? null }, crypto.randomUUID().slice(0, 8));
    if (!added.ok) return added;
    return await writeKeyList(context.supabase, context.userId, added.list);
  });

/** Take one key away. */
export const removeMyKey = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { id: string }) => d)
  .handler(async ({ context, data }) => {
    const { removeKey } = await import("@/lib/keylist");
    const r = await readKeyList(context.supabase);
    if (!r.ok) return r;
    return await writeKeyList(context.supabase, context.userId, removeKey(r.list, String(data.id)));
  });

/** Move one key a place up or down: the order the engine asks them in. */
export const moveMyKey = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { id: string; dir: -1 | 1 }) => d)
  .handler(async ({ context, data }) => {
    const { moveKey } = await import("@/lib/keylist");
    const r = await readKeyList(context.supabase);
    if (!r.ok) return r;
    return await writeKeyList(context.supabase, context.userId, moveKey(r.list, String(data.id), data.dir === -1 ? -1 : 1));
  });
