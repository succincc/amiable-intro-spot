import { createServerFn } from "@tanstack/react-start";

import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

// ============================================================================
// connected.functions.ts: the "Connected Intelligence" settings section
// (GENESIS, GEN-PANEL). connected.ts says what it shows.
//
//   getConnectedIntelligence()            providers saved (never a key), the
//                                         paid provider, model, prices, monthly
//                                         limit, usage this month (by workload),
//                                         the workloads allowed and whether each
//                                         is ready, the resume mode
//   saveConnectedIntelligence({...})      workloads, resume mode, scope, limit,
//                                         model and prices, in one save, by the
//                                         rules the Resumes card used
//   revokeConnection({ provider })        gemini | groq | openai | anthropic |
//                                         all_paid | all: the saved key is
//                                         removed; the free method is used
//
// Keys are saved by the existing functions (aikey.functions.ts saveAiKey,
// saveBackupKey; resumemode.functions.ts saveOpenAiKey, saveAnthropicKey):
// each checks the key with its provider (spending nothing) and seals it.
// Everything is read and written with the member's own session (own row).
// ============================================================================

type Db = {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  from: (t: string) => any;
};
const missing = (e: { code?: string; message?: string } | null) =>
  !!e && (/^(42703|42P01|PGRST204|PGRST205)$/.test(String(e.code ?? "")) || /does not exist|schema cache|could not find/i.test(String(e.message ?? "")));

export const getConnectedIntelligence = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const sb = context.supabase as unknown as Db;
    const { readResumeModeStatus } = await import("@/lib/resumemode.server");
    const { connectedView } = await import("@/lib/connected");
    const s = await readResumeModeStatus(sb);
    if (!s.ok) return s;
    const { data: k } = await sb.from("user_keys").select("gemini_key, groq_key").limit(1).maybeSingle();
    const start = new Date();
    start.setUTCDate(1);
    start.setUTCHours(0, 0, 0, 0);
    // The workload column is newer (20261213120000): a database without it gives the totals only.
    const u = await sb.from("resume_usage").select("workload, cost_usd").gte("at", start.toISOString()).limit(5000);
    return {
      ok: true as const,
      view: connectedView(
        s as import("@/lib/connected").ResumeStatus,
        { gemini: Boolean(k?.gemini_key), groq: Boolean(k?.groq_key) },
        u.error ? null : (u.data ?? []),
      ),
    };
  });

export const saveConnectedIntelligence = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: import("@/lib/connected").ConnectedSave) => d ?? {})
  .handler(async ({ context, data }) => {
    const sb = context.supabase as unknown as Db;
    const { readResumeModeStatus } = await import("@/lib/resumemode.server");
    const { connectedSaveRow } = await import("@/lib/connected");
    const cur = await readResumeModeStatus(sb);
    if (!cur.ok) return cur;
    const v = connectedSaveRow(cur as import("@/lib/connected").ResumeStatus, data);
    if (!v.ok) return v;
    const { error } = await sb.from("profile").update(v.row).eq("user_id", context.userId);
    return error ? { ok: false as const, message: error.message } : { ok: true as const };
  });

export const revokeConnection = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { provider: string }) => ({ provider: String(d?.provider ?? "") }))
  .handler(async ({ context, data }) => {
    const sb = context.supabase as unknown as Db;
    const { revokeColumns } = await import("@/lib/connected");
    const cols = revokeColumns(data.provider);
    if (!cols) return { ok: false as const, message: "Choose a connection to remove." };
    // One column at a time: a database without a newer column still removes the rest.
    for (const c of cols) {
      const { error } = await sb
        .from("user_keys")
        .update({ [c]: null, updated_at: new Date().toISOString() })
        .eq("user_id", context.userId);
      if (error && !missing(error)) return { ok: false as const, message: error.message };
    }
    return { ok: true as const, removed: cols.length };
  });
