import { describe, expect, it } from "vitest";

import { readResolve, readStanding, saveStanding } from "./resolveall.server";
import { STANDING_KEYS, standingValue, withStanding } from "./standing";

// A stand-in for the person's own session: tables as arrays, with the few
// query-builder calls these functions make.
function fakeDb(tables: Record<string, Record<string, unknown>[] | null>) {
  const updates: { table: string; patch: Record<string, unknown> }[] = [];
  const from = (table: string) => {
    const rows = tables[table];
    const q = {
      select: (_c?: string, opts?: { count?: string; head?: boolean }) => {
        const result = !rows
          ? { data: null, error: { message: "relation does not exist" }, count: null }
          : { data: rows, error: null, count: opts?.count ? rows.length : null };
        const chain = {
          ...result,
          eq: () => chain,
          in: () => chain,
          is: () => chain,
          limit: () => chain,
          maybeSingle: () =>
            Promise.resolve({ data: rows ? (rows[0] ?? null) : null, error: result.error }),
          then: (f: (v: typeof result) => unknown) => Promise.resolve(result).then(f),
        };
        return chain;
      },
      update: (patch: Record<string, unknown>) => {
        updates.push({ table, patch });
        return { eq: () => Promise.resolve({ error: rows === null ? { message: "no" } : null }) };
      },
      insert: () => Promise.resolve({ error: null }),
    };
    return q;
  };
  return { db: { from }, updates };
}

describe("standing answers", () => {
  it("keeps a value only of its own kind, and stamps when it was authorized", () => {
    expect(standingValue("drug_screen", "yes")).toBe("Yes");
    expect(standingValue("drug_screen", "maybe")).toBeNull();
    expect(standingValue("lift_pounds", "50")).toBe("50");
    expect(standingValue("lift_pounds", "-3")).toBeNull();
    const now = new Date("2026-12-01T03:00:00Z");
    const r = withStanding(
      { english: { value: "Yes", at: "2026-11-30T00:00:00Z" } },
      { drug_screen: "No", english: null },
      now,
    );
    expect(r).toEqual({
      ok: true,
      answers: { drug_screen: { value: "No", at: "2026-12-01T03:00:00.000Z" } },
    });
    expect(withStanding({}, { smoker: "No" }).ok).toBe(false);
    expect(withStanding({}, { background_check: "perhaps" }).ok).toBe(false);
  });
  it("lists every question with nothing assumed, and saves only what is given", async () => {
    const { db, updates } = fakeDb({ profile: [{ standing_answers: null }] });
    const s = await readStanding(db);
    expect(s.ready).toBe(true);
    expect(s.questions.map((q) => q.key)).toEqual(STANDING_KEYS);
    expect(s.questions.every((q) => q.value === null && q.at === null)).toBe(true);
    expect(await saveStanding(db, { answers: { reliable_transportation: "Yes" } })).toEqual({
      ok: true,
    });
    const patch = updates[0]?.patch ?? {};
    expect(Object.keys(patch)).toEqual(["standing_answers"]);
    const saved = patch["standing_answers"] as Record<string, { value: string }> | undefined;
    expect(saved?.["reliable_transportation"]?.value).toBe("Yes");
    expect((await saveStanding(db, { answers: { reliable_transportation: "sometimes" } })).ok).toBe(
      false,
    );
  });
  it("says it is not switched on without the migration", async () => {
    const { db } = fakeDb({ profile: null, resolve_passes: null, jobs: [] });
    expect((await saveStanding(db, { answers: { english: "Yes" } })).ok).toBe(false);
    expect((await readResolve(db)).ready).toBe(false);
  });
});

describe("resolve all", () => {
  it("shows the newest pass, and is pending until the button's result lands", async () => {
    const { db } = fakeDb({
      jobs: [{ id: 1 }, { id: 2 }],
      resolve_passes: [
        {
          source: "round",
          at: "2026-12-01T02:00:00Z",
          resolved: 5,
          released: 1,
          remaining_count: 1,
          remaining: [
            {
              ask: "standing:drug_screen",
              kind: "standing:drug_screen",
              label: "Drug screen?",
              options: [],
              postings: 3,
              frees_alone: 2,
            },
          ],
        },
        {
          source: "button",
          at: "1970-01-01T00:00:00Z",
          resolved: 0,
          released: 0,
          remaining_count: 0,
          remaining: [],
          requested_at: "2026-12-01T02:30:00Z",
        },
      ],
    });
    const r = await readResolve(db, new Date("2026-12-01T02:35:00Z"));
    expect(r.ready).toBe(true);
    expect(r.pending).toBe(true);
    expect(r.stalled).toBe(false);
    // apx/ux: a request whose result never landed is not pending for ever.
    const late = await readResolve(db, new Date("2026-12-01T03:30:00Z"));
    expect(late.pending).toBe(false);
    expect(late.stalled).toBe(true);
    expect(r.waitingPostings).toBe(2);
    expect(r.last?.source).toBe("round");
    expect(r.last?.released).toBe(1);
    expect(r.last?.remaining[0]).toEqual({
      ask: "standing:drug_screen",
      kind: "standing:drug_screen",
      label: "Drug screen?",
      options: [],
      postings: 3,
      freesAlone: 2,
      // apx/ans: a pass written before the ordered list has no order, and nothing is read as cut.
      freesInOrder: 0,
      freedSoFar: null,
      cut: false,
      // asr/rec: a pass kept before layers were written says "yours", as the page did.
      layer: "yours",
    });
  });

  it("apx/ans: reads the ordered one-time list (what each frees in order, freed so far, cut short shown)", async () => {
    const { db } = fakeDb({
      jobs: [],
      resolve_passes: [
        {
          source: "round",
          at: "2026-12-01T17:00:00Z",
          resolved: 0,
          released: 0,
          remaining_count: 2,
          remaining: [
            { ask: "statement:resume_complete", kind: "statement:resume_complete", label: "Resume lists every employer", options: [], postings: 20, frees_alone: 12, frees_in_order: 12, freed_so_far: 12 },
            { ask: "q:are you 18", kind: "a question in its own words", label: "Are you at least 18 years of age and able to", options: [], postings: 2, frees_alone: 0, frees_in_order: 2, freed_so_far: 14, cut: true },
          ],
          requested_at: null,
        },
      ],
    });
    const r = await readResolve(db);
    expect(r.last?.remaining.map((e) => [e.freesInOrder, e.freedSoFar, e.cut])).toEqual([[12, 12, false], [2, 14, true]]);
    // asr/rec: the layer the pass wrote is kept; one it did not write, or a word that is no layer, reads "yours".
    expect(r.last?.remaining.map((e) => e.layer)).toEqual(["yours", "yours"]);
  });
});
