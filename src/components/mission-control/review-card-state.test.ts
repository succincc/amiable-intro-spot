import { describe, expect, it } from "vitest";
import type { ReviewItem } from "@/lib/review";
import { partitionReviewItems } from "./review-card-state";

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