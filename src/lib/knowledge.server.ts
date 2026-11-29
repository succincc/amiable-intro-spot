// ============================================================================
// knowledge.server.ts: what the record knows about the signed-in person
// (knowledge.mjs), read with their own session (own_rows): the summary the
// applier keeps in candidate_knowledge (migration 20261130140000) each
// round, and, live from the onboarding review (review.ts), the facts their
// waiting applications come down to, each asked once there.
//
// Nothing here answers anything or writes anything: saving one of those
// facts is the review's (saveReview).
// ============================================================================

import { loadReview, notThereYet, type Db } from "@/lib/review.server";

export type KnowledgeItem = {
  id: string;
  label: string;
  value?: string;
  why?: string;
  evidence?: string[];
};
export type KnowledgeSummary = {
  version: number;
  verified: KnowledgeItem[];
  derived: KnowledgeItem[];
  unknown: KnowledgeItem[];
  missing: Array<{ id: string; question: string; kind: string; asked: number }>;
  counts: Record<string, number>;
};
export type KnowledgeResult = {
  /** False until the database has candidate_knowledge (migration 20261130140000). */
  ready: boolean;
  /** When the applier last read the record; null before its first round with the table. */
  builtAt: string | null;
  summary: KnowledgeSummary | null;
  /** The facts waiting applications come down to, each one item of the review (its key, to save with saveReview). */
  askNow: Array<{
    key: string;
    question: string;
    kind: string;
    blocks: number;
    frees: number;
    wordings: number;
  }>;
};

const text = (v: unknown, n = 300) => String(v ?? "").slice(0, n);
const items = (v: unknown): KnowledgeItem[] =>
  (Array.isArray(v) ? v : []).slice(0, 80).map((x) => {
    const r = (x ?? {}) as Record<string, unknown>;
    const out: KnowledgeItem = { id: text(r["id"], 120), label: text(r["label"], 160) };
    if (r["value"] !== undefined) out.value = text(r["value"], 120);
    if (r["why"] !== undefined) out.why = text(r["why"], 300);
    if (Array.isArray(r["evidence"]))
      out.evidence = (r["evidence"] as unknown[]).slice(0, 8).map((e) => text(e, 240));
    return out;
  });

/** The summary as kept, read as data and kept to its shape. */
export function cleanSummary(raw: unknown): KnowledgeSummary | null {
  if (!raw || typeof raw !== "object") return null;
  const s = raw as Record<string, unknown>;
  const counts: Record<string, number> = {};
  for (const [k, v] of Object.entries((s["counts"] ?? {}) as Record<string, unknown>))
    if (typeof v === "number" && Number.isFinite(v)) counts[k.slice(0, 40)] = v;
  return {
    version: Number(s["version"]) || 0,
    verified: items(s["verified"]),
    derived: items(s["derived"]),
    unknown: items(s["unknown"]),
    missing: (Array.isArray(s["missing"]) ? (s["missing"] as unknown[]) : [])
      .slice(0, 20)
      .map((x) => {
        const r = (x ?? {}) as Record<string, unknown>;
        return {
          id: text(r["id"], 120),
          question: text(r["question"], 300),
          kind: text(r["kind"], 20),
          asked: Number(r["asked"]) || 0,
        };
      }),
    counts,
  };
}

export async function loadKnowledge(supabase: Db): Promise<KnowledgeResult> {
  const [{ data, error }, { review }] = await Promise.all([
    supabase.from("candidate_knowledge").select("summary,built_at").limit(1).maybeSingle(),
    loadReview(supabase),
  ]);
  const askNow = review.entries
    .filter((e) => e.knowledge)
    .map((e) => ({
      key: e.key,
      question: e.question,
      kind: e.kind,
      blocks: e.blocks,
      frees: e.frees,
      wordings: e.wordings,
    }));
  if (notThereYet(error)) return { ready: false, builtAt: null, summary: null, askNow };
  if (error) throw new Error(error.message);
  const row = (data ?? null) as { summary?: unknown; built_at?: string | null } | null;
  return {
    ready: true,
    builtAt: row?.built_at ?? null,
    summary: cleanSummary(row?.summary),
    askNow,
  };
}
