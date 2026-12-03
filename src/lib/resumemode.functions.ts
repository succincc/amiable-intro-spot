import { createServerFn } from "@tanstack/react-start";

import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

// How this person's resumes are made (resumemode.mjs) — the settings and
// their own OpenAI key for the optional premium writer. Everything defaults
// to free; nothing is spent until the person saves a key, a model, prices
// and a monthly limit above zero. The key is sealed (sealed.ts) and the
// browser only ever learns whether one is saved.

import {
  validAiWorkloads,
  anthropicKeyShape,
  validResumeSettings,
} from "@/lib/resumemode";

/** The person's settings, whether a key is saved (never the key), and this month's premium spend. */
export const resumeModeStatus = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    // The one reader of these settings, shared with the Connected Intelligence
    // section (resumemode.server.ts; GENESIS GEN-PANEL): nothing is stored twice.
    const { readResumeModeStatus } = await import("@/lib/resumemode.server");
    return readResumeModeStatus(context.supabase);
  });

export const saveResumeMode = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(
    (d: {
      mode: string;
      scope?: string;
      capUsd?: number;
      model?: string | null;
      priceIn?: number;
      priceOut?: number;
    }) => d,
  )
  .handler(async ({ context, data }) => {
    const v = validResumeSettings(data);
    if (!v.ok) return v;
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const { error } = await (context.supabase as any)
      .from("profile")
      .update(v.row)
      .eq("user_id", context.userId);
    return error ? { ok: false as const, message: error.message } : { ok: true as const };
  });

/**
 * Save the person's own OpenAI key, once it has been seen to be one: OpenAI
 * is asked which models it may use, which spends nothing.
 */
export const saveOpenAiKey = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { key: string }) => d)
  .handler(async ({ context, data }) => {
    const key = String(data.key ?? "").trim();
    if (!/^sk-[A-Za-z0-9_-]{20,200}$/.test(key))
      return {
        ok: false as const,
        message:
          "That does not look like an OpenAI API key. It starts with sk- — copy the whole key from platform.openai.com.",
      };
    try {
      const res = await fetch("https://api.openai.com/v1/models", {
        headers: { Authorization: `Bearer ${key}` },
        signal: AbortSignal.timeout(10_000),
      });
      if (res.status === 401 || res.status === 403)
        return {
          ok: false as const,
          message: "OpenAI did not accept that key. Make a new one and paste it whole.",
        };
    } catch {
      /* OpenAI not answering is no reason to turn a key away */
    }
    const { seal } = await import("@/lib/sealed");
    const sealed = await seal(key, "user_keys.openai_key");
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const { error } = await (context.supabase as any)
      .from("user_keys")
      .upsert(
        { user_id: context.userId, openai_key: sealed, updated_at: new Date().toISOString() },
        { onConflict: "user_id" },
      );
    return error ? { ok: false as const, message: error.message } : { ok: true as const };
  });

/** Take the key away; the free method is used from then on. */
export const clearOpenAiKey = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const { error } = await (context.supabase as any)
      .from("user_keys")
      .update({ openai_key: null, updated_at: new Date().toISOString() })
      .eq("user_id", context.userId);
    return error ? { ok: false as const, message: error.message } : { ok: true as const };
  });

/**
 * Save the person's own Anthropic Console key (a Developer API key, billed to
 * them), once Anthropic has seen it to be one: asked which models it may use,
 * which spends nothing. Claude.ai sign-in is never asked for (NEXUS).
 */
export const saveAnthropicKey = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { key: string }) => d)
  .handler(async ({ context, data }) => {
    const key = String(data.key ?? "").trim();
    if (!anthropicKeyShape(key))
      return {
        ok: false as const,
        message:
          "That does not look like an Anthropic API key. It starts with sk-ant- — copy the whole key from the API keys page of the Claude Console (platform.claude.com).",
      };
    try {
      const res = await fetch("https://api.anthropic.com/v1/models", {
        headers: { "x-api-key": key, "anthropic-version": "2023-06-01" },
        signal: AbortSignal.timeout(10_000),
      });
      if (res.status === 401 || res.status === 403)
        return {
          ok: false as const,
          message: "Anthropic did not accept that key. Make a new one and paste it whole.",
        };
    } catch {
      /* Anthropic not answering is no reason to turn a key away */
    }
    const { seal } = await import("@/lib/sealed");
    const sealed = await seal(key, "user_keys.anthropic_key");
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const { error } = await (context.supabase as any)
      .from("user_keys")
      .upsert(
        { user_id: context.userId, anthropic_key: sealed, updated_at: new Date().toISOString() },
        { onConflict: "user_id" },
      );
    return error ? { ok: false as const, message: error.message } : { ok: true as const };
  });

/** Take the Anthropic key away; the free method is used from then on. */
export const clearAnthropicKey = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const { error } = await (context.supabase as any)
      .from("user_keys")
      .update({ anthropic_key: null, updated_at: new Date().toISOString() })
      .eq("user_id", context.userId);
    return error ? { ok: false as const, message: error.message } : { ok: true as const };
  });

/**
 * What the member's own paid key may also write, each ticked on its own
 * (answers, letters, mail), when every free model has failed or is spent:
 * only with their key, model, prices and monthly limit, which the resume
 * settings hold. Nothing is ticked by default; an empty list turns all off.
 */
export const saveAiWorkloads = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { workloads: string[] }) => d)
  .handler(async ({ context, data }) => {
    const v = validAiWorkloads(data.workloads);
    if (!v.ok) return v;
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const { error } = await (context.supabase as any)
      .from("profile")
      .update({ ai_workloads: v.workloads })
      .eq("user_id", context.userId);
    return error ? { ok: false as const, message: error.message } : { ok: true as const };
  });
