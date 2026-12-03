// What one row of each kind weighs in each tier, measured on databases
// built the production way (the shim, supabase/baseline, every migration
// from 20261128060000), with made-up text that compresses as the live
// postings do (6,993 bytes of description to about 2,900 stored). Each kind
// is loaded into its own fresh database, its tables rewritten (VACUUM FULL)
// and measured whole, then slimmed and archived by archive.mjs's own steps
// (the policy told the database is over its target), rewritten and
// measured again; the files are measured as written (gzip).
//
//   PGHOST=... PGPORT=... node loadtest/storage-measure.mjs <database prefix> [rows]
//
// Prints one JSON object: bytes per row by kind and tier, and per row in
// the files. growth.mjs's MEASURED is this output. Made-up rows only.
import "../quiet.mjs";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import nodePath from "node:path";

process.env.ARCHIVE_IMPORT_ONLY = "1";
const ar = await import("../archive.mjs");

const PREFIX = process.argv[2] || "apn_measure";
const N = Number(process.argv[3] || 1500);
const ROOT = nodePath.resolve(nodePath.dirname(new URL(import.meta.url).pathname), "..");
const OWNER = "00000000-0000-4000-8000-000000000001";
const A = "00000000-0000-4000-8000-0000000000aa";
const PG = ["-U", process.env.PGUSER || "postgres", "-X", "-qAt", "-v", "ON_ERROR_STOP=1"];

function sh(args, input) {
  const r = spawnSync("psql", [...PG, ...args], { encoding: "utf8", maxBuffer: 1 << 30, input });
  if (r.status !== 0) throw new Error(String(r.stderr).split("\n").find((l) => /ERROR/.test(l)) ?? r.stderr);
  return r.stdout.trim();
}

/** A fresh database with the production structure. */
function fresh(db) {
  sh(["-d", "postgres", "-c", `drop database if exists ${db}`]);
  sh(["-d", "postgres", "-c", `create database ${db}`]);
  const tmp = fs.mkdtempSync(nodePath.join(os.tmpdir(), "measure-"));
  const rebuilt = nodePath.join(tmp, "rebuild.sql");
  const r = spawnSync("node", [nodePath.join(ROOT, "rebuild.mjs"), "sql", nodePath.join(ROOT, "supabase/baseline/schema.json"), rebuilt], { encoding: "utf8" });
  if (r.status !== 0) throw new Error(r.stderr);
  spawnSync("psql", [...PG, "-d", db, "-f", nodePath.join(ROOT, "loadtest/supabase-shim.sql")], { encoding: "utf8" });
  sh(["-d", db, "-f", rebuilt]);
  for (const m of fs.readdirSync(nodePath.join(ROOT, "supabase/migrations")).filter((f) => f >= "20261128060000").sort()) {
    sh(["-d", db, "-f", nodePath.join(ROOT, "supabase/migrations", m)]);
  }
  fs.rmSync(tmp, { recursive: true, force: true });
}

// Text that compresses as the live postings do (stored 2,965 bytes of
// 6,993; live 2,873): words of a made-up vocabulary drawn by rank (Zipf),
// a fifth of them in stock phrases, as postings repeat themselves.
let seed = 7;
const rand = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);
const VOCAB = Array.from({ length: 1000 }, () => {
  let w = "";
  const n = 2 + Math.floor(rand() * 9);
  for (let k = 0; k < n; k++) w += "abcdefghijklmnopqrstuvwxyz"[Math.floor(rand() * 26)];
  return w;
});
const CUM = (() => {
  const w = VOCAB.map((_, i) => 1 / (i + 1));
  const t = w.reduce((a, b) => a + b, 0);
  let c = 0;
  return w.map((x) => (c += x / t));
})();
const PHRASES = Array.from({ length: 60 }, () => Array.from({ length: 8 }, () => VOCAB[Math.floor(rand() * 200)]).join(" "));
function word() {
  const r = rand();
  let lo = 0;
  let hi = CUM.length - 1;
  while (lo < hi) {
    const m = (lo + hi) >> 1;
    if (CUM[m] < r) lo = m + 1;
    else hi = m;
  }
  return VOCAB[lo];
}
function text(bytes) {
  let s = "";
  while (s.length < bytes) s += ` ${rand() < 0.2 ? PHRASES[Math.floor(rand() * PHRASES.length)] : word()}`;
  return s.slice(0, bytes);
}
const q = (s) => `'${String(s).replace(/'/g, "''")}'`;

function tables(db) {
  sh(["-d", db, "-c", "vacuum full analyze"]);
  return JSON.parse(sh(["-d", db, "-c", `select jsonb_object_agg(c.relname, pg_total_relation_size(c.oid)) from pg_class c join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public' and c.relkind = 'r'`]));
}
const sumOf = (t, names) => names.reduce((a, k) => a + (Number(t[k]) || 0), 0);
const HISTORY = ["jobs", "emails", "job_events", "posting_texts", "posting_seen", "archive_stubs", "archive_ledger", "archive_pending", "assessments", "outreach", "runs"];

/** archive.mjs's steps, as the owner, with the database told it is over target. */
function engine(db) {
  const files = new Map();
  const psql = (sql) => sh(["-d", db, "-c", `set app.archive_db_bytes = '${400 * 1024 * 1024}'; set request.jwt.claim.sub = '${OWNER}'; set role authenticated; ${sql}`]).split("\n").pop();
  const lit = (v) => (v === null || v === undefined ? "null" : typeof v === "number" ? String(v) : typeof v === "object" ? `${q(JSON.stringify(v))}::jsonb` : q(v));
  // As archive.mjs sends it (actingFor, migration 20261212110000): the owner's login acting for the person whose rows are read out.
  const rpc = async (name, body = {}) => {
    const named = ar.actingFor(name, body, OWNER)["x-act-as"];
    const act = named ? `set request.headers = '{"x-act-as":"${named}"}'; ` : "";
    return JSON.parse(psql(`${act}select to_jsonb(public.${name}(${Object.entries(body).map(([k, v]) => `${k} := ${lit(v)}`).join(", ")}))`));
  };
  const storage = {
    async put(path, buf) {
      files.set(path, Buffer.from(buf));
      sh(["-d", db, "-c", `delete from storage.objects where name = ${q(path)}; insert into storage.objects (bucket_id, name, metadata) values ('archive', ${q(path)}, jsonb_build_object('size', ${buf.length}))`]);
    },
    async get(path) { return files.get(path); },
  };
  return { rpc, storage, files };
}
async function run(db, kinds) {
  const e = engine(db);
  const pl = await e.rpc("archive_plan", { p_user: A });
  const out = {};
  for (const st of ar.adaptiveSteps(pl)) {
    if (!kinds.includes(st.kind)) continue;
    const r = await ar.archivePart({ rpc: e.rpc, storage: e.storage, user: A, kind: st.kind, period: st.period, part: st.part, cut: pl.policy.cut });
    if (r.state !== "removed") throw new Error(`${st.kind} ${st.period}: ${r.state}`);
    out[st.kind] = (out[st.kind] ?? 0) + r.bytes;
    out[`${st.kind}_raw`] = (out[`${st.kind}_raw`] ?? 0) + r.rawBytes;
  }
  // Then the shared descriptions no whole posting refers to (a day old and more).
  sh(["-d", db, "-c", "update public.posting_texts set first_seen = now() - interval '2 days'"]);
  await e.rpc("posting_texts_gc", { p_max: 50000, p_dry: false });
  return out;
}

const people = `insert into auth.users (id, email) values ('${OWNER}', 'o@example.test'), ('${A}', 'a@example.test');
insert into public.app_owner (user_id) values ('${OWNER}');
insert into public.members (user_id, email, full_name, status) values ('${A}', 'a@example.test', 'A', 'approved');`;

/** Applications, as the engine leaves them: sent, a copy of the posting as sent, receipts and rejections with bodies, their events. */
function applications(n, resume) {
  const rows = [];
  for (let i = 0; i < n; i++) {
    const days = 200;
    rows.push(`(${q(`https://careers.example.test/job/${100000 + i}/role-title-in-a-town`)}, ${q(`${text(28)}`)}, ${q(`Employer ${i % 300}`)}, ${q("Hazlet, NJ")}, ${q(text(6993))}, ${q(text(300))}, ${resume ? q(text(3500)) : "null"}, now() - interval '${days + 1} days')`);
  }
  return `${people}
insert into public.jobs (url, title, company, location, description, score_reason, tailored_resume, found_at, user_id, status, score, apply_url, source, ats)
select v.u, v.t, v.c, v.l, v.d, v.s, v.r, v.f, '${A}', 'new', 72, v.u || '/apply', 'workday', 'workday' from (values ${rows.join(",\n")}) as v(u, t, c, l, d, s, r, f);
update public.jobs set status = 'applied', applied_at = found_at + interval '1 day', ats_match = 80, ats_gaps = array['forklift', 'inventory', 'customer service', 'scheduling', 'safety'];
insert into public.emails (message_id, job_id, user_id, direction, category, kind, from_addr, to_addr, subject, snippet, body, received_at, thread_id)
select '<' || md5(j.id::text) || '@mail.example.test>', j.id, j.user_id, 'in', 'confirmation', 'acknowledgement', 'no-reply@employer.example.test', 'a@example.test',
       'Thank you for applying to ' || j.title, left(${q(text(400))}, 160), ${q(text(1100))}, j.applied_at + interval '1 hour', md5(j.id::text)
from public.jobs j where (hashtext(j.id::text) & 1023) < 666;
insert into public.emails (message_id, job_id, user_id, direction, category, kind, from_addr, to_addr, subject, snippet, body, received_at, thread_id)
select '<r' || md5(j.id::text) || '@mail.example.test>', j.id, j.user_id, 'in', 'rejection', 'rejection', 'careers@employer.example.test', 'a@example.test',
       'About your application', left(${q(text(400))}, 160), ${q(text(1100))}, j.applied_at + interval '9 days', md5(j.id::text)
from public.jobs j where (hashtext(j.id::text || 'r') & 1023) < 266;
update public.job_events ev set at = coalesce(j.applied_at, j.found_at) from public.jobs j where j.id = ev.job_id;`;
}

const result = { measured_on: new Date().toISOString().slice(0, 10), rows: N };
const kinds = {};

// Applications, with and without a tailored resume.
for (const resume of [false, true]) {
  const db = `${PREFIX}_app${resume ? "r" : ""}`;
  fresh(db);
  const empty = tables(db);
  sh(["-d", db], applications(N, resume));
  const hot = tables(db);
  const counts = JSON.parse(sh(["-d", db, "-c", `select jsonb_build_object('emails', (select count(*) from public.emails), 'events', (select count(*) from public.job_events),
    'trim600', (select avg(pg_column_size(left(description, 600))) from public.jobs), 'desc', (select avg(pg_column_size(description)) from public.jobs))`]));
  const slimFile = await run(db, ["slim"]);
  const slim = tables(db);
  const rowsFile = await run(db, ["rows"]);
  const gone = tables(db);
  const per = (t) => (sumOf(t, HISTORY) - sumOf(empty, HISTORY)) / N;
  kinds[resume ? "application_with_resume" : "application"] = {
    hot: Math.round(per(hot)), slim: Math.round(per(slim)), archived: Math.round(per(gone)),
    // The lean storage of today (before this): the copy cut to 600 characters, mail bodies kept.
    lean: Math.round(per(hot) - counts.desc + counts.trim600),
    file_slim: Math.round((slimFile.slim ?? 0) / N), file_rows: Math.round((rowsFile.rows ?? 0) / N),
    raw_slim: Math.round((slimFile.slim_raw ?? 0) / N), raw_rows: Math.round((rowsFile.rows_raw ?? 0) / N),
    mail_per: +(counts.emails / N).toFixed(2), events_per: +(counts.events / N).toFixed(2),
    stored_description: Math.round(counts.desc),
  };
}

// Alerts and unlinked mail, and postings set aside (kept, not far), and
// the never-applied window (queued, its text in the catalogue), and the
// 45-day memories of far postings, and texts no posting refers to.
{
  const db = `${PREFIX}_low`;
  fresh(db);
  const empty = tables(db);
  const alerts = Array.from({ length: N }, (_, i) => `(${q(`<alert${i}@boards.example.test>`)}, ${q(text(1100))}, now() - interval '200 days' + ${i} * interval '1 minute')`);
  sh(["-d", db], `${people}
insert into public.emails (message_id, user_id, direction, category, kind, from_addr, to_addr, subject, snippet, body, received_at)
select v.m, '${A}', 'in', 'other', 'other', 'alerts@boards.example.test', 'a@example.test', 'New jobs for you', left(v.b, 160), v.b, v.t from (values ${alerts.join(",\n")}) as v(m, b, t);`);
  const hot = tables(db);
  const slimFile = await run(db, ["slim"]);
  const slim = tables(db);
  const rowsFile = await run(db, ["rows"]);
  const gone = tables(db);
  const per = (t) => (sumOf(t, HISTORY) - sumOf(empty, HISTORY)) / N;
  kinds.alert = { hot: Math.round(per(hot)), slim: Math.round(per(slim)), archived: Math.round(per(gone)), file_slim: Math.round((slimFile.slim ?? 0) / N), file_rows: Math.round((rowsFile.rows ?? 0) / N),
    raw_slim: Math.round((slimFile.slim_raw ?? 0) / N), raw_rows: Math.round((rowsFile.rows_raw ?? 0) / N) };
}
{
  const db = `${PREFIX}_skip`;
  fresh(db);
  const empty = tables(db);
  const rows = Array.from({ length: N }, (_, i) => `(${q(`https://careers.example.test/job/${200000 + i}/role-title-in-a-town`)}, ${q(text(28))}, ${q(`Employer ${i % 300}`)}, ${q(text(6993))})`);
  sh(["-d", db], `${people}
insert into public.jobs (url, title, company, location, description, found_at, user_id, status, score, source, ats)
select v.u, v.t, v.c, 'Hazlet, NJ', v.d, now() - interval '200 days', '${A}', 'new', 40, 'workday', 'workday' from (values ${rows.join(",\n")}) as v(u, t, c, d);
update public.jobs set status = 'skipped', skip_reason = 'the posting is closed';`);
  const hot = tables(db);
  const textOnly = (Number(hot.posting_texts) - Number(empty.posting_texts)) / N;
  const rowsFile = await run(db, ["rows"]);
  const gone = tables(db);
  const per = (t) => (sumOf(t, HISTORY) - sumOf(empty, HISTORY)) / N;
  kinds.skipped = { hot: Math.round(per(hot)), archived: Math.round(per(gone)), file_rows: Math.round((rowsFile.rows ?? 0) / N), raw_rows: Math.round((rowsFile.rows_raw ?? 0) / N) };
  // A queued posting is the same row in another status: the window.
  kinds.window = { hot: Math.round(per(hot)) };
  kinds.text = { hot: Math.round(textOnly) };
}
{
  const db = `${PREFIX}_seen`;
  fresh(db);
  const empty = tables(db);
  sh(["-d", db], `${people}
insert into public.posting_seen (user_id, url_hash, why, seen_on) select '${A}', g * 7919, 'far', current_date from generate_series(1, ${N * 10}) g;`);
  const t = tables(db);
  kinds.memory = { hot: Math.round((sumOf(t, HISTORY) - sumOf(empty, HISTORY)) / (N * 10)) };
  // The fixed part of an empty database with the production structure.
  result.empty_database = Number(sh(["-d", db, "-c", "select pg_database_size(current_database())"]));
}
result.kinds = kinds;
console.log(JSON.stringify(result, null, 1));

// The projection on these sizes (growth.mjs), as docs/STORAGE.md tells it.
if (process.argv.includes("--grid")) {
  const g = await import("../growth.mjs");
  const k = result.kinds;
  const sizes = {
    ...g.MEASURED,
    empty_database: result.empty_database,
    application: { ...k.application_with_resume },
    alert: k.alert,
    skipped: k.skipped,
    row_without_text: k.skipped.hot - k.text.hot,
    memory: k.memory.hot,
  };
  const cell = (c) => `${g.mbOf(c.with.db)} / ${g.mbOf(c.without.db)}`;
  console.log("\n| people | years | DB MB with / without (light) | measured | heavy | store MB with (light / measured / heavy) | level at the end (light / measured / heavy) |");
  console.log("|---|---|---|---|---|---|---|");
  for (const row of g.grid({ sizes })) {
    console.log(`| ${row.people} | ${row.years} | ${cell(row.light)} | ${cell(row.measured)} | ${cell(row.heavy)} | ${g.mbOf(row.light.with.store)} / ${g.mbOf(row.measured.with.store)} / ${g.mbOf(row.heavy.with.store)} | ${row.light.with.level} / ${row.measured.with.level} / ${row.heavy.with.level} |`);
  }
}
