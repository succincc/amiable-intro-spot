import { describe, expect, it } from "vitest";
import { ONE_OFF_HOURS, ONE_OFF_KEY, isPending, sendOneVerdict } from "./sendone";
import { authorizeOne, cancelOne, withdrawAllOnStop } from "./sendone.server";

// A jobs table with PostgREST's conditional update: every .eq/.in/.is filter must hold for a row to change.
function jobsDb(rows: Record<string, unknown>[]) {
  const writes: Array<{ patch: Record<string, unknown>; filters: string[] }> = [];
  const from = (t: string) => {
    expect(t).toBe("jobs");
    const filters: Array<[string, (r: Record<string, unknown>) => boolean]> = [];
    let patch: Record<string, unknown> | null = null;
    const hit = () => rows.filter((r) => filters.every(([, f]) => f(r)));
    // eslint-disable-next-line @typescript-eslint/no-explicit-any -- a stand-in for the query builder
    const q: any = {
      select: () => q,
      update: (p: Record<string, unknown>) => ((patch = p), q),
      eq: (c: string, v: unknown) => (filters.push([`${c}=${v}`, (r) => r[c] === v]), q),
      in: (c: string, v: unknown[]) => (filters.push([`${c} in ${v}`, (r) => v.includes(r[c])]), q),
      is: (c: string, v: unknown) => (
        filters.push([`${c} is ${v}`, (r) => (r[c] ?? null) === v]),
        q
      ),
      maybeSingle: async () => ({ data: hit()[0] ?? null, error: null }),
      // eslint-disable-next-line @typescript-eslint/no-explicit-any -- the builder is awaited like a promise
      then: (ok: any, bad: any) => {
        const h = hit();
        if (patch) {
          h.forEach((r) => Object.assign(r, patch));
          writes.push({ patch, filters: filters.map(([k]) => k) });
        }
        return Promise.resolve({ data: h.map((r) => ({ id: r["id"] })), error: null }).then(
          ok,
          bad,
        );
      },
    };
    return q;
  };
  return { from, rows, writes };
}
const id = "11111111-1111-4111-8111-111111111111";
const now = new Date("2026-12-04T22:00:00Z");

describe("Send this application (sendone)", () => {
  it("only an open application that was never pressed may go on its own", () => {
    expect(sendOneVerdict({ status: "needs_help", ats: "greenhouse" }).may).toBe(true);
    expect(sendOneVerdict({ status: "review", ats: "workday" }).may).toBe(true);
    // Held by every real round: never authorized here (apply.yml HOLD_SYSTEMS, apply.mjs OWN_SITE_HOLD).
    expect(sendOneVerdict({ status: "review", ats: "ashby" }).may).toBe(false);
    expect(sendOneVerdict({ status: "review", ats: "JazzHR" }).may).toBe(false);
    expect(sendOneVerdict({ status: "review", ats: null }).may).toBe(false);
    expect(sendOneVerdict({ status: "review", ats: "none" }).may).toBe(false);
    expect(sendOneVerdict({ status: "applied", applied_at: "x" }).may).toBe(false);
    expect(sendOneVerdict({ status: "needs_help", help_reason: "unconfirmed" }).may).toBe(false);
    expect(sendOneVerdict({ status: "needs_help", help_reason: "interrupted" }).may).toBe(false);
    expect(sendOneVerdict({ status: "queued", submitted_at: "x" }).may).toBe(false);
    expect(sendOneVerdict({ status: "applying" }).may).toBe(false);
    expect(sendOneVerdict({ status: "skipped" }).may).toBe(false);
    expect(sendOneVerdict({ status: "needs_help", send_hold: true }).may).toBe(false);
    expect(sendOneVerdict(null).may).toBe(false);
  });
  it("an authorization is pending only while queued, with the key, inside its hours", () => {
    const at = now.toISOString();
    expect(
      isPending({ status: "queued", reoffered_for: ONE_OFF_KEY, reoffered_at: at }, now.getTime()),
    ).toBe(true);
    expect(
      isPending(
        { status: "queued", reoffered_for: ONE_OFF_KEY, reoffered_at: at },
        now.getTime() + (ONE_OFF_HOURS + 1) * 3_600_000,
      ),
    ).toBe(false);
    expect(
      isPending(
        { status: "queued", reoffered_for: "resolve_all", reoffered_at: at },
        now.getTime(),
      ),
    ).toBe(false);
    expect(
      isPending({ status: "review", reoffered_for: ONE_OFF_KEY, reoffered_at: at }, now.getTime()),
    ).toBe(false);
  });
  it("authorizing queues this one row, conditionally, and nothing else; twice is once", async () => {
    const db = jobsDb([
      {
        id,
        status: "needs_help",
        ats: "greenhouse",
        help_reason: "questions",
        applied_at: null,
        submitted_at: null,
      },
      { id: "other", status: "needs_help", applied_at: null, submitted_at: null },
    ]);
    const r = await authorizeOne(db, id, now);
    expect(r).toMatchObject({ ok: true, pending: true });
    expect(db.rows[0]).toMatchObject({
      status: "queued",
      reoffered_for: ONE_OFF_KEY,
      reoffered_at: now.toISOString(),
      help_reason: null,
    });
    expect(db.rows[1]).toMatchObject({ status: "needs_help" });
    expect(db.writes[0]!.filters).toEqual(
      expect.arrayContaining([`id=${id}`, "applied_at is null", "submitted_at is null"]),
    );
    const again = await authorizeOne(db, id, now);
    expect(again).toMatchObject({ ok: true, pending: true });
    expect(db.writes).toHaveLength(1);
  });
  it("an application that may already have gone out is refused and left as it was", async () => {
    const db = jobsDb([
      {
        id,
        status: "needs_help",
        help_reason: "unconfirmed",
        applied_at: null,
        submitted_at: null,
      },
    ]);
    expect((await authorizeOne(db, id, now)).ok).toBe(false);
    expect(db.writes).toHaveLength(0);
  });
  it("cancel withdraws it while queued; while being filled in, only the go-ahead; too late once pressed", async () => {
    const db = jobsDb([
      { id, status: "queued", reoffered_for: ONE_OFF_KEY, reoffered_at: now.toISOString() },
    ]);
    expect(await cancelOne(db, id, now)).toMatchObject({ ok: true, pending: false });
    expect(db.rows[0]).toMatchObject({ status: "review", reoffered_for: null });
    const taken = jobsDb([
      { id, status: "applying", reoffered_for: ONE_OFF_KEY, reoffered_at: now.toISOString() },
    ]);
    expect((await cancelOne(taken, id, now)).ok).toBe(true);
    // The engine owns the row's status; the go-ahead is gone, so its re-read before Submit holds the button.
    expect(taken.rows[0]).toMatchObject({ status: "applying", reoffered_for: null });
    const pressed = jobsDb([
      {
        id,
        status: "applying",
        reoffered_for: ONE_OFF_KEY,
        reoffered_at: now.toISOString(),
        submitted_at: now.toISOString(),
      },
    ]);
    expect((await cancelOne(pressed, id, now)).ok).toBe(false);
    expect(pressed.rows[0]).toMatchObject({ reoffered_for: ONE_OFF_KEY });
    expect(pressed.writes).toHaveLength(0);
  });
  it("STOP withdraws every authorization not yet pressed, and touches nothing else", async () => {
    const db = jobsDb([
      { id: "a", status: "queued", reoffered_for: ONE_OFF_KEY },
      { id: "b", status: "applying", reoffered_for: ONE_OFF_KEY },
      { id: "c", status: "queued", reoffered_for: "resolve_all" },
      { id: "d", status: "applying", reoffered_for: ONE_OFF_KEY, submitted_at: "x" },
    ]);
    await withdrawAllOnStop(db);
    expect(db.rows.map((r) => [r["id"], r["status"], r["reoffered_for"]])).toEqual([
      ["a", "review", null],
      ["b", "applying", null],
      ["c", "queued", "resolve_all"],
      ["d", "applying", ONE_OFF_KEY],
    ]);
  });
});
