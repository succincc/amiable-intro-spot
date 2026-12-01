// The database unreachable in the middle of a round, then back (fc-resilience,
// docs/RESILIENCE.md). Isolated: the throwaway Postgres, the real database
// API (PostgREST) behind the stand-in edge (gateway.mjs, which answers 522
// as the real edge does once the API behind it is gone), mock employers.
//
//   1. a round starts; once a Submit is being pressed, PostgREST is killed
//   2. that round stops early and ends non-success (degraded or suspended)
//   3. a round during the outage: suspended at once, a bounded number of
//      sign-ins (no storm), nothing sent; the breaker opens and holds every
//      workload; the health probe says down
//   4. PostgREST comes back: the probe says up, the breaker starts the
//      restoration with a canary round (at most CANARY postings), which
//      leaves what the dead round had in hand alone
//   5. ninety-one minutes on (aged in the database), the interrupted rule:
//      pressed ones set out as sent and unconfirmed, never sent again;
//      never pressed ones offered again and sent once; the lanes round
//      sends the rest
//
// Proves: no posting sent twice; none lost; in-hand postings handled by the
// interrupted rule; the round reports non-success; recovery is gradual.
//
//   PGHOST=... PGPORT=... POSTGREST_BIN=... node loadtest/e2e/outage.mjs [people]
//
// Counts only are printed: this output is public.
import "../../quiet.mjs";
import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { ROOT, HERE, TMP, REST, PORTAL, psql, sleep, stack, round, portalGet, processTable, stopAll } from "./stack.mjs";
import { probe } from "../../dbhealth.mjs";
import { atStart, duringWait, CLOSED } from "../../breaker.mjs";
import { allowed, CANARY_MAX_JOBS } from "../../restore.mjs";
import { rng } from "../../signinretry.mjs";

const N = Math.max(2, Number(process.argv[2] || 3));
const uid = (i) => `00000000-0000-4000-8000-${String(i + 1).padStart(12, "0")}`;
const q = (s) => `'${String(s).replace(/'/g, "''")}'`;
const GUARD_FILES = [
  "20261129050000_questionnaire_reconsider.sql", "20261129060000_fast_lane.sql", "20261129080000_answer_accuracy.sql",
  "20261129090000_submit_guard.sql", "20261129110000_onboarding_review.sql", "20261129130000_reoffered_and_pressed_notes.sql",
  "20261129170000_fact_gate.sql", "20261129171000_send_hold.sql",
].map((f) => path.join(ROOT, "supabase/migrations", f)).filter((f) => fs.existsSync(f));
const GUARD_SQL = GUARD_FILES.map((f) => fs.readFileSync(f, "utf8")).join("\n");
function postings(i, k0, count, kind = "") {
  const out = [];
  for (let k = k0; k < k0 + count; k++) {
    const n = i * 1000 + k;
    out.push(`insert into public.jobs (user_id, url, apply_url, title, company, location, remote, description, source, ats, score, status, posted_at, found_at)
      values (${q(uid(i))}, ${q(`${PORTAL}/apply/${n}${kind}`)}, ${q(`${PORTAL}/apply/${n}${kind}`)}, 'Store Associate', ${q(`Synthetic Employer ${n}`)}, 'Remote', true,
      'Synthetic Employer is hiring a Store Associate. Serve customers, keep the floor stocked. Retail experience preferred.', 'synthetic', 'none', 9, 'queued', now() - interval '1 day', now());`);
  }
  return out.join("\n");
}
const NETGUARD = pathToFileURL(path.join(HERE, "netguard.mjs")).href;
const env = (extra = {}) => ({
  NODE_OPTIONS: `${process.env.NODE_OPTIONS ?? ""} --import ${NETGUARD}`.trim(),
  E2E_NET_LOG: `${TMP}/net-outage.jsonl`,
  APP_URL: "http://127.0.0.1:9",
  ENGINE_API_KEY: "",
  WORKERS: "2",
  // The test's own short envelope (the real one is 10 s then 30 s).
  AP_BACKOFF_BASE_MS: "300",
  AP_DB_TRIP: "3",
  AP_DB_COOL_MS: "4000",
  ...extra,
});
const rowsOf = () => psql("select replace(user_id::text,'00000000-0000-4000-8000-','') || '|' || url || '|' || status || '|' || coalesce(help_reason,'') || '|' || (submitted_at is not null) from jobs order by 1")
  .split("\n").filter(Boolean).map((l) => { const [person, url, status, help, pressed] = l.split("|"); return { person: Number(person), posting: url.match(/apply\/(\d+)/)[1], url, status, help, pressed: pressed === "t" }; });
const tally = (list) => list.reduce((a, r) => ((a[`${r.status}${r.help ? `:${r.help}` : ""}`] = (a[`${r.status}${r.help ? `:${r.help}` : ""}`] ?? 0) + 1), a), {});
const received = async () => (await portalGet("/_stats")).reduce((a, s) => ((a[s.posting] = (a[s.posting] ?? 0) + 1), a), {});
const gatewayStats = () => fetch(`${REST}/_stats`).then((r) => r.json());

const pgrstPid = () => [...processTable()].find(([, v]) => /postgrest/.test(v.cmd) && v.cmd.includes(`${TMP}/pgrst.conf`))?.[0];
function killApi() { const pid = pgrstPid(); if (pid) process.kill(pid, "SIGKILL"); return Boolean(pid); }
async function startApi() {
  const p = spawn(process.env.POSTGREST_BIN || "postgrest", [`${TMP}/pgrst.conf`], { stdio: "ignore", detached: false });
  process.on("exit", () => { try { p.kill("SIGKILL"); } catch { /* gone */ } });
  for (let i = 0; i < 100; i++) {
    if (await fetch(`${REST}/rest/v1/`).then((r) => r.status < 500, () => false)) return true;
    await sleep(200);
  }
  return false;
}
const withTimeout = (p, ms) => Promise.race([p, sleep(ms).then(() => null)]);

const t0 = Date.now();
await stack(N, 1, { extraSql: [GUARD_SQL, ...Array.from({ length: N }, (_, i) => postings(i, 1, 3) + "\n" + postings(i, 4, 1, "?slow"))].join("\n"), portalEnv: { PORTAL_SLOW_MS: "15000" } });
const seeded = rowsOf().length;

// 1. A round, and the database gone once a Submit is being pressed.
const r1p = round(env({ MAX_JOBS: "20" }));
let cut = false;
for (let i = 0; i < 1500 && !cut; i++) {
  const started = await portalGet("/_started").catch(() => []);
  if (started.some((s) => Number(s.posting) % 1000 === 4) || (await portalGet("/_stats").catch(() => [])).length >= N) cut = killApi();
  else await sleep(200);
}
const cutAt = Date.now();
const r1 = await withTimeout(r1p, 8 * 60_000);
const r1Ended = r1 ? Math.round((Date.now() - cutAt) / 1000) : null;
if (!r1) { try { round.last.kill("SIGKILL"); } catch { /* gone */ } }

// 2. During the outage.
const healthDown = await probe({ url: REST, key: "e2e" });
const draw = rng("outage-test");
const opened = atStart(CLOSED, healthDown, Math.floor(Date.now() / 1000), draw);
const before = await gatewayStats();
const sentBefore = await received();
const r2 = await withTimeout(round(env({ MAX_JOBS: "20" })), 4 * 60_000);
const after = await gatewayStats();
const sentDuring = await received();
const inHandAfterOutage = rowsOf().filter((r) => r.status === "applying");

// 3. Back. The probe, the breaker's next step, the canary.
const back = await startApi();
const healthUp = await probe({ url: REST, key: "e2e" });
const next = duringWait(opened.state, { health: healthUp, now: Math.floor(Date.now() / 1000), draw });
const canaryMax = Math.min(CANARY_MAX_JOBS, 2);
const sentBeforeCanary = await received();
const r3 = await round(env({ MAX_JOBS: String(canaryMax) }));
const sentAfterCanary = await received();
const canarySent = Object.keys(sentAfterCanary).length - Object.keys(sentBeforeCanary).length;
const inHandTouchedByCanary = inHandAfterOutage.filter((h) => (sentAfterCanary[h.posting] ?? 0) > (sentBeforeCanary[h.posting] ?? 0)).length;

// 4. Ninety-one minutes on: the interrupted rule; then the lanes.
psql("set session_replication_role = replica; update jobs set updated_at = now() - interval '91 minutes' where status = 'applying'");
const r4 = await round(env({ MAX_JOBS: "20" }));
const r5 = await round(env({ MAX_JOBS: "20" }));
const rows = rowsOf();
const got = await received();
const byPosting = Object.fromEntries(rows.map((r) => [r.posting, r]));
const pressedInHand = inHandAfterOutage.filter((h) => h.pressed);
const unpressedInHand = inHandAfterOutage.filter((h) => !h.pressed);
const ordinary = rows.filter((r) => !/[?](captcha|broken)/.test(r.url));
const sentOnce = (p) => (got[p] ?? 0) === 1;
await stopAll();

const result = {
  counts: {
    people: N, postings: seeded, cutWhileRunning: cut, firstRoundEndedAfterCut_s: r1Ended,
    exits: { duringCut: r1?.code ?? "killed (did not end in 8 min)", duringOutage: r2?.code ?? "timed out", canary: r3.code, lanes: [r4.code, r5.code] },
    firstRoundSaid: { suspended: /suspended: database unreachable/.test(r1?.log ?? ""), degraded: /round degraded/.test(r1?.log ?? ""), timing: /database this round: \d+ call/.test(r1?.log ?? "") },
    outageRoundSaid: { suspended: /suspended: database unreachable/.test(r2?.log ?? "") },
    signInsTriedDuringOutage: after.edge522 - before.edge522,
    sentDuringOutage: Object.keys(sentDuring).length - Object.keys(sentBefore).length,
    probe: { down: healthDown.state, downRequests: healthDown.requests, up: healthUp.state, apiBack: back },
    breaker: { onDown: opened.state.s, onBack: next.state.s, handOnAtOnce: next.handOnNow, applyHeldWhileOpen: !allowed("apply.yml", "open", { maxJobs: 60 }).ok, readersHeldInCanary: !allowed("sweep.yml", "canary").ok, fullRoundHeldInCanary: !allowed("apply.yml", "canary", { maxJobs: 60 }).ok, heavyHeldInLanes: !allowed("natcat.yml", "lanes").ok },
    inHandAfterOutage: inHandAfterOutage.length, pressedInHand: pressedInHand.length, unpressedInHand: unpressedInHand.length,
    canarySent, inHandTouchedByCanary,
    final: tally(rows), received: Object.values(got).reduce((a, b) => a + b, 0),
    minutes: Math.round((Date.now() - t0) / 60_000),
  },
};
result.checks = {
  theDatabaseWentAwayMidRound: cut,
  cutRoundEndsNonSuccess: Boolean(r1) && r1.code !== 0,
  outageRoundSuspendedAtOnce: r2?.code === 75 && result.counts.outageRoundSaid.suspended,
  noRetryStorm: result.counts.signInsTriedDuringOutage <= 3,
  nothingSentDuringOutage: result.counts.sentDuringOutage === 0,
  probeSaysDownThenUp: healthDown.state === "down" && healthUp.state === "up" && healthDown.requests <= 3,
  breakerOpensThenCanary: opened.state.s === "open" && next.state.s === "canary" && Object.values(result.counts.breaker).slice(3).every(Boolean),
  // MAX_JOBS is per person's round, as in production (the canary's max_jobs is each person's).
  canaryIsSmall: canarySent <= canaryMax * N && r3.code === 0,
  inHandLeftAloneUntilNinetyMinutes: inHandTouchedByCanary === 0,
  pressedInHandNeverSentAgain: pressedInHand.every((h) => (got[h.posting] ?? 0) <= 1 && byPosting[h.posting].status === "needs_help" && byPosting[h.posting].help === "unconfirmed"),
  unpressedInHandSentOnce: unpressedInHand.every((h) => sentOnce(h.posting) && ["applied", "needs_help"].includes(byPosting[h.posting].status)),
  nothingSentTwice: Object.values(got).every((v) => v <= 1),
  noneLost: rows.length === seeded && rows.every((r) => r.status !== "applying") && ordinary.every((r) => (got[r.posting] ?? 0) === 1 ? ["applied", "needs_help"].includes(r.status) : r.status !== "applied"),
  noneLeftUnsent: ordinary.filter((r) => !/[?]slow/.test(r.url)).every((r) => sentOnce(r.posting) || (r.status === "needs_help" && ["unconfirmed", "interrupted"].includes(r.help))),
  recoveryRoundsGreen: [r4.code, r5.code].every((c) => c === 0),
};
const bad = Object.entries(result.checks).filter(([, v]) => !v).map(([k]) => k);
console.log(JSON.stringify(result, null, 1));
console.log(bad.length ? `outage: FAILED ${bad.join(", ")}` : "outage: every check passed");
process.exit(bad.length ? 1 : 0);
