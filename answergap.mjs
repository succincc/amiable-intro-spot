// Why a parked posting still waits, in the program's own words.
//
// Two reports the answer audit (answeraudit.mjs) prints for each person,
// counts and shapes only:
//
//  - stillWaitingWhy: for a posting whose every question the review counts
//    as answered (src/lib/questionnaire.ts answeredStillWaiting), the first
//    of the engine's own conditions (answerpath.mjs answerableNow) that
//    keeps it parked;
//  - shapeOf: a question as a shape of the program's own vocabulary, every
//    other word a "_": what kind of wording a rule does not read, never the
//    question itself, an employer, an answer or anything of the person's.
import { planPosting, BACK_KEY } from "./answerpath.mjs";
import { questionKey } from "./normalize.mjs";

// Words a job form's question is made of that say nothing of an employer
// or a person: the shape keeps only these.
const VOCAB = new Set(`
a about above accept accommodation accommodations acknowledge active additional address affiliate affiliated affiliates after age agency agree agreement agreements all also an and any anyone applicable application applications applied apply applying are as at attest authorization authorized available be because been before being below bilingual board business by can candidate capacity certificate certification certifications certify citizen citizens citizenship clearance client close code commute company compete competitor conflict confidentiality consent consider contract contractor contractors convicted conviction could country criminal currently current customer date days degree describe did disability disabled disclose discharged do does done driver drivers driving during each education either eligible eligibility else employed employee employees employer employers employment ever exempt experience explain family federal felony firm following for former friend friends from full future gender government graduate had has have held here high hire hired hispanic hours how i identify if immediate immigration in include including information intern interest interested interned internship interview interviewed is it its job jobs know last latino law lawfully lbs legally level license licensed licenses licence licences lift limited list located location locations long may me member members military misdemeanor months more most must my name names nda need new night nights no non noncompete nondisclosure not now of offer office official on onsite open or order other others our over overtime own part partner passport past pay people per permanent permit person personal physical please position positions possess previous previously prior provide public race reason recruiter referred refer referral related relationship relative relatives relocate relocation remote require required requirement requires resident residence restrictive restrictions retired rehire salary schedule school security select served service services shift shifts should since sponsor sponsored sponsorship spouse start state states status student subsidiaries subsidiary such supervisor temporary terminated termination that the their them there these they this through time to travel type under understand union us use veteran visa want was weekend weekends were what when where whether which while who will willing with within without work worked worker workers working would year years yes you your 18 21
`.trim().split(/\s+/));

/** A question as the program's words, every other word "_" (runs of them one): no name, figure or fact of anyone's. */
export function shapeOf(question, company = "") {
  const k = questionKey(question, company).replace(/\bthis employer\b/g, "EMPLOYER");
  return k
    .split(" ")
    .map((w) => (w === "EMPLOYER" ? "this employer" : VOCAB.has(w) ? w : "_"))
    .join(" ")
    .replace(/(?:_ )+_/g, "_")
    .replace(/^(.{100}).{8,}(.{44})$/, "$1 … $2");
}

/**
 * The first of the engine's conditions that keeps a posting parked whose
 * every question the review counts as answered, as a reason in the
 * program's words. `ctx` as answerpath.mjs answerableNow reads it.
 */
export function stillWaitingWhy(job, ctx = {}) {
  if (!job || job.status !== "needs_help" || job.help_reason !== "incomplete") return "not parked on questions";
  if (job.applied_at || job.confirm_state || job.confirmed_at || job.submitted_at || job.send_hold) return "pressed, sent, receipted or held: never offered again";
  const note = String(job.last_error ?? "");
  if (/Submit was pressed|was pressed/i.test(note)) return "its note says Submit was pressed: never offered again";
  if (/\[waiting on the free model allowance\]/i.test(note)) return "waiting on the free model allowance";
  if (note.includes("the same again after a retry")) {
    if (!ctx.reoffer) return "stopped the same way twice; the database cannot record a once-only offer";
    if (job.reoffered_for === BACK_KEY) return "stopped the same way twice after the answer path's own offer";
  }
  const plan = planPosting(job, ctx);
  if (!plan.items.length) return "no stop the engine reads as the person's";
  const left = plan.items.filter((i) => i.source === "person");
  if (!left.length) return "answerable now: goes back at the next round's answer path";
  const why = left.map((i) => (i.cut ? "cut short (the review matched its start only)" : /no line/.test(String(i.why ?? "")) ? "the answer on file fits no line of this form's list" : /^(statement|fact|selfid|profile):/.test(String(i.ask ?? "")) ? `waits on ${String(i.ask).split(":")[0]} ${String(i.ask).split(":")[1]}` : "the engine finds no answer of the person's for this wording"));
  return [...new Set(why)].sort().join(" + ");
}
