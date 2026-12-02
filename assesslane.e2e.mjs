// The assessment lane's database side (assessrun.mjs restDb) against the
// real database API (PostgREST) over a database with the production
// structure and row-level security: two synthetic people. The claim, the
// gate (begin_submit: once, STOP), the record of a completion (a factual
// questionnaire by the form engine; a permitted test by ApplyNow under its
// permission, before completed_by takes "agent"), the hand-off, the
// application resumed, and nothing of one person reaching the other.
//
// Skipped unless E2E_REST_URL (a gateway in front of PostgREST, as
// loadtest/e2e/gateway.mjs, with GATEWAY_USERS holding the two people
// below) and E2E_DB (the database, seeded here with psql) are set:
//
//   E2E_DB=assess_x E2E_REST_URL=http://127.0.0.1:56773 node assesslane.e2e.mjs
import "./quiet.mjs";
import { spawnSync } from "node:child_process";
import { restDb } from "./assessrun.mjs";
import { completionPatch } from "./assessexec.mjs";

const REST = process.env.E2E_REST_URL;
const DB = process.env.E2E_DB;
if (!REST || !DB) { console.log("assesslane.e2e: skipped (E2E_REST_URL and E2E_DB not set)"); process.exit(0); }
// The engine as production runs it (assess.yml: forusers.mjs assessrun.mjs): the owner's login acting for each
// person (x-act-as). A person's own session may not claim or press once the trusted-evidence guards are there
// (migration 20261209100000): that is asserted below where the database has them.
const O = "00000000-0000-4000-8000-0000000000c0";
const A = "00000000-0000-4000-8000-0000000000a1";
const B = "00000000-0000-4000-8000-0000000000b2";
const jid = (n) => `00000000-0000-4000-9000-${String(n).padStart(12, "0")}`;
const aid = (n) => `00000000-0000-4000-a000-${String(n).padStart(12, "0")}`;
const psql = (sql) => {
  const r = spawnSync("psql", ["-U", "postgres", "-d", DB, "-qtA", "-v", "ON_ERROR_STOP=1", "-c", sql], { encoding: "utf8" });
  if (r.status !== 0) throw new Error(`psql: ${(r.stderr || r.stdout).slice(0, 300)}`);
  return r.stdout.trim();
};
let passed = 0;
let failed = 0;
const check = (ok, what) => { if (ok) passed++; else { failed++; console.log(`FAIL ${what}`); } };

psql(`
delete from public.assessments where user_id in ('${A}','${B}');
delete from public.jobs where user_id in ('${A}','${B}');
delete from public.profile where user_id in ('${A}','${B}');
delete from public.members where user_id in ('${A}','${B}');
delete from public.app_owner where user_id = '${O}';
delete from auth.users where id in ('${A}','${B}','${O}');
insert into auth.users (id, email) values ('${A}', 'lane-alpha@example.test'), ('${B}', 'lane-bravo@example.test'), ('${O}', 'lane-owner@example.test');
insert into public.app_owner (user_id) select '${O}' where not exists (select 1 from public.app_owner);
insert into public.members (user_id, email, full_name, status) values ('${A}', 'lane-alpha@example.test', 'Synthetic Alpha', 'approved'), ('${B}', 'lane-bravo@example.test', 'Synthetic Bravo', 'approved');
insert into public.profile (user_id, autopilot) values ('${A}', true), ('${B}', true);
insert into public.jobs (id, user_id, url, title, company, status, help_reason) values
  ('${jid(1)}', '${A}', 'https://jobs.example.test/l1', 'Role L1', 'Employer L1', 'needs_help', 'assessment'),
  ('${jid(2)}', '${A}', 'https://jobs.example.test/l2', 'Role L2', 'Employer L2', 'needs_help', 'assessment'),
  ('${jid(3)}', '${A}', 'https://forms.example.test/l3', 'Follow-up questionnaire', 'Employer L3', 'queued', null),
  ('${jid(11)}', '${B}', 'https://jobs.example.test/l11', 'Role L11', 'Employer L11', 'needs_help', 'assessment');
insert into public.assessments (id, user_id, message_id, job_id, queued_job_id, provider, kind, link, status, invited_at, test_kind, ai_stance, delegation) values
  ('${aid(1)}', '${A}', 'lane-m1', '${jid(1)}', null, 'Employer form', 'screening_questionnaire', 'https://forms.example.test/l1', 'invited', now(), 'screening_questionnaire', 'not stated', 'not stated'),
  ('${aid(2)}', '${A}', 'lane-m2', '${jid(2)}', null, 'Skills', 'skills_exam', 'https://skills.example.test/l2', 'invited', now(), 'skills_test', 'not stated', 'not stated'),
  ('${aid(3)}', '${A}', 'lane-m3', null, '${jid(3)}', 'Employer form', 'screening_questionnaire', 'https://forms.example.test/l3', 'invited', now(), 'screening_questionnaire', 'not stated', 'not stated'),
  ('${aid(11)}', '${B}', 'lane-m11', '${jid(11)}', null, 'Employer form', 'screening_questionnaire', 'https://forms.example.test/l11', 'invited', now(), 'screening_questionnaire', 'not stated', 'not stated');
`);

const env = (email, password) => ({ SUPABASE_URL: REST, SUPABASE_ANON_KEY: "anon", APPLYPILOT_EMAIL: email, APPLYPILOT_PASSWORD: password });
const a = await restDb({ ...env("lane-owner@example.test", "owner-local"), AP_ACT_AS: A });
const b = await restDb({ ...env("lane-owner@example.test", "owner-local"), AP_ACT_AS: B });
// Each person's own session, for what a person's own session may and may not do.
const ownA = await restDb(env("lane-alpha@example.test", "alpha-local"));
const guarded = psql("select count(*) from pg_trigger where tgname = 'trg_zz_jobs_trusted' and not tgisinternal") === "1";

// Each sees their own.
const mine = await a.openAssessments();
check(mine.length === 3 && mine.every((x) => x.id !== aid(11)), `A sees only A's open assessments (${mine.length})`);
check((await b.openAssessments()).map((x) => x.id).join() === aid(11), "B sees only B's");
check((await a.autopilot()) === true, "STOP read: autopilot on");

// 1. A factual questionnaire: its own job row, claimed once, the gate once, recorded, the application resumed.
const a1 = mine.find((x) => x.id === aid(1));
const t1 = await a.taskJob(a1);
check(Boolean(t1?.id) && psql(`select queued_job_id from public.assessments where id='${aid(1)}'`) === t1.id, "the questionnaire's job row made and kept on the record");
// A person's own session sees its own assessments, and (with the guards) cannot claim: only the engine sends.
check((await ownA.openAssessments()).length === 3, "A's own session sees A's open assessments");
if (guarded) check((await ownA.claim(t1.id)) === false && psql(`select status from public.jobs where id='${t1.id}'`) === "queued", "with the trusted-evidence guards, a person's own session cannot claim");
check((await a.claim(t1.id)) === true && (await a.claim(t1.id)) === false, "claimed once");
check((await b.claim(t1.id)) === false, "B cannot claim A's");
check((await a.beginSubmit(t1.id)) === "go" && (await a.beginSubmit(t1.id)) === "pressed", "begin_submit: go once, then pressed");
await a.finishJob(t1.id, true);
const plan1 = { reason: "factual_form", answers: [{ by: "fact" }, { by: "fact" }], ai: "not stated", delegation: "not stated", kind: "screening_questionnaire", method: "fill" };
check(await a.complete(a1, completionPatch({ plan: plan1, at: new Date().toISOString(), confirmed: true, method: "fill" }), plan1), "the questionnaire's completion written");
check(psql(`select status||' '||completed_by||' '||executor||' '||(submission->>'by') from public.assessments where id='${aid(1)}'`) === "completed form_engine form_engine applynow_form", "recorded completed by ApplyNow's form engine");
check((await a.resume(a1)) === true && psql(`select status from public.jobs where id='${jid(1)}'`) === "queued", "the application waiting on it is back in the queue");
check(psql(`select status from public.jobs where id='${t1.id}'`) === "applied", "the questionnaire's own row is applied");

// 2. A test with both permissions in writing: completed by ApplyNow, recorded under that permission.
const a2 = mine.find((x) => x.id === aid(2));
const t2 = await a.taskJob(a2);
await a.claim(t2.id);
check((await a.beginSubmit(t2.id)) === "go", "the permitted test through the gate");
await a.finishJob(t2.id, true);
const plan2 = { reason: "both_permitted", answers: [{ by: "model" }], ai: "permitted", delegation: "permitted", kind: "skills_test", method: "agent" };
const ev = [{ about: "ai", stance: "permitted", where: "provider_page", host: "skills.example.test", hash: "0123456789abcdef", quote: "q", at: "now" }, { about: "delegation", stance: "permitted", where: "provider_page", host: "skills.example.test", hash: "fedcba9876543210", quote: "q", at: "now" }];
check(await a.complete(a2, { ...completionPatch({ plan: plan2, evidence: ev, at: new Date().toISOString(), confirmed: true, method: "agent" }), permission_evidence: ev }, plan2), "the permitted test's completion written (the database refuses completed_by 'agent' until it is allowed; the record says so in submission.by)");
check(psql(`select status||' '||coalesce(completed_by,'-')||' '||executor||' '||ai_stance||' '||delegation||' '||(submission->>'by')||' '||jsonb_array_length(permission_evidence) from public.assessments where id='${aid(2)}'`) === "completed - agent permitted permitted applynow_agent 2", "recorded completed by ApplyNow under the written permission, with its evidence");

// 1b. An invitation of unknown kind whose page was a questionnaire of facts: recorded as one.
psql(`insert into public.assessments (id, user_id, message_id, link, status, invited_at, test_kind) values ('${aid(4)}', '${A}', 'lane-m4', 'https://forms.example.test/l5', 'invited', now(), 'unknown')`);
check(await a.complete({ id: aid(4) }, completionPatch({ plan: plan1, at: new Date().toISOString(), confirmed: true, method: "fill" }), plan1) && psql(`select status||' '||test_kind||' '||executor from public.assessments where id='${aid(4)}'`) === "completed screening_questionnaire form_engine", "an unknown-kind invitation answered as a questionnaire is recorded as one");

// 3. A hand-off: its queued job stopped, the assessment the person's.
const a3 = mine.find((x) => x.id === aid(3));
await a.handOff(a3, { reason: "sensitive_question" });
check(psql(`select status from public.jobs where id='${jid(3)}'`) === "skipped" && psql(`select executor||' '||executor_reason from public.assessments where id='${aid(3)}'`) === "person sensitive_question", "handed over: the queued job stopped, the person's");

// 4. STOP: autopilot off, the gate says stopped.
psql(`update public.profile set autopilot=false where user_id='${A}'`);
const t4 = await a.taskJob({ id: aid(3), link: "https://forms.example.test/l4", queued_job_id: null });
await a.claim(t4.id);
check((await a.autopilot()) === false && (await a.beginSubmit(t4.id)) === "stopped", "STOP: the gate refuses");
await a.release(t4.id);
check(psql(`select status||' '||coalesce(submitted_at::text,'-') from public.jobs where id='${t4.id}'`) === "queued -", "released unpressed");

// 5. Nothing of A's reachable by B.
await b.complete({ id: aid(3) }, { status: "completed", completed_by: "person" }, null);
await b.handOff({ id: aid(3), queued_job_id: null }, { reason: "x" });
check(psql(`select status||' '||executor_reason from public.assessments where id='${aid(3)}'`) === "invited sensitive_question", "B's writes reach nothing of A's");

console.log(`assesslane.e2e: ${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
