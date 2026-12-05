// What naming each stop item whole changes (apx/ans, stopwords.mjs), measured
// on held-out recorded questions that none of the fix's own checks use:
// loadtest/answer-path.json `deduce` (46 questions with the answer the
// person's record gives, or null where only the person can say) and the
// questions of loadtest/option-corpus.json longer than a label was kept to
// (with the line the record should choose, or "person").
//
// Before: the note as the applier wrote it until now (a label kept to 60,
// the note to 300). After: the note stopwords.mjs writes. Each note is read
// back by the answer path (answerpath.mjs planPosting) with no other wording
// on record, as for the 43 production questions "cut short, no whole
// wording". Reported, before and after: questions answered from the record,
// answered correctly, wrong (answered where the person must say, or a
// different answer from the expected one: must be 0), cut short, model
// calls. Offline: no model, no database, no network. Counts only.
//
//   node stopbench.mjs           the figures
//   node stopbench.mjs --json    the same as JSON
import "./quiet.mjs";
import fs from "node:fs";
import { planPosting, planAnswer, stemPlan } from "./answerpath.mjs";
import { postingCountry } from "./screening.mjs";

const planPostingCountry = (location) => { const c = postingCountry(location); return c ? { posting_country: c } : {}; };
import { missingNote } from "./stopwords.mjs";

const read = (f) => JSON.parse(fs.readFileSync(new URL(f, import.meta.url), "utf8"));

/** The note as the applier wrote it before apx/ans: a label kept to 60, the note to 300. Pure. */
export function legacyNote(filled, items) {
  const list = [...new Set(items.map((q) => String(q).slice(0, 60)))].slice(0, 5).join("; ");
  return `Filled ${filled} fields, but ${items.length} required item${items.length === 1 ? " is" : "s are"} still empty — submitting would be rejected. Stopped before clicking: ${list}`.slice(0, 300);
}

const norm = (t) => String(t ?? "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();

/** The record's answer to the first item a note names, or null (the person's). Pure. */
export function answerOf(note, company, ctx, { location = null, options = [] } = {}) {
  const job = { id: 1, company, location, last_error: note };
  const plan = planPosting(job, ctx);
  const i = plan.items[0];
  if (!i) return { answer: null, cut: false, modelCalls: 0 };
  if (i.source === "person") return { answer: null, cut: Boolean(i.cut), modelCalls: i.modelCalls ?? 0 };
  const p = { ...(ctx.profile ?? {}), posting_company: company };
  // A question read whole is answered against the form's own list, as the applier meets it on the next visit.
  const r = i.stem ? stemPlan(i.question, company, p, ctx.at ?? {}) : planPosting({ ...job, last_error: note }, ctx).items[0] && planAnswer(i.question, i.cut ? [] : options, { ...ctx, profile: { ...p, ...(planPostingCountry(location)) }, posting: job });
  return { answer: r?.answer ?? null, cut: Boolean(i.cut), modelCalls: i.modelCalls ?? 0 };
}

/** The held-out cases, each { q, company, ctx, want } (want null: only the person may answer). */
export function heldOut() {
  const out = [];
  const ap = read("./loadtest/answer-path.json");
  for (const e of ap.deduce ?? []) {
    // An example's own standing answers ("standing"), as the person gave them; without, the owner's defaults (standing.mjs).
    const standing_answers = Object.fromEntries(Object.entries(e.standing ?? {}).map(([k, v]) => [k, { value: v, at: "2026-12-03T00:00:00Z" }]));
    out.push({ set: "answer-path deduce", q: e.q, company: e.company ?? "", want: e.answer ?? null, ctx: { profile: { resume_text: e.resume ?? "", citizenship: e.citizenship ?? "", statements: e.statements ?? {}, standing_answers }, at: { resume_complete: e.at ?? null }, waiting: [], wordings: [], model: false } });
  }
  const oc = read("./loadtest/option-corpus.json");
  for (const c of oc.cases ?? []) {
    if (String(c.question ?? "").length <= 60) continue;
    const route = c.expect?.route ?? "";
    // Only cases whose expected outcome the record alone settles: a rules line, or the person.
    if (route !== "deterministic" && route !== "person") continue;
    const want = route === "person" ? null : c.want ?? c.expect?.pick ?? null;
    out.push({ set: "option corpus (long)", q: c.question, company: c.company ?? "", want, pick: c.expect?.pick ?? null, options: c.options ?? [], location: c.posting?.location ?? null, ctx: { profile: { ...(oc.profiles?.[c.profile] ?? {}) }, at: {}, waiting: [], wordings: [], model: false } });
  }
  return out;
}

/** One side's figures over the cases. `writer(filled, items)`: the note writer. Pure. */
export function measure(cases, writer) {
  const r = { cases: cases.length, answered: 0, correct: 0, wrong: 0, wrongPerson: 0, cut: 0, modelCalls: 0, personRight: 0 };
  for (const c of cases) {
    const got = answerOf(writer(9, [c.q, "Desired start date"]), c.company, c.ctx, { location: c.location ?? null, options: c.options ?? [] });
    r.modelCalls += got.modelCalls;
    if (got.cut) r.cut++;
    if (got.answer === null || got.answer === undefined || got.answer === "") {
      if (c.want === null) r.personRight++;
      continue;
    }
    r.answered++;
    const a = norm(got.answer);
    const ok = c.want !== null && (a === norm(c.want) || (c.pick && (norm(c.pick) === a || norm(c.pick).startsWith(`${a} `))));
    if (ok) r.correct++;
    else { r.wrong++; if (c.want === null) r.wrongPerson++; }
  }
  return r;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const cases = heldOut();
  const before = measure(cases, legacyNote);
  const after = measure(cases, missingNote);
  if (process.argv.includes("--json")) console.log(JSON.stringify({ before, after }));
  else {
    const pct = (n, d) => (d ? `${((100 * n) / d).toFixed(1)}%` : "n/a");
    for (const [name, r] of [["before (label kept to 60, note to 300)", before], ["after (each item named whole)", after]]) {
      console.log(`${name}: held-out questions ${r.cases}; answered from the record ${r.answered} (${pct(r.answered, r.cases)}); correct ${r.correct}; wrong ${r.wrong} (where only the person may say ${r.wrongPerson}); left to the person rightly ${r.personRight}; read as cut short ${r.cut}; model calls ${r.modelCalls}`);
    }
  }
}
