// Adaptive archival end to end (archive.mjs against migration
// 20261129100000), on a local database with the production structure: the
// policy decides what moves; every file is written, read back and checked
// before anything leaves a row; what a person gets back is, row for row and
// byte for byte, what left the database; the same vacancy is never saved or
// sent again; the shared descriptions go only when nothing whole needs them.
// The store is in memory; storing a file also writes its row in
// storage.objects, as Supabase's store does.
//
//   PGHOST=... PGPORT=... node loadtest/adaptive-engine.mjs <database>
//
// Made-up rows; counts only are printed.
import "../quiet.mjs";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";

process.env.ARCHIVE_IMPORT_ONLY = "1";
const ar = await import("../archive.mjs");
const { jobKey } = await import("../samejob.mjs");

const DB = process.argv[2] || "apn_adaptive_engine";
const OWNER = "00000000-0000-4000-8000-000000000001";
const A = "00000000-0000-4000-8000-0000000000aa";
const B = "00000000-0000-4000-8000-0000000000bb";
// The database's size the policy is told, as a full one would be (the
// session setting only a test can make).
let SIZE = null;

function psql(sql, as = null) {
  const size = SIZE ? `set app.archive_db_bytes = '${SIZE}'; ` : "";
  const pre = as ? `set request.jwt.claim.sub = '${as}'; set role authenticated; ` : "";
  const r = spawnSync("psql", ["-U", process.env.PGUSER || "postgres", "-d", DB, "-X", "-qAt", "-v", "ON_ERROR_STOP=1", "-c", size + pre + sql], { encoding: "utf8", maxBuffer: 1 << 30 });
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
const q = (sql) => JSON.parse(psql(sql));

// A: applications 200 days ago (one with a tailored resume and receipts
// with bodies), one 200 days ago with an interview invitation 10 days ago,
// one 20 days ago, postings set aside 60 days ago, a queued one 200 days
// ago, alerts 60 days ago, one assessment still open. B holds one of A's
// old addresses, whole.
psql(`
insert into auth.users (id, email) values ('${OWNER}', 'o@example.test'), ('${A}', 'a@example.test'), ('${B}', 'b@example.test');
insert into public.app_owner (user_id) values ('${OWNER}');
insert into public.members (user_id, email, full_name, status) values ('${A}', 'a@example.test', 'A', 'approved'), ('${B}', 'b@example.test', 'B', 'approved');
insert into public.jobs (url, title, company, location, status, description, found_at, user_id)
select 'https://jobs.example.test/' || p.u || '/' || g, 'Role ' || g || ' — café “quotes” \\ back', 'Employer ' || (g % 4), 'Hazlet, NJ', 'new',
       repeat('Posting text ' || g || '. ', 300), now() - interval '201 days', p.u::uuid
from (values ('${A}')) as p(u), generate_series(1, 24) g;
insert into public.jobs (url, title, company, location, status, description, found_at, user_id)
values ('https://jobs.example.test/${A}/1', 'Role 1', 'Employer 1', 'Hazlet, NJ', 'new', repeat('Posting text 1. ', 300), now() - interval '201 days', '${B}');
update public.jobs set status = 'applied', applied_at = now() - interval '200 days', score_reason = 'reasons ' || title, ats_gaps = array['gap one', 'gap "two"'],
       tailored_resume = case when title like 'Role 1 %' or title like 'Role 2 %' then repeat('Resume line. ', 250) end
 where user_id = '${A}' and title ~ '^Role ([1-9]|1[0-2]) ';
update public.jobs set status = 'skipped', skip_reason = 'score below review threshold' , found_at = now() - interval '60 days'
 where user_id = '${A}' and title ~ '^Role (1[3-9]|20) ';
update public.jobs set status = 'applied', applied_at = now() - interval '20 days', found_at = now() - interval '21 days' where user_id = '${A}' and title like 'Role 21 %';
update public.jobs set status = 'applied', applied_at = now() - interval '200 days' where user_id = '${A}' and title like 'Role 22 %';
update public.jobs set status = 'queued' where user_id = '${A}' and title like 'Role 23 %';
update public.jobs set status = 'applied', applied_at = now() - interval '200 days' where user_id = '${A}' and title like 'Role 24 %';
insert into public.emails (message_id, job_id, user_id, direction, category, kind, subject, body, received_at)
select 'r/' || j.id, j.id, j.user_id, 'in', 'confirmation', 'acknowledgement', 'Received', repeat('Thank you for applying. ', 40), j.applied_at + interval '1 hour'
from public.jobs j where j.user_id = '${A}' and j.applied_at is not null;
insert into public.emails (message_id, job_id, user_id, direction, category, kind, subject, body, received_at)
select 'i/' || j.id, j.id, j.user_id, 'in', 'interview', 'interview_invitation', 'Interview', 'Come in', now() - interval '10 days'
from public.jobs j where j.user_id = '${A}' and j.title like 'Role 22 %';
insert into public.emails (message_id, user_id, direction, category, kind, subject, body, received_at)
select 'alert/' || g, '${A}', 'in', 'other', 'other', 'New jobs for you', repeat('alert ', 200), now() - interval '60 days' - g * interval '1 hour'
from generate_series(1, 6) g;
insert into public.assessments (user_id, message_id, job_id, kind, status)
select '${A}', 'r/' || id, id, 'skills_exam', 'invited' from public.jobs where user_id = '${A}' and title like 'Role 24 %';
insert into public.runs (user_id, kind, status, started_at) values ('${A}', 'discover', 'done', now() - interval '60 days');
update public.job_events ev set at = coalesce(j.applied_at, j.found_at) from public.jobs j where j.id = ev.job_id;
update public.job_events ev set at = now() - interval '10 days' from public.jobs j where j.id = ev.job_id and j.title like 'Role 22 %' and ev.kind = 'interview';
`);
// Each row as it was, before anything moved.
const before = new Map(q(`select coalesce(jsonb_agg(to_jsonb(j)), '[]') from public.jobs j where user_id = '${A}'`).map((r) => [r.id, r]));
const mailBefore = new Map(q(`select coalesce(jsonb_agg(to_jsonb(e)), '[]') from public.emails e where user_id = '${A}'`).map((r) => [r.id, r]));
const catalogueOf1 = q(`select to_jsonb(description) from public.posting_texts where url_hash = public.url_fingerprint('https://jobs.example.test/${A}/1')`);
const keysBefore = new Set([...before.values()].filter((r) => ["applied", "interview", "offer", "rejected"].includes(r.status)).map((r) => jobKey(r)));

// 1. A small database: calm, nothing this young moves.
{
  const pl = await rpc("archive_plan", { p_user: A });
  check("calm: a small database, nothing 200 days old is due (slim after a year, applications archived after three)", pl.policy.level === "calm" && pl.todo.length === 0);
}

// 2. Over the target: the plan.
SIZE = 360 * 1024 * 1024;
const pl = await rpc("archive_plan", { p_user: A });
{
  const slim = pl.todo.filter((t) => t.kind === "slim");
  const rows = pl.todo.filter((t) => t.kind === "rows");
  const n = (list, t) => list.reduce((a, x) => a + (Number(x.rows[t]) || 0), 0);
  check("over: the policy is the most pressing level (slim 30, applications 90, the rest 30 days)", pl.policy.level === "over" && pl.policy.slim_days === 30 && pl.policy.evidence_days === 90 && pl.policy.low_days === 30);
  // Slim: the 13 quiet applications 200 days old (the one an open assessment is on too: its row stays), the receipts of 13 (not the one the assessment was read from), the 6 alerts.
  check("over: slim takes the quiet applications and their mail, and the alerts; not the one in an interview, not the recent one, not mail an open assessment needs", n(slim, "jobs") === 13 && n(slim, "emails") === 19);
  // Rows: 12 quiet applications (not the one with an open assessment), the 8 set aside, the one left untried in the queue 200 days, their receipts and events, the alerts, the run.
  check("over: rows takes quiet applications (not one with an open assessment), postings set aside, one left untried in the queue, alerts and the run", n(rows, "jobs") === 21 && n(rows, "emails") === 18 && n(rows, "job_events") === 25 && n(rows, "runs") === 1 && n(rows, "assessments") === 0);
  check("over: each file's part and path are the person's own", pl.todo.every((t) => t.part === 1 && t.path === ar.objectPath(A, t.kind, t.period, 1)));
}

// 3. A file that does not read back whole stops everything.
{
  const st = ar.adaptiveSteps(pl)[0];
  const bad = await ar.archivePart({ rpc, storage: memoryStore({ corrupt: true }), user: A, kind: st.kind, period: st.period, part: st.part, cut: pl.policy.cut, pageSize: 4 });
  check("verify: a file that does not read back whole is not recorded and nothing changes", bad.state === "not verified"
    && psql(`select count(*) from public.archive_ledger`) === "0" && psql(`select count(*) from public.jobs where user_id = '${A}' and archive_ref is not null`) === "0");
}

// 4. Cutoffs later than the policy allows are refused, by the database.
{
  let refused = "";
  try {
    await rpc("archive_rows2", { p_user: A, p_period: pl.todo[0].period, p_kind: "rows", p_cut: { ...pl.policy.cut, evidence_before: new Date().toISOString() }, p_table: "jobs" });
  } catch (e) {
    refused = e.message;
  }
  check("verify: cutoffs later than the policy allows are refused by the database", refused === "cutoffs later than the policy allows");
}

// 5. A row changed after its file was recorded is not acted on.
{
  const st = ar.adaptiveSteps(pl).find((s) => s.kind === "slim");
  const store = memoryStore();
  const r = await ar.archivePart({ rpc, storage: store, user: A, kind: st.kind, period: st.period, part: st.part, cut: pl.policy.cut, act: false });
  psql(`update public.jobs set call_note = 'a late note' where user_id = '${A}' and title like 'Role 3 %'`);
  let refused = "";
  try {
    await ar.applyAll(rpc, A, st.kind, st.period, st.part);
  } catch (e) {
    refused = e.message;
  }
  check("verify: a row changed after its file was recorded: nothing is acted on", r.state === "recorded" && refused === "changed since it was archived: archive it again"
    && psql(`select count(*) from public.jobs where user_id = '${A}' and archive_ref is not null`) === "0");
  before.set(q(`select to_jsonb(j) from public.jobs j where user_id = '${A}' and title like 'Role 3 %'`).id, q(`select to_jsonb(j) from public.jobs j where user_id = '${A}' and title like 'Role 3 %'`));
}

// 6. The run as archive.mjs makes it: every step of the plan, in order.
const store = memoryStore();
const results = [];
{
  const fresh = await rpc("archive_plan", { p_user: A });
  for (const st of ar.adaptiveSteps(fresh)) {
    if (st.action === "resume") continue;
    results.push(await ar.archivePart({ rpc, storage: store, user: A, kind: st.kind, period: st.period, part: st.part, cut: fresh.policy.cut, pageSize: 5, maxRows: 3 }));
  }
  check("run: every file written, read back, recorded and acted on in full", results.length >= 2 && results.every((r) => r.state === "removed"));
  check("run: the slim file recorded before the row changed was replaced in place (part 1), nothing having been acted on against it", psql(`select count(*) from public.archive_ledger where kind = 'slim' and part > 1`) === "0"
    && psql(`select count(*) from public.archive_ledger where kind = 'slim' and state = 'removed'`) === psql(`select count(*) from public.archive_ledger where kind = 'slim'`));
}

// 7. What stays, what went, and what was left behind.
{
  const left = q(`select coalesce(jsonb_agg(j.title order by j.title), '[]') from public.jobs j where user_id = '${A}'`);
  check("kept: the application in an interview, the recent one, the one with an open assessment (the queued one never tried went)", left.length === 3
    && ["Role 21 ", "Role 22 ", "Role 24 "].every((t) => left.some((x) => x.startsWith(t))));
  check("left behind: the untried queued posting is remembered 45 days, not for good", psql(`select why from public.posting_seen where user_id = '${A}' and url_hash = public.url_fingerprint('https://jobs.example.test/${A}/23')`) === "scored");
  check("kept whole: the interview and the recent application keep their text and resume", psql(`select count(*) from public.jobs where user_id = '${A}' and title ~ '^Role 2[12] ' and description is not null and archive_ref is null`) === "2");
  check("slimmed: the application with an open assessment keeps its row and says which file has its text", psql(`select count(*) from public.jobs where user_id = '${A}' and title like 'Role 24 %' and description is null and archive_ref is not null`) === "1");
  check("left behind: a fingerprint for every posting archived, a stub for every application archived", psql(`select count(*) from public.posting_seen where user_id = '${A}' and why = 'archived'`) === "20"
    && psql(`select count(*) from public.archive_stubs where user_id = '${A}'`) === "12");
  const stubs = q(`select jsonb_agg(to_jsonb(s)) from public.archive_stubs s where user_id = '${A}'`);
  check("left behind: each stub is the same job to samejob.mjs (role, employer, place) as the application was", stubs.every((s) => keysBefore.has(jobKey(s))));
  check("B untouched: B's posting at A's old address, and its shared description", psql(`select count(*) from public.jobs where user_id = '${B}'`) === "1"
    && q(`select to_jsonb(description) from public.posting_texts where url_hash = public.url_fingerprint('https://jobs.example.test/${A}/1')`) === catalogueOf1);
  check("texts: an archived posting's shared description nobody else holds whole is let go", psql(`select count(*) from public.posting_texts where url_hash = public.url_fingerprint('https://jobs.example.test/${A}/2')`) === "0");
  check("the alerts and receipts of archived applications left the database; the interview's mail stayed", psql(`select count(*) from public.emails where user_id = '${A}' and message_id like 'alert/%'`) === "0"
    && psql(`select count(*) from public.emails where user_id = '${A}' and message_id like 'i/%'`) === "1");
}

// 8. Read back for the person, through their own ledger rows: every row
// exactly as it left, its text from the slim file put back.
{
  const ledger = q(`select jsonb_agg(to_jsonb(l) order by l.id) from public.archive_ledger l`, A);
  const mine = JSON.parse(psql(`select coalesce(jsonb_agg(to_jsonb(l) order by l.id), '[]') from public.archive_ledger l`, A));
  const theirs = JSON.parse(psql(`select coalesce(jsonb_agg(to_jsonb(l)), '[]') from public.archive_ledger l`, B));
  check("retrieve: A reads A's ledger rows, B none of them", mine.length === ledger.length && theirs.length === 0);
  const files = await Promise.all(mine.map(async (row) => ({ row, back: await ar.retrieve(store, row) })));
  const slimOf = new Map();
  const mailSlim = new Map();
  for (const { row, back } of files) if (row.kind === "slim") {
    for (const e of back.tables.jobs) slimOf.set(e.id, e.f);
    for (const e of back.tables.emails) mailSlim.set(e.id, e.f);
  }
  const rowsOf = new Map();
  const mailRows = new Map();
  for (const { row, back } of files) if (row.kind === "rows") {
    for (const e of back.tables.jobs) rowsOf.set(e.r.id, e);
    for (const e of back.tables.emails) mailRows.set(e.r.id, e.r);
  }
  const whole = (r, f) => {
    const out = { ...r, archive_ref: null };
    for (const k of ["description", "tailored_resume", "score_reason", "ats_gaps"]) if (f && k in f) out[k] = f[k];
    if (f && !("description" in f)) out.description = r.description;
    return out;
  };
  const canon = (o) => JSON.stringify(Object.keys(o).sort().map((k) => [k, o[k]]));
  let same = 0;
  let sent = 0;
  for (const [id, e] of rowsOf) {
    const orig = before.get(id);
    const back = whole(e.r, slimOf.get(id));
    // Slimming is not work on the posting: updated_at is as it was.
    if (canon(back) === canon(orig)) same++;
    else if (process.env.DEBUG) for (const k of Object.keys(orig)) if (JSON.stringify(orig[k]) !== JSON.stringify(back[k])) console.log("differs", k, JSON.stringify(orig[k])?.slice(0, 80), JSON.stringify(back[k])?.slice(0, 80));
    if (["applied", "interview", "offer", "rejected"].includes(orig.status)) sent++;
  }
  check("retrieve: every archived posting, with its slim file's text put back, is exactly the row that was in the database", same === rowsOf.size && rowsOf.size === 21);
  check("retrieve: every sent application's resume and text as sent are in the files", [...rowsOf.keys()].filter((id) => before.get(id).tailored_resume).every((id) => slimOf.get(id)?.tailored_resume === before.get(id).tailored_resume) && sent === 12);
  const slimJob = [...slimOf.entries()].find(([id]) => before.get(id).title.startsWith("Role 1 "));
  check("retrieve: an application's file holds the catalogue's text where its own copy differs", Boolean(slimJob) && (slimJob[1].catalogue_text === undefined ? slimJob[1].description === catalogueOf1 : slimJob[1].catalogue_text === catalogueOf1));
  let mailSame = 0;
  for (const [id, r] of mailRows) {
    const f = mailSlim.get(id);
    const back = { ...r, archive_ref: null, body: f && "body" in f ? f.body : r.body, reply_draft: f && "reply_draft" in f ? f.reply_draft : r.reply_draft };
    if (canon(back) === canon(mailBefore.get(id))) mailSame++;
  }
  check("retrieve: every archived mail, its body put back, is exactly the mail that was in the database", mailSame === mailRows.size && mailRows.size === 18);
  const hashes = files.every(({ row }) => createHash("sha256").update(ar.unpack(store.files.get(row.path)).raw).digest("hex") === row.sha256);
  check("retrieve: each file's text hashes to its ledger row's SHA-256", hashes);
  let refused = false;
  try {
    await ar.retrieve(store, { ...mine[0], sha256: "0".repeat(64) });
  } catch {
    refused = true;
  }
  check("retrieve: a file that is not the recorded one is refused", refused);
}

// 9. Never twice: the archived addresses are not saved again for A in any
// status but as an application record; B is free to; the application
// stubs answer the engine's "same job under another address".
{
  psql(`insert into public.jobs (url, title, status, user_id) values ('https://jobs.example.test/${A}/2', 't', 'new', '${A}') on conflict do nothing`);
  check("never twice: an archived address is not saved again", psql(`select count(*) from public.jobs where user_id = '${A}' and url = 'https://jobs.example.test/${A}/2'`) === "0");
  const other = { title: before.get([...before.keys()].find((id) => before.get(id).title.startsWith("Role 5 "))).title, company: "Employer 1", location: "Hazlet, New Jersey, United States" };
  const stubs = JSON.parse(psql(`select coalesce(jsonb_agg(to_jsonb(s)), '[]') from public.archive_stubs s where company = 'Employer 1'`, A));
  check("never twice: the same role at the same employer and place, under another address, is found among A's stubs (as apply.mjs asks, by employer)", stubs.some((s) => jobKey(s) === jobKey(other)));
  check("never twice: B sees none of A's stubs", psql(`select count(*) from public.archive_stubs`, B) === "0");
}

// 10. The catalogue: only texts nothing whole refers to.
{
  psql(`update public.posting_texts set first_seen = now() - interval '2 days'`);
  const dry = await rpc("posting_texts_gc", { p_dry: true });
  const kept = psql(`select count(*) from public.posting_texts`);
  const done = await rpc("posting_texts_gc", { p_dry: false });
  const whole = psql(`select count(*) from public.jobs j where j.archive_ref is null and not exists (select 1 from public.posting_texts t where t.url_hash = public.url_fingerprint(j.url)) and (j.description is not null or j.status in ('new', 'queued', 'review'))`);
  check("texts: a report changes nothing; then the slimmed application's text (in its file) goes, and every whole posting keeps its own", Number(dry.candidates) === 1 && kept === String(Number(psql(`select count(*) from public.posting_texts`)) + 1) && done.removed === 1 && whole === "0");
}

console.log(failed ? `adaptive engine: ${failed} failed` : "adaptive engine: all checks passed");
process.exit(failed ? 1 : 0);
