import { describe, expect, it } from "vitest";

import { handlingOf, pageOf, reconcile, trimOptions, PAGE_MAX } from "./questionspage";

describe("the Questions page in three sections (questionspage.ts)", () => {
  it("puts software work in C and only the person's questions in A", () => {
    expect(handlingOf({ question: "Are you willing to relocate?", source: "question" })).toEqual({
      section: "A",
    });
    expect(
      handlingOf({ question: "Why do you want to work here? (cut", cut: true, source: "question" }),
    ).toEqual({ section: "C", work: "read-back" });
    expect(
      handlingOf({ question: "Years of experience", group: { onFile: true }, source: "question" }),
    ).toEqual({ section: "C", work: "recognition" });
    expect(
      handlingOf({ question: "How did you hear about this position?", source: "question" }),
    ).toEqual({ section: "C", work: "research" });
    // A fact about the person that happens to mention a referral stays the person's.
    expect(
      handlingOf({ question: "How did you hear about this position?", source: "fact" }),
    ).toEqual({ section: "A" });
  });

  it("pages never exceed the maximum and say where the next page starts", () => {
    const all = Array.from({ length: 120 }, (_, i) => i);
    expect(pageOf(all, 0, 20)).toMatchObject({ total: 120, offset: 0, next: 20 });
    expect(pageOf(all, 0, 500).items.length).toBe(PAGE_MAX);
    expect(pageOf(all, 110, 20)).toMatchObject({ offset: 110, next: null });
    expect(pageOf(all, 110, 20).items.length).toBe(10);
    expect(pageOf(all, -5, 0)).toMatchObject({ offset: 0 });
    expect(trimOptions(Array.from({ length: 15 }, (_, i) => `o${i}`))).toMatchObject({
      moreOptions: 3,
    });
  });

  it("reconciles unique questions, facts and applications: each group once", () => {
    const c = reconcile({
      attention: [
        { group: "fact:work_authorized", source: "fact", blocks: 40, frees: 10 },
        { group: "statement:terminated", source: "statement", blocks: 12, frees: 2 },
        { group: "q:years of python", source: "question", blocks: 5, frees: 5 },
        { group: "q:years of python", source: "question", blocks: 3, frees: 0 },
      ],
      handling: [{ group: "q:cut one" }, { group: "q:cut one" }],
      waitingApplications: 50,
      unlockedByShown: 20,
      partlyResolvedByShown: 15,
      waitingOnCut: 5,
      otherBlockers: 8,
      answeredStillWaiting: 2,
      confirmed: 9,
    });
    expect(c).toMatchObject({
      uniqueQuestions: 3,
      facts: 2,
      questions: 1,
      items: 4,
      handling: 1,
      confirmed: 9,
    });
    const a = c.applications;
    expect(
      a.sentWhenShownAnswered +
        a.partlyResolvedByShown +
        a.waitingOnReadBack +
        a.waitingOnOther +
        a.answeredStillWaiting,
    ).toBe(a.waiting);
  });
});
