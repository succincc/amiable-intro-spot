// ============================================================================
// reviewplan.ts: the smallest set of one-time confirmations that frees the
// most parked postings, from the review's plan (review.ts: what each item
// settles, and what each posting waits on, by key only).
//
// Greedy: each step takes the item that frees the most postings not yet
// freed (a posting is freed when every key it waits on is settled by the
// items taken), and among equals the one that settles the most keys still
// open. A posting waiting on an account or a human check is never freed by
// an answer. Pure; never a question's words or an answer.
// ============================================================================

export type PlanInput = {
  blocking: Array<{ keys: string[]; account: boolean }>;
  covers: Array<{
    key: string;
    keys: string[];
    source: string;
    reason: string;
    sensitive: boolean;
    cut: boolean;
  }>;
};

export type PlanStep = {
  key: string;
  source: string;
  reason: string;
  sensitive: boolean;
  frees: number;
  freedSoFar: number;
  blocks: number;
};

export function greedyConfirmations(
  plan: PlanInput | undefined,
  max = 50,
): { steps: PlanStep[]; freeable: number; waiting: number } {
  const blocking = (plan?.blocking ?? []).filter((b) => b.keys.length);
  const items = (plan?.covers ?? []).filter((c) => c.keys.length && !c.cut);
  const settled = new Set<string>();
  const freed = new Set<number>();
  const steps: PlanStep[] = [];
  const all = new Set(items.flatMap((c) => c.keys));
  const freeable = blocking.filter((b) => !b.account && b.keys.every((k) => all.has(k))).length;
  const used = new Set<string>();
  for (let n = 0; n < max; n++) {
    let best: {
      c: PlanInput["covers"][number];
      frees: number;
      open: number;
      blocks: number;
    } | null = null;
    for (const c of items) {
      if (used.has(c.key)) continue;
      const keys = new Set([...settled, ...c.keys]);
      let frees = 0;
      let blocks = 0;
      blocking.forEach((b, i) => {
        if (b.keys.some((k) => c.keys.includes(k))) blocks++;
        if (!freed.has(i) && !b.account && b.keys.every((k) => keys.has(k))) frees++;
      });
      const open = c.keys.filter((k) => !settled.has(k)).length;
      if (!open) continue;
      if (
        !best ||
        frees > best.frees ||
        (frees === best.frees &&
          (blocks > best.blocks || (blocks === best.blocks && open > best.open)))
      )
        best = { c, frees, open, blocks };
    }
    if (!best || (best.frees === 0 && best.blocks === 0)) break;
    used.add(best.c.key);
    for (const k of best.c.keys) settled.add(k);
    blocking.forEach((b, i) => {
      if (!freed.has(i) && !b.account && b.keys.every((k) => settled.has(k))) freed.add(i);
    });
    steps.push({
      key: best.c.key,
      source: best.c.source,
      reason: best.c.reason,
      sensitive: best.c.sensitive,
      frees: best.frees,
      freedSoFar: freed.size,
      blocks: best.blocks,
    });
  }
  return { steps, freeable, waiting: blocking.length };
}
