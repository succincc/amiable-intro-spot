// The assessment lane against local pages shaped like real ones (never a real
// provider): a screening questionnaire answered and sent, one with a sensitive
// question left for the person, a timed test without permission (nothing
// typed), a test with express written permission for AI and delegation
// (completed), a proctored test, a video interview and a sign-in wall (each
// handed over), the application resumed, STOP, and never twice.
//
//   node assesstest.mjs        (ASSESS_TEST_PORT, default 56771)
//
// Made-up person; nothing leaves the machine.
import "./quiet.mjs";
import http from "node:http";
import { chromium } from "playwright";
import { runLane, laneLines } from "./assessrun.mjs";

const PORT = Number(process.env.ASSESS_TEST_PORT || 56771);
const BASE = `http://127.0.0.1:${PORT}`;
const POSTS = [];

const page = (title, body) => `<!doctype html><html><head><title>${title}</title></head><body>${body}</body></html>`;
const done = page("Done", "<h1>Thank you</h1><p>Your responses have been received. You may close this window.</p>");
const PAGES = {
  "/q/screen": page("Screening questions", `<h1>A few questions from the hiring team</h1>
<form method="post" action="/q/screen">
<fieldset><legend>Are you available to work weekends?</legend><label><input type="radio" name="wk" value="y">Yes</label><label><input type="radio" name="wk" value="n">No</label></fieldset>
<p><label for="pay">What are your hourly pay expectations?</label><input id="pay" name="pay" required></p>
<p><label for="yrs">How many years of experience do you have?</label><select id="yrs" name="yrs" required><option>Select</option><option>0-1</option><option>2-4</option><option>5+</option></select></p>
<p><label for="start">When can you start?</label><input id="start" name="start" required></p>
<p><label for="edu">Highest level of education</label><select id="edu" name="edu"><option>Select</option><option>High school diploma</option><option>Associate degree</option><option>Bachelor's degree</option></select></p>
<button type="submit">Submit</button></form>`),
  "/q/sensitive": page("Pre-screen", `<h1>Pre-screen questionnaire</h1>
<form method="post" action="/q/sensitive">
<p><label for="pay">What are your hourly pay expectations?</label><input id="pay" name="pay" required></p>
<fieldset><legend>Have you ever been convicted of a felony?</legend><label><input type="radio" name="fel" value="y">Yes</label><label><input type="radio" name="fel" value="n">No</label></fieldset>
<button type="submit">Submit</button></form>`),
  "/t/timed": page("Numerical reasoning", `<h1>Numerical reasoning test</h1><p>You will have 12 minutes. The timer starts when you press Begin.</p><div id="timer">12:00 remaining</div>
<form method="post" action="/t/timed"><fieldset><legend>2, 6, 12, 20, 30, ? What comes next?</legend><label><input type="radio" name="q1">40</label><label><input type="radio" name="q1">42</label></fieldset><button type="submit">Begin</button></form>`),
  "/t/permitted": page("Skills exercise", `<h1>Customer support skills exercise</h1>
<p>You may use AI tools such as ChatGPT while completing this exercise. This exercise may be completed on your behalf by an assistant or a representative.</p>
<form method="post" action="/t/permitted">
<fieldset><legend>A customer reports a double charge. What do you do first?</legend><label><input type="radio" name="q1">Refund at once</label><label><input type="radio" name="q1">Check the account and confirm the charges</label><label><input type="radio" name="q1">Close the ticket</label></fieldset>
<p><label for="w1">Describe how you would explain a delay to an upset customer.</label><textarea id="w1" name="w1" required></textarea></p>
<button type="submit">Submit</button></form>`),
  "/t/proctored": page("Proctored test", `<h1>Skills test</h1><p>This test is proctored: your webcam must be on for the whole test, and snapshots will be taken.</p>
<form method="post" action="/t/proctored"><p><label for="a">Answer</label><input id="a" name="a"></p><button type="submit">Start</button></form>
<script>navigator.mediaDevices && navigator.mediaDevices.getUserMedia({video:true}).catch(()=>{});</script>`),
  "/v/interview": page("Video interview", `<h1>One-way video interview</h1><p>Record your answers to three questions. You have 2 minutes for each.</p><button id="rec">Start recording</button>`),
  // Owner (5 Dec 2026): attempted unless it says otherwise.
  "/t/written": page("Written exercise", `<h1>Written exercise</h1><p>Please answer the question below in a few sentences.</p>
<form method="post" action="/t/written"><p><label for="w1">Describe how you would explain a delay to an upset customer.</label><textarea id="w1" name="w1" required></textarea></p><button type="submit">Submit</button></form>`),
  "/t/noai": page("Writing exercise", `<h1>Writing exercise</h1><p>Use of AI tools such as ChatGPT is not permitted during this exercise.</p>
<form method="post" action="/t/noai"><p><label for="w1">Describe how you would explain a delay to an upset customer.</label><textarea id="w1" name="w1" required></textarea></p><button type="submit">Submit</button></form>`),
  "/q/silent": page("Availability form", `<h1>Availability</h1><form method="post" action="/q/silent"><p><label for="pay">What are your hourly pay expectations?</label><input id="pay" name="pay" required></p><button type="submit">Send</button></form>`),
  "/q/offsite": page("Availability form", `<h1>Availability</h1><form method="post" action="http://collector.invalid/collect"><p><label for="pay">What are your hourly pay expectations?</label><input id="pay" name="pay" required></p><button type="submit">Submit</button></form>`),
  "/q/steps": page("Questions", `<h1>Questions, page 1 of 3</h1><form method="post" action="/q/steps"><input type="hidden" name="step" value="1"><p><label for="pay">What are your hourly pay expectations?</label><input id="pay" name="pay" required></p><button type="submit">Next</button></form>`),
  "/p/portal": page("Candidate portal", `<h1>Sign in to continue</h1><form method="post" action="/p/portal"><p><label for="u">Email</label><input id="u" name="u"></p><p><label for="pw">Password</label><input id="pw" type="password" name="pw"></p><button type="submit">Sign in</button></form>`),
};

const server = http.createServer((req, res) => {
  const path = req.url.split("?")[0];
  if (req.method === "POST") {
    let b = "";
    req.on("data", (d) => (b += d));
    req.on("end", () => {
      POSTS.push({ path, body: b });
      res.writeHead(200, { "content-type": "text/html" });
      // Vanguard multi-page execution: /q/steps is a real three-page form (page 2 and 3 after each Next, then done).
      if (path === "/q/steps" && /(^|&)step=1(&|$)/.test(b)) return res.end(page("Questions", `<h1>Questions, page 2 of 3</h1><form method="post" action="/q/steps"><input type="hidden" name="step" value="2"><p><label for="start">When can you start?</label><input id="start" name="start" required></p><button type="submit">Next</button></form>`));
      if (path === "/q/steps" && /(^|&)step=2(&|$)/.test(b)) return res.end(page("Questions", `<h1>Questions, page 3 of 3</h1><form method="post" action="/q/steps"><input type="hidden" name="step" value="3"><p><label for="edu">Highest level of education</label><select id="edu" name="edu"><option>Select</option><option>High school diploma</option><option>Associate degree</option><option>Bachelor's degree</option></select></p><button type="submit">Submit</button></form>`));
      res.end(path === "/q/silent" ? PAGES["/q/silent"] : done);
    });
    return;
  }
  const html = PAGES[path];
  res.writeHead(html ? 200 : 404, { "content-type": "text/html" });
  res.end(html ?? "not found");
});

function fakeDb({ autopilot = true, assessments, jobs }) {
  const A = new Map(assessments.map((a) => [a.id, { ...a }]));
  const J = new Map(jobs.map((j) => [j.id, { ...j }]));
  let n = 0;
  const gateCalls = [];
  return {
    A, J, gateCalls,
    autopilot: async () => autopilot,
    profile: async () => null,
    openAssessments: async () => [...A.values()].filter((a) => ["invited", "reminded"].includes(a.status) && a.link).map((a) => ({ ...a })),
    taskJob: async (a) => {
      const cur = A.get(a.id);
      if (cur.queued_job_id && J.get(cur.queued_job_id)) return J.get(cur.queued_job_id);
      const id = `task-${++n}`;
      J.set(id, { id, url: a.link, status: "queued", submitted_at: null, source: "questionnaire" });
      cur.queued_job_id = id;
      return J.get(id);
    },
    claim: async (id) => { const j = J.get(id); if (j?.status !== "queued" || j.submitted_at) return false; j.status = "applying"; return true; },
    release: async (id) => { const j = J.get(id); if (j?.status === "applying" && !j.submitted_at) j.status = "queued"; },
    beginSubmit: async (id) => {
      gateCalls.push(id);
      const j = J.get(id);
      if (!j || j.status !== "applying") return "gone";
      if (j.submitted_at) return "pressed";
      if (!autopilot) return "stopped";
      j.submitted_at = "now"; return "go";
    },
    finishJob: async (id, confirmed) => { Object.assign(J.get(id), confirmed ? { status: "applied" } : { status: "needs_help", help_reason: "unconfirmed" }); },
    handOff: async (a, plan) => { const q = J.get(A.get(a.id).queued_job_id); if (q?.status === "queued" && !q.submitted_at) q.status = "skipped"; Object.assign(A.get(a.id), { executor: "person", executor_reason: plan.reason, left: plan.left }); },
    complete: async (a, p) => { const cur = A.get(a.id); for (const [k, v] of Object.entries(p)) if (v !== undefined) cur[k] = v; return true; },
    resume: async (a) => { const j = J.get(a.job_id); if (!j || j.status !== "needs_help" || j.help_reason !== "assessment" || j.submitted_at) return false; Object.assign(j, { status: "queued", help_reason: null }); A.get(a.id).resumed_at = "now"; return true; },
  };
}

const PROFILE = { first_name: "Sam", last_name: "Fixture", email: "sam@example.test", phone: "555 010 0199", availability: "Weekends, Evenings", desired_pay: "18", years_experience: "3", earliest_start: "Two weeks", education: "High school diploma", assess_delegate: true }; // gen/assess: the member's own authorization for the one delegable work sample
const RESUME = "Sam Fixture, sam@example.test, 555 010 0199. Customer service associate, 3 years: billing questions, refunds, calm de-escalation.";
const asked = [];
const model = async ({ question, options, resume }) => {
  asked.push(`${question}\n${resume}`);
  if (options?.length) return options.find((o) => /check the account/i.test(o)) ?? null;
  return "I would apologise, explain the cause plainly and give the new time, then follow up when it is resolved.";
};

const row = (id, path, extra = {}) => ({ id, link: `${BASE}${path}`, status: "invited", test_kind: "unknown", ai_stance: "not stated", delegation: "not stated", submission: null, ...extra });

let failed = 0;
let passed = 0;
const check = (ok, what) => { if (ok) passed++; else { failed++; console.log(`FAIL ${what}`); } };

await new Promise((r) => server.listen(PORT, "127.0.0.1", r));
const browser = await chromium.launch({ headless: true });
try {
  const assessments = [
    row("screen", "/q/screen", { test_kind: "screening_questionnaire", job_id: "app-1" }),
    row("sensitive", "/q/sensitive", { test_kind: "screening_questionnaire", job_id: "app-2" }),
    row("timed", "/t/timed"),
    row("timedrec", "/t/timed", { test_kind: "cognitive" }),
    row("permitted", "/t/permitted", { test_kind: "work_sample", ai_stance: "permitted", delegation: "permitted", job_id: "app-3" }),
    row("proctored", "/t/proctored", { test_kind: "work_sample", ai_stance: "permitted", delegation: "permitted" }),
    row("video", "/v/interview"),
    row("portal", "/p/portal"),
    row("hirevue", "/v/interview", { link: "https://app.hirevue.com/interview/xyz", test_kind: "video_interview" }),
    row("inportal", "/q/screen", { source: "portal", job_id: "app-4" }),
    row("silent", "/q/silent", { test_kind: "screening_questionnaire" }),
    row("offsite", "/q/offsite", { test_kind: "screening_questionnaire" }),
    row("taken", "/q/screen", { test_kind: "screening_questionnaire", queued_job_id: "busy" }),
    row("steps", "/q/steps", { test_kind: "screening_questionnaire" }),
  ];
  const jobs = [
    { id: "app-1", status: "needs_help", help_reason: "assessment", submitted_at: null },
    { id: "app-2", status: "needs_help", help_reason: "assessment", submitted_at: null },
    { id: "app-3", status: "needs_help", help_reason: "assessment", submitted_at: null },
    { id: "busy", status: "applying", submitted_at: null, source: "questionnaire" },
  ];

  // STOP first: autopilot off, nothing opened or sent.
  {
    const db = fakeDb({ autopilot: false, assessments, jobs });
    const context = await browser.newContext();
    const c = await runLane({ db, context, mode: "on", limit: 20, profile: PROFILE, resume: RESUME, answer: model });
    check(c.stopped === 1 && c.opened === 0 && POSTS.length === 0, "STOP: nothing opened, nothing sent");
    await context.close();
  }
  // Off by default.
  {
    const db = fakeDb({ assessments, jobs });
    const context = await browser.newContext();
    const c = await runLane({ db, context, mode: undefined, limit: 10, profile: PROFILE, resume: RESUME, answer: model });
    check(c.mode === "off" && c.considered === 0, "off unless switched on");
    await context.close();
  }
  // Rehearsal: decides, types and presses nothing.
  {
    const db = fakeDb({ assessments, jobs });
    const context = await browser.newContext();
    const c = await runLane({ db, context, mode: "rehearse", limit: 20, profile: PROFILE, resume: RESUME, answer: model });
    check(POSTS.length === 0 && db.gateCalls.length === 0 && c.filled === 5 && c.agent === 1, `rehearsal sends nothing, decides the same ${JSON.stringify(c.reasons)}`);
    await context.close();
  }
  // cert/assess, the rehearsal's evidence: factual forms filled from the verified record and left unsent; each field's
  // outcome printed masked (a topic and an outcome, never a label or a value); nothing recorded, claimed or pressed.
  {
    const db = fakeDb({ assessments, jobs });
    const context = await browser.newContext();
    const c = await runLane({ db, context, mode: "rehearse", limit: 20, profile: PROFILE, resume: RESUME, answer: model });
    const lines = laneLines(c).join("\n");
    for (const l of laneLines(c).filter((x) => /rehearsal|form #|field #/.test(x))) console.log(l);
    check(c.rehearsed >= 5 && c.typed >= 5 && /filled from record/.test(lines) && /protected \(sensitive\)/.test(lines), `rehearsal fills from the record and reports per field (${c.rehearsed} forms, ${c.typed} fields)`);
    const formLines = laneLines(c).filter((x) => /form #|field #/.test(x)).join("\n");
    check(!/convict|sam|fixture|example|weekend|evening|diploma|two weeks|hourly|\$/i.test(formLines), "rehearsal report is masked: no label, no value");
    const same = (m, list) => list.every((x) => JSON.stringify(m.get(x.id)) === JSON.stringify(x)) && m.size === list.length;
    check(POSTS.length === 0 && db.gateCalls.length === 0 && same(db.A, assessments) && same(db.J, jobs), "rehearsal records, claims and presses nothing");
    await context.close();
  }
  // cert/assess2: a rehearsal with autopilot OFF still opens, fills and reports, and records, claims and presses nothing.
  {
    const db = fakeDb({ autopilot: false, assessments, jobs });
    const context = await browser.newContext();
    const c = await runLane({ db, context, mode: "rehearse", limit: 20, profile: PROFILE, resume: RESUME, answer: model });
    const same = (m, list) => list.every((x) => JSON.stringify(m.get(x.id)) === JSON.stringify(x)) && m.size === list.length;
    check(c.stopped === 0 && c.rehearsed >= 5 && c.autopilotOff === true && laneLines(c).some((l) => /autopilot is off: this is a rehearsal/.test(l)), `rehearsal runs with autopilot off (${c.rehearsed} forms)`);
    check(POSTS.length === 0 && db.gateCalls.length === 0 && same(db.A, assessments) && same(db.J, jobs), "rehearsal with autopilot off records, claims and presses nothing");
    await context.close();
  }
  // cert/assess: STOP is read again at the press: switched off mid-run, nothing is sent.
  {
    const db = fakeDb({ assessments, jobs });
    let reads = 0;
    db.autopilot = async () => ++reads <= 2;
    const context = await browser.newContext();
    const before = POSTS.length;
    const c = await runLane({ db, context, mode: "on", limit: 20, profile: PROFILE, resume: RESUME, answer: model });
    check(c.stopped === 1 && POSTS.length === before && db.gateCalls.length === 0, `STOP switched on mid-run: nothing sent after it (considered ${c.considered})`);
    await context.close();
  }

  const db = fakeDb({ assessments, jobs });
  const context = await browser.newContext();
  const c = await runLane({ db, context, mode: "on", limit: 20, profile: PROFILE, resume: RESUME, answer: model });
  for (const l of laneLines(c)) console.log(l);
  const A = (id) => db.A.get(id);
  const posted = (p) => POSTS.filter((x) => x.path === p);

  // 1. The screening questionnaire: answered from verified facts, sent once, recorded, the application resumed.
  check(posted("/q/screen").length === 1, "questionnaire sent once");
  const body = new URLSearchParams(posted("/q/screen")[0]?.body ?? "");
  check(body.get("pay") === "18" && body.get("yrs") === "2-4" && body.get("start") === "Two weeks" && body.get("wk") === "y" && body.get("edu") === "High school diploma", `questionnaire answers from the facts (${[...body.keys()].join(",")})`);
  check(A("screen").status === "completed" && A("screen").completed_by === "form_engine" && A("screen").submission?.by === "applynow_form", "questionnaire recorded completed by ApplyNow (form)");
  check(db.J.get("app-1").status === "queued" && A("screen").resumed_at, "the application waiting on it is back in the queue");
  // 2. A sensitive question: nothing typed or sent; the person's.
  check(posted("/q/sensitive").length === 0 && A("sensitive").executor_reason === "sensitive_question" && A("sensitive").status === "invited" && db.J.get("app-2").status === "needs_help", "sensitive question left for the person, nothing sent");
  // 3. A timed test without permission: unopened where the record says it is a test; opened-and-read where it did not, nothing typed.
  check(posted("/t/timed").length === 0 && A("timed").executor === "person" && /^timed_/.test(A("timed").executor_reason), `timed test without permission handed over (${A("timed").executor_reason})`);
  check(c.reasons.measures_the_person >= 2 && A("timedrec").status === "invited" && A("timedrec").executor_reason === "measures_the_person", "a recorded test of the person's ability is never opened, and is handed over on the record");
  // 4. Express written permission for AI and delegation: completed, recorded under that permission with its evidence.
  check(posted("/t/permitted").length === 1 && A("permitted").status === "completed" && A("permitted").completed_by === "agent" && A("permitted").submission?.permission?.ai === "permitted" && A("permitted").submission?.permission?.evidence?.length === 2 && A("permitted").permission_evidence?.every((e) => e.where === "provider_page" && /^[0-9a-f]{16}$/.test(e.hash)), "permitted test completed by ApplyNow under the written permission");
  check(db.J.get("app-3").status === "queued", "the permitted test's application resumed");
  check(asked.length >= 2 && asked.every((q) => !/Sam|Fixture|sam@example|555 010/.test(q)), "the model saw de-identified words only");
  // 5-7. Proctored, video, sign-in: handed over, nothing sent.
  check(posted("/t/proctored").length === 0 && A("proctored").executor_reason === "proctored", `proctored test handed over even with permission (${A("proctored").executor_reason})`);
  check(posted("/v/interview").length === 0 && A("video").executor_reason === "video_interview", `video interview handed over (${A("video").executor_reason})`);
  check(posted("/p/portal").length === 0 && A("portal").executor_reason === "sign_in_wall", `sign-in wall handed over (${A("portal").executor_reason})`);
  check(c.reasons.measures_the_person >= 1, "a provider's video interview link is never opened");
  check(c.reasons.inside_their_account === 1 && A("inportal").status === "invited" && posted("/q/screen").length === 1, "an assessment inside the employer's hiring-system account is the person's, unopened");
  check([...db.J.values()].filter((j) => j.source === "questionnaire" && j.id.startsWith("task-")).length === 5, "a job row is made only where answers were ready to send (5), never for a hand-off");
  // Vanguard multi-page execution (assessexec.mjs runMultiPageSteps): each page answered from verified facts and read
  // back, STOP re-checked before every Next, and the final Submit once, through the gate.
  {
    const steps = posted("/q/steps").map((x) => (x.body.match(/(?:^|&)step=(\d)/) ?? [])[1]);
    check(JSON.stringify(steps) === JSON.stringify(["1", "2", "3"]) && A("steps").status === "completed", `a form of several steps is answered page by page, each once, and completed (steps ${JSON.stringify(steps)}, ${A("steps").status}/${A("steps").executor_reason})`);
  }
  // Unconfirmed: pressed once, held as uncertain, never pressed again.
  check(posted("/q/silent").length === 1 && A("silent").status === "invited" && A("silent").submission?.confirmed_at === null && db.J.get(A("silent").queued_job_id)?.help_reason === "unconfirmed", "unconfirmed: sent once, held as uncertain, assessment still open");
  // A form that would send the answers off the link's sites: not pressed.
  check(posted("/q/offsite").length === 0 && A("offsite").executor_reason === "outbound_held" && c.gate.go === 4 /* 3 one-page sends + the multi-page form's one final Submit */, `a form posting off the link's sites is not pressed (${A("offsite").executor_reason})`);
  // Another run holding the same assessment's job: nothing typed or sent here.
  check(c.reasons.claimed_elsewhere === 1 && A("taken").status === "invited", "an assessment claimed elsewhere is left alone");
  check(db.J.get(A("offsite").queued_job_id)?.status === "skipped", "a handed-over questionnaire's queued job is stopped, so the form engine does not open it");
  // Never twice: a second run sends nothing more.
  const before = POSTS.length;
  const c2 = await runLane({ db, context, mode: "on", limit: 20, profile: PROFILE, resume: RESUME, answer: model });
  check(POSTS.length === before && c2.sent === 0, "a second run sends nothing again");
  await context.close();

  // Owner (5 Dec 2026): every assessment is attempted unless it says AI or automation may not be used; a cognitive
  // test is paused for the member; completion is part of their consent to all (no switch of its own needed).
  {
    const consented = { ...PROFILE, assess_delegate: undefined, standing_answers: { consent_all: { value: "Yes", at: "2026-12-05T12:00:00Z" } } };
    const rows = [
      row("written", "/t/written", { test_kind: "written_questions", job_id: "app-w" }),
      row("noai", "/t/noai"),
      row("cogpage", "/t/timed"),
      row("cogrec", "/t/timed", { test_kind: "cognitive" }),
    ];
    const wjobs = [{ id: "app-w", status: "needs_help", help_reason: "assessment", submitted_at: null }];
    const before2 = POSTS.length;
    const db2 = fakeDb({ assessments: rows, jobs: wjobs });
    const ctx2 = await browser.newContext();
    const c3 = await runLane({ db: db2, context: ctx2, mode: "on", limit: 20, profile: consented, resume: RESUME, answer: model });
    const B = (id) => db2.A.get(id);
    const posts = (p) => POSTS.slice(before2).filter((x) => x.path === p);
    check(posts("/t/written").length === 1 && B("written").status === "completed" && B("written").completed_by === "agent" && db2.J.get("app-w").status === "queued", `a written exercise that says nothing about AI is completed and its application resumed (${B("written").status}/${B("written").executor_reason})`);
    check(posts("/t/noai").length === 0 && B("noai").executor === "person" && B("noai").executor_reason === "ai_prohibited", `a page that forbids AI tools is opened, read and paused, nothing typed (${B("noai").executor_reason})`);
    check(posts("/t/timed").length === 0 && /measures_the_person|^timed_/.test(String(B("cogpage").executor_reason)) && B("cogpage").executor === "person", `a reasoning test found on the page is paused, never started (${B("cogpage").executor_reason})`);
    check(B("cogrec").executor_reason === "measures_the_person" && B("cogrec").status === "invited", "a cognitive test on record is paused unopened");
    await ctx2.close();
    // Without the member's consent: nothing is done for them; the written exercise waits for them, said so.
    const db3 = fakeDb({ assessments: [row("written2", "/t/written", { test_kind: "written_questions" })], jobs: [] });
    const ctx3 = await browser.newContext();
    const before3 = POSTS.length;
    await runLane({ db: db3, context: ctx3, mode: "on", limit: 5, profile: { ...PROFILE, assess_delegate: undefined }, resume: RESUME, answer: model });
    check(POSTS.length === before3 && db3.A.get("written2").executor_reason === "member_not_authorized", `without the member's consent nothing is done for them (${db3.A.get("written2").executor_reason})`);
    await ctx3.close();
  }
} finally {
  await browser.close();
  server.close();
}
console.log(`assesstest: ${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
