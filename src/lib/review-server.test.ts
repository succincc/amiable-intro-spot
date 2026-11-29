// review.server.ts against a stand-in for the person's own session: what is
// written, where, and that it says it is the person's; that a database
// without the review's migration still takes a parked question's answer the
// way it always did, and refuses the rest; that only an optional item can
// be skipped. Made-up rows only.
import { describe, expect, it } from "vitest";
import * as Q from "./questionnaire";
import { FACTS, forQuestionnaire } from "./review";
import { saveReviewItem, type Db } from "./review.server";

type Row = Record<string, unknown>;
type Write = { table: string; op: string; values: unknown; ids?: unknown };

/** A session over in-memory tables, as much of the client as the server uses. */
function fake(tables: Record<string, Row[]>, opts: { migrated: boolean }) {
  const writes: Write[] = [];
  const missing = (cols: string, table: string) =>
    !opts.migrated && (table === "review_marks" || /provenance/.test(cols));
  const NOT_THERE = { message: "column does not exist", code: "42703" };
  const from = (table: string) => {
    let rows = [...(tables[table] ?? [])];
    let cols = "";
    let head = false;
    let write: Write | null = null;
    const q = {
      select(c: string, o?: { head?: boolean }) {
        cols = c;
        head = !!o?.head;
        return q;
      },
      eq(k: string, v: unknown) {
        rows = rows.filter((r) => r[k] === v);
        return q;
      },
      is(k: string, v: unknown) {
        rows = rows.filter((r) => (r[k] ?? null) === v);
        return q;
      },
      in(k: string, v: unknown[]) {
        if (write) write.ids = v;
        rows = rows.filter((r) => v.includes(r[k]));
        return q;
      },
      order: () => q,
      limit: () => q,
      range: (a: number, b: number) => {
        rows = rows.slice(a, b + 1);
        return q;
      },
      maybeSingle: () => Promise.resolve({ data: rows[0] ?? null, error: null }),
      update(values: Row) {
        write = { table, op: "update", values };
        return q;
      },
      upsert(values: Row) {
        write = { table, op: "upsert", values };
        return q;
      },
      then(res: (v: unknown) => unknown) {
        const vals = (write?.values ?? {}) as Row;
        if (
          write &&
          (missing(Object.keys(vals).join(","), table) ||
            (table === "review_marks" && !opts.migrated))
        )
          return Promise.resolve({ error: NOT_THERE }).then(res);
        if (write) {
          writes.push(write);
          return Promise.resolve({ error: null }).then(res);
        }
        if (missing(cols, table))
          return Promise.resolve({ data: null, error: NOT_THERE }).then(res);
        return Promise.resolve(
          head ? { count: rows.length, error: null } : { data: rows, error: null },
        ).then(res);
      },
    };
    return q;
  };
  return { db: { from } as Db, writes };
}

const profile = (): Row => {
  const p: Row = { id: 1 };
  for (const [f, s] of Object.entries(FACTS)) p[f] = s.default;
  return p;
};
const tables = (): Record<string, Row[]> => ({
  profile: [profile()],
  jobs: [
    {
      id: "j1",
      company: "Example Co",
      status: "needs_help",
      help_reason: "incomplete",
      applied_at: null,
      last_error: "Filled 9 fields. Stopped before clicking: Desired hours (per week)",
    },
  ],
  answers: [
    {
      id: "a1",
      q_key: Q.engineQKey("Desired hours (per week)"),
      question: "Desired hours (per week)",
      answer: "",
      confirmed: false,
      options: [],
    },
    {
      id: "a2",
      q_key: "can you work weekends",
      question: "Can you work weekends?",
      answer: "Yes",
      confirmed: true,
      generated: false,
      options: [],
    },
  ],
  review_marks: [],
});

describe("saving a review item", () => {
  it("answers a parked question as the person's, and without the migration as it always did", async () => {
    const after = fake(tables(), { migrated: true });
    expect(
      await saveReviewItem(after.db, {
        key: "q:desired hours per week",
        answer: "30",
        skip: false,
      }),
    ).toMatchObject({ ok: true, saved: 1 });
    expect(after.writes).toEqual([
      {
        table: "answers",
        op: "update",
        values: { answer: "30", confirmed: true, generated: false, provenance: "person" },
        ids: ["a1"],
      },
    ]);
    const before = fake(tables(), { migrated: false });
    expect(
      await saveReviewItem(before.db, {
        key: "q:desired hours per week",
        answer: "30",
        skip: false,
      }),
    ).toMatchObject({ ok: true, saved: 1 });
    expect(before.writes).toEqual([
      {
        table: "answers",
        op: "update",
        values: { answer: "30", confirmed: true, generated: false },
        ids: ["a1"],
      },
    ]);
  });

  it("confirms a default fact as it stands with a mark alone, and one changed on the profile too", async () => {
    const s = fake(tables(), { migrated: true });
    expect(
      await saveReviewItem(s.db, { key: "fact:work_authorized", answer: "Yes", skip: false }),
    ).toMatchObject({ ok: true });
    expect(
      s.writes.map((w) => [
        w.table,
        w.op,
        (w.values as Row)["value"] ?? (w.values as Row)["work_authorized"],
      ]),
    ).toEqual([["review_marks", "upsert", "Yes"]]);
    const t = fake(tables(), { migrated: true });
    await saveReviewItem(t.db, { key: "fact:willing_to_relocate", answer: "yes", skip: false });
    expect(t.writes.map((w) => [w.table, w.op])).toEqual([
      ["profile", "update"],
      ["review_marks", "upsert"],
    ]);
    expect(t.writes[0]?.values).toEqual({ willing_to_relocate: "Yes" });
  });

  it("confirms an answer on file as the person's, changing it only where they said otherwise", async () => {
    const key = "a:can you work weekends | ";
    const s = fake(tables(), { migrated: true });
    expect(await saveReviewItem(s.db, { key, answer: "Yes", skip: false })).toMatchObject({
      ok: true,
      saved: 1,
    });
    expect(s.writes).toEqual([
      {
        table: "answers",
        op: "update",
        values: { provenance: "person", confirmed: true, generated: false },
        ids: ["a2"],
      },
    ]);
    const t = fake(tables(), { migrated: true });
    await saveReviewItem(t.db, { key, answer: "No", skip: false });
    expect(t.writes[0]?.values).toEqual({
      answer: "No",
      provenance: "person",
      confirmed: true,
      generated: false,
    });
  });

  it("skips only what is the person's to leave, and refuses the review's own saves before the migration", async () => {
    const s = fake(tables(), { migrated: true });
    expect(
      await saveReviewItem(s.db, { key: "fact:work_authorized", answer: "", skip: true }),
    ).toMatchObject({ ok: false });
    expect(await saveReviewItem(s.db, { key: "fact:gender", answer: "", skip: true })).toEqual({
      ok: true,
      saved: 0,
      reconsidered: 0,
    });
    expect(s.writes).toEqual([
      {
        table: "review_marks",
        op: "upsert",
        values: expect.objectContaining({ item: "fact:gender", state: "skipped", value: null }),
      },
    ]);
    const before = fake(tables(), { migrated: false });
    expect(
      await saveReviewItem(before.db, { key: "fact:work_authorized", answer: "Yes", skip: false }),
    ).toMatchObject({ ok: false });
    expect(
      await saveReviewItem(before.db, { key: "nothing", answer: "Yes", skip: false }),
    ).toMatchObject({ ok: false });
    expect(before.writes).toEqual([]);
  });

  it("saves a statement as one confirmed mark, and a held fact a parked posting waits on with its mark too", async () => {
    const base = tables();
    base["jobs"] = [
      ...(base["jobs"] ?? []),
      {
        id: "j2",
        company: "Acme Parts",
        status: "needs_help",
        help_reason: "incomplete",
        applied_at: null,
        last_error:
          "Filled 9 fields. Stopped before clicking: Have you ever been terminated from a job?",
      },
      {
        id: "j3",
        company: "Beta Foods",
        status: "needs_help",
        help_reason: "incomplete",
        applied_at: null,
        last_error:
          "Filled 9 fields. Stopped before clicking: Are you authorized to work in the United States?",
      },
    ];
    const s = fake(base, { migrated: true });
    expect(
      await saveReviewItem(s.db, { key: "statement:terminated", answer: "No", skip: false }),
    ).toMatchObject({ ok: true, saved: 1 });
    expect(s.writes).toEqual([
      {
        table: "review_marks",
        op: "upsert",
        values: expect.objectContaining({
          item: "statement:terminated",
          state: "confirmed",
          value: "No",
        }),
      },
    ]);
    expect(
      await saveReviewItem(s.db, { key: "statement:terminated", answer: "maybe", skip: true }),
    ).toMatchObject({ ok: false });
    // The held fact asked through the questionnaire's group: the same value,
    // so the mark is what settles it.
    const { saveGroupAnswer, loadReview } = await import("./review.server");
    const t = fake(base, { migrated: true });
    const { review } = await loadReview(t.db);
    expect(review.entries.find((e) => e.key === "fact:work_authorized")).toMatchObject({
      blocks: 1,
      frees: 1,
    });
    const qi = forQuestionnaire(base["profile"]?.[0] ?? null, []);
    const q = Q.buildQuestionnaire({
      jobs: base["jobs"] as Q.WaitingJob[],
      answers: base["answers"] as Q.AnswerRow[],
      profile: qi.profile,
      held: qi.held,
      statements: qi.statements,
    });
    const g = q.groups.find((x) => x.key === "profile:work_authorized");
    expect(g?.saveTo).toBe("profile");
    await saveGroupAnswer(t.db, g as Q.Group, "Yes");
    expect(t.writes.map((w) => [w.table, w.op, (w.values as Row)["item"] ?? null])).toEqual([
      ["profile", "update", null],
      ["review_marks", "upsert", "fact:work_authorized"],
    ]);
  });
});
