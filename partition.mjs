// Queue partitioning by person: which worker serves which people, so that N
// workers (N runners, N lanes, N machines of any provider) can run side by
// side with no person served by two of them and nobody left out.
//
// The key is the person's id (a uuid), never their position in a list: a
// position moves whenever somebody is approved or leaves, a hash of the id
// does not. The same id lands in the same part on every machine, every run,
// in every language that implements FNV-1a (32-bit, over the lowercase id's
// UTF-8 bytes). The owner (no id: the runner's own sign-in) is always part 0.
//
// What partitioning does NOT change: inside a part every person is still
// served by claim_next_job, whose per-person advisory lock, daily cap,
// begin_submit gate and STOP check are the database's and hold whichever
// worker calls them. Two parts can never send for one person twice, because
// one person is only ever in one part; and if a configuration error put a
// person in two parts, the database's lock and cap would still hold.
//
//   FORUSERS_SHARD=i/n    forusers.mjs serves only part i of n (off when unset)
//
// Pure; no network.
import "./quiet.mjs";

/** FNV-1a, 32 bits, over the id's lowercase UTF-8 bytes: an unsigned integer. */
export function stableHash(id) {
  const bytes = new TextEncoder().encode(String(id ?? "").trim().toLowerCase());
  let h = 0x811c9dc5;
  for (const b of bytes) {
    h ^= b;
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h >>> 0;
}

/** The part (0..n-1) a person belongs to; the owner (null or empty id) is part 0. */
export function shardOf(id, n) {
  const parts = Math.max(1, Math.floor(Number(n) || 1));
  if (id == null || String(id).trim() === "") return 0;
  return stableHash(id) % parts;
}

/** "i/n" -> { i, n } (1 <= n <= 256, 0 <= i < n), else null. */
export function parsePartition(spec) {
  const m = String(spec ?? "").trim().match(/^(\d+)\/(\d+)$/);
  if (!m) return null;
  const i = Number(m[1]);
  const n = Number(m[2]);
  return n >= 1 && n <= 256 && i >= 0 && i < n ? { i, n } : null;
}

/** Whether this person is in the part `spec` names; every person when spec is unset or invalid. */
export function inPartition(id, spec) {
  const p = parsePartition(spec);
  if (!p || p.n === 1) return true;
  return shardOf(id, p.n) === p.i;
}

/** The people of one part, in their original order (all of them when spec is unset or invalid). */
export function pickPartition(ids, spec) {
  return [...(ids ?? [])].filter((id) => inPartition(id, spec));
}

/** Every part's people: an array of n arrays, each in the original order. */
export function partition(ids, n) {
  const parts = Math.max(1, Math.floor(Number(n) || 1));
  const out = Array.from({ length: parts }, () => []);
  for (const id of ids ?? []) out[shardOf(id, parts)].push(id);
  return out;
}

/** How even the parts are: { min, max, spread } where spread is max/mean (1 is perfectly even). */
export function balance(parts) {
  const sizes = parts.map((p) => p.length);
  const total = sizes.reduce((a, b) => a + b, 0);
  const mean = total / Math.max(1, sizes.length);
  return { min: Math.min(...sizes), max: Math.max(...sizes), spread: mean ? Number((Math.max(...sizes) / mean).toFixed(2)) : 1 };
}

/**
 * A round's lanes split into parts by person: each lane "L" becomes "L#i/n"
 * for i in 0..n-1 when 2 <= n <= 8 (14 lanes x 8 is within a matrix's 256);
 * otherwise the lanes unchanged. apply.yml's gate (SCALE_SHARDS).
 */
export function splitLanes(lanes, n) {
  const parts = Math.floor(Number(n));
  if (!Array.isArray(lanes) || !(parts >= 2 && parts <= 8)) return lanes;
  return lanes.flatMap((l) => Array.from({ length: parts }, (_, i) => `${l}#${i}/${parts}`));
}

// node partition.mjs lanes '<json array>' <n>: the lanes, split (apply.yml's gate).
if (import.meta.url === `file://${process.argv[1]}` && process.argv[2] === "lanes") {
  const lanes = JSON.parse(process.argv[3]);
  console.log(JSON.stringify(splitLanes(lanes, process.argv[4])));
}
