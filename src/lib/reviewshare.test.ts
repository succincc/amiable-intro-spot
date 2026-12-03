import { describe, expect, it } from "vitest";
import { loadReview, pages } from "./review.server";
import { bindUser, ownerOf } from "./sessionowner";

function fakeDb() {
  let reads = 0;
  const chain = (): Record<string, unknown> => {
    const q: Record<string, unknown> = {};
    for (const m of ["select", "eq", "is", "in", "order", "range", "limit", "neq", "gte"])
      q[m] = () => q;
    q["maybeSingle"] = () => Promise.resolve({ data: null, error: null });
    q["then"] = (f: (v: unknown) => unknown) => Promise.resolve({ data: [], error: null }).then(f);
    return q;
  };
  return {
    db: { from: () => (reads++, chain()) },
    reads: () => reads,
  };
}

describe("the dashboard's two reads of one person's review share one load", () => {
  it("a bound session's simultaneous loads read the database once; an unbound one is never shared", async () => {
    const a = fakeDb();
    bindUser(a.db, "user-1");
    expect(ownerOf(a.db)).toBe("user-1");
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const [x, y] = await Promise.all([loadReview(a.db as any), loadReview(a.db as any)]);
    expect(x).toBe(y);
    const once = a.reads();
    expect(once).toBeGreaterThan(0);
    // Nothing is kept once done: the next load reads again (never stale).
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    await loadReview(a.db as any);
    expect(a.reads()).toBe(once * 2);

    const b = fakeDb();
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    await Promise.all([loadReview(b.db as any), loadReview(b.db as any)]);
    expect(b.reads()).toBe(once * 2);
  });

  it("two people's sessions never share a load", async () => {
    const a = fakeDb();
    const b = fakeDb();
    bindUser(a.db, "user-a");
    bindUser(b.db, "user-b");
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const [x, y] = await Promise.all([loadReview(a.db as any), loadReview(b.db as any)]);
    expect(x).not.toBe(y);
    expect(a.reads()).toBeGreaterThan(0);
    expect(b.reads()).toBe(a.reads());
  });

  it("an id that is not a verified string binds nothing", () => {
    const s = {};
    bindUser(s, undefined);
    bindUser(s, 42);
    expect(ownerOf(s)).toBeNull();
  });
});

describe("pages: the same rows in the same order, several pages at a time", () => {
  const source = (n: number) => {
    const asked: number[] = [];
    const q = (from: number) => {
      asked.push(from);
      const rows = Array.from(
        { length: Math.max(0, Math.min(1000, n - from)) },
        (_, i) => from + i,
      );
      return Promise.resolve({ data: rows, error: null });
    };
    return { q, asked };
  };
  it.each([0, 1, 999, 1000, 1001, 4500, 9000, 25_000])("%i rows", async (n) => {
    const { q } = source(n);
    const got = await pages<number>(q);
    const want = Array.from({ length: Math.min(n, 20_000) }, (_, i) => i);
    expect(got).toEqual(want);
  });
  it("stops at the most asked for", async () => {
    const { q, asked } = source(50_000);
    const got = await pages<number>(q, 10_000);
    expect(got.length).toBe(10_000);
    expect(Math.max(...asked)).toBeLessThan(10_000);
  });
  it("a failed page is a failure, never a short list", async () => {
    const q = (from: number) =>
      Promise.resolve(
        from === 2000
          ? { data: null, error: { message: "boom" } }
          : { data: Array.from({ length: 1000 }, () => 1), error: null },
      );
    await expect(pages(q)).rejects.toThrow("boom");
  });
});
