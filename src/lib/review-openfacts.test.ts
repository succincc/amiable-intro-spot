import { describe, expect, it } from "vitest";
import { buildReview, openFactNames, type Mark } from "./review";

// Onboarding reads the open facts from the profile and the marks only (openFactNames); they must be exactly the
// whole review's unverified and missing facts, whatever else the review holds.
const fromReview = (profile: Record<string, unknown> | null, marks: Mark[], now: Date) => {
  const r = buildReview({ profile, jobs: [], answers: [], marks, now } as never);
  return Object.entries(r.facts as Record<string, string>)
    .filter(([, v]) => v === "unverified" || v === "missing")
    .map(([k]) => k)
    .sort();
};

describe("openFactNames", () => {
  const now = new Date("2026-12-05T12:00:00Z");
  const cases: Array<[Record<string, unknown> | null, Mark[]]> = [
    [null, []],
    [{ full_name: "Tim Test", email: "tim@example.test" }, []],
    [
      { full_name: "Tim Test", email: "tim@example.test", phone: "7325550100", city: "Freehold", state: "NJ", work_authorized: "Yes", needs_sponsorship: "No", over_18: "Yes" },
      [
        { item: "fact:work_authorized", state: "confirmed", value: "Yes", at: "2026-12-05T00:00:00Z" },
        { item: "fact:needs_sponsorship", state: "confirmed", value: "No", at: "2026-12-05T00:00:00Z" },
      ] as Mark[],
    ],
  ];
  it("matches the whole review's open facts", () => {
    for (const [profile, marks] of cases) expect(openFactNames(profile, marks, now).sort()).toEqual(fromReview(profile, marks, now));
  });
});
