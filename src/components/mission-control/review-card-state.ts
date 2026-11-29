import type { ReviewItem } from "@/lib/review";

/** Blocking questions can still be answered before answer provenance is available. */
export function reviewItemDisabled(source: ReviewItem["source"], ready: boolean): boolean {
  return !ready && (source === "fact" || source === "statement" || source === "answer");
}
