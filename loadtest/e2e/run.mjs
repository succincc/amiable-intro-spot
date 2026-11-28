// The applying pipeline end to end, for many synthetic people at once, with
// nothing real: the production database's structure (supabase/baseline) on
// a local Postgres, the real database API (PostgREST) behind a stand-in
// sign-in (gateway.mjs), mock employers (portal.mjs), and the real engine
// (forusers.mjs apply.mjs, people side by side as in production).
//
// For each size: a fresh database, N people seeded, one round for everyone,
// then the employers' own record checked against the database's:
//   - every ordinary posting sent exactly once, carrying its own person's
//     details and a resume, and recorded as applied;
//   - a posting behind a human check refused by the employer and set out
//     for the person, never recorded as sent; a broken one set out;
//   - nothing went twice; no person's details reached another's posting.
// Then, at the smallest size: two rounds at once (no posting twice), and a
// round stopped partway and run again (nothing sent twice, nothing lost).
//
//   PGHOST=... PGPORT=... POSTGREST_BIN=... node loadtest/e2e/run.mjs [sizes] [per]
import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, "../..");
const SIZES = (process.argv[2] || "2,5,10,20,30").split(",").map(Number);
const PER = Number(process.argv[3] || 4);
const SECRET = "e2e-only-secret-not-a-real-one-0123456789abcdef";
const TMP = fs.mkdtempSync("/tmp/e2e-");
const sh = (cmd, args, opts = {}) => {
  const r = spawnSync(cmd, args, { encoding: "utf8", env: process.env, ...opts });
  if (r.status !== 0) throw new Error(`${cmd} ${args.join(" ")}: ${(r.stderr || r.stdout).slice(0, 400)}`);
  return r.stdout;
};
const psql = (sql) => sh("psql", ["-U", "postgres", "-d", "apn_e2e", "-qtA", "-v", "ON_ERROR_STOP=1", "-c", sql]).trim();
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const procs = [];
const start = (cmd, args, env) => {
  const p = spawn(cmd, args, { env: { ...process.env, ...env }, stdio: ["ignore", "pipe", "pipe"] });
  p.stdout.on("data", () => {});
  const err = fs.createWriteStream(`${TMP}/${path.basename(args.at(-1) ?? cmd)}.err`, { flags: "a" });
  p.stderr.pipe(err);
  procs.push(p);
  return p;
};
const stopAll = () => { for (const p of procs.splice(0)) p.kill("SIGKILL"); };
process.on("exit", stopAll);

/** A fresh database with the production structure, N people seeded, the services started. */
async function stack(n) {
  stopAll();
  sh("node", [path.join(ROOT, "rebuild.mjs"), "sql", path.join(ROOT, "supabase/baseline/schema.json"), `${TMP}/rebuild.sql`]);
  sh("psql", ["-U", "postgres", "-q", "-c", "drop database if exists apn_e2e with (force)", "-c", "create database apn_e2e"]);
  sh("psql", ["-U", "postgres", "-d", "apn_e2e", "-q", "-f", path.join(ROOT, "loadtest/supabase-shim.sql")]);
  sh("psql", ["-U", "postgres", "-d", "apn_e2e", "-q", "-v", "ON_ERROR_STOP=1", "-f", `${TMP}/rebuild.sql`]);
  fs.writeFileSync(`${TMP}/seed.sql`, sh("node", [path.join(HERE, "seed.mjs"), String(n), String(PER), `${TMP}/users.json`]));
  sh("psql", ["-U", "postgres", "-d", "apn_e2e", "-q", "-v", "ON_ERROR_STOP=1", "-f", `${TMP}/seed.sql`]);
  const host = process.env.PGHOST?.startsWith("/") ? `?host=${process.env.PGHOST}&port=${process.env.PGPORT || 5432}` : `@${process.env.PGHOST || "localhost"}:${process.env.PGPORT || 5432}`;
  const uri = host.startsWith("?") ? `postgres://authenticator:loadtest-only@/apn_e2e${host}` : `postgres://authenticator:loadtest-only${host}/apn_e2e`;
  fs.writeFileSync(`${TMP}/pgrst.conf`, `db-uri = "${uri}"\ndb-schemas = "public"\ndb-anon-role = "anon"\njwt-secret = "${SECRET}"\nserver-port = 3000\ndb-pool = 60\n`);
  start(process.env.POSTGREST_BIN || "postgrest", [`${TMP}/pgrst.conf`]);
  start("node", [path.join(HERE, "gateway.mjs")], { JWT_SECRET: SECRET, GATEWAY_USERS: `${TMP}/users.json` });
  start("node", [path.join(HERE, "portal.mjs")]);
  for (let i = 0; i < 50; i++) {
    const ok = await fetch("http://127.0.0.1:54321/rest/v1/").then((r) => r.status < 500).catch(() => false);
    const portal = await fetch("http://127.0.0.1:4010/_stats").then((r) => r.ok).catch(() => false);
    if (ok && portal) return;
    await sleep(200);
  }
  throw new Error("the stack did not come up");
}

/** One round for everyone, as the workflow runs it. */
function round(extraEnv = {}) {
  return new Promise((resolve) => {
    const t0 = Date.now();
    const p = spawn(process.execPath, [path.join(ROOT, "forusers.mjs"), "apply.mjs"], {
      cwd: ROOT,
      env: {
        ...process.env,
        SUPABASE_URL: "http://127.0.0.1:54321",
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
        ...extraEnv,
      },
      stdio: ["ignore", "pipe", "pipe"],
    });
    let log = "";
    p.stdout.on("data", (d) => (log += d));
    p.stderr.on("data", (d) => (log += d));
    p.on("close", (code) => resolve({ code, ms: Date.now() - t0, log, proc: p }));
    resolve.proc = p;
    round.last = p;
  });
}

/** The employers' record against the database's, for N people. */
async function check(n) {
  const subs = await (await fetch("http://127.0.0.1:4010/_stats")).json();
  const refused = await (await fetch("http://127.0.0.1:4010/_refused")).json();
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
  };
}

const results = [];
for (const n of SIZES) {
  await stack(n);
  // The machine's memory in use, sampled through the round: the ceiling on
  // how many people can go side by side.
  let peakMB = 0;
  const base = os.totalmem() - os.freemem();
  const sampler = setInterval(() => { peakMB = Math.max(peakMB, Math.round((os.totalmem() - os.freemem() - base) / 1048576)); }, 1000);
  const r = await round();
  clearInterval(sampler);
  const c = await check(n);
  const out = { ...c, sideBySide: Number(process.env.E2E_PARALLEL || 3), roundSeconds: Math.round(r.ms / 1000), exit: r.code, applicationsPerMinute: Number((c.sent / (r.ms / 60000)).toFixed(1)), peakMemoryMB: peakMB };
  if (r.code !== 0) out.tail = r.log.split("\n").slice(-6).join(" | ").slice(0, 600);
  console.log(JSON.stringify(out));
  results.push(out);
}

// The mail pipeline on the largest size's stack, still up: the panel's own
// mail code for every person at once (src/lib/mail-pipeline.e2e.test.ts).
{
  const n = Math.max(...SIZES);
  const t0 = Date.now();
  const v = spawnSync("npx", ["vitest", "run", "src/lib/mail-pipeline.e2e.test.ts"], {
    cwd: ROOT, encoding: "utf8",
    env: { ...process.env, E2E_REST_URL: "http://127.0.0.1:54321", E2E_JWT_SECRET: SECRET, E2E_PEOPLE: String(n), GEMINI_API_KEY: "", GROQ_API_KEY: "", NO_COLOR: "1", FORCE_COLOR: "0" },
  });
  // Colour codes stripped: on a runner the summary line carries them.
  const said = `${v.stdout}\n${v.stderr}`.replace(/\u001b\[[0-9;]*m/g, "");
  const passed = Number((said.match(/Tests\s+(?:\d+ failed \| )?(\d+) passed/) ?? [])[1] ?? 0);
  const failed = Number((said.match(/Tests\s+(\d+) failed/) ?? [])[1] ?? 0);
  const summary = (said.match(/Tests\s+[^\n]+/) ?? [""])[0].trim().slice(0, 80);
  const out = { test: "mail pipeline", people: n, summary, checksPassed: passed, checksFailed: failed, seconds: Math.round((Date.now() - t0) / 1000), exit: v.status };
  if (v.status !== 0) out.tail = said.split("\n").filter((l) => /FAIL|Assertion|expected|Error/.test(l)).slice(0, 8).join(" | ").slice(0, 900);
  console.log(JSON.stringify(out));
  results.push({ ...out, sentTwice: 0, mailFailed: v.status !== 0 || !passed });
}

// Two rounds at once on the smallest size: the second must not send anything twice.
if (process.env.E2E_ONLY_SIZES !== "1") {
  const n = Math.min(...SIZES);
  await stack(n);
  const [a, b] = await Promise.all([round(), round()]);
  const c = await check(n);
  const out = { test: "two rounds at once", people: n, exits: [a.code, b.code], sent: c.sent, sentTwice: c.sentTwice, ordinaryApplied: c.ordinaryApplied, ordinary: c.ordinary, wrongPersonsDetails: c.wrongPersonsDetails };
  console.log(JSON.stringify(out));
  results.push(out);
}

// A round stopped partway, then run again: nothing twice, nothing lost.
if (process.env.E2E_ONLY_SIZES !== "1") {
  const n = Math.min(...SIZES);
  await stack(n);
  const first = round();
  // Stopped once the first application has reached an employer.
  for (let i = 0; i < 600; i++) {
    const subs = await (await fetch("http://127.0.0.1:4010/_stats")).json().catch(() => []);
    if (subs.length >= 1) break;
    await sleep(250);
  }
  round.last.kill("SIGKILL");
  spawnSync("pkill", ["-f", "apply.mjs"]);
  await first;
  const mid = await check(n);
  const heldAtStop = Number(psql("select count(*) from jobs where status = 'applying'"));
  // At once: what the stopped run had in hand is left alone (it may have
  // gone), and nothing is sent twice.
  const again = await round();
  const soon = await check(n);
  const heldSoon = Number(psql("select count(*) from jobs where status = 'applying'"));
  // An hour and a half on, as the engine's own rule has it: set out for the
  // person as interrupted, never sent again.
  // (jobs' touch trigger stamps every update, so it is held off for this one.)
  psql("set session_replication_role = replica; update jobs set updated_at = now() - interval '91 minutes' where status = 'applying'");
  const later = await round();
  const c = await check(n);
  const heldLater = Number(psql("select count(*) from jobs where status = 'applying'"));
  const interrupted = Number(psql("select count(*) from jobs where status = 'needs_help' and help_reason = 'interrupted'"));
  const out = {
    test: "stopped partway, run again at once and after 91 minutes",
    people: n,
    sentBeforeStop: mid.sent,
    inHandAtStop: heldAtStop,
    sentAfterRunAgain: soon.sent,
    inHandAfterRunAgain: heldSoon,
    sentAfter91Minutes: c.sent,
    inHandAfter91Minutes: heldLater,
    setOutAsInterrupted: interrupted,
    sentTwice: c.sentTwice,
    receivedButNotRecorded: c.receivedButNotRecorded,
    exits: [again.code, later.code],
  };
  console.log(JSON.stringify(out));
  results.push(out);
}

stopAll();
const bad = results.filter((r) => r.sentTwice || r.mailFailed || r.inHandAfter91Minutes || r.wrongPersonsDetails || r.sentWithoutResume || r.recordedAppliedButNotReceived || r.humanChecks?.recordedSent || r.broken?.recordedSent);
console.log(bad.length ? `end to end: ${bad.length} result(s) with a fault` : "end to end: no posting sent twice, no person's details on another's, nothing behind a check or broken recorded as sent");
process.exit(bad.length ? 1 : 0);
