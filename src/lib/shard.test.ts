import { describe, expect, it } from "vitest";
import { inShard, shardFrom } from "./shard";

const ids = Array.from(
  { length: 30 },
  (_, i) => `00000000-0000-4000-8000-${String(i).padStart(12, "0")}`,
);

describe("mailboxes split between callers", () => {
  it("every person in exactly one group, groups within one of each other", () => {
    for (const n of [2, 4, 6, 12]) {
      const groups = Array.from({ length: n }, (_, k) => inShard(ids, { shard: k, shards: n }));
      const all = groups.flat();
      expect(all.length).toBe(ids.length);
      expect(new Set(all).size).toBe(ids.length);
      const sizes = groups.map((g) => g.length);
      expect(Math.max(...sizes) - Math.min(...sizes)).toBeLessThanOrEqual(1);
    }
  });
  it("the same groups whatever order the callers were given the people in", () => {
    const shuffled = [...ids].reverse();
    expect(new Set(inShard(shuffled, { shard: 1, shards: 4 }))).toEqual(
      new Set(inShard(ids, { shard: 1, shards: 4 })),
    );
  });
  it("keeps the order given (longest waiting first) inside a group", () => {
    const order = [ids[9]!, ids[1]!, ids[5]!];
    expect(
      inShard(order, { shard: 0, shards: 2 }).every(
        (p, i, a) => i === 0 || order.indexOf(a[i - 1]!) < order.indexOf(p),
      ),
    ).toBe(true);
  });
  it("nonsense asks for everyone", () => {
    expect(shardFrom({})).toBe(null);
    expect(shardFrom({ shard: 2, shards: 2 })).toBe(null);
    expect(shardFrom({ shard: "1", shards: "40" })).toBe(null);
    expect(shardFrom({ shard: 1, shards: 4 })).toEqual({ shard: 1, shards: 4 });
    expect(inShard(ids, null)).toBe(ids);
  });
});
