// SYNTHETIC scale benchmark: 30, 100, 500 and 1,000 made-up people on a
// throwaway Postgres with the production structure (the baseline and every
// migration since, as stack.mjs builds it with E2E_MIGRATIONS=1), the REAL
// claim functions (claim_next_job with its per-person advisory lock and
// daily cap; begin_submit, the last word before a press), the real row
// rules (own_rows, app_uid, x-act-as) and stand-ins for everything outside:
// employers answer at once (no browser), no mail, no model. No network.
//
// Per size it measures:
//   claims      W workers at once, each serving its part of the people
//               (partition.mjs, a stable hash of the id), each claim and
//               each press its own transaction, as each request is for the
//               engine: claims a second, latency p50/p95, applications a
//               worker-minute (the database's share only)
//   contention  the same people claimed by every worker at once (a
//               partition misconfigured on purpose): taken twice must be 0,
//               the cap must hold; and the wait the per-person lock adds
//   fair share  capacity cut to a third of what is wanted: slots shared by
//               fairshare.mjs allot (least served first) against the old
//               fixed order; Jain's index and the least served person
//   caps        every person's presses today against their own cap
//               (search_config.daily_cap; 50 where never set; owner 300)
//   growth      one synthetic day per person (the measured rates: 62 finds,
//               14 applications, growth.mjs RATES.measured): bytes a person a day
//   queue       queued postings before and after, per person
//   fan-out     the GitHub jobs and database requests one round starts at
//               this size, from the workflows' own numbers
//   discovery   quick.mjs sweepDue (the real shared reader, the real polite
//               client) over stand-in employers: requests to each employer
//               against the people interested in it (must stay flat)
//   isolation   as each person: rows of anybody else visible in every
//               table with a user_id (must be 0); a person naming another
//               (x-act-as) without being the owner sees only their own
//
//   PGHOST=... PGPORT=... node loadtest/e2e/scale.mjs [sizes] [workers]
//
// Counts and seconds only. What it does NOT say: how long a real
// employer's form takes (production: 25-131 s an application, scale.mjs),
// or how Supabase's shared free instance behaves (this is a local server).
import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { sh, psqlFile, ROOT, TMP } from "./stack.mjs";
import { partition, balance } from "../../partition.mjs";
import { allot, jain, capOf } from "../../fairshare.mjs";

const SIZES = (process.argv[2] || "30,100,500,1000").split(",").map(Number).filter((n) => n > 0);
const WORKERS = Number(process.argv[3] || 8);
const BASE = process.env.SCALE_DB || "apn_scale";
const QUEUE = Number(process.env.SCALE_QUEUE || 24); // queued postings a person, before the round
const TURN = Number(process.env.SCALE_TURN || 6); // claims a person a turn (MAX_JOBS in miniature)
const uid = (g) => `00000000-0000-4000-8000-${String(g).padStart(12, "0")}`;
const OWNER = uid(1);

const run = (db, sql) =>
  new Promise((resolve) => {
    const p = spawn("psql", ["-U", "postgres", "-d", db, "-v", "ON_ERROR_STOP=1", "-qtA", "-f", "-"], { env: process.env });
    let out = "";
    let err = "";
    p.stdout.on("data", (d) => (out += d));
    p.stderr.on("data", (d) => (err += d));
    p.on("close", (code) => resolve({ code, out: out.trim(), err }));
    p.stdin.end(sql);
  });
const one = async (db, sql) => {
  const r = await run(db, sql);
  if (r.code !== 0) throw new Error(r.err.split("\n").filter((l) => /ERROR|DETAIL|CONTEXT/.test(l)).join(" | ").slice(0, 600));
  return r.out;
};
const notices = (text, tag) => [...text.matchAll(new RegExp(`${tag} ([^\\n]*)`, "g"))].map((m) => m[1].trim().split(/\s+/));
const pct = (xs, q) => { const s = [...xs].sort((a, b) => a - b); return s.length ? s[Math.min(s.length - 1, Math.floor(q * (s.length - 1)))] : null; };

/** The production structure once, as a template every size copies. */
async function template() {
  sh("node", [path.join(ROOT, "rebuild.mjs"), "sql", path.join(ROOT, "supabase/baseline/schema.json"), `${TMP}/rebuild.sql`]);
  sh("psql", ["-U", "postgres", "-q", "-c", `drop database if exists ${BASE}_t with (force)`, "-c", `create database ${BASE}_t`]);
  sh("psql", ["-U", "postgres", "-d", `${BASE}_t`, "-q", "-f", path.join(ROOT, "loadtest/supabase-shim.sql")]);
  psqlFile(`${TMP}/rebuild.sql`, `${BASE}_t`);
  fs.writeFileSync(`${TMP}/migrations.sql`, fs.readdirSync(path.join(ROOT, "supabase/migrations")).filter((f) => f.endsWith(".sql") && f >= "20261128060000").sort()
    .map((f) => fs.readFileSync(path.join(ROOT, "supabase/migrations", f), "utf8")).join("\n"));
  psqlFile(`${TMP}/migrations.sql`, `${BASE}_t`);
}

/** N people: the first the owner; caps 300 (owner), 10, 30, or never set (50). */
function seedSql(n) {
  return `
insert into auth.users (id, email) select ('00000000-0000-4000-8000-' || lpad(g::text, 12, '0'))::uuid, 'person' || g || '@example.test' from generate_series(1, ${n}) g;
insert into public.app_owner (user_id) values ('${OWNER}');
insert into public.members (user_id, email, full_name, status) select ('00000000-0000-4000-8000-' || lpad(g::text, 12, '0'))::uuid, 'person' || g || '@example.test', 'Person ' || g, 'approved' from generate_series(2, ${n}) g;
insert into public.profile (id, user_id, full_name, email, phone, city, state, country, postal_code, work_authorized, needs_sponsorship, over_18, citizenship, resume_text, autopilot, home_state, tailor_resumes, create_accounts, years_experience, education_level)
  select 1, ('00000000-0000-4000-8000-' || lpad(g::text, 12, '0'))::uuid, 'Person ' || g, 'person' || g || '@example.test', '555-010-0000', 'Edison', 'NJ', 'United States', '08817', true, false, true, 'United States', 'Synthetic resume', true, 'NJ', false, false, 3, 'High School'
  from generate_series(1, ${n}) g;
insert into public.search_config (id, user_id, titles, daily_cap, radius_miles, remote_ok, include_remote)
  select 1, ('00000000-0000-4000-8000-' || lpad(g::text, 12, '0'))::uuid, array['Store Associate'],
         case when g = 1 then 300 when g % 4 = 0 then null when g % 4 = 1 then 10 else 30 end, 25, true, true
  from generate_series(1, ${n}) g;
insert into public.jobs (user_id, url, apply_url, title, company, location, remote, description, source, ats, score, status, posted_at, found_at)
  select ('00000000-0000-4000-8000-' || lpad(g::text, 12, '0'))::uuid, 'https://employer.test/' || g || '/' || k, 'https://employer.test/' || g || '/' || k,
         'Store Associate', 'Employer ' || (k % 40), 'Edison, NJ', false, repeat('Synthetic posting text. ', 25), 'synthetic',
         (array['workday','greenhouse','oracle','none'])[1 + k % 4], 5 + (k * 7 + g) % 6, 'queued', now() - ((k % 5) || ' days')::interval, now() - interval '1 hour'
  from generate_series(1, ${n}) g, generate_series(1, ${QUEUE}) k;
-- People who never set a cap (50, begin_submit's own default) have more than 50 waiting, so the cap at the press is met.
insert into public.jobs (user_id, url, apply_url, title, company, location, remote, description, source, ats, score, status, posted_at, found_at)
  select ('00000000-0000-4000-8000-' || lpad(g::text, 12, '0'))::uuid, 'https://employer.test/' || g || '/more/' || k, 'https://employer.test/' || g || '/more/' || k,
         'Store Associate', 'Employer ' || (k % 40), 'Edison, NJ', false, repeat('Synthetic posting text. ', 25), 'synthetic', 'workday', 6, 'queued', now() - interval '2 days', now() - interval '1 hour'
  from generate_series(1, ${n}) g, generate_series(1, 40) k where g % 4 = 0;
analyze;`;
}

/** One worker's session: its people in order, each up to `lim` claims; prints its counts and latencies. */
function workerSql(people, lims) {
  const arr = `array[${people.map((p) => `'${p}'`).join(",")}]::uuid[]`;
  const lim = `array[${lims.join(",")}]::int[]`;
  return `set request.jwt.claim.sub = '${OWNER}';
set request.headers = '{}';
set role authenticated;
do $$
declare
  ppl uuid[] := ${people.length ? arr : "'{}'::uuid[]"};
  lim int[] := ${people.length ? lim : "'{}'::int[]"};
  j uuid; v text; n int; t0 timestamptz; t1 timestamptz;
  claims int := 0; gos int := 0; caps int := 0; empties int := 0; other int := 0;
  lat float8[] := '{}'; lockw float8[] := '{}';
begin
  for i in 1 .. coalesce(array_length(ppl, 1), 0) loop
    perform set_config('request.headers', json_build_object('x-act-as', ppl[i])::text, false);
    n := 0;
    while n < lim[i] loop
      t0 := clock_timestamp();
      j := null;
      select c.id into j from public.claim_next_job() c;
      t1 := clock_timestamp();
      commit;
      if j is null then empties := empties + 1; exit; end if;
      claims := claims + 1;
      v := public.begin_submit(j, true);
      if v = 'go' then
        update public.jobs set status = 'applied', applied_at = now(), help_reason = null where id = j;
        gos := gos + 1;
        commit;
      elsif v = 'cap' then
        -- apply.mjs: "held by the daily cap ... the posting is back in the queue"
        update public.jobs set status = 'queued' where id = j;
        caps := caps + 1;
        commit;
        exit;
      else
        other := other + 1;
        commit;
        exit;
      end if;
      lat := lat || (extract(epoch from clock_timestamp() - t0) * 1000)::float8;
      lockw := lockw || (extract(epoch from t1 - t0) * 1000)::float8;
      n := n + 1;
    end loop;
  end loop;
  raise notice 'COUNTS % % % % %', claims, gos, caps, empties, other;
  raise notice 'LAT %', array_to_string(lat, ' ');
  raise notice 'LOCKMS %', array_to_string(lockw, ' ');
end $$;`;
}

/** W workers at once over `plan` (one list of [person, limit] per worker); totals, wall seconds, latencies. */
async function round(db, plan) {
  const t0 = Date.now();
  const outs = await Promise.all(plan.map((w) => run(db, workerSql(w.map((x) => x[0]), w.map((x) => x[1])))));
  const sec = (Date.now() - t0) / 1000;
  const bad = outs.filter((o) => o.code !== 0);
  if (bad.length) throw new Error(bad[0].err.split("\n").filter((l) => /ERROR|CONTEXT/.test(l)).join(" | ").slice(0, 600));
  const t = { claims: 0, gos: 0, caps: 0, empties: 0, other: 0 };
  const lat = [];
  const claimLat = [];
  for (const o of outs) {
    const [c] = notices(o.err, "COUNTS");
    if (c) ["claims", "gos", "caps", "empties", "other"].forEach((k, i) => (t[k] += Number(c[i])));
    for (const x of notices(o.err, "LAT")) lat.push(...x.filter(Boolean).map(Number));
    for (const x of notices(o.err, "LOCKMS")) claimLat.push(...x.filter(Boolean).map(Number));
  }
  return { sec, ...t, p50ms: pct(lat, 0.5), p95ms: pct(lat, 0.95), claimP50ms: pct(claimLat, 0.5), claimP95ms: pct(claimLat, 0.95) };
}

/** Each person's presses today, cap, and what is left queued. */
async function perPerson(db) {
  const out = await one(db, `select j.user_id, count(*) filter (where j.submitted_at >= date_trunc('day', now()) or j.applied_at >= date_trunc('day', now())),
      count(*) filter (where j.status = 'queued'), count(*) filter (where j.status = 'applying'), coalesce(c.daily_cap::text, ''), count(*) filter (where j.attempts > 1)
    from public.jobs j left join public.search_config c on c.user_id = j.user_id group by j.user_id, c.daily_cap order by j.user_id;`);
  return out.split("\n").filter(Boolean).map((l) => { const [id, pressed, queued, inHand, cap, retried] = l.split("|"); return { id, pressed: Number(pressed), queued: Number(queued), inHand: Number(inHand), cap: cap === "" ? null : Number(cap), retried: Number(retried) }; });
}

/** Isolation: as each person, rows of anybody else in every table with a user_id; and x-act-as by a non-owner. */
async function isolation(db, n) {
  const tables = (await one(db, `select c.table_name from information_schema.columns c join information_schema.tables t using (table_schema, table_name)
      where c.table_schema = 'public' and c.column_name = 'user_id' and t.table_type = 'BASE TABLE' order by 1;`)).split("\n").filter(Boolean);
  const checks = tables.map((t) => `begin select count(*) into k from public.${t} where user_id is distinct from me; seen := seen + k; exception when insufficient_privilege then null; end;`).join("\n      ");
  const sample = n <= 100 ? n : 100;
  const res = await run(db, `set request.jwt.claim.sub = '${OWNER}'; set role authenticated;
do $$
declare me uuid; k bigint; seen bigint := 0; acted bigint := 0; others bigint := 0; own bigint;
begin
  for g in 2 .. ${sample} loop
    me := ('00000000-0000-4000-8000-' || lpad(((g - 1) * ${Math.max(1, Math.floor(n / sample))} + 1)::text, 12, '0'))::uuid;
    if me = '${OWNER}' then continue; end if;
    -- signed in as themselves
    perform set_config('request.jwt.claim.sub', me::text, false);
    perform set_config('request.headers', '{}', false);
    ${checks}
    -- naming the owner (x-act-as) without being the owner: still only themselves
    perform set_config('request.headers', json_build_object('x-act-as', '${OWNER}')::text, false);
    select count(*) into k from public.jobs where user_id is distinct from me;
    acted := acted + k;
  end loop;
  -- every person's jobs, through the owner naming them (the engine's way)
  perform set_config('request.jwt.claim.sub', '${OWNER}', false);
  for g in 2 .. ${n} loop
    me := ('00000000-0000-4000-8000-' || lpad(g::text, 12, '0'))::uuid;
    perform set_config('request.headers', json_build_object('x-act-as', me)::text, false);
    select count(*) filter (where user_id is distinct from me), count(*) into k, own from public.jobs;
    others := others + k;
  end loop;
  raise notice 'ISO % % % ${tables.length}', seen, acted, others;
end $$;`);
  const out = res.code === 0 ? res.err : `ERR ${res.err.split("\n").filter((l) => /ERROR|CONTEXT/.test(l)).join(" | ").slice(0, 400)}`;
  return { tables: tables.length, sampled: sample - 1, raw: out };
}

/** The shared reader over stand-in employers: requests to each employer against the people interested in it. */
async function sharedDiscovery(n, employers = 400, each = 25) {
  process.env.QUICK_IMPORT_ONLY = "1";
  process.env.FORUSERS_IMPORT_ONLY = "1";
  const quick = await import("../../quick.mjs");
  const { politeClient } = await import("../../cadence.mjs");
  const hits = new Map();
  const today = "Posted Today";
  const fetchImpl = async (url) => {
    const host = new URL(url).host;
    hits.set(host, (hits.get(host) ?? 0) + 1);
    const jobPostings = Array.from({ length: 5 }, (_, i) => ({ title: "Store Associate", externalPath: `/job/Edison-NJ/Store-Associate_R${host.length}${i}`, locationsText: "Edison, NJ", postedOn: today }));
    return new Response(JSON.stringify({ total: 5, jobPostings }), { status: 200, headers: { "content-type": "application/json" } });
  };
  const client = politeClient({ perHost: 2, gapMs: 0, total: 64, fetchImpl, sleep: async () => {} });
  // Each person follows `each` employers of `employers`, overlapping as people in one region do.
  const interested = new Map();
  const people = [];
  for (let p = 0; p < n; p++) {
    const boards = new Set();
    for (let k = 0; k < each; k++) boards.add(`workday|e${(p * 7 + k * 13) % employers}|site`);
    for (const b of boards) interested.set(b, (interested.get(b) ?? 0) + 1);
    people.push({ boards });
  }
  // As quick.mjs main: every board someone follows, once.
  const keys = new Set(people.flatMap((p) => [...p.boards]));
  const list = [...keys].map((key) => { const tok = key.split("|")[1]; return { key, name: `Employer ${tok}`, ats: "workday", token: tok, pod: "wd1", site: "site" }; });
  const state = { e: {}, c: {}, people: {} };
  const t0 = Date.now();
  await quick.sweepDue({ employers: list, state, client, now: Date.now(), budget: 100_000, parallel: 16 });
  const sec = (Date.now() - t0) / 1000;
  const per = [...hits.values()];
  const interest = [...interested.values()];
  return {
    employers: keys.size,
    requests: per.reduce((a, b) => a + b, 0),
    requestsPerEmployerMax: Math.max(...per),
    interestedPerEmployerMedian: pct(interest, 0.5),
    interestedPerEmployerMax: Math.max(...interest),
    perPersonReadsWouldBe: interest.reduce((a, b) => a + b, 0),
    sec: Number(sec.toFixed(2)),
  };
}

/** The GitHub jobs and database requests one round starts at this size, from the workflows' own numbers. */
export function fanOut(n, shards = 1) {
  const pages = Math.ceil((n - 1) / 100) || 1;
  return {
    applyJobs: 1 + 14 * shards, // apply.yml: gate + the 14 lanes (each lane split in `shards` with SCALE_SHARDS)
    sweepJobs: 1 + n + 1, // sweep.yml: people + one job a person + hand-on
    otherRoundJobs: 1 + 1 + 1 + 1 + 1, // quick, measure, tailor, discover, watch (one job each, whatever the size)
    lineRequestsPerLane: 1 + 1 + pages + (n - 1), // sign-in, workspaces_ready, members pages, one profile read a person (forusers.mjs others)
    lineRequestsPerRound: 14 * (1 + 1 + pages + (n - 1)),
  };
}

const isMain = import.meta.url === `file://${process.argv[1]}`;
if (isMain) {
  console.log(`SYNTHETIC scale benchmark: ${SIZES.join(", ")} made-up people, ${WORKERS} workers, ${QUEUE} queued postings each, local Postgres ${(await one("postgres", "show server_version")).trim()}, ${os.cpus().length} CPUs. Not production.`);
  await template();
  const rows = [];
  for (const n of SIZES) {
    const db = `${BASE}_${n}`;
    sh("psql", ["-U", "postgres", "-q", "-c", `drop database if exists ${db} with (force)`, "-c", `create database ${db} template ${BASE}_t`]);
    const size0 = Number(await one(db, "select pg_database_size(current_database())"));
    await one(db, seedSql(n));
    const ids = Array.from({ length: n }, (_, i) => uid(i + 1));
    const people = ids.slice(1); // the owner's round is the runner's own; here everyone is served through x-act-as
    const queued0 = Number(await one(db, "select count(*) from public.jobs where status = 'queued'"));
    const sizeSeeded = Number(await one(db, "select pg_database_size(current_database())"));

    // 1. Partitioned: W workers, each its own part (stable hash), each person up to TURN claims.
    const parts = partition([null, ...people], WORKERS).map((p) => p.filter(Boolean));
    const bal = balance(partition([null, ...people], WORKERS));
    const part = await round(db, parts.map((p) => p.map((id) => [id, TURN])));
    const after1 = await perPerson(db);

    // 2. Contention: every worker claims for the same 20 people at once (overlap on purpose).
    const hot = people.slice(0, 20);
    const twiceBefore = Number(await one(db, "select count(*) from public.jobs where attempts > 1"));
    const cont = await round(db, Array.from({ length: WORKERS }, (_, w) => [...hot.slice(w % hot.length), ...hot.slice(0, w % hot.length)].map((id) => [id, 400])));
    const twiceAfter = Number(await one(db, "select count(*) from public.jobs where attempts > 1"));

    // 3. Fair share when short: a third of what the rest want, least served first, against the fixed order.
    const mid = await perPerson(db);
    const want = mid.filter((p) => p.id !== OWNER).map((p) => ({ id: p.id, servedToday: p.pressed, cap: p.cap, room: Math.max(0, Math.min(capOf({ cap: p.cap }), p.pressed + p.queued) - p.pressed) }));
    const wanted = want.reduce((a, p) => a + p.room, 0);
    const slots = Math.floor(wanted / 3);
    const fair = allot(want.map((p) => ({ ...p, cap: Math.min(capOf({ cap: p.cap }), p.servedToday + p.room) })), slots);
    const fairPlan = partition(want.map((p) => p.id), WORKERS).map((ids2) => ids2.filter((id) => fair.given.get(id) > 0).map((id) => [id, fair.given.get(id)]));
    const fixedTotals = (() => { let left = slots; const g = new Map(); for (const p of want) { const k = Math.min(left, p.room); g.set(p.id, k); left -= k; } return g; })();
    const fairRun = await round(db, fairPlan);
    const end = await perPerson(db);
    const served = end.filter((p) => p.id !== OWNER).map((p) => p.pressed);
    const fixedServed = want.map((p) => p.servedToday + (fixedTotals.get(p.id) ?? 0));

    // Sent twice: every "go" the workers were given against the rows pressed (one press a row: begin_submit).
    const pressedRows = Number(await one(db, "select count(*) from public.jobs where submitted_at is not null"));
    const takenTwice = part.gos + cont.gos + fairRun.gos - pressedRows;
    // Caps: every person's presses today against their own cap (50 where never set; the owner's 300).
    const overCap = end.filter((p) => p.pressed > capOf({ cap: p.cap })).length;
    const inHand = end.reduce((a, p) => a + p.inHand, 0);

    // 4. One synthetic day's rows per person at the measured rates (62 finds, 14 applications with a resume):
    //    a description of ~4.3 KB (the measured 4,350) and a resume of ~2 KB, in text that does not compress away.
    const sizeBeforeDay = Number(await one(db, "select pg_database_size(current_database())"));
    await one(db, `insert into public.jobs (user_id, url, title, company, location, description, source, ats, score, status, found_at, tailored_resume, applied_at)
      select u.user_id, 'https://employer.test/day/' || u.user_id || '/' || k, 'Store Associate', 'Employer ' || (k % 40), 'Edison, NJ', (select string_agg(md5(random()::text || k || u.user_id || x), ' ') from generate_series(1, 130) x), 'synthetic', 'workday', 5 + k % 6,
             case when k <= 14 then 'applied' else 'skipped' end, now(), case when k <= 14 then (select string_agg(md5(random()::text || k || x), ' ') from generate_series(1, 60) x) end, case when k <= 14 then now() end
      from public.search_config u, generate_series(1, 62) k; vacuum analyze public.jobs; checkpoint;`);
    const sizeAfterDay = Number(await one(db, "select pg_database_size(current_database())"));

    const iso = await isolation(db, n);
    const isoVals = (iso.raw.match(/ISO (\d+) (\d+) (\d+) (\d+)/) ?? []).slice(1).map(Number);
    const disco = await sharedDiscovery(n);
    const fo = fanOut(n);
    const row = {
      people: n,
      workers: WORKERS,
      partition: { min: bal.min, max: bal.max, spread: bal.spread },
      claims: { taken: part.claims, sent: part.gos, perSec: Number((part.claims / part.sec).toFixed(1)), p50ms: part.p50ms && Number(part.p50ms.toFixed(1)), p95ms: part.p95ms && Number(part.p95ms.toFixed(1)), workerMinutesPer100: Number(((part.sec * WORKERS) / 60 / Math.max(1, part.gos) * 100).toFixed(2)), appsPerWorkerMinute: Number((part.gos / ((part.sec * WORKERS) / 60)).toFixed(0)) },
      contention: { claims: cont.claims, sent: cont.gos, heldByCap: cont.caps, claimP50ms: cont.claimP50ms && Number(cont.claimP50ms.toFixed(1)), claimP95ms: cont.claimP95ms && Number(cont.claimP95ms.toFixed(1)), unlockedClaimP95ms: part.claimP95ms && Number(part.claimP95ms.toFixed(1)), takenTwice, retriedRows: twiceAfter - twiceBefore },
      fairShare: { slots, wanted, used: fairRun.gos, jainFair: jain(served), jainFixedOrder: jain(fixedServed), leastServedFair: Math.min(...served), leastServedFixedOrder: Math.min(...fixedServed) },
      caps: { people: end.length, overCap, leftInHand: inHand, heldByCap: part.caps + cont.caps + fairRun.caps },
      queue: { before: queued0, after: end.reduce((a, p) => a + p.queued, 0), perPersonMedian: pct(end.map((p) => p.queued), 0.5) },
      growth: { seededBytesPerPerson: Math.round((sizeSeeded - size0) / n), dayBytesPerPerson: Math.round((sizeAfterDay - sizeBeforeDay) / n), dbMB: Math.round(sizeAfterDay / 1048576) },
      fanOut: fo,
      discovery: disco,
      isolation: { tables: iso.tables, sampledPeople: iso.sampled, othersRowsSeen: isoVals[0], othersRowsByNamingOwner: isoVals[1], othersRowsThroughOwnerActAs: isoVals[2], error: isoVals.length ? undefined : iso.raw.slice(0, 300) },
    };
    rows.push(row);
    console.log(JSON.stringify(row));
    sh("psql", ["-U", "postgres", "-q", "-c", `drop database if exists ${db} with (force)`]);
  }
  sh("psql", ["-U", "postgres", "-q", "-c", `drop database if exists ${BASE}_t with (force)`]);
  const ok = rows.every((r) => r.contention.takenTwice === 0 && r.caps.overCap === 0 && r.caps.leftInHand === 0 && r.isolation.othersRowsSeen === 0 && r.isolation.othersRowsByNamingOwner === 0 && r.isolation.othersRowsThroughOwnerActAs === 0 && r.discovery.requestsPerEmployerMax === 1);
  console.log(ok ? "scale: SYNTHETIC; nothing taken twice, no cap passed, nothing left in hand, 0 rows of another person seen, each employer read once whatever the interest" : "scale: FAILED (see the rows above)");
  if (process.env.SCALE_OUT) fs.writeFileSync(process.env.SCALE_OUT, JSON.stringify(rows, null, 1));
  process.exit(ok ? 0 : 1);
}
