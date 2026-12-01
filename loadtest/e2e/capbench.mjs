// SYNTHETIC capacity of the database path for ONE person at 300, 1,000,
// 5,000 and 10,000 applications a day (apx/perf; owner, 1 Dec: an optional
// cap, so what bounds a person is capacity, not a quota).
//
// The production structure with every migration (stack.mjs, E2E_MIGRATIONS=1,
// including 20261206140000: NULL cap = no personal limit, the runaway circuit),
// the real database API (PostgREST behind the stand-in sign-in), one made-up
// person with no personal limit and L queued postings. A day is simulated as
// 24 hours: each hour, L/24 applications, W workers side by side as a lane
// runs them, each through the real calls in the engine's order:
//   rpc/claim_next_job -> rpc/begin_submit -> PATCH the row as sent.
// Between hours the record's clock is moved back an hour (submitted_at,
// applied_at), as the hour passing would. No browser, no employer, no model:
// the browser path is measured elsewhere (production 25-131 s an application
// a lane). Then one burst: 700 presses inside one hour, which the runaway
// circuit (600 an hour) must stop.
//
// Per level: claims a second, p50/p95 of each call, errors, refusals, the
// person's rows and the database's size. Counts and timings only.
//
//   node loadtest/e2e/capbench.mjs [levels] [workers]
import { stack, psql, REST } from "./stack.mjs";

process.env.E2E_MIGRATIONS = "1";
const LEVELS = String(process.argv[2] || "300,1000,5000,10000").split(",").map(Number).filter((n) => n > 0);
const W = Number(process.argv[3] || 6);
const UID = "00000000-0000-4000-8000-000000000001";

await stack(1, 0);
psql(`update public.search_config set daily_cap = null where user_id = '${UID}';`);

const sign = await fetch(`${REST}/auth/v1/token?grant_type=password`, { method: "POST", headers: { apikey: "e2e", "Content-Type": "application/json" }, body: JSON.stringify({ email: "person1@example.test", password: "synthetic-1" }) });
const token = (await sign.json()).access_token;
const H = { apikey: "e2e", Authorization: `Bearer ${token}`, "Content-Type": "application/json" };
const call = async (path, init) => {
  const t = performance.now();
  const res = await fetch(`${REST}/rest/v1/${path}`, { ...init, headers: { ...H, ...(init?.headers ?? {}) } });
  const body = res.status === 204 ? null : await res.json().catch(() => null);
  return { ok: res.ok, status: res.status, body, ms: performance.now() - t };
};
const pct = (xs, p) => { if (!xs.length) return null; const s = [...xs].sort((a, b) => a - b); return Math.round(s[Math.min(s.length - 1, Math.floor((p / 100) * s.length))] * 10) / 10; };

function seed(n) {
  psql(`delete from public.jobs where user_id = '${UID}';
    insert into public.jobs (user_id, url, apply_url, title, company, location, remote, description, source, ats, score, status, posted_at, found_at)
    select '${UID}', 'https://example.test/cap/' || g, 'https://example.test/cap/' || g, 'Store Associate', 'Synthetic Employer ' || g, 'Remote', true, 'Synthetic.', 'synthetic', 'none', 9, 'queued', now() - interval '1 day', now()
    from generate_series(1, ${n}) g;`);
}
const shiftHour = () => psql(`update public.jobs set submitted_at = submitted_at - interval '1 hour', applied_at = applied_at - interval '1 hour' where user_id = '${UID}' and (submitted_at is not null or applied_at is not null);`);

async function hour(n, lat, counts) {
  let left = n;
  const worker = async () => {
    while (left > 0) {
      left--;
      const c = await call("rpc/claim_next_job", { method: "POST", body: "{}" });
      lat.claim.push(c.ms);
      const got = Array.isArray(c.body) ? c.body[0] : null;
      if (!c.ok) { counts.errors++; continue; }
      if (!got) { counts.empty++; continue; }
      const p = await call("rpc/begin_submit", { method: "POST", body: JSON.stringify({ p_job: got.id, p_watched: false }) });
      lat.press.push(p.ms);
      if (!p.ok) { counts.errors++; continue; }
      if (p.body !== "go") { counts.refused[p.body] = (counts.refused[p.body] ?? 0) + 1; await call(`jobs?id=eq.${got.id}`, { method: "PATCH", headers: { Prefer: "return=minimal" }, body: JSON.stringify({ status: "queued" }) }); continue; }
      const s = await call(`jobs?id=eq.${got.id}`, { method: "PATCH", headers: { Prefer: "return=minimal" }, body: JSON.stringify({ status: "applied", applied_at: new Date().toISOString(), help_reason: null }) });
      lat.sent.push(s.ms);
      if (!s.ok) counts.errors++; else counts.sent++;
    }
  };
  await Promise.all(Array.from({ length: W }, worker));
}

console.log(`SYNTHETIC capacity of the database path, one person, no personal limit, ${W} workers side by side, local Postgres + PostgREST. Not production; no browser.`);
for (const L of LEVELS) {
  seed(L);
  const lat = { claim: [], press: [], sent: [] };
  const counts = { sent: 0, empty: 0, errors: 0, refused: {} };
  const t0 = performance.now();
  const per = Array.from({ length: 24 }, (_, h) => Math.floor(L / 24) + (h < L % 24 ? 1 : 0));
  const hourMs = [];
  for (const n of per) { const th = performance.now(); await hour(n, lat, counts); hourMs.push(performance.now() - th); shiftHour(); }
  const secs = (performance.now() - t0) / 1000;
  const size = psql("select pg_database_size(current_database())");
  console.log(JSON.stringify({
    level: L, perHour: Math.ceil(L / 24), sent: counts.sent, empty: counts.empty, errors: counts.errors, refused: counts.refused,
    seconds: Math.round(secs * 10) / 10, applicationsPerSec: Math.round((counts.sent / secs) * 10) / 10,
    claimP50ms: pct(lat.claim, 50), claimP95ms: pct(lat.claim, 95), pressP95ms: pct(lat.press, 95), markP95ms: pct(lat.sent, 95),
    firstHourSec: Math.round(hourMs[0] / 100) / 10, lastHourSec: Math.round(hourMs.at(-1) / 100) / 10,
    dbMB: Math.round(Number(size) / 1048576),
  }));
}
// The runaway circuit: 700 presses inside one hour.
seed(700);
const lat = { claim: [], press: [], sent: [] };
const counts = { sent: 0, empty: 0, errors: 0, refused: {} };
await hour(700, lat, counts);
console.log(JSON.stringify({ burst: 700, withinOneHour: true, sent: counts.sent, refused: counts.refused, errors: counts.errors }));
const ok = counts.sent === 600 && (counts.refused.cap ?? 0) === 100 && counts.errors === 0;
console.log(ok ? "capbench: the runaway circuit stopped the burst at 600 an hour; no personal limit otherwise" : "capbench: FAILED: the runaway circuit did not hold at 600 an hour");
process.exit(ok ? 0 : 1);
