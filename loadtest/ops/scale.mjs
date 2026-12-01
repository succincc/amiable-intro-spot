// The watchdog and the registry at production scale, isolated (fc/ops): the
// database-efficiency benchmark's seeded workload (loadtest/dbe/seed.sql: two
// synthetic people, about 6.5k queued postings, a 30-day record) copied into
// OPS_DB, PostgREST and the counting gate in front, nothing leaving the
// machine. Report only (nothing written). Prints the gate's counts and the
// wall time of each, for the production slot's estimate.
//
//   node loadtest/ops/scale.mjs
import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, "../..");
const PGH = process.env.OPS_PGHOST || "/var/tmp/dbe-pg";
const PGP = process.env.OPS_PGPORT || "5491";
const DB = process.env.OPS_DB || "ops_scale";
const TPL = process.env.OPS_TEMPLATE || "dbe_seeded";
const PGRST_PORT = Number(process.env.OPS_PGRST_PORT || 3107);
const GATE_PORT = Number(process.env.OPS_GATE_PORT || 54398);
const SECRET = "ops-isolated-only-secret-not-a-real-one-0123456789";
const OUT = path.join(process.env.OPS_OUT || path.join(ROOT, "loadtest/ops/results"), "scale");
fs.mkdirSync(OUT, { recursive: true });
const PGRST_BIN = process.env.POSTGREST_BIN || "/tmp/claude-0/-home-user-ApplyPilot/a3587e5d-be5a-5f37-8783-e3d1b21dc900/scratchpad/pgrst/postgrest";
const psqlIn = (db, sql) => {
  const r = spawnSync("psql", ["-h", PGH, "-p", PGP, "-U", "postgres", "-d", db, "-qtA", "-v", "ON_ERROR_STOP=1", "-c", sql], { encoding: "utf8" });
  if (r.status !== 0) throw new Error(`psql: ${(r.stderr || r.stdout).slice(0, 300)}`);
  return r.stdout.trim();
};
const USERS = [
  { id: "00000000-0000-4000-8000-0000000000d1", email: "dbe-owner@example.test", password: "synthetic-dbe-1" },
  { id: "00000000-0000-4000-8000-0000000000d2", email: "dbe-member@example.test", password: "synthetic-dbe-2" },
];
fs.writeFileSync(path.join(OUT, "users.json"), JSON.stringify(USERS));
psqlIn("postgres", `drop database if exists ${DB} with (force)`);
psqlIn("postgres", `create database ${DB} template ${TPL}`);
const eligible = psqlIn(DB, "select user_id || ':' || count(*) from public.jobs where status in ('queued','applying','needs_help') and applied_at is null group by user_id order by 1");
fs.writeFileSync(path.join(OUT, "pgrst.conf"), `db-uri = "postgres://authenticator:${process.env.OPS_AUTH_PASSWORD || "x"}@127.0.0.1:${PGP}/${DB}"\ndb-schemas = "public"\ndb-anon-role = "anon"\njwt-secret = "${SECRET}"\nserver-port = ${PGRST_PORT}\ndb-pool = 4\ndb-max-rows = 1000\n`);
const procs = [];
const start = (cmd, args, env) => { const p = spawn(cmd, args, { env: { ...process.env, ...env }, stdio: ["ignore", "ignore", "pipe"] }); p.stderr.pipe(fs.createWriteStream(path.join(OUT, `${path.basename(cmd)}.err`), { flags: "a" })); procs.push(p); return p; };
process.on("exit", () => { for (const p of procs) p.kill("SIGKILL"); });
start(PGRST_BIN, [path.join(OUT, "pgrst.conf")]);
start(process.execPath, [path.join(ROOT, "loadtest/dbe/gate.mjs")], { JWT_SECRET: SECRET, GATEWAY_USERS: path.join(OUT, "users.json"), GATEWAY_PORT: String(GATE_PORT), PGRST_URL: `http://127.0.0.1:${PGRST_PORT}` });
const GATE = `http://127.0.0.1:${GATE_PORT}`;
for (let i = 0; ; i++) {
  if (await fetch(`${GATE}/rest/v1/`).then((r) => r.status < 500).catch(() => false)) break;
  if (i > 100) throw new Error("the stack did not come up");
  await new Promise((r) => setTimeout(r, 200));
}
const ENV = { ...process.env, SUPABASE_URL: GATE, SUPABASE_ANON_KEY: "ops-isolated", APPLYPILOT_EMAIL: USERS[0].email, APPLYPILOT_PASSWORD: USERS[0].password, NODE_OPTIONS: `--import ${path.join(ROOT, "loadtest/dbe/offline.mjs")}`, GH_TOKEN: "", GITHUB_TOKEN: "", GITHUB_STEP_SUMMARY: "" };
const out = { eligible_rows_by_person: eligible.split("\n").map((l) => Number(l.split(":")[1])) };
for (const [name, args, env] of [["watchdog", ["forusers.mjs", "watchdog.mjs"], { AP_DB_MAX_REQUESTS: "60" }], ["maintreg", ["--import", "./quiet.mjs", "--import", "./dbuse.mjs", "maintreg.mjs", "--daily"], { AP_DB_MAX_REQUESTS: "600" }]]) {
  await fetch(`${GATE}/_reset`);
  const t0 = Date.now();
  const r = spawnSync(process.execPath, args, { cwd: ROOT, env: { ...ENV, ...env }, encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
  const g = await (await fetch(`${GATE}/_stats`)).json();
  fs.writeFileSync(path.join(OUT, `${name}.txt`), `${r.stdout}\n--- stderr ---\n${r.stderr}`);
  out[name] = { exit: r.status, wallMs: Date.now() - t0, requests: g.requests, byMethod: g.byMethod, rows: g.rows, kbIn: Math.round(g.bytesIn / 1024), signIns: g.signIns, written: (g.byMethod.PATCH ?? 0) + (g.byMethod.POST ?? 0) };
}
console.log(JSON.stringify(out, null, 1));
process.exit(out.watchdog.exit === 0 && out.maintreg.exit === 0 ? 0 : 1);
