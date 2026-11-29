// Job board postings end to end, with nothing real (docs/BOARDS.md): the
// production structure with the board_routes migration, two synthetic
// people, the real database API behind the stand-in sign-in, the mock
// employer, and the real engine — the routing pass (forusers.mjs
// boardpass.mjs), then one applier round (forusers.mjs apply.mjs).
//
// Person 1's made-up board postings:
//   9101  LinkedIn, its "apply on company site" redirect carrying the mock
//         employer's form            -> direct; applied at the employer, once
//   9102  Indeed, nothing but the board's own page
//                                     -> the apply-yourself list, its record
//   9103  ZipRecruiter, the same role the employer's own feed gave us
//                                     -> set aside as the same role
//   9104  Monster, not queued yet     -> left as it is
//   9105  Indeed, queued after the pass (the applier meets it first)
//                                     -> the applier hands it off unopened
// Person 2: one Indeed posting queued -> their own list, never person 1's.
//
//   PGHOST=... PGPORT=... POSTGREST_BIN=... node loadtest/e2e/boards.mjs
//
// Prints one JSON line; exits 1 on any failure.
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { ROOT, PORTAL, psql, stack, roundEnv, round, portalGet, stopAll } from "./stack.mjs";

const uid = (i) => `00000000-0000-4000-8000-${String(i + 1).padStart(12, "0")}`;
const q = (s) => `'${String(s).replace(/'/g, "''")}'`;
const job = (who, n, url, applyUrl, ats, status, extra = {}) =>
  `insert into public.jobs (user_id, url, apply_url, title, company, location, remote, description, source, ats, score, status, posted_at, found_at)
   values (${q(uid(who))}, ${q(url)}, ${applyUrl ? q(applyUrl) : "null"}, ${q(extra.title ?? "Store Associate")}, ${q(extra.company ?? `Board Employer ${n}`)}, 'Remote', true,
   'Made-up posting found on a job board.', ${q(ats)}, ${q(ats)}, 9, ${q(status)}, now() - interval '1 day', now() - interval '${extra.age ?? "1 hour"}');`;

const migration = fs.readFileSync(path.join(ROOT, "supabase/migrations/20261130110000_board_routes.sql"), "utf8");
const carried = `https://www.linkedin.com/jobs/view/externalApply/9101?url=${encodeURIComponent(`${PORTAL}/apply/9101`)}&urlHash=x`;
const seeded = [
  migration,
  job(0, 9101, carried, carried, "linkedin", "queued"),
  job(0, 9102, "https://www.indeed.com/viewjob?jk=e2e0000009102", "https://www.indeed.com/viewjob?jk=e2e0000009102", "indeed", "queued"),
  // The seed gives person 1 "Store Associate" at "Synthetic Employer 0", Remote, from the employer's own portal.
  job(0, 9103, "https://www.ziprecruiter.com/jobs/synthetic-employer-0/e2e9103", null, "ziprecruiter", "queued", { company: "Synthetic Employer 0" }),
  job(0, 9104, "https://www.monster.com/job-openings/e2e-9104", null, "monster", "new"),
  job(1, 9201, "https://www.indeed.com/viewjob?jk=e2e0000009201", null, "indeed", "queued"),
].join("\n");

const fail = [];
const out = {};
await stack(2, 2, { extraSql: seeded });
const env = roundEnv({ APPLY: "true" });
const pass = spawnSync(process.execPath, [path.join(ROOT, "forusers.mjs"), "boardpass.mjs"], { cwd: ROOT, env, encoding: "utf8" });
out.passExit = pass.status;
if (pass.status !== 0) fail.push(`the pass exited ${pass.status}`);
const row = (sql) => psql(sql);
const state = (needle) => row(`select status || '/' || coalesce(help_reason, '-') || '/' || coalesce(ats, 'none') from public.jobs where url like ${q(`%${needle}%`)}`);
out.afterPass = { 9101: state("9101"), 9102: state("9102"), 9103: state("9103"), 9104: state("9104"), 9201: state("9201") };
if (!/^queued\/-\/none$/.test(out.afterPass[9101])) fail.push(`9101 after the pass: ${out.afterPass[9101]}`);
if (row(`select apply_url from public.jobs where url like '%9101%'`) !== `${PORTAL}/apply/9101`) fail.push("9101's employer address was not put first");
if (out.afterPass[9102] !== "needs_help/apply_yourself/indeed") fail.push(`9102 after the pass: ${out.afterPass[9102]}`);
if (!/^skipped\//.test(out.afterPass[9103])) fail.push(`9103 after the pass: ${out.afterPass[9103]}`);
if (out.afterPass[9104] !== "new/-/monster") fail.push(`9104 after the pass: ${out.afterPass[9104]}`);
if (out.afterPass[9201] !== "needs_help/apply_yourself/indeed") fail.push(`9201 after the pass: ${out.afterPass[9201]}`);
out.routes = row(`select string_agg(board || ':' || route || ':' || coalesce(via, '-'), ',' order by board, route) from public.board_routes`);
const record = JSON.parse(row(`select handoff::text from public.board_routes r join public.jobs j on j.id = r.job_id where j.url like '%9102%'`) || "{}");
out.handoffReady = (record.ready ?? []).map((r) => r.question);
if (!out.handoffReady.includes("Full name") || !out.handoffReady.includes("Email")) fail.push("the hand-off record lacks the person's own details");
if (record.open_url !== "https://www.indeed.com/viewjob?jk=e2e0000009102") fail.push("the hand-off does not open the posting");
if (row(`select count(*) from public.board_routes where user_id = ${q(uid(1))}`) !== "1") fail.push("person 2's route is not theirs alone");
if (row(`select count(*) from public.board_routes r join public.jobs j on j.id = r.job_id where r.user_id <> j.user_id`) !== "0") fail.push("a route sits under another person");

// Queued after the pass: the applier meets it first.
psql(job(0, 9105, "https://www.indeed.com/viewjob?jk=e2e0000009105", null, "indeed", "queued").replace(/\n\s*/g, " "));
const r = await round();
out.roundExit = r.code;
const got = await portalGet("/_stats");
out.sentAt9101 = got.filter((s) => String(s.posting) === "9101").length;
if (out.sentAt9101 !== 1) fail.push(`the employer's form for 9101 was sent ${out.sentAt9101} time(s)`);
out.afterRound = { 9101: state("9101"), 9105: state("9105") };
if (!/^applied\//.test(out.afterRound[9101])) fail.push(`9101 after the round: ${out.afterRound[9101]}`);
if (out.afterRound[9105] !== "needs_help/apply_yourself/indeed") fail.push(`9105 after the round: ${out.afterRound[9105]}`);
out.reason9105 = row(`select reason from public.board_routes r join public.jobs j on j.id = r.job_id where j.url like '%9105%'`);
if (!/not opened/.test(out.reason9105)) fail.push(`9105 was not handed off before its page was opened: ${out.reason9105}`);

const rep = spawnSync(process.execPath, [path.join(ROOT, "forusers.mjs"), "boardreport.mjs"], { cwd: ROOT, env, encoding: "utf8" });
out.report = rep.stdout.split("\n").filter((l) => /^\s+(linkedin|indeed|ziprecruiter|monster):/.test(l)).map((l) => l.trim());
if (rep.status !== 0) fail.push(`the reporter exited ${rep.status}`);
await stopAll();
out.failures = fail;
console.log(JSON.stringify(out));
process.exit(fail.length ? 1 : 0);
