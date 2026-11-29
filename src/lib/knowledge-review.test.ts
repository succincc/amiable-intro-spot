// The onboarding review asks once for the one fact several waiting wordings
// come down to (review.ts with knowledge.ts), saves it as the person's and
// each wording from it as a rule's (review.server.ts), and counts those as
// derived afterwards; the person's knowledge summary is read as data
// (knowledge.server.ts). Made-up rows only.
import { describe, expect, it } from "vitest";
import * as Q from "./questionnaire";
import { buildReview, FACTS, publicItem } from "./review";
import { saveReviewItem, type Db } from "./review.server";
import { cleanSummary, loadKnowledge } from "./knowledge.server";

type Row = Record<string, unknown>;
type Write = { table: string; op: string; values: unknown; ids?: unknown };

/** A session over in-memory tables, as much of the client as the server uses. */
function fake(tables: Record<string, Row[]>, opts: { migrated: boolean }) {
  const writes: Write[] = [];
  const missing = (cols: string, table: string) =>
    !opts.migrated &&
    (table === "review_marks" || table === "candidate_knowledge" || /provenance/.test(cols));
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
      maybeSingle: () =>
        Promise.resolve(
          missing(cols, table)
            ? { data: null, error: NOT_THERE }
            : { data: rows[0] ?? null, error: null },
        ),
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

const profile = (extra: Row = {}): Row => {
  const p: Row = { id: 1 };
  for (const [f, s] of Object.entries(FACTS)) p[f] = s.default;
  return { ...p, ...extra };
};
const job = (id: string, stops: string, company = "Example Co"): Row => ({
  id,
  company,
  status: "needs_help",
  help_reason: "incomplete",
  applied_at: null,
  last_error: `Filled 9 fields. Stopped before clicking: ${stops}`,
});
const waiting = (id: string, question: string, options: string[] = []): Row => ({
  id,
  q_key: Q.engineQKey(question),
  question,
  answer: "",
  confirmed: false,
  options,
});
const tables = (): Record<string, Row[]> => ({
  profile: [profile()],
  jobs: [
    job("j1", "Do you have at least 3 years of SQL experience?"),
    job(
      "j2",
      "How many years of SQL experience do you have?; Do you have 5+ years of SQL experience?",
    ),
    job("j3", "Do you have at least 2 years of Python experience?"),
    job("j4", "Do you have at least 3 years of relevant experience?"),
  ],
  answers: [
    waiting("w1", "Do you have at least 3 years of SQL experience?"),
    waiting("w2", "How many years of SQL experience do you have?", [
      "1-2 years",
      "3-5 years",
      "6+ years",
    ]),
    waiting("w3", "Do you have 5+ years of SQL experience?"),
    waiting("w4", "Do you have at least 2 years of Python experience?"),
    waiting("w5", "Do you have at least 3 years of relevant experience?"),
  ],
  review_marks: [],
  candidate_knowledge: [],
});

describe("one fact asked once in the review", () => {
  it("asks the wordings of one fact as that fact, each skill apart, a judgment as written", () => {
    const t = tables();
    const r = buildReview({
      profile: t["profile"]![0]!,
      answers: t["answers"] as never,
      jobs: t["jobs"] as never,
      marks: [],
    });
    const qs = r.entries.filter((e) => e.source === "question");
    const sql = qs.find((e) => e.key === "k:years:term:sql");
    expect(sql).toMatchObject({
      question: "About you: how many years of experience do you have with SQL?",
      kind: "number",
      blocks: 2,
      wordings: 3,
      saveTo: "answer",
    });
    expect(qs.find((e) => e.key === "k:years:term:python")?.blocks).toBe(1);
    // Relevance is the employer's own judgment: asked as it was written.
    expect(qs.some((e) => e.key === "q:do you have at least 3 years of relevant experience")).toBe(
      true,
    );
    // What the panel sees carries nothing of how it is saved.
    expect(Object.keys(publicItem(sql!))).not.toContain("knowledge");
  });

  it("saves the person's answer as theirs and each wording it settles as a rule's, and leaves the rest waiting", async () => {
    const s = fake(tables(), { migrated: true });
    const out = await saveReviewItem(s.db, { key: "k:years:term:sql", answer: "4", skip: false });
    expect(out).toMatchObject({ ok: true, saved: 4 });
    expect(
      s.writes.map((w) => [
        w.op,
        (w.values as Row)["answer"],
        (w.values as Row)["provenance"],
        w.ids ?? (w.values as Row)["q_key"],
      ]),
    ).toEqual([
      ["upsert", "4", "person", "about you how many years of experience do you have with sql"],
      ["update", "Yes", "rule", ["w1"]],
      ["update", "No", "rule", ["w3"]],
      ["update", "4", "rule", ["w2"]],
    ]);
    // An answer that is not a number is refused, nothing written.
    const t = fake(tables(), { migrated: true });
    expect(
      await saveReviewItem(t.db, { key: "k:years:term:sql", answer: "a few", skip: false }),
    ).toMatchObject({ ok: false });
    expect(t.writes).toEqual([]);
  });

  it("counts a rule's answer that agrees with the person's as derived, never asks it again, and asks again one that does not", () => {
    const t = tables();
    const answers = [
      {
        id: "p1",
        q_key: "about you how many years of experience do you have with sql",
        question: "About you: how many years of experience do you have with SQL?",
        answer: "4",
        confirmed: true,
        provenance: "person",
      },
      {
        id: "r1",
        q_key: Q.engineQKey("Do you have at least 3 years of SQL experience?"),
        question: "Do you have at least 3 years of SQL experience?",
        answer: "Yes",
        confirmed: true,
        provenance: "rule",
      },
      {
        id: "r2",
        q_key: Q.engineQKey("Do you have 5+ years of SQL experience?"),
        question: "Do you have 5+ years of SQL experience?",
        answer: "Yes",
        confirmed: true,
        provenance: "rule",
      },
    ];
    const r = buildReview({
      profile: t["profile"]![0]!,
      answers: answers as never,
      jobs: [],
      marks: [],
    });
    expect(r.counts.answers.derived).toBe(1);
    expect(r.entries.map((e) => e.question)).toContain("Do you have 5+ years of SQL experience?");
    expect(r.entries.some((e) => e.key === "k:years:term:sql")).toBe(false);
  });

  it("asks years in all as the profile's own fact, with the wordings that come down to it", async () => {
    const t = tables();
    t["jobs"] = [
      job("j1", "Do you have at least 5 years of experience?"),
      job("j2", "How many years of experience do you have?"),
    ];
    t["answers"] = [
      waiting("w1", "Do you have at least 5 years of experience?"),
      waiting("w2", "How many years of experience do you have?"),
    ];
    const r = buildReview({
      profile: t["profile"]![0]!,
      answers: t["answers"] as never,
      jobs: t["jobs"] as never,
      marks: [],
    });
    const item = r.entries.find((e) => e.key === "k:years:total");
    expect(item).toMatchObject({
      saveTo: "profile",
      profileField: "years_experience",
      kind: "number",
      blocks: 2,
    });
    expect(
      r.entries.some(
        (e) => e.key === "q:profile:years_experience" || e.key === "profile:years_experience",
      ),
    ).toBe(false);
    const s = fake(t, { migrated: true });
    expect(
      await saveReviewItem(s.db, { key: "k:years:total", answer: "6", skip: false }),
    ).toMatchObject({ ok: true, saved: 2 });
    expect(
      s.writes.map((w) => [
        w.table,
        w.op,
        (w.values as Row)["years_experience"] ?? (w.values as Row)["answer"],
      ]),
    ).toEqual([
      ["profile", "update", "6"],
      ["answers", "update", "Yes"],
    ]);
  });
});

describe("the person's knowledge summary", () => {
  it("reads the kept summary as data, kept to its shape, with the facts waiting to be asked", async () => {
    const t = tables();
    t["candidate_knowledge"] = [
      {
        summary: {
          version: 1,
          verified: [
            { id: "x", label: "L".repeat(500), value: 3, evidence: ["e"], extra: "dropped" },
          ],
          derived: "not a list",
          unknown: [],
          missing: [],
          counts: { verified: 1, bad: "x" },
        },
        built_at: "2026-11-29T00:00:00Z",
      },
    ];
    const k = await loadKnowledge(fake(t, { migrated: true }).db);
    expect(k.ready).toBe(true);
    expect(k.builtAt).toBe("2026-11-29T00:00:00Z");
    expect(k.summary?.verified[0]).toEqual({
      id: "x",
      label: "L".repeat(160),
      value: "3",
      evidence: ["e"],
    });
    expect(k.summary?.derived).toEqual([]);
    expect(k.summary?.counts).toEqual({ verified: 1 });
    expect(k.askNow.map((a) => a.key).sort()).toEqual(["k:years:term:python", "k:years:term:sql"]);
    const before = await loadKnowledge(fake(tables(), { migrated: false }).db);
    expect(before).toMatchObject({ ready: false, summary: null });
    expect(cleanSummary("nonsense")).toBeNull();
  });
});
