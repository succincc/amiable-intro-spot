import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import {
  PER_CALLER_DAY,
  PER_CALLER_HOUR,
  TAKEN_MESSAGE,
  alreadyThere,
  callerAddress,
  callerAllowed,
  callerBucket,
  fileRequest,
  newReference,
  noteAttempt,
  showReference,
} from "./accessgate.server";

/** A made-up table store answering the few PostgREST calls the gate makes. */
function fakeDb(
  opts: { missingAttempts?: boolean; missingRef?: boolean; failMembers?: boolean } = {},
) {
  const attempts: Array<{ bucket: string; at: string }> = [];
  const members: Array<Record<string, unknown>> = [];
  const gone = {
    error: { code: "PGRST205", message: "Could not find the table in the schema cache" },
  };
  const from = (table: string) => {
    if (table === "access_attempts") {
      const f: Record<string, string> = {};
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const q: any = {
        select: () => q,
        eq: (_c: string, v: string) => ((f["bucket"] = v), q),
        gte: (_c: string, v: string) => {
          if (opts.missingAttempts) return Promise.resolve({ ...gone, count: null });
          return Promise.resolve({
            error: null,
            count: attempts.filter((a) => a.bucket === f["bucket"] && a.at >= v).length,
          });
        },
        insert: (row: { bucket: string; at: string }) => (
          attempts.push(row),
          Promise.resolve({ error: null })
        ),
        delete: () => ({
          lt: (_c: string, v: string) => {
            for (let i = attempts.length - 1; i >= 0; i--)
              if (attempts[i]!.at < v) attempts.splice(i, 1);
            return Promise.resolve({ error: null });
          },
        }),
      };
      return q;
    }
    return {
      upsert: (row: Record<string, unknown>) => {
        if (opts.failMembers)
          return Promise.resolve({ error: { code: "42501", message: "permission denied" } });
        if (opts.missingRef && "request_ref" in row)
          return Promise.resolve({
            error: {
              code: "PGRST204",
              message: "Could not find the 'request_ref' column of 'members' in the schema cache",
            },
          });
        members.push(row);
        return Promise.resolve({ error: null });
      },
    };
  };
  return { db: { from }, attempts, members };
}

const H = (h: Record<string, string>) => new Headers(h);

describe("the public door's guard (S5)", () => {
  it("never says whether an address already has a login: the same words, status and reference shape", () => {
    const route = readFileSync(
      new URL("../routes/api/public/access/request.ts", import.meta.url),
      "utf8",
    );
    expect(route).not.toMatch(/already a login/i);
    expect(route).not.toMatch(/status: 409/);
    expect(route).toMatch(/if \(gate\.alreadyThere\(said\)\) return taken\(\);/);
    expect(route.match(/return taken\(\);/g)?.length).toBe(2);
    expect(alreadyThere("A user with this email address has already been registered")).toBe(true);
    expect(alreadyThere("Password should be at least 8 characters")).toBe(false);
    expect(TAKEN_MESSAGE).toMatch(/If you already have a login, sign in instead/);
  });

  it("gives a reference of eight letters and digits that are hard to confuse, shown in two fours", () => {
    const seen = new Set<string>();
    for (let i = 0; i < 200; i++) {
      const r = newReference();
      expect(r).toMatch(/^[A-HJKMNP-Z2-9]{8}$/);
      seen.add(r);
    }
    expect(seen.size).toBe(200);
    expect(showReference("ABCD2345")).toBe("ABCD-2345");
  });

  it("buckets a caller by a keyed hash of its address, never the address", () => {
    const a = callerBucket(H({ "x-forwarded-for": "203.0.113.7, 10.0.0.1" }), "k1");
    expect(a).toMatch(/^[0-9a-f]{32}$/);
    expect(a).not.toContain("203");
    expect(callerBucket(H({ "x-forwarded-for": "203.0.113.7" }), "k1")).toBe(a);
    expect(callerBucket(H({ "x-forwarded-for": "203.0.113.7" }), "k2")).not.toBe(a);
    expect(callerBucket(H({ "x-forwarded-for": "203.0.113.8" }), "k1")).not.toBe(a);
    expect(
      callerAddress(H({ "cf-connecting-ip": "198.51.100.1", "x-forwarded-for": "203.0.113.7" })),
    ).toBe("198.51.100.1");
    expect(callerAddress(H({}))).toBe("");
  });

  it("lets a caller make a few requests, then refuses that caller only", async () => {
    const { db, attempts } = fakeDb();
    const now = Date.parse("2026-12-01T17:00:00Z");
    const results: boolean[] = [];
    for (let i = 0; i < PER_CALLER_HOUR + 1; i++)
      results.push((await noteAttempt(db, "a".repeat(32), now + i)).allowed);
    expect(results).toEqual([...Array(PER_CALLER_HOUR).fill(true), false]);
    expect((await noteAttempt(db, "b".repeat(32), now)).allowed).toBe(true);
    expect(attempts.every((x) => /^[ab]{32}$/.test(x.bucket))).toBe(true);
    expect(callerAllowed(0, PER_CALLER_DAY)).toBe(false);
    expect(callerAllowed(PER_CALLER_HOUR - 1, PER_CALLER_DAY - 1)).toBe(true);
  });

  it("forgets attempts older than two days", async () => {
    const { db, attempts } = fakeDb();
    const now = Date.parse("2026-12-01T17:00:00Z");
    await noteAttempt(db, "c".repeat(32), now - 3 * 86_400_000);
    await noteAttempt(db, "c".repeat(32), now);
    expect(attempts.length).toBe(1);
  });

  it("works as before on a database without the migration", async () => {
    const { db } = fakeDb({ missingAttempts: true, missingRef: true });
    expect(await noteAttempt(db, "d".repeat(32))).toEqual({ allowed: true, table: false });
    const store = fakeDb({ missingRef: true });
    expect(
      await fileRequest(
        store.db,
        { user_id: "u", email: "e@example.test", full_name: "A B" },
        "ABCD2345",
      ),
    ).toBeNull();
    expect(store.members).toEqual([
      { user_id: "u", email: "e@example.test", full_name: "A B", status: "pending" },
    ]);
  });

  it("files the reference with the request, and reports a real failure (so the login is taken away)", async () => {
    const ok = fakeDb();
    expect(
      await fileRequest(
        ok.db,
        { user_id: "u", email: "e@example.test", full_name: "A B" },
        "ABCD2345",
      ),
    ).toBeNull();
    expect(ok.members[0]).toMatchObject({ status: "pending", request_ref: "ABCD2345" });
    const bad = fakeDb({ failMembers: true });
    expect(
      await fileRequest(
        bad.db,
        { user_id: "u", email: "e@example.test", full_name: "A B" },
        "ABCD2345",
      ),
    ).toMatchObject({ code: "42501" });
  });
});
