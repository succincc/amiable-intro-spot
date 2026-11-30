import { createServerFn } from "@tanstack/react-start";

import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import type { ReviewClass, ReviewCounts, ReviewItem } from "@/lib/review";
import type { Db, SaveResult } from "@/lib/review.server";

// ============================================================================
// review.functions.ts: the signed-in person's one-time onboarding review
// (review.ts), and saving what they say to an item of it.
//
// Read and written with the person's own session (own_rows): nobody sees,
// confirms or skips another's. What is saved, and where, is looked up again
// from the person's own rows by the item's key (review.server.ts).
// ============================================================================

export type ReviewResult = {
  /** False until the database holds who said each answer (migration 20261129110000): then only parked questions can be saved. */
  ready: boolean;
  items: ReviewItem[];
  /** Postings parked on a question for the person; more than answering the items shown sends (use unlockedByShown for that). */
  waitingPostings: number;
  /** Postings every one of whose questions is among the items shown (not cut short): answering them sends these. */
  unlockedByShown: number;
  /** Postings some of whose questions are shown, that also wait on something else (a cut-short or unshown question, a sign-in). */
  partlyResolvedByShown: number;
  /** Postings waiting only on questions the form cut short, which ApplyNow re-reads whole. */
  waitingOnCut: number;
  /** Postings none of whose blockers is shown here (a skipped fact or question, an account or human check). */
  otherBlockers: number;
  answeredStillWaiting: number;
  requiredToUnblock: number;
  facts: Record<string, ReviewClass>;
  counts: ReviewCounts;
  unverifiedFacts: { asserting: string[]; declining: string[] };
  answersOnUnverifiedFacts: number;
};

/** Everything the person's record says on their behalf that they have not said, most consequential first. */
export const listReview = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }): Promise<ReviewResult> => {
    const { loadReview } = await import("@/lib/review.server");
    const { publicItem } = await import("@/lib/review");
    const { review, ready } = await loadReview(context.supabase as unknown as Db);
    return {
      ready,
      items: review.entries.map(publicItem),
      waitingPostings: review.waitingPostings,
      unlockedByShown: review.unlockedByShown,
      partlyResolvedByShown: review.partlyResolvedByShown,
      waitingOnCut: review.waitingOnCut,
      otherBlockers: review.otherBlockers,
      answeredStillWaiting: review.answeredStillWaiting,
      requiredToUnblock: review.requiredToUnblock,
      facts: review.facts,
      counts: review.counts,
      unverifiedFacts: review.unverifiedFacts,
      answersOnUnverifiedFacts: review.answersOnUnverifiedFacts,
    };
  });

/**
 * Confirm one item (as it stands, or with another answer), or skip it where
 * it is the person's to leave. `reconsidered` is how many of their postings
 * the database sent back to the queue on it: only those whose every
 * outstanding question is then settled.
 */
export const saveReview = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { key: string; answer?: string; skip?: boolean }) => ({
    key: String(d?.key ?? "").slice(0, 700),
    answer: String(d?.answer ?? "").slice(0, 1000),
    skip: d?.skip === true,
  }))
  .handler(async ({ context, data }): Promise<SaveResult> => {
    const { saveReviewItem } = await import("@/lib/review.server");
    return saveReviewItem(context.supabase as unknown as Db, data);
  });
