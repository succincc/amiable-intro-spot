// Ordinary autopilot, a whole round of it, with no extension anywhere: from
// a stopped account through onboarding and START (the panel's own server
// code, each person's own session), the applier's round on the runner
// (forusers.mjs apply.mjs, as apply.yml runs it), the mail pipeline (the
// clock's mail turn's own code), to the feed, the hand-off and the health
// check. Synthetic people and mock employers only; nothing real is reached.
//
// What it proves, in counts:
//   - nobody has a heartbeat before the round, and START needs none;
//   - the round applies for everyone: each ordinary posting sent once, with
//     that person's own details, and recorded; the posting behind a human
//     check is refused by the employer and set out for the person;
//   - the only heartbeat afterwards is the one the cloud applier wrote
//     (version cloud-agent): no row was ever written by an extension;
//   - the mail pipeline files each person's mail with no device online;
//   - what the person may do themselves (the hand-off) is recorded as
//     theirs and is never counted as sent by ApplyNow.
//
// Finding and scoring postings read the employers' own systems over the
// network, which this harness refuses; their evidence is the schedule
// itself (autonomy.mjs) and GitHub's record of runs (autonomy.mjs live).
//
//   PGHOST=... PGPORT=... POSTGREST_BIN=... node loadtest/e2e/noextension.mjs [people] [per]
//
// Counts only are printed: this output is public.
import "../../quiet.mjs";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { ROOT, SECRET, REST, PORTAL, psql, stack, round, portalGet, stopAll } from "./stack.mjs";

const N = Math.max(2, Number(process.argv[2] || 3));
const PER = Math.max(3, Number(process.argv[3] || 4));

// Every migration since the baseline, in order, as production has them.
const MIGRATIONS = fs.readdirSync(path.join(ROOT, "supabase/migrations")).filter((f) => f.endsWith(".sql") && f >= "20261128060000").sort()
  .map((f) => fs.readFileSync(path.join(ROOT, "supabase/migrations", f), "utf8")).join("\n");

/** The employers' own record against the database's, over the postings on the mock portal (stack.mjs check, which reads every posting as one of those). */
async function check() {
  const subs = await portalGet("/_stats");
  const refused = await portalGet("/_refused");
  const owner = (posting) => Math.floor(Number(posting) / 1000) + 1;
  const rows = psql(`select url || '|' || status from public.jobs where url like '${PORTAL}/apply/%' order by 1`).split("\n").filter(Boolean)
    .map((l) => { const [url, status] = l.split("|"); return { url, status, posting: url.match(/apply\/(\d+)/)[1] }; });
  const ordinary = rows.filter((r) => !/[?](captcha|broken)/.test(r.url));
  const got = new Set(subs.map((x) => x.posting));
  return {
    sent: subs.length,
    sentTwice: subs.length - got.size,
    wrongPersonsDetails: subs.filter((x) => x.email !== `person${owner(x.posting)}@example.test`).length,
    sentWithoutResume: subs.filter((x) => !x.resume).length,
    ordinary: ordinary.length,
    ordinaryApplied: ordinary.filter((r) => r.status === "applied").length,
    recordedAppliedButNotReceived: ordinary.filter((r) => r.status === "applied" && !got.has(r.posting)).length,
    humanChecks: { refusedByEmployer: refused.length, setOut: rows.filter((r) => /captcha/.test(r.url) && r.status === "needs_help").length, recordedSent: rows.filter((r) => /captcha/.test(r.url) && r.status === "applied").length },
  };
}

function phase(name, file = "src/lib/lifecycle.e2e.test.ts") {
  const v = spawnSync("npx", ["vitest", "run", file], {
    cwd: ROOT, encoding: "utf8",
    env: { ...process.env, E2E_REST_URL: REST, E2E_JWT_SECRET: SECRET, E2E_PEOPLE: String(N), E2E_PER: String(PER), E2E_PHASE: name, GEMINI_API_KEY: "", GROQ_API_KEY: "", NO_COLOR: "1", FORCE_COLOR: "0" },
  });
  const said = `${v.stdout}\n${v.stderr}`.replace(/\u001b\[[0-9;]*m/g, "");
  const passed = Number((said.match(/Tests\s+(?:\d+ failed \| )?(\d+) passed/) ?? [])[1] ?? 0);
  const failed = Number((said.match(/Tests\s+(\d+) failed/) ?? [])[1] ?? 0);
  const out = { passed, failed, exit: v.status };
  if (v.status !== 0) out.tail = said.split("\n").filter((l) => /FAIL|Assertion|expected|Error|×/.test(l)).slice(0, 10).join(" | ").slice(0, 1200);
  return out;
}

// One job-board posting each on the person's Apply-yourself list: never the
// engine's to apply to, and theirs to record (the optional hand-off).
const uid = (i) => `00000000-0000-4000-8000-${String(i + 1).padStart(12, "0")}`;
const BOARD = Array.from({ length: N }, (_, i) => `
  with j as (
    insert into public.jobs (user_id, url, apply_url, title, company, location, remote, source, ats, score, status, help_reason, attempts, posted_at, found_at)
    values ('${uid(i)}', 'https://boards.example.test/view/${i * 1000 + 900}', 'https://boards.example.test/view/${i * 1000 + 900}', 'Store Associate', 'Synthetic Board Employer ${i * 1000 + 900}', 'Remote', true, 'indeed', 'none', 9, 'needs_help', 'apply_yourself', 0, now() - interval '1 day', now())
    returning id
  )
  insert into public.board_routes (user_id, job_id, board, route, reason, handoff)
  select '${uid(i)}', j.id, 'indeed', 'handoff', 'only on the board', '{"open_url":"https://boards.example.test/view/${i * 1000 + 900}","resume":"on_file","ready":[],"to_answer":[]}'::jsonb from j;`).join("\n");

await stack(N, PER, { extraSql: `${MIGRATIONS}\n${BOARD}` });
const heartbeatsBefore = Number(psql("select count(*) from public.agent where last_seen is not null"));

// 1. Onboarding to START, in a browser alone.
const start = phase("start");
const started = Number(psql("select count(*) from public.profile where autopilot is true"));

// 2. The server's round: the real applier, as the timer starts it.
const r = await round();
const c = await check();
const heartbeats = psql("select coalesce(string_agg(distinct coalesce(version, 'none'), ','), 'none') from public.agent where last_seen is not null");
const rounds = Number(psql("select count(*) from public.runs where kind = 'apply'"));
const marked = psql("select coalesce(string_agg(distinct apply_mode, ','), 'none') from public.jobs where applied_at is not null and apply_mode is not null");

const boardTouched = Number(psql("select count(*) from public.jobs where source = 'indeed' and (status <> 'needs_help' or attempts > 0 or applied_at is not null)"));

// 3. The feed, the hand-off, the health check.
const after = phase("after");
const byHand = Number(psql("select count(*) from public.jobs where apply_mode = 'by_hand'"));

// 4. The mail pipeline, the clock's own code, for everyone. The made-up
// mailbox token from onboarding is taken off first, so that nothing in it
// (the calendar's free/busy) is ever asked of Google with it.
psql("update public.google_tokens set refresh_token = null, access_token = null");
const mail = phase("mail", "src/lib/mail-pipeline.e2e.test.ts");
const sentEvents = psql("select count(*) filter (where coalesce(detail ->> 'apply_mode', '') = '') || ' ' || count(*) filter (where detail ->> 'apply_mode' = 'by_hand') from public.job_events where kind = 'sent'");

await stopAll();
const out = {
  test: "a whole round with no extension",
  people: N,
  postingsEach: PER,
  heartbeatsBeforeTheRound: heartbeatsBefore,
  onboarding: start,
  startedByTheirOwnPress: started,
  round: { exit: r.code, seconds: Math.round(r.ms / 1000), recordedRounds: rounds, sent: c.sent, ordinaryApplied: c.ordinaryApplied, ordinary: c.ordinary, sentTwice: c.sentTwice, wrongPersonsDetails: c.wrongPersonsDetails, humanChecksSetOut: c.humanChecks.setOut, humanChecksRecordedSent: c.humanChecks.recordedSent },
  heartbeatWriters: heartbeats,
  boardPostingsTouchedByTheRound: boardTouched,
  applyModesWrittenByTheRound: marked,
  mail,
  afterTheRound: after,
  handOffsRecordedAsThePersonsOwn: byHand,
  sentEventsByApplyNowAndByThePerson: sentEvents,
};
console.log(JSON.stringify(out));
const ok = heartbeatsBefore === 0 && start.exit === 0 && start.passed > 0 && started === N && r.code === 0 && c.ordinaryApplied === c.ordinary && c.sent === c.ordinary
  && !c.sentTwice && !c.wrongPersonsDetails && !c.sentWithoutResume && !c.recordedAppliedButNotReceived && !c.humanChecks.recordedSent && heartbeats === "cloud-agent" && marked === "none" && boardTouched === 0 && mail.exit === 0 && mail.passed > 0 && after.exit === 0 && after.passed > 0 && byHand === 1;
console.log(ok ? "no extension: onboarding, START, the round, the mail and the feed all completed with no extension heartbeat" : "no extension: a step did not complete");
process.exit(ok ? 0 : 1);
