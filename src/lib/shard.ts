// ============================================================================
// shard.ts — the mailboxes split between callers that read them at the same
// time (api/public/cron/tick, watch.yml). Each person is in exactly one
// group, the same one for every caller of the moment: the ids in order,
// dealt round like cards, so the groups differ in size by one at most.
// ============================================================================

export type Shard = { shard: number; shards: number };

/** The group asked for, or null where none (or nonsense) was asked: then everyone. */
export function shardFrom(said: { shard?: unknown; shards?: unknown }): Shard | null {
  const shards = Number(said.shards);
  const shard = Number(said.shard);
  if (!Number.isInteger(shards) || shards < 2 || shards > 12) return null;
  if (!Number.isInteger(shard) || shard < 0 || shard >= shards) return null;
  return { shard, shards };
}

/** The people of one group, in the order they were given (longest waiting first). */
export function inShard(people: string[], s: Shard | null): string[] {
  if (!s) return people;
  const dealt = [...new Set(people)].sort();
  const mine = new Set(dealt.filter((_, i) => i % s.shards === s.shard));
  return people.filter((p) => mine.has(p));
}
