// Whether the published panel's clock route refuses a request without the
// engine's key (src/routes/api/public/cron/tick.ts, 30 Nov 2026).
//
//   node clockcheck.mjs [https://applynow.lol]
//
// It asks only when the live build was made from sources that carry the key
// check: the live /version.json fingerprint must be one main stamped at or
// after KEYED_SINCE. Otherwise nothing is asked, so this check can never set
// off the old route's work itself. Without the key it sends a GET, a POST and
// a POST with a wrong key, and prints only the status codes.
import "./quiet.mjs";

export const KEYED_SINCE = "2026-11-30T19:00:00Z"; // f27c370's stamp (19:07:55 UTC) is the first with the check

/** Ask only when the live fingerprint is one of the keyed stamps. */
export function shouldAsk(liveSource, keyedSources) {
  return typeof liveSource === "string" && /^[0-9a-f]{64}$/.test(liveSource) && keyedSources.includes(liveSource);
}

/** The verdict from the three status codes. */
export function verdict(codes) {
  return codes.length === 3 && codes.every((c) => c === 401) ? "refused without the key (all 401)" : `NOT refused: ${codes.join(", ")}`;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const BASE = (process.argv[2] ?? "https://applynow.lol").replace(/\/$/, "");
  const repo = process.env.GITHUB_REPOSITORY || "succincc/amiable-intro-spot";
  const gh = { "User-Agent": "clockcheck", Accept: "application/vnd.github+json", ...(process.env.GITHUB_TOKEN ? { Authorization: `Bearer ${process.env.GITHUB_TOKEN}` } : {}) };
  const json = async (url, headers = {}) => {
    try {
      const r = await fetch(url, { headers: { "User-Agent": "clockcheck", "Cache-Control": "no-cache", ...headers } });
      return r.ok ? await r.json() : null;
    } catch {
      return null;
    }
  };
  const live = await json(`${BASE}/version.json?t=${Date.now()}`);
  const commits = (await json(`https://api.github.com/repos/${repo}/commits?sha=main&path=public/version.json&since=${KEYED_SINCE}&per_page=50`, gh)) ?? [];
  const keyed = [];
  for (const c of commits) {
    const m = await json(`https://raw.githubusercontent.com/${repo}/${c.sha}/public/version.json`);
    if (typeof m?.source === "string") keyed.push(m.source);
  }
  if (!shouldAsk(live?.source, keyed)) {
    console.log(`clock route: the live build (${live?.release ?? "no marker"}) is not one stamped with the key check (${keyed.length} keyed stamp(s) on main); not asked`);
  } else {
    const url = `${BASE}/api/public/cron/tick`;
    const ask = async (init) => {
      try {
        return (await fetch(url, { ...init, redirect: "manual", signal: AbortSignal.timeout(20_000) })).status;
      } catch {
        return 0;
      }
    };
    const codes = [
      await ask({ method: "GET" }),
      await ask({ method: "POST", headers: { "Content-Type": "application/json" }, body: "{}" }),
      await ask({ method: "POST", headers: { "Content-Type": "application/json", "x-engine-key": "not-the-key" }, body: '{"patient":true}' }),
    ];
    console.log(`clock route (live ${live.release}): GET ${codes[0]}, POST ${codes[1]}, POST with a wrong key ${codes[2]}: ${verdict(codes)}`);
  }
}
