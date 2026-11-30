import { createServerFn } from "@tanstack/react-start";

import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { buildReport, stateFromCheck, type Provider, type ProviderState } from "@/lib/provision";

/** A no-cost check of a shared key: a list of the models it may use (spends no allowance). */
async function check(name: Provider, key: string | undefined): Promise<ProviderState> {
  if (!key) return "not set";
  const at: Record<Provider, { url: string; headers: Record<string, string> }> = {
    gemini: { url: "https://generativelanguage.googleapis.com/v1beta/models?pageSize=1", headers: { "x-goog-api-key": key } },
    groq: { url: "https://api.groq.com/openai/v1/models", headers: { Authorization: `Bearer ${key}` } },
    openrouter: { url: "https://openrouter.ai/api/v1/key", headers: { Authorization: `Bearer ${key}` } },
  };
  try {
    const res = await fetch(at[name].url, { headers: at[name].headers, signal: AbortSignal.timeout(10_000) });
    return stateFromCheck(res.status);
  } catch {
    return stateFromCheck("timeout");
  }
}

/**
 * The shared free-model pool, for the owner only: each provider's state
 * (from a check that spends nothing), the pool's documented daily requests,
 * each person's share, how many people have saved an optional key of their
 * own, the capacity at 1 to 30 people, and the cost ($0). Counts and states
 * only: never a key, never whose key.
 */
export const provisionReport = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const sb = context.supabase as any;
    const { data: owner, error } = await sb.rpc("is_app_owner");
    if (error || owner !== true) return { ok: false as const, message: "Only the owner can see this." };
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const admin = supabaseAdmin as any;
    const approved = await admin.from("members").select("user_id", { count: "exact", head: true }).eq("status", "approved");
    const ownKeys = await admin.from("user_keys").select("user_id", { count: "exact", head: true }).or("gemini_key.not.is.null,groq_key.not.is.null");
    const [gemini, groq, openrouter] = await Promise.all([
      check("gemini", process.env["GEMINI_API_KEY"]),
      check("groq", process.env["GROQ_API_KEY"]),
      check("openrouter", process.env["OPENROUTER_API_KEY"]),
    ]);
    // The owner, and everyone approved.
    const people = 1 + (Number(approved.count) || 0);
    return { ok: true as const, report: buildReport({ gemini, groq, openrouter }, people, Number(ownKeys.count) || 0) };
  });
