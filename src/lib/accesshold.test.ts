import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { HOLD, heldByUs, heldNow, planHolds, setHold, syncHolds } from "./accesshold.server";

const NOW = Date.parse("2026-12-02T00:00:00Z");
const FAR = new Date(NOW + 99 * 365 * 24 * 3_600_000).toISOString(); // our hold
const SHORT = new Date(NOW + 24 * 3_600_000).toISOString(); // someone else's ban
const PAST = new Date(NOW - 3_600_000).toISOString();

const OWNER = "00000000-0000-4000-8000-000000000000";
const A = "00000000-0000-4000-8000-00000000000a";
const B = "00000000-0000-4000-8000-00000000000b";
const C = "00000000-0000-4000-8000-00000000000c";
const D = "00000000-0000-4000-8000-00000000000d";
const E = "00000000-0000-4000-8000-00000000000e";

describe("accesshold: a login is held until the owner approves", () => {
  it("anonymous: the public door makes every login held from the start", () => {
    const src = readFileSync("src/routes/api/public/access/request.ts", "utf8");
    expect(src).toMatch(
      /createUser\(\{[\s\S]*ban_duration: \(await import\("@\/lib\/accesshold\.server"\)\)\.HOLD/,
    );
    expect(HOLD).toBe("876000h");
  });

  it("reads a hold: ours lasts more than fifty years, a short ban is someone else's", () => {
    expect(heldNow(FAR, NOW)).toBe(true);
    expect(heldByUs(FAR, NOW)).toBe(true);
    expect(heldNow(SHORT, NOW)).toBe(true);
    expect(heldByUs(SHORT, NOW)).toBe(false);
    expect(heldNow(PAST, NOW)).toBe(false);
    expect(heldNow(null, NOW)).toBe(false);
  });

  it("pending, denied (refused) and revoked are held; approved is released; the owner is never touched", () => {
    const plan = planHolds(
      [
        { user_id: A, status: "pending" }, // made before the fix: free, must be held
        { user_id: B, status: "denied" }, // refused or revoked after approval: free, must be held
        { user_id: C, status: "approved" }, // held by us: released
        { user_id: D, status: "approved" }, // already free: nothing
        { user_id: OWNER, status: "pending" }, // never touched, whatever the row says
      ],
      [
        { id: A, banned_until: null },
        { id: B, banned_until: PAST },
        { id: C, banned_until: FAR },
        { id: D, banned_until: null },
        { id: OWNER, banned_until: null },
      ],
      new Set([OWNER]),
      NOW,
    );
    expect(plan.hold.sort()).toEqual([A, B].sort());
    expect(plan.release).toEqual([C]);
  });

  it("never lifts a ban it did not make, and never judges a login with no request", () => {
    const plan = planHolds(
      [{ user_id: C, status: "approved" }],
      [
        { id: C, banned_until: SHORT },
        { id: E, banned_until: null }, // e.g. the engine's own login (no request row)
      ],
      new Set([OWNER]),
      NOW,
    );
    expect(plan).toEqual({ hold: [], release: [] });
  });

  it("an already-held pending login is left as it is (no churn)", () => {
    expect(
      planHolds(
        [{ user_id: A, status: "pending" }],
        [{ id: A, banned_until: FAR }],
        new Set([OWNER]),
        NOW,
      ),
    ).toEqual({ hold: [], release: [] });
  });

  it("setHold asks Auth for the hold or the release, and reports a failure", async () => {
    const calls: Array<[string, unknown]> = [];
    const auth = {
      updateUserById: async (id: string, attrs: unknown) => (
        calls.push([id, attrs]),
        { error: null }
      ),
    };
    expect(await setHold(auth, A, true)).toBe("");
    expect(await setHold(auth, C, false)).toBe("");
    expect(calls).toEqual([
      [A, { ban_duration: "876000h" }],
      [C, { ban_duration: "none" }],
    ]);
    const broken = { updateUserById: async () => ({ error: { message: "nope" } }) };
    expect(await setHold(broken, A, true)).toBe("nope");
  });

  function fakeDb(members: unknown[], owners: unknown[]) {
    return {
      from(t: string) {
        const rows = t === "members" ? members : owners;
        const q = {
          select: () => q,
          limit: () => Promise.resolve({ data: rows, error: null }),
          then: (f: (v: unknown) => unknown) => f({ data: rows, error: null }),
        };
        return q;
      },
    };
  }

  it("syncHolds changes nothing when the owner cannot be read", async () => {
    let touched = 0;
    const auth = {
      listUsers: async () => ({ data: { users: [{ id: A, banned_until: null }] } }),
      updateUserById: async () => (touched++, { error: null }),
    };
    const r = await syncHolds(fakeDb([{ user_id: A, status: "pending" }], []), auth);
    expect(r.ok).toBe(false);
    expect(touched).toBe(0);
  });

  it("syncHolds holds the pending and releases the approved, counts only", async () => {
    const set: Record<string, unknown> = {};
    const auth = {
      listUsers: async () => ({
        data: {
          users: [
            { id: A, banned_until: null },
            { id: C, banned_until: FAR },
            { id: OWNER, banned_until: null },
          ],
        },
      }),
      updateUserById: async (id: string, attrs: { ban_duration: string }) => (
        (set[id] = attrs.ban_duration),
        { error: null }
      ),
    };
    const r = await syncHolds(
      fakeDb(
        [
          { user_id: A, status: "pending" },
          { user_id: C, status: "approved" },
        ],
        [{ user_id: OWNER }],
      ),
      auth,
    );
    expect(r).toEqual({ ok: true, held: 1, released: 1, failed: 0 });
    expect(set).toEqual({ [A]: "876000h", [C]: "none" });
  });
});
