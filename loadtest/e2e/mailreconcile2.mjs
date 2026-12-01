// apx-rec: mailbox reconciliation --apply readiness (mailreconcile.mjs), end
// to end on the real database API (PostgREST behind the stand-in sign-in,
// every migration), on made-up mail shaped like the production report
// (rejections filed as something else, a rejection after an interview, a
// withdrawn job, two applications at one employer with the same title, an
// offer that stands, a receipt and a newsletter that decide nothing, and
// mail from an employer where only ANOTHER person applied).
//
// Asserted, beyond loadtest/e2e/mailreconcile.mjs:
//   - the report writes nothing (the whole mail/status/event state is
//     byte-identical before and after it);
//   - --apply writes exactly what the report planned (each write answered,
//     none refused), and only evidence-backed status moves happen, each with
//     its job_events evidence;
//   - a second --apply changes NOTHING (state identical), and the report
//     after it plans 0 status changes and 0 writes for every person
//     (the read-back the production slot uses);
//   - another person's rows are never moved: person 2's applications and
//     mail are identical before and after every person-1 change, and no
//     person-1 message is ever filed under a person-2 application.
//
//   PGHOST=... PGPORT=... POSTGREST_BIN=... E2E_MIGRATIONS=1 node loadtest/e2e/mailreconcile2.mjs
// Counts only; nothing real is reached. Exit 1 on any difference.
import { spawnSync } from "node:child_process";

import "../../quiet.mjs";
const { ROOT, REST, stack, stopAll, psql } = await import("./stack.mjs");
const { readBack } = await import("../../mailreconcile.mjs");
await stack(2, 1, {});
const P1 = "00000000-0000-4000-8000-000000000001", P2 = "00000000-0000-4000-8000-000000000002";
const q = (s) => `'${String(s).replace(/'/g, "''")}'`;
const job = (id, uid, co, title, status, daysAgo = 30) => `insert into public.jobs (id, user_id, url, title, company, status, applied_at, ats, source) values (${q(id)}, ${q(uid)}, ${q(`https://jobs.example.test/${id}`)}, ${q(title)}, ${q(co)}, ${q(status)}, now() - interval '${daysAgo} days', 'none', 'synthetic');`;
const mail = (mid, uid, jid, cat, from, subject, body, daysAgo, thread = `t-${mid}`) => `insert into public.emails (user_id, message_id, thread_id, direction, from_addr, subject, body, category, job_id, received_at) values (${q(uid)}, ${q(mid)}, ${q(thread)}, 'in', ${q(from)}, ${q(subject)}, ${q(body)}, ${q(cat)}, ${jid ? q(jid) : "null"}, now() - interval '${daysAgo} days');`;
const J = {
  rej: "00000000-0000-4000-8000-00000000c001", // applied, rejection filed as other with no application -> rejected
  rejFiled: "00000000-0000-4000-8000-00000000c002", // applied, rejection filed as a receipt under it -> rejected
  afterInt: "00000000-0000-4000-8000-00000000c003", // interview, newer rejection -> rejected (after interview)
  closed: "00000000-0000-4000-8000-00000000c004", // applied, position withdrawn -> rejected [position closed]
  twinA: "00000000-0000-4000-8000-00000000c005", // two applications, same title, one employer: rejection names none -> no move
  twinB: "00000000-0000-4000-8000-00000000c006",
  offer: "00000000-0000-4000-8000-00000000c007", // offer stands against a later rejection -> stays offer
  quiet: "00000000-0000-4000-8000-00000000c008", // receipt and newsletter only -> stays applied
  // brk-req (production run 46723334373: the report after --apply still planned 2 writes): one application, two
  // rejections on file as something else. Only the newest moves the status; the older one must be filed in the
  // SAME --apply (it used to be left for a second run, so the read-back said NOT DONE).
  two: "00000000-0000-4000-8000-00000000c009",
  // The same shape against an interview missed before: an interview filed as other, and an OLDER rejection filed as other.
  intTwo: "00000000-0000-4000-8000-00000000c00a",
  p2own: "00000000-0000-4000-8000-00000000d001", // person 2: their own rejection -> rejected
  p2zeph: "00000000-0000-4000-8000-00000000d002", // person 2: applied; person 1 gets Zephyr mail -> must stay applied
};
const no = (co, title) => `Thank you for your interest in the ${title} position at ${co}. After careful consideration, we have decided to move forward with other candidates whose qualifications more closely match our needs. We wish you the best in your search.`;
psql([
  job(J.rej, P1, "Bluefin Analytics", "Logistics Coordinator", "applied"),
  job(J.rejFiled, P1, "Cobalt Health", "Medical Receptionist", "applied"),
  job(J.afterInt, P1, "Driftwood Logistics", "Planner", "interview"),
  job(J.closed, P1, "Evergreen Credit Union", "Teller", "applied"),
  job(J.twinA, P1, "Granite Retail", "Sales Associate", "applied", 40),
  job(J.twinB, P1, "Granite Retail", "Sales Associate", "applied", 20),
  job(J.offer, P1, "Harbor Dental", "Office Manager", "offer"),
  job(J.quiet, P1, "Ironwood Bank", "Analyst", "applied"),
  job(J.two, P1, "Kestrel Freight", "Dispatcher", "applied"),
  job(J.intTwo, P1, "Larkspur Clinics", "Scheduler", "applied"),
  job(J.p2own, P2, "Juniper Foods", "Buyer", "applied"),
  job(J.p2zeph, P2, "Zephyr Systems", "Support Specialist", "applied"),
  // The interview happened 12 days ago (seeding the row at interview logs its event now: put it back where it was).
  `update public.job_events set at = now() - interval '12 days' where job_id = ${q(J.afterInt)} and kind = 'interview';`,
  mail("r-1", P1, null, "other", "careers@bluefinanalytics.com", "Your application - Logistics Coordinator", no("Bluefin Analytics", "Logistics Coordinator"), 6),
  mail("r-2", P1, J.rejFiled, "confirmation", "jobs@cobalthealth.org", "Update on your Medical Receptionist application", no("Cobalt Health", "Medical Receptionist"), 5),
  mail("i-3", P1, J.afterInt, "interview", "hr@driftwoodlogistics.com", "Interview invitation - Planner", "Thank you for applying to Driftwood Logistics. We would like to invite you to a phone interview for the Planner role. Please reply with your availability.", 12),
  mail("r-3", P1, null, "other", "hr@driftwoodlogistics.com", "Planner - next steps", `Thank you for taking the time to interview with us for the Planner role at Driftwood Logistics. ${no("Driftwood Logistics", "Planner")}`, 3),
  mail("c-4", P1, null, "other", "careers@evergreencu.org", "Teller requisition update", "Thank you for applying to Evergreen Credit Union. The Teller position you applied for has been cancelled and is no longer available. We encourage you to apply to future openings.", 4),
  mail("r-5", P1, null, "other", "talent@graniteretail.com", "Your application to Granite Retail", "Thank you for your interest in Granite Retail. After careful consideration, we have decided to move forward with other candidates. We wish you the best in your search.", 2),
  mail("o-6", P1, J.offer, "offer", "hr@harbordental.com", "Offer of employment - Office Manager", "On behalf of Harbor Dental, I am delighted to offer you the position of Office Manager. Your offer letter is attached.", 8),
  mail("r-6", P1, null, "other", "hr@harbordental.com", "Office Manager application", no("Harbor Dental", "Office Manager"), 1),
  mail("k-7", P1, J.quiet, "confirmation", "noreply@ironwoodbank.com", "We received your application - Analyst", "Thank you for applying for the Analyst position at Ironwood Bank. We have received your application and our team will review it.", 9),
  mail("n-7", P1, null, "other", "news@ironwoodbank.com", "Ironwood Bank careers newsletter", "Unfortunately the summer is ending! Explore new openings at Ironwood Bank and join our talent community.", 7),
  mail("z-8", P1, null, "other", "careers@zephyrsystems.com", "Your application - Support Specialist", no("Zephyr Systems", "Support Specialist"), 2),
  mail("r-9a", P1, null, "other", "careers@kestrelfreight.com", "Your application - Dispatcher", no("Kestrel Freight", "Dispatcher"), 6),
  mail("r-9b", P1, null, "other", "careers@kestrelfreight.com", "Dispatcher application update", no("Kestrel Freight", "Dispatcher"), 2),
  mail("r-10", P1, null, "other", "hr@larkspurclinics.com", "Your application - Scheduler", no("Larkspur Clinics", "Scheduler"), 9),
  mail("i-10", P1, null, "other", "hr@larkspurclinics.com", "Interview invitation - Scheduler", "Thank you for applying to Larkspur Clinics. We would like to invite you to a phone interview for the Scheduler role. Please reply with your availability.", 2),
  mail("p2-1", P2, null, "other", "careers@juniperfoods.com", "Your application - Buyer", no("Juniper Foods", "Buyer"), 3),
].join("\n"));

const env = { ...process.env, SUPABASE_URL: REST, SUPABASE_ANON_KEY: "anon-e2e", APPLYPILOT_EMAIL: "person1@example.test", APPLYPILOT_PASSWORD: "synthetic-1", NO_COLOR: "1" };
const run = (...a) => { const r = spawnSync("node", ["forusers.mjs", "mailreconcile.mjs", ...a], { cwd: ROOT, encoding: "utf8", env }); return { code: r.status, out: `${r.stdout}\n${r.stderr}`.trim() }; };
// The whole state the reconciler may touch, as one digest per person.
const state = (uid) => psql(`select md5(coalesce((select string_agg(concat_ws('|', message_id, category, kind, job_id, classify_why, user_id), ',' order by message_id) from public.emails where user_id = ${q(uid)}), '')
  || coalesce((select string_agg(concat_ws('|', id, status, user_id), ',' order by id) from public.jobs where user_id = ${q(uid)}), '')
  || coalesce((select string_agg(concat_ws('|', job_id, kind, detail::text), ',' order by id) from public.job_events where user_id = ${q(uid)}), ''))`);
const both = () => `${state(P1)}/${state(P2)}`;
const plannedWrites = (out) => [...out.matchAll(/writes with --apply: mail_reconcile (\d+), mail_refile (\d+)/g)].map((m) => Number(m[1]) + Number(m[2]));
const plannedMoves = (out) => [...out.matchAll(/status changes the rules allow \(one an application\): (\d+)/g)].map((m) => Number(m[1]));
const answered = (out) => [...out.matchAll(/ {2}applied: (\{.*\})/g)].map((m) => JSON.parse(m[1]));

const s0 = both(); const p2Before = state(P2);
const report1 = run();
const s1 = both();
const apply1 = run("--apply");
const s2 = both(); const p2After1 = state(P2);
const apply2 = run("--apply");
const s3 = both();
const report2 = run();
const s4 = both();
for (const [n, t] of [["report", report1], ["apply", apply1], ["apply again", apply2], ["report after", report2]]) console.log(`=== ${n} (exit ${t.code})\n${t.out}`);

const status = Object.fromEntries(psql(`select id, status from public.jobs where id in (${Object.values(J).map(q).join(",")})`).split("\n").map((l) => l.split("|")));
const want = { [J.rej]: "rejected", [J.rejFiled]: "rejected", [J.afterInt]: "rejected", [J.closed]: "rejected", [J.twinA]: "applied", [J.twinB]: "applied", [J.offer]: "offer", [J.quiet]: "applied", [J.two]: "rejected", [J.intTwo]: "applied", [J.p2own]: "rejected", [J.p2zeph]: "applied" };
const wrongStatus = Object.entries(want).filter(([id, st]) => status[id] !== st).map(([id]) => Object.keys(J).find((k) => J[k] === id));
const moved = Object.entries(want).filter(([id, st]) => st === "rejected").map(([id]) => id);
const withEvidence = Number(psql(`select count(distinct je.job_id) from public.job_events je where je.kind = 'rejected' and je.detail ? 'by' and je.detail ? 'message_id' and je.job_id in (${moved.map(q).join(",")})`));
const crossFiled = Number(psql(`select count(*) from public.emails e join public.jobs j on j.id = e.job_id where e.user_id <> j.user_id`));
const p1MailOnP2 = Number(psql(`select count(*) from public.emails e where e.user_id = ${q(P1)} and e.job_id in (${q(J.p2own)}, ${q(J.p2zeph)})`));
const wrote = answered(apply1.out);
const refused = wrote.flatMap((o) => Object.keys(o)).filter((k) => /refused|not on the database/.test(k)).length;
const wroteCount = wrote.reduce((a, o) => a + Object.values(o).reduce((x, y) => x + y, 0), 0);
const planned = plannedWrites(report1.out).reduce((a, b) => a + b, 0);
const result = {
  test: "mailbox reconciliation --apply readiness (isolated, synthetic)",
  exitCodes: [report1, apply1, apply2, report2].map((r) => r.code),
  reportWroteNothing: s0 === s1,
  plannedWrites: planned,
  plannedMoves: plannedMoves(report1.out).reduce((a, b) => a + b, 0),
  writesAnswered: wroteCount,
  writesRefused: refused,
  statusesWrong: wrongStatus,
  movesWithEvidence: `${withEvidence}/${moved.length}`,
  secondApplyIdentical: s2 === s3,
  reportAfterIdentical: s3 === s4,
  reportAfterMoves: plannedMoves(report2.out),
  reportAfterWrites: plannedWrites(report2.out),
  messagesFiledUnderAnotherPersonsApplication: crossFiled + p1MailOnP2,
  person2OnlyOwnChange: p2Before !== p2After1 && status[J.p2zeph] === "applied",
  // The production read-back (mail.yml audit mailreconcile-apply): DONE after the writes; NOT DONE against the report before them.
  readBackDone: readBack(apply1.out, report2.out).ok,
  readBackBeforeNotDone: !readBack(apply1.out, report1.out).ok,
};
console.log(JSON.stringify(result));
await stopAll();
const ok = result.exitCodes.every((c) => c === 0) && result.reportWroteNothing && planned === wroteCount && refused === 0 && wrongStatus.length === 0
  && withEvidence === moved.length && result.secondApplyIdentical && result.reportAfterIdentical
  && result.reportAfterMoves.every((n) => n === 0) && result.reportAfterWrites.every((n) => n === 0) && result.messagesFiledUnderAnotherPersonsApplication === 0
  && result.person2OnlyOwnChange && result.readBackDone && result.readBackBeforeNotDone;
process.exit(ok ? 0 : 1);
