// Every safeguard adaptive archival rests on, proved on the production
// structure before the weekly run may archive by default (storage.yml runs
// this first; the run archives only if it passes). archive.mjs's own run
// (runPerson, letGoOrphans, retrieveAll) against the real functions, the
// store kept in memory with its rows in storage.objects written as the
// owner signed in, so the store's own rules apply (unique names, the
// owner's policies, the lock on a file rows were removed against).
//
//   1. Round trip: every row of every archived table of both people, as it
//      was before, is either still whole in the database or put back from
//      the files, and put back it is byte for byte the row the database
//      held (to_jsonb text, every column); every catalogue text an
//      application was sent against is kept; every file read back is the
//      file written (its bytes), its text hashing to the ledger's SHA-256.
//   2. Checksum before any removal: in every run's trace, no row is acted
//      on against a file unless the file was read back after it was
//      recorded and was the very bytes written (or, for a file left half
//      done, read back and matched to its ledger row); a file that reads
//      back wrong, is changed after recording, or changes while half done
//      stops it with nothing removed.
//   3. Never without a verified copy: the database refuses to act on a file
//      not recorded, not stored, or not the size recorded, and to record a
//      file not stored.
//   4. Interrupted at every step: the run stopped before or after each call
//      it makes (storing, reading back, recording, acting), then run again
//      as the next week's run would: the end is the same as an uninterrupted
//      run's (every row, fingerprint, stub, ledger row and file), nothing
//      lost, nothing left half done, no copy of nothing left behind; a
//      third run changes nothing.
//   5. Owner only: a person is refused every step, cannot write, replace or
//      remove a file in the archive bucket, and their run changes nothing.
//   6. Each person apart: each file holds only its person's rows under their
//      own folder; a person reads only their own files and ledger rows; a
//      posting another person holds at the same address keeps its row and
//      its shared description.
//   7. Copies of nothing let go, and only those: a file stored with no
//      ledger row and a record never acted on go; a file rows were removed
//      against is never removable, not even by the owner.
//   8. Shared description packs (migration 20261129200000, when the
//      structure has it): a description another person's posting shares is
//      kept once, in a pack, and each person's own retrieval puts it back
//      byte for byte (the round trip above, through the packs, read as each
//      person); a pack holds no text in the clear; every approved member may
//      read a pack and opens only the entries their own files name; a pack
//      is checked (read back, hashed to its name, every reference opened)
//      before any row is acted on against a file naming it; a file is not
//      recorded, nor acted on, without its packs; a pack is never removed
//      while recorded; packs of nothing are let go.
//
//   PGHOST=... PGPORT=... node loadtest/safeguards.mjs <template database> [prefix] [--full]
//
// The template has the production structure (the shim, the baseline, every
// migration from 20261128060000). Made-up rows; counts only are printed.
import "../quiet.mjs";
import { spawn } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import nodePath from "node:path";

process.env.ARCHIVE_IMPORT_ONLY = "1";
const ar = await import("../archive.mjs");

const TEMPLATE = process.argv[2] || "apn_safeguards_tpl";
const PREFIX = (process.argv[3] && !process.argv[3].startsWith("--") ? process.argv[3] : `${TEMPLATE}_t`).replace(/[^a-z0-9_]/g, "_");
const FULL = process.argv.includes("--full");
// --only a,b runs only those sections (for working on one); every section by default.
const ONLY = process.argv.includes("--only") ? process.argv[process.argv.indexOf("--only") + 1].split(",") : null;
const want = (name) => !ONLY || ONLY.includes(name);
// The production database may not have migration 20261129120000 yet: then
// archive.mjs writes gzip and the steps of that migration are not there;
// everything else is proved the same. (A file left half done is then
// finished on the database's size check and the store's lock alone.)
let CODEC_MIGRATION = true;
// Likewise migration 20261129200000 (shared description packs).
let PACKS_MIGRATION = true;
const OWNER = "00000000-0000-4000-8000-000000000001";
const A = "00000000-0000-4000-8000-0000000000aa";
const B = "00000000-0000-4000-8000-0000000000bb";
// Approved members with no archive of their own, holding some of A's and B's addresses.
const C = "00000000-0000-4000-8000-0000000000cc";
const D = "00000000-0000-4000-8000-0000000000dd";
const PEOPLE = [A, B];
const SIZE = 360 * 1024 * 1024; // the database told it is over its target
const TABLES = ar.TABLES;
const quiet = () => {};

let failed = 0;
const check = (name, ok) => {
  if (!ok) failed++;
  console.log(`${ok ? "ok  " : "FAIL"} ${name}`);
};

function run(args, input) {
  return new Promise((resolve, reject) => {
    const p = spawn("psql", args, { stdio: ["pipe", "pipe", "pipe"] });
    // Whole buffers, decoded once: a character split across two reads stays whole.
    const out = [];
    const err = [];
    p.stdout.on("data", (d) => out.push(d));
    p.stderr.on("data", (d) => err.push(d));
    p.on("close", (code) => (code === 0 ? resolve(Buffer.concat(out).toString("utf8")) : reject(new Error(Buffer.concat(err).toString("utf8").replace(/^.*?ERROR:\s+/s, "").split("\n")[0]))));
    p.stdin.end(input ?? "");
  });
}
const PG = ["-U", process.env.PGUSER || "postgres", "-X", "-qAt", "-v", "ON_ERROR_STOP=1"];
/** One statement list in a database; as a person (or the owner) signed in when `as` is given; the last line back. */
async function psql(db, sql, as = null) {
  const pre = `set app.archive_db_bytes = '${SIZE}'; ` + (as ? `set request.jwt.claim.sub = '${as}'; set role authenticated; ` : "");
  const out = await run([...PG, "-d", db], `${pre}${sql}`);
  return out.trim().split("\n").pop();
}
/** A Postgres array literal: each element double-quoted, its backslashes and quotes escaped. */
const arrayLiteral = (v) => `{${v.map((x) => `"${String(x).replaceAll("\\", "\\\\").replaceAll('"', '\\"')}"`).join(",")}}`;
const lit = (v) => {
  if (v === null || v === undefined) return "null";
  if (typeof v === "number" || typeof v === "boolean") return String(v);
  const tag = `q${crypto.randomBytes(4).toString("hex")}`;
  return typeof v === "object" ? `$${tag}$${JSON.stringify(v)}$${tag}$::jsonb` : `$${tag}$${v}$${tag}$`;
};
const md5 = (b) => crypto.createHash("md5").update(b).digest("hex");

const SEED = (who, tag) => `
insert into public.jobs (id, url, title, company, location, status, description, found_at, user_id, lat, lon)
select md5('${tag}/job/' || g)::uuid, 'https://jobs.example.test/${tag}/' || g, 'Role ' || g || ' — café “quotes” \\ back ${tag}', 'employer-' || lpad((g % 4)::text, 5, '0'),
       'Town 1, ST', 'new', repeat('Posting text ' || g || ' ünïcødé ✓ ' || chr(9) || '. ', 300), now() - interval '201 days', '${who}', 40.123456789012345 + g, -74.98765432109876
from generate_series(1, 24) g;
update public.jobs set status = 'applied', applied_at = now() - interval '200 days', score_reason = 'reasons ' || title, ats_gaps = array['gap one', 'gap "two"', 'back\\slash'],
       tailored_resume = case when title like 'Role 1 %' or title like 'Role 2 %' then repeat('Resume line ✓. ', 250) end
 where user_id = '${who}' and title ~ '^Role ([1-9]|1[0-2]) ';
update public.jobs set status = 'skipped', skip_reason = 'score below review threshold', found_at = now() - interval '60 days'
 where user_id = '${who}' and title ~ '^Role (1[3-9]|20) ';
update public.jobs set status = 'applied', applied_at = now() - interval '20 days', found_at = now() - interval '21 days' where user_id = '${who}' and title like 'Role 21 %';
update public.jobs set status = 'applied', applied_at = now() - interval '200 days' where user_id = '${who}' and title like 'Role 22 %';
update public.jobs set status = 'queued' where user_id = '${who}' and title like 'Role 23 %';
update public.jobs set status = 'applied', applied_at = now() - interval '200 days' where user_id = '${who}' and title like 'Role 24 %';
insert into public.emails (id, message_id, job_id, user_id, direction, category, kind, subject, body, received_at)
select md5('${tag}/r/' || j.id)::uuid, '${tag}/r/' || j.id, j.id, j.user_id, 'in', 'confirmation', 'acknowledgement', 'Received “ok”', repeat('Thank you for applying ✓. ', 40), j.applied_at + interval '1 hour'
from public.jobs j where j.user_id = '${who}' and j.applied_at is not null;
insert into public.emails (id, message_id, job_id, user_id, direction, category, kind, subject, body, received_at)
select md5('${tag}/i/' || j.id)::uuid, '${tag}/i/' || j.id, j.id, j.user_id, 'in', 'interview', 'interview_invitation', 'Interview', 'Come in', now() - interval '10 days'
from public.jobs j where j.user_id = '${who}' and j.title like 'Role 22 %';
insert into public.emails (id, message_id, user_id, direction, category, kind, subject, body, received_at)
select md5('${tag}/alert/' || g)::uuid, '${tag}/alert/' || g, '${who}', 'in', 'other', 'other', 'New jobs for you', repeat('alert ', 200), now() - interval '60 days' - g * interval '1 hour'
from generate_series(1, 6) g;
insert into public.assessments (id, user_id, message_id, job_id, kind, status)
select md5('${tag}/as')::uuid, '${who}', '${tag}/r/' || id, id, 'skills_exam', 'invited' from public.jobs where user_id = '${who}' and title like 'Role 24 %';
insert into public.outreach (id, job_id, user_id, company, to_addr, subject, body, state, created_at)
select md5('${tag}/out/' || id)::uuid, id, '${who}', company, 'hiring@employer.example.test', 'Following up ✓', 'A short note “thanks”.', 'sent', applied_at + interval '2 days'
from public.jobs where user_id = '${who}' and title ~ '^Role [3-5] ';
insert into public.runs (id, user_id, kind, status, started_at, detail)
values (md5('${tag}/run')::uuid, '${who}', 'discover', 'done', now() - interval '60 days', '{"n": 12345678901, "f": 0.1, "s": "ünï \\"q\\"", "a": [1, {"x": null}], "e": 1e-7}');
`;

/**
 * Both people's rows, seeded once; every database of the test is a copy of
 * it, so every row is the same row (its times and its version too) in each.
 */
let SEEDED = null;
async function freshDb(name) {
  if (!SEEDED) {
    SEEDED = `${PREFIX}_seed`;
    await run([...PG, "-d", "postgres"], `drop database if exists ${SEEDED}; create database ${SEEDED} template ${TEMPLATE};`);
    await seed(SEEDED);
  }
  await run([...PG, "-d", "postgres"], `drop database if exists ${name}; create database ${name} template ${SEEDED};`);
  return name;
}
async function seed(name) {
  await run([...PG, "-d", name], `
create unique index if not exists objects_bucket_name on storage.objects (bucket_id, name);
grant select, insert, update, delete on storage.objects to authenticated;
insert into auth.users (id, email) values ('${OWNER}', 'o@example.test'), ('${A}', 'a@example.test'), ('${B}', 'b@example.test'), ('${C}', 'c@example.test'), ('${D}', 'd@example.test');
insert into public.app_owner (user_id) values ('${OWNER}');
insert into public.members (user_id, email, full_name, status) values ('${A}', 'a@example.test', 'A', 'approved'), ('${B}', 'b@example.test', 'B', 'approved'), ('${C}', 'c@example.test', 'C', 'approved'), ('${D}', 'd@example.test', 'D', 'approved');
${SEED(A, "a")}
${SEED(B, "b")}
-- B also holds A's first address, whole, sharing its catalogue text.
insert into public.jobs (id, url, title, company, location, status, description, found_at, user_id)
values (md5('b-holds-a1')::uuid, 'https://jobs.example.test/a/1', 'Role 1 at A''s address', 'employer-00001', 'Town 1, ST', 'new', repeat('Posting text 1 ünïcødé ✓ ' || chr(9) || '. ', 300), now() - interval '5 days', '${B}');
-- C and D hold, whole, A's first and third addresses and B's second (A's first with B): each of
-- those texts is held by three people, so it is one pack entry (archive.mjs, PACK_MIN_OTHERS).
insert into public.jobs (id, url, title, company, location, status, description, found_at, user_id)
select md5(w.tag || '-holds-' || x.who || x.n)::uuid, 'https://jobs.example.test/' || x.who || '/' || x.n, 'Role ' || x.n || ' at another''s address', 'employer-0000' || x.n, 'Town 1, ST', 'new',
       repeat('Posting text ' || x.n || ' ünïcødé ✓ ' || chr(9) || '. ', 300), now() - interval '5 days', w.uid
from (values ('c', '${C}'::uuid), ('d', '${D}'::uuid)) w(tag, uid)
cross join (values ('a', 3), ('b', 2), ('a', 1)) x(who, n)
where not (w.tag = 'd' and x.who = 'a' and x.n = 1);
update public.job_events ev set at = coalesce(j.applied_at, j.found_at) from public.jobs j where j.id = ev.job_id;
update public.job_events ev set at = now() - interval '10 days' from public.jobs j where j.id = ev.job_id and j.title like 'Role 22 %' and ev.kind = 'interview';
`);
}

/**
 * archive.mjs's rpc and store for one database, as the owner (or `as`),
 * with a trace of every call and, when asked, one crash: the nth call of an
 * operation fails before it reaches the database or the store, or after it
 * has done its work (the run dies before it hears back).
 */
function env(db, { as = OWNER } = {}) {
  const files = new Map();
  const e = { db, files, trace: [], crash: null, counts: {}, tamper: null };
  const hit = async (op, what, fn) => {
    e.counts[op] = (e.counts[op] ?? 0) + 1;
    const c = e.crash;
    const due = c && c.op === op && c.n === e.counts[op];
    if (due && c.when === "before") {
      e.crash = null;
      throw new Error("crash");
    }
    const out = await fn();
    e.trace.push({ op, ...what, out: op === "get" ? md5(out) : undefined });
    if (due && c.when === "after") {
      e.crash = null;
      throw new Error("crash");
    }
    return out;
  };
  e.rpc = (name, body = {}) => hit(name, { body }, async () => {
    // An array argument as PostgREST passes one to an array parameter (text[], uuid[]); an object as jsonb.
    const args = Object.entries(body).map(([k, v]) => `${k} := ${Array.isArray(v) ? lit(arrayLiteral(v)) : lit(v)}`).join(", ");
    // As archive.mjs sends it (actingFor): the owner's login acting for the person whose rows are read out.
    const act = ar.actingFor(name, body, as)["x-act-as"];
    return JSON.parse(await psql(db, `${act ? `set request.headers = '{"x-act-as":"${act}"}'; ` : ""}select to_jsonb(public.${name}(${args}))`, as));
  });
  e.storage = {
    put: (path, buf) => hit("put", { path, md5: md5(buf) }, async () => {
      // As the store does it: an upsert under the owner's policies, the size and checksum in the row.
      await psql(db, `insert into storage.objects (bucket_id, name, owner, metadata) values ('archive', ${lit(path)}, '${as}', jsonb_build_object('size', ${buf.length}, 'eTag', '"${md5(buf)}"'))
        on conflict (bucket_id, name) do update set metadata = excluded.metadata`, as);
      files.set(path, Buffer.from(buf));
    }),
    get: (path) => hit("get", { path }, async () => {
      if (!files.has(path)) throw new Error("reading the file back: 404");
      const b = Buffer.from(files.get(path));
      if (e.tamper) e.tamper(path, b);
      return b;
    }),
    remove: (path) => hit("remove", { path }, async () => {
      const n = await psql(db, `with d as (delete from storage.objects where bucket_id = 'archive' and name = ${lit(path)} returning 1) select count(*) from d`, as);
      if (n === "1") files.delete(path);
      else throw new Error("removing the file: 403");
    }),
  };
  return e;
}

/** One weekly run as archive.mjs's main makes it: the policy, each person, then copies of nothing. */
// The archive's own line for a part it did not remove (state and reason only).
const notRemoved = (line) => {
  const l = String(line);
  if (/not verified|, (?!removed\b|nothing\b|finished\b)[a-z]+( \(|;|$)/.test(l)) console.log(`  archive: ${l.replace(/\s+/g, " ").slice(0, 240)}`);
};

// Why a weekly run counted a failure (synthetic data only; the message names
// the step that failed, never anyone's data).
function why(what, err) {
  const m = err instanceof Error ? err.message : typeof err === "string" ? err : err ? JSON.stringify(err) : "";
  console.log(`  why: ${what}${m ? `: ${String(m).replace(/\s+/g, " ").slice(0, 240)}` : ""}`);
}

async function weekly(e, { codec = "br", orphans = CODEC_MIGRATION } = {}) {
  let policy;
  let packs = null;
  try {
    policy = await e.rpc("archive_policy");
    // As main: packs only with brotli, and only when the database has them.
    if (ar.chooseCodec(policy, { ARCHIVE_CODEC: codec }) === "br") packs = await ar.loadPacks(e.rpc, { ARCHIVE_PACKS: "1" });
    if (PACKS_MIGRATION && codec === "br" && !packs) return 1;
  } catch {
    return 1;
  }
  let room = ar.STORE_BYTES * 0.9 - Number(policy.store_bytes || 0);
  let bad = 0;
  for (const user of PEOPLE) {
    try {
      const r = await ar.runPerson({ rpc: e.rpc, storage: e.storage, user, policy, room, apply: true, codec: ar.chooseCodec(policy, { ARCHIVE_CODEC: codec }), log: notRemoved, pageSize: 4, maxRows: 3, packs });
      room = r.room;
      bad += r.failed;
      if (r.failed) why(`a person's run reported ${r.failed} failure(s)`, r.problems ?? r.errors ?? null);
    } catch (err) {
      bad++;
      why("a person's run threw", err);
    }
  }
  if (orphans) {
    try {
      await ar.letGoOrphans({ rpc: e.rpc, storage: e.storage, apply: true, log: quiet, packs });
    } catch (err) {
      bad++;
      why("letting go of orphans threw", err);
    }
  }
  return bad;
}

const q = async (db, sql, as = null) => JSON.parse(await psql(db, sql, as));

/** Every row of the six tables of both people, by table and key: its to_jsonb text. */
async function snapshot(db) {
  const out = new Map();
  for (const t of TABLES) {
    const rows = await q(db, `select coalesce(jsonb_agg(jsonb_build_array(t.id::text, t.user_id::text, to_jsonb(t)::text)), '[]') from public.${t} t where t.user_id in ('${A}', '${B}')`);
    for (const [id, user, text] of rows) out.set(`${t}:${id}`, { t, id, user, text });
  }
  return out;
}
const catalogueOf = async (db) => new Map((await q(db, `select coalesce(jsonb_agg(jsonb_build_array(j.id::text, t.description)), '[]') from public.jobs j join public.posting_texts t on t.url_hash = public.url_fingerprint(j.url) where j.user_id in ('${A}', '${B}')`)).map(([id, d]) => [id, d]));

/** What a run leaves: rows by key (archive_ref as whether it is set), fingerprints, stubs, catalogue, ledger, files. */
async function endState(e) {
  const rows = {};
  for (const t of TABLES) {
    rows[t] = await q(e.db, `select coalesce(jsonb_agg((to_jsonb(t) - 'archive_ref' || jsonb_build_object('slim', ${["jobs", "emails"].includes(t) ? "t.archive_ref is not null" : "false"}))::text order by t.id), '[]') from public.${t} t where t.user_id in ('${A}', '${B}')`);
  }
  return {
    rows,
    seen: await q(e.db, `select coalesce(jsonb_agg(jsonb_build_array(user_id, url_hash::text, why) order by user_id, url_hash), '[]') from public.posting_seen where user_id in ('${A}', '${B}')`),
    stubs: await q(e.db, `select coalesce(jsonb_agg((to_jsonb(s) - 'ledger_id')::text order by user_id, company, job_id), '[]') from public.archive_stubs s`),
    texts: await q(e.db, `select coalesce(jsonb_agg(jsonb_build_array(url_hash::text, md5(description)) order by url_hash), '[]') from public.posting_texts`),
    // Not the digest: it holds each row's version, which a slimmed row has afresh in each database.
    ledger: await q(e.db, `select coalesce(jsonb_agg(jsonb_build_array(user_id, kind, period, part, state, coalesce(to_jsonb(l) ->> 'codec', 'gzip'), row_counts, kept) order by user_id, kind, period, part), '[]') from public.archive_ledger l`),
    objects: await q(e.db, `select coalesce(jsonb_agg(name order by name), '[]') from storage.objects where bucket_id = 'archive'`),
    pending: await psql(e.db, `select count(*) from public.archive_pending`),
    // Which person's file names a pack may differ by the order the people ran in (a text another
    // person archived first is named, else kept in the file); the packs and their entries may not.
    ...(PACKS_MIGRATION ? { packs: await q(e.db, `select coalesce(jsonb_agg(jsonb_build_array(p.sha256, p.entries, (select count(*) from public.archive_pack_entries x where x.pack_id = p.id)) order by p.sha256), '[]') from public.archive_packs p`) } : {}),
  };
}

/** Where two end states differ (DEBUG). */
function diffState(a, b) {
  const out = [];
  for (const k of Object.keys(a)) {
    if (JSON.stringify(a[k]) === JSON.stringify(b[k])) continue;
    if (k === "rows") for (const t of Object.keys(a.rows)) { if (JSON.stringify(a.rows[t]) !== JSON.stringify(b.rows[t])) out.push(`rows.${t}: ${a.rows[t].length} vs ${b.rows[t].length}`); }
    else out.push(`${k}: ${JSON.stringify(a[k]).slice(0, 300)} vs ${JSON.stringify(b[k]).slice(0, 300)}`);
  }
  return out;
}
const same = (a, b, label) => {
  const ok = JSON.stringify(a) === JSON.stringify(b);
  if (!ok && process.env.DEBUG) console.log(`  ${label}:`, diffState(a, b));
  return ok;
};

/** The store as a person signed in reads it: only what the store's own policies let them see (their folder; packs, with migration 20261129200000). */
const personStore = (e, who) => ({
  get: async (p) => ((await psql(e.db, `select count(*) from storage.objects where bucket_id = 'archive' and name = ${lit(p)}`, who)) === "1" ? e.storage.get(p) : Promise.reject(new Error("not readable by this person"))),
});

/**
 * Put every person's rows back from their own files, as retrieval gives
 * them (their own sign-in, their own ledger rows), and compare each with the
 * row as it was, through the database's own types: to_jsonb text, byte for
 * byte. Returns counts and what failed.
 */
async function roundTrip(e, before, catalogue) {
  const res = { rows: 0, same: 0, whole: 0, slim: 0, archived: 0, missing: [], differ: [], foreign: 0, files: 0, filesSame: 0, catalogue: 0, catalogueSame: 0, refs: 0, packFiles: 0 };
  const slimF = new Map();
  const rowsR = new Map();
  for (const who of PEOPLE) {
    const ledger = await q(e.db, `select coalesce(jsonb_agg(to_jsonb(l) order by l.id), '[]') from public.archive_ledger l`, who);
    const dir = fs.mkdtempSync(nodePath.join(os.tmpdir(), "safeguards-"));
    try {
      const written = await ar.retrieveAll({ ledger, storage: personStore(e, who), out: dir, log: quiet });
      for (const [i, row] of ledger.entries()) {
        res.files++;
        const raw = fs.readFileSync(written[i]);
        const stored = ar.unpack(e.files.get(row.path));
        // What the person got back: the file as stored, or (naming packs) the same with every reference put back.
        const back = ar.parseLines(raw.toString("utf8"));
        const refs = TABLES.reduce((a, t) => a + stored.tables[t].reduce((x, en) => x + Object.keys(en.p ?? {}).length, 0), 0);
        res.refs += refs;
        if (stored.header.format === ar.FORMAT3) res.packFiles++;
        const whole = stored.header.format === ar.FORMAT3
          ? stored.sha256 === row.sha256 && TABLES.every((t) => back.tables[t].length === stored.tables[t].length && back.tables[t].every((en) => !en.p))
          : crypto.createHash("sha256").update(raw).digest("hex") === row.sha256;
        if (whole && row.path.startsWith(`${who}/`)) res.filesSame++;
        for (const t of TABLES) for (const en of back.tables[t]) {
          const key = `${t}:${en.r?.id ?? en.id}`;
          const orig = before.get(key);
          if (!orig || orig.user !== who) res.foreign++;
          if (row.kind === "slim") slimF.set(key, en.f);
          else rowsR.set(key, en);
        }
      }
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  }
  const now = await snapshot(e.db);
  const BIG = { jobs: ["description", "tailored_resume", "score_reason", "ats_gaps"], emails: ["body", "reply_draft"] };
  const put = (row, key, t) => {
    const f = slimF.get(key);
    const out = { ...row };
    if (f) {
      for (const k of BIG[t] ?? []) out[k] = k in f ? f[k] : null;
      out.archive_ref = null;
    } else if ("archive_ref" in out && rowsR.has(key)) out.archive_ref = null;
    return out;
  };
  const restored = Object.fromEntries(TABLES.map((t) => [t, []]));
  for (const [key, orig] of before) {
    res.rows++;
    if (now.has(key)) {
      const row = JSON.parse(now.get(key).text);
      if (row.archive_ref != null) res.slim++;
      else res.whole++;
      restored[orig.t].push([key, put(row, key, orig.t)]);
    } else if (rowsR.has(key)) {
      res.archived++;
      restored[orig.t].push([key, put(rowsR.get(key).r, key, orig.t)]);
    } else res.missing.push(key);
  }
  for (const t of TABLES) {
    if (!restored[t].length) continue;
    const texts = await q(e.db, `select coalesce(jsonb_agg((to_jsonb(x) - 'n')::text order by n), '[]') from jsonb_populate_recordset(null::public.${t}, ${lit(restored[t].map(([, r]) => r))}) with ordinality as x(${(await q(e.db, `select jsonb_agg(column_name order by ordinal_position) from information_schema.columns where table_schema = 'public' and table_name = '${t}'`)).join(", ")}, n)`);
    restored[t].forEach(([key], i) => {
      if (texts[i] === before.get(key).text) res.same++;
      else {
        res.differ.push(key);
        if (process.env.DEBUG === "2" && res.differ.length === 1) console.log(`  differs text\n    before   ${before.get(key).text}\n    restored ${texts[i]}`);
        if (process.env.DEBUG) {
          const x = JSON.parse(texts[i]);
          const y = JSON.parse(before.get(key).text);
          for (const k of new Set([...Object.keys(y), ...Object.keys(x)])) if (JSON.stringify(x[k]) !== JSON.stringify(y[k])) { const a = JSON.stringify(y[k]) ?? ""; const b = JSON.stringify(x[k]) ?? ""; let d = 0; while (a[d] === b[d]) d++; console.log("  differs", key, k, a.length, b.length, d, a.slice(d - 10, d + 30), "->", b.slice(d - 10, d + 30)); }
        }
      }
    });
  }
  // The text each application was sent against: in the catalogue still, or in its file.
  for (const [id, text] of catalogue) {
    if (!before.has(`jobs:${id}`)) continue;
    const orig = JSON.parse(before.get(`jobs:${id}`).text);
    if (!["applied", "interview", "offer", "rejected"].includes(orig.status)) continue;
    res.catalogue++;
    const f = slimF.get(`jobs:${id}`);
    const x = rowsR.get(`jobs:${id}`)?.x;
    const own = f && "description" in f ? f.description : orig.description;
    const kept = (await psql(e.db, `select count(*) from public.posting_texts t where t.url_hash = public.url_fingerprint(${lit(orig.url)}) and t.description = ${lit(text)}`)) === "1";
    if (kept || f?.catalogue_text === text || x?.catalogue_text === text || own === text) res.catalogueSame++;
    else (res.catalogueMissing ??= []).push(`${orig.title} ${orig.status} own:${own === null ? "none" : own === undefined ? "?" : own.length} f:${Boolean(f)} x:${Boolean(x)}`);
  }
  return res;
}

/** No row acted on against a file unless the file was read back, after it was recorded, as the bytes written (or matched to its ledger row when half done). */
function checkedBeforeRemoval(trace, files = new Map()) {
  const bad = [];
  const written = new Map();
  const verified = new Map();
  // Each file's packs still to be read back (since the file was recorded, or read back half done).
  const packsDue = new Map();
  let lastRecordedPath = null;
  const namedPacks = (path) => {
    try {
      return ar.unpack(files.get(path)).header.packs ?? [];
    } catch {
      return [];
    }
  };
  for (const ev of trace) {
    if (ev.op === "put") {
      written.set(ev.path, ev.md5);
      verified.delete(ev.path);
    } else if (ev.op === "archive_record2") {
      lastRecordedPath = ev.body.p_path;
      verified.set(lastRecordedPath, "recorded");
      packsDue.set(lastRecordedPath, new Set(ev.body.p_packs ?? []));
    } else if (ev.op === "get") {
      if (ev.path.startsWith("packs/")) {
        for (const due of packsDue.values()) due.delete(ev.path.slice(6, 70));
        continue;
      }
      if (verified.get(ev.path) === "recorded" && ev.out === written.get(ev.path)) verified.set(ev.path, "checked");
      // A file left half done: read back (runPerson matches it to its ledger row, and its packs, before acting).
      if (!written.has(ev.path)) {
        verified.set(ev.path, "checked");
        packsDue.set(ev.path, new Set(namedPacks(ev.path)));
      }
    } else if (ev.op === "archive_apply") {
      const { p_user, p_kind, p_period, p_part } = ev.body;
      const paths = ["gzip", "br"].map((c) => ar.objectPath(p_user, p_kind, p_period, p_part, c));
      if (!paths.some((p) => verified.get(p) === "checked")) bad.push(`${p_kind} ${p_period} part ${p_part}`);
      else if (paths.some((p) => verified.get(p) === "checked" && packsDue.get(p)?.size)) bad.push(`${p_kind} ${p_period} part ${p_part}: a pack not read back`);
    }
  }
  return bad;
}

// ---------------------------------------------------------------------------
const dbs = [];
const newDb = async (suffix) => {
  const name = `${PREFIX}_${suffix}`;
  dbs.push(name);
  return freshDb(name);
};

CODEC_MIGRATION = (await run([...PG, "-d", TEMPLATE], "select count(*) from pg_proc where proname = 'archive_orphans'")).trim() === "1";
PACKS_MIGRATION = (await run([...PG, "-d", TEMPLATE], "select count(*) from pg_proc where proname = 'archive_pack_secret'")).trim() === "1";
const CODEC = CODEC_MIGRATION ? "br" : "gzip";
console.log(`structure: ${CODEC_MIGRATION ? "with" : "without"} migration 20261129120000, ${PACKS_MIGRATION ? "with" : "without"} 20261129200000; new files ${CODEC}${PACKS_MIGRATION ? ", shared descriptions in packs" : ""}`);

// The uninterrupted run: the end every interrupted one must reach.
const base = env(await newDb("base"));
const before = await snapshot(base.db);
const catalogue = await catalogueOf(base.db);
check("seed: both people have rows of every table", TABLES.every((t) => [...before.values()].some((r) => r.t === t && r.user === A) && [...before.values()].some((r) => r.t === t && r.user === B)));
const bad0 = await weekly(base);
const traceClean = [...base.trace];
const counts = { ...base.counts };
const goal = await endState(base);
check("clean run: nothing failed, nothing left half done", bad0 === 0 && goal.pending === "0" && goal.ledger.every((l) => l[4] === "removed"));
check(`clean run: slim and rows files for both people, ${CODEC}`, PEOPLE.every((u) => goal.ledger.some((l) => l[0] === u && l[1] === "slim") && goal.ledger.some((l) => l[0] === u && l[1] === "rows")) && goal.ledger.every((l) => l[5] === CODEC));
await weekly(base);
check("idempotent: a second run changes nothing", same(await endState(base), goal, "second run"));

// 1. Round trip.
if (want("roundtrip")) {
  const r = await roundTrip(base, before, catalogue);
  check(`round trip: all ${r.rows} rows of both people accounted for (${r.whole} whole, ${r.slim} slimmed, ${r.archived} archived), none missing`, r.missing.length === 0 && r.slim > 0 && r.archived > 0);
  check(`round trip: every row put back is byte for byte the row the database held (to_jsonb text, every column): ${r.same} of ${r.rows}`, r.same === r.rows && r.differ.length === 0);
  if (r.differ.length && process.env.DEBUG) console.log(r.differ.slice(0, 5));
  if (r.catalogueSame !== r.catalogue && process.env.DEBUG) console.log(r.catalogueMissing);
  check(`round trip: each of the ${r.files} files read back by its own person hashes to its ledger row and lies in their own folder`, r.files > 0 && r.filesSame === r.files);
  check(`round trip: every application's catalogue text kept, in the database or its file (${r.catalogueSame} of ${r.catalogue})`, r.catalogue > 0 && r.catalogueSame === r.catalogue);
  check("isolation: no file holds a row of another person", r.foreign === 0);
  if (PACKS_MIGRATION) check(`packs: the round trip went through the packs: ${r.refs} shared descriptions named in ${r.packFiles} of the ${r.files} files, every one put back by its own person`, r.refs > 0 && r.packFiles > 0 && PEOPLE.every((u) => goal.ledger.some((l) => l[0] === u)));
}

// 2. Checksum before any removal.
check(`checksum first: in the clean run every file${PACKS_MIGRATION ? ", and every pack it names," : ""} was read back after recording, as the bytes written, before any row was acted on against it`, checkedBeforeRemoval(traceClean, base.files).length === 0 && traceClean.some((t) => t.op === "archive_apply")
  && (!PACKS_MIGRATION || traceClean.some((t) => t.op === "get" && t.path.startsWith("packs/"))));
if (want("corrupt")) {
  // A file that reads back wrong.
  const e = env(await newDb("corrupt"));
  e.tamper = (p, b) => {
    b[b.length - 9] ^= 0xff;
  };
  const snap = await endState(e);
  const bad = await weekly(e);
  const after = await endState(e);
  check("checksum first: a file that reads back wrong is never recorded, nothing changes", bad > 0 && after.ledger.length === 0 && JSON.stringify(after.rows) === JSON.stringify(snap.rows));
}
if (want("swap")) {
  // Changed in the store after it was recorded, before anything was acted on.
  const e = env(await newDb("swap"));
  let recorded = 0;
  const rpc = e.rpc;
  e.rpc = async (name, body) => {
    const out = await rpc(name, body);
    if (name === "archive_record2" && recorded++ === 0) {
      const b = Buffer.from(e.files.get(body.p_path));
      b[b.length - 9] ^= 0xff; // the same size, other bytes
      e.files.set(body.p_path, b);
    }
    return out;
  };
  const snap = await endState(e);
  const bad = await weekly(e);
  const mid = await endState(e);
  check("checksum first: a file changed after it was recorded stops that person before any row is acted on", bad > 0 && mid.ledger.some((l) => l[4] === "recorded")
    && JSON.stringify(mid.rows.jobs.filter((r) => r.includes(A))) === JSON.stringify(snap.rows.jobs.filter((r) => r.includes(A))));
  e.rpc = rpc;
  await weekly(e);
  check("checksum first: the next run writes it again and finishes as an uninterrupted run", same(await endState(e), goal, "swap"));
}
if (want("halfswap") && CODEC_MIGRATION) {
  // Changed while half done: nothing more is removed against it.
  const e = env(await newDb("halfswap"));
  e.crash = { op: "archive_apply", n: 2, when: "before" };
  await weekly(e);
  const mid = await endState(e);
  const half = await q(e.db, `select to_jsonb(l) from public.archive_ledger l where state = 'removing' order by id limit 1`);
  const b = Buffer.from(e.files.get(half.path));
  b[b.length - 9] ^= 0xff;
  e.files.set(half.path, b);
  const bad = await weekly(e);
  const after = await endState(e);
  check("checksum first: a file left half done that no longer matches its ledger row: nothing more removed against it", bad > 0
    && after.pending === mid.pending && Number(after.pending) > 0 && (await psql(e.db, `select state from public.archive_ledger where id = ${half.id}`)) === "removing");
}

// 3. The database refuses to act without a verified copy.
if (want("refuse")) {
  const e = env(await newDb("refuse"));
  const refused = async (name, body) => {
    try {
      await e.rpc(name, body);
      return "";
    } catch (err) {
      return err.message;
    }
  };
  const pol = await e.rpc("archive_policy");
  const plan = await e.rpc("archive_plan", { p_user: A });
  const st = plan.todo.find((t) => t.kind === "rows");
  check("no copy: acting on a file never recorded is refused", (await refused("archive_apply", { p_user: A, p_kind: st.kind, p_period: st.period, p_part: st.part })) === "no archive recorded for this period");
  const dg = ar.digest2(Object.fromEntries(await Promise.all(TABLES.map(async (t) => [t, await ar.readTable2(e.rpc, A, st.period, st.kind, pol.cut, t)]))));
  const path = ar.objectPath(A, st.kind, st.period, st.part, CODEC);
  check("no copy: recording a file not stored is refused", (await refused("archive_record2", { p_user: A, p_kind: st.kind, p_period: st.period, p_cut: pol.cut, p_digest: dg, p_bytes: 10, p_raw_bytes: 10, p_sha256: "0".repeat(64), p_path: path, ...(CODEC_MIGRATION ? { p_codec: "br" } : {}) })) === "the archive file is not stored");
  const r = await ar.archivePart({ rpc: e.rpc, storage: e.storage, user: A, kind: st.kind, period: st.period, part: st.part, cut: pol.cut, act: false, codec: CODEC });
  await psql(e.db, `update storage.objects set metadata = jsonb_set(metadata, '{size}', '1') where name = ${lit(r.path)}`);
  check("no copy: acting on a file whose stored size is not the size recorded is refused", (await refused("archive_apply", { p_user: A, p_kind: st.kind, p_period: st.period, p_part: st.part })) === "the archive file is not stored");
  await psql(e.db, `delete from storage.objects where name = ${lit(r.path)}`);
  check("no copy: acting on a file no longer stored is refused", (await refused("archive_apply", { p_user: A, p_kind: st.kind, p_period: st.period, p_part: st.part })) === "the archive file is not stored");
  check("no copy: after every refusal, nothing was removed or slimmed", (await psql(e.db, `select count(*) from public.jobs where user_id = '${A}'`)) === "24" && (await psql(e.db, `select count(*) from public.jobs where archive_ref is not null`)) === "0");
}

// 4. Interrupted at every step, then the next week's run.
if (want("interrupt")) {
  const points = [];
  for (const op of ["archive_plan", "archive_rows2", "put", "get", "archive_record2", "archive_apply", ...(PACKS_MIGRATION ? ["archive_pack_lookup", "archive_pack_shared", "archive_pack_record"] : [])]) {
    const n = counts[op] ?? 0;
    const which = FULL || op === "archive_record2" ? [...Array(n).keys()].map((i) => i + 1) : [...new Set([1, 2, Math.ceil(n / 2), n - 1, n].filter((i) => i >= 1 && i <= n))];
    // Every first call on a file (the one that fixes the list and locks the file) and every last.
    if (op === "archive_apply" && !FULL) {
      let prev = "";
      traceClean.filter((t) => t.op === "archive_apply").forEach((t, i, all) => {
        const k = JSON.stringify(t.body);
        if (k !== prev) which.push(i + 1, i);
        prev = k;
        if (i === all.length - 1) which.push(i + 1);
      });
    }
    for (const i of [...new Set(which)].filter((i) => i >= 1 && i <= n).sort((a, b) => a - b)) for (const when of ["before", "after"]) points.push({ op, n: i, when });
  }
  let alike = 0;
  let checked = 0;
  let trips = 0;
  const off = [];
  const batch = 6;
  for (let k = 0; k < points.length; k += batch) {
    await Promise.all(points.slice(k, k + batch).map(async (pt, j) => {
      const e = env(await newDb(`c${k + j}`));
      e.crash = { ...pt };
      await weekly(e);
      const crashed = e.crash === null;
      await weekly(e, { orphans: false });
      const end = await endState(e);
      const ok = crashed && same(end, goal, `${pt.op} #${pt.n} ${pt.when}`);
      if (ok) alike++;
      else off.push(`${pt.op} #${pt.n} ${pt.when}`);
      if (checkedBeforeRemoval(e.trace, e.files).length === 0) checked++;
      if (k + j < 3 || !ok) {
        const r = await roundTrip(e, before, catalogue);
        if (r.missing.length === 0 && r.same === r.rows) trips++;
        else off.push(`${pt.op} #${pt.n} ${pt.when}: round trip`);
      } else trips++;
      await weekly(e);
      if (!same(await endState(e), goal, "third run")) off.push(`${pt.op} #${pt.n} ${pt.when}: a third run changed something`);
      await run([...PG, "-d", "postgres"], `drop database if exists ${e.db}`);
      dbs.splice(dbs.indexOf(e.db), 1);
    }));
  }
  check(`interrupted: stopped before or after each of ${points.length} calls (plan, reading rows, storing, reading back, recording, acting${PACKS_MIGRATION ? "; finding, storing and recording packs" : ""}), the next run ends exactly as an uninterrupted one`, alike === points.length && off.length === 0);
  if (off.length) console.log(`  differs (${off.length}): ${off.slice(0, 12).join("; ")}`);
  check("interrupted: in every interrupted run too, no row was acted on against a file not read back and checked first", checked === points.length);
  check("interrupted: every row put back byte for byte after an interruption", trips === points.length);
}

// A recorded gzip file, then the run stops; the next run writes brotli: the gzip file is a copy of nothing, let go.
if (want("orphans") && CODEC_MIGRATION) {
  const e = env(await newDb("codec"));
  e.crash = { op: "archive_record2", n: 1, when: "after" };
  await weekly(e, { codec: "gzip" });
  await weekly(e, { codec: "br" });
  const end = await endState(e);
  // Packs are not ledger files (they are checked below, with their own records).
  const left = end.objects.filter((n) => !n.startsWith("packs/") && !end.ledger.some((l) => ar.objectPath(l[0], l[1], l[2], l[3], l[5]) === n));
  check("codec change: a file recorded as gzip and never acted on is replaced by its brotli file; the gzip one is left with no ledger row", left.length === 1 && left[0].endsWith(".gz"));
  await psql(e.db, `update storage.objects set created_at = now() - interval '2 days'`);
  // The owner may not remove a file rows were removed against, even by hand.
  const locked = end.objects.find((n) => n.endsWith(".br"));
  let refused = false;
  try {
    await e.storage.remove(locked);
  } catch {
    refused = true;
  }
  check("copies of nothing: the owner cannot remove a file rows were removed against", refused && e.files.has(locked));
  const r = await ar.letGoOrphans({ rpc: e.rpc, storage: e.storage, apply: true, log: quiet });
  const after = await endState(e);
  check("copies of nothing: the file with no ledger row goes; every file a ledger row names stays and still matches it", r.removed === 1 && after.objects.length === end.objects.length - 1
    && (await Promise.all((await q(e.db, `select jsonb_agg(to_jsonb(l)) from public.archive_ledger l`)).map((l) => ar.verifyStored(e.storage, l)))).every((w) => w && w.length === 0));
  // B's files were written in the first (gzip) run, after A's stopped: the same files but for their codec.
  const noCodec = (l) => l.map((x) => x.filter((_, i) => i !== 5));
  check("copies of nothing: and the end is an uninterrupted run's (but for the codec of the files the gzip run wrote)", same(after.rows, goal.rows, "orphans rows") && same(noCodec(after.ledger), noCodec(goal.ledger), "orphans ledger")
    && after.ledger.some((l) => l[5] === "gzip") && after.ledger.filter((l) => l[0] === A).every((l) => l[5] === "br"));
  // A record never acted on for a week: let go, its file then a copy of nothing.
  await psql(e.db, `update public.jobs set call_note = 'late' where user_id = '${A}' and title like 'Role 22 %'`);
  const e2 = env(await newDb("stale"));
  const pol = await e2.rpc("archive_policy");
  const st = (await e2.rpc("archive_plan", { p_user: A })).todo[0];
  await ar.archivePart({ rpc: e2.rpc, storage: e2.storage, user: A, kind: st.kind, period: st.period, part: st.part, cut: pol.cut, act: false, codec: "br" });
  await psql(e2.db, `update public.archive_ledger set created_at = now() - interval '8 days'; update storage.objects set created_at = now() - interval '8 days'`);
  const dry = await ar.letGoOrphans({ rpc: e2.rpc, storage: e2.storage, apply: false, log: quiet });
  const done = await ar.letGoOrphans({ rpc: e2.rpc, storage: e2.storage, apply: true, log: quiet });
  check("copies of nothing: a report changes nothing; a record never acted on for a week goes, then its file", Number(dry.stale_records) === 1 && (await endState(e2)).objects.length === 0
    && done.records_let_go === 1 && done.removed === 1 && (await psql(e2.db, `select count(*) from public.jobs where user_id = '${A}'`)) === "24");
}

// 5. Owner only.
if (want("owner")) {
  const e = env(await newDb("member"), { as: A });
  const snap = await endState(e);
  const refusals = [];
  for (const [name, body] of [["archive_policy", {}], ["archive_plan", { p_user: A }], ["archive_rows2", { p_user: A, p_period: "2026-01", p_kind: "rows", p_cut: {}, p_table: "jobs" }],
    ["archive_record2", { p_user: A, p_kind: "rows", p_period: "2026-01", p_cut: {}, p_digest: {}, p_bytes: 1, p_raw_bytes: 1, p_sha256: "0".repeat(64), p_path: "x", ...(CODEC_MIGRATION ? { p_codec: "br" } : {}) }],
    ["archive_apply", { p_user: A, p_kind: "rows", p_period: "2026-01", p_part: 1 }], ["posting_texts_gc", { p_dry: false }],
    ...(CODEC_MIGRATION ? [["archive_orphans", { p_dry: false }], ["storage_usage", {}]] : []),
    ...(PACKS_MIGRATION ? [["archive_pack_secret", {}], ["archive_pack_lookup", { p_entries: [A] }], ["archive_pack_shared", { p_user: A, p_urls: ["https://jobs.example.test/a/1"] }],
      ["archive_pack_record", { p_sha256: "0".repeat(64), p_bytes: 1, p_raw_bytes: 1, p_entries: [A] }], ["archive_pack_orphans", { p_dry: false }]] : [])]) {
    try {
      await e.rpc(name, body);
      refusals.push(`${name}: ran`);
    } catch (err) {
      if (err.message !== "owner only") refusals.push(`${name}: ${err.message}`);
    }
  }
  check("owner only: a person is refused every step, each by the owner check", refusals.length === 0);
  let wrote = false;
  try {
    await e.storage.put(`${A}/2026-01.jsonl.${CODEC === "br" ? "br" : "gz"}`, Buffer.from("x"));
    wrote = true;
  } catch {
    wrote = false;
  }
  check("owner only: a person cannot store a file in the archive bucket, even in their own folder", !wrote && (await psql(e.db, `select count(*) from storage.objects`)) === "0");
  const bad = await weekly(e);
  check("owner only: a person's run changes nothing", bad > 0 && JSON.stringify(await endState(e)) === JSON.stringify(snap));
}

// 6. Each person apart, read as each person.
if (want("apart")) {
  // Packs (migration 20261129200000) are every member's to read, and are checked in section 8; here, persons' files.
  const isPack = (n) => /^packs\/[0-9a-f]{64}\.jsonl\.br$/.test(n);
  const seenA = await q(base.db, `select coalesce(jsonb_agg(name), '[]') from storage.objects where bucket_id = 'archive'`, A);
  const seenB = await q(base.db, `select coalesce(jsonb_agg(name), '[]') from storage.objects where bucket_id = 'archive'`, B);
  const mineA = seenA.filter((n) => !isPack(n));
  const mineB = seenB.filter((n) => !isPack(n));
  const all = goal.objects.filter((n) => !isPack(n));
  const packsSeen = (s) => JSON.stringify(s.filter(isPack).sort()) === JSON.stringify(goal.objects.filter(isPack).sort());
  check(`apart: each person sees only their own files${PACKS_MIGRATION ? " (and the packs)" : ""}, every file is in its person's folder`, mineA.length + mineB.length === all.length && mineA.every((n) => n.startsWith(`${A}/`)) && mineB.every((n) => n.startsWith(`${B}/`))
    && (PACKS_MIGRATION ? packsSeen(seenA) && packsSeen(seenB) : seenA.length === mineA.length && seenB.length === mineB.length));
  check("apart: each person reads only their own ledger rows and stubs", (await psql(base.db, `select count(*) from public.archive_ledger where user_id <> '${A}'`, A)) === "0"
    && (await psql(base.db, `select count(*) from public.archive_stubs where user_id <> '${B}'`, B)) === "0" && (await psql(base.db, `select count(*) from public.archive_ledger`, B)) !== "0");
  check("apart: B's posting at A's archived address keeps its row and its shared description", (await psql(base.db, `select count(*) from public.jobs j join public.posting_texts t on t.url_hash = public.url_fingerprint(j.url) where j.id = md5('b-holds-a1')::uuid and t.description like 'Posting text 1 %'`)) === "1");
  let leaked = false;
  try {
    const ledgerA = await q(base.db, `select coalesce(jsonb_agg(to_jsonb(l)), '[]') from public.archive_ledger l`, A);
    await ar.retrieveAll({ ledger: ledgerA, storage: { get: async (p) => (p.startsWith(`${B}/`) ? base.storage.get(p) : Promise.reject(new Error("403"))) }, out: fs.mkdtempSync(nodePath.join(os.tmpdir(), "safeguards-")), log: quiet });
    leaked = true;
  } catch {
    leaked = false;
  }
  check("apart: one person's ledger rows name only their own folder (reading them from another's fails)", !leaked);
}

// 8. Shared description packs.
if (want("packs") && PACKS_MIGRATION) {
  const packNames = goal.objects.filter((n) => n.startsWith("packs/"));
  const entryCount = Number(await psql(base.db, `select count(*) from public.archive_pack_entries`));
  const packOk = packNames.every((n) => {
    try {
      return ar.readPack(base.files.get(n), n.slice(6, 70)).entries.size > 0;
    } catch {
      return false;
    }
  });
  check(`packs: shared descriptions kept once: ${entryCount} entries in ${packNames.length} packs, each recorded at its stored size and hashing to its name`, packNames.length > 0 && entryCount > 0 && packOk
    && (await psql(base.db, `select count(*) from public.archive_packs p join storage.objects o on o.bucket_id = 'archive' and o.name = p.path and (o.metadata ->> 'size')::bigint = p.bytes`)) === String(packNames.length));
  check("packs: no pack holds a description, or any of the made-up text, in the clear", packNames.every((n) => !/Posting text|Resume line|ünïcødé|Role /.test(ar.decompress(base.files.get(n)).toString("utf8"))));
  const allEntries = packNames.flatMap((n) => [...ar.readPack(base.files.get(n)).entries]);
  // What each person's own files name: entry -> key.
  const refsOf = async (who) => {
    const out = new Map();
    for (const l of await q(base.db, `select coalesce(jsonb_agg(to_jsonb(l)), '[]') from public.archive_ledger l`, who)) {
      for (const t of TABLES) for (const en of ar.unpack(await personStore(base, who).get(l.path)).tables[t]) for (const ref of Object.values(en.p ?? {})) out.set(ref.e, ref.k);
    }
    return out;
  };
  const opens = (keys) => {
    let pairs = 0;
    let wrong = 0;
    for (const [e, sealed] of allEntries) {
      for (const [mine, k] of keys) {
        let ok = false;
        try {
          ar.openEntry(sealed, Buffer.from(k, "base64url"), e);
          ok = true;
        } catch {
          ok = false;
        }
        if (ok && mine === e) pairs++;
        else if (ok) wrong++;
      }
    }
    return { pairs, wrong };
  };
  const seen = {};
  for (const who of [A, B, C]) seen[who] = await q(base.db, `select coalesce(jsonb_agg(name order by name), '[]') from storage.objects where bucket_id = 'archive'`, who);
  check("packs: every approved member reads every pack (C too, with no archive of their own), and no other person's folder", [A, B, C].every((who) => packNames.every((n) => seen[who].includes(n))
    && seen[who].every((n) => n.startsWith("packs/") || n.startsWith(`${who}/`)) && seen[who].length === packNames.length + goal.objects.filter((n) => n.startsWith(`${who}/`)).length));
  const rA = await refsOf(A);
  const rB = await refsOf(B);
  const oA = opens(rA);
  const oB = opens(rB);
  // B's own rows held all three texts (two of them A's too); A's held two: B's second posting's text is one A cannot open.
  check(`packs: a person's keys open exactly the entries their own files name and no other (A ${oA.pairs} of ${allEntries.length}, B ${oB.pairs} of ${allEntries.length}); C, with no files, holds no key`,
    oA.pairs === rA.size && oB.pairs === rB.size && oA.wrong === 0 && oB.wrong === 0 && rA.size > 0 && rB.size > 0 && Math.min(rA.size, rB.size) < allEntries.length
    && (await q(base.db, `select coalesce(jsonb_agg(1), '[]') from public.archive_ledger`, C)).length === 0);
  const deniedTables = [];
  for (const tb of ["archive_packs", "archive_pack_entries", "archive_pack_secret"]) {
    try {
      await psql(base.db, `select count(*) from public.${tb}`, A);
      deniedTables.push(`${tb}: read`);
    } catch {
      /* refused, as it must be */
    }
  }
  check("packs: a member cannot read the packs' records, their entries or the secret", deniedTables.length === 0);
  let lockRefused = 0;
  try {
    await base.storage.remove(packNames[0]);
  } catch {
    lockRefused++;
  }
  try {
    await base.storage.put(packNames[0], Buffer.from("x"));
  } catch {
    lockRefused++;
  }
  check("packs: a recorded pack cannot be removed or replaced, not even by the owner", lockRefused === 2 && base.files.has(packNames[0]) && ar.readPack(base.files.get(packNames[0]), packNames[0].slice(6, 70)).entries.size > 0);
  // Retrieval with a pack gone or altered fails loudly; it never hands back a file short of a text.
  const broken = (kind) => ({ get: async (p) => {
    const b = await personStore(base, B).get(p);
    if (!p.startsWith("packs/")) return b;
    if (kind === "gone") throw new Error("404");
    const x = Buffer.from(b);
    x[x.length - 9] ^= 0xff;
    return x;
  } });
  const ledgerB = await q(base.db, `select coalesce(jsonb_agg(to_jsonb(l) order by l.id), '[]') from public.archive_ledger l`, B);
  let loud = 0;
  for (const kind of ["gone", "altered"]) {
    try {
      await ar.retrieveAll({ ledger: ledgerB, storage: broken(kind), out: fs.mkdtempSync(nodePath.join(os.tmpdir(), "safeguards-")), log: quiet });
    } catch {
      loud++;
    }
  }
  check("packs: a person's retrieval with a pack gone or altered stops with an error, never short of a text", loud === 2);

  // The database refuses a file naming a pack not recorded, and acting on a file whose pack is gone.
  {
    const e = env(await newDb("packrefuse"));
    const packs = await ar.loadPacks(e.rpc, { ARCHIVE_PACKS: "1" });
    const pol = await e.rpc("archive_policy");
    const st = (await e.rpc("archive_plan", { p_user: A })).todo.find((t) => t.kind === "slim");
    const r = await ar.archivePart({ rpc: e.rpc, storage: e.storage, user: A, kind: st.kind, period: st.period, part: st.part, cut: pol.cut, act: false, codec: "br", packs });
    const named = ar.unpack(e.files.get(r.path)).header.packs ?? [];
    const refused = async (name, body) => {
      try {
        await e.rpc(name, body);
        return "";
      } catch (err) {
        return err.message;
      }
    };
    const dg = ar.digest2(Object.fromEntries(await Promise.all(TABLES.map(async (t) => [t, await ar.readTable2(e.rpc, A, st.period, st.kind, pol.cut, t)]))));
    const rec = (packsNamed) => refused("archive_record2", { p_user: A, p_kind: st.kind, p_period: st.period, p_cut: pol.cut, p_digest: dg, p_bytes: r.bytes, p_raw_bytes: r.rawBytes, p_sha256: "0".repeat(64), p_path: r.path, p_codec: "br", p_packs: packsNamed });
    const notRecorded = await rec(["f".repeat(64)]);
    await psql(e.db, `delete from storage.objects where bucket_id = 'archive' and name = ${lit(ar.packPath(named[0]))}`);
    const notStoredRecord = await rec(named);
    const notStoredAct = await refused("archive_apply", { p_user: A, p_kind: st.kind, p_period: st.period, p_part: st.part });
    check("packs: no copy: a file naming a pack not recorded, or not stored, is not recorded; acting on a file whose pack is gone is refused; nothing slimmed", named.length > 0
      && notRecorded === "a pack the file needs is not recorded" && notStoredRecord === "a pack the file needs is not stored" && notStoredAct === "a pack the file needs is not stored"
      && (await psql(e.db, `select count(*) from public.jobs where archive_ref is not null`)) === "0" && (await psql(e.db, `select count(*) from public.archive_pending`)) === "0"
      && (await psql(e.db, `select state from public.archive_ledger where path = ${lit(r.path)}`)) === "recorded");
  }
  // A pack that reads back wrong when stored, or is altered after it was recorded: nothing is acted on.
  for (const when of ["stored", "recorded"]) {
    const e = env(await newDb(`pack${when}`));
    const snap = await endState(e);
    if (when === "stored") {
      e.tamper = (p, b) => {
        if (p.startsWith("packs/")) b[b.length - 9] ^= 0xff;
      };
    } else {
      const rpc = e.rpc;
      e.rpc = async (name, body) => {
        const out = await rpc(name, body);
        if (name === "archive_pack_record") {
          const path = ar.packPath(body.p_sha256);
          const b = Buffer.from(e.files.get(path));
          b[b.length - 9] ^= 0xff;
          e.files.set(path, b);
        }
        return out;
      };
    }
    const bad = await weekly(e);
    const after = await endState(e);
    check(`packs: checksum first: a pack ${when === "stored" ? "that reads back wrong" : "altered after it was recorded"} stops each person whose file would name it, before any file naming it is recorded or any row acted on`,
      bad > 0 && JSON.stringify(after.rows) === JSON.stringify(snap.rows) && (await psql(e.db, `select count(*) from public.archive_ledger where packs is not null`)) === "0");
  }
  // Packs of nothing let go: stored never recorded, and recorded but named by no file for a week; packs a file names stay.
  {
    const e = env(await newDb("packorphans"));
    const packs = await ar.loadPacks(e.rpc, { ARCHIVE_PACKS: "1" });
    await weekly(e);
    const kept = (await endState(e)).objects.filter((n) => n.startsWith("packs/"));
    const fake = (text) => {
      const k = ar.packKeys(packs.secret, text);
      return { k, w: ar.pack(ar.packLines(new Map([[k.entry, ar.sealEntry(text, k.key, k.entry)]])), "br") };
    };
    const unrec = fake("a text no file names, stored and never recorded ".repeat(40));
    const unref = fake("a text no file names, recorded and never named ".repeat(40));
    await e.storage.put(ar.packPath(unrec.w.sha256), unrec.w.gz);
    await e.storage.put(ar.packPath(unref.w.sha256), unref.w.gz);
    await e.rpc("archive_pack_record", { p_sha256: unref.w.sha256, p_bytes: unref.w.bytes, p_raw_bytes: unref.w.rawBytes, p_entries: [unref.k.entry] });
    const young = await ar.letGoOrphans({ rpc: e.rpc, storage: e.storage, apply: true, log: quiet, packs });
    await psql(e.db, `update storage.objects set created_at = now() - interval '8 days'; update public.archive_packs set created_at = now() - interval '8 days'`);
    const dry = await ar.letGoOrphans({ rpc: e.rpc, storage: e.storage, apply: false, log: quiet, packs });
    const done = await ar.letGoOrphans({ rpc: e.rpc, storage: e.storage, apply: true, log: quiet, packs });
    const left = (await endState(e)).objects.filter((n) => n.startsWith("packs/"));
    check("packs: packs of nothing: none let go while young; then a pack never recorded and a pack no file names go, with their entries; every pack a file names stays",
      young.packs.removed === 0 && Number(dry.packs.files) === 1 && Number(dry.packs.unreferenced) === 1 && done.packs.removed === 2 && done.packs.records_let_go === 1
      && JSON.stringify(left) === JSON.stringify(kept) && kept.length > 0
      && (await psql(e.db, `select count(*) from public.archive_pack_entries where entry = ${lit(unref.k.entry)}::uuid`)) === "0");
  }
}

for (const d of [...dbs, SEEDED]) await run([...PG, "-d", "postgres"], `drop database if exists ${d}`);
console.log(failed ? `safeguards: ${failed} failed` : "safeguards: all checks passed");
process.exit(failed ? 1 : 0);
