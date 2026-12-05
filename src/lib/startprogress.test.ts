// Home's "what ApplyNow is doing" stages (startprogress.ts): counts in, the
// three stages and their "about" estimates out; and the server read
// (startprogress.server.ts) on a stubbed database: counts only, selective
// reads, the member's own session, and the clock it picks.
import { describe, expect, it } from "vitest";

import { fakeDb, type FakeDb } from "./fakedb.testkit";
import type { JourneyDb } from "./journey.server";
import {
  aboutDuration,
  agoText,
  deriveStages,
  localMidnight,
  progressWindow,
  readingRate,
  rememberSample,
  type ProgressCounts,
} from "./startprogress";
import { readStartProgress } from "./startprogress.server";

const NOW = Date.parse("2026-12-05T15:00:00Z");
const ago = (min: number) => new Date(NOW - min * 60_000).toISOString();
const ZERO = {
  found: 0,
  unscored: 0,
  review: 0,
  skipped: 0,
  queued: 0,
  applying: 0,
  sent: 0,
  needsYou: 0,
};
const counts = (
  over: Partial<Omit<ProgressCounts, "jobs">> & { jobs?: Partial<ProgressCounts["jobs"]> } = {},
): ProgressCounts => ({
  asOf: new Date(NOW).toISOString(),
  window: "today",
  since: new Date(localMidnight(NOW, 300)).toISOString(),
  catchUp: null,
  applyRound: null,
  ...over,
  jobs: { ...ZERO, ...(over.jobs ?? {}) },
});
const reading = (over: Partial<NonNullable<ProgressCounts["catchUp"]>> = {}) => ({
  status: "running",
  read: 1240,
  total: 2403,
  left: 1163,
  found: 380,
  startedAt: ago(40),
  endedAt: null,
  ...over,
});
const lines = (c: ProgressCounts, prev?: Parameters<typeof deriveStages>[1]) =>
  deriveStages(c, prev).stages.map((s) => [s.state, s.line, s.estimate]);

describe("the stages after START", () => {
  it("just pressed START, nothing read yet: a friendly starting line, the rest up next, every estimate 'about'", () => {
    const p = deriveStages(counts());
    expect(p.sinceText).toBe("Today");
    expect(p.stages.map((s) => s.title)).toEqual(["Finding jobs", "Checking fit", "Applying"]);
    expect(lines(counts())).toEqual([
      [
        "active",
        "Starting up — your first employers are being read now.",
        "First postings usually show up within about an hour.",
      ],
      [
        "waiting",
        "Starts as soon as postings arrive.",
        "Usually within about 15 minutes of them arriving.",
      ],
      [
        "waiting",
        "Starts once good fits are found.",
        "First applications usually go out within about an hour of the first good fits.",
      ],
    ]);
    for (const s of p.stages) {
      expect(s.estimate ?? "").not.toMatch(/\b(will|guarantee|promise)\b/i);
      expect(s.link).toBeNull();
    }
  });

  it("catching up: boards read of all, postings so far, and the time left at the average pace since it began", () => {
    const c = counts({
      window: "start",
      since: ago(40),
      catchUp: reading(),
      jobs: { found: 380, unscored: 260, skipped: 70, review: 5 },
    });
    const p = deriveStages(c);
    expect(p.sinceText).toBe("Started 40 min ago");
    // 1,240 boards in 40 minutes is 31 a minute; 1,163 left is about 37.5 minutes, said as about 40.
    expect(lines(c)).toEqual([
      [
        "active",
        "Reading 1,240 of 2,403 employer job boards · 380 matching postings so far",
        "About 40 min left at the current pace.",
      ],
      [
        "active",
        "120 checked · 45 good fits · 260 waiting · 5 for your yes · 70 not a fit",
        "Waiting postings are usually checked within about 15 minutes.",
      ],
      [
        "waiting",
        "Good fits found; applying starts with the next round.",
        "First applications usually go out within about an hour of the first good fits.",
      ],
    ]);
    expect(p.stages[0]?.link).toEqual({ to: "/jobs", label: "See postings" });
  });

  it("uses the pace observed between refreshes where boards were read in between", () => {
    const c = counts({ window: "start", since: ago(40), catchUp: reading() });
    // 100 boards in the last 5 minutes: 20 a minute, so 1,163 left is about an hour.
    const prev = { at: NOW - 5 * 60_000, read: 1140, startedAt: ago(40) };
    expect(deriveStages(c, { prev }).stages[0]?.estimate).toBe(
      "About an hour left at the current pace.",
    );
    // A sample of another catch-up, or one with nothing read since, falls back to the average.
    expect(deriveStages(c, { prev: { ...prev, startedAt: ago(500) } }).stages[0]?.estimate).toBe(
      "About 40 min left at the current pace.",
    );
    expect(deriveStages(c, { prev: { ...prev, read: 1240 } }).stages[0]?.estimate).toBe(
      "About 40 min left at the current pace.",
    );
    expect(readingRate(reading({ read: 0 }), NOW)).toBeNull();
  });

  it("catching up with nothing read yet: the starting line and how many boards wait", () => {
    const c = counts({
      window: "start",
      since: ago(2),
      catchUp: reading({ read: 0, found: 0, left: 2403, startedAt: ago(2) }),
    });
    expect(lines(c)[0]).toEqual([
      "active",
      "Starting up — your first employers are being read now.",
      "2,403 employer job boards to read; time left shows once the first are read.",
    ]);
    // Paused between rounds (a status other than running or done): said, without a pace.
    const paused = counts({
      window: "start",
      since: ago(90),
      catchUp: reading({ status: "error", startedAt: ago(90) }),
    });
    expect(lines(paused)[0]).toEqual([
      "active",
      "Reading 1,240 of 2,403 employer job boards · 380 matching postings so far",
      "Paused; reading picks up on the next round, usually within about an hour.",
    ]);
  });

  it("caught up and applying: done, at work and what waits on the person", () => {
    const c = counts({
      window: "start",
      since: ago(300),
      catchUp: reading({
        status: "done",
        read: 2403,
        left: 0,
        found: 412,
        startedAt: ago(300),
        endedAt: ago(30),
      }),
      applyRound: { status: "running", processed: 3, startedAt: ago(20), endedAt: null },
      jobs: {
        found: 412,
        unscored: 0,
        review: 2,
        skipped: 380,
        queued: 5,
        applying: 1,
        sent: 3,
        needsYou: 1,
      },
    });
    const p = deriveStages(c);
    expect(p.sinceText).toBe("Started about 5 hours ago");
    expect(lines(c)).toEqual([
      [
        "done",
        "Read all 2,403 employer job boards · 412 matching postings",
        "Now watching them for new postings.",
      ],
      ["done", "412 checked · 30 good fits · 2 for your yes · 380 not a fit", null],
      [
        "active",
        "1 in progress · 3 sent · 1 needs you · 5 lined up",
        "About 2 minutes each; lined-up postings go in this round or the next.",
      ],
    ]);
    expect(p.stages[2]?.link).toEqual({ to: "/applications", label: "See applications" });
  });

  it("today, without a catch-up: watching the employers, and a round left 'running' long ago is not at work", () => {
    const c = counts({
      applyRound: { status: "running", processed: 0, startedAt: ago(180), endedAt: null },
      jobs: { found: 42, unscored: 0, skipped: 30, queued: 4, sent: 2, needsYou: 3 },
    });
    expect(lines(c)).toEqual([
      ["done", "Watching your employers · 42 new postings today", null],
      ["done", "42 checked · 12 good fits · 30 not a fit", null],
      [
        "waiting",
        "2 sent · 3 need you · 4 lined up",
        "The next round usually starts within a few hours.",
      ],
    ]);
    // Running for days, nothing new yet today: never "starting up".
    expect(
      lines(
        counts({
          applyRound: { status: "done", processed: 2, startedAt: ago(200), endedAt: ago(170) },
        }),
      )[0],
    ).toEqual([
      "active",
      "Watching your employers · no new postings yet today",
      "Busy employers are read about every hour, quieter ones less often.",
    ]);
    // Everything checked, nothing a fit: said plainly; all sent and nothing waiting: done.
    expect(lines(counts({ jobs: { found: 9, skipped: 9 } }))[2]).toEqual([
      "waiting",
      "No good fits yet; applying starts when one is found.",
      null,
    ]);
    expect(lines(counts({ jobs: { found: 3, sent: 1 } }))[2]).toEqual(["done", "1 sent", null]);
    expect(lines(counts({ jobs: { found: 3, queued: 1 } }))[2]?.[2]).toBe(
      "First applications usually go out within about an hour of the first good fits.",
    );
  });

  it("words durations and times as estimates", () => {
    expect([0.5, 4, 37.5, 61, 150, 2000].map((m) => aboutDuration(m * 60_000))).toEqual([
      "about a minute",
      "about 4 min",
      "about 40 min",
      "about an hour",
      "about 3 hours",
      "about a day or more",
    ]);
    expect([0.2, 12, 70, 300].map((m) => agoText(m * 60_000))).toEqual([
      "just now",
      "12 min ago",
      "about an hour ago",
      "about 5 hours ago",
    ]);
  });
});

describe("the clock", () => {
  it("counts from the catch-up's start within a day or while it reads, else from the member's midnight", () => {
    expect(progressWindow({ status: "done", startedAt: ago(300) }, NOW)).toEqual({
      window: "start",
      since: ago(300),
    });
    expect(progressWindow({ status: "running", startedAt: ago(30 * 60) }, NOW)).toEqual({
      window: "start",
      since: ago(30 * 60),
    });
    // Done more than a day ago: today, from midnight where the member is (UTC-5 here: 05:00Z).
    expect(progressWindow({ status: "done", startedAt: ago(26 * 60) }, NOW, 300)).toEqual({
      window: "today",
      since: "2026-12-05T05:00:00.000Z",
    });
    expect(progressWindow(null, NOW, 0)).toEqual({
      window: "today",
      since: "2026-12-05T00:00:00.000Z",
    });
    // Just after the member's midnight, east of UTC.
    expect(new Date(localMidnight(Date.parse("2026-12-04T23:30:00Z"), -60)).toISOString()).toBe(
      "2026-12-04T23:00:00.000Z",
    );
  });

  it("keeps samples of the same catch-up from the last half hour only", () => {
    const at = (min: number) => NOW - min * 60_000;
    const kept = rememberSample(
      [
        { at: at(45), read: 100, startedAt: ago(60) },
        { at: at(20), read: 600, startedAt: ago(60) },
        { at: at(10), read: 50, startedAt: ago(500) },
      ],
      { asOf: new Date(NOW).toISOString(), catchUp: reading({ startedAt: ago(60) }) },
    );
    expect(kept).toEqual([
      { at: at(20), read: 600, startedAt: ago(60) },
      { at: NOW, read: 1240, startedAt: ago(60) },
    ]);
    expect(rememberSample(kept, { asOf: new Date(NOW).toISOString(), catchUp: null })).toEqual([]);
  });
});

/** The fake database, with every builder call written down: which table, which select, which filters. */
function recorded(db: FakeDb) {
  const calls: Array<{ table: string; ops: Array<[string, unknown[]]> }> = [];
  const from = (table: string) => {
    const entry = { table, ops: [] as Array<[string, unknown[]]> };
    calls.push(entry);
    const inner = db.from(table);
    const proxy: unknown = new Proxy(inner, {
      get(target, key) {
        const v = target[key];
        if (typeof v !== "function" || key === "then") return v;
        return (...args: unknown[]) => {
          entry.ops.push([String(key), args]);
          const r = v(...args);
          return r === target ? proxy : r;
        };
      },
    });
    return proxy;
  };
  return { calls, db: { from, rpc: db.rpc } as unknown as JourneyDb };
}

const JOBS = [
  // Found since the catch-up began (40 min ago).
  { id: "n1", status: "new", found_at: ago(30), applied_at: null, updated_at: ago(30) },
  { id: "n2", status: "new", found_at: ago(20), applied_at: null, updated_at: ago(20) },
  { id: "r1", status: "review", found_at: ago(30), applied_at: null, updated_at: ago(25) },
  { id: "s1", status: "skipped", found_at: ago(30), applied_at: null, updated_at: ago(25) },
  { id: "q1", status: "queued", found_at: ago(25), applied_at: null, updated_at: ago(15) },
  { id: "a1", status: "applying", found_at: ago(25), applied_at: null, updated_at: ago(2) },
  {
    id: "p1",
    status: "applied",
    apply_mode: null,
    found_at: ago(35),
    applied_at: ago(5),
    updated_at: ago(5),
  },
  {
    id: "h1",
    status: "needs_help",
    help_reason: "incomplete",
    found_at: ago(35),
    applied_at: null,
    updated_at: ago(8),
  },
  // Found before: lined up still (counted as lined up, not as found), sent before the window, parked before it.
  { id: "q0", status: "queued", found_at: ago(3000), applied_at: null, updated_at: ago(3000) },
  {
    id: "p0",
    status: "applied",
    apply_mode: null,
    found_at: ago(4000),
    applied_at: ago(3000),
    updated_at: ago(3000),
  },
  {
    id: "h0",
    status: "needs_help",
    help_reason: "captcha",
    found_at: ago(4000),
    applied_at: null,
    updated_at: ago(3000),
  },
];
const RUNS = [
  {
    id: "c1",
    kind: "catch_up",
    status: "running",
    found: 380,
    processed: 1240,
    detail: { left: 1163, total: 2403, since: "2026-11-28" },
    started_at: ago(40),
    ended_at: null,
  },
  {
    id: "c0",
    kind: "catch_up",
    status: "done",
    found: 90,
    processed: 800,
    detail: { left: 0, total: 800 },
    started_at: ago(6 * 24 * 60),
    ended_at: ago(6 * 24 * 60 - 90),
  },
  {
    id: "x1",
    kind: "apply",
    status: "done",
    processed: 1,
    detail: { applied: 1, resumes: ["a large record"] },
    started_at: ago(12),
    ended_at: ago(4),
  },
  {
    id: "d1",
    kind: "discover",
    status: "done",
    found: 5,
    processed: 5,
    detail: {},
    started_at: ago(3),
    ended_at: ago(1),
  },
];

describe("getStartProgress's read (readStartProgress)", () => {
  it("answers counts only, from one-row reads of runs and head-only counts of jobs", async () => {
    const { calls, db } = recorded(
      fakeDb({ jobs: JOBS.map((j) => ({ ...j })), runs: RUNS.map((r) => ({ ...r })) }),
    );
    const out = await readStartProgress(db, { now: NOW, tzOffsetMinutes: 300 });
    expect(Object.keys(out).sort()).toEqual([
      "applyRound",
      "asOf",
      "catchUp",
      "jobs",
      "since",
      "window",
    ]);
    expect(out.window).toBe("start");
    expect(out.since).toBe(ago(40));
    expect(out.catchUp).toEqual({
      status: "running",
      read: 1240,
      total: 2403,
      left: 1163,
      found: 380,
      startedAt: ago(40),
      endedAt: null,
    });
    expect(out.applyRound).toEqual({
      status: "done",
      processed: 1,
      startedAt: ago(12),
      endedAt: ago(4),
    });
    // (The fake database does not apply .or(); none of these rows is one it would leave out.)
    expect(out.jobs).toEqual({
      found: 8,
      unscored: 2,
      review: 1,
      skipped: 1,
      queued: 2,
      applying: 1,
      sent: 1,
      needsYou: 1,
    });
    // Nothing that names a posting or an employer comes back.
    expect(JSON.stringify(out)).not.toMatch(/"(n1|p1|title|company|url)"/);

    // At most ten reads: two of runs, eight counts of jobs; never every column, never a row of jobs.
    expect(calls.map((c) => c.table).sort()).toEqual([...Array(8).fill("jobs"), "runs", "runs"]);
    for (const c of calls) {
      const select = c.ops.find(([op]) => op === "select");
      expect(select?.[1][0]).not.toBe("*");
      if (c.table === "jobs") expect(select?.[1]).toEqual(["id", { count: "exact", head: true }]);
      else {
        expect(c.ops).toContainEqual(["limit", [1]]);
        expect(c.ops.some(([op, args]) => op === "gte" && args[0] === "started_at")).toBe(true);
      }
    }
    // The apply round's detail (which can hold large records) is never read.
    const applyRead = calls.find((c) =>
      c.ops.some(([op, a]) => op === "eq" && a[0] === "kind" && a[1] === "apply"),
    );
    expect(String(applyRead?.ops.find(([op]) => op === "select")?.[1][0])).not.toMatch(/detail/);
    // ApplyNow's own sends only; the apply-yourself list is not waiting on the person.
    const ors = calls.flatMap((c) =>
      c.ops.filter(([op]) => op === "or").map(([, a]) => String(a[0])),
    );
    expect(ors).toEqual([
      "apply_mode.is.null,apply_mode.not.in.(by_hand,found_applied)",
      "help_reason.is.null,help_reason.neq.apply_yourself",
    ]);
  });

  it("without a catch-up (or before the runs table answers): today's counts from the member's midnight", async () => {
    const old = RUNS.filter((r) => r.id !== "c1");
    const today = await readStartProgress(
      fakeDb({
        jobs: JOBS.map((j) => ({ ...j })),
        runs: old.map((r) => ({ ...r })),
      }) as unknown as JourneyDb,
      { now: NOW, tzOffsetMinutes: 300 },
    );
    expect(today.window).toBe("today");
    expect(today.since).toBe("2026-12-05T05:00:00.000Z");
    // The catch-up of six days ago is never taken for the one under way.
    expect(today.catchUp).toBeNull();
    const none = await readStartProgress(
      fakeDb({ jobs: [] }, { missing: ["runs"] }) as unknown as JourneyDb,
      { now: NOW },
    );
    expect(none).toMatchObject({ window: "today", catchUp: null, applyRound: null, jobs: ZERO });
    // And the stages read sensibly from it.
    expect(deriveStages(none).stages[0]?.line).toBe(
      "Starting up — your first employers are being read now.",
    );
  });

  it("a database error other than a missing table is the request's error, not a zero", async () => {
    const db = fakeDb({ jobs: [] });
    const broken = {
      from: (t: string) =>
        t === "jobs"
          ? {
              select: () => ({
                eq: () => Promise.resolve({ count: null, error: { message: "timeout" } }),
              }),
            }
          : db.from(t),
      rpc: db.rpc,
    };
    await expect(readStartProgress(broken as unknown as JourneyDb, { now: NOW })).rejects.toThrow(
      "timeout",
    );
  });
});
