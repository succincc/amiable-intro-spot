import { afterEach, describe, expect, it } from "vitest";
import {
  answeredAt,
  forgetDispatches,
  readResolve,
  requestPass,
  SAVE_PASS_EVERY_MS,
} from "./resolveall.server";

type Rows = Record<string, unknown[]>;
function db(tables: Rows, writes: unknown[] = [], active = true) {
  return {
    // The signed-in person asked of the database whether they are active (activeperson.server.ts).
    rpc: (fn: string) =>
      Promise.resolve({ data: fn === "is_active_member" ? active : null, error: null }),
    from(t: string) {
      const rows = tables[t] ?? [];
      const q: Record<string, unknown> = {};
      for (const m of ["select", "eq", "is", "in", "order", "limit", "gte"]) q[m] = () => q;
      q["maybeSingle"] = () => Promise.resolve({ data: rows[0] ?? null, error: null });
      q["then"] = (f: (v: unknown) => unknown) =>
        Promise.resolve({ data: rows, error: null, count: rows.length }).then(f);
      q["update"] = (v: unknown) => (writes.push([t, "update", v]), q);
      q["insert"] = (v: unknown) => (
        writes.push([t, "insert", v]),
        Promise.resolve({ error: null })
      );
      return q;
    },
  };
}

const PASS_AT = "2026-12-03T01:00:00.000Z";
const item = (ask: string) => ({ ask, kind: "yes_no", label: ask, postings: 3, layer: "yours" });

describe("what the person answered after the pass is not theirs any more", () => {
  it("an item answered since the pass moves to ApplyNow's side; one answered before it stays theirs", async () => {
    const d = db({
      resolve_passes: [
        {
          source: "round",
          at: PASS_AT,
          remaining_count: 4,
          remaining: [
            item("fact:needs_sponsorship"),
            item("fact:work_authorized"),
            item("standing:how_heard"),
            item("standing:age_21"),
          ],
        },
      ],
      review_marks: [
        {
          item: "fact:needs_sponsorship",
          state: "confirmed",
          value: "No",
          at: "2026-12-03T02:00:00+00:00",
        },
        // answered before the pass, still asked: a different question (another country, a condition)
        {
          item: "fact:work_authorized",
          state: "confirmed",
          value: "Yes",
          at: "2026-12-02T20:00:00+00:00",
        },
      ],
      profile: [
        {
          standing_answers: {
            how_heard: { value: "Website", at: "2026-12-03T03:00:00Z" },
            age_21: { value: null, at: "2026-12-03T03:00:00Z" },
          },
        },
      ],
      jobs: [],
    });
    const r = await readResolve(d);
    const by = Object.fromEntries((r.last?.remaining ?? []).map((i) => [i.ask, i]));
    expect(r.last?.remaining.length).toBe(4); // never dropped
    expect(by["fact:needs_sponsorship"]?.answeredSincePass).toBe(true);
    expect(by["fact:needs_sponsorship"]?.layer).toBe("recognition");
    expect(by["standing:how_heard"]?.answeredSincePass).toBe(true);
    expect(by["fact:work_authorized"]?.answeredSincePass).toBeUndefined();
    expect(by["fact:work_authorized"]?.layer).toBe("yours");
    expect(by["standing:age_21"]?.layer).toBe("yours"); // removed answer: still theirs
  });

  it("a mark without a value, or a failed read, answers nothing", async () => {
    const m = await answeredAt(
      db({
        review_marks: [{ item: "fact:x", state: "confirmed", value: "", at: PASS_AT }],
        profile: [],
      }),
    );
    expect(m.size).toBe(0);
    const broken = {
      from: () => {
        throw new Error("down");
      },
    };
    await expect(answeredAt(broken)).rejects.toThrow();
  });
});

describe("a save starts the pass; saves close together start it once", () => {
  const env = { ...process.env };
  afterEach(() => {
    process.env = { ...env };
    forgetDispatches();
  });
  const now = new Date("2026-12-03T05:00:00Z");
  const fetchOk = (calls: unknown[]) =>
    (async (...a: unknown[]) => (calls.push(a), { status: 204 })) as unknown as typeof fetch;

  it("starts it and marks it asked", async () => {
    process.env["GITHUB_TOKEN"] = "t";
    process.env["GITHUB_REPO"] = "o/r";
    const calls: unknown[] = [];
    const writes: unknown[] = [];
    const ok = await requestPass(db({ resolve_passes: [] }, writes), null, {
      fromSave: true,
      now,
      fetchFn: fetchOk(calls),
    });
    expect(ok).toBe(true);
    expect(calls.length).toBe(1);
    expect(JSON.stringify(calls[0])).toContain('\\"event_type\\":\\"resolve\\"');
    expect(writes.length).toBe(1);
  });

  it("a pass asked for minutes ago and not yet landed is enough", async () => {
    process.env["GITHUB_TOKEN"] = "t";
    process.env["GITHUB_REPO"] = "o/r";
    const calls: unknown[] = [];
    const asked = new Date(now.getTime() - SAVE_PASS_EVERY_MS / 2).toISOString();
    const ok = await requestPass(
      db({ resolve_passes: [{ requested_at: asked, at: "1970-01-01T00:00:00Z" }] }),
      null,
      { fromSave: true, now, fetchFn: fetchOk(calls) },
    );
    expect(ok).toBe(true);
    expect(calls.length).toBe(0);
  });

  it("once that pass has landed, the next save starts another", async () => {
    process.env["GITHUB_TOKEN"] = "t";
    process.env["GITHUB_REPO"] = "o/r";
    const calls: unknown[] = [];
    const asked = new Date(now.getTime() - 60_000).toISOString();
    const landed = new Date(now.getTime() - 30_000).toISOString();
    await requestPass(db({ resolve_passes: [{ requested_at: asked, at: landed }] }), null, {
      fromSave: true,
      now,
      fetchFn: fetchOk(calls),
    });
    expect(calls.length).toBe(1);
  });

  it("a test account, or no token, never starts one", async () => {
    const calls: unknown[] = [];
    delete process.env["GITHUB_TOKEN"];
    expect(await requestPass(db({}), null, { fetchFn: fetchOk(calls) })).toBe(false);
    expect(calls.length).toBe(0);
  });
});

describe("who may start a pass, and how often (asr/life3 security assessment)", () => {
  const env = { ...process.env };
  afterEach(() => {
    process.env = { ...env };
    forgetDispatches();
  });
  const now = new Date("2026-12-03T05:00:00Z");
  const fetchOk = (calls: unknown[]) =>
    (async (...a: unknown[]) => (calls.push(a), { status: 204 })) as unknown as typeof fetch;
  const member = { sub: "00000000-0000-4000-8000-0000000000a1" };

  it("a held or revoked login starts nothing with the owner's token", async () => {
    process.env["GITHUB_TOKEN"] = "t";
    process.env["GITHUB_REPO"] = "o/r";
    const calls: unknown[] = [];
    expect(
      await requestPass(db({ resolve_passes: [] }, [], false), member, {
        now,
        fetchFn: fetchOk(calls),
      }),
    ).toBe(false);
    expect(calls.length).toBe(0);
  });

  it("the button pressed again while the last pass is on its way starts no second one", async () => {
    process.env["GITHUB_TOKEN"] = "t";
    process.env["GITHUB_REPO"] = "o/r";
    const calls: unknown[] = [];
    const asked = new Date(now.getTime() - 90_000).toISOString();
    const ok = await requestPass(
      db({ resolve_passes: [{ requested_at: asked, at: "1970-01-01T00:00:00Z" }] }),
      member,
      { now, fetchFn: fetchOk(calls) },
    );
    expect(ok).toBe(true);
    expect(calls.length).toBe(0);
  });

  it("a person starts at most one pass a minute, even when their own row says otherwise", async () => {
    process.env["GITHUB_TOKEN"] = "t";
    process.env["GITHUB_REPO"] = "o/r";
    const calls: unknown[] = [];
    for (let i = 0; i < 20; i++)
      await requestPass(db({ resolve_passes: [] }), member, {
        now: new Date(now.getTime() + i * 1000),
        fetchFn: fetchOk(calls),
      });
    expect(calls.length).toBe(1);
    await requestPass(db({ resolve_passes: [] }), member, {
      now: new Date(now.getTime() + 61_000),
      fetchFn: fetchOk(calls),
    });
    expect(calls.length).toBe(2);
    // Another person is not held up by the first.
    await requestPass(
      db({ resolve_passes: [] }),
      { sub: "00000000-0000-4000-8000-0000000000b2" },
      { now, fetchFn: fetchOk(calls) },
    );
    expect(calls.length).toBe(3);
  });
});
