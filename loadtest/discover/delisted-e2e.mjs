// asr/disc isolated check of the quick reader's closing of delisted postings (delisted.mjs): quick.mjs, started
// as the workflow starts it (node forusers.mjs quick.mjs), against the production structure (a template database
// with every migration, row-level security on) behind PostgREST and the stand-in sign-in, with one Greenhouse
// board served on loopback. Synthetic: two people, fictional rows.
//
//   PGHOST=… PGPORT=… PGUSER=postgres POSTGREST_BIN=…/postgrest node loadtest/discover/delisted-e2e.mjs <template> [report]
//
// Ports: DELISTED_PORTS=rest,gateway,board (default 3443,3444,3445). Exit 1 when the rows are not as expected.
import http from "node:http";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { spawn, spawnSync } from "node:child_process";
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const TEMPLATE = process.argv[2] || "disc4_x";
const REPORT = process.argv[3] === "report";
const DB = process.env.DELISTED_DB || "disc4_dl", SECRET = "e2e-only-secret-not-a-real-one-0123456789abcdef";
const [rest, gate, mockPort] = (process.env.DELISTED_PORTS || "3443,3444,3445").split(",").map(Number);
const P = { rest, gate, mock: mockPort };
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), "delisted-e2e-"));
const OWNER = "11111111-1111-4111-8111-111111111111", MEMBER = "22222222-2222-4222-8222-222222222222";
const q = (s) => `'${String(s).replace(/'/g, "''")}'`;
const psql = (sql, db = DB) => spawnSync("psql", ["-U", "postgres", "-d", db, "-qtA", "-v", "ON_ERROR_STOP=1", "-c", sql], { encoding: "utf8" });
const procs = [];
const start = (cmd, args, env) => { const p = spawn(cmd, args, { env: { ...process.env, ...env }, stdio: "ignore" }); procs.push(p); return p; };
psql(`drop database if exists ${DB} with (force)`, "postgres"); psql(`create database ${DB} template ${TEMPLATE}`, "postgres");
const seed = ["begin;"];
for (const [uid, n] of [[OWNER, 1], [MEMBER, 2]]) {
  seed.push(`insert into auth.users (id, email) values (${q(uid)}, ${q(`person${n}@example.test`)});`);
  seed.push(n === 1 ? `insert into public.app_owner (user_id) values (${q(uid)});` : `insert into public.members (user_id, email, full_name, status) values (${q(uid)}, 'person2@example.test', 'Person 2', 'approved');`);
  seed.push(`insert into public.profile (id, user_id, full_name, email, city, state, home_state, home_lat, home_lon, autopilot) values (1, ${q(uid)}, 'P', ${q(`person${n}@example.test`)}, 'Denver', 'CO', 'CO', 39.74, -104.99, true);`);
  seed.push(`insert into public.search_config (id, user_id, titles, exclude_titles, radius_miles, include_remote) values (1, ${q(uid)}, array['analyst'], array['intern'], 40, true);`);
  seed.push(`insert into public.companies (user_id, name, ats, token, enabled) values (${q(uid)}, 'Acme', 'greenhouse', 'acme', true);`);
}
const job = (uid, id, status, company = "Acme", source = "greenhouse") => `insert into public.jobs (user_id, url, apply_url, title, company, location, source, ats, status, found_at) values (${q(uid)}, 'https://boards.greenhouse.io/acme/jobs/${id}', 'https://boards.greenhouse.io/acme/jobs/${id}', 'Analyst ${id}', ${q(company)}, 'Remote', ${q(source)}, 'greenhouse', '${status}', now() - interval '2 days');`;
seed.push(job(MEMBER, 400111, "queued"), job(MEMBER, 400222, "queued"), job(MEMBER, 400333, "applying"), job(MEMBER, 400444, "applied"), job(OWNER, 400555, "new"), job(OWNER, 400111, "review"),
  job(OWNER, 400666, "queued", "Acme, Inc."), job(OWNER, 400777, "queued", "Acme", "discover:employer_site"));
seed.push("commit;");
fs.writeFileSync(`${TMP}/seed.sql`, seed.join("\n"));
const r = spawnSync("psql", ["-U", "postgres", "-d", DB, "-q", "-v", "ON_ERROR_STOP=1", "-f", `${TMP}/seed.sql`], { encoding: "utf8" });
if (r.status) { console.log(r.stderr); process.exit(1); }
fs.writeFileSync(`${TMP}/users.json`, JSON.stringify([{ id: OWNER, email: "person1@example.test", password: "synthetic-1" }, { id: MEMBER, email: "person2@example.test", password: "synthetic-2" }]));
const host = `postgres://authenticator:loadtest-only@/${DB}?host=${process.env.PGHOST}&port=${process.env.PGPORT}`;
fs.writeFileSync(`${TMP}/pgrst.conf`, `db-uri = "${host}"\ndb-schemas = "public"\ndb-anon-role = "anon"\njwt-secret = "${SECRET}"\nserver-port = ${P.rest}\n`);
start(process.env.POSTGREST_BIN, [`${TMP}/pgrst.conf`]);
start("node", [`${ROOT}/loadtest/e2e/gateway.mjs`], { JWT_SECRET: SECRET, GATEWAY_USERS: `${TMP}/users.json`, GATEWAY_PORT: String(P.gate), PGRST_URL: `http://127.0.0.1:${P.rest}` });
const asked = []; const mock = http.createServer((req, res) => { asked.push(req.method + " " + req.url);
  if (req.url.startsWith("/boards-api.greenhouse.io/v1/boards/acme/jobs")) {
    if (/jobs\/\d+/.test(req.url)) return res.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify({ content: "text" }));
    return res.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify({ jobs: [{ id: 400111, title: "Analyst 400111", absolute_url: "https://job-boards.greenhouse.io/acme/jobs/400111", location: { name: "Remote" }, updated_at: new Date().toISOString() }] }));
  }
  res.writeHead(404).end();
}).listen(P.mock);
await new Promise((r) => setTimeout(r, 2500));
const run = await new Promise((resolve) => { const ch = spawn(process.execPath, [`${ROOT}/forusers.mjs`, "quick.mjs"], { cwd: ROOT, env: { ...process.env, SUPABASE_URL: `http://127.0.0.1:${P.gate}`, SUPABASE_ANON_KEY: "anon-e2e", APPLYPILOT_EMAIL: "person1@example.test", APPLYPILOT_PASSWORD: "synthetic-1", APPLY: REPORT ? "false" : "true", QUICK_MOCK_EMPLOYERS: `http://127.0.0.1:${P.mock}`, QUICK_GAP_MS: "5", FORUSERS_PARALLEL: "1", GEMINI_API_KEY: "", GROQ_API_KEY: "", OPENROUTER_API_KEY: "", GITHUB_TOKEN: "", QUICK_STATE_FILE: "", QUICK_STATE_KEY: "" } }); let out = ""; ch.stdout.on("data", (d) => (out += d)); ch.stderr.on("data", (d) => (out += d)); ch.on("exit", (code) => resolve({ status: code, stdout: out, stderr: "" })); });
fs.writeFileSync(`${TMP}/out.txt`, run.stdout + run.stderr);
const rows = psql(`select case when user_id = ${q(MEMBER)} then 'member' else 'owner' end, substring(url from '(400[0-9]+)'), status, coalesce(skip_reason, '') from public.jobs order by 2, 1`).stdout.trim().split("\n");
const lines = (run.stdout + run.stderr).split("\n").filter((l) => /closed|quick: \{/.test(l));
const R = "the posting is no longer on its employer's board";
const want = [
  "member|400111|queued|", "owner|400111|review|",                              // still on the board: untouched
  `member|400222|${REPORT ? "queued|" : `skipped|${R}`}`,                       // gone, waiting: closed (a report run counts it)
  "member|400333|applying|", "member|400444|applied|",                          // gone, but claimed or sent: never touched
  `owner|400555|${REPORT ? "new|" : `skipped|${R}`}`,
  `owner|400666|${REPORT ? "queued|" : `skipped|${R}`}`,                        // saved under another spelling of the name: still its board's
  "owner|400777|queued|",                                                       // met on the employer's own page: its board may never have listed it
];
const ok = run.status === 0 && JSON.stringify(rows) === JSON.stringify(want) && lines.filter((l) => /closed/.test(l)).every((l) => /person 1 of 2.*closed (\(would close\) )?2$|person 2 of 2.*closed (\(would close\) )?1$/.test(l)) && lines.some((l) => /person 2 of 2/.test(l)) && asked.length >= 1;
process.stdout.write(`${ok ? "PASS" : "FAIL"}  delisted (${REPORT ? "report" : "saving"} run): rows ${JSON.stringify(rows)}${ok ? "" : `\n      want ${JSON.stringify(want)}`}\n${lines.join("\n")}\nlog: ${TMP}/out.txt\n`);
mock.close(); for (const p of procs) p.kill();
psql(`drop database if exists ${DB} with (force)`, "postgres");
process.exit(ok ? 0 : 1);
