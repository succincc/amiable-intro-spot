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
//
// The stack itself is stack.mjs (its addresses movable with E2E_DB and
// E2E_*_PORT); the certification scenarios are scenarios.mjs.
import { spawnSync } from "node:child_process";
import os from "node:os";
import { ROOT, SECRET, REST, psql, sleep, stack as stackOf, round, check as checkOf, stopAll, stopRound, portalGet } from "./stack.mjs";
import { peopleSql } from "./realpeople.mjs";

const SIZES = (process.argv[2] || "2,5,10,20,30").split(",").map(Number);
const PER = Number(process.argv[3] || 4);
// The ordinary posting's form (pre-flight P1-B): with production's migrations (E2E_MIGRATIONS=1, the certification
// run) it is the realistic one (realform.mjs: two pages, profile fields, work history, education, the questions
// production forms ask), every person seeded as one who confirmed their facts and statements (realpeople.mjs), and
// "every ordinary posting applied" is then held as a fault when it is not so. On the bare baseline structure the
// review's record does not exist, nobody can have confirmed anything, and the plain form stands (said in the output).
const REALISTIC = process.env.E2E_MIGRATIONS === "1" && process.env.E2E_PLAIN_FORM !== "1";
process.env.PORTAL_PLAIN = REALISTIC ? "0" : "1";
const stack = (n) => stackOf(n, PER, REALISTIC ? { extraSql: peopleSql(n) } : {});
// The per-person tally is the scenarios' (scenarios.mjs); not printed here.
const check = async (n) => { const { perPerson: _, ...c } = await checkOf(n); return c; };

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
  const out = { ...c, form: REALISTIC ? "realistic" : "plain", sideBySide: Number(process.env.E2E_PARALLEL || 3), roundSeconds: Math.round(r.ms / 1000), exit: r.code, applicationsPerMinute: Number((c.sent / (r.ms / 60000)).toFixed(1)), peakMemoryMB: peakMB };
  // On the realistic form, with everyone confirmed: an ordinary posting not applied is a fault, and so is a form the employer refused as incomplete.
  if (REALISTIC) { out.refusedIncomplete = (await portalGet("/_incomplete").catch(() => [])).length; out.ordinaryNotApplied = c.ordinary - c.ordinaryApplied; }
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
    env: { ...process.env, E2E_REST_URL: REST, E2E_JWT_SECRET: SECRET, E2E_PEOPLE: String(n), GEMINI_API_KEY: "", GROQ_API_KEY: "", NO_COLOR: "1", FORCE_COLOR: "0" },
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

// What cannot wait (src/lib/comms.e2e.test.ts), on a fresh stack of the same
// size (the mail pipeline's own mail would otherwise be read as this test's):
// each person's urgent mail recorded under them, told once, reminded twice at
// most, and the database's own refusals. On a structure without the
// communication migrations it checks that the pass does nothing.
{
  const n = Math.max(...SIZES);
  await stack(n);
  const t0 = Date.now();
  const v = spawnSync("npx", ["vitest", "run", "src/lib/comms.e2e.test.ts"], {
    cwd: ROOT, encoding: "utf8",
    env: { ...process.env, E2E_REST_URL: REST, E2E_JWT_SECRET: SECRET, E2E_PEOPLE: String(n), GEMINI_API_KEY: "", GROQ_API_KEY: "", NO_COLOR: "1", FORCE_COLOR: "0" },
  });
  const said = `${v.stdout}\n${v.stderr}`.replace(/\u001b\[[0-9;]*m/g, "");
  const passed = Number((said.match(/Tests\s+(?:\d+ failed \| )?(\d+) passed/) ?? [])[1] ?? 0);
  const failed = Number((said.match(/Tests\s+(\d+) failed/) ?? [])[1] ?? 0);
  const out = { test: "what cannot wait", people: n, checksPassed: passed, checksFailed: failed, seconds: Math.round((Date.now() - t0) / 1000), exit: v.status };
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
    const subs = await portalGet("/_stats").catch(() => []);
    if (subs.length >= 1) break;
    await sleep(250);
  }
  stopRound(round.last);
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
const bad = results.filter((r) => r.ordinaryNotApplied || r.refusedIncomplete || r.sentTwice || r.mailFailed || r.inHandAfter91Minutes || r.wrongPersonsDetails || r.sentWithoutResume || r.recordedAppliedButNotReceived || r.humanChecks?.recordedSent || r.broken?.recordedSent);
console.log(bad.length ? `end to end: ${bad.length} result(s) with a fault` : `end to end (${REALISTIC ? "realistic form, every ordinary posting applied" : "plain form"}): no posting sent twice, no person's details on another's, nothing behind a check or broken recorded as sent`);
process.exit(bad.length ? 1 : 0);
