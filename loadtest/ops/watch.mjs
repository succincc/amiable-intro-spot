// The queue watchdog, the maintenance registry and the day's report, run
// end to end on an isolated stack (fc/ops). Its own database (OPS_DB, from
// OPS_TEMPLATE: the production structure, cmp_tpl2 plus every migration since
// 20261129110000), PostgREST on 3107, the benchmark's counting gate
// (loadtest/dbe/gate.mjs) in front, two synthetic people, and no request
// leaving the machine (loadtest/dbe/offline.mjs). Nothing here reaches
// production.
//
//   node loadtest/ops/watch.mjs
//
// Steps, each through forusers.mjs exactly as the workflows run it:
//   1. watchdog report only: every fixture class counted; nothing written
//   2. watchdog with WATCHDOG_SAVE=1 APPLY=true: each person's part kept in
//      panel_summary beside the Companies numbers already there
//   3. catsummary (APPLY=true): the Companies numbers saved again, the
//      watchdog part kept
//   4. watchdog --apply: only the five existing paths' postings move; nothing
//      past begin_submit is touched
//   5. maintreg --daily with MAINT_SAVE=1 APPLY=true: the registry and the
//      day's figures kept
// and prints one JSON object of the checks, with the gate's request counts.
import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { fixtureRows } from "./fixtures.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, "../..");
const PGH = process.env.OPS_PGHOST || "/var/tmp/apn-pg";
const PGP = process.env.OPS_PGPORT || "5433";
const DB = process.env.OPS_DB || "ops_x";
const TPL = process.env.OPS_TEMPLATE || "ops_tpl";
// 3107 is this agent's port; OPS_PGRST_PORT moves it where another run holds it.
const PGRST_PORT = Number(process.env.OPS_PGRST_PORT || 3107);
const GATE_PORT = Number(process.env.OPS_GATE_PORT || 54397);
const SECRET = "ops-isolated-only-secret-not-a-real-one-0123456789";
const OUT = process.env.OPS_OUT || path.join(ROOT, "loadtest/ops/results");
fs.mkdirSync(OUT, { recursive: true });
const PGRST_BIN = process.env.POSTGREST_BIN || "/tmp/claude-0/-home-user-ApplyPilot/a3587e5d-be5a-5f37-8783-e3d1b21dc900/scratchpad/pgrst/postgrest";

const psqlIn = (db, sql) => {
  const r = spawnSync("psql", ["-h", PGH, "-p", PGP, "-U", "postgres", "-d", db, "-qtA", "-v", "ON_ERROR_STOP=1", "-c", sql], { encoding: "utf8" });
  if (r.status !== 0) throw new Error(`psql: ${(r.stderr || r.stdout).slice(0, 400)}`);
  return r.stdout.trim();
};
const psql = (sql) => psqlIn(DB, sql);
const lit = (v) => (v == null ? "null" : typeof v === "boolean" || typeof v === "number" ? String(v) : `'${String(v).replace(/'/g, "''")}'`);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const OWNER = { id: "00000000-0000-4000-8000-0000000000e1", email: "ops-owner@example.test", password: "synthetic-ops-1" };
const MEMBER = { id: "00000000-0000-4000-8000-0000000000e2", email: "ops-member@example.test", password: "synthetic-ops-2" };
fs.writeFileSync(path.join(OUT, "users.json"), JSON.stringify([OWNER, MEMBER]));

psqlIn("postgres", `drop database if exists ${DB} with (force)`);
psqlIn("postgres", `create database ${DB} template ${TPL}`);
psql(`insert into auth.users (id, email) values ('${OWNER.id}', '${OWNER.email}'), ('${MEMBER.id}', '${MEMBER.email}');
  insert into public.app_owner (user_id) values ('${OWNER.id}');
  insert into public.members (user_id, email, full_name, status) values ('${MEMBER.id}', '${MEMBER.email}', 'Member Synthetic', 'approved');
  insert into public.profile (id, user_id, full_name, email, autopilot, tailor_resumes) values (1, '${OWNER.id}', 'Owner Synthetic', '${OWNER.email}', true, true), (1, '${MEMBER.id}', 'Member Synthetic', '${MEMBER.email}', false, false);
  insert into public.search_config (id, user_id, daily_cap, radius_miles) values (1, '${OWNER.id}', 30, 25), (1, '${MEMBER.id}', 30, 25);
  insert into public.panel_summary (user_id, body) values ('${OWNER.id}', '{"v":1,"mine":{"employer_records":3}}');`);

const fx = JSON.parse(fs.readFileSync(path.join(HERE, "watchdog-fixtures.json"), "utf8"));
const now = Date.now();
const rows = fixtureRows(fx, now);
const cols = ["id", "status", "help_reason", "last_error", "attempts", "remote", "distance_miles", "submitted_at", "send_hold", "reoffered_for", "ats", "company", "updated_at", "posted_at", "found_at"];
const values = rows.map((r) => `(${cols.map((c) => lit(r[c])).join(", ")}, '${OWNER.id}', 'https://jobs.example.test/${r.id}', 'Synthetic role')`);
// A sent posting today (the claim's activity), and three of the member's: autopilot off holds them.
psql(`insert into public.jobs (${cols.join(", ")}, user_id, url, title) values ${values.join(",\n")};
  insert into public.jobs (id, status, ats, company, applied_at, submitted_at, user_id, url, title) values ('00000000-0000-4000-a000-0000000000f0', 'applied', 'workday', 'Sent Co', now() - interval '1 hour', now() - interval '1 hour', '${OWNER.id}', 'https://jobs.example.test/sent', 'Synthetic role');
  insert into public.jobs (id, status, ats, company, remote, posted_at, found_at, updated_at, user_id, url, title) select ('00000000-0000-4000-b000-00000000000' || g)::uuid, 'queued', 'greenhouse', 'Member Co ' || g, true, now() - interval '1 day', now() - interval '3 days', now() - interval '3 days', '${MEMBER.id}', 'https://jobs.example.test/m' || g, 'Synthetic role' from generate_series(1, 3) g;`);

fs.writeFileSync(path.join(OUT, "pgrst.conf"), `db-uri = "postgres://authenticator:${process.env.OPS_AUTH_PASSWORD || "x"}@${PGH.startsWith("/") ? "127.0.0.1" : PGH}:${PGP}/${DB}"\ndb-schemas = "public"\ndb-anon-role = "anon"\njwt-secret = "${SECRET}"\nserver-port = ${PGRST_PORT}\ndb-pool = 4\ndb-max-rows = 1000\n`);
const procs = [];
const start = (cmd, args, env) => { const p = spawn(cmd, args, { env: { ...process.env, ...env }, stdio: ["ignore", "ignore", "pipe"] }); p.stderr.pipe(fs.createWriteStream(path.join(OUT, `${path.basename(cmd)}.err`), { flags: "a" })); procs.push(p); return p; };
process.on("exit", () => { for (const p of procs) p.kill("SIGKILL"); });
start(PGRST_BIN, [path.join(OUT, "pgrst.conf")]);
start(process.execPath, [path.join(ROOT, "loadtest/dbe/gate.mjs")], { JWT_SECRET: SECRET, GATEWAY_USERS: path.join(OUT, "users.json"), GATEWAY_PORT: String(GATE_PORT), PGRST_URL: `http://127.0.0.1:${PGRST_PORT}` });
const GATE = `http://127.0.0.1:${GATE_PORT}`;
for (let i = 0; ; i++) {
  if (await fetch(`${GATE}/rest/v1/`).then((r) => r.status < 500).catch(() => false)) break;
  if (i > 100) throw new Error("the stack did not come up");
  await sleep(200);
}
const ENV = { ...process.env, SUPABASE_URL: GATE, SUPABASE_ANON_KEY: "ops-isolated", APPLYPILOT_EMAIL: OWNER.email, APPLYPILOT_PASSWORD: OWNER.password, NODE_OPTIONS: `--import ${path.join(ROOT, "loadtest/dbe/offline.mjs")}`, GH_TOKEN: "", GITHUB_TOKEN: "", GITHUB_STEP_SUMMARY: path.join(OUT, "summary.md"), AP_DB_MAX_REQUESTS: "60" };
fs.rmSync(ENV.GITHUB_STEP_SUMMARY, { force: true });
const run = async (name, args, env = {}) => {
  await fetch(`${GATE}/_reset`);
  const t0 = Date.now();
  const r = spawnSync(process.execPath, args, { cwd: ROOT, env: { ...ENV, ...env }, encoding: "utf8" });
  const wall = Date.now() - t0;
  const gate = await (await fetch(`${GATE}/_stats`)).json();
  fs.writeFileSync(path.join(OUT, `${name}.txt`), `${r.stdout}\n--- stderr ---\n${r.stderr}`);
  return { exit: r.status, out: r.stdout + r.stderr, wallMs: wall, requests: gate.requests, byMethod: gate.byMethod, rows: gate.rows, signIns: gate.signIns };
};
const state = () => Object.fromEntries(psql(`select id, concat_ws('|', status, coalesce(help_reason, '-'), attempts, coalesce(reoffered_for, '-')) from public.jobs where user_id = '${OWNER.id}' order by id`).split("\n").map((l) => l.split("|")).map(([id, ...v]) => [id.slice(-2), v.join("|")]));
const summaryOf = (uid) => JSON.parse(psql(`select coalesce((select body::text from public.panel_summary where user_id = '${uid}'), 'null')`));

const before = state();
const s1 = await run("1-report", ["forusers.mjs", "watchdog.mjs"]);
const after1 = state();
const s2 = await run("2-save", ["forusers.mjs", "watchdog.mjs"], { WATCHDOG_SAVE: "1", APPLY: "true" });
const kept = { owner: summaryOf(OWNER.id), member: summaryOf(MEMBER.id) };
const s3 = await run("3-catsummary", ["forusers.mjs", "catsummary.mjs"], { APPLY: "true", AP_DB_MAX_REQUESTS: "200" });
const afterCat = summaryOf(OWNER.id);
const s4 = await run("4-apply", ["forusers.mjs", "watchdog.mjs", "--apply"]);
const after4 = state();
const s5 = await run("5-maintreg", ["--import", "./quiet.mjs", "--import", "./dbuse.mjs", "maintreg.mjs", "--daily"], { MAINT_SAVE: "1", APPLY: "true", AP_DB_MAX_REQUESTS: "600" });
const afterMaint = summaryOf(OWNER.id);
// ren/sys: 6. the production alarm's counts (prodalarm.mjs) through forusers.mjs as health.yml runs it: three finished
// rounds with every lane empty and one earlier round that tried, on the owner's record; the day's line kept beside the
// other parts; then the Companies numbers saved once more, the history still there; nothing moved.
psql(`insert into public.runs (kind, status, started_at, ended_at, detail, user_id)
  select 'apply', 'done', now() - (g || ' hours')::interval, now() - (g || ' hours')::interval + interval '5 minutes',
         case when g <= 3 then '{"lanes":{"workday":{"tried":0,"sent":0,"rehearsal":false,"stops":{}},"oracle":{"tried":0,"sent":0,"rehearsal":false,"stops":{}}}}'::jsonb
              else '{"lanes":{"workday":{"tried":12,"sent":1,"rehearsal":false,"stops":{"the person''s to answer":9,"this program''s to fix":2}}}}'::jsonb end,
         '${OWNER.id}' from generate_series(1, 4) g`);
const alarmFile = path.join(OUT, "alarm.ndjson");
fs.rmSync(alarmFile, { force: true });
const before6 = state();
const s6 = await run("6-alarm", ["forusers.mjs", "prodalarm.mjs"], { APPLY: "true", ALARM_FILE: alarmFile, AP_DB_MAX_REQUESTS: "40" });
const alarmLines = (() => { try { return fs.readFileSync(alarmFile, "utf8").trim().split("\n").map((l) => JSON.parse(l)); } catch { return []; } })();
const afterAlarm = summaryOf(OWNER.id);
const s7 = await run("7-catsummary-again", ["forusers.mjs", "catsummary.mjs"], { APPLY: "true", AP_DB_MAX_REQUESTS: "200" });
const afterCat2 = summaryOf(OWNER.id);
const s8 = spawnSync(process.execPath, ["prodalarm.mjs", "--tell"], { cwd: ROOT, env: { ...ENV, ALARM_FILE: alarmFile, ALARM_TELL: "false" }, encoding: "utf8" });
const today = new Date().toISOString().slice(0, 10);
const alarm = {
  exit: s6.exit, requests: s6.requests, people: alarmLines.length,
  owner: alarmLines[0] ? { autopilot: alarmLines[0].autopilot, tried24: alarmLines[0].tried24, starved: alarmLines[0].starved, rounds24: alarmLines[0].rounds24, queued_some: alarmLines[0].queued > 0, sent24: alarmLines[0].sent24 } : null,
  day_kept: Boolean(afterAlarm?.days?.[today]), other_parts_kept: Boolean(afterAlarm?.watchdog && afterAlarm?.maintenance && afterAlarm?.mine),
  kept_after_catsummary: s7.exit === 0 && Boolean(afterCat2?.days?.[today]),
  moved_nothing: JSON.stringify(before6) === JSON.stringify(state()),
  tell: { exit: s8.status, signs: ((s8.stdout ?? "").match(/alarm: SIGNS [^\n]*/) ?? [""])[0], told: /nobody told from this run/.test(s8.stdout ?? "") },
};
const moved = Object.keys(before).filter((k) => before[k] !== after4[k]).sort();
const pressed = ["02", "04", "05", "06", "31"];
const result = {
  report_only_changed_nothing: JSON.stringify(before) === JSON.stringify(after1),
  report: { exit: s1.exit, requests: s1.requests, signIns: s1.signIns, ms: s1.wallMs, classes: (s1.out.match(/by class: (\{[^}]*\})/g) ?? []) },
  saved: { exit: s2.exit, owner_part: Boolean(kept.owner?.watchdog), owner_companies_kept: kept.owner?.mine?.employer_records === 3, member_part: Boolean(kept.member?.watchdog), member_headline: kept.member?.watchdog?.headline, ids_kept: JSON.stringify(kept).includes("00000000-0000-4000-a000"), bytes: JSON.stringify(kept.owner ?? {}).length },
  catsummary_kept_watchdog: { exit: s3.exit, watchdog: Boolean(afterCat?.watchdog), mine: afterCat?.mine?.source },
  apply: { exit: s4.exit, requests: s4.requests, moved, expected: ["01", "07", "13", "16", "18"], pressed_untouched: pressed.every((k) => before[k] === after4[k]), line: (s4.out.match(/recovery \(--apply\)[^\n]*/) ?? [""])[0] },
  maintreg: { exit: s5.exit, requests: s5.requests, entries: (s5.out.match(/\[(critical|high|medium|low)\] [^:]+/g) ?? []), maintenance_kept: Boolean(afterMaint?.maintenance), daily_kept: Boolean(afterMaint?.daily?.all), watchdog_still_kept: Boolean(afterMaint?.watchdog), summary_md: fs.existsSync(ENV.GITHUB_STEP_SUMMARY) },
  alarm,
  db_use_lines: (s1.out + s4.out + s5.out).match(/database use \(this process\)[^\n]*/g) ?? [],
};
result.ok = result.report_only_changed_nothing && s1.exit === 0 && result.saved.owner_part && result.saved.owner_companies_kept && result.saved.member_part && !result.saved.ids_kept
  && result.catsummary_kept_watchdog.watchdog && JSON.stringify(moved) === JSON.stringify(result.apply.expected) && result.apply.pressed_untouched
  && s5.exit === 0 && result.maintreg.maintenance_kept && result.maintreg.daily_kept && result.maintreg.watchdog_still_kept
  && alarm.exit === 0 && alarm.people === 2 && alarm.owner?.autopilot === true && alarm.owner.tried24 === 12 && alarm.owner.starved === true && alarm.owner.rounds24 === 4 && alarm.owner.queued_some
  && alarm.day_kept && alarm.other_parts_kept && alarm.kept_after_catsummary && alarm.moved_nothing && alarm.tell.exit === 0 && /SIGNS starved/.test(alarm.tell.signs) && alarm.tell.told;
console.log(JSON.stringify(result, null, 1));
process.exit(result.ok ? 0 : 1);
