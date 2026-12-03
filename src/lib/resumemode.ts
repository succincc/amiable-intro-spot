// The resume settings a request may save (resumemode.functions.ts), pure so it is tested.

export type ResumeMode = "original" | "smart" | "connected" | "premium";

const MODEL = /^[A-Za-z0-9._:-]{1,64}$/;

/** Pure: the settings a request may save, or why not. */
export function validResumeSettings(d: {
  mode?: string;
  scope?: string;
  capUsd?: number;
  model?: string | null;
  priceIn?: number;
  priceOut?: number;
}) {
  const mode = String(d.mode ?? "smart");
  if (!["original", "smart", "connected", "premium"].includes(mode))
    return { ok: false as const, message: "Choose one of the four ways." };
  const scope = d.scope === "strongest" ? "strongest" : "every";
  const cap = Number(d.capUsd ?? 0);
  if (!Number.isFinite(cap) || cap < 0 || cap > 500)
    return { ok: false as const, message: "The monthly limit is between $0 and $500." };
  const model = d.model == null || d.model === "" ? null : String(d.model).trim();
  if (model !== null && !MODEL.test(model))
    return { ok: false as const, message: "That model name has characters it cannot have." };
  const priceIn = Number(d.priceIn ?? 0);
  const priceOut = Number(d.priceOut ?? 0);
  if (![priceIn, priceOut].every((p) => Number.isFinite(p) && p >= 0 && p <= 1000))
    return {
      ok: false as const,
      message: "Prices are dollars per million tokens, between 0 and 1000.",
    };
  return {
    ok: true as const,
    // Mode A is the long-standing switch: the person's own resume, as it is.
    row: {
      tailor_resumes: mode !== "original",
      resume_mode: mode === "original" ? "smart" : mode,
      premium_scope: scope,
      premium_cap_usd: Math.round(cap * 100) / 100,
      premium_model: model,
      premium_price_in: priceIn,
      premium_price_out: priceOut,
    },
  };
}

/** Pure: the provider a premium model is written on — a Claude model on the person's Anthropic key, any other on their OpenAI key (resumemode.mjs readSettings). */
export function premiumProvider(model: string | null | undefined): "anthropic" | "openai" {
  return /^claude[-.]/i.test(String(model ?? "").trim()) ? "anthropic" : "openai";
}

/** Pure: whether a pasted key has the shape of an Anthropic Console (Developer API) key. */
export function anthropicKeyShape(key: string): boolean {
  return /^sk-ant-[A-Za-z0-9_-]{20,250}$/.test(String(key ?? "").trim());
}

/** The workloads a member may let their own paid key write when the free models cannot (NEXUS 3). Off unless ticked. */
export const AI_WORKLOADS = ["answers", "letters", "mail"] as const;
export type AiWorkload = (typeof AI_WORKLOADS)[number];

/** Pure: the workloads a request may save (unknown names refused, duplicates dropped), or why not. */
export function validAiWorkloads(
  list: unknown,
): { ok: true; workloads: AiWorkload[] } | { ok: false; message: string } {
  if (!Array.isArray(list)) return { ok: false, message: "Choose from the list." };
  const out: AiWorkload[] = [];
  for (const w of list) {
    if (!(AI_WORKLOADS as readonly string[]).includes(String(w)))
      return { ok: false, message: "Choose from the list." };
    if (!out.includes(w as AiWorkload)) out.push(w as AiWorkload);
  }
  return { ok: true, workloads: out };
}
