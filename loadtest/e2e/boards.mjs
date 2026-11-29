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
//   9106  Glassdoor, nothing but the board's own page
//                                     -> the apply-yourself list, its record
//   9107  Indeed, not queued yet, a redirect that names the mock employer's
//         form under a name only the wider reading takes ("joburl")
//                                     -> left as it is by the pass as it runs
//                                        today; direct with BOARD_WIDER on;
//                                        applied at the employer, once
//   9108  LinkedIn, not queued yet, the role the employer's own feed gave us
//         under another dress ("Store Assoc. (Remote)" at "Synthetic
//         Employer 1, Inc.")       -> left today; set aside as the same role
//                                        with BOARD_WIDER on
// Person 2: one Indeed posting queued -> their own list, never person 1's.
// Then person 1 says they applied to 9102 themselves, as the panel records
// it, and the report says so, per board; and no board sign-in can be stored.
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

// The routes' table, the removal and refusal of board sign-ins, and the wider ways with the record of a board's own search.
const migration = ["20261130110000_board_routes.sql", "20261130200000_board_credentials_removed.sql", "20261130200500_board_routes_wider.sql"]
  .map((f) => fs.readFileSync(path.join(ROOT, "supabase/migrations", f), "utf8")).join("\n");
const wideOnly = `https://www.indeed.com/applystart?jk=e2e0000009107&joburl=${encodeURIComponent(`${PORTAL}/apply/9107`)}`;
const carried = `https://www.linkedin.com/jobs/view/externalApply/9101?url=${encodeURIComponent(`${PORTAL}/apply/9101`)}&urlHash=x`;
const seeded = [
  migration,
  job(0, 9101, carried, carried, "linkedin", "queued"),
  job(0, 9102, "https://www.indeed.com/viewjob?jk=e2e0000009102", "https://www.indeed.com/viewjob?jk=e2e0000009102", "indeed", "queued"),
  // The seed gives person 1 "Store Associate" at "Synthetic Employer 0", Remote, from the employer's own portal.
  job(0, 9103, "https://www.ziprecruiter.com/jobs/synthetic-employer-0/e2e9103", null, "ziprecruiter", "queued", { company: "Synthetic Employer 0" }),
  job(0, 9104, "https://www.monster.com/job-openings/e2e-9104", null, "monster", "new"),
  job(0, 9106, "https://www.glassdoor.com/job-listing/e2e-9106-JV.htm?jl=9106", null, "glassdoor", "queued"),
  job(0, 9107, wideOnly, wideOnly, "indeed", "new"),
  // The seed gives person 1 a second "Store Associate", at "Synthetic Employer 1", Remote.
  job(0, 9108, "https://www.linkedin.com/jobs/view/e2e9108/", null, "linkedin", "new", { company: "Synthetic Employer 1, Inc.", title: "Store Assoc. (Remote)" }),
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
out.afterPass = { 9101: state("9101"), 9102: state("9102"), 9103: state("9103"), 9104: state("9104"), 9106: state("9106"), 9107: state("9107"), 9108: state("9108"), 9201: state("9201") };
out.passSaid = pass.stdout.split("\n").filter((l) => /wider reading|own list at its hiring system/.test(l)).map((l) => l.trim());
if (out.afterPass[9106] !== "needs_help/apply_yourself/glassdoor") fail.push(`9106 after the pass: ${out.afterPass[9106]}`);
if (row(`select board || ':' || route from public.board_routes r join public.jobs j on j.id = r.job_id where j.url like '%9106%'`) !== "glassdoor:handoff") fail.push("9106 has no hand-off record of its own board");
// The wider reading is off: counted, and nothing changed by it.
if (out.afterPass[9107] !== "new/-/indeed" || row(`select apply_url from public.jobs where url like '%9107%'`) !== wideOnly) fail.push(`9107 was changed with the wider reading off: ${out.afterPass[9107]}`);
if (out.afterPass[9108] !== "new/-/linkedin") fail.push(`9108 was changed with the wider reading off: ${out.afterPass[9108]}`);
if (!out.passSaid.some((l) => /the wider reading \(off: counted only, nothing changed by it\): 2 more would reach/.test(l))) fail.push(`the pass did not count what the wider reading would find: ${JSON.stringify(out.passSaid)}`);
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

// The wider reading switched on (BOARD_WIDER, as the repository variable sets it): a second pass.
const pass2 = spawnSync(process.execPath, [path.join(ROOT, "forusers.mjs"), "boardpass.mjs"], { cwd: ROOT, env: { ...env, BOARD_WIDER: "on" }, encoding: "utf8" });
out.pass2Exit = pass2.status;
if (pass2.status !== 0) fail.push(`the second pass exited ${pass2.status}`);
out.afterWider = { 9104: state("9104"), 9107: state("9107"), 9108: state("9108") };
if (out.afterWider[9107] !== "new/-/none" || row(`select apply_url from public.jobs where url like '%9107%'`) !== `${PORTAL}/apply/9107`) fail.push(`9107 with the wider reading on: ${out.afterWider[9107]}`);
if (!/^skipped\//.test(out.afterWider[9108])) fail.push(`9108 with the wider reading on: ${out.afterWider[9108]}`);
if (out.afterWider[9104] !== "new/-/monster") fail.push(`9104 with the wider reading on: ${out.afterWider[9104]}`);
out.widerRoutes = row(`select string_agg(r.via, ',' order by r.via) from public.board_routes r join public.jobs j on j.id = r.job_id where j.url like '%9107%' or j.url like '%9108%'`);
if (out.widerRoutes !== "employer_posting_near,redirect_param") fail.push(`the wider routes kept: ${out.widerRoutes}`);
// 9104's employer is nobody's on file: handed to the resolver, the person's own row.
out.toResolver = row(`select count(*) from public.company_candidates where note like 'board:%' and user_id = ${q(uid(0))}`) + "/" + row(`select count(*) from public.company_candidates where note like 'board:%' and user_id <> ${q(uid(0))}`);
if (!/^[1-9]\d*\/0$/.test(out.toResolver)) fail.push(`employers handed to the resolver (person 1 / anybody else): ${out.toResolver}`);
// 9107 is rated and queued, as scoring would.
psql(`update public.jobs set status = 'queued' where url like '%9107%'`);

// Queued after the pass: the applier meets it first.
psql(job(0, 9105, "https://www.indeed.com/viewjob?jk=e2e0000009105", null, "indeed", "queued").replace(/\n\s*/g, " "));
const r = await round();
out.roundExit = r.code;
const got = await portalGet("/_stats");
out.sentAt9101 = got.filter((s) => String(s.posting) === "9101").length;
if (out.sentAt9101 !== 1) fail.push(`the employer's form for 9101 was sent ${out.sentAt9101} time(s)`);
out.sentAt9107 = got.filter((s) => String(s.posting) === "9107").length;
if (out.sentAt9107 !== 1) fail.push(`the employer's form for 9107 was sent ${out.sentAt9107} time(s)`);
out.afterRound = { 9101: state("9101"), 9105: state("9105"), 9107: state("9107") };
if (!/^applied\//.test(out.afterRound[9101])) fail.push(`9101 after the round: ${out.afterRound[9101]}`);
if (!/^applied\//.test(out.afterRound[9107])) fail.push(`9107 after the round: ${out.afterRound[9107]}`);
if (out.afterRound[9105] !== "needs_help/apply_yourself/indeed") fail.push(`9105 after the round: ${out.afterRound[9105]}`);
out.reason9105 = row(`select reason from public.board_routes r join public.jobs j on j.id = r.job_id where j.url like '%9105%'`);
if (!/not opened/.test(out.reason9105)) fail.push(`9105 was not handed off before its page was opened: ${out.reason9105}`);

// Person 1 opens 9102 from their list and says they applied there themselves, as the panel records both.
psql(`update public.board_routes r set opened_at = now() from public.jobs j where j.id = r.job_id and j.url like '%9102%'`);
psql(`update public.jobs set status = 'applied', applied_at = now(), confirm_state = 'pending', help_reason = null, last_error = 'Applied by the person in their own browser.' where url like '%9102%'`);

// No board sign-in can be stored, by anybody, from now on; an employer's portal still can.
const tryAccount = (host) => spawnSync("psql", ["-U", "postgres", "-d", process.env.E2E_DB || "apn_e2e", "-qtA", "-v", "ON_ERROR_STOP=1", "-c", `insert into public.site_accounts (user_id, host, email, password) values (${q(uid(0))}, ${q(host)}, 'person1@example.test', 'made-up')`], { encoding: "utf8" });
out.signInsRefused = ["linkedin.com", "secure.indeed.com", "www.ziprecruiter.com", "monster.com", "glassdoor.com"].filter((h) => { const r = tryAccount(h); return r.status !== 0 && /site_accounts_not_a_job_board/.test(r.stderr); }).length;
if (out.signInsRefused !== 5) fail.push(`board sign-ins refused: ${out.signInsRefused} of 5`);
if (tryAccount("careers.example.test").status !== 0) fail.push("an employer's portal sign-in was refused");

const rep = spawnSync(process.execPath, [path.join(ROOT, "forusers.mjs"), "boardreport.mjs"], { cwd: ROOT, env, encoding: "utf8" });
out.report = rep.stdout.split("\n").filter((l) => /^\s+(linkedin|indeed|ziprecruiter|monster|glassdoor):/.test(l)).map((l) => l.trim());
out.reportApart = rep.stdout.split("\n").filter((l) => /^(submission on a job board's own page|integration that works|integrations on the other boards|job board sign-ins still stored)/.test(l)).map((l) => l.trim().slice(0, 150));
if (rep.status !== 0) fail.push(`the reporter exited ${rep.status}`);
// Person 1's Indeed line: 9102 (handed off, opened, applied by the person), 9105 (handed off), 9107 (direct by its redirect, applied at the employer).
const indeed1 = out.report.find((l) => /^indeed: found 3;/.test(l)) ?? "";
if (!/employer's own application reached 1 \{"redirect_param":1\}, applied that way 1 \(and 0 by the person themselves, at the employer\); handed to the person 2 \(opened by the person 1, applied by the person 1, /.test(indeed1)) fail.push(`person 1's Indeed line: ${indeed1}`);
if (!out.report.some((l) => /^glassdoor: found 1; .*handed to the person 1 /.test(l))) fail.push("the report has no Glassdoor line with its hand-off");
// Person 1's LinkedIn line: 9101 (direct by its redirect, applied at the employer), 9108 (the same role as the employer's own posting, which was applied to).
const linkedin1 = out.report.find((l) => /^linkedin: found 2;/.test(l)) ?? "";
if (!/employer's own application reached 2 \{[^}]*\}, applied that way 2 /.test(linkedin1) || !/"redirect_param":1/.test(linkedin1) || !/"employer_posting_near":1/.test(linkedin1)) fail.push(`person 1's LinkedIn line: ${linkedin1}`);
if (out.reportApart.filter((l) => /^submission on a job board's own page: unsupported on every board/.test(l)).length !== 2) fail.push("the report does not say, for each person, that submission on a board is unsupported");
if (out.reportApart.filter((l) => /^integration that works, ziprecruiter: its own read-only search/.test(l)).length !== 2) fail.push("the report does not set the one working integration apart");
if (!out.reportApart.some((l) => /^job board sign-ins still stored: 0;/.test(l))) fail.push("the report does not count the board sign-ins stored");
await stopAll();
out.failures = fail;
console.log(JSON.stringify(out));
process.exit(fail.length ? 1 : 0);
