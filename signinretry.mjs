/**
 * signinretry.mjs: the engine's sign-in to the database, with bounded retries.
 *
 * Only an answer that says the database could not be reached is tried again:
 * no answer at all (DNS, TLS, timeout, reset) or a 5xx from the edge in front
 * of it (522: the edge could not reach the database in time; 520, 502, 503,
 * 504). A 4xx (a wrong password, a refused account, a rate limit) is never
 * retried: it is not going to change by asking again. At most len(waits)+1
 * tries, a little over a minute in all with the defaults, then the caller is
 * told plainly that the database could not be reached.
 */
export const SIGNIN_WAITS = [10_000, 30_000];

export async function signInWithRetry({ fetchImpl = fetch, url, headers, body, waits = SIGNIN_WAITS, sleep = (ms) => new Promise((r) => setTimeout(r, ms)), log = () => {}, timeoutMs = 45_000 }) {
  for (let i = 0; ; i++) {
    let res = null;
    let why = "";
    try {
      res = await fetchImpl(url, { method: "POST", headers, body, signal: AbortSignal.timeout(timeoutMs) });
    } catch (e) {
      why = `no answer (${String(e?.cause?.code ?? e?.name ?? "error")})`;
    }
    if (res?.ok) return res.json();
    if (res && res.status < 500) {
      const text = (await res.text().catch(() => "")).slice(0, 200);
      throw new Error(`Sign-in failed ${res.status}: ${text}`);
    }
    if (res) {
      why = `${res.status} from the database's edge`;
      await res.body?.cancel?.().catch(() => {});
    }
    if (i < waits.length) {
      log(`database sign-in: ${why}; trying again in ${Math.round(waits[i] / 1000)} s (${i + 1} of ${waits.length} retries)`);
      await sleep(waits[i]);
      continue;
    }
    throw new Error(`Sign-in failed ${res ? res.status : "with no answer"} after ${i + 1} tries: the database could not be reached; nothing was claimed or changed, and the next round tries again`);
  }
}
