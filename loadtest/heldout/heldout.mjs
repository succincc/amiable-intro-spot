// Held-out, adversarial checks for the riskiest accuracy paths (Operation Apex, QA).
//
// Written by the QA agent from the rules, NOT from the code's own unit cases:
// none of these questions, notes or labels appears in unit.mjs or the
// selftests. They check four promises:
//   1. a legally significant answer is never guessed (sponsorship, work
//      authorisation, compound screening questions, adverse statements);
//   2. nothing whose Submit was or may have been pressed is offered again;
//   3. STOP and the daily cap hold at the Submit gate, and anything
//      unreadable holds too;
//   4. retained submission evidence drops the fields it promises to drop.
//
// Pure functions only: no database, no network, no browser. Run:
//   node loadtest/heldout/heldout.mjs
// Every case here PASSES on main 8c1c978; unit.mjs runs this file (its last block).
// Cases that FAIL on main (defects)
// are in loadtest/heldout/defects.mjs, which no workflow and no unit check
// runs; defects.mjs is not run by unit.mjs or checks.yml.
import { sponsorshipAnswer, compoundAnswer, personOnly, machineAssumed } from "../../screening.mjs";
import { statementAnswer, PERSON_TOPIC } from "../../factgate.mjs";
import { sponsorshipNowOrLater } from "../../options.mjs";
import { questionKey } from "../../normalize.mjs";
import {
  verdictOf, fallbackVerdict, heldOutcome, settleAfterPress, leftInHand,
  pressEvidence, mayOfferAgain, mayRetryMail, finalWords, PRESSING, NOT_PRESSED,
} from "../../submitgate.mjs";
import { keepable } from "../../formstate.mjs";

let pass = 0;
const fails = [];
function check(area, name, ok) {
  if (ok) pass++;
  else fails.push(`${area}: ${name}`);
}

// ---------------------------------------------------------------------------
// 1. Legally significant answers are never guessed
// ---------------------------------------------------------------------------
const SPONSOR_QS = [
  "Will you, now or at any point in the future, need an employer to sponsor a work visa for you?",
  "Do you need H-1B sponsorship?",
  "Visa sponsorship required?",
  "Would you require us to sponsor your work permit?",
  "Will you require immigration sponsorship to continue working in the US?",
  "Are you able to work for us without the need for visa sponsorship?",
];
const UNSAID = [{}, { needs_sponsorship: null }, { needs_sponsorship: "" }, { needs_sponsorship: "   " },
  // never inferred from a citizenship, a place or authorisation
  { citizenship: "United States", work_authorized: "Yes" }, { citizenship: "India" }];
for (const q of SPONSOR_QS) {
  for (const p of UNSAID) {
    check("answers", `sponsorship unsaid stays unanswered: ${q} / ${JSON.stringify(p)}`, sponsorshipAnswer(q, p) === null);
    check("answers", `sponsorshipNowOrLater unsaid stays unanswered: ${q} / ${JSON.stringify(p)}`, sponsorshipNowOrLater(q, p) === null);
  }
}
// Another country's sponsorship or work rights are never answered from U.S. facts.
for (const q of [
  "Will you require sponsorship to work in the United Kingdom?",
  "Do you require a visa to work in Canada?",
  "Will you need sponsorship to work in any EU country?",
  "Do you need a work permit for Ireland?",
  "Will you need sponsorship to work outside the US?",
]) {
  for (const v of ["Yes", "No"]) {
    check("answers", `other-country sponsorship not answered: ${q} (${v} on file)`, sponsorshipAnswer(q, { needs_sponsorship: v }) === null);
  }
}
// A "currently" question is not answered from a future need.
check("answers", "Yes on file does not answer a 'currently require' question",
  sponsorshipNowOrLater("Do you currently require visa sponsorship?", { needs_sponsorship: "Yes" }) === null);

// Compound questions: Yes only where every part is on the record.
const COMPOUND = [
  ["Are you over 18 and willing to submit to a drug screen?", { over_18: "Yes" }],
  ["Are you authorized to work in the United States and at least 21 years of age?", { work_authorized: "Yes" }],
  ["Are you at least 18 and authorized to work in the US?", { over_18: "Yes" }],
  ["Are you at least 18 and authorized to work in the US?", { work_authorized: "Yes" }],
];
for (const [q, p] of COMPOUND) {
  const r = compoundAnswer(q, p);
  check("answers", `compound with a part unsaid is not Yes: ${q} / ${JSON.stringify(p)}`, r.answer !== "Yes");
}
check("answers", "compound with an 'under 18' part goes to the person",
  compoundAnswer("Are you under 18 years of age and authorized to work in the US?", { over_18: "Yes", work_authorized: "Yes" }).answer === null);

// Adverse statements: only a person's own "No" is ever used; "Yes" or nothing waits.
for (const [q, id] of [
  ["Have you ever been let go from a job?", "terminated"],
  ["Have you ever been asked to resign from a position?", "terminated"],
  ["Are you currently bound by a non-solicitation agreement with a former employer?", "restrictive_agreement"],
  ["Have you ever been debarred by a federal agency?", "debarment"],
]) {
  check("answers", `adverse statement unsaid waits: ${q}`, statementAnswer(q, { statements: {} }) === null);
  check("answers", `adverse statement 'Yes' is not typed for them: ${q}`, statementAnswer(q, { statements: { [id]: "Yes" } }) === null);
}
// resume_complete never answers prior employment when the resume names the employer, or without the statement.
check("answers", "prior employment: resume names the employer -> not answered",
  statementAnswer("Have you previously worked for Northwind Traders?", { posting_company: "Northwind Traders", resume_text: "Cashier, Northwind Traders, 2019-2021", statements: { resume_complete: "Yes" } }) === null);
check("answers", "prior employment: no statement -> not answered",
  statementAnswer("Have you previously worked for Northwind Traders?", { posting_company: "Northwind Traders", resume_text: "Cashier, Contoso, 2019", statements: {} }) === null);
check("answers", "prior employment: no company known -> not answered",
  statementAnswer("Have you ever worked for this company?", { posting_company: "", resume_text: "Cashier, Contoso", statements: { resume_complete: "Yes" } }) === null);

// Person-only topics (criminal history, clearance, relatives, conflicts).
for (const q of [
  "Have you ever pleaded guilty to a misdemeanor?",
  "Do you currently hold an active Secret clearance?",
  "Do you hold a valid CDL licence?",
]) check("answers", `person-only: ${q}`, personOnly(q));
for (const q of [
  "Is any member of your immediate family employed by this employer?",
  "Do you have any financial interest in a competitor of this employer?",
  "Have you previously applied to this employer before?",
]) check("answers", `person topic: ${q}`, PERSON_TOPIC.test(questionKey(q)));
// An answer this program assumed is never the person's, whatever page left it.
check("answers", "machine-assumed: generated, provenance unknown", machineAssumed({ generated: true, provenance: null }));
check("answers", "machine-assumed: generated, provenance said by the person is theirs", !machineAssumed({ generated: true, provenance: "person" }));

// ---------------------------------------------------------------------------
// 2. Nothing pressed (or maybe pressed) is offered again
// ---------------------------------------------------------------------------
const PRESSED_ROWS = [
  { submitted_at: "2026-12-01T10:00:00Z", help_reason: "captcha", last_error: "a picture challenge appeared" },
  { applied_at: "2026-12-01T10:00:00Z", help_reason: "login" },
  { confirm_state: "pending", help_reason: "error", last_error: `${NOT_PRESSED} odd` },
  { confirmed_at: "2026-12-01T10:00:00Z" },
  { help_reason: "unconfirmed" },
  { help_reason: "interrupted" },
  { help_reason: PRESSING },
  null,
];
for (const r of PRESSED_ROWS) {
  check("duplicates", `press evidence: ${JSON.stringify(r)}`, pressEvidence(r));
  if (r) check("duplicates", `never offered again: ${JSON.stringify(r)}`, !mayOfferAgain(r));
}
// Round trip: every note the engine itself writes after a press is read back as a press.
const AFTER_PRESS = [
  { status: "queued", note: "the page reloaded" },
  { status: "needs_help", help_reason: "captcha", note: "a human check appeared after the button" },
  { status: "needs_help", help_reason: "error", note: "Timeout 30000ms exceeded" },
  { status: "skipped", skip_reason: "listing closed" },
  { status: "needs_help", help_reason: "login", note: "sign in to continue" },
  null,
];
for (const o of AFTER_PRESS) {
  const s = settleAfterPress(o, true);
  const row = { help_reason: s.help_reason, last_error: s.note };
  check("duplicates", `after a press, filed unconfirmed: ${JSON.stringify(o)}`, s.status === "needs_help" && s.help_reason === "unconfirmed");
  check("duplicates", `after a press, never offered again: ${JSON.stringify(o)}`, !mayOfferAgain(row) && pressEvidence({ last_error: s.note }));
}
// A stopped run's rows: pressed -> never again; the mark-kept unpressed -> back (one attempt).
for (const markKept of [false, true]) {
  const l = leftInHand({ submitted_at: "2026-12-01T10:00:00Z" }, { markKept });
  check("duplicates", `left in hand after a press (markKept ${markKept}) is unconfirmed`, l.help_reason === "unconfirmed" && pressEvidence({ help_reason: l.help_reason, last_error: l.last_error }));
  const m = leftInHand({ help_reason: PRESSING }, { markKept });
  check("duplicates", `left in hand while pressing (markKept ${markKept}) is unconfirmed`, m.help_reason === "unconfirmed");
}
check("duplicates", "left in hand, no mark kept and none on record -> interrupted, not queued",
  leftInHand({}, { markKept: false }).help_reason === "interrupted");
// The held-at-the-button notes: pressed before -> never again.
{
  const h = heldOutcome("pressed");
  check("duplicates", "held: pressed before -> unconfirmed and never offered again", h.help_reason === "unconfirmed" && !mayOfferAgain({ help_reason: h.help_reason, last_error: h.note }));
}
// An emailed-code wait after a press is never retried.
check("duplicates", "emailed code after a press: no retry", !mayRetryMail({ help_reason: "email_verification", submitted_at: "2026-12-01T10:00:00Z" }));
check("duplicates", "emailed code, note says submitted: no retry", !mayRetryMail({ help_reason: "email_verification", last_error: "The application was submitted; confirm your email" }));
// An error parked without the not-pressed mark or pre-press words is not offered again.
for (const note of ["Unexpected token < in JSON", "Target closed", "frame was detached"]) {
  check("duplicates", `error without the not-pressed mark stays parked: ${note}`, !mayOfferAgain({ help_reason: "error", last_error: note }));
}

// ---------------------------------------------------------------------------
// 3. STOP and the cap at the Submit gate; unreadable holds
// ---------------------------------------------------------------------------
const base = { watched: true, autopilot: true, cap: 300, pressedToday: 0, marked: true };
check("stop", "baseline go", fallbackVerdict(base) === "go");
for (const autopilot of [false, null, "true", "false", 1, 0, "yes"]) {
  check("stop", `autopilot ${JSON.stringify(autopilot)} is not go`, fallbackVerdict({ ...base, autopilot }) !== "go");
}
check("stop", "autopilot unread is unknown", fallbackVerdict({ ...base, autopilot: undefined }) === "unknown");
for (const [cap, n] of [[300, 300], [300, 301], ["300", "300"], [0, 0], [1, 5]]) {
  check("cap", `cap ${cap} pressed ${n} -> cap`, fallbackVerdict({ ...base, cap, pressedToday: n }) === "cap");
}
for (const [cap, n] of [[undefined, 0], ["three hundred", 0], [300, undefined], [300, "many"], [NaN, 0]]) {
  check("cap", `cap/count unreadable (${cap}, ${n}) -> unknown`, fallbackVerdict({ ...base, cap, pressedToday: n }) === "unknown");
}
check("stop", "mark unread -> unknown", fallbackVerdict({ ...base, marked: undefined }) === "unknown");
check("stop", "mark gone -> gone", fallbackVerdict({ ...base, marked: false }) === "gone");
for (const a of [null, undefined, "", "GO", "Go", ["go "], { begin_submit: "ok" }, 1, true, [], {}]) {
  check("stop", `begin_submit answer ${JSON.stringify(a)} is not go`, verdictOf(a) !== "go");
}
for (const v of ["stopped", "cap", "unknown", "something-new"]) {
  const h = heldOutcome(v);
  check("stop", `held (${v}) is not pressed and not counted sent`, h.status === "queued" && !h.status.includes("applied"));
}
// settleAfterPress never turns a held (not pressed) outcome into a send.
check("stop", "held at the gate stays held even if 'pressed' is passed", settleAfterPress(heldOutcome("stopped"), true).status === "queued");
// The final button is never pressed as a step (these are the gate's words).
for (const w of ["Submit", "SUBMIT", "Submit Application", "submit  my application", "Send application", "Finish", "Complete your application", "Apply"]) {
  check("stop", `final words: ${w}`, finalWords(w));
}
for (const w of ["Next", "Continue", "Save and Continue", "Review"]) check("stop", `not final words: ${w}`, !finalWords(w));

// ---------------------------------------------------------------------------
// 4. Retained evidence drops secrets it promises to drop
// ---------------------------------------------------------------------------
const SECRET_LABELS = [
  "Social Security Number", "SSN (last 4)", "Your SSN", "Social Insurance Number (Canada)",
  "Date of Birth (MM/DD/YYYY)", "Birth date", "DOB", "Bank Account Number", "Routing number",
  "Credit card number", "CVV", "IBAN", "Password", "Confirm password", "Passcode",
  "One-time code", "Enter the verification code we e-mailed you",
  "  social   security   number  ", "SOCIAL SECURITY NUMBER",
];
const kept = keepable([...SECRET_LABELS.map((q) => ({ q, a: "x-secret-x", t: "text" })), { q: "First name", a: "Ada", t: "text" }]);
check("evidence", "secret labels dropped, ordinary field kept", kept.length === 1 && kept[0].q === "First name");
check("evidence", "no kept value is a dropped secret", !JSON.stringify(kept).includes("x-secret-x"));
{
  const many = keepable(Array.from({ length: 400 }, (_, i) => ({ q: `Q${i}`, a: "y".repeat(9000), t: "textarea-very-long-type" })));
  check("evidence", "at most 150 fields kept", many.length === 150);
  check("evidence", "answers capped at 4,000 characters", many.every((f) => f.a.length <= 4000));
  check("evidence", "type capped at 12 characters", many.every((f) => f.t.length <= 12));
}
check("evidence", "garbage in -> nothing kept", keepable(null).length === 0 && keepable("x").length === 0 && keepable([null, {}, { q: "", a: "" }]).length === 0);

console.log(`heldout: ${pass} passed, ${fails.length} failed`);
for (const f of fails) console.log(`  FAIL ${f}`);
process.exit(fails.length ? 1 : 0);
