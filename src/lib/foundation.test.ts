import { describe, expect, it } from "vitest";

import {
  UNIVERSAL_FOUNDATION,
  UNIVERSAL_STANDING,
  foundationAsked,
  foundationItems,
  readFoundation,
  schoolDatesOnResume,
  selfIdChosen,
  withUniversal,
} from "./foundation.server";
import { foundationRequiredOpen } from "./foundation";
import { STANDING_DEFAULTS } from "./standing";

const STANDING_ASKS = UNIVERSAL_STANDING.map((k) => `standing:${k}`);
const SELFID_ASKS = ["selfid:gender", "selfid:race", "selfid:veteran", "selfid:disability", "selfid:orientation"];
// Owner, 6 Dec 2026: what two beta testers' applications stopped on most, asked once at setup.
const SETUP_ASKS = ["profile:citizenship", "availability:profile", "fact:willing_to_relocate", "statement:licences_complete"];

describe("school dates on the resume (asked once otherwise)", () => {
  it("is on file only where the first education line states a start and an end month and year", () => {
    expect(UNIVERSAL_STANDING).toContain("school_dates");
    expect(schoolDatesOnResume("EDUCATION\nB.A. Communications, Example University, Sep 2006 - May 2010")).toBe(true);
    expect(schoolDatesOnResume("Education:\nB.S. Biology | 09/2006 - 05/2010")).toBe(true);
    expect(schoolDatesOnResume("EDUCATION\nB.A. Communications, Example University, 2010")).toBe(false);
    expect(schoolDatesOnResume("EDUCATION\nB.A. Communications, Example University")).toBe(false);
    expect(schoolDatesOnResume("EXPERIENCE\nStore Manager, Jan 2018 - May 2022")).toBe(false);
    expect(schoolDatesOnResume(null)).toBe(false);
  });
});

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
    // (Self-identification is left out where the applier's following of it, or the profile, could not be read.)
    expect([s.ready, s.at, s.items.map((i) => i.ask)]).toEqual([
      true,
      "2026-12-03T10:00:00Z",
      [
        "standing:drug_screen",
        "profile:citizenship",
        ...STANDING_ASKS.filter((a) => a !== "standing:drug_screen"),
        "fact:earliest_start",
        ...SETUP_ASKS.filter((a) => a !== "profile:citizenship"),
        "profile:date_of_birth",
      ],
    ]);
    expect(s.items.slice(2).every((i) => i.universal && i.releases === 0 && i.atLeast)).toBe(true);
    // No pass yet (a new member): the universal facts, each once.
    expect((await readFoundation(db([]))).items.map((i) => i.ask)).toEqual(
      UNIVERSAL_FOUNDATION.map((u) => u.ask).filter((a) => !a.startsWith("selfid:")),
    );
    expect((await readFoundation(db(null, { message: "x" }))).ready).toBe(false);
  });

  it("lists a universal fact only until it is given (the date of birth by the profile)", () => {
    const off = { selfId: false };
    expect(withUniversal([], new Map(), false, off).map((i) => i.ask)).toEqual([...STANDING_ASKS, "fact:earliest_start", ...SETUP_ASKS, "profile:date_of_birth"]);
    expect(withUniversal([], new Map(), true, off).map((i) => i.ask)).toEqual([...STANDING_ASKS, "fact:earliest_start", ...SETUP_ASKS]);
    // Said already on the profile: never asked twice.
    const onFile = new Set(["profile:citizenship", "availability:profile", "fact:willing_to_relocate"]);
    expect(withUniversal([], new Map(), true, { ...off, onFile }).map((i) => i.ask)).toEqual([...STANDING_ASKS, "fact:earliest_start", "statement:licences_complete"]);
    // The start date only until it is on file (owner, 5 Dec 2026: Immediately, Two weeks, One month or Other).
    expect(withUniversal([], new Map(), true, { ...off, startOnFile: true }).map((i) => i.ask)).toEqual([...STANDING_ASKS, ...SETUP_ASKS]);
    // Owner's rule of 5 Dec 2026: a member whose résumé is not complete is asked for the other employers, first and once.
    expect(withUniversal([], new Map(), true, { ...off, startOnFile: true, askOthers: true }).map((i) => i.ask)).toEqual(["standing:unlisted_employers", ...STANDING_ASKS, ...SETUP_ASKS]);
    expect(withUniversal([], new Map([["standing:unlisted_employers", 1]]), true, { ...off, startOnFile: true, askOthers: true }).map((i) => i.ask)).toEqual([...STANDING_ASKS, ...SETUP_ASKS]);
    // A screening question answered (a standing answer on file) is not listed again.
    const answered = new Map([["standing:english", 1]]);
    expect(withUniversal([], answered, true, off).map((i) => i.ask)).not.toContain("standing:english");
  });

  it("Linda's report (5 Dec 2026): every screening question and self-identification choice is asked up front, once", () => {
    // The questions she was asked after onboarding, during discovery: every one is now a universal fact.
    for (const k of [
      "reliable_transportation",
      "drivers_license",
      "essential_functions",
      "lift_pounds",
      "english",
      "text_messages",
      "contact_employer",
      "drug_screen",
      "background_check",
    ])
      expect(UNIVERSAL_FOUNDATION.map((u) => u.ask)).toContain(`standing:${k}`);
    expect(UNIVERSAL_FOUNDATION.map((u) => u.ask)).toEqual(expect.arrayContaining(SELFID_ASKS));
    // Each once.
    const asks = UNIVERSAL_FOUNDATION.map((u) => u.ask);
    expect(new Set(asks).size).toBe(asks.length);
    // A new member (no pass), the applier following self-identification: all of them, each once.
    const all = withUniversal([], new Map(), false).map((i) => i.ask);
    expect(all).toEqual(asks);
    // A pass's own item is not listed a second time as a universal one.
    const fromPass = foundationItems(kept, new Map(), "2026-12-03T10:00:00Z");
    const merged = withUniversal(fromPass, new Map(), false).map((i) => i.ask);
    expect(merged.filter((a) => a === "standing:drug_screen")).toHaveLength(1);
    // A self-identification choice made (the review's record, a confirmed column, or a column changed) is not asked.
    const chosen = selfIdChosen(
      { gender: "Decline to self-identify", race_ethnicity: "Asian", veteran_status: "I am not a protected veteran" },
      new Map([["selfid:orientation", 1], ["fact:disability_status", 1]]),
    );
    expect([...chosen].sort()).toEqual(["selfid:disability", "selfid:orientation", "selfid:race"]);
    expect(withUniversal([], new Map(), true, { chosen }).map((i) => i.ask).filter((a) => a.startsWith("selfid:"))).toEqual([
      "selfid:gender",
      "selfid:veteran",
    ]);
  });

  it("reads a new member's list with self-identification where the applier follows it, without a choice already made", async () => {
    const one = (data: unknown) => ({ maybeSingle: async () => ({ data, error: null }) });
    const dbWith = (knowledge: unknown) => ({
      from: (t: string) => ({
        select: () => ({
          limit: (n: number) =>
            t === "resolve_passes"
              ? Promise.resolve({ data: [], error: null })
              : t === "candidate_knowledge"
                ? one(knowledge)
                : t === "profile" && n === 1
                  ? one({ date_of_birth: "1990-01-01", standing_answers: null })
                  : Promise.resolve({ data: [], error: null }),
          eq: () => {
            const chain = { eq: () => chain, limit: async () => ({ data: [], error: null }) };
            return chain;
          },
        }),
      }),
    });
    const selfIds = async (knowledge: unknown) =>
      (await readFoundation(dbWith(knowledge))).items.map((i) => i.ask).filter((a) => a.startsWith("selfid:"));
    // A new member: the applier has not reported yet (no row), and follows them by default: asked in onboarding.
    expect(await selfIds(null)).toEqual(SELFID_ASKS);
    // An applier that follows them: asked. One that says it does not (CANDIDATE_INTEL=0), or never said: not asked.
    expect(await selfIds({ summary: { intel: { on: true } } })).toEqual(SELFID_ASKS);
    expect(await selfIds({ summary: { intel: { on: false } } })).toEqual([]);
    expect(await selfIds({ summary: {} })).toEqual([]);
    const db = {
      from: (t: string) => ({
        select: () => ({
          limit: (n: number) =>
            t === "resolve_passes"
              ? Promise.resolve({ data: [], error: null })
              : t === "candidate_knowledge"
                ? one({ summary: { intel: { on: true } } })
                : t === "profile" && n === 1
                  ? one({ date_of_birth: "1990-01-01", standing_answers: { english: { value: "Yes", at: "2026-12-05T10:00:00Z" } }, gender: "Female" })
                  : Promise.resolve({ data: [], error: null }),
          eq: () => {
            const chain = { eq: () => chain, limit: async () => ({ data: [], error: null }) };
            return chain;
          },
        }),
      }),
    };
    const s = await readFoundation(db);
    expect(s.items.map((i) => i.ask)).toEqual([
      // (Their own gender on file: the pick for a form with no way to decline is never asked.)
      ...STANDING_ASKS.filter((a) => a !== "standing:english" && a !== "standing:gender_if_required"),
      "fact:earliest_start",
      ...SETUP_ASKS,
      ...SELFID_ASKS.filter((a) => a !== "selfid:gender"),
    ]);
  });

  it("onboarding's Continue waits for each screening question and self-identification choice, not the optional date of birth", () => {
    const items = withUniversal([], new Map(), false);
    // The school dates and the gender pick for a form with no way to decline are asked but never hold Continue.
    expect(foundationRequiredOpen(items)).toBe(STANDING_ASKS.length - 2 + SELFID_ASKS.length);
    expect(foundationRequiredOpen(items.filter((i) => i.ask === "profile:date_of_birth"))).toBe(0);
    // An item from a pass answered since it ran no longer holds Continue.
    const fromPass = foundationItems(kept, new Map([["standing:drug_screen", Date.parse("2026-12-03T11:00:00Z")]]), "2026-12-03T10:00:00Z");
    expect(foundationRequiredOpen(fromPass)).toBe(0);
    expect(foundationRequiredOpen([])).toBe(0);
  });

  it("never asks what the owner's defaults answer (5 Dec 2026): the employment history statements, the consents, how-heard", () => {
    // Not one of them is a universal fact, nor the age (the date of birth answers it).
    for (const k of [...Object.keys(STANDING_DEFAULTS), "age_21"])
      expect(UNIVERSAL_FOUNDATION.map((u) => u.ask)).not.toContain(`standing:${k}`);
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
