import { describe, expect, it } from "vitest";

import { actionableKeys } from "./questionsbadge.server";

describe("the Questions badge counts what the page asks the person now, once each", () => {
  const base = {
    workAuth: { authorized: "Yes" as const, sponsorship: "No" as const },
    availabilityRead: true,
    availabilityConfirmedAt: "2026-12-03T00:00:00Z",
    standing: [
      { key: "drug_screen", value: "Yes" },
      { key: "relative_employers", value: "none" },
    ],
    reviewEntries: [],
    remaining: [],
  };
  it("nothing left: zero, however many parked postings and wordings there are", () => {
    expect(actionableKeys(base)).toEqual([]);
  });
  it("one fact asked by many wordings, already answered since the pass, the engine's own work: none counted", () => {
    expect(
      actionableKeys({
        ...base,
        remaining: [
          { ask: "fact:needs_sponsorship", layer: "yours", answeredSincePass: true },
          { ask: "q:end date year", layer: "recognition" },
          { ask: "q:employer address", layer: "researchable" },
        ],
      }),
    ).toEqual([]);
  });
  it("each thing once: the same key from two sources is one", () => {
    expect(
      actionableKeys({
        ...base,
        workAuth: { authorized: "Yes", sponsorship: null },
        availabilityConfirmedAt: null,
        standing: [
          { key: "drug_screen", value: null },
          { key: "relative_employers", value: null },
        ],
        reviewEntries: [
          { key: "fact:needs_sponsorship", source: "fact" },
          { key: "statement:relatives", source: "statement" },
          { key: "q:something", source: "question" },
        ],
        remaining: [
          { ask: "fact:needs_sponsorship", layer: "yours" },
          { ask: "q:are you a citizen of the united states", layer: "yours" },
          { ask: "standing:drug_screen", layer: "yours" },
        ],
      }),
    ).toEqual([
      "availability:profile",
      "fact:needs_sponsorship",
      "q:are you a citizen of the united states",
      "standing:drug_screen",
      "standing:relative_employers",
    ]);
  });
  it("a part that could not be read counts nothing", () => {
    expect(
      actionableKeys({
        workAuth: null,
        availabilityRead: false,
        availabilityConfirmedAt: null,
        standing: null,
        reviewEntries: null,
        remaining: null,
      }),
    ).toEqual([]);
  });
});
