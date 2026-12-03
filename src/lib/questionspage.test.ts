import { describe, expect, it } from "vitest";

import {
  groupAttention,
  handlingOf,
  pageOf,
  reconcile,
  trimOptions,
  PAGE_MAX,
  type PageItem,
} from "./questionspage";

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

  it("two wordings of one question are one group; different questions stay apart", () => {
    const item = (key: string, question: string, employer: string | null = null): PageItem => ({
      key,
      question,
      kind: "yesno",
      options: ["Yes", "No"],
      moreOptions: 0,
      value: null,
      version: "v",
      explicit: null,
      skippable: false,
      blocks: 1,
      frees: 1,
      employer,
      group: key,
    });
    const a = [
      item("q:1", "Are you legally authorized to work in the United States?"),
      item("q:2", "Are you authorized to work in the US?"),
      item("q:3", "How many years of Python experience do you have?"),
    ];
    groupAttention(
      a,
      new Map([
        ["q:1", ["j1"]],
        ["q:2", ["j2"]],
        ["q:3", ["j1"]],
      ]),
    );
    expect(a[0]?.group).toBe(a[1]?.group);
    expect(a[2]?.group).not.toBe(a[0]?.group);
    const c = reconcile({
      attention: a.map((x) => ({ group: x.group, source: "question", blocks: 1, frees: 1 })),
      handling: [],
      waitingApplications: 2,
      unlockedByShown: 2,
      partlyResolvedByShown: 0,
      waitingOnCut: 0,
      otherBlockers: 0,
      answeredStillWaiting: 0,
      confirmed: 0,
    });
    expect(c.uniqueQuestions).toBe(2);
    expect(c.items).toBe(3);
  });
});

describe("Yes before No (owner, 3 Dec)", () => {
  it("puts Yes first whatever order the form gave", () => {
    expect(trimOptions(["No", "Yes"]).options).toEqual(["Yes", "No"]);
    expect(trimOptions(["Yes", "No"]).options).toEqual(["Yes", "No"]);
    expect(trimOptions(["no", "YES"]).options).toEqual(["YES", "no"]);
  });
  it("keeps every other option in its place and each group in its order", () => {
    expect(trimOptions(["Select one", "No, I do not", "Yes, I do", "Prefer not to say"]).options).toEqual([
      "Select one",
      "Yes, I do",
      "No, I do not",
      "Prefer not to say",
    ]);
    expect(trimOptions(["No", "Yes - citizen", "Yes - permanent resident"]).options).toEqual([
      "Yes - citizen",
      "Yes - permanent resident",
      "No",
    ]);
  });
  it("leaves lists without both words alone, and never reads Yes/No inside a word", () => {
    expect(trimOptions(["Morning", "Night"]).options).toEqual(["Morning", "Night"]);
    expect(trimOptions(["None of these", "Yesterday"]).options).toEqual(["None of these", "Yesterday"]);
  });
});
