// ren/sys: assesslane.e2e.mjs was run by nothing (pre-flight P3-B). This brings up what it asks for and runs it:
// a database with the production structure and every migration (built by the caller: ASSESS_DB), PostgREST on it,
// and the end-to-end tests' stand-in sign-in (loadtest/e2e/gateway.mjs) holding its made-up owner and two made-up people. Nothing
// leaves the machine; nothing real is reached. The file's own "skipped" is a failure here: skipped is never passed.
//
//   ASSESS_DB=assess_x PGHOST=... PGPORT=... POSTGREST_BIN=... node loadtest/assesslane.run.mjs
import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const DB = process.env.ASSESS_DB || "assess_x";
const PGH = process.env.PGHOST || "localhost";
const PGP = process.env.PGPORT || "5432";
const PGRST_PORT = Number(process.env.ASSESS_PGRST_PORT || 3741);
const GATE_PORT = Number(process.env.ASSESS_GATE_PORT || 56773);
const SECRET = "assess-isolated-only-secret-not-a-real-one-0123456789";
const BIN = process.env.POSTGREST_BIN || "postgrest";
const OUT = fs.mkdtempSync(path.join(os.tmpdir(), "assesslane-"));
const host = PGH.startsWith("/") ? "127.0.0.1" : PGH;
fs.writeFileSync(path.join(OUT, "users.json"), JSON.stringify([
  { id: "00000000-0000-4000-8000-0000000000c0", email: "lane-owner@example.test", password: "owner-local" },
  { id: "00000000-0000-4000-8000-0000000000a1", email: "lane-alpha@example.test", password: "alpha-local" },
  { id: "00000000-0000-4000-8000-0000000000b2", email: "lane-bravo@example.test", password: "bravo-local" },
]));
fs.writeFileSync(path.join(OUT, "pgrst.conf"), `db-uri = "postgres://authenticator:${process.env.ASSESS_AUTH_PASSWORD || "x"}@${host}:${PGP}/${DB}"\ndb-schemas = "public"\ndb-anon-role = "anon"\njwt-secret = "${SECRET}"\nserver-port = ${PGRST_PORT}\ndb-pool = 4\ndb-max-rows = 1000\n`);
const procs = [];
const start = (cmd, args, env = {}) => { const p = spawn(cmd, args, { env: { ...process.env, ...env }, stdio: "ignore" }); procs.push(p); return p; };
const stop = () => { for (const p of procs) p.kill("SIGKILL"); };
process.on("exit", stop);
start(BIN, [path.join(OUT, "pgrst.conf")]);
start(process.execPath, [path.join(ROOT, "loadtest/e2e/gateway.mjs")], { JWT_SECRET: SECRET, GATEWAY_USERS: path.join(OUT, "users.json"), GATEWAY_PORT: String(GATE_PORT), PGRST_URL: `http://127.0.0.1:${PGRST_PORT}` });
const GATE = `http://127.0.0.1:${GATE_PORT}`;
let up = false;
for (let i = 0; i < 150 && !up; i++) {
  up = await fetch(`${GATE}/rest/v1/`).then((r) => r.status < 500, () => false);
  if (!up) await new Promise((r) => setTimeout(r, 200));
}
if (!up) { console.log("assesslane: the stack did not come up"); process.exit(1); }
const r = spawnSync(process.execPath, ["assesslane.e2e.mjs"], { cwd: ROOT, encoding: "utf8", env: { ...process.env, E2E_REST_URL: GATE, E2E_DB: DB, PGHOST: PGH, PGPORT: PGP } });
const said = `${r.stdout ?? ""}${r.stderr ?? ""}`;
process.stdout.write(said);
const skipped = /skipped/i.test(said);
if (skipped) console.log("assesslane: the file skipped itself, which is a failure here");
stop();
process.exit(r.status === 0 && !skipped ? 0 : 1);
