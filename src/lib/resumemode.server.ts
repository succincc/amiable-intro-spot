// ============================================================================
// resumemode.server.ts: the one reader of the member's resume and connected-
// provider settings (moved out of resumemode.functions.ts resumeModeStatus,
// GENESIS GEN-PANEL, so the Connected Intelligence section reads the same
// rows the Resumes card did). With the member's own session only.
// ============================================================================
import type { ResumeMode } from "@/lib/resumemode";
import { premiumProvider } from "@/lib/resumemode";

/** The person's settings, whether a key is saved (never the key), and this month's premium spend. */
export async function readResumeModeStatus(supabase: unknown) {
  // Newer than the generated types.
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const sb = supabase as any;
  const { data: p, error } = await sb.from("profile").select("*").limit(1).maybeSingle();
  if (error) return { ok: false as const, message: error.message };
  const { data: k } = await sb.from("user_keys").select("openai_key").limit(1).maybeSingle();
  // Newer column (migration 20261213100000): asked on its own, so a database without it still answers.
  const { data: ka } = await sb.from("user_keys").select("anthropic_key").limit(1).maybeSingle();
  const start = new Date();
  start.setUTCDate(1);
  start.setUTCHours(0, 0, 0, 0);
  const { data: used, error: usedError } = await sb
    .from("resume_usage")
    .select("cost_usd, input_tokens, output_tokens")
    .gte("at", start.toISOString())
    .limit(5000);
  const rows = (used ?? []) as {
    cost_usd: number;
    input_tokens: number;
    output_tokens: number;
  }[];
  return {
    ok: true as const,
    mode: (p?.tailor_resumes === false ? "original" : (p?.resume_mode ?? "smart")) as ResumeMode,
    scope: (p?.premium_scope ?? "every") as "every" | "strongest",
    capUsd: Number(p?.premium_cap_usd ?? 0),
    model: (p?.premium_model as string | null) ?? null,
    priceIn: Number(p?.premium_price_in ?? 0),
    priceOut: Number(p?.premium_price_out ?? 0),
    keySaved: Boolean(k?.openai_key),
    // The member's own Anthropic Console key (never the key); which one the chosen model is written on.
    anthropicKeySaved: Boolean(ka?.anthropic_key),
    provider: premiumProvider(p?.premium_model as string | null),
    // NEXUS 3: what the member's own paid key may also write when the free models cannot; none by default.
    aiWorkloads: (Array.isArray(p?.ai_workloads) ? p.ai_workloads : []) as string[],
    aiWorkloadsAvailable: Array.isArray(p?.ai_workloads),
    // Off for this service until an officially supported route is confirmed (docs/completion/st-resume.md).
    connectedAvailable: false,
    ledger: !usedError,
    spentThisMonthUsd:
      Math.round(rows.reduce((n, r) => n + Number(r.cost_usd || 0), 0) * 1e4) / 1e4,
    callsThisMonth: rows.length,
    tokensThisMonth: rows.reduce(
      (n, r) => n + Number(r.input_tokens || 0) + Number(r.output_tokens || 0),
      0,
    ),
  };
}
