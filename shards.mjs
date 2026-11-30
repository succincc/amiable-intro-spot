// A long synthetic check split into parts that run at the same time, every
// case still run exactly once.
//
// The fixture applications (selftest.mjs) and the engine's own window against
// hostile pages (agentbench.mjs, hostile-engine) each ran one case after
// another, and most of each case is waiting: a page drawn late on purpose, a
// confirmation after seven seconds, a check that nothing more left the
// browser. Together they were 35 of checks.yml's 37 minutes (run 46487149159,
// 30 Nov). Run as parts, each in a process of its own with its own browser
// and its own fixture server, they wait side by side.
//
//   TEST_SHARD=i/n node selftest.mjs     one part (0 <= i < n)
//   node shards.mjs <n> <script>         all n parts at once; fails if any
//                                         part fails, or if the parts did not
//                                         between them run every case once
//
// Cases that share a posting (the same id met again in the same run) are kept
// in the same part and in their order, so a case that depends on an earlier
// one in the same process still has it. Nothing is skipped: the parts are a
// partition of the cases, each part says how many it ran out of how many in
// all, and this runner adds them up.
import "./quiet.mjs";
import { spawn } from "node:child_process";
import os from "node:os";

/** "i/n" -> { i, n }, or null where it is not a valid part. */
export function parseShard(spec) {
  const m = String(spec ?? "").trim().match(/^(\d+)\/(\d+)$/);
  if (!m) return null;
  const i = Number(m[1]), n = Number(m[2]);
  return n >= 1 && n <= 32 && i >= 0 && i < n ? { i, n } : null;
}

/**
 * The items of one part: items with the same key go together, keys are
 * dealt round in the order first met (so a long block of slow cases of one
 * kind is spread across the parts), and each part keeps the original order.
 * With no valid part asked for, every item.
 */
export function pickShard(items, keyOf, spec) {
  const s = parseShard(spec);
  const list = [...(items ?? [])];
  if (!s || s.n === 1) return list;
  const order = new Map();
  for (const x of list) {
    const k = String(keyOf(x) ?? "");
    if (!order.has(k)) order.set(k, order.size);
  }
  return list.filter((x) => order.get(String(keyOf(x) ?? "")) % s.n === s.i);
}

/**
 * A key for each item such that items sharing an id, or whose own code
 * names another item's id (a case that checks what an earlier case left,
 * e.g. selftest's "stop" case reading the "leaves" case's Submit count), get
 * the same key and so land in the same part, in their order. Pure.
 */
export function linkedKeys(items, idOf, textOf) {
  const list = [...(items ?? [])];
  const parent = new Map();
  const find = (k) => { while (parent.get(k) !== k) { parent.set(k, parent.get(parent.get(k))); k = parent.get(k); } return k; };
  const join = (a, b) => { const x = find(a), y = find(b); if (x !== y) parent.set(y, x); };
  const ids = list.map((x) => String(idOf(x) ?? ""));
  for (const id of ids) if (!parent.has(id)) parent.set(id, id);
  const known = [...new Set(ids.filter(Boolean))];
  list.forEach((x, i) => {
    const text = String(textOf(x) ?? "");
    for (const other of known) if (other !== ids[i] && text.includes(`"${other}"`)) join(ids[i], other);
  });
  const keys = new Map();
  list.forEach((x, i) => keys.set(x, find(ids[i])));
  return (x) => keys.get(x);
}

/** The "ran K of N" a part prints, read back: { ran, of } or null. */
export function partSaid(text) {
  const m = String(text ?? "").match(/\bpart \d+\/\d+: ran (\d+) of (\d+)\b/);
  return m ? { ran: Number(m[1]), of: Number(m[2]) } : null;
}

/** Whether the parts between them ran every case exactly once. Pure. */
export function partsComplete(said) {
  const ok = said.filter(Boolean);
  if (ok.length !== said.length || !ok.length) return false;
  const of = ok[0].of;
  return ok.every((x) => x.of === of) && ok.reduce((a, x) => a + x.ran, 0) === of;
}

async function main() {
  const [nArg, script, ...rest] = process.argv.slice(2);
  const n = Math.max(1, Math.min(8, Number(nArg) || Math.min(4, os.cpus().length)));
  if (!script || !/^[a-z-]+\.mjs$/.test(script)) {
    console.error("usage: node shards.mjs <parts> <script.mjs>");
    process.exit(2);
  }
  const t0 = Date.now();
  const runs = Array.from({ length: n }, (_, i) =>
    new Promise((resolve) => {
      const started = Date.now();
      const child = spawn(process.execPath, [script, ...rest], { env: { ...process.env, TEST_SHARD: `${i}/${n}` }, stdio: ["ignore", "pipe", "pipe"] });
      const out = [];
      child.stdout.on("data", (d) => out.push(d));
      child.stderr.on("data", (d) => out.push(d));
      child.on("close", (code) => {
        const text = Buffer.concat(out).toString("utf8");
        // Each part's log whole, as it finishes, so its lines stay together.
        console.log(`----- ${script} part ${i}/${n}: exit ${code}, ${Math.round((Date.now() - started) / 1000)}s -----`);
        for (const line of text.replace(/\n$/, "").split("\n")) console.log(line);
        resolve({ i, code, said: partSaid(text) });
      });
    }),
  );
  const done = await Promise.all(runs);
  const failed = done.filter((d) => d.code !== 0).map((d) => d.i);
  const complete = partsComplete(done.map((d) => d.said));
  const ran = done.reduce((a, d) => a + (d.said?.ran ?? 0), 0);
  console.log(`\n${script} in ${n} parts at once: ${Math.round((Date.now() - t0) / 1000)}s; cases run ${ran} of ${done[0]?.said?.of ?? "?"}${complete ? "" : " (NOT every case once)"}; parts failed ${failed.length ? failed.join(", ") : "none"}`);
  process.exit(failed.length || !complete ? 1 : 0);
}

if (process.argv[1]?.endsWith("shards.mjs")) main();
