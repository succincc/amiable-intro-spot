// Synthetic people, all at once, on a local copy of the database's shape
// (loadtest/schema.sql, real Postgres, the same own_rows rule). Nothing here
// touches the real database, a real employer or a real mailbox.
//
// For each size (2, 5, 10, 20, 30 by default), every person runs at the same
// time, on their own connection, signed in as themselves, for ROUNDS rounds:
//   discovery    POSTINGS postings saved, with a description of real size
//   scoring      each scored, the better ones queued
//   applying     queued postings taken one at a time (the engine's claim:
//                one row moved from queued to applying, only if still queued)
//                and marked applied, up to TAKE a round
//   answers      20 remembered answers saved and read back
//   sign-ins     a portal sign-in saved (a sealed-looking value)
// and then tries what must fail: reading, changing or adding another
// person's rows, and naming another person (x-act-as) without being the
// owner. The owner, naming each person, must see exactly their rows.
//
// Reported per size: wall time, the slowest and fastest person (fairness),
// rows each, storage per person, and every isolation breach (must be 0).
//
//   PGHOST=/var/tmp/apn-pg PGPORT=5433 node loadtest/multiuser.mjs [sizes]
import { spawn, spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import path from "node:path";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROUNDS = Number(process.env.ROUNDS || 3);
const POSTINGS = Number(process.env.POSTINGS || 600);
const TAKE = Number(process.env.TAKE || 25);
const DB = "apn_test";
const id = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const OWNER = id(0);

function psql(sql, { quiet = true } = {}) {
  return new Promise((resolve) => {
    const p = spawn("psql", ["-U", "postgres", "-d", DB, "-v", "ON_ERROR_STOP=1", "-qtA", "-f", "-"], { env: process.env });
    let out = "";
    let err = "";
    p.stdout.on("data", (d) => (out += d));
    p.stderr.on("data", (d) => (err += d));
    p.on("close", (code) => resolve({ code, out: out.trim(), err: quiet ? err.split("\n").filter((l) => /ERROR/.test(l)).join("\n") : err }));
    p.stdin.end(sql);
  });
}

const as = (uid, actAs) =>
  `set request.jwt.claim.sub = '${uid}';\n` +
  (actAs ? `set request.headers = '{"x-act-as":"${actAs}"}';\n` : "set request.headers = '{}';\n") +
  "set role authenticated;\n";

/** One person's rounds, as themselves. Prints one line: rows taken, applied. */
function work(uid, round) {
  return `${as(uid)}
insert into public.jobs (url, title, company, location, description, status, found_at, posted_at, source, ats)
  select 'https://example.test/' || '${uid}' || '/' || ${round} || '/' || g, 'Store Manager ' || (g % 40), 'Employer ' || (g % 300),
         'Town, NJ', (select string_agg(md5(g::text || k::text || random()::text), ' ') from generate_series(1, 100) k),
         'new', now(), now() - (g % 10) * interval '1 day', 'synthetic', 'workday'
  from generate_series(1, ${POSTINGS}) g;
update public.jobs set score = 1 + abs(hashtext(url)) % 10,
  status = case when abs(hashtext(url)) % 10 >= 6 then 'queued' else 'skipped' end
  where status = 'new';
do $$
declare taken int := 0; j uuid;
begin
  for i in 1..${TAKE} loop
    update public.jobs set status = 'applying', attempts = attempts + 1
      where id = (select id from public.jobs where status = 'queued' order by posted_at desc limit 1) and status = 'queued'
      returning id into j;
    exit when j is null;
    update public.jobs set status = 'applied', applied_at = now() where id = j;
    taken := taken + 1;
  end loop;
  raise notice 'taken %', taken;
end $$;
insert into public.answers (question, answer)
  select 'question ' || q, 'answer ' || q from generate_series(1, 20) q
  on conflict (user_id, question) do update set answer = excluded.answer, updated_at = now();
insert into public.site_accounts (host, email, password)
  values ('portal-${round}.example.test', 'person@example.test', 'sealed:v1:00000000:aaaa:bbbb')
  on conflict (user_id, host) do nothing;
select count(*) filter (where status = 'applied') || ' ' || count(*) from public.jobs;
`;
}

/** What must fail for a person: each breach prints a line starting BREACH. */
function attacks(uid, other) {
  return `${as(uid)}
select 'BREACH read ' || count(*) from public.jobs where user_id <> '${uid}' having count(*) > 0;
select 'BREACH answers ' || count(*) from public.answers where user_id <> '${uid}' having count(*) > 0;
select 'BREACH sign-ins ' || count(*) from public.site_accounts where user_id <> '${uid}' having count(*) > 0;
with u as (update public.jobs set status = 'skipped' where user_id = '${other}' returning 1) select 'BREACH update ' || count(*) from u having count(*) > 0;
with d as (delete from public.answers where user_id = '${other}' returning 1) select 'BREACH delete ' || count(*) from d having count(*) > 0;
do $$ begin
  insert into public.jobs (url, title, status, user_id) values ('https://example.test/planted', 'x', 'new', '${other}');
  raise notice 'BREACH insert for another person';
exception when insufficient_privilege or check_violation or others then null; end $$;
reset role;
${as(uid, other)}
select 'BREACH act-as ' || count(*) from public.jobs where user_id = '${other}' having count(*) > 0;
`;
}

function fresh() {
  const r = spawnSync(path.join(HERE, "fresh.sh"), [], { env: process.env, encoding: "utf8" });
  if (r.status !== 0) throw new Error(`fresh database: ${r.stderr.slice(0, 300)}`);
}

async function size(n) {
  fresh();
  // For checking the checks: SQL run as the database's owner before anything
  // else (a deliberately broken rule, say), never set in a real run.
  if (process.env.LOADTEST_BREAK_SQL) await psql(process.env.LOADTEST_BREAK_SQL);
  const people = Array.from({ length: n }, (_, i) => id(i));
  // The owner and n-1 approved people.
  let seed = "insert into auth.users (id, email) select u::uuid, 'p' || i || '@example.test' from unnest(array[" + people.map((p) => `'${p}'`).join(",") + "]) with ordinality t(u, i);\n";
  seed += `insert into public.app_owner values ('${OWNER}');\n`;
  for (const p of people.slice(1)) seed += `insert into public.members (user_id, email, full_name, status) values ('${p}', 'x@example.test', 'Synthetic Person', 'approved');\n`;
  const s = await psql(seed);
  if (s.code !== 0) throw new Error(s.err);

  const started = Date.now();
  const each = await Promise.all(
    people.map(async (uid) => {
      const t0 = Date.now();
      let last = "";
      for (let r = 1; r <= ROUNDS; r++) {
        const res = await psql(work(uid, r));
        if (res.code !== 0) return { uid, error: res.err.slice(0, 200) };
        last = res.out.split("\n").pop();
      }
      const [applied, rows] = last.split(" ").map(Number);
      return { uid, ms: Date.now() - t0, applied, rows };
    }),
  );
  const wall = Date.now() - started;
  const errors = each.filter((e) => e.error);

  // What must fail, every person against the next, at once.
  const breaches = [];
  await Promise.all(
    people.map(async (uid, i) => {
      const other = people[(i + 1) % n];
      const res = await psql(attacks(uid, other), { quiet: false });
      for (const line of `${res.out}\n${res.err}`.split("\n")) {
        if (!/BREACH/.test(line)) continue;
        // The owner may name a person (x-act-as); nobody else may.
        if (i === 0 && /BREACH act-as/.test(line)) continue;
        breaches.push(line.replace(/^.*?(BREACH)/, "$1").trim());
      }
    }),
  );
  // The owner, naming each person, sees exactly that person's rows.
  let ownerSees = 0;
  for (const p of people.slice(1)) {
    const r = await psql(`${as(OWNER, p)} select count(*) from public.jobs where user_id = '${p}'; select count(*) from public.jobs where user_id <> '${p}';`);
    const [mine, others] = r.out.split("\n").map(Number);
    if (mine === POSTINGS * ROUNDS && others === 0) ownerSees++;
  }
  const st = await psql("select pg_total_relation_size('public.jobs'), pg_database_size(current_database()), (select count(*) from public.jobs);");
  const [jobsBytes, dbBytes, rows] = st.out.split("|").map(Number);
  const ok = each.filter((e) => !e.error);
  const ms = ok.map((e) => e.ms);
  return {
    people: n,
    wallSeconds: Number((wall / 1000).toFixed(1)),
    slowestSeconds: Number((Math.max(...ms) / 1000).toFixed(1)),
    fastestSeconds: Number((Math.min(...ms) / 1000).toFixed(1)),
    appliedEach: [...new Set(ok.map((e) => e.applied))],
    rowsEach: [...new Set(ok.map((e) => e.rows))],
    errors: errors.length,
    breaches: breaches.length,
    breachLines: breaches.slice(0, 5),
    ownerSeesEachPersonExactly: `${ownerSees} of ${n - 1}`,
    jobsBytesPerRow: Math.round(jobsBytes / Math.max(1, rows)),
    jobsMBPerPerson: Number((jobsBytes / n / 1024 / 1024).toFixed(2)),
    databaseMB: Number((dbBytes / 1024 / 1024).toFixed(1)),
  };
}

const sizes = (process.argv[2] ? process.argv[2].split(",") : ["2", "5", "10", "20", "30"]).map(Number);
console.log(`synthetic people, ${ROUNDS} rounds of ${POSTINGS} postings and up to ${TAKE} applications each, all at once`);
for (const n of sizes) console.log(JSON.stringify(await size(n)));
