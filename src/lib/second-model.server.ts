// ============================================================================
// second-model.server.ts — a second free model for when the first is spent.
//
// The free model's allowance is per day and per key. On a busy day it is gone
// by late evening, and scoring then falls back to counting words, which marks
// good postings down: one morning 184 were set aside as "score below the
// review threshold" by the word counter alone. Groq gives a free allowance of
// its own on a key of its own, and speaks the plain chat protocol. Where a
// person has saved a Groq key, a request the first model cannot take is put
// to it. The runner does the same for the forms it fills (answers.mjs).
// ============================================================================

const BASE = "https://api.groq.com/openai/v1";
let chosen: string | null | undefined;

/** Which model to ask: the one named in the environment, or one Groq offers now. */
async function pickModel(apiKey: string): Promise<string | null> {
  const named = process.env["GROQ_MODEL"];
  if (named) return named;
  if (chosen !== undefined) return chosen;
  try {
    const res = await fetch(`${BASE}/models`, { headers: { Authorization: `Bearer ${apiKey}` }, signal: AbortSignal.timeout(10_000) });
    const body = (await res.json()) as { data?: Array<{ id?: string }> };
    const ids = (body.data ?? []).map((m) => String(m.id ?? "")).filter((id) => id && !/whisper|guard|tts|embed|vision|audio|image/i.test(id));
    chosen = ids.find((id) => /llama.*70b|versatile/i.test(id)) ?? ids[0] ?? null;
  } catch {
    chosen = null;
  }
  return chosen;
}

/**
 * What the second model last said when it did not answer: its status and
 * the name it gives the refusal, never the request. For the line a scoring
 * run leaves behind, so "not used" can be told from "used up".
 */
let lastRefusal = "";
export const secondRefusal = (): string => lastRefusal;

/** How long the second model last asked to be left alone, in seconds; 0 where it did not say. */
let lastWait = 0;
export const secondWait = (): number => lastWait;

/** Whether this looks like a Groq key at all. */
export const looksLikeSecondKey = (key: unknown): key is string => /^gsk_[A-Za-z0-9]{20,120}$/.test(String(key ?? "").trim());

/**
 * Ask the second model. Null where it has nothing to say; never throws.
 * What it is sent is de-identified first and put back after (deident.ts).
 */
export async function callSecond(opts: { prompt: string; apiKey: string; maxTokens?: number; temperature?: number; timeoutMs?: number; personal?: unknown; workload: import("@/lib/airouter").WorkloadName; questions?: readonly unknown[]; company?: string }): Promise<string | null> {
  // GENESIS (GEN-PANEL): the router's gate (airouter.ts), as callGemini. A
  // refused request is null here (this function never throws), with the
  // reason kept for secondRefusal().
  const { panelGate, GuardedRequest } = await import("@/lib/airouter");
  try {
    panelGate({ workload: opts.workload, ...(opts.questions ? { questions: opts.questions } : {}), ...(opts.company ? { company: opts.company } : {}), tier: 2 });
  } catch (e) {
    if (e instanceof GuardedRequest) {
      lastRefusal = `refused by the router: ${e.kind}`;
      return null;
    }
    throw e;
  }
  const { deidentify, reidentify, personalFacts, PLACEHOLDER_RULE } = await import("@/lib/deident");
  const d = deidentify(opts.prompt, personalFacts(opts.personal));
  const prompt = d.replaced ? `${PLACEHOLDER_RULE}\n\n${d.text}` : d.text;
  const text = await callSecondAsIs({ ...opts, prompt });
  return text === null ? null : reidentify(text, d.map);
}

async function callSecondAsIs(opts: { prompt: string; apiKey: string; maxTokens?: number; temperature?: number; timeoutMs?: number }): Promise<string | null> {
  if (!looksLikeSecondKey(opts.apiKey)) {
    lastRefusal = "the key on file is not shaped like a Groq key";
    return null;
  }
  const model = await pickModel(opts.apiKey);
  if (!model) {
    lastRefusal = "no model was offered to this key";
    return null;
  }
  try {
    const res = await fetch(`${BASE}/chat/completions`, {
      method: "POST",
      headers: { Authorization: `Bearer ${opts.apiKey}`, "Content-Type": "application/json" },
      body: JSON.stringify({ model, messages: [{ role: "user", content: opts.prompt }], max_tokens: Math.min(opts.maxTokens ?? 2048, 8000), temperature: opts.temperature ?? 0.2 }),
      signal: AbortSignal.timeout(Math.max(1_000, Math.min(opts.timeoutMs ?? 60_000, 60_000))),
    });
    if (!res.ok) {
      let named = "";
      try {
        const said = (await res.json()) as { error?: { code?: string; type?: string } };
        named = String(said.error?.code ?? said.error?.type ?? "").slice(0, 40);
      } catch {
        named = "";
      }
      lastRefusal = `HTTP ${res.status}${named ? ` ${named}` : ""}`;
      const after = Number(res.headers.get("retry-after") ?? "");
      lastWait = res.status === 429 && Number.isFinite(after) && after > 0 ? Math.min(after, 120) : 0;
      return null;
    }
    const body = (await res.json()) as { choices?: Array<{ message?: { content?: string } }> };
    const text = String(body.choices?.[0]?.message?.content ?? "").trim();
    if (!text) lastRefusal = "an empty answer";
    return text || null;
  } catch (e) {
    lastRefusal = String((e as Error)?.name ?? "failed").slice(0, 30);
    return null;
  }
}
