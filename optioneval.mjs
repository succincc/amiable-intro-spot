// How well the option-aware answers (options.mjs) do over a written corpus
// of questions and the employers' own option lists (loadtest/option-corpus.json):
// Workday, Greenhouse, Lever and iCIMS shapes, with the tricky ones —
// another country's work rights, sponsorship now against in the future,
// two questions in one, ranges, negations, "prefer not to say".
//
//   node optioneval.mjs            the figures
//   node optioneval.mjs --cases    and each case that missed
//
// Offline: no model, no database, no network. Counts only.
//
// Reported: accuracy (the route and the line both as expected), the share
// settled without the model (deterministic or saved), wrong answers (a line
// chosen that is not the expected one, or chosen where the person or the
// model should have been asked: must be 0), and an estimate of the model
// calls this saves against the engine before it, which matched a saved or
// rules answer only where the list held those very words, and asked the
// model one question at a time.
import "./quiet.mjs";
import fs from "node:fs";
import { topicOf } from "./options.mjs";
import { chooseKnown } from "./knowledge.mjs";
import { personOnly } from "./screening.mjs";
import { questionKey } from "./normalize.mjs";

// What the engine before never put to the model (as it stood before
// options.mjs): kept fixed here, so that widening NEVER_MODEL does not
// shrink the "before" the savings are counted against.
const NEVER_BEFORE = new Set(["compound", "selfid", "workauth", "sponsorship", "citizenship", "clearance", "criminal", "age"]);

/** The figures for a corpus. Pure, so unit.mjs holds it to them. */
export function evaluate(corpus, batchSize = 8) {
  const out = { cases: 0, right: 0, wrong: 0, deterministic: 0, saved: 0, model: 0, person: 0, missed: [], byStyle: {}, before: { model: 0, calls: 0 }, after: { calls: 0 } };
  const pagesBefore = {};
  const pagesAfter = {};
  for (const c of corpus.cases ?? []) {
    out.cases++;
    const profile = corpus.profiles?.[c.profile] ?? {};
    // The answer stack as the applier runs it: the record's knowledge first
    // (knowledge.mjs), then the option-aware rules (options.mjs). A profile's
    // _roles and _answers are its experience bank and its own saved answers.
    const know = { profile, roles: profile._roles ?? [], answers: profile._answers ?? [], now: corpus.now ?? undefined, company: c.posting?.company ?? "" };
    const got = chooseKnown({ question: c.question, options: c.options, profile, posting: c.posting ?? {}, want: c.want ?? null, wantFrom: c.wantFrom ?? null, know });
    const e = c.expect ?? {};
    const picked = got.route === "deterministic" || got.route === "saved";
    const ok = got.route === e.route && (picked ? got.pick === e.pick : true);
    const wrongPick = picked && !(["deterministic", "saved"].includes(e.route) && got.pick === e.pick);
    if (ok) out.right++;
    else out.missed.push({ id: c.id, want: e, got: { route: got.route, pick: got.pick, rule: got.rule } });
    if (wrongPick) out.wrong++;
    out[got.route]++;
    const s = (out.byStyle[c.style] ??= { cases: 0, right: 0, settled: 0 });
    s.cases++;
    if (ok) s.right++;
    if (picked) s.settled++;
    // The engine before: the saved or rules answer only where the list held
    // its very words; nothing for a question only the person may answer;
    // the model, one call a question, for the rest.
    const k = (t) => questionKey(t);
    const literal = c.want != null && c.options.some((o) => k(o) === k(c.want));
    const neverAsked = personOnly(c.question) || NEVER_BEFORE.has(topicOf(c.question, c.posting?.company ?? ""));
    if (!literal && !neverAsked) {
      out.before.model++; out.before.calls++; pagesBefore[c.page] = (pagesBefore[c.page] ?? 0) + 1;
      // Where a question the engine before put to the model goes now.
      if (picked) out.before.nowSettled = (out.before.nowSettled ?? 0) + 1;
      else if (got.route === "person") out.before.nowPerson = (out.before.nowPerson ?? 0) + 1;
    }
    if (got.route === "model") pagesAfter[c.page] = (pagesAfter[c.page] ?? 0) + 1;
  }
  // Batched: the questions of one page left for the model, in calls of batchSize.
  out.after.calls = Object.values(pagesAfter).reduce((a, n) => a + Math.ceil(n / batchSize), 0);
  out.after.model = out.model;
  out.pages = Object.keys(pagesBefore).length;
  out.accuracy = out.cases ? out.right / out.cases : 0;
  out.coverage = out.cases ? (out.deterministic + out.saved) / out.cases : 0;
  out.perCall = out.after.calls ? out.after.model / out.after.calls : 0;
  // Of the lines chosen without the model, how many the corpus can check
  // (all of them: each case says its line) and how many were the line.
  out.checked = out.deterministic + out.saved;
  out.checkedRight = out.checked - out.wrong;
  return out;
}

/** The report, as lines. */
export function report(r) {
  const pct = (x) => `${Math.round(100 * x)}%`;
  return [
    `cases: ${r.cases}; as expected ${r.right} (${pct(r.accuracy)}); wrong answers ${r.wrong}`,
    `settled without the model: ${r.deterministic + r.saved} (${pct(r.coverage)}): ${r.deterministic} from the record, ${r.saved} from a saved answer in this list's words; to the model ${r.model}; to the person ${r.person}`,
    `model, the engine before: ${r.before.model} question(s), ${r.before.calls} call(s); now: ${r.after.model} question(s), ${r.after.calls} call(s) batched by page; saved ${r.before.model - r.after.model} question(s), ${r.before.calls - r.after.calls} call(s); of the questions the engine before put to the model, ${r.before.nowSettled ?? 0} are now settled from the record or a saved answer and ${r.before.nowPerson ?? 0} go to the person (a fact nobody may guess)`,
    `answers chosen without the model checked against the case: ${r.checkedRight} of ${r.checked} the expected line; questions per model call, batched: ${r.perCall.toFixed(1)}`,
    `by portal: ${Object.entries(r.byStyle).map(([k, s]) => `${k} ${s.right}/${s.cases} as expected, ${s.settled} settled`).join("; ")}`,
    "the corpus is written by the same hand as the rules, made-up and not drawn from live forms: its coverage is what these shapes allow, not a measure of live traffic",
  ];
}

if (process.argv[1] && import.meta.url === new URL(`file://${process.argv[1]}`).href) {
  const corpus = JSON.parse(fs.readFileSync(new URL("./loadtest/option-corpus.json", import.meta.url), "utf8"));
  const r = evaluate(corpus);
  for (const l of report(r)) console.log(l);
  if (process.argv.includes("--cases")) for (const m of r.missed) console.log(`missed ${m.id}: wanted ${JSON.stringify(m.want)}, got ${JSON.stringify(m.got)}`);
  process.exit(r.wrong ? 1 : 0);
}
