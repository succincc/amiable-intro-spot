// KNOWN DEFECTS, reproduced (Operation Apex, QA agent, 1 Dec 2026).
//
// THIS FILE IS EXPECTED TO FAIL ON main 8c1c978. It is deliberately NOT run by
// unit.mjs, checks.yml, loadtest.yml or e2e.yml, so nothing goes red. Each
// case names the defect id (docs/APEX-HISTORY.md, "Defects found by QA") and
// the owning agent's area. When an owner fixes a defect, its cases here pass;
// the owner then moves them into a unit.mjs block of their own.
//
//   node loadtest/heldout/defects.mjs        (exit 1 while any defect reproduces)
//
// Pure functions only: no database, no network, no browser.
import { sponsorshipAnswer } from "../../screening.mjs";
import { sponsorshipNowOrLater } from "../../options.mjs";
import { statementAnswer } from "../../factgate.mjs";
import { keepable } from "../../formstate.mjs";
import { finalWords, pressEvidence, mayOfferAgain } from "../../submitgate.mjs";

const rows = [];
function expect(id, area, name, ok) { rows.push({ id, area, name, ok }); }

// QA-D1 (ANS, high: a legally significant answer reversed). A person who said
// they NEED sponsorship is answered "No" when the question carries the
// employer's own instruction ("answer No if you do not need sponsorship"):
// NOT_NEEDING in screening.mjs reads the instruction as the question asked the
// other way round. Live path: apply.mjs answerQuestion -> options.mjs
// sponsorshipNowOrLater -> screening.mjs sponsorshipAnswer.
for (const q of [
  "Will you now or in the future require sponsorship for employment visa status? Answer No if you do not need sponsorship.",
  "Do you require visa sponsorship? Select 'No' if you do not require sponsorship.",
  "Will you require sponsorship to work in the US? (If you will not need sponsorship, choose No.)",
]) {
  const p = { needs_sponsorship: "Yes" };
  expect("QA-D1", "ANS", `needs sponsorship stays Yes (or goes to the person): ${q}`, sponsorshipAnswer(q, p) !== "No" && sponsorshipNowOrLater(q, p) !== "No");
}

// QA-D2 (ANS, high: prior-employment answer). With the person's statement
// "my resume lists every employer" confirmed, "Have you ever worked for X?"
// is answered "No" whenever the resume does not spell X the same way
// (factgate.mjs statementAnswer -> resumeNames). An abbreviation, a former
// name or another spelling of the same employer gives a false "No".
for (const [company, resume] of [
  ["International Business Machines", "Software Engineer, IBM, 2018-2021"],
  ["Meta Platforms", "Engineer at Facebook, 2015-2019"],
  ["PricewaterhouseCoopers", "Associate, PwC, 2016-2018"],
  ["Walmart Inc.", "Sales Associate, Wal-Mart Stores, 2008-2010"],
]) {
  const r = statementAnswer(`Have you ever worked for ${company}?`, { posting_company: company, resume_text: resume, statements: { resume_complete: "Yes" } });
  expect("QA-D2", "ANS", `prior employment not answered "No" when the resume names ${company} as "${resume}"`, r !== "No");
}

// QA-D3 (SEC, with ATS/REC: evidence keeps a secret). formstate.mjs keepable
// drops a field only by a label regex with word boundaries, on the label cut
// to 300 characters, and never looks at the value. These labels keep the
// value (the engine never types SSN/DOB, but a portal's own autofill or the
// person's earlier entry can leave one in the box).
for (const q of [
  "Social-Security Number",
  "ssn_field",
  "socialSecurityNumber",
  "dateOfBirth",
  "S.S.N.",
  "Birthday",
  `${"Please read the following notice carefully before you continue. ".repeat(5)}Social Security Number`,
]) {
  const k = keepable([{ q, a: "123-45-6789", t: "text" }]);
  expect("QA-D3", "SEC", `evidence drops "${q.slice(0, 40)}${q.length > 40 ? "..." : ""}"`, k.length === 0);
}
{
  const k = keepable([{ q: "Anything else we should know?", a: "My SSN is 123-45-6789 for the background check", t: "textarea" }]);
  expect("QA-D3", "SEC", "evidence does not keep an SSN-shaped value in free text", !JSON.stringify(k).includes("123-45-6789"));
}

// QA-D4 (ATS, medium: defence in depth for duplicates/STOP/cap). advanceStep
// presses a NEXT_SELECTORS match unless finalWords() says it sends the
// application. finalWords is anchored to exact phrases, so a final button
// worded a little differently is pressed AS A STEP, outside the Submit gate
// (no begin_submit, no submitted_at mark, no STOP/cap check). Only buttons
// that also match NEXT_SELECTORS are exposed (Workday footer ids; any button
// containing "Continue" or "Next").
for (const w of ["Submit ›", "Submit →", "Submit.", "Submit and Continue", "Continue and Submit", "Review and Submit", "Agree and Submit"]) {
  expect("QA-D4", "ATS", `"${w}" is treated as a final (gated) button`, finalWords(w));
}

// QA-D5 (ATS, low: defence in depth). Where a row has no press mark
// (submitted_at, a database without migration 20261129090000, or a mark
// lost), the note is the only evidence. Employer confirmation words are not
// read as a press, so such a row may be offered again.
for (const n of ["Application submitted successfully", "Thank you for applying", "Your application has been received"]) {
  const row = { help_reason: "captcha", last_error: n };
  expect("QA-D5", "ATS", `"${n}" counts as press evidence`, pressEvidence(row) && !mayOfferAgain(row));
}

const bad = rows.filter((r) => !r.ok);
for (const r of rows) console.log(`${r.ok ? "ok      " : "DEFECT  "} ${r.id} [${r.area}] ${r.name}`);
console.log(`defects: ${bad.length} of ${rows.length} cases reproduce a known defect (${[...new Set(bad.map((r) => r.id))].join(", ") || "none"})`);
process.exit(bad.length ? 1 : 0);
