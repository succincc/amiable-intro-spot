import { describe, expect, it } from "vitest";
import type { ReviewItem } from "@/lib/review";
import { formatReviewHeadline, partitionReviewItems } from "./review-card-state";

function item(overrides: Partial<ReviewItem>): ReviewItem {
  return {
    key: "k",
    source: "question",
    reason: "blocking",
    provenance: "missing",
    question: "Question?",
    onFile: null,
    conflicting: false,
    kind: "text",
    options: [],
    sensitive: false,
    skippable: false,
    blocks: 1,
    frees: 1,
    uses: 0,
    employer: null,
    saveTo: "answer",
    profileField: null,
    statement: null,
    cut: false,
    wordings: 1,
    ...overrides,
  };
}

describe("partitionReviewItems", () => {
  it("groups cut-short questions and non-sensitive in-use answers separately from headline items", () => {
    const result = partitionReviewItems([
      item({ key: "q1", source: "question", cut: false }),
      item({ key: "q2", source: "question", cut: true }),
      item({ key: "a1", source: "answer", sensitive: false, cut: false }),
      item({ key: "a2", source: "answer", sensitive: true, cut: false }),
      item({ key: "s1", source: "statement", sensitive: false, cut: false }),
    ]);
    expect(result.main.map((i) => i.key)).toEqual(["q1", "a2", "s1"]);
    expect(result.inUseAnswers.map((i) => i.key)).toEqual(["a1"]);
    expect(result.cutItems.map((i) => i.key)).toEqual(["q2"]);
  });
});

describe("formatReviewHeadline", () => {
  it("shows unlocked count and partly resolved suffix with singular/plural agreement", () => {
    expect(formatReviewHeadline({ shownCount: 1, unlockedByShown: 1, partlyResolvedByShown: 1, waitingOnCut: 0, otherBlockers: 0 })).toEqual({
      headline: "Answering this 1 would send 1 application now; 1 more also needs something else first",
      detail: null,
    });
    expect(formatReviewHeadline({ shownCount: 3, unlockedByShown: 4, partlyResolvedByShown: 2, waitingOnCut: 0, otherBlockers: 0 })).toEqual({
      headline: "Answering these 3 would send 4 applications now; 2 more also need something else first",
      detail: null,
    });
  });

  it("handles zero unlocked and formats cut-short and other-blocker detail line", () => {
    expect(formatReviewHeadline({ shownCount: 2, unlockedByShown: 0, partlyResolvedByShown: 0, waitingOnCut: 1, otherBlockers: 3 })).toEqual({
      headline: "Answering these 2 sends no application on its own yet",
      detail: "1 waits only on questions the form cut short (ApplyNow re-reads them); 3 wait on things not listed here (a question you skipped, a sign-in or a human check)",
    });
  });

  it("falls back to N answers to give when unlockedByShown is not a number", () => {
    expect(formatReviewHeadline({ shownCount: 1, unlockedByShown: undefined })).toEqual({
      headline: "1 answer to give",
      detail: null,
    });
    expect(formatReviewHeadline({ shownCount: 5, unlockedByShown: null })).toEqual({
      headline: "5 answers to give",
      detail: null,
    });
  });
});