import { describe, expect, it } from "vitest";
import type { ReviewItem } from "@/lib/review";
import {
  correctable,
  formatReviewHeadline,
  keepAnsweredItems,
  partitionReviewItems,
  shouldAutosave,
} from "./review-card-state";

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
// Owner's decision of 5 Dec 2026 ("What we will say for you" and every confirm card like it): no "Save answer" or
// "Keep" buttons; a click saves, a typed answer saves on leaving the box or Enter, and the card stays.
describe("a confirm card keeps what was answered on it, where it was", () => {
  const a = item({ key: "fact:can_background_check", source: "fact", reason: "default_fact", kind: "yesno", options: ["Yes", "No"] });
  const b = item({ key: "fact:willing_to_relocate", source: "fact", reason: "default_fact", kind: "yesno", options: ["Yes", "No"] });
  const c = item({ key: "fact:earliest_start", source: "fact", reason: "default_fact", kind: "text" });
  it("an item answered here stays in its place after the list no longer has it; one answered elsewhere goes", () => {
    const first = keepAnsweredItems([], [a, b, c], {});
    expect(first.items.map((i) => i.key)).toEqual([a.key, b.key, c.key]);
    // b answered here (No): the refetched list drops it, the card keeps it where it was.
    const after = keepAnsweredItems(first.order, [a, c], { [b.key]: b });
    expect(after.items.map((i) => i.key)).toEqual([a.key, b.key, c.key]);
    // c answered somewhere else: gone.
    expect(keepAnsweredItems(after.order, [a], { [b.key]: b }).items.map((i) => i.key)).toEqual([a.key, b.key]);
    // A new item is added after the ones already shown.
    const d = item({ key: "fact:over_18", source: "fact", reason: "default_fact" });
    expect(keepAnsweredItems(after.order, [d, a, c], { [b.key]: b }).items.map((i) => i.key)).toEqual([a.key, b.key, c.key, d.key]);
  });
  it("a typed answer is saved once it says something new", () => {
    expect([shouldAutosave("", null), shouldAutosave("  ", null), shouldAutosave("Two weeks", null)]).toEqual([false, false, true]);
    expect([shouldAutosave("Two weeks ", "Two weeks"), shouldAutosave("One month", "Two weeks")]).toEqual([false, true]);
  });
  it("a fact, a statement or a self-identification choice can be answered again there; a question or a saved answer cannot", () => {
    expect([correctable(a), correctable(item({ key: "statement:terminated", source: "statement", reason: "statement" }))]).toEqual([true, true]);
    expect(correctable(item({ key: "selfid:gender", source: "fact", reason: "selfid_preference" }))).toBe(true);
    expect([correctable(item({ key: "q:can you work weekends" })), correctable(item({ key: "a:can you work weekends | yes,no", source: "answer", reason: "unverified_answer" }))]).toEqual([false, false]);
  });
});

describe("the confirm cards' source: no Save answer or Keep buttons", () => {
  it("are gone from What we will say for you, Confirm these once and the Questions editors", async () => {
    const { readFileSync } = await import("node:fs");
    const read = (f: string) => readFileSync(new URL(f, import.meta.url), "utf8");
    for (const f of ["./review-card.tsx", "./foundation-card.tsx", "./questions-editors.tsx", "./employment-statements-card.tsx"]) {
      const src = read(f);
      // As a button's words (in a comment, the decision is named).
      expect([f, /"Save answer"|>\s*(Save answer|Confirm answer)\s*<|Keep: \{/.test(src)]).toEqual([f, false]);
    }
    expect(read("./review-card.tsx")).toContain("These are all correct — confirm all");
    expect(read("./review-card.tsx")).toMatch(/onBlur=\{\(\) => \{ if \(shouldAutosave\(draft, lastSaved\)\) void submit\(draft\); \}\}/);
  });
});
