// archive.mjs against the real functions (migration 20261129070000), on a
// local database with the production structure: the file's keys hashed in
// JavaScript must match the database's own, a file that does not read back
// whole must stop everything, and what is read back for a person must be
// exactly what left the database. The store is in memory; storing a file
// also writes its row in storage.objects, as Supabase's store does.
//
//   PGHOST=... PGPORT=... node loadtest/archive-engine.mjs <database>
//
// Made-up rows; counts only are printed.
import "../quiet.mjs";
import { spawnSync } from "node:child_process";

process.env.ARCHIVE_IMPORT_ONLY = "1";
const ar = await import("../archive.mjs");

const DB = process.argv[2] || "apn_archive_engine";
const OWNER = "00000000-0000-4000-8000-000000000001";
const A = "00000000-0000-4000-8000-0000000000aa";
const B = "00000000-0000-4000-8000-0000000000bb";
const YEAR = String(new Date().getUTCFullYear() - 4);

function psql(sql, as = null) {
  const pre = as ? `set request.jwt.claim.sub = '${as}'; set role authenticated; ` : "";
  const r = spawnSync("psql", ["-U", process.env.PGUSER || "postgres", "-d", DB, "-X", "-qAt", "-v", "ON_ERROR_STOP=1", "-c", pre + sql], { encoding: "utf8", maxBuffer: 1 << 30 });
  if (r.status !== 0) throw new Error(String(r.stderr).replace(/^.*ERROR:\s+/s, "").split("\n")[0]);
  return r.stdout.trim().split("\n").pop();
}

const lit = (v) => {
  if (v === null || v === undefined) return "null";
  if (typeof v === "number" || typeof v === "boolean") return String(v);
  const tag = `q${Math.random().toString(36).slice(2, 8)}`;
  return typeof v === "object" ? `$${tag}$${JSON.stringify(v)}$${tag}$::jsonb` : `$${tag}$${v}$${tag}$`;
};
/** The engine's rpc, as the owner, through psql instead of the REST API. */
const rpc = async (name, body = {}) => {
  const args = Object.entries(body).map(([k, v]) => `${k} := ${lit(v)}`).join(", ");
  // As archive.mjs sends it (actingFor): the owner's login acting for the person whose rows are read out.
  const named = ar.actingFor(name, body, OWNER)["x-act-as"];
  const act = named ? `set request.headers = '{"x-act-as":"${named}"}'; ` : "";
  return JSON.parse(psql(`${act}select to_jsonb(public.${name}(${args}))`, OWNER));
};

function memoryStore({ corrupt = false } = {}) {
  const files = new Map();
  return {
    files,
    async put(path, buf) {
      files.set(path, Buffer.from(buf));
      psql(`delete from storage.objects where bucket_id = 'archive' and name = ${lit(path)}; insert into storage.objects (bucket_id, name, metadata) values ('archive', ${lit(path)}, jsonb_build_object('size', ${buf.length}))`);
    },
    async get(path) {
      const b = Buffer.from(files.get(path));
      if (corrupt) b[b.length - 9] ^= 0xff;
      return b;
    },
  };
}

let failed = 0;
const check = (name, ok) => {
  if (!ok) failed++;
  console.log(`${ok ? "ok  " : "FAIL"} ${name}`);
};

psql(`
insert into auth.users (id, email) values ('${OWNER}', 'o@example.test'), ('${A}', 'a@example.test'), ('${B}', 'b@example.test');
insert into public.app_owner (user_id) values ('${OWNER}');
insert into public.members (user_id, email, full_name, status) values ('${A}', 'a@example.test', 'A', 'approved'), ('${B}', 'b@example.test', 'B', 'approved');
insert into public.jobs (url, title, company, status, description, tailored_resume, found_at, applied_at, ats_gaps, user_id)
select 'e/' || p.u || '/' || g, 'Title ' || g || ' — café “quotes” \\ back', 'Employer', case when g % 3 = 0 then 'skipped' else 'applied' end,
       repeat('posting ', 50), case when g % 3 = 0 then null else 'resume ' || g end,
       make_timestamptz(${YEAR}, 1 + g % 12, 1 + g % 28, 9, 0, 0, 'UTC'), case when g % 3 = 0 then null else make_timestamptz(${YEAR}, 1 + g % 12, 1 + g % 28, 10, 0, 0, 'UTC') end,
       array['gap one', 'gap "two"'], p.u::uuid
from (values ('${A}'), ('${B}')) as p(u), generate_series(1, 30) g;
insert into public.emails (message_id, job_id, user_id, direction, category, subject, body, received_at)
select 'm/' || j.id, j.id, j.user_id, 'in', 'confirmation', 'Received', E'line one\\nline two', j.applied_at + interval '1 hour'
from public.jobs j where j.applied_at is not null;
insert into public.emails (message_id, user_id, direction, category, subject, received_at)
select 'u/' || p.u || '/' || g, p.u::uuid, 'in', 'confirmation', 'Unlinked receipt', make_timestamptz(${YEAR}, 6, g, 9, 0, 0, 'UTC')
from (values ('${A}'), ('${B}')) as p(u), generate_series(1, 5) g;
insert into public.runs (user_id, kind, status, started_at, detail) select p.u::uuid, 'discover', 'done', make_timestamptz(${YEAR}, 3, 3, 3, 0, 0, 'UTC'), '{"n": [1, 2.5, null]}'
from (values ('${A}'), ('${B}')) as p(u);
update public.job_events ev set at = coalesce(j.applied_at, j.found_at) from public.jobs j where j.id = ev.job_id;
`);

// The JavaScript hash of what archive_rows pages out is the database's own.
{
  const rows = {};
  for (const t of ar.TABLES) rows[t] = await ar.readTable(rpc, A, YEAR, t, 7);
  const db = JSON.parse(psql(`select public.archive_digest('${A}', '${YEAR}')`));
  const js = ar.digestOf(rows);
  check("engine: the file's keys, hashed in JavaScript, are the database's (paged 7 at a time)", ar.TABLES.every((t) => js[t].rows === db[t].rows && js[t].md5 === db[t].md5));
  // 20 sent and 10 set aside; a receipt for each sent and 5 unlinked; each sent one sent and confirmed.
  check("engine: the year holds what was made (30 postings, 25 mails, 40 events, 1 run)", rows.jobs.length === 30 && rows.emails.length === 25 && rows.job_events.length === 40 && rows.runs.length === 1);
}

// A file that does not read back whole stops everything.
{
  const before = psql(`select count(*) from public.jobs where user_id = '${A}'`);
  const bad = await ar.archivePeriod({ rpc, storage: memoryStore({ corrupt: true }), user: A, period: YEAR, pageSize: 9 });
  check("engine: a file that does not read back whole is not recorded and nothing is removed", bad.state === "not verified"
    && psql(`select count(*) from public.archive_ledger`) === "0" && psql(`select count(*) from public.jobs where user_id = '${A}'`) === before);
}

// The whole step, then the person's archive read back for them.
{
  const keep = JSON.parse(psql(`select jsonb_agg(to_jsonb(j) order by j.id) from public.jobs j where j.user_id = '${A}'`));
  const store = memoryStore();
  const done = await ar.archivePeriod({ rpc, storage: store, user: A, period: YEAR, pageSize: 9, maxRows: 7 });
  check("engine: archived, recorded, removed in batches", done.state === "removed" && done.removed.jobs === 30 && done.removed.emails === 25 && done.removed.fingerprints === 30);
  const ledger = JSON.parse(psql(`select to_jsonb(l) from public.archive_ledger l where user_id = '${A}'`, A));
  check("engine: the person's own ledger row says where and what", ledger.path === `${A}/${YEAR}.jsonl.gz` && ledger.state === "removed" && ledger.bytes === store.files.get(ledger.path).length);
  const back = await ar.retrieve(store, ledger);
  check("engine: read back for the person, every posting exactly as it left the database", JSON.stringify(back.tables.jobs) === JSON.stringify(keep));
  check("engine: none of B's rows in A's file, and B's year untouched", back.tables.jobs.every((r) => r.user_id === A) && psql(`select count(*) from public.jobs where user_id = '${B}'`) === "30");
  check("engine: nothing of A's year left but its fingerprints", psql(`select count(*) from public.jobs where user_id = '${A}'`) === "0" && psql(`select count(*) from public.posting_seen where user_id = '${A}' and why = 'archived'`) === "30");
  let refused = false;
  try {
    await ar.retrieve(store, { ...ledger, sha256: "0".repeat(64) });
  } catch {
    refused = true;
  }
  check("engine: a file that is not the recorded one is refused on reading back", refused);
}

console.log(failed ? `archive engine: ${failed} failed` : "archive engine: all checks passed");
process.exit(failed ? 1 : 0);
