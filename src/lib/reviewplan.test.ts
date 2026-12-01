import { describe, expect, it } from "vitest";
import { greedyConfirmations } from "./reviewplan";

describe("greedyConfirmations", () => {
  it("takes the item that frees the most first, counts what each frees, and never frees a posting behind an account", () => {
    const plan = {
      blocking: [
        { keys: ["statement:resume_complete"], account: false },
        { keys: ["statement:resume_complete"], account: false },
        { keys: ["statement:resume_complete", "profile:needs_sponsorship"], account: false },
        { keys: ["profile:needs_sponsorship"], account: false },
        { keys: ["q:a"], account: true },
      ],
      covers: [
        {
          key: "fact:needs_sponsorship",
          keys: ["profile:needs_sponsorship"],
          source: "fact",
          reason: "default_fact",
          sensitive: true,
          cut: false,
        },
        {
          key: "statement:resume_complete",
          keys: ["statement:resume_complete"],
          source: "statement",
          reason: "statement",
          sensitive: false,
          cut: false,
        },
        {
          key: "q:a",
          keys: ["q:a"],
          source: "question",
          reason: "blocking",
          sensitive: false,
          cut: false,
        },
      ],
    };
    const r = greedyConfirmations(plan);
    expect(r.steps.map((s) => [s.key, s.frees, s.freedSoFar])).toEqual([
      ["statement:resume_complete", 2, 2],
      ["fact:needs_sponsorship", 2, 4],
      ["q:a", 0, 4],
    ]);
    expect(r.freeable).toBe(4);
    expect(r.waiting).toBe(5);
  });
  it("is empty without a plan", () => {
    expect(greedyConfirmations(undefined)).toEqual({ steps: [], freeable: 0, waiting: 0 });
  });
});
