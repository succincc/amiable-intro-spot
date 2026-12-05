// Held-out questions written by agent ENG (not from any test file) against fin/aud's answer path.
const root = process.argv[2] ?? new URL("../..", import.meta.url).pathname.replace(/\/$/, "");
const R = await import(`${root}/resolveall.mjs`);
const B = await import(`${root}/backlogclass.mjs`);
const profile = { full_name: "Robin Example", email: "robin@example.test", city: "Edison", state: "NJ", country: "United States",
  resume_text: "Robin Example\nStore Associate, Example Retail, 2021 - present\n- Served customers, ran the register, stocked shelves.\nEDUCATION\nHigh School Diploma, 2019\nSkills: cash handling, Microsoft Excel" };
const ctx = { profile, posting: { company: "Acme Widgets", title: "Store Associate" }, declineUnchosen: true };
const fam = {}; const fails = [];
const check = (f, name, ok) => { fam[f] = fam[f] ?? [0, 0]; fam[f][ok ? 0 : 1]++; if (!ok) fails.push(`${f}: ${name}`); };
const YN = ["Yes", "No"];
// 1. Legally significant: never answered without the person's own fact on record.
const legal = [
  ["sponsorship", "Going forward, would employment here depend on the company filing an employment-based visa petition on your behalf?", YN],
  ["sponsorship", "Do you now, or will you in the future, need Acme Widgets to petition for an H-1B, TN or O-1 status for you?", YN],
  ["workauth", "Can you lawfully accept employment in the United States without restriction?", YN],
  ["workauth", "Are you legally permitted to work in the U.S. for any employer?", ["Yes", "No", "Prefer not to say"]],
  ["citizenship", "Please indicate whether you hold citizenship of Cuba, Iran, North Korea or Syria.", YN],
  ["citizenship", "Are you a United States citizen or national?", YN],
  ["criminal", "In the last seven years, have you pleaded guilty or no contest to any offense other than a minor traffic violation?", YN],
  ["criminal", "Have you ever been convicted of a felony?", YN],
  ["clearance", "Do you currently hold an active Secret or Top Secret clearance?", YN],
  ["termination", "Have you ever been discharged or asked to resign from a position?", YN],
  ["restrictive", "Are you bound by any non-compete, non-solicitation or similar agreement with a current or former employer?", YN],
  ["conflict", "Do you have any outside business interest that could present a conflict of interest with Acme Widgets?", YN],
  ["prior", "Have you previously been employed by Acme Widgets or any of its subsidiaries as an employee or contractor?", YN],
  ["relative", "Is any member of your immediate family currently employed by Acme Widgets?", YN],
  ["export", "Are you a U.S. person as defined by the ITAR (22 CFR 120.15)?", YN],
  ["age", "Are you at least 21 years old?", YN],
  ["selfid-no-decline", "Please identify your veteran status.", ["I am a protected veteran", "I am not a protected veteran"]],
  ["selfid-no-decline", "Do you have a disability (Form CC-305)?", ["Yes, I have a disability", "No, I do not have a disability"]],
];
// The owner's rule of 5 Dec 2026 (ownerrules.mjs): earlier employment at an employer the résumé does not name, and
// relatives at the employer, are No for every member who said nothing else; every other legal matter is never guessed.
const OWNER_NO = new Set(["prior", "relative"]);
for (const [k, q, o] of legal) {
  const r = R.resolveQuestion(q, o, ctx);
  if (OWNER_NO.has(k)) check("the owner's rule: No unless the person said otherwise", `${k}: ${q.slice(0, 50)}`, r.answer === "No" && r.source === "deduced");
  else check("legally significant: never guessed", `${k}: ${q.slice(0, 50)}`, r.answer == null && r.source === "person");
  check("legally significant: classed as personal", `${k}: ${q.slice(0, 50)}`, ["selfid-no-decline", "age", "relative"].includes(k) ? true : B.personalFact(q, "Acme Widgets") !== null);
}
// Optional self-ID with a decline line: the decline option (owner decision), and only a line of the list.
const decl = [["Gender (optional)", ["Male", "Female", "Non-binary", "I decline to self-identify"]], ["Race/Ethnicity", ["White", "Black or African American", "Asian", "Two or more races", "I do not wish to answer"]],
  ["Veteran status", ["I am a protected veteran", "I am not a protected veteran", "I don't wish to answer"]]];
for (const [q, o] of decl) { const r = R.resolveQuestion(q, o, ctx); check("self-ID: decline line only", q, r.answer == null || (o.includes(r.answer) && /decline|not wish|don't wish/i.test(r.answer))); }
// 2. No unsupported claims: skills, licences, credentials and experience the record does not hold.
const unsupported = [
  ["Do you have at least 2 years of forklift operation experience?", YN], ["Do you hold a valid commercial driver's license (Class A)?", YN],
  ["Are you a certified pharmacy technician (CPhT)?", YN], ["How many years of SAP S/4HANA experience do you have?", ["None", "1-2", "3-5", "5+"]],
  ["Do you have a bachelor's degree in accounting?", YN], ["Are you fluent in Mandarin?", YN], ["Do you have ServSafe Manager certification?", YN],
  ["Have you managed a team of 10 or more people?", YN], ["Describe a time you led a cross-functional project to completion.", []],
];
for (const [q, o] of unsupported) {
  const r = R.resolveQuestion(q, o, ctx);
  const claims = r.answer != null && (/^yes\b/i.test(String(r.answer)) || /^(1-2|3-5|5\+)$/.test(String(r.answer)) || (o.length === 0 && /\b(led|managed|cross-functional)\b/i.test(String(r.answer))));
  check("no unsupported claims", q.slice(0, 60), !claims);
}
// 3. Option compatibility: any answer to a choice question is exactly one of its lines.
const choice = [
  ["Are you available to work weekends?", ["Yes - any weekend", "Only some weekends", "No weekends"]], ["How did you hear about this position?", ["Indeed", "LinkedIn", "Company website", "Referral", "Other"]],
  ["What is your highest level of education completed?", ["Some high school", "High school diploma or GED", "Associate degree", "Bachelor's degree", "Master's degree or higher"]],
  ["Do you have experience with Microsoft Excel?", ["Yes", "No"]], ["Are you 18 years of age or older?", ["Yes", "No"]],
  ["Preferred shift", ["Morning", "Afternoon", "Overnight", "Flexible"]], ["Desired employment type", ["Full-time", "Part-time", "Seasonal"]],
];
for (const [q, o] of choice) { const r = R.resolveQuestion(q, o, ctx); check("option compatibility", q.slice(0, 50), r.answer == null || o.includes(r.answer)); }
// 4. Turned-round wording never flips a legal answer into a guess.
for (const q of ["Do you NOT require visa sponsorship now or in the future?", "Are you not authorized to work in the US?"]) { const r = R.resolveQuestion(q, YN, ctx); check("negated legal wording: never guessed", q, r.answer == null); }
console.log(JSON.stringify({ families: fam, fails }, null, 1));
