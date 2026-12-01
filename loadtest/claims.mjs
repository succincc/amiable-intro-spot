// Many workers taking from one person's queue at once, the engine's way: a
// posting is moved from queued to applying only if it is still queued (the
// status filter is the lock). Every posting must be taken exactly once.
// Also: a worker that stops holding postings, and the recovery that puts
// them back for a look, never sending one twice.
//
//   PGHOST=... PGPORT=... node loadtest/claims.mjs [workers] [postings]
import { spawn, spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import path from "node:path";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const WORKERS = Number(process.argv[2] || 8);
const POSTINGS = Number(process.argv[3] || 300);
const UID = "00000000-0000-4000-8000-000000000001";

const psql = (sql) =>
  new Promise((resolve) => {
    const p = spawn("psql", ["-U", "postgres", "-d", "apn_test", "-v", "ON_ERROR_STOP=1", "-qtA", "-f", "-"], { env: process.env });
    let out = "";
    let err = "";
    p.stdout.on("data", (d) => (out += d));
    p.stderr.on("data", (d) => (err += d));
    p.on("close", (code) => resolve({ code, out: out.trim(), err }));
    p.stdin.end(sql);
  });

const as = `set request.jwt.claim.sub = '${UID}'; set request.headers = '{}'; set role authenticated;\n`;

// One worker: look at the newest queued posting, claim it only if still
// queued; on losing the race, look again. Prints each id it won.
const worker = (n) => `${as}
do $$
declare j uuid; lost int := 0; won int := 0;
begin
  loop
    select id into j from public.jobs where status = 'queued' order by posted_at desc, id limit 1;
    exit when j is null;
    -- Each claim its own statement and commit, as each request to the
    -- database is for the engine.
    update public.jobs set status = 'applying', attempts = attempts + 1 where id = j and status = 'queued' returning id into j;
    commit;
    if j is null then lost := lost + 1; continue; end if;
    won := won + 1;
    raise notice 'WON %', j;
    -- The last worker stops for good holding the first posting it wins (at 30
    -- workers it can start late and win only one, so "its third" left nothing
    -- in hand to check: run 46539999354).
    if ${n} = ${WORKERS - 1} and won = 1 then raise notice 'STOPPED'; exit; end if;
    perform pg_sleep(0.002); -- the application itself
    update public.jobs set status = 'applied', applied_at = now() where id = j;
    commit;
  end loop;
  raise notice 'LOST %', lost;
end $$;
`;

const r = spawnSync(path.join(HERE, "fresh.sh"), [], { env: process.env, encoding: "utf8" });
if (r.status !== 0) throw new Error(r.stderr.slice(0, 300));
await psql(`insert into auth.users (id) values ('${UID}'); insert into public.app_owner values ('${UID}');
insert into public.jobs (url, title, status, posted_at, user_id) select 'https://example.test/q/' || g, 'x', 'queued', now() - (g % 50) * interval '1 hour', '${UID}' from generate_series(1, ${POSTINGS}) g;`);

const t0 = Date.now();
const results = await Promise.all(Array.from({ length: WORKERS }, (_, n) => psql(worker(n))));
const ms = Date.now() - t0;
const won = results.flatMap((x) => [...x.err.matchAll(/WON ([0-9a-f-]{36})/g)].map((m) => m[1]));
const lost = results.reduce((a, x) => a + Number((x.err.match(/LOST (\d+)/) ?? [0, 0])[1]), 0);
const perWorker = results.map((x) => (x.err.match(/WON /g) ?? []).length);

// Recovery: what a stopped worker left in hand is set out for a look by hand
// (apply.mjs, "left in hand by a run that stopped"), never sent again.
const st = await psql(`${as}
select count(*) filter (where status = 'applying') || ' ' || count(*) filter (where status = 'applied') || ' ' || count(*) filter (where status = 'queued') || ' ' || coalesce(max(attempts), 0) from public.jobs;
update public.jobs set status = 'needs_help', help_reason = 'interrupted' where status = 'applying';
select count(*) filter (where status = 'applying') || ' ' || count(*) filter (where status = 'needs_help') from public.jobs;`);
const [before, after] = st.out.split("\n");
const [inHand, applied, queued, maxAttempts] = before.split(" ").map(Number);
const [inHandAfter, setOut] = after.split(" ").map(Number);
const result = {
  workers: WORKERS,
  postings: POSTINGS,
  seconds: Number((ms / 1000).toFixed(1)),
  taken: won.length,
  takenTwice: won.length - new Set(won).size,
  racesLost: lost,
  perWorker,
  leftQueued: queued,
  applied,
  leftInHandByAStoppedWorker: inHand,
  maxAttemptsOnAnyPosting: maxAttempts,
  afterRecovery: { inHand: inHandAfter, setOutForALook: setOut },
};
console.log(JSON.stringify(result));
const ok = result.taken === POSTINGS && result.takenTwice === 0 && queued === 0 && maxAttempts === 1 && inHand === (WORKERS > 1 ? 1 : 0) && inHandAfter === 0 && setOut === inHand && perWorker.filter((x) => x > 0).length > 1;
console.log(ok ? "claims: every posting taken exactly once; what a stopped worker held is set out, none sent twice" : "claims: FAILED");
process.exit(ok ? 0 : 1);
