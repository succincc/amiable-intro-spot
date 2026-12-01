/**
 * health.mjs: is the production database reachable, and which part answers?
 * Read-only. Prints status codes, timings and the kind of answer only: never
 * a body, a token, an address or a row. One sign-in at most per run.
 *
 *   edge      DNS for the project's host, and whether its edge answers at all
 *   auth      the sign-in service's own health page
 *   api       the data API's root
 *   sign-in   one password sign-in with the engine's account
 *   read      one row's id from a table the account can read (only if signed in)
 *
 * A 52x answer comes from the edge in front of the database (Cloudflare):
 * 522 = the edge could not reach the database server in time; 520 = the
 * server answered with something the edge did not understand; 504 = a
 * gateway timed out. Those are the edge's words, not a diagnosis.
 */
import { login } from "./enginecreds.mjs";
import dns from "node:dns/promises";
import { guardLogs } from "./quiet.mjs";

guardLogs();

const URL_ = process.env.SUPABASE_URL;
const KEY = process.env.SUPABASE_ANON_KEY;
const { email: EMAIL, password: PASS } = login();
const ROUNDS = Number(process.env.HEALTH_ROUNDS || 3);
const host = new URL(URL_).host;

async function probe(name, url, init = {}) {
  const t0 = Date.now();
  try {
    const res = await fetch(url, { ...init, signal: AbortSignal.timeout(30_000) });
    const ms = Date.now() - t0;
    const via = res.headers.get("server") ?? "?";
    const ray = res.headers.has("cf-ray") ? "edge ray present" : "no edge ray";
    let kind = "";
    if (init.code) {
      const t = (await res.text().catch(() => "")).slice(0, 2000);
      let c = null; try { const j = JSON.parse(t); c = Array.isArray(j) ? `${j.length} row(s)` : (j.code ?? j.error_code ?? null); } catch { /* not JSON */ }
      kind = c ? ` (answered: ${String(c).slice(0, 24)})` : "";
    } else if (res.status >= 500) {
      const t = (await res.text().catch(() => "")).slice(0, 4000);
      const m = t.match(/Error code (\d{3})|<title>[^<]*?(\d{3})[^<]*<\/title>/i);
      kind = m ? ` (the edge's page: error ${m[1] ?? m[2]})` : t.startsWith("{") ? " (a JSON error from the service)" : "";
    } else if (!init.keep) await res.body?.cancel().catch(() => {});
    console.log(`  ${name}: ${res.status} in ${(ms / 1000).toFixed(1)} s, via ${via}, ${ray}${kind}`);
    return { status: res.status, ms, res };
  } catch (e) {
    const ms = Date.now() - t0;
    console.log(`  ${name}: no answer in ${(ms / 1000).toFixed(1)} s (${String(e?.cause?.code ?? e?.name ?? "error")})`);
    return { status: 0, ms };
  }
}

const verdict = { edge: false, auth: false, api: false, db: false, signin: "not tried", read: "not tried" };
try {
  const a = await dns.lookup(host, { all: true });
  console.log(`health: DNS for the project's host: ${a.length} address(es)`);
} catch (e) {
  console.log(`health: DNS for the project's host failed (${e.code})`);
}
for (let r = 1; r <= ROUNDS; r++) {
  console.log(`health: round ${r} of ${ROUNDS} at ${new Date().toISOString()}`);
  const h = await probe("auth health", `${URL_}/auth/v1/health`, { headers: { apikey: KEY } });
  const api = await probe("data API", `${URL_}/rest/v1/`, { headers: { apikey: KEY } });
  // A query the database itself must answer (as anon: no rows, or a refusal in the database's own words).
  const db = await probe("database through the data API", `${URL_}/rest/v1/companies?select=id&limit=1`, { headers: { apikey: KEY }, code: true });
  if (db.status && db.status < 500) verdict.db = true;
  if (h.status) verdict.edge = true;
  if (h.status === 200) verdict.auth = true;
  if (api.status && api.status < 500) verdict.api = true;
  if (r === 1 && EMAIL && PASS) {
    const s = await probe("sign-in", `${URL_}/auth/v1/token?grant_type=password`, {
      method: "POST", headers: { apikey: KEY, "Content-Type": "application/json" }, body: JSON.stringify({ email: EMAIL, password: PASS }), keep: true,
    });
    verdict.signin = s.status === 200 ? "ok" : `failed ${s.status || "no answer"}`;
    if (s.status === 200) {
      const tok = (await s.res.json().catch(() => ({}))).access_token;
      const rd = await probe("one row read", `${URL_}/rest/v1/search_config?select=user_id&limit=1`, { headers: { apikey: KEY, Authorization: `Bearer ${tok}` } });
      verdict.read = rd.status === 200 ? "ok" : `failed ${rd.status || "no answer"}`;
    }
  }
  if (r < ROUNDS) await new Promise((res) => setTimeout(res, 10_000));
}
console.log(`health verdict: edge answers ${verdict.edge ? "yes" : "no"}; sign-in service healthy ${verdict.auth ? "yes" : "no"}; data API answers ${verdict.api ? "yes" : "no"}; database answers through it ${verdict.db ? "yes" : "no"}; sign-in ${verdict.signin}; database read ${verdict.read}`);
