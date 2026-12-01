// The database-efficiency benchmark (fc/dbeff). Isolated only: its own
// Postgres cluster (DBE_PG, pg_stat_statements preloaded), PostgREST on
// 3101, the counting gate (gate.mjs) in front, synthetic people only, and no
// request leaves the machine (offline.mjs). Nothing here reaches production.
//
//   node loadtest/dbe/bench.mjs <label> [--migrate]
//
// Rebuilds dbe_bench from the seeded template (dbe_seeded: dbe_base plus
// seed.sql), optionally applies this branch's migrations since
// 20261204100000, then runs the scenario below through forusers.mjs exactly
// as the workflows do, and for each step records:
//   API      requests (by method and table), rows and bytes answered,
//            sign-ins and refreshes (gate.mjs)
//   database statement time, calls, rows, buffers, temp blocks and WAL per
//            statement (pg_stat_statements); temp files and bytes
//            (pg_stat_database deltas); WAL bytes (pg_current_wal_lsn delta)
// and the state the step leaves (fit_rank, status, reasons, distances) for
// the equivalence check (compare.mjs). Results: $DBE_OUT/<label>/.
import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { fileURLToPath } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, "../..");
// The engine under test (default: this checkout); DBE_ENGINE names another, such as the release before.
const ENGINE = process.env.DBE_ENGINE || ROOT;
const label = process.argv[2] || "run";
const MIGRATE = process.argv.includes("--migrate");
const PGH = process.env.DBE_PGHOST || "/var/tmp/dbe-pg";
const PGP = process.env.DBE_PGPORT || "5491";
const DB = process.env.DBE_DB || "dbe_bench";
const TPL = process.env.DBE_TEMPLATE || "dbe_seeded";
const PGRST_PORT = 3101;
const GATE_PORT = Number(process.env.DBE_GATE_PORT || 54391);
const SECRET = "dbe-bench-only-secret-not-a-real-one-0123456789";
const OUT = path.join(process.env.DBE_OUT || path.join(ROOT, "loadtest/dbe/results"), label);
fs.mkdirSync(OUT, { recursive: true });
fs.rmSync(path.join(OUT, "cache"), { recursive: true, force: true });
const PGRST_BIN = process.env.POSTGREST_BIN || "/tmp/claude-0/-home-user-ApplyPilot/a3587e5d-be5a-5f37-8783-e3d1b21dc900/scratchpad/pgrst/postgrest";

const psqlIn = (db, sql) => {
  const r = spawnSync("psql", ["-h", PGH, "-p", PGP, "-U", "postgres", "-d", db, "-qtA", "-v", "ON_ERROR_STOP=1", "-c", sql], { encoding: "utf8", maxBuffer: 512 * 1024 * 1024 });
  if (r.status !== 0) throw new Error(`psql: ${(r.stderr || r.stdout).slice(0, 400)}`);
  return r.stdout.trim();
};
const psql = (sql) => psqlIn(DB, sql);
const psqlFile = (file) => {
  const r = spawnSync("psql", ["-h", PGH, "-p", PGP, "-U", "postgres", "-d", DB, "-q", "-v", "ON_ERROR_STOP=1", "-f", file], { encoding: "utf8" });
  if (r.status !== 0) throw new Error(`psql -f ${file}: ${(r.stderr || r.stdout).slice(0, 400)}`);
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const USERS = [
  { id: "00000000-0000-4000-8000-0000000000d1", email: "dbe-owner@example.test", password: "synthetic-dbe-1" },
  { id: "00000000-0000-4000-8000-0000000000d2", email: "dbe-member@example.test", password: "synthetic-dbe-2" },
];
fs.writeFileSync(path.join(OUT, "users.json"), JSON.stringify(USERS));

const procs = [];
const start = (cmd, args, env) => {
  const p = spawn(cmd, args, { env: { ...process.env, ...env }, stdio: ["ignore", "ignore", "pipe"] });
  p.stderr.pipe(fs.createWriteStream(path.join(OUT, `${path.basename(cmd)}.err`), { flags: "a" }));
  procs.push(p);
  return p;
};
process.on("exit", () => { for (const p of procs) p.kill("SIGKILL"); });

// A fresh database from the seeded template.
psqlIn("postgres", `drop database if exists ${DB} with (force)`);
psqlIn("postgres", `create database ${DB} template ${TPL}`);
if (MIGRATE) {
  for (const f of fs.readdirSync(path.join(ROOT, "supabase/migrations")).filter((f) => f.endsWith(".sql") && f >= "20261204100000" && f < "20261204110000").sort()) {
    psqlFile(path.join(ROOT, "supabase/migrations", f));
    console.log(`applied ${f}`);
  }
}
// No autovacuum during the run: a vacuum pass landing inside one step and not
// another would swamp the WAL figure (seen: 58 MiB in a step that wrote nothing).
psql("alter table public.jobs set (autovacuum_enabled = false, toast.autovacuum_enabled = false); alter table public.posting_texts set (autovacuum_enabled = false, toast.autovacuum_enabled = false)");
psql("create extension if not exists pg_stat_statements with schema extensions");
const X = psql("select n.nspname from pg_extension e join pg_namespace n on n.oid = e.extnamespace where e.extname = 'pg_stat_statements'");
fs.writeFileSync(path.join(OUT, "pgrst.conf"), `db-uri = "postgres://authenticator:x@127.0.0.1:${PGP}/${DB}"\ndb-schemas = "public"\ndb-anon-role = "anon"\njwt-secret = "${SECRET}"\nserver-port = ${PGRST_PORT}\ndb-pool = 10\n${process.env.DBE_PANEL === "1" ? "db-max-rows = 1000\n" : ""}`);
start(PGRST_BIN, [path.join(OUT, "pgrst.conf")]);
start(process.execPath, [path.join(HERE, "gate.mjs")], { JWT_SECRET: SECRET, GATEWAY_USERS: path.join(OUT, "users.json"), GATEWAY_PORT: String(GATE_PORT), PGRST_URL: `http://127.0.0.1:${PGRST_PORT}` });
const GATE = `http://127.0.0.1:${GATE_PORT}`;
for (let i = 0; ; i++) {
  const ok = await fetch(`${GATE}/rest/v1/`).then((r) => r.status < 500).catch(() => false);
  if (ok) break;
  if (i > 100) throw new Error("the stack did not come up");
  await sleep(200);
}

const ENV = {
  ...process.env,
  SUPABASE_URL: GATE,
  SUPABASE_ANON_KEY: "dbe-bench",
  APPLYPILOT_EMAIL: USERS[0].email,
  APPLYPILOT_PASSWORD: USERS[0].password,
  NODE_OPTIONS: `--import ${path.join(HERE, "offline.mjs")}`,
  GEMINI_API_KEY: "",
  GROQ_API_KEY: "",
  GITHUB_TOKEN: "",
  // Both runs on one clock (offline.mjs), and the description cache (descache.mjs) in this run's folder.
  DBE_NOW: process.env.DBE_NOW || String(Date.parse("2026-12-01T05:00:00Z")),
  DESC_CACHE_DIR: path.join(OUT, "cache"),
  DESC_CACHE_KEY: "dbe-bench-only-cache-key",
  GH_TOKEN: "",
};

const STEPS = [
  { name: "fitwrite (first run: no fit stored)", script: "fitwrite.mjs", env: { APPLY: "true", FIT_RANK_WRITE: "1" } },
  { name: "churn", sql: path.join(HERE, "churn.sql") },
  { name: "fitwrite (after a few hours' changes)", script: "fitwrite.mjs", env: { APPLY: "true", FIT_RANK_WRITE: "1" } },
  { name: "measure", script: "measure.mjs", env: { APPLY: "true", MAX_POSTING_READS: "0" } },
  { name: "measure (again, nothing changed)", script: "measure.mjs", env: { APPLY: "true", MAX_POSTING_READS: "0" } },
  { name: "cohorts", script: "cohorts.mjs", env: {} },
  { name: "fitwrite (again, nothing changed)", script: "fitwrite.mjs", env: { APPLY: "true", FIT_RANK_WRITE: "1" } },
];
// DBE_PANEL=1: the Companies panel instead (companies.sql at the live panel's size, then
// catsummary.mjs; panel.mjs then reads it the old way and the new way through the gate).
if (process.env.DBE_PANEL === "1") {
  STEPS.length = 0;
  STEPS.push(
    { name: "companies at the live panel's size", sql: path.join(HERE, "companies.sql") },
    { name: "catsummary (the panel's numbers kept)", script: "catsummary.mjs", env: { APPLY: "true" } },
    { name: "the panel read the old way and the new way", node: path.join(HERE, "panel.mjs") },
  );
}
const only = process.env.DBE_ONLY ? new Set(process.env.DBE_ONLY.split(",")) : null;

const snap = () => {
  const [lsn, tf, tb, br, bh] = psql(`select pg_current_wal_lsn(), temp_files, temp_bytes, blks_read, blks_hit from pg_stat_database where datname = current_database()`).split("|");
  return { lsn, tf: Number(tf), tb: Number(tb), br: Number(br), bh: Number(bh) };
};
const results = [];
for (const [i, step] of STEPS.entries()) {
  if (step.sql) { psqlFile(step.sql); psql("analyze public.jobs"); console.log(`step ${i}: ${step.name} applied`); continue; }
  if (only && !only.has(String(i))) continue;
  psql("checkpoint");
  psql(`select ${X}.pg_stat_statements_reset()`);
  await fetch(`${GATE}/_reset`);
  await sleep(1200);
  const a = snap();
  const t0 = Date.now();
  const run = step.node
    ? spawnSync(process.execPath, [step.node], { cwd: ENGINE, env: { ...ENV, GATE }, encoding: "utf8", maxBuffer: 64 * 1024 * 1024 })
    : spawnSync(process.execPath, [path.join(ENGINE, "forusers.mjs"), step.script], { cwd: ENGINE, env: { ...ENV, ...step.env }, encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
  const wall = Date.now() - t0;
  await sleep(1500);
  const b = snap();
  const gate = await (await fetch(`${GATE}/_stats`)).json();
  const wal = Number(psql(`select pg_wal_lsn_diff('${b.lsn}', '${a.lsn}')`));
  const ss = psql(`select coalesce(sum(calls),0), coalesce(round(sum(total_exec_time)::numeric,1),0), coalesce(sum(rows),0), coalesce(sum(shared_blks_hit),0), coalesce(sum(shared_blks_read),0), coalesce(sum(temp_blks_written),0), coalesce(sum(wal_bytes),0)
    from ${X}.pg_stat_statements s join pg_roles r on r.oid = s.userid where s.dbid = (select oid from pg_database where datname = current_database()) and r.rolname <> 'postgres' and s.toplevel`).split("|").map(Number);
  const top = psql(`select round(total_exec_time::numeric,1) || ' ms | ' || calls || ' calls | ' || rows || ' rows | temp ' || temp_blks_written || ' | ' || regexp_replace(left(query, 220), '\\s+', ' ', 'g')
    from ${X}.pg_stat_statements s join pg_roles r on r.oid = s.userid where s.dbid = (select oid from pg_database where datname = current_database()) and r.rolname <> 'postgres' and s.toplevel order by total_exec_time desc limit 6`).split("\n");
  const state = psql(`select string_agg(concat_ws('|', id, status, fit_rank, skip_reason, distance_miles, round(lat::numeric, 4), round(lon::numeric, 4), location, remote, score), E'\\n' order by id) from public.jobs`);
  fs.writeFileSync(path.join(OUT, `state-${i}.txt`), state);
  fs.writeFileSync(path.join(OUT, `out-${i}.txt`), `${run.stdout}\n--- stderr ---\n${run.stderr}`);
  const r = {
    step: i, name: step.name, exit: run.status, wallMs: wall,
    requests: gate.requests, byMethod: gate.byMethod, rows: gate.rows, bytesOut: gate.bytesOut, bytesIn: gate.bytesIn, signIns: gate.signIns, refreshes: gate.refreshes, errors: gate.errors,
    stmtCalls: ss[0], stmtMs: ss[1], stmtRows: ss[2], blksHit: ss[3], blksRead: ss[4], tempBlks: ss[5], stmtWal: ss[6],
    tempFiles: b.tf - a.tf, tempBytes: b.tb - a.tb, walBytes: wal,
    stateHash: crypto.createHash("sha256").update(state).digest("hex").slice(0, 16),
    byTable: gate.byTable, top,
  };
  results.push(r);
  console.log(`step ${i}: ${step.name}: exit ${r.exit}, ${r.requests} requests, ${r.rows} rows, ${(r.bytesOut / 1048576).toFixed(2)} MiB out, ${r.signIns} sign-ins, statements ${r.stmtMs} ms, temp ${r.tempFiles} files ${(r.tempBytes / 1048576).toFixed(2)} MiB, WAL ${(r.walBytes / 1048576).toFixed(2)} MiB, state ${r.stateHash}`);
}
fs.writeFileSync(path.join(OUT, "results.json"), JSON.stringify(results, null, 2));
process.exit(0);
