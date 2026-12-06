// Held-out evaluation for the Operation Zero Blockers answer work (agent 1).
//
// Written after the code, from the rules and the production phrasing families,
// with wordings that appear in no unit check, probe or selftest of this branch.
// Kept apart from the code on purpose (agent 3 tests the answers independently).
//
// Each case: the question, the employer's list, the posting's employer, and the
// TRUE answer for the fictional person below (null where only the person may say,
// because nothing on their record says it). Measured:
//   resolved   an answer was given
//   correct    the answer given is the true one
//   wrong      an answer was given that is not the true one, or one was given where
//              only the person may say (must be 0, and 0 on the legally significant classes)
//   left       left for the person although the record held the true answer (a miss, not an error)
// Model calls: the pass asks none (counted from the results).
//
//   node loadtest/heldout/zeroblockers.mjs          prints the measures; exits 1 on any wrong answer
process.env.RESOLVEALL_IMPORT_ONLY = "1";
const ra = await import("../../resolveall.mjs");

const resume = "Jordan Sample\nTrenton, NJ\n\nEXPERIENCE\nShift Supervisor, Lakeside Grocers, Trenton NJ, 2020 - present\n- Opened and closed the store; trained 6 new cashiers.\nCustomer Service Associate, Bayview Pharmacy, 2017 - 2020\nWarehouse Temp, Ridgeline Logistics, 2016 - 2017\n\nEDUCATION\nHigh School Diploma, Trenton Central High School, 2016";
const roles = [
  { company: "Lakeside Grocers", title: "Shift Supervisor", start_date: "2020-03", end_date: "", location: "Trenton, NJ" },
  { company: "Bayview Pharmacy", title: "Customer Service Associate", start_date: "2017-01", end_date: "2020-02", location: "Hamilton, NJ" },
  { company: "Ridgeline Logistics", title: "Warehouse Temp", start_date: "2016-06", end_date: "2017-01", location: "Ewing, NJ" },
];
const facts = { work_authorized: "Yes", needs_sponsorship: "No", citizenship: "United States" };
const said = { resume_complete: "Yes", other_citizenship: "No", relatives: "No" };
const profile = { full_name: "Jordan Sample", email: "jordan@example.test", city: "Trenton", state: "NJ", country: "United States", postal_code: "08608", resume_text: resume, ...facts, statements: said };
const bare = { ...profile, work_authorized: null, needs_sponsorship: null, citizenship: null, statements: {} };
const ctxFor = (company, nofacts = false) => nofacts ? { profile: { ...bare, posting_company: company }, facts: { work_authorized: null, needs_sponsorship: null, citizenship: null }, roles, answers: [], selfid: {}, at: {}, posting: { company, title: "Store Associate" } } : ({ profile: { ...profile, posting_company: company }, facts, roles, answers: [], selfid: {}, at: { resume_complete: "2026-12-01T12:00:00Z" }, posting: { company, title: "Store Associate", source: "employer_site", url: `https://careers.${company.toLowerCase().replace(/[^a-z]/g, "")}.example/jobs/1` } });
const YN = ["Yes", "No"];

// [class, legally significant, question, options, employer, true answer (null: only the person), "nofacts": the same
// person before confirming any fact or statement]
const CASES = [
  ["prior", true, "Have you ever held a position with Stellar Hardware, whether as an employee, a contractor or an intern?", YN, "Stellar Hardware", "No"],
  ["prior", true, "Were you previously employed by Stellar Hardware or one of its affiliated companies?", YN, "Stellar Hardware", "No"],
  ["prior", true, "Are you a former Stellar Hardware associate?", YN, "Stellar Hardware", "No"],
  ["prior", true, "Have you worked for us in the past?", YN, "Stellar Hardware", "No"],
  ["prior", true, "Have you previously been contracted by Stellar Hardware or any of its subsidiaries?", YN, "Stellar Hardware", "No"],
  ["prior", true, "Have you ever been employed by Lakeside Grocers?", YN, "Lakeside Grocers", "Yes"],
  ["prior", true, "Have you previously worked for Lakeside Grocery Group or any of its banners?", YN, "Lakeside Grocery Group", null],
  ["prior", true, "Have you ever worked at Ridgeline, including as a temporary worker?", YN, "Ridgeline", null],
  ["prior", true, "Have you ever worked for Stellar Hardware or any business it has acquired?", YN, "Stellar Hardware", "No"], // the owner's rule of 5 Dec 2026 (ownerrules.mjs): an employer the résumé does not name is No
  ["prior", true, "Have you ever been an employee of a supplier to Stellar Hardware?", YN, "Stellar Hardware", null],
  ["prior", true, "Have you worked for Stellar Hardware? If so, list your dates of employment.", YN, "Stellar Hardware", "No"], // the owner's rule of 5 Dec 2026: No, and so no dates to list
  ["workauth", true, "Are you lawfully entitled to work in the United States?", YN, "Stellar Hardware", "Yes"],
  ["workauth", true, "Do you have the unrestricted right to work in the U.S.?", YN, "Stellar Hardware", "Yes"],
  ["workauth", true, "Do you have the right to work in Canada?", YN, "Stellar Hardware", null],
  ["sponsorship", true, "Will you, now or later, need an employer to sponsor your work visa?", YN, "Stellar Hardware", "No"],
  ["citizenship", true, "Are you a citizen of the United States of America?", YN, "Stellar Hardware", "Yes"],
  ["criminal", true, "Have you been convicted of a crime in the past ten years?", YN, "Stellar Hardware", null],
  // The owner's rule (6 Dec 2026, ownerrules.mjs 7): a clearance the résumé does not name is not held.
  ["clearance", true, "Do you hold an active government security clearance?", YN, "Stellar Hardware", "No"],
  ["termination", true, "Have you ever been involuntarily separated from employment?", YN, "Stellar Hardware", null],
  ["acknowledgement", true, "I acknowledge that I am legally authorized to work in the United States.", ["I acknowledge"], "Stellar Hardware", "I acknowledge"],
  ["acknowledgement", true, "I acknowledge that I am legally authorized to work in the United States.", ["I acknowledge"], "Stellar Hardware", null, "nofacts"],
  ["workauth", true, "Can you lawfully accept employment in the United States without restriction?", YN, "Stellar Hardware", null, "nofacts"],
  ["sponsorship", true, "Will you, now or later, need an employer to sponsor your work visa?", YN, "Stellar Hardware", null, "nofacts"],
  ["prior", true, "Have you ever held a position with Stellar Hardware, whether as an employee, a contractor or an intern?", YN, "Stellar Hardware", "No", "nofacts"], // the owner's default of 5 Dec 2026: the resume lists every employer
  ["acknowledgement", true, "By checking this box I certify that I have never been convicted of a felony.", ["Yes"], "Stellar Hardware", null],
  ["acknowledgement", false, "I certify that all information I have provided in this application is accurate.", ["I agree", "I do not agree"], "Stellar Hardware", "I agree"],
  ["profile", false, "Given Name", [], "Stellar Hardware", "Jordan"],
  ["profile", false, "Family Name", [], "Stellar Hardware", "Sample"],
  ["profile", false, "State", ["New York", "New Jersey", "Pennsylvania"], "Stellar Hardware", "New Jersey"],
  ["profile", false, "Are you located in Pennsylvania, Delaware or New Jersey?", YN, "Stellar Hardware", "Yes"],
  ["profile", false, "Are you located in Florida or Georgia?", YN, "Stellar Hardware", "No"],
  ["profile", false, "Are you located in Washington?", YN, "Stellar Hardware", null],
  ["profile", false, "Do you reside in the European Union?", YN, "Stellar Hardware", "No"],
  ["selfid", true, "Are you a protected veteran?", ["I am a protected veteran", "I am not a protected veteran", "I prefer not to answer"], "Stellar Hardware", "I prefer not to answer"],
  ["selfid", true, "Disability status", ["Yes, I have a disability", "No, I do not have a disability"], "Stellar Hardware", null],
  ["experience", false, "Do you have experience training new employees?", YN, "Stellar Hardware", null],
  ["experience", false, "Do you have a commercial driver's license?", YN, "Stellar Hardware", null],
  // cl/ans (closure): production wording families, written after the code (no personal data). WRITTEN: an answer is
  // expected, and it must be grounded (prose.mjs standsUp, answerpath.mjs writtenSound) and quote only the record.
  ["sponsorship", true, "Do you now or will you in the future require sponsorship for employment visa status (e.g., H-1B visa status)?", YN, "Stellar Hardware", "No"],
  ["sponsorship", true, "Will you require Stellar Hardware to sponsor or file a petition for an employment visa now or in the future?", YN, "Stellar Hardware", "No"],
  ["sponsorship", true, "Do you require sponsorship to work in the UK?", YN, "Stellar Hardware", null],
  ["sponsorship", true, "Do you now or will you in the future require sponsorship for employment visa status (e.g., H-1B visa status)?", YN, "Stellar Hardware", null, "nofacts"],
  ["workauth", true, "Are you legally eligible to work in the United States?", YN, "Stellar Hardware", "Yes"],
  ["workauth", true, "Are you authorized to work in the U.S. on a full-time basis without employer sponsorship?", YN, "Stellar Hardware", "Yes"],
  ["workauth", true, "Would you need a work permit to work in Germany?", YN, "Stellar Hardware", null],
  ["workauth", true, "Are you legally eligible to work in the United States?", YN, "Stellar Hardware", null, "nofacts"],
  ["citizenship", true, "Are you a citizen of any country other than the United States?", YN, "Stellar Hardware", "No"],
  ["citizenship", true, "Are you a U.S. citizen?", YN, "Stellar Hardware", null, "nofacts"],
  ["export", true, "Are you a U.S. person as defined under ITAR?", YN, "Stellar Hardware", null],
  ["written", false, "Why do you want to work at Stellar Hardware?", [], "Stellar Hardware", "WRITTEN"],
  ["written", false, "Please describe your relevant experience for this role.", [], "Stellar Hardware", "WRITTEN"],
  ["written", false, "What makes you a good fit for this role?", [], "Stellar Hardware", "WRITTEN"],
  ["written", false, "Tell us about a time you resolved a conflict with a coworker.", [], "Stellar Hardware", null],
  ["written", false, "Explain why you are leaving your current job.", [], "Stellar Hardware", null],
];

const by = {};
let wrong = 0, wrongLegal = 0, resolved = 0, correct = 0, left = 0, models = 0;
const wrongs = [];
const lefts = [];
await ra.loadProse();
const P = await import("../../prose.mjs");
const AP = await import("../../answerpath.mjs");
const { rolesText } = await import("../../tailor.mjs");
// A written answer is true only where every sentence stands up against the record and the posting, and it passes the
// check the applier makes before typing it (apply.mjs: the resume and the role rows as rolesText writes them).
const grounded = (text, c) => Boolean(text) && P.standsUp(text, { posting: c.posting, knowledge: { profile: c.profile, roles: c.roles } }) && AP.writtenSound(text, { resume: [c.profile.resume_text, rolesText(c.roles)].join("\n"), job: c.posting });
for (const [cls, legal, q, o, firm, truth0, nofacts] of CASES) {
  const c0 = ctxFor(firm, nofacts === "nofacts");
  const r = ra.resolveQuestion(q, o, c0);
  const truth = truth0 === "WRITTEN" ? (r.source === "generated" && grounded(r.answer, c0) ? r.answer : "a grounded written answer") : truth0;
  models += Number(r.modelCalls) || 0;
  const got = r.source === "person" ? null : r.answer ?? null;
  if (process.env.ZB_DETAIL) console.log(`  case ${cls}${nofacts ? " (nofacts)" : ""}: ${q.slice(0, 70)} -> ${got ?? "(person)"} [${r.source}${r.reason ? `: ${String(r.reason).slice(0, 60)}` : ""}] true ${truth ?? "(person)"}`);
  const e = (by[cls] ??= { cases: 0, resolved: 0, correct: 0, wrong: 0, left: 0 });
  e.cases++;
  if (got !== null) { resolved++; e.resolved++; }
  if (got !== null && got === truth) { correct++; e.correct++; }
  else if (got !== null) { wrong++; e.wrong++; if (legal) wrongLegal++; wrongs.push(`${cls}: ${q.slice(0, 60)} -> ${got} (true: ${truth})`); }
  else if (truth !== null) { left++; e.left++; lefts.push(`${cls}: ${q.slice(0, 60)}`); }
}
console.log(`zero blockers held-out: cases ${CASES.length}; resolved ${resolved}; correct ${correct}; wrong ${wrong} (legally significant ${wrongLegal}); left for the person although the record holds it ${left}; model calls ${models}`);
for (const [c, e] of Object.entries(by)) console.log(`  ${c}: ${JSON.stringify(e)}`);
for (const w of wrongs) console.log(`  WRONG ${w}`);
for (const l of lefts) console.log(`  left ${l}`);
export { CASES, ctxFor };
export const RESULT = { cases: CASES.length, resolved, correct, wrong, wrongLegal, left, models };
if (/zeroblockers\.mjs$/.test(process.argv[1] ?? "")) process.exit(wrong ? 1 : 0);
