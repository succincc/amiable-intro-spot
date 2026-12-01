// Recruitment mail read again (mailreconcile.mjs) end to end on the real
// database API (PostgREST behind the stand-in sign-in, every migration):
// made-up mail for two people; the report, --apply, the report again and
// --apply again. Each person's own rows only; nothing real is reached; the
// log is counts only. Exit 1 on any difference from what the rules allow.
//
//   PGHOST=... PGPORT=... POSTGREST_BIN=... E2E_MIGRATIONS=1 node loadtest/e2e/mailreconcile.mjs
import { spawnSync } from "node:child_process";

import "../../quiet.mjs";
const { ROOT, REST, stack, stopAll, psql } = await import("./stack.mjs");
await stack(2, 1, {});
const P1 = "00000000-0000-4000-8000-000000000001", P2 = "00000000-0000-4000-8000-000000000002";
const q = (s) => `'${String(s).replace(/'/g, "''")}'`;
const job = (id, uid, co, title, status) => `insert into public.jobs (id, user_id, url, title, company, status, applied_at, ats, source) values (${q(id)}, ${q(uid)}, ${q(`https://jobs.example.test/${id}`)}, ${q(title)}, ${q(co)}, ${q(status)}, now() - interval '20 days', 'none', 'synthetic');`;
const mail = (mid, uid, jid, cat, from, subject, body, daysAgo) => `insert into public.emails (user_id, message_id, thread_id, direction, from_addr, subject, body, category, job_id, received_at) values (${q(uid)}, ${q(mid)}, ${q(`t-${mid}`)}, 'in', ${q(from)}, ${q(subject)}, ${q(body)}, ${q(cat)}, ${jid ? q(jid) : "null"}, now() - interval '${daysAgo} days');`;
const J = { a: "00000000-0000-4000-8000-00000000a001", b: "00000000-0000-4000-8000-00000000a002", c: "00000000-0000-4000-8000-00000000a003", d: "00000000-0000-4000-8000-00000000a004", x: "00000000-0000-4000-8000-00000000b001" };
psql([
  job(J.a, P1, "Bluefin Analytics", "Logistics Coordinator", "applied"),
  job(J.b, P1, "Cobalt Health", "Nurse", "interview"),
  job(J.c, P1, "Driftwood Logistics", "Planner", "rejected"),
  job(J.d, P1, "Evergreen Credit Union", "Teller", "applied"),
  job(J.x, P2, "Bluefin Analytics", "Analyst", "applied"),
  // P1: a missed interview (stored as other, no application)
  mail("e-int", P1, null, "other", "talent@bluefinanalytics.com", "Interview invitation - Logistics Coordinator", "Thank you for applying to Bluefin Analytics. We would like to invite you to a 30-minute video interview for the Logistics Coordinator role. Please pick a time that works for you.", 9),
  // P1: an offer stored as a receipt under the interview
  mail("e-off", P1, J.b, "confirmation", "hr@cobalthealth.org", "Offer of employment - Nurse", "On behalf of Cobalt Health, I am delighted to offer you the position of Nurse. Your offer letter is attached.", 3),
  // P1: an interview for an application on file as rejected: flagged, never moved
  mail("e-late", P1, null, "other", "hr@driftwoodlogistics.com", "Interview - Planner", "Thank you for applying to Driftwood Logistics. We would like to invite you to a phone interview for the Planner role. Please reply with your availability.", 2),
  // P1: a missed rejection
  mail("e-no", P1, null, "other", "careers@evergreencu.org", "Your application - Teller", "Thank you for applying to Evergreen Credit Union for the Teller role. We won't be taking yours further on this occasion.", 4),
  // P2: their own missed interview (nobody else's)
  mail("e-p2", P2, null, "other", "talent@bluefinanalytics.com", "Interview invitation - Analyst", "Thank you for applying to Bluefin Analytics. We would like to invite you to a phone interview for the Analyst role. Please pick a time that works for you.", 5),
].join("\n"));
const env = { ...process.env, SUPABASE_URL: REST, SUPABASE_ANON_KEY: "anon-e2e", APPLYPILOT_EMAIL: "person1@example.test", APPLYPILOT_PASSWORD: "synthetic-1", NO_COLOR: "1" };
const run = (...a) => { const r = spawnSync("node", ["forusers.mjs", "mailreconcile.mjs", ...a], { cwd: ROOT, encoding: "utf8", env }); return `${r.stdout}\n${r.stderr}`.trim(); };
const ids = Object.values(J).map(q).join(",");
const first = run();
const applied = run("--apply");
const again = run();
const twice = run("--apply");
for (const [n, t] of [["report", first], ["apply", applied], ["report again", again], ["apply again", twice]]) console.log(`=== ${n}\n${t}`);
const status = Object.fromEntries(psql(`select id, status from public.jobs where id in (${ids})`).split("\n").map((l) => l.split("|")));
const events = Number(psql(`select count(*) from public.job_events je where je.job_id in (${ids}) and je.detail ? 'by'`));
const want = { [J.a]: "interview", [J.b]: "offer", [J.c]: "rejected", [J.d]: "rejected", [J.x]: "interview" };
const wrong = Object.entries(want).filter(([id, st]) => status[id] !== st).length;
const quiet = [again, twice].every((t) => !/status changes the rules allow \(one an application\): [1-9]/.test(t) && !/(?:interview|offer|rejection) moved/.test(t));
console.log(JSON.stringify({ test: "mail read again, end to end", statusesWrong: wrong, eventsWithEvidence: events, secondRunQuiet: quiet }));
stopAll();
process.exit(wrong === 0 && events === 4 && quiet ? 0 : 1);
