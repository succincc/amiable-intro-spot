// The person's standing choice for voluntary self-identification: the
// panel's reading held to the engine's (selfid.mjs) over one list of
// examples (loadtest/selfid-keys.json); the review asking for it once per
// category, only once the applier follows it (review.ts `intel`), never
// offered pre-chosen, skippable; and what saving one writes
// (review.server.ts). Made-up rows only.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import * as Q from "./questionnaire";
import { buildReview, FACTS, publicItem } from "./review";
import { loadIntel, saveReviewItem, type Db } from "./review.server";
import {
  SELFID,
  SELFID_ASK,
  SELFID_CATEGORIES,
  SELFID_DECLINE,
  SELFID_ITEM,
  declines,
  selfIdItemCategory,
  selfIdPrefs,
  selfIdSave,
  type SelfIdCategory,
  type SelfIdMark,
} from "./selfid";
// @ts-expect-error -- the engine's plain-JS copy
const engine = await import("../../selfid.mjs");

type Row = Record<string, unknown>;
const keys = JSON.parse(
  readFileSync(new URL("../../loadtest/selfid-keys.json", import.meta.url), "utf8"),
) as {
  prefs: Array<{ name: string; profile: Row; marks: SelfIdMark[]; expect: Row }>;
  save: Array<{ category: SelfIdCategory; answer: string; expect: unknown }>;
  items: Array<{ item: string; category: string | null }>;
};

describe("standing choices: the panel reads them as the engine does", () => {
  it("comes to the same choice per category from a profile row and the review's record", () => {
    expect(keys.prefs.length).toBeGreaterThanOrEqual(8);
    for (const c of keys.prefs) {
      expect([c.name, selfIdPrefs(c.profile, c.marks)]).toEqual([c.name, c.expect]);
      const { hispanic: _h, ...theirs } = engine.selfIdPrefs(c.profile, c.marks);
      expect([c.name, theirs]).toEqual([c.name, c.expect]);
    }
  });

  it("saves the same thing for an answer chosen in the review, and names the same items", () => {
    for (const c of keys.save) {
      expect([c.category, c.answer, selfIdSave(c.category, c.answer)]).toEqual([
        c.category,
        c.answer,
        c.expect,
      ]);
      expect([c.category, c.answer, engine.selfIdSave(c.category, c.answer)]).toEqual([
        c.category,
        c.answer,
        c.expect,
      ]);
    }
    for (const c of keys.items) {
      expect([c.item, selfIdItemCategory(c.item)]).toEqual([c.item, c.category]);
      expect([c.item, engine.selfIdItemCategory(c.item)]).toEqual([c.item, c.category]);
    }
  });

  it("holds the same categories, columns, defaults, choices and items, word for word", () => {
    expect([...SELFID_CATEGORIES]).toEqual(engine.SELFID_CATEGORIES);
    expect(SELFID).toEqual(engine.SELFID);
    expect(SELFID_ITEM).toEqual(engine.SELFID_ITEM);
    expect([SELFID_DECLINE, SELFID_ASK]).toEqual([engine.SELFID_DECLINE, engine.SELFID_ASK]);
    // Each column's default is the review's own (FACTS), which is held to the schema.
    for (const c of SELFID_CATEGORIES) {
      const f = SELFID[c].field;
      if (f) expect([f, SELFID[c].default]).toEqual([f, FACTS[f]?.default]);
    }
    for (const v of ["Decline to self-identify", "I do not want to answer", "Prefer not to say"])
      expect([v, declines(v), engine.declines(v)]).toEqual([v, true, true]);
    expect([declines("Female"), declines("I am not a protected veteran")]).toEqual([false, false]);
  });
});

type Write = { table: string; op: string; values: unknown };
/** A session over in-memory tables, as much of the client as the server uses. */
function fake(tables: Record<string, Row[]>) {
  const writes: Write[] = [];
  const from = (table: string) => {
    let rows = [...(tables[table] ?? [])];
    let head = false;
    let write: Write | null = null;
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
          // Kept, so that what is read next is what was written.
          if (table === "review_marks") {
            const v = write.values as Row;
            tables[table] = [...(tables[table] ?? []).filter((r) => r["item"] !== v["item"]), v];
          }
          return Promise.resolve({ error: null }).then(res);
        }
        return Promise.resolve(
          head ? { count: rows.length, error: null } : { data: rows, error: null },
        ).then(res);
      },
    };
    return q;
  };
  return { db: { from } as Db, writes };
}

const defaults = (): Row => {
  const p: Row = { id: 1, citizenship: "United States only", state: "NJ" };
  for (const [f, s] of Object.entries(FACTS)) p[f] = s.default;
  return p;
};
const confirmed = (item: string, value: string) => ({ item, state: "confirmed", value });
const facts = ["over_18", "can_background_check", "willing_to_relocate", "earliest_start"].map(
  (f) => confirmed(`fact:${f}`, String(FACTS[f]?.default)),
);
const parked = (id: string, items: string): Q.WaitingJob => ({
  id,
  company: "Example Freight",
  status: "needs_help",
  help_reason: "incomplete",
  applied_at: null,
  confirm_state: null,
  last_error: `Filled 9 fields, then the portal refused to move past this screen over: ${items}`,
});

describe("the review asks for a standing choice once per category", () => {
  const selfIdKeys = SELFID_CATEGORIES.map((c) => `selfid:${c}`);

  it("asks nothing new until the applier follows standing choices", () => {
    const r = buildReview({ profile: defaults(), answers: [], jobs: [], marks: facts });
    expect(r.entries.filter((e) => e.reason === "selfid_preference")).toEqual([]);
    // As before: the columns as facts to confirm.
    expect(r.entries.map((e) => e.key)).toEqual(
      expect.arrayContaining(["fact:veteran_status", "fact:gender", "fact:race_ethnicity"]),
    );
  });

  it("asks each category once, never pre-chosen, skippable, in place of the columns as facts", () => {
    const r = buildReview({
      profile: defaults(),
      answers: [],
      jobs: [],
      marks: facts,
      intel: true,
    });
    const mine = r.entries.filter((e) => e.reason === "selfid_preference");
    expect(mine.map((e) => e.key)).toEqual(selfIdKeys);
    for (const e of mine) {
      const item = publicItem(e);
      expect([
        item.key,
        item.source,
        item.onFile,
        item.sensitive,
        item.skippable,
        item.kind,
      ]).toEqual([item.key, "fact", null, true, true, "choice"]);
      expect(item.options.slice(0, 2)).toEqual([SELFID_DECLINE, SELFID_ASK]);
    }
    expect(mine[0]?.options).toEqual([SELFID_DECLINE, SELFID_ASK, "Male", "Female", "Non-binary"]);
    const asFacts = r.entries.filter((e) => e.key.startsWith("fact:")).map((e) => e.key);
    for (const f of ["veteran_status", "disability_status", "gender", "race_ethnicity"])
      expect(asFacts).not.toContain(`fact:${f}`);
  });

  it("asks no more of a category the person has chosen for, and counts the applications that wait", () => {
    const marks = [
      ...facts,
      confirmed("selfid:gender", "decline"),
      confirmed("selfid:race", "ask"),
      { item: "selfid:orientation", state: "skipped", value: null },
    ];
    const profile = { ...defaults(), veteran_status: "I am a protected veteran" };
    const jobs = [
      parked("j1", `${SELFID_ITEM.disability}; ${SELFID_ITEM.orientation}`),
      parked("j2", SELFID_ITEM.disability),
    ];
    const r = buildReview({ profile, answers: [], jobs, marks, intel: true });
    const mine = r.entries.filter((e) => e.reason === "selfid_preference");
    // Gender and race chosen, veteran their own words: not asked. Sexual
    // orientation was skipped, and is back because an application waits on it.
    expect(mine.map((e) => [e.key, e.blocks, e.frees])).toEqual([
      ["selfid:disability", 2, 1],
      ["selfid:orientation", 1, 0],
    ]);
    // Not also asked as the forms' own questions.
    expect(r.entries.filter((e) => e.source === "question")).toEqual([]);
    const idle = buildReview({ profile, answers: [], jobs: [], marks, intel: true });
    expect(idle.entries.filter((e) => e.reason === "selfid_preference").map((e) => e.key)).toEqual([
      "selfid:disability",
    ]);
  });

  it("reads whether the applier follows them from what it keeps each round", async () => {
    expect(await loadIntel(fake({}).db)).toBe(false);
    expect(await loadIntel(fake({ candidate_knowledge: [{ summary: { version: 1 } }] }).db)).toBe(
      false,
    );
    expect(
      await loadIntel(
        fake({ candidate_knowledge: [{ summary: { version: 1, intel: { on: true } } }] }).db,
      ),
    ).toBe(true);
    expect(
      await loadIntel(
        fake({ candidate_knowledge: [{ summary: { version: 1, intel: { on: "yes" } } }] }).db,
      ),
    ).toBe(false);
  });
});

describe("saving a standing choice", () => {
  const tables = (): Record<string, Row[]> => ({
    profile: [defaults()],
    jobs: [parked("j1", SELFID_ITEM.gender)],
    answers: [],
    review_marks: [...facts],
    candidate_knowledge: [{ summary: { version: 1, intel: { on: true } } }],
  });

  it("writes the review's record first, the column for an answer of theirs, and the item as a note names it", async () => {
    const t = tables();
    const { db, writes } = fake(t);
    const r = await saveReviewItem(db, { key: "selfid:gender", answer: "Female", skip: false });
    expect(r.ok).toBe(true);
    expect(writes.map((w) => [w.table, w.op])).toEqual([
      ["review_marks", "upsert"],
      ["profile", "update"],
      ["review_marks", "upsert"],
      ["answers", "upsert"],
    ]);
    expect(writes[0]?.values).toMatchObject({
      item: "selfid:gender",
      state: "confirmed",
      value: "own:Female",
    });
    expect(writes[1]?.values).toEqual({ gender: "Female" });
    expect(writes[2]?.values).toMatchObject({ item: "fact:gender", value: "Female" });
    expect(writes[3]?.values).toMatchObject({
      question: SELFID_ITEM.gender,
      answer: "Female",
      confirmed: true,
      provenance: "person",
    });
  });

  it("keeps 'ask me each time' in the review's record alone, and a decline as a decline", async () => {
    const a = fake(tables());
    expect(
      (await saveReviewItem(a.db, { key: "selfid:gender", answer: SELFID_ASK, skip: false })).ok,
    ).toBe(true);
    expect(a.writes.map((w) => w.table)).toEqual(["review_marks", "answers"]);
    expect(a.writes[0]?.values).toMatchObject({ item: "selfid:gender", value: "ask" });

    const d = fake(tables());
    expect(
      (await saveReviewItem(d.db, { key: "selfid:veteran", answer: SELFID_DECLINE, skip: false }))
        .ok,
    ).toBe(true);
    expect(d.writes[0]?.values).toMatchObject({ item: "selfid:veteran", value: "decline" });
    expect(d.writes[1]?.values).toEqual({ veteran_status: "I do not wish to answer" });

    const o = fake(tables());
    expect(
      (await saveReviewItem(o.db, { key: "selfid:orientation", answer: "Bisexual", skip: false }))
        .ok,
    ).toBe(true);
    expect(o.writes.map((w) => w.table)).toEqual(["review_marks", "answers"]);
    expect(o.writes[0]?.values).toMatchObject({ value: "own:Bisexual" });
  });

  it("takes only an answer the item offers; skipping is always allowed and chooses nothing", async () => {
    const bad = fake(tables());
    const r = await saveReviewItem(bad.db, {
      key: "selfid:gender",
      answer: "Whatever",
      skip: false,
    });
    expect(r).toEqual({ ok: false, message: "Choose one of the answers offered." });
    expect(bad.writes).toEqual([]);

    const t = tables();
    const s = fake(t);
    expect((await saveReviewItem(s.db, { key: "selfid:gender", answer: "", skip: true })).ok).toBe(
      true,
    );
    expect(s.writes.map((w) => [w.table, (w.values as Row)["state"]])).toEqual([
      ["review_marks", "skipped"],
    ]);
    expect(
      selfIdPrefs(t["profile"]?.[0] ?? null, t["review_marks"] as SelfIdMark[]).gender,
    ).toEqual({ choice: null, value: null });
  });

  it("is not offered while the applier says it does not follow standing choices", async () => {
    const t = tables();
    t["candidate_knowledge"] = [{ summary: { intel: { on: false } } }];
    const r = await saveReviewItem(fake(t).db, {
      key: "selfid:gender",
      answer: "Female",
      skip: false,
    });
    expect(r).toEqual({ ok: false, message: "That is no longer waiting for you." });
  });

  it("is kept for a new member the applier has not reported on yet (Linda's report: asked in onboarding)", async () => {
    const t = tables();
    t["candidate_knowledge"] = [];
    const r = await saveReviewItem(fake(t).db, {
      key: "selfid:gender",
      answer: "Female",
      skip: false,
    });
    expect(r.ok).toBe(true);
    expect((t["review_marks"] as SelfIdMark[]).find((m) => m.item === "selfid:gender")?.value).toBe("own:Female");
  });
});
