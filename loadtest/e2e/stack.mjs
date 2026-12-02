// The end-to-end stack, shared by run.mjs and scenarios.mjs: a fresh
// database with the production structure, N synthetic people seeded, the
// real database API (PostgREST) behind the stand-in sign-in (gateway.mjs),
// the mock employers (portal.mjs), and one round of the real engine
// (forusers.mjs apply.mjs). Nothing real anywhere.
//
// The addresses default to the ones the harness has always used; each can be
// moved (E2E_DB, E2E_GATEWAY_PORT, E2E_PGRST_PORT, E2E_PORTAL_PORT) so two
// copies of the harness can share one machine and one Postgres.
import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

export const HERE = path.dirname(fileURLToPath(import.meta.url));
export const ROOT = path.resolve(HERE, "../..");
export const SECRET = "e2e-only-secret-not-a-real-one-0123456789abcdef";
export const DB = process.env.E2E_DB || "apn_e2e";
export const GATEWAY_PORT = Number(process.env.E2E_GATEWAY_PORT || 54321);
export const PGRST_PORT = Number(process.env.E2E_PGRST_PORT || 3000);
export const PORTAL_PORT = Number(process.env.E2E_PORTAL_PORT || 4010);
export const REST = `http://127.0.0.1:${GATEWAY_PORT}`;
export const PORTAL = `http://127.0.0.1:${PORTAL_PORT}`;
export const TMP = fs.mkdtempSync("/tmp/e2e-");

export const sh = (cmd, args, opts = {}) => {
  const r = spawnSync(cmd, args, { encoding: "utf8", env: process.env, maxBuffer: 256 * 1024 * 1024, ...opts });
  if (r.status !== 0) throw new Error(`${cmd} ${args.join(" ")}: ${(r.stderr || r.stdout).slice(0, 400)}`);
  return r.stdout;
};
export const psqlIn = (db, sql) => sh("psql", ["-U", "postgres", "-d", db, "-qtA", "-v", "ON_ERROR_STOP=1", "-c", sql]).trim();
export const psql = (sql) => psqlIn(DB, sql);
export const psqlFile = (file, db = DB) => sh("psql", ["-U", "postgres", "-d", db, "-q", "-v", "ON_ERROR_STOP=1", "-f", file]);
export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
export const portalGet = async (p) => (await fetch(`${PORTAL}${p}`)).json();

const procs = [];
const start = (cmd, args, env) => {
  const p = spawn(cmd, args, { env: { ...process.env, ...env }, stdio: ["ignore", "pipe", "pipe"] });
  p.stdout.on("data", () => {});
  const err = fs.createWriteStream(`${TMP}/${path.basename(args.at(-1) ?? cmd)}.err`, { flags: "a" });
  p.stderr.pipe(err);
  procs.push(p);
  return p;
};
export const stopAll = () => {
  const gone = [];
  for (const p of procs.splice(0)) {
    if (p.exitCode === null && p.signalCode === null) gone.push(new Promise((r) => p.once("exit", r)));
    p.kill("SIGKILL");
  }
  return Promise.all(gone);
};
/** Until nothing answers on a port: a service just stopped can hold it a moment longer. */
async function portFree(port) {
  for (let i = 0; i < 50; i++) {
    const busy = await fetch(`http://127.0.0.1:${port}/`, { signal: AbortSignal.timeout(500) }).then(() => true, (e) => !/ECONNREFUSED/.test(String(e?.cause?.code ?? e?.cause ?? e)));
    if (!busy) return;
    await sleep(200);
  }
}
process.on("exit", stopAll);

/** The connection string PostgREST (or anything else) uses for a database. */
export function dbUri(db = DB, role = "authenticator", password = "loadtest-only") {
  const host = process.env.PGHOST?.startsWith("/") ? `?host=${process.env.PGHOST}&port=${process.env.PGPORT || 5432}` : `@${process.env.PGHOST || "localhost"}:${process.env.PGPORT || 5432}`;
  return host.startsWith("?") ? `postgres://${role}:${password}@/${db}${host}` : `postgres://${role}:${password}${host}/${db}`;
}

/** PostgREST, the gateway and the portal, against `db`; resolves once all three answer. */
export async function services(db = DB, portalEnv = {}) {
  await stopAll();
  for (const port of [PGRST_PORT, GATEWAY_PORT, PORTAL_PORT]) await portFree(port);
  fs.writeFileSync(`${TMP}/pgrst.conf`, `db-uri = "${dbUri(db)}"\ndb-schemas = "public"\ndb-anon-role = "anon"\njwt-secret = "${SECRET}"\nserver-port = ${PGRST_PORT}\ndb-pool = 60\n`);
  start(process.env.POSTGREST_BIN || "postgrest", [`${TMP}/pgrst.conf`]);
  start("node", [path.join(HERE, "gateway.mjs")], { JWT_SECRET: SECRET, GATEWAY_USERS: `${TMP}/users.json`, GATEWAY_PORT: String(GATEWAY_PORT), PGRST_URL: `http://127.0.0.1:${PGRST_PORT}` });
  // The ordinary posting's form: the realistic one (realform.mjs) where the caller asks for it (PORTAL_PLAIN=0: the
  // size tests with production's migrations, the fresh-person scenario); the plain one for a test of the machinery.
  start("node", [path.join(HERE, "portal.mjs")], { PORTAL_PORT: String(PORTAL_PORT), PORTAL_PLAIN: process.env.PORTAL_PLAIN ?? "1", ...portalEnv });
  for (let i = 0; i < 50; i++) {
    const ok = await fetch(`${REST}/rest/v1/`).then((r) => r.status < 500).catch(() => false);
    const portal = await fetch(`${PORTAL}/_stats`).then((r) => r.ok).catch(() => false);
    if (ok && portal) return;
    await sleep(200);
  }
  throw new Error("the stack did not come up");
}

/** A fresh database with the production structure, N people seeded (PER postings each), the services started. */
export async function stack(n, per, { extraSql = "", portalEnv = {} } = {}) {
  await stopAll();
  sh("node", [path.join(ROOT, "rebuild.mjs"), "sql", path.join(ROOT, "supabase/baseline/schema.json"), `${TMP}/rebuild.sql`]);
  sh("psql", ["-U", "postgres", "-q", "-c", `drop database if exists ${DB} with (force)`, "-c", `create database ${DB}`]);
  sh("psql", ["-U", "postgres", "-d", DB, "-q", "-f", path.join(ROOT, "loadtest/supabase-shim.sql")]);
  psqlFile(`${TMP}/rebuild.sql`);
  // E2E_MIGRATIONS=1: every migration since the baseline first, as production
  // has them (plus any held one in the folder: to certify it before it is applied).
  if (process.env.E2E_MIGRATIONS === "1") {
    // E2E_WITHOUT: migrations left out by timestamp, comma-separated (deployment compatibility: the engine on a
    // database where the newest migrations are on main and not yet applied, as production stands). Only a trailing
    // run of migrations may be left out: an earlier one left out would be a structure production never had.
    const all = fs.readdirSync(path.join(ROOT, "supabase/migrations")).filter((f) => f.endsWith(".sql") && f >= "20261128060000").sort();
    const without = String(process.env.E2E_WITHOUT ?? "").split(",").map((x) => x.trim()).filter(Boolean);
    const left = all.filter((f) => without.some((w) => f.startsWith(w)));
    if (without.length && (left.length !== without.length || left.join() !== all.slice(-left.length).join())) throw new Error(`E2E_WITHOUT must name the newest migrations only, each once (${left.length} of ${without.length} matched)`);
    if (left.length) console.log(`  stack: ${all.length - left.length} of ${all.length} migrations applied; left out as production has them: ${left.map((f) => f.slice(0, 14)).join(", ")}`);
    fs.writeFileSync(`${TMP}/migrations.sql`, all.filter((f) => !left.includes(f))
      .map((f) => fs.readFileSync(path.join(ROOT, "supabase/migrations", f), "utf8")).join("\n"));
    psqlFile(`${TMP}/migrations.sql`);
  }
  fs.writeFileSync(`${TMP}/seed.sql`, sh("node", [path.join(HERE, "seed.mjs"), String(n), String(per), `${TMP}/users.json`], { env: { ...process.env, PORTAL_URL: PORTAL } }));
  psqlFile(`${TMP}/seed.sql`);
  // E2E_FIT_RANK=1: a spread of fit adjustments (-3..3) on every posting, so the claim's fit order is exercised.
  if (process.env.E2E_FIT_RANK === "1") {
    // The ranking migration (20261202130000) is among the migrations: applied here when they were not.
    if (process.env.E2E_MIGRATIONS !== "1") psqlFile(path.join(ROOT, "supabase/migrations/20261202130000_fit_rank_order.sql"));
    fs.writeFileSync(`${TMP}/fit.sql`, "update public.jobs set fit_rank = ((abs(hashtext(id::text)) % 601) - 300) / 100.0;");
    psqlFile(`${TMP}/fit.sql`);
  }
  if (extraSql) {
    fs.writeFileSync(`${TMP}/extra.sql`, extraSql);
    psqlFile(`${TMP}/extra.sql`);
  }
  await services(DB, portalEnv);
}

/** The environment one round runs in, as the workflow runs it. */
export function roundEnv(extraEnv = {}) {
  return {
    ...process.env,
    SUPABASE_URL: REST,
    SUPABASE_ANON_KEY: "e2e",
    APPLYPILOT_EMAIL: "person1@example.test",
    APPLYPILOT_PASSWORD: "synthetic-1",
    FORUSERS_PARALLEL: process.env.E2E_PARALLEL || "3",
    FORUSERS_PARALLEL_MAX: "16",
    MAX_JOBS: "20",
    RUN_BUDGET_MIN: "30",
    GEMINI_API_KEY: "",
    GROQ_API_KEY: "",
    OPENROUTER_API_KEY: "",
    SEAL_KEY: "",
    // E2E_ENGINE=1: the cut-over path, the engine login provisioned (seed.mjs lists it).
    ...(process.env.E2E_ENGINE === "1" ? { ENGINE_EMAIL: "engine@example.test", ENGINE_PASSWORD: "synthetic-engine" } : {}),
    ...extraEnv,
  };
}

/** One round for everyone (forusers.mjs apply.mjs); `round.last` is the running process. */
export function round(extraEnv = {}) {
  return new Promise((resolve) => {
    const t0 = Date.now();
    const p = spawn(process.execPath, [path.join(ROOT, "forusers.mjs"), "apply.mjs"], {
      cwd: ROOT,
      env: roundEnv(extraEnv),
      stdio: ["ignore", "pipe", "pipe"],
    });
    let log = "";
    p.stdout.on("data", (d) => (log += d));
    p.stderr.on("data", (d) => (log += d));
    p.on("close", (code) => {
      // Kept on disk for a look by hand (E2E_KEEP_LOGS), never printed.
      if (process.env.E2E_KEEP_LOGS) fs.writeFileSync(`${TMP}/round-${(round.count = (round.count ?? 0) + 1)}.log`, log);
      resolve({ code, ms: Date.now() - t0, log, proc: p });
    });
    round.last = p;
  });
}

/** Every process on the machine: pid -> parent, start time, memory, command line. */
export function processTable() {
  const out = new Map();
  for (const d of fs.readdirSync("/proc")) {
    if (!/^\d+$/.test(d)) continue;
    try {
      const stat = fs.readFileSync(`/proc/${d}/stat`, "utf8");
      const f = stat.slice(stat.lastIndexOf(")") + 2).split(" ");
      const statm = fs.readFileSync(`/proc/${d}/statm`, "utf8").split(" ");
      const cmd = fs.readFileSync(`/proc/${d}/cmdline`, "utf8").replace(/\0/g, " ");
      out.set(Number(d), { ppid: Number(f[1]), start: f[19], rssMB: (Number(statm[1]) * 4096) / 1048576, cmd });
    } catch { /* gone */ }
  }
  return out;
}
/** The processes under `pid`, however deep. */
export function descendants(pid, table = processTable()) {
  const kids = new Map();
  for (const [p, v] of table) { if (!kids.has(v.ppid)) kids.set(v.ppid, []); kids.get(v.ppid).push(p); }
  const out = [];
  const todo = [pid];
  while (todo.length) { const p = todo.pop(); for (const k of kids.get(p) ?? []) { out.push(k); todo.push(k); } }
  return out;
}

/**
 * A round stopped partway: the runner killed outright, and each person's
 * applier under it told to stop, as `pkill -f apply.mjs` did. Only this
 * round's own: another round on the same machine is left alone.
 */
export function stopRound(p) {
  const table = processTable();
  const all = descendants(p.pid, table);
  const appliers = all.filter((x) => /apply\.mjs/.test(table.get(x)?.cmd ?? ""));
  p.kill("SIGKILL");
  for (const x of appliers) { try { process.kill(x, "SIGTERM"); } catch { /* gone */ } }
  // Everything that was under it (the appliers and their browsers), for a
  // caller that must wait until none of it can still reach the portal.
  return all;
}

/** Until none of these processes is left (or `ms` has passed): how many are left. */
export async function gone(pids, ms = 20_000) {
  const alive = () => pids.filter((x) => { try { process.kill(x, 0); return !fs.readFileSync(`/proc/${x}/stat`, "utf8").includes(") Z "); } catch { return false; } });
  const t0 = Date.now();
  while (alive().length && Date.now() - t0 < ms) await new Promise((r) => setTimeout(r, 100));
  return alive().length;
}

/** The employers' record against the database's, for N people. */
export async function check(n) {
  const subs = await portalGet("/_stats");
  const refused = await portalGet("/_refused");
  const owner = (posting) => Math.floor(Number(posting) / 1000) + 1;
  const rows = psql("select replace(user_id::text,'00000000-0000-4000-8000-','') || '|' || url || '|' || status || '|' || coalesce(help_reason,'') from jobs order by 1")
    .split("\n").filter(Boolean).map((l) => { const [u, url, status, help] = l.split("|"); return { person: Number(u), url, status, help, posting: url.match(/apply\/(\d+)/)[1] }; });
  const sentTwice = subs.length - new Set(subs.map((s) => s.posting)).size;
  const wrongPerson = subs.filter((s) => s.email !== `person${owner(s.posting)}@example.test`).length;
  const noResume = subs.filter((s) => !s.resume).length;
  const ordinary = rows.filter((r) => !/[?](captcha|broken)/.test(r.url));
  const ordinaryApplied = ordinary.filter((r) => r.status === "applied").length;
  const ordinarySent = new Set(subs.map((s) => s.posting));
  const recordedNotSent = ordinary.filter((r) => r.status === "applied" && !ordinarySent.has(r.posting)).length;
  const sentNotRecorded = ordinary.filter((r) => r.status !== "applied" && ordinarySent.has(r.posting)).length;
  const checks = rows.filter((r) => /captcha/.test(r.url));
  const broken = rows.filter((r) => /broken/.test(r.url));
  const perPerson = {};
  for (const r of ordinary) if (r.status === "applied") perPerson[r.person] = (perPerson[r.person] ?? 0) + 1;
  const counts = Object.values(perPerson);
  return {
    people: n,
    postings: rows.length,
    ordinary: ordinary.length,
    ordinaryApplied,
    peopleWithAllTheirs: counts.filter((c) => c === ordinary.length / n).length,
    sent: subs.length,
    sentTwice,
    wrongPersonsDetails: wrongPerson,
    sentWithoutResume: noResume,
    recordedAppliedButNotReceived: recordedNotSent,
    receivedButNotRecorded: sentNotRecorded,
    humanChecks: { refusedByEmployer: refused.length, setOut: checks.filter((r) => r.status === "needs_help").length, recordedSent: checks.filter((r) => r.status === "applied").length },
    broken: { setOut: broken.filter((r) => r.status === "needs_help").length, recordedSent: broken.filter((r) => r.status === "applied").length },
    perPerson,
  };
}
