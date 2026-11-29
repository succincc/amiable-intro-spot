/* eslint-disable @typescript-eslint/no-explicit-any */
import { describe, expect, it } from "vitest";

import { recordHandled } from "./journey.server";

// The apply-yourself list (a posting found on a job board that takes the
// application only on its own site): what the person says they did is
// recorded on their own waiting posting, and on nothing else. A small
// stand-in for the database, answering the one update recordHandled sends
// as row-level security would: a session reaches its own rows only.
type Row = Record<string, any>;

function sessionOf(rows: Row[], me: string) {
  const from = () => {
    const filters: Array<(r: Row) => boolean> = [];
    let patch: Row = {};
    const q: any = {
      update: (p: Row) => {
        patch = p;
        return q;
      },
      eq: (c: string, v: unknown) => {
        filters.push((r) => r[c] === v);
        return q;
      },
      in: (c: string, vs: unknown[]) => {
        filters.push((r) => vs.includes(r[c]));
        return q;
      },
      is: (c: string, v: unknown) => {
        filters.push((r) => (r[c] ?? null) === v);
        return q;
      },
      select: async () => {
        const hit = rows.filter((r) => r["user_id"] === me && filters.every((f) => f(r)));
        for (const r of hit) Object.assign(r, patch);
        return { data: hit.map((r) => ({ id: r["id"] })), error: null };
      },
    };
    return q;
  };
  return { from } as any;
}

const A = "00000000-0000-4000-8000-00000000000a";
const B = "00000000-0000-4000-8000-00000000000b";
const jid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const world = (): Row[] => [
  {
    id: jid(1),
    user_id: A,
    status: "needs_help",
    help_reason: "apply_yourself",
    submitted_at: null,
    send_hold: null,
    url: "https://www.indeed.com/viewjob?jk=made-up-1",
  },
  {
    id: jid(2),
    user_id: A,
    status: "needs_help",
    help_reason: "apply_yourself",
    submitted_at: null,
    send_hold: null,
    url: "https://www.linkedin.com/jobs/view/1000000002/",
  },
  {
    id: jid(3),
    user_id: A,
    status: "needs_help",
    help_reason: "apply_yourself",
    submitted_at: null,
    send_hold: "uncertain",
  },
  {
    id: jid(4),
    user_id: A,
    status: "queued",
    help_reason: null,
    submitted_at: null,
    send_hold: null,
  },
  {
    id: jid(5),
    user_id: B,
    status: "needs_help",
    help_reason: "apply_yourself",
    submitted_at: null,
    send_hold: null,
  },
];

describe("the apply-yourself list: what the person did on the job board is recorded", () => {
  it("'I applied' records the posting as applied by the person, once, and it is never claimed again", async () => {
    const rows = world();
    const r = await recordHandled(sessionOf(rows, A), jid(1), "applied");
    expect(r).toMatchObject({ ok: true, state: "applied" });
    const done = rows.find((j) => j["id"] === jid(1))!;
    expect(done).toMatchObject({
      status: "applied",
      help_reason: null,
      confirm_state: "pending",
      last_error: "Applied by the person in their own browser.",
    });
    expect(done["submitted_at"]).toBeTruthy();
    expect(done["applied_at"]).toBeTruthy();
    expect(await recordHandled(sessionOf(rows, A), jid(1), "applied")).toMatchObject({
      ok: false,
      state: "not_waiting",
    });
  });

  it("'Not applying' sets it aside", async () => {
    const rows = world();
    expect(await recordHandled(sessionOf(rows, A), jid(2), "not_applying")).toMatchObject({
      ok: true,
      state: "not_applying",
    });
    expect(rows.find((j) => j["id"] === jid(2))).toMatchObject({
      status: "skipped",
      help_reason: null,
      submitted_at: null,
    });
  });

  it("nothing of another person's, nothing held, nothing that is not waiting for the person", async () => {
    const rows = world();
    expect(await recordHandled(sessionOf(rows, A), jid(5), "applied")).toMatchObject({ ok: false });
    expect(await recordHandled(sessionOf(rows, B), jid(1), "applied")).toMatchObject({ ok: false });
    expect(await recordHandled(sessionOf(rows, A), jid(3), "applied")).toMatchObject({ ok: false });
    expect(await recordHandled(sessionOf(rows, A), jid(4), "applied")).toMatchObject({ ok: false });
    expect(rows.filter((j) => j["status"] === "applied")).toHaveLength(0);
    expect(rows.find((j) => j["id"] === jid(5))).toMatchObject({
      status: "needs_help",
      help_reason: "apply_yourself",
    });
  });
});
