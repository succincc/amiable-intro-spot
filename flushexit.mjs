/**
 * asr/thru: a process's last lines reach the log before it exits.
 *
 * process.exit() ends a Node process at once. Output written to a pipe that
 * the reader has not yet taken is still queued in the process, and is lost.
 * A round's lane runs `node forusers.mjs apply.mjs 2>&1 | tee apply.txt`: the
 * kernel's pipe takes 64 KiB, and whatever the round printed beyond that, in
 * its last burst, was dropped. Production rounds 47015143821, 47021696519 and
 * 47028313677: 15 of 27 lane logs end at exactly 65,536 bytes of the owner's
 * held output (the parallel path prints a person's whole output at once), so
 * each lost its verdict, "applied N, need you M", what the run spent, the
 * round's database line and the "round degraded" reason: the two Workday
 * lanes that failed (exit 75) in 47015143821 say nowhere in their logs why.
 *
 * exitFlushed(code) waits (bounded) until stdout and stderr have handed
 * everything to the operating system, then exits with the same code. The
 * code is never changed; a stream that cannot drain within the bound exits
 * as before. Prints nothing itself.
 */

/** Bytes still queued in the process for these streams (0 when none or unknown). */
export function pendingOutput(streams = [process.stdout, process.stderr]) {
  let n = 0;
  for (const s of streams) {
    const w = Number(s?.writableLength ?? 0);
    if (Number.isFinite(w) && w > 0 && !s?.destroyed) n += w;
  }
  return n;
}

/**
 * Resolves once nothing is queued for the streams, or after maxMs. True when
 * drained, false when the bound was reached. Never throws.
 */
export async function drained({ streams = [process.stdout, process.stderr], maxMs = 60_000, stepMs = 20, now = () => Date.now(), sleep = (ms) => new Promise((r) => setTimeout(r, ms)) } = {}) {
  const t0 = now();
  for (;;) {
    let left = 0;
    try { left = pendingOutput(streams); } catch { return true; }
    if (!left) return true;
    if (now() - t0 >= maxMs) return false;
    await sleep(stepMs);
  }
}

/** Exits with `code` once the output is out (bounded by maxMs). The code is passed through unchanged. */
export async function exitFlushed(code, { exit = (c) => process.exit(c), ...opts } = {}) {
  await drained(opts).catch(() => false);
  return exit(code);
}
