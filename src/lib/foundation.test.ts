import { describe, expect, it } from "vitest";

import {
  UNIVERSAL_FOUNDATION,
  foundationAsked,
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
    // The pass's items but the complete-history statement (the owner's default of 5 Dec 2026 settles it), then the
    // universal facts it did not list.
    expect([s.ready, s.at, s.items.map((i) => i.ask)]).toEqual([
      true,
      "2026-12-03T10:00:00Z",
      ["standing:drug_screen", "profile:citizenship", "profile:date_of_birth"],
    ]);
    expect(s.items.slice(2).every((i) => i.universal && i.releases === 0 && i.atLeast)).toBe(true);
    // No pass yet (a new member): the universal facts, each once.
    expect((await readFoundation(db([]))).items.map((i) => i.ask)).toEqual(
      UNIVERSAL_FOUNDATION.map((u) => u.ask),
    );
    expect((await readFoundation(db(null, { message: "x" }))).ready).toBe(false);
  });

  it("lists a universal fact only until it is given (the date of birth by the profile)", () => {
    expect(withUniversal([], new Map(), false).map((i) => i.ask)).toEqual(["profile:date_of_birth"]);
    expect(withUniversal([], new Map(), true).map((i) => i.ask)).toEqual([]);
  });

  it("never asks what the owner's defaults answer (5 Dec 2026): the employment history statements, the consents, how-heard", () => {
    // Not one of them is a universal fact any more.
    expect(UNIVERSAL_FOUNDATION.map((u) => u.ask)).toEqual(["profile:date_of_birth"]);
    for (const k of [
      "unlisted_employers",
      "relative_employers",
      "relative_former_employers",
      "contact_employers",
      "ai_screening",
      "future_roles",
      "interview_recording",
      "accuracy_attestation",
      "how_heard",
    ])
      expect([k, foundationAsked(`standing:${k}`)]).toEqual([k, false]);
    expect(foundationAsked("standing:drug_screen")).toBe(true);
    // The age only while no date of birth is on file; the relatives statement never; the history only where unsettled.
    expect([foundationAsked("standing:age_21"), foundationAsked("standing:age_21", { dobOnFile: true })]).toEqual([true, false]);
    expect(foundationAsked("statement:relatives")).toBe(false);
    expect([
      foundationAsked("statement:resume_complete"),
      foundationAsked("statement:resume_complete", { historySettled: false }),
    ]).toEqual([false, true]);
  });

  it("asks the complete-history statement where the person said their resume is not complete, and the age with no date of birth", async () => {
    const pass = [{ source: "button", at: "2026-12-03T10:00:00Z", detail: { foundation: kept.concat([{ ask: "standing:age_21", label: "21?", postings: 2, alone: 2, in_order: 2, value: "Yes", releasable: 2, settled: 2 }]) } }];
    const db = (said: string | null, dob: string | null) => ({
      from: (t: string) => ({
        select: () => {
          const rows = t === "resolve_passes" ? pass : [];
          const one = { data: t === "profile" ? { date_of_birth: dob, standing_answers: null } : null, error: null };
          const marks = { data: said ? [{ item: "statement:resume_complete", state: "confirmed", value: said }] : [], error: null };
          const chain = { eq: () => chain, limit: async () => marks };
          return {
            limit: (n: number) => (t === "profile" && n === 1 ? { maybeSingle: async () => one } : Promise.resolve({ data: rows, error: null })),
            eq: () => chain,
          };
        },
      }),
    });
    const asks = async (said: string | null, dob: string | null) => (await readFoundation(db(said, dob))).items.map((i) => i.ask);
    expect(await asks("No", null)).toContain("statement:resume_complete");
    expect(await asks(null, null)).not.toContain("statement:resume_complete");
    expect(await asks(null, null)).toContain("standing:age_21");
    expect(await asks(null, "01/02/1990")).not.toContain("standing:age_21");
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
