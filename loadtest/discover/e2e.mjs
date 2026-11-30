// discover.mjs's whole run, end to end, against the production structure:
// a fresh database made from a template that holds every migration, the
// real database API (PostgREST) behind the stand-in sign-in
// (loadtest/e2e/gateway.mjs), and the second synthetic web
// (world.mjs PAGES2) served on this machine. Two synthetic people; the
// engine is started exactly as the workflow starts it
// (node forusers.mjs discover.mjs). Nothing real anywhere, nothing leaves
// the machine.
//
// What it shows: the run reads only the rows it needs, records its counts
// under each person's own name, asks each site once for both people, keeps
// to the gate (as shipped a kind saves only once it passes, so the first two
// rounds report; with the synthetic sites' own
// switch, a kind saves only after two sound report rounds with something
// eligible; the off switch wins), saves only what is additional, and the
// reporters read it all back.
//
//   PGHOST=… PGPORT=… PGUSER=postgres POSTGREST_BIN=…/postgrest node loadtest/discover/e2e.mjs [template database]
//
// The template: `create database <name> template cmp_tpl2`, then every
// file in supabase/migrations from 20261129110000 on, in order.
import http from "node:http";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawn, spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { PAGES2, SITES2, FEEDS2, fakeFetch } from "./world.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, "../..");
const TEMPLATE = process.argv[2] || "v3d_x";
const DB = process.env.DISCOVER_E2E_DB || "v3d_e2e";
const SECRET = "e2e-only-secret-not-a-real-one-0123456789abcdef";
const PORTS = { rest: Number(process.env.E2E_PGRST_PORT || 3411), gate: Number(process.env.E2E_GATEWAY_PORT || 54411), sites: Number(process.env.E2E_PORTAL_PORT || 4411) };
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), "discover-e2e-"));
const OWNER = "00000000-0000-4000-8000-000000000001";
const MEMBER = "00000000-0000-4000-8000-000000000002";

const sh = (cmd, args, opts = {}) => {
  const r = spawnSync(cmd, args, { encoding: "utf8", env: process.env, maxBuffer: 64 * 1024 * 1024, ...opts });
  if (r.status !== 0) throw new Error(`${cmd}: ${(r.stderr || r.stdout).slice(0, 600)}`);
  return r.stdout;
};
const psql = (sql, db = DB) => sh("psql", ["-U", "postgres", "-d", db, "-qtA", "-v", "ON_ERROR_STOP=1", "-c", sql]).trim();
const q = (s) => `'${String(s).replace(/'/g, "''")}'`;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const procs = [];
const start = (cmd, args, env) => { const p = spawn(cmd, args, { env: { ...process.env, ...env }, stdio: "ignore" }); procs.push(p); return p; };
process.on("exit", () => { for (const p of procs) p.kill("SIGKILL"); });

// The synthetic web, served as discover.mjs's mock address expects it:
// /https/<host>/<path>. Every address asked is counted by host.
const asked = [];
// Two more employers, here only: one whose page draws a Greenhouse board,
// one whose page links its ADP list. A saving round hands each to the job
// that reads its system (discofocus.mjs): a board row of the person's own,
// and the shared list's note (the owner's to write).
const HANDON = {
  "https://www.example-shop.test/robots.txt": [404, "", "text/html"],
  "https://www.example-shop.test/careers": [200, '<html><body><h1>Work with us</h1><div id="grnhse_app"></div><script src="https://boards.greenhouse.io/embed/job_board/js?for=exampleshop"></script></body></html>', "text/html"],
  "https://www.example-grill.test/robots.txt": [404, "", "text/html"],
  "https://www.example-grill.test/jobs": [200, '<html><body><a href="https://workforcenow.adp.com/mascsr/default/mdf/recruitment/recruitment.html?cid=00000000-1111-2222-3333-444444444444&ccId=19000101_000001&lang=en_US">Open positions</a></body></html>', "text/html"],
};
const fake = fakeFetch([], { ...PAGES2, ...HANDON });
const sites = http.createServer(async (req, res) => {
  const m = req.url.match(/^\/(https?)\/([^/]+)(\/.*)?$/);
  if (!m) return res.writeHead(404).end();
  const url = `${m[1]}://${m[2]}${m[3] ?? "/"}`;
  asked.push(url);
  const r = await fake(url, { headers: { "If-None-Match": req.headers["if-none-match"] } });
  const h = {};
  r.headers.forEach((v, k) => { h[k] = v; });
  res.writeHead(r.status, h).end(Buffer.from(await r.arrayBuffer()));
});

const results = [];
const check = (name, got, want) => {
  const ok = JSON.stringify(got) === JSON.stringify(want);
  results.push(ok);
  process.stdout.write(`${ok ? "PASS" : "FAIL"}  ${name}${ok ? "" : `\n      got  ${JSON.stringify(got)}\n      want ${JSON.stringify(want)}`}\n`);
};

async function main() {
  sh("psql", ["-U", "postgres", "-q", "-c", `drop database if exists ${DB} with (force)`, "-c", `create database ${DB} template ${TEMPLATE}`]);
  const seed = ["begin;"];
  for (const [uid, n] of [[OWNER, 1], [MEMBER, 2]]) {
    seed.push(`insert into auth.users (id, email) values (${q(uid)}, ${q(`person${n}@example.test`)});`);
    seed.push(n === 1 ? `insert into public.app_owner (user_id) values (${q(uid)});` : `insert into public.members (user_id, email, full_name, status) values (${q(uid)}, 'person2@example.test', 'Person 2', 'approved');`);
    seed.push(`insert into public.profile (id, user_id, full_name, email, city, state, home_state, home_lat, home_lon, autopilot) values (1, ${q(uid)}, ${q(`Person ${n} Synthetic`)}, ${q(`person${n}@example.test`)}, 'Denver', 'CO', 'CO', 39.74, -104.99, true);`);
    seed.push(`insert into public.search_config (id, user_id, titles, exclude_titles, radius_miles, include_remote, employment_types, auto_apply_score) values (1, ${q(uid)}, array['store manager','forklift operator','library assistant','cashier'], array['intern'], 40, true, array['full_time','part_time'], 5);`);
    seed.push(`insert into public.companies (user_id, name, ats, token, enabled) values (${q(uid)}, 'Example Corp', 'greenhouse', 'examplecorp', true);`);
  }
  // The shared list of employers nothing could place: the synthetic sites, one found near somebody.
  SITES2.forEach((s, i) => seed.push(`insert into public.company_candidates (user_id, name, careers_url, status, note, checked_at) values (${q(OWNER)}, ${q(s.name + (i ? "" : " "))}, ${q(s.url)}, 'failed', ${q(i === 9 ? "browser: no application system recognised after 2 page(s); map: 3 place(s) in reach" : "browser: no application system recognised after 2 page(s)")}, now() - interval '${20 - i} days');`));
  seed.push(`insert into public.company_candidates (user_id, name, careers_url, status, note) values (${q(OWNER)}, 'Placed Co', 'https://www.placed.example.test/careers', 'ok', 'browser: runs on icims at careers-placed.icims.com, read by its own job');`);
  seed.push(`insert into public.company_candidates (user_id, name, careers_url, status, note, checked_at) values (${q(OWNER)}, 'Example Shop', 'https://www.example-shop.test/careers', 'failed', 'browser: refused the visit', now() - interval '30 days'), (${q(OWNER)}, 'Example Grill', 'https://www.example-grill.test/jobs', 'failed', 'browser: no application system recognised after 1 page(s)', now() - interval '29 days');`);
  // The owner's feeds (one on a host never read), and a posting discovery saved for them before.
  for (const f of FEEDS2) seed.push(`insert into public.discovery_sources (user_id, url, kind, source_kind, label, field_map) values (${q(OWNER)}, ${q(f.url)}, ${q(f.kind)}, ${q(f.source_kind)}, ${f.company ? q(f.company) : "null"}, ${q(JSON.stringify(f.map ?? {}))}::jsonb);`);
  seed.push(`insert into public.jobs (user_id, url, title, company, location, source, status, found_at) values (${q(OWNER)}, 'https://old.example.test/x', 'Cashier - Outpatient Pharmacy', 'Example Hospital', 'Aurora, CO', 'discover:employer_system', 'new', now() - interval '1 day');`);
  seed.push("commit;");
  fs.writeFileSync(`${TMP}/seed.sql`, seed.join("\n"));
  sh("psql", ["-U", "postgres", "-d", DB, "-q", "-v", "ON_ERROR_STOP=1", "-f", `${TMP}/seed.sql`]);
  fs.writeFileSync(`${TMP}/users.json`, JSON.stringify([{ id: OWNER, email: "person1@example.test", password: "synthetic-1" }, { id: MEMBER, email: "person2@example.test", password: "synthetic-2" }]));

  const host = process.env.PGHOST?.startsWith("/") ? `postgres://authenticator:loadtest-only@/${DB}?host=${process.env.PGHOST}&port=${process.env.PGPORT || 5432}` : `postgres://authenticator:loadtest-only@${process.env.PGHOST || "localhost"}:${process.env.PGPORT || 5432}/${DB}`;
  fs.writeFileSync(`${TMP}/pgrst.conf`, `db-uri = "${host}"\ndb-schemas = "public"\ndb-anon-role = "anon"\njwt-secret = "${SECRET}"\nserver-port = ${PORTS.rest}\n`);
  start(process.env.POSTGREST_BIN || "postgrest", [`${TMP}/pgrst.conf`]);
  start("node", [path.join(ROOT, "loadtest/e2e/gateway.mjs")], { JWT_SECRET: SECRET, GATEWAY_USERS: `${TMP}/users.json`, GATEWAY_PORT: String(PORTS.gate), PGRST_URL: `http://127.0.0.1:${PORTS.rest}` });
  await new Promise((r) => sites.listen(PORTS.sites, "127.0.0.1", r));
  for (let i = 0; i < 60; i++) {
    if (await fetch(`http://127.0.0.1:${PORTS.gate}/rest/v1/`).then((r) => r.status < 500).catch(() => false)) break;
    await sleep(250);
  }

  const env = (more = {}) => ({
    ...process.env, SUPABASE_URL: `http://127.0.0.1:${PORTS.gate}`, SUPABASE_ANON_KEY: "e2e", APPLYPILOT_EMAIL: "person1@example.test", APPLYPILOT_PASSWORD: "synthetic-1",
    DISCOVER_MODE: "auto", DISCOVER_STATE_DIR: `${TMP}/state`, DISCOVER_SHARE_DIR: `${TMP}/share`, DISCOVER_STATE_KEY: "a key for the checks only", DISCOVER_MOCK_SITES: `http://127.0.0.1:${PORTS.sites}`,
    GITHUB_ACTIONS: "true", ...more,
  });
  fs.mkdirSync(`${TMP}/share`, { recursive: true });
  // Started as the workflow starts it; not waited on in a way that would
  // stop this process answering as the synthetic sites meanwhile.
  const run = (script, more = {}) => new Promise((done) => {
    // Each run's own answers kept for the next person only: a new run starts with none.
    fs.rmSync(`${TMP}/share/discover-answers.bin`, { force: true });
    asked.length = 0;
    const p = spawn(process.execPath, ["forusers.mjs", script], { cwd: ROOT, env: env(more), stdio: ["ignore", "pipe", "pipe"] });
    const out = [];
    p.stdout.on("data", (d) => out.push(d));
    p.stderr.on("data", (d) => out.push(d));
    const timer = setTimeout(() => p.kill("SIGKILL"), 240_000);
    p.on("close", (code) => { clearTimeout(timer); done({ code, out: Buffer.concat(out).toString("utf8"), asked: [...asked] }); });
  });
  const rounds = (uid) => JSON.parse(psql(`select coalesce(json_agg(json_build_object('mode', mode, 'requests', requests, 'saved', saved, 'qualified', qualified, 'db_kb', db_kb, 'by', by_source) order by id), '[]') from public.discovery_rounds where user_id = ${q(uid)}`));
  const saved = (uid) => psql(`select coalesce(string_agg(source || ' | ' || company || ' | ' || title, '; ' order by source, company, title), '') from public.jobs where user_id = ${q(uid)} and source like 'discover:%' and url <> 'https://old.example.test/x'`);
  const line = (out, re) => out.split("\n").filter((l) => re.test(l));
  const kinds = (by, f) => Object.fromEntries(Object.entries(by).sort((a, b) => (a[0] < b[0] ? -1 : 1)).map(([k, t]) => [k, f(t)]));
  const audit = (r) => Object.values(r.by)[0].run;
  const perHost = (list) => { const h = {}; for (const u of list) { const k = new URL(u).host; h[k] = (h[k] ?? 0) + 1; } return h; };

  // Round 1: as shipped. Reports for both people, saves nothing.
  const one = await run("discover.mjs");
  if (process.env.DISCOVER_E2E_SHOW) process.stdout.write(`${one.out.slice(0, 6000)}\n`);
  const r1 = { o: rounds(OWNER), m: rounds(MEMBER) };
  const hosts1 = perHost(one.asked);
  check("round 1, as shipped (the gate decides, and nothing passes it yet): both people's rounds end without an error, each recorded under its own person, report only, nothing saved", [
    one.code, line(one.out, /people's rounds done; 0 ended in an error/).length, r1.o.length, r1.m.length, r1.o[0]?.mode, r1.m[0]?.mode, saved(OWNER), saved(MEMBER), line(one.out, /no kind of source passes the gate yet/).length,
  ], [0, 1, 1, 1, "report", "report", "", "", 2]);
  check("round 1: the owner's round finds what the synthetic web holds, kind by kind, and what of it is additional; the second person's sites are the same and their feeds none", [
    kinds(r1.o[0].by, (t) => [t.postings, t.additional, t.additional_eligible, t.dup_source ?? 0, t.dup_own ?? 0]),
    Object.keys(r1.m[0].by).sort(), r1.o[0].qualified, r1.m[0].qualified,
    // (The staffing firm's contract-to-hire posting is set aside on its list's own type, before it is read: 30 Nov.)
  ], [{ education: [2, 2, 1, 0, 0], employer_site: [4, 3, 3, 1, 0], employer_system: [4, 3, 3, 0, 1], government: [2, 2, 1, 0, 0], staffing: [1, 1, 1, 0, 0] },
      ["education", "employer_site", "employer_system", "staffing"], 9, 8]);
  check("round 1: each site asked once for both people (the second person's round answered from the first's), never a host whose terms forbid programs, and the rules kept", [
    one.asked.filter((u) => /governmentjobs/.test(u)).length, Math.max(...Object.values(hosts1)) <= 30, one.asked.filter((u) => u.endsWith("/robots.txt")).length === Object.keys(hosts1).length,
    r1.m[0].requests, audit(r1.m[0]).shared > 30, [audit(r1.o[0]).violations ?? 0, audit(r1.m[0]).violations ?? 0], [audit(r1.o[0]).max_per_host <= 2, audit(r1.o[0]).terms, audit(r1.o[0]).crashed ?? 0],
    one.asked.length === r1.o[0].requests,
  ], [0, true, true, 0, true, [0, 0], [true, 1, 0], true]);
  check("round 1: what it took from the database is small (the queue's sixty days are read once, then only what is new), and so is each round's own record", [
    r1.o[0].db_kb < 40, r1.m[0].db_kb < 40, Number(psql(`select max(pg_column_size(by_source)) from public.discovery_rounds`)) < 3000,
  ], [true, true, true]);

  const handed = () => [psql(`select count(*) from public.companies where token = 'exampleshop' and ats = 'greenhouse'`), psql(`select count(*) from public.company_candidates where name = 'Example Grill' and note like 'discover: runs on adp at workforcenow.adp.com; way in https://workforcenow.adp.com/%cid=00000000-1111-2222-3333-444444444444%'`)];
  const handed1 = handed();

  // Round 2: still as shipped. One report round on record is not enough for the gate.
  const two = await run("discover.mjs");
  const r2 = rounds(OWNER);
  check("round 2, as shipped: every list asked only if changed and once for both people, nothing counted twice, and one report round on record is not yet enough for the gate", [
    two.code, r2.length, r2[1].mode, r2[1].qualified, Object.values(r2[1].by).reduce((a, t) => a + (t.additional ?? 0), 0), two.asked.length < one.asked.length / 2, rounds(MEMBER)[1].requests, saved(OWNER),
    line(two.out, /gate, employer_site: does not pass over 1 round\(s\).*1 report round\(s\), 2 needed/).length, line(two.out, /no kind of source passes the gate yet/).length,
  ], [0, 2, "report", 0, 0, true, 0, "", 2, 2]);

  // The reporters read it back.
  const rep = await run("discoreport.mjs");
  const cov = await run("coverage.mjs");
  check("the reporters: additional per kind of source, the rules kept, the gate, the next run; and the systems by tier with this person's postings", [
    rep.code, line(rep.out, /^additional, 14 days/).length, line(rep.out, /education: found 2; another source's already 0; .*additional 2; additional and eligible 1; saved 0/).length,
    line(rep.out, /employer_site: found \d+; another source's already 2;/).length, line(rep.out, /the rules each run kept, 14 days: rounds with their own audit 2 of 2; addresses asked against a robots file 0;/).length,
    line(rep.out, /the next scheduled run: saves for \[[^\]]+\] \(the gate passes for \d kind\(s\) of source\)/).length, cov.code, line(cov.out, /coverage, from the code: 74 systems/).length, line(cov.out, /no system named \(the employer's own form\): found 1,/).length,
    line(rep.out, /gate, education: passes over 2 round\(s\)/).length,
  ], [0, 2, 2, 2, 2, 2, 0, 2, 1, 2]);

  // Round 3: the synthetic sites' own switch says a passing kind saves. Only kinds that passed save, and only what is additional.
  const three = await run("discover.mjs", { DISCOVER_WHEN_VALIDATED: "save" });
  const r3 = rounds(OWNER);
  check("round 3, a passing kind told to save: every kind with something eligible in two sound report rounds saves, starting over so nothing a report hid is lost; what is on a board a known reader reads, or discovery's own already, is not saved again", [
    three.code, r3[2].mode, r3[2].saved, saved(OWNER),
    kinds(r3[2].by, (t) => [t.mode, t.saved ?? 0]),
    psql(`select count(*) from public.jobs where user_id = ${q(OWNER)} and (url like '%greenhouse%' or title like 'Cashier - Outpatient%') and found_at > now() - interval '1 hour'`),
  ], [0, "save", 9, "discover:education | Example College | Library Assistant; discover:employer_site | Example Diner | Cashier; discover:employer_site | Example Florist | Cashier; discover:employer_site | Example Outfitters | Store Manager; discover:employer_system | Example Bakery | Store Manager; discover:employer_system | Example GmbH | Store Manager; discover:employer_system | Example Hospital | Store Manager, Gift Shop; discover:government | Example City | Store Manager, Parks Concessions; discover:staffing | Example Tech Staffing | Store Manager",
      { education: ["save", 1], employer_site: ["save", 3], employer_system: ["save", 3], government: ["save", 1], staffing: ["save", 1] }, "0"]);
  const row = JSON.parse(psql(`select row_to_json(j) from (select status, source, ats, apply_url, posted_at is not null as dated, (select length(t.description) from public.posting_texts t where t.url_hash = public.url_fingerprint(jobs.url)) > 200 as text, employment_type, salary_text from public.jobs where user_id = ${q(OWNER)} and title = 'Library Assistant') j`));
  check("round 3: a saved posting is the queue's own row — new, its source, its address, dated, its text in the shared catalogue of descriptions, type and pay", row,
    { status: "new", source: "discover:education", ats: null, apply_url: "https://jobs.example-college.test/postings/4411", dated: true, text: true, employment_type: ["full_time"], salary_text: "$19.50 - $22 per hour" });

  // Round 4: saving goes on while sound; what was saved is ours and is not saved or counted again.
  const four = await run("discover.mjs", { DISCOVER_WHEN_VALIDATED: "save" });
  const r4 = rounds(OWNER);
  check("round 4: a kind that is saving goes on saving while sound, and saves nothing twice", [four.code, r4[3].mode, r4[3].saved, psql(`select count(*) from public.jobs where user_id = ${q(OWNER)} and source like 'discover:%'`), line(four.out, /gate, education: passes \(|gate, education: passes over/).length, line(four.out, /the gate passes for \d kind\(s\) of source/).length], [0, "save", 0, "10", 2, 2]);

  check("round 3: a site on a system another job reads is handed to that job only in a saving round — a Greenhouse board as the person's own board row, the ADP list as the shared list's note in the resolver's form (the owner's round writes it; a member's leaves it to the owner's)", [
    handed1, line(one.out, /handed to the job that reads their system: none \(report only for employer sites\); would hand on 2; by what was found \{[^}]*"board":1[^}]*"note":1/).length,
    handed(), line(three.out, /handed to the job that reads their system: 1 board\(s\) added, 1 note\(s\) written, 0 already there, 0 left to the owner's round, 0 refused/).length,
    // The member's round: its own board row, and the shared list already says where the ADP list is.
    line(three.out, /handed to the job that reads their system: 1 board\(s\) added, 0 note\(s\) written, 0 already there, 0 left to the owner's round, 0 refused; by what was found \{"board":1,"read":1\}/).length,
    psql(`select count(*) from public.companies where token = 'exampleshop' and user_id = ${q(OWNER)}`),
    // The next round knows the board is read now.
    line(four.out, /by what was found \{"read":2\}/).length,
  ], [["0", "0"], 2, ["2", "1"], 1, 1, "1", 2]);
  // The off switch wins over everything; a hand-run's report saves nothing.
  psql(`delete from public.jobs where user_id = ${q(OWNER)} and source like 'discover:%' and url <> 'https://old.example.test/x'`);
  const off = await run("discover.mjs", { DISCOVER_WHEN_VALIDATED: "save", DISCOVER_SAVE: "false" });
  const hand = await run("discover.mjs", { DISCOVER_WHEN_VALIDATED: "save", DISCOVER_MODE: "report" });
  check("the off switch (DISCOVER_SAVE=false) and a hand-run's \"report\" save nothing, whatever the gate says", [
    off.code, hand.code, saved(OWNER), line(off.out, /switched off \(DISCOVER_SAVE=false\)/).length, line(hand.out, /asked to report only/).length, rounds(OWNER).slice(-2).map((r) => r.mode),
  ], [0, 0, "", 2, 2, ["report", "report"]]);

  // A person sees only their own rounds; nothing printed names an employer, a posting or a place.
  const everything = [one, two, rep, cov, three, four, off, hand].map((x) => x.out).join("\n");
  check("each person's rounds are their own, and nothing printed names an employer, a posting, a place or a site", [
    psql(`select count(distinct user_id) from public.discovery_rounds`), psql(`select count(*) from public.discovery_rounds where user_id = ${q(MEMBER)}`) === String(rounds(MEMBER).length),
    /Example (College|Hospital|Bakery|Florist|Diner|Outfitters|Staffing|Movers|Corp|GmbH)|Library Assistant|Gift Shop|Boulder|Lakewood|example-[a-z]+\.test|breezy\.hr\/|jobdiva\.com\//.test(everything),
  ], ["2", true, false]);

  fs.writeFileSync(`${TMP}/out.txt`, everything);
  const failed = results.filter((x) => !x).length;
  process.stdout.write(`\ndiscover, end to end: ${failed ? `${failed} of ${results.length} failed` : `all ${results.length} passed`}. (what the runs printed: ${TMP}/out.txt)\n`);
  sites.close();
  for (const p of procs) p.kill("SIGKILL");
  if (!process.env.DISCOVER_E2E_KEEP) sh("psql", ["-U", "postgres", "-q", "-c", `drop database if exists ${DB} with (force)`]);
  process.exit(failed ? 1 : 0);
}
main().catch((e) => { process.stdout.write(`discover, end to end: could not run (${String(e?.message ?? e).slice(0, 400)})\n`); for (const p of procs) p.kill("SIGKILL"); process.exit(2); });
