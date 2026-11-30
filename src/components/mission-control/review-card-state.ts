import type { ReviewItem } from "@/lib/review";

/** Blocking questions can still be answered before answer provenance is available. */
export function reviewItemDisabled(source: ReviewItem["source"], ready: boolean): boolean {
  return !ready && (source === "fact" || source === "statement" || source === "answer");
}

export type ReviewPartition = {
  main: ReviewItem[];
  inUseAnswers: ReviewItem[];
  cutItems: ReviewItem[];
};

/** Split visible review items into headline items, non-sensitive answers already in use, and cut-short questions. */
export function partitionReviewItems(items: ReviewItem[]): ReviewPartition {
  const main: ReviewItem[] = [];
  const inUseAnswers: ReviewItem[] = [];
  const cutItems: ReviewItem[] = [];
  for (const item of items) {
    if (item.cut === true) {
      cutItems.push(item);
    } else if (item.source === "answer" && item.sensitive === false) {
      inUseAnswers.push(item);
    } else {
      main.push(item);
    }
  }
  return { main, inUseAnswers, cutItems };
}

export type ReviewHeadlineCounts = {
  shownCount: number;
  unlockedByShown?: unknown;
  partlyResolvedByShown?: number;
  waitingOnCut?: number;
  otherBlockers?: number;
};

/** Build the review-card headline and optional muted breakdown from listReview counts. */
export function formatReviewHeadline(counts: ReviewHeadlineCounts): { headline: string; detail: string | null } {
  const n = counts.shownCount;
  if (typeof counts.unlockedByShown !== "number") {
    return { headline: `${n} ${n === 1 ? "answer" : "answers"} to give`, detail: null };
  }
  const m = counts.unlockedByShown;
  const k = counts.partlyResolvedByShown ?? 0;
  const c = counts.waitingOnCut ?? 0;
  const o = counts.otherBlockers ?? 0;
  const theseN = n === 1 ? "this 1" : `these ${n}`;
  let headline = m > 0
    ? `Answering ${theseN} would send ${m} ${m === 1 ? "application" : "applications"} now`
    : `Answering ${theseN} sends no application on its own yet`;
  if (k > 0) {
    headline += `; ${k} more also ${k === 1 ? "needs" : "need"} something else first`;
  }
  const parts: string[] = [];
  if (c > 0) {
    parts.push(`${c} ${c === 1 ? "waits" : "wait"} only on questions the form cut short (ApplyNow re-reads them)`);
  }
  if (o > 0) {
    parts.push(`${o} ${o === 1 ? "waits" : "wait"} on things not listed here (a question you skipped, a sign-in or a human check)`);
  }
  return { headline, detail: parts.length > 0 ? parts.join("; ") : null };
}
