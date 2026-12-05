// ============================================================================
// connected.ts: the Connected Intelligence settings section (GENESIS,
// GEN-PANEL, 3 Dec 2026), pure. One view of what the member connected and
// allowed, built from the rows the existing settings already keep (no second
// store): user_keys (gemini_key, groq_key, openai_key, anthropic_key: sealed,
// own row; only whether each is saved ever reaches the browser), profile
// (resume_mode, premium_* settings, ai_workloads) and resume_usage (the
// member's own ledger). connected.functions.ts reads and saves them.
// ============================================================================
import { memberTierAllowed } from "@/lib/airouter";
import { AI_WORKLOADS, validAiWorkloads, validResumeSettings, type AiWorkload } from "@/lib/resumemode";

export type ProviderId = "gemini" | "groq" | "openai" | "anthropic";
export const PROVIDERS: ReadonlyArray<{ id: ProviderId; column: string; label: string; paid: boolean; what: string }> = [
  { id: "gemini", column: "gemini_key", label: "Google Gemini (free key)", paid: false, what: "Free: scoring, reply drafts, written-question drafts. Without one, the shared key is used while your autopilot is on." },
  { id: "groq", column: "groq_key", label: "Groq (free second key)", paid: false, what: "Free: asked only when the first free model is spent or busy." },
  { id: "openai", column: "openai_key", label: "OpenAI (your paid key)", paid: true, what: "Billed to you, within your monthly limit: premium resumes, and only the workloads you tick." },
  { id: "anthropic", column: "anthropic_key", label: "Anthropic (your paid key)", paid: true, what: "Billed to you, within your monthly limit: premium resumes with a claude- model, and only the workloads you tick." },
];

export type ResumeStatus = {
  ok: true;
  mode: string;
  scope: "every" | "strongest";
  capUsd: number;
  model: string | null;
  priceIn: number;
  priceOut: number;
  keySaved: boolean;
  anthropicKeySaved: boolean;
  provider: "openai" | "anthropic";
  aiWorkloads: string[];
  aiWorkloadsAvailable: boolean;
  ledger: boolean;
  spentThisMonthUsd: number;
  callsThisMonth: number;
  tokensThisMonth: number;
};

export type UsageRow = { workload?: string | null; cost_usd?: number | null };

export type ConnectedView = {
  providers: Array<{ id: ProviderId; label: string; paid: boolean; what: string; saved: boolean; inUse: boolean }>;
  /** The paid provider the chosen model is written on. */
  paidProvider: "openai" | "anthropic";
  model: string | null;
  prices: { inPerMillion: number; outPerMillion: number };
  limit: { monthlyUsd: number; spentUsd: number; remainingUsd: number; ledgerReadable: boolean };
  usage: { calls: number; tokens: number; byWorkload: Record<string, { calls: number; usd: number }> };
  workloads: Record<AiWorkload, { allowed: boolean; ready: boolean; why: string }>;
  workloadsAvailable: boolean;
  resume: { mode: string; scope: "every" | "strongest" };
};

/** The one view of the section. Pure. */
export function connectedView(s: ResumeStatus, keys: { gemini: boolean; groq: boolean }, usage: UsageRow[] | null): ConnectedView {
  const saved: Record<ProviderId, boolean> = { gemini: keys.gemini, groq: keys.groq, openai: s.keySaved, anthropic: s.anthropicKeySaved };
  const byWorkload: Record<string, { calls: number; usd: number }> = {};
  for (const r of usage ?? []) {
    const w = String(r.workload ?? "") || "resumes";
    const e = (byWorkload[w] ??= { calls: 0, usd: 0 });
    e.calls++;
    e.usd = Math.round((e.usd + Number(r.cost_usd || 0)) * 1e4) / 1e4;
  }
  const workloadOf: Record<AiWorkload, string> = { answers: "answer", letters: "cover", mail: "mail" };
  const workloads = {} as ConnectedView["workloads"];
  for (const w of AI_WORKLOADS) {
    const allowed = s.aiWorkloads.includes(w);
    const gate = memberTierAllowed({
      workload: workloadOf[w],
      aiWorkloads: s.aiWorkloads,
      keySaved: s.provider === "anthropic" ? s.anthropicKeySaved : s.keySaved,
      model: s.model,
      capUsd: s.capUsd,
      priceIn: s.priceIn,
      priceOut: s.priceOut,
      spentUsd: s.ledger ? s.spentThisMonthUsd : null,
      inputChars: 0,
      maxOutputTokens: 1,
    });
    workloads[w] = { allowed, ready: gate.ok, why: gate.ok ? "" : gate.why };
  }
  return {
    providers: PROVIDERS.map((p) => ({
      id: p.id,
      label: p.label,
      paid: p.paid,
      what: p.what,
      saved: saved[p.id],
      inUse: p.paid ? saved[p.id] && s.provider === p.id && s.capUsd > 0 : saved[p.id],
    })),
    paidProvider: s.provider,
    model: s.model,
    prices: { inPerMillion: s.priceIn, outPerMillion: s.priceOut },
    limit: {
      monthlyUsd: s.capUsd,
      spentUsd: s.spentThisMonthUsd,
      remainingUsd: Math.max(0, Math.round((s.capUsd - s.spentThisMonthUsd) * 1e4) / 1e4),
      ledgerReadable: s.ledger,
    },
    usage: { calls: s.callsThisMonth, tokens: s.tokensThisMonth, byWorkload },
    workloads,
    workloadsAvailable: s.aiWorkloadsAvailable,
    resume: { mode: s.mode, scope: s.scope },
  };
}

export type ConnectedSave = {
  workloads?: unknown;
  mode?: string;
  scope?: string;
  capUsd?: number;
  model?: string | null;
  priceIn?: number;
  priceOut?: number;
};

/**
 * The profile columns one save changes, each field validated by the rules
 * the Resumes card used (resumemode.ts), the rest kept as they are. Pure.
 */
export function connectedSaveRow(cur: ResumeStatus, d: ConnectedSave): { ok: true; row: Record<string, unknown> } | { ok: false; message: string } {
  const row: Record<string, unknown> = {};
  const touchesSettings = ["mode", "scope", "capUsd", "model", "priceIn", "priceOut"].some((k) => (d as Record<string, unknown>)[k] !== undefined);
  if (touchesSettings) {
    const v = validResumeSettings({
      mode: d.mode ?? cur.mode,
      scope: d.scope ?? cur.scope,
      capUsd: d.capUsd ?? cur.capUsd,
      model: d.model === undefined ? cur.model : d.model,
      priceIn: d.priceIn ?? cur.priceIn,
      priceOut: d.priceOut ?? cur.priceOut,
    });
    if (!v.ok) return v;
    Object.assign(row, v.row);
  }
  if (d.workloads !== undefined) {
    const w = validAiWorkloads(d.workloads);
    if (!w.ok) return w;
    row["ai_workloads"] = w.workloads;
  }
  if (!Object.keys(row).length) return { ok: false, message: "Nothing to save." };
  return { ok: true, row };
}

/** The user_keys columns a revoke clears. Pure. */
export function revokeColumns(provider: unknown): string[] | null {
  if (provider === "all_paid") return ["openai_key", "anthropic_key"];
  if (provider === "all") return PROVIDERS.map((p) => p.column);
  const p = PROVIDERS.find((x) => x.id === provider);
  return p ? [p.column] : null;
}

/**
 * Tim (beta, 5 Dec 2026): "the model should be automatic, not typed; the price fields are confusing". When a member
 * saves a paid key and has not chosen a model, prices and a monthly limit, these are set for them; all three stay
 * changeable under Advanced. Anthropic's from its own model table (claude-api reference, cached 2026-11-03). OpenAI's
 * pricing page could not be read from here and published figures disagree, so the higher one is used: spending is
 * estimated from these prices, so a high estimate only ever stops a member earlier, never lets them overspend.
 */
export const PAID_DEFAULTS: Record<"openai" | "anthropic", { model: string; priceIn: number; priceOut: number }> = {
  anthropic: { model: "claude-opus-5-5", priceIn: 4, priceOut: 20 },
  openai: { model: "gpt-5.5", priceIn: 5, priceOut: 30 },
};
/** The monthly limit set for a member who has not chosen one (dollars). */
export const DEFAULT_MONTHLY_USD = 5;

/** What to save when a paid key is connected: the provider's defaults where the member chose nothing, or null. Pure. */
export function autoPaidSettings(
  provider: string,
  cur: { model: string | null; inPerMillion: number; outPerMillion: number; monthlyUsd: number },
): ConnectedSave | null {
  if (provider !== "openai" && provider !== "anthropic") return null;
  const d = PAID_DEFAULTS[provider];
  // A model already chosen for this provider keeps its own prices; only what is missing is filled.
  const sameProvider = cur.model ? /^claude-/.test(cur.model) === (provider === "anthropic") : false;
  const out: ConnectedSave = {};
  if (!cur.model || !sameProvider) Object.assign(out, { model: d.model, priceIn: d.priceIn, priceOut: d.priceOut });
  else {
    if (!(cur.inPerMillion > 0)) out.priceIn = d.priceIn;
    if (!(cur.outPerMillion > 0)) out.priceOut = d.priceOut;
  }
  if (!(cur.monthlyUsd > 0)) out.capUsd = DEFAULT_MONTHLY_USD;
  return Object.keys(out).length ? out : null;
}
