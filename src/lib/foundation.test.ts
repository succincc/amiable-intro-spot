import { describe, expect, it } from "vitest";

import {
  UNIVERSAL_FOUNDATION,
  foundationItems,
  readFoundation,
  withUniversal,
} from "./foundation.server";

describe("foundation (Confirm these once)", () => {
  const kept = [
    {
      ask: "standing:drug_screen",
      label: "Drug screen?",
      postings: 40,
      alone: 3,
      in_order: 5,
      value: "Yes",
      releasable: 12,
      settled: 12,
    },
    {
      ask: "statement:resume_complete",
      label: "Work history complete?",
      postings: 300,
      alone: 90,
      in_order: 90,
      value: "Yes",
      releasable: 150,
      settled: 160,
      partial: true,
    },
    {
      ask: "profile:citizenship",
      label: "Citizenship",
      postings: 20,
      alone: 4,
      in_order: 4,
      value: null,
      releasable: null,
      settled: null,
    },
    { ask: "q:have you worked here", label: "an employer's own wording", postings: 9, alone: 9 },
  ];

  it("lists one-time items only, most released first, measured where the pass tried an answer", () => {
    const items = foundationItems(kept, new Map(), "2026-12-03T10:00:00Z");
    expect(items.map((i) => [i.ask, i.releases, i.measured, i.atLeast])).toEqual([
      ["statement:resume_complete", 150, true, true],
      ["standing:drug_screen", 12, true, false],
      ["profile:citizenship", 4, false, true],
    ]);
  });

  it("marks an item answered since the pass, never drops it", () => {
    const items = foundationItems(
      kept,
      new Map([["standing:drug_screen", Date.parse("2026-12-03T11:00:00Z")]]),
      "2026-12-03T10:00:00Z",
    );
    expect(items.find((i) => i.ask === "standing:drug_screen")?.answeredSincePass).toBe(true);
    expect(items.find((i) => i.ask === "statement:resume_complete")?.answeredSincePass).toBe(false);
  });

  it("reads the newest pass that has the list; nothing kept or a failed read is empty", async () => {
    const db = (rows: unknown[] | null, error: unknown = null) => ({
      from: (t: string) => ({
        select: () => ({
          limit: async () =>
            t === "resolve_passes" ? { data: rows, error } : { data: [], error: null },
          eq: () => ({ limit: async () => ({ data: [], error: null }) }),
        }),
      }),
    });
    const two = [
      { source: "round", at: "2026-12-03T11:00:00Z", detail: { byLayer: {} } },
      { source: "button", at: "2026-12-03T10:00:00Z", detail: { foundation: kept } },
    ];
    const s = await readFoundation(db(two));
    // The pass's three, then the universal facts it did not list (resume_complete is on its list).
    expect([s.ready, s.at, s.items.length]).toEqual([true, "2026-12-03T10:00:00Z", 8]);
    expect(s.items.slice(3).every((i) => i.universal && i.releases === 0 && i.atLeast)).toBe(true);
    // No pass yet (a new member): the universal facts, each once.
    expect((await readFoundation(db([]))).items.map((i) => i.ask)).toEqual(
      UNIVERSAL_FOUNDATION.map((u) => u.ask),
    );
    expect((await readFoundation(db(null, { message: "x" }))).ready).toBe(false);
  });

  it("lists a universal fact only until it is given (the date of birth by the profile)", () => {
    const answered = new Map([["standing:relative_employers", 1]]);
    expect(withUniversal([], answered, true).map((i) => i.ask)).toEqual([
      "standing:unlisted_employers",
      "statement:resume_complete",
      "standing:relative_former_employers",
      "standing:contact_employers",
    ]);
  });

  it("puts the complete history with its exceptions first", () => {
    const items = foundationItems(
      [
        { ask: "statement:resume_complete", postings: 300, alone: 190, releasable: 150 },
        { ask: "standing:unlisted_employers", postings: 300, alone: 190, releasable: 120 },
      ],
      new Map(),
      "2026-12-03T10:00:00Z",
    );
    expect(items[0]?.ask).toBe("standing:unlisted_employers");
  });
});
