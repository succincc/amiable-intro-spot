/**
 * fetchpin.mjs: a pinned download for CI, from the cache when it is there,
 * otherwise fetched with bounded retries, and in both cases checked against
 * its known sha256 before anything uses it (docs/CI-AUDIT.md).
 *
 * On 1 Dec three e2e runs (fc/int 00:53, fc/answers 02:21, fc/hot 02:50 UTC)
 * failed before any test ran: GitHub's release download of PostgREST
 * answered HTTP 618 once, curl gave up at the first answer, and every later
 * step then failed on the missing binary. Nothing was cached, so every e2e
 * run downloaded it again.
 *
 *   node fetchpin.mjs <url> <sha256> <file>
 *
 * - <file> already there with the right hash (restored by actions/cache):
 *   used as it is, nothing downloaded.
 * - <file> there with another hash: removed and downloaded again.
 * - download: at most FETCHPIN_TRIES tries (default 5), exponential backoff
 *   with full jitter (2 s base, 60 s cap); retried only on no answer, a
 *   timeout, 408, 429, a 5xx, a non-standard status (>= 600, such as 618)
 *   or a body that does not hash right; any other 4xx stops at once.
 * - written to <file>.part and renamed only once the hash matches.
 *
 * Exit 0 with the file in place and verified; exit 1 otherwise. Prints
 * counts and the outcome only.
 */
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { pathToFileURL } from "node:url";
import "./quiet.mjs";

/** Whether an HTTP status (0 = no answer) is worth another try. */
export function retryable(status) {
  const s = Number(status) || 0;
  return s === 0 || s === 408 || s === 429 || (s >= 500 && s <= 599) || s >= 600;
}

/** Waits before try 2, 3, ...: exponential with full jitter, bounded. */
export function delays(tries, rnd = Math.random, baseMs = 2000, capMs = 60_000) {
  return Array.from({ length: Math.max(0, tries - 1) }, (_, i) => Math.max(250, Math.floor(rnd() * Math.min(capMs, baseMs * 2 ** i))));
}

export function sha256Of(buf) {
  return crypto.createHash("sha256").update(buf).digest("hex");
}

function fileHash(file) {
  try { return sha256Of(fs.readFileSync(file)); } catch { return null; }
}

/**
 * The file at `out`, verified. Returns { ok, source: "cache" | "download",
 * tries, statuses } or { ok: false, reason, tries, statuses }.
 */
export async function fetchPinned({ url, sha256, out, tries = 5, fetchImpl = fetch, sleep = (ms) => new Promise((r) => setTimeout(r, ms)), rnd = Math.random, timeoutMs = 180_000 }) {
  const want = String(sha256 || "").toLowerCase();
  if (!/^[0-9a-f]{64}$/.test(want)) return { ok: false, reason: "no valid sha256 given", tries: 0, statuses: [] };
  const have = fileHash(out);
  if (have === want) return { ok: true, source: "cache", tries: 0, statuses: [] };
  if (have !== null) fs.rmSync(out, { force: true });
  fs.mkdirSync(path.dirname(path.resolve(out)), { recursive: true });
  const waits = delays(tries, rnd);
  const statuses = [];
  for (let i = 0; i < tries; i++) {
    let status = 0;
    try {
      const res = await fetchImpl(url, { redirect: "follow", signal: AbortSignal.timeout(timeoutMs) });
      status = res.status;
      if (res.ok) {
        const buf = Buffer.from(await res.arrayBuffer());
        if (sha256Of(buf) === want) {
          fs.writeFileSync(`${out}.part`, buf);
          fs.renameSync(`${out}.part`, out);
          statuses.push(status);
          return { ok: true, source: "download", tries: i + 1, statuses };
        }
        status = "hash";
      }
    } catch (e) {
      status = e?.name === "TimeoutError" ? "timeout" : 0;
    }
    statuses.push(status);
    const again = status === "hash" || status === "timeout" || retryable(status);
    if (!again) return { ok: false, reason: `HTTP ${status}, not retried`, tries: i + 1, statuses };
    if (i < tries - 1) await sleep(waits[i]);
  }
  return { ok: false, reason: `no verified copy after ${tries} tries`, tries, statuses };
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  const [url, sha256, out] = process.argv.slice(2);
  if (!url || !sha256 || !out) {
    console.error("usage: node fetchpin.mjs <url> <sha256> <file>");
    process.exit(2);
  }
  const tries = Math.min(8, Math.max(1, Number(process.env.FETCHPIN_TRIES) || 5));
  const r = await fetchPinned({ url, sha256, out, tries });
  const name = path.basename(out);
  if (r.ok) console.log(`fetchpin: ${name} ${r.source === "cache" ? "from the cache" : `downloaded in ${r.tries} tr${r.tries === 1 ? "y" : "ies"}`}, sha256 verified`);
  else console.error(`fetchpin: ${name} not available: ${r.reason}; answers ${JSON.stringify(r.statuses)}`);
  process.exit(r.ok ? 0 : 1);
}
