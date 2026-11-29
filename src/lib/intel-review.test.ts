// What the applier parks a posting on for the three former defaults
// (intel.mjs: the one missing fact, the posting's own question, the
// person's standing choice), as the panel reads it: each is a question for
// the person and none is taken for one of the profile's own facts; each
// reaches the review as the right kind of item; and saving the one missing
// fact keeps the person's answer theirs. Made-up rows only.
import { describe, expect, it } from "vitest";
import * as Q from "./questionnaire";
import { askableOf, PAY_FLOOR_QUESTION } from "./knowledge";
import { buildReview, FACTS } from "./review";
import { saveReviewItem, type Db } from "./review.server";
import { SELFID_CATEGORIES, SELFID_ITEM } from "./selfid";
// @ts-expect-error -- the engine's plain-JS copy
const requirements = await import("../../requirements.mjs");
// @ts-expect-error -- the engine's plain-JS copy
const knowledge = await import("../../knowledge.mjs");
// @ts-expect-error -- the engine's plain-JS copy
const selfid = await import("../../selfid.mjs");
// @ts-expect-error -- the engine's plain-JS copy
const pay = await import("../../pay.mjs");

type Row = Record<string, unknown>;
const posting = { id: "pa0001-aaaa", title: "Dock Lead", company: "Example Freight" };
const PER_POSTING: string = requirements.postingQuestion(posting);
const DEGREE: string = knowledge.canonicalQuestion("degree:bachelor", "");
const DEGREE_FIELD: string = knowledge.canonicalQuestion("degree:bachelor:account", "accounting");
const HIGH_SCHOOL: string = knowledge.canonicalQuestion("degree:highschool", "");
const YEARS: string = knowledge.canonicalQuestion("years:term:warehous", "warehouse");
const LICENCE: string = knowledge.canonicalQuestion("licence:driv", "driver's license");
const EACH_TIME: string = selfid.selfIdPostingQuestion("veteran", posting);

describe("what a posting waits on, as the panel reads it", () => {
  const items = [
    ...SELFID_CATEGORIES.map((c) => SELFID_ITEM[c]),
    pay.PAY_FLOOR_QUESTION as string,
    DEGREE,
    DEGREE_FIELD,
    HIGH_SCHOOL,
    YEARS,
    LICENCE,
    PER_POSTING,
    EACH_TIME,
  ];

  it("is a question for the person, never one of the profile's own facts, a statement or two questions in one", () => {
    expect(pay.PAY_FLOOR_QUESTION).toBe(PAY_FLOOR_QUESTION);
    for (const item of items) {
      const key = Q.questionKey(item, posting.company);
      expect([item, Q.forPerson(item)]).toEqual([item, true]);
      expect([item, Q.profileFieldFor(key)]).toEqual([item, null]);
      expect([item, Q.statementFor(key)]).toEqual([item, null]);
      expect([item, Q.conditionsOf(key)]).toEqual([item, null]);
      // Read back whole from a note, where it is one item among several.
      expect(
        Q.stopItems(`Filled 3 fields. Stopped before clicking: First thing; ${item}`)[1]?.item,
      ).toBe(item);
    }
  });

  it("comes down to one fact where it is one, and stays this posting's where it is that", () => {
    expect(askableOf(PAY_FLOOR_QUESTION)?.meaning).toBe("pay:floor");
    expect(askableOf(DEGREE)).toEqual(knowledge.askableOf(DEGREE));
    expect(askableOf(DEGREE)?.kind).toBe("yesno");
    expect(askableOf(DEGREE_FIELD)?.meaning).toBe("degree:bachelor:account");
    expect(askableOf(HIGH_SCHOOL)?.meaning).toBe("degree:highschool");
    expect(askableOf(YEARS)?.kind).toBe("number");
    expect(askableOf(LICENCE)?.kind).toBe("yesno");
    expect(askableOf(PER_POSTING, posting.company)).toBeNull();
    expect(askableOf(EACH_TIME, posting.company)).toBeNull();
  });
});

const profile = (): Row => {
  const p: Row = { id: 1, citizenship: "United States only", state: "NJ" };
  for (const [f, s] of Object.entries(FACTS)) p[f] = s.default;
  return p;
};
const marks = [
  "over_18",
  "can_background_check",
  "willing_to_relocate",
  "earliest_start",
  "veteran_status",
]
  .map((f) => ({ item: `fact:${f}`, state: "confirmed", value: String(FACTS[f]?.default) }))
  .concat(
    ["terminated", "restrictive_agreement", "debarment"].map((s) => ({
      item: `statement:${s}`,
      state: "confirmed",
      value: "No",
    })),
    [{ item: "statement:resume_complete", state: "confirmed", value: "Yes" }],
  );
const parked = (id: string, items: string): Q.WaitingJob => ({
  id,
  company: posting.company,
  status: "needs_help",
  help_reason: "incomplete",
  applied_at: null,
  confirm_state: null,
  last_error: `Filled 9 fields, but required items are still empty — submitting would be rejected. Stopped before clicking: ${items}`,
});

describe("the review asks for what a posting waits on", () => {
  const jobs = [
    parked("j1", YEARS),
    parked("j2", `${YEARS}; ${DEGREE}`),
    parked("j3", PAY_FLOOR_QUESTION),
    parked("j4", PER_POSTING),
    parked("j5", EACH_TIME),
  ];
  const review = () => buildReview({ profile: profile(), answers: [], jobs, marks, intel: true });

  it("asks each missing fact once, as a number or a yes or no, and the posting's own question as that employer's", () => {
    const waiting = review().entries.filter((e) => e.source === "question");
    const by = (key: string) => waiting.find((e) => e.key === key);
    expect(by("k:years:term:warehous")).toMatchObject({ kind: "number", blocks: 2, frees: 1 });
    expect(by("k:degree:bachelor")).toMatchObject({
      kind: "yesno",
      options: ["Yes", "No"],
      blocks: 1,
      question: DEGREE,
    });
    expect(by("k:pay:floor")).toMatchObject({
      kind: "number",
      blocks: 1,
      frees: 1,
      question: PAY_FLOOR_QUESTION,
    });
    const own = waiting.find((e) => e.question === PER_POSTING);
    expect(own).toMatchObject({ kind: "yesno", employer: posting.company, blocks: 1, frees: 1 });
    const each = waiting.find((e) => e.question === EACH_TIME);
    expect(each).toMatchObject({ employer: posting.company, sensitive: true, skippable: true });
    expect(waiting.length).toBe(5);
  });

  it("saves the one missing fact as the person's own answer and leaves it theirs", async () => {
    const writes: Array<{ table: string; op: string; values: Row }> = [];
    const tables: Record<string, Row[]> = {
      profile: [profile()],
      jobs: jobs as unknown as Row[],
      answers: [],
      review_marks: marks,
      candidate_knowledge: [{ summary: { intel: { on: true } } }],
    };
    const from = (table: string) => {
      let rows = [...(tables[table] ?? [])];
      let head = false;
      let write: { table: string; op: string; values: Row } | null = null;
      const q = {
        select(_c: string, o?: { head?: boolean }) {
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
          if (write) {
            writes.push(write);
            return Promise.resolve({ error: null }).then(res);
          }
          return Promise.resolve(
            head ? { count: rows.length, error: null } : { data: rows, error: null },
          ).then(res);
        },
      };
      return q;
    };
    const r = await saveReviewItem({ from } as Db, {
      key: "k:pay:floor",
      answer: "$41,600",
      skip: false,
    });
    expect(r.ok).toBe(true);
    // One row: the person's. No rule's answer written over it under the same words.
    expect(writes.map((w) => [w.table, w.values["provenance"], w.values["answer"]])).toEqual([
      ["answers", "person", "41600"],
    ]);
    expect(writes[0]?.values["question"]).toBe(PAY_FLOOR_QUESTION);

    writes.length = 0;
    const d = await saveReviewItem({ from } as Db, {
      key: "k:degree:bachelor",
      answer: "No",
      skip: false,
    });
    expect(d.ok).toBe(true);
    expect(
      writes.map((w) => [
        w.table,
        w.values["provenance"],
        w.values["answer"],
        w.values["question"],
      ]),
    ).toEqual([["answers", "person", "No", DEGREE]]);
  });
});
