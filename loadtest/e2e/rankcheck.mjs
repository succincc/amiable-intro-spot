// Opportunity ranking on the mock stack (called by mock2.mjs): the HELD
// migration (docs/completion/20261202130000_fit_rank_order.sql) applied to
// the test database only; per candidate a queue of scored fixture postings
// (some matching their own titles, some not, plus one of each kind the claim
// must never take: held, pressed, three attempts, not queued); the real
// fitwrite.mjs through forusers.mjs (the owner acting as each person, as
// the workflow runs it); then claim_next_job called AS the person until it
// returns nothing. Claim order must equal score+fit_rank desc, found_at asc;
// the never-take postings must stay untouched; a cap of 2 must stop at 2.
// Prints one JSON line.
import { spawnSync } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, "../..");
const DB = process.env.E2E_DB;
const UIDS = JSON.parse(process.env.M2_UIDS || "[]");
const PORTAL = process.env.M2_PORTAL;
const lit = (s) => `'${String(s).replace(/'/g, "''")}'`;
const sh = (cmd, args, opts = {}) => {
  const r = spawnSync(cmd, args, { encoding: "utf8", maxBuffer: 64 << 20, ...opts });
  if (r.status !== 0) throw new Error(`${cmd}: ${(r.stderr || r.stdout).slice(-400)}`);
  return r.stdout;
};
const psql = (q) => sh("psql", ["-U", "postgres", "-d", DB, "-qtA", "-v", "ON_ERROR_STOP=1", "-c", q]).trim();
const asPerson = (uid, q) => psql(`begin; set local role authenticated; set local "request.jwt.claims" = ${lit(JSON.stringify({ sub: uid, role: "authenticated" }))}; ${q}; commit;`);
const b64 = (o) => Buffer.from(JSON.stringify(o)).toString("base64url");
const ANON = (() => { const b = `${b64({ alg: "HS256", typ: "JWT" })}.${b64({ role: "anon", iat: 1, exp: 4102444800 })}`; return `${b}.${crypto.createHmac("sha256", process.env.M2_SECRET).update(b).digest("base64url")}`; })();

// The fit order was held in docs/completion until it shipped; it is now among supabase/migrations (applied with
// the others, and idempotent): applied again from wherever it is.
const FIT_ORDER = ["supabase/migrations/20261202130000_fit_rank_order.sql", "docs/completion/20261202130000_fit_rank_order.sql"].map((f) => path.join(ROOT, f)).find((f) => fs.existsSync(f));
sh("psql", ["-U", "postgres", "-d", DB, "-q", "-v", "ON_ERROR_STOP=1", "-f", FIT_ORDER]);

const people = [];
for (const [i, uid] of UIDS.entries()) {
  const titles = psql(`select coalesce(array_to_string(titles, '|'), '') from public.search_config where user_id = ${lit(uid)}`).split("|").filter(Boolean);
  const own = titles[0] || "Coordinator";
  const plan = [
    // [title, score, kind]
    [own, 7, "ok"], ["Forklift Operator", 8, "ok"], [titles[1] || own, 6, "ok"], ["Night Security Guard", 7, "ok"], [`Senior ${own}`, 8, "ok"], ["Line Cook", 6, "ok"],
    [own, 10, "held"], [own, 10, "pressed"], [own, 10, "three-attempts"], [own, 10, "skipped"],
  ];
  plan.forEach(([title, score, kind], k) => {
    const n = 50000 + i * 100 + k;
    psql(`insert into public.jobs (user_id, url, apply_url, title, company, location, remote, description, source, ats, score, status, posted_at, found_at, attempts, submitted_at, send_hold)
      values (${lit(uid)}, ${lit(`${PORTAL}/apply/${n}`)}, ${lit(`${PORTAL}/apply/${n}`)}, ${lit(title)}, ${lit(`Fixture Employer ${n}`)}, 'Remote', true,
      ${lit(`Fixture Employer is hiring a ${title}. Full-time. Fixture posting for the ranking check.`)}, 'fixture', 'none', ${score},
      ${lit(kind === "skipped" ? "skipped" : "queued")}, now() - interval '6 days', now() - interval '${k} minutes', ${kind === "three-attempts" ? 3 : 0},
      ${kind === "pressed" ? "now() - interval '1 day'" : "null"}, ${kind === "held" ? "'uncertain'" : "null"})`);
  });
  people.push({ uid, i });
}

// The real writer, as the workflow runs it: the owner signed in, acting as each approved person in turn.
const run = spawnSync(process.execPath, [path.join(ROOT, "forusers.mjs"), "fitwrite.mjs"], {
  cwd: ROOT, encoding: "utf8", timeout: 300000,
  env: { ...process.env, SUPABASE_URL: process.env.M2_REST, SUPABASE_ANON_KEY: ANON, APPLYPILOT_EMAIL: "person1@example.test", APPLYPILOT_PASSWORD: "synthetic-1", APPLY: "true", FIT_RANK_WRITE: "1", FORUSERS_PARALLEL: "1", GEMINI_API_KEY: "", GROQ_API_KEY: "", OPENROUTER_API_KEY: "" },
});
const fitLines = `${run.stdout}\n${run.stderr}`.split("\n").filter((l) => /fit rank/.test(l));

const out = { fitwrite: { exit: run.status, lines: fitLines.slice(0, 6) }, people: [] };
for (const p of people) {
  const rows = psql(`select id || '|' || title || '|' || score || '|' || coalesce(fit_rank::text, '') || '|' || to_char(found_at, 'YYYYMMDDHH24MISSUS') || '|' || status || '|' || attempts || '|' || (submitted_at is not null) || '|' || (send_hold is not null) from public.jobs where user_id = ${lit(p.uid)} and source = 'fixture'`)
    .split("\n").filter(Boolean).map((l) => { const [id, title, score, fit, found, status, attempts, pressed, held] = l.split("|"); return { id, title, score: Number(score), fit: fit === "" ? null : Number(fit), found, status, attempts: Number(attempts), pressed: pressed === "true" || pressed === "t", held: held === "true" || held === "t" }; });
  const eligible = rows.filter((r) => r.status === "queued" && r.attempts < 3 && !r.pressed && !r.held);
  const expected = [...eligible].sort((a, b) => (b.score + (b.fit ?? 0)) - (a.score + (a.fit ?? 0)) || a.found.localeCompare(b.found)).map((r) => r.id);
  const byScoreOnly = [...eligible].sort((a, b) => b.score - a.score || a.found.localeCompare(b.found)).map((r) => r.id);
  const claimed = [];
  for (let k = 0; k < 20; k++) {
    const got = asPerson(p.uid, "select id from public.claim_next_job()").split("\n").filter(Boolean).at(-1);
    if (!got) break;
    claimed.push(got);
  }
  const never = rows.filter((r) => !eligible.includes(r)).map((r) => r.id);
  const touched = never.filter((id) => claimed.includes(id));
  const neverAfter = psql(`select count(*) from public.jobs where id in (${never.map(lit).join(",")}) and status = 'applying'`);
  // The cap: back to queued, cap 2, claim again.
  // Postings the person's discovery queued (not this check's fixtures) are claimed in the same order; they are
  // put back too, and the order is compared on the fixtures alone.
  const putBack = () => psql(`update public.jobs set status = 'queued', attempts = 0 where user_id = ${lit(p.uid)} and status = 'applying' and (source = 'fixture' or id in (${[...claimed, "00000000-0000-0000-0000-000000000000"].map(lit).join(",")}))`);
  putBack();
  const cap0 = psql(`select daily_cap from public.search_config where user_id = ${lit(p.uid)}`);
  psql(`update public.search_config set daily_cap = 2 where user_id = ${lit(p.uid)}`);
  let capped = 0;
  for (let k = 0; k < 6; k++) if (asPerson(p.uid, "select id from public.claim_next_job()").split("\n").filter(Boolean).length) capped++;
  psql(`update public.search_config set daily_cap = ${Number(cap0) || 300} where user_id = ${lit(p.uid)}`);
  putBack();
  const claimedFixtures = claimed.filter((id) => rows.some((r) => r.id === id));
  const name = (id) => { const r = rows.find((x) => x.id === id); if (!r) return "(a posting of the person's own discovery)"; return `${r.title} (${r.score}${r.fit == null ? "" : `${r.fit >= 0 ? "+" : ""}${r.fit}`})`; };
  out.people.push({
    person: p.i,
    fitWritten: rows.filter((r) => r.fit != null).length,
    claimOrder: claimed.map(name),
    otherClaimed: claimed.length - claimedFixtures.length,
    orderMatches: JSON.stringify(claimedFixtures) === JSON.stringify(expected),
    fitChangedOrder: JSON.stringify(expected) !== JSON.stringify(byScoreOnly),
    neverTakeClaimed: touched.length + Number(neverAfter),
    capOf2Claimed: capped,
  });
}
out.ok = out.people.every((p) => p.orderMatches && !p.neverTakeClaimed && p.capOf2Claimed === 2);
console.log(JSON.stringify(out));
if (process.env.M2_OUT) (await import("node:fs")).writeFileSync(`${process.env.M2_OUT}/rank.json`, JSON.stringify(out, null, 2));
process.exit(out.ok ? 0 : 1);
