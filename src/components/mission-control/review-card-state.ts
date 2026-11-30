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
