// Production-derived benchmark (Operation Assurance, agent REC): the masked wordings the answers audit printed from the
// production backlog (loadtest/heldout/production/wordings-<date>.txt), each with its expected outcome written by
// hand (expected-<date>.tsv: settled with which answer, the person's, or masked beyond judging), read by the one
// answer engine (resolveall.mjs resolveQuestion) for the fixture person of zeroblockers.mjs.
//
//   share of production wordings settled   wordings (and postings) the engine answers / all wordings
//   wrong                                  an answer where only the person may say, or another answer than expected: must be 0
//   by half                                odd wording lines are development, even lines held-out (never tuned on)
//   as production stands                   the same with only what the owner has confirmed so far (sponsorship)
//
// "[the employer]" is read as the posting's employer, "[name]" as a company name the posting does not carry; a struck
// word ("[…]") stays struck. Loads no browser library and not apply.mjs. Exits 1 on any wrong answer.
//   node loadtest/heldout/production.mjs [--detail]
import fs from "node:fs";
process.env.RESOLVEALL_IMPORT_ONLY = "1";
const dir = new URL("./production/", import.meta.url).pathname;
const quiet = console.log; console.log = () => {};
const { ctxFor } = await import("./zeroblockers.mjs");
const ra = await import("../../resolveall.mjs");
console.log = quiet;
const FIRM = "Zzyzx Holdings";
const YES_NO = /^(have|has|had|are|were|was|is|do|does|did|will|would|can|could|in the future will) you\b/;
const detail = process.argv.includes("--detail");

export function run() {
  const total = { wordings: 0, postings: 0, settled: 0, settledPostings: 0, wrong: 0, expectedSettled: 0, masked: 0, asStands: 0, asStandsPostings: 0 };
  const half = { dev: { wordings: 0, postings: 0, settled: 0, settledPostings: 0, recognised: 0, wrong: 0 }, held: { wordings: 0, postings: 0, settled: 0, settledPostings: 0, recognised: 0, wrong: 0 } };
  const byClass = {};
  const wrongs = [];
  for (const file of fs.readdirSync(dir).filter((f) => /^wordings-.*\.txt$/.test(f)).sort()) {
    const expected = new Map(fs.readFileSync(`${dir}${file.replace(/^wordings-/, "expected-").replace(/\.txt$/, ".tsv")}`, "utf8").split("\n").filter((l) => l && !l.startsWith("#")).map((l) => { const [n, e, c] = l.split("\t"); return [Number(n), { e, c }]; }));
    let k = 0;
    for (const [i, line] of fs.readFileSync(`${dir}${file}`, "utf8").split("\n").entries()) {
      const m = line.match(/backlog wording \[([^\]]+)\] on (\d+): (.*)$/);
      if (!m) continue;
      k++;
      const exp = expected.get(i + 1);
      if (!exp) throw new Error(`${file} line ${i + 1}: no expected outcome`);
      const n = Number(m[2]);
      const q = m[3].replace(/\[the employer\]/g, "Zzyzx").replace(/\[name\]/g, "Qwertyco");
      const options = YES_NO.test(q) ? ["Yes", "No"] : [];
      const full = ctxFor(FIRM);
      const r = ra.resolveQuestion(q, options, { ...full, posting: { ...full.posting, location: "Trenton, NJ" } });
      const got = r.source === "person" ? null : r.answer ?? null;
      // As production stands on 2 Dec 2026: the owner has confirmed sponsorship only (no statement, no other fact).
      const bare = ctxFor(FIRM, true);
      const r2 = ra.resolveQuestion(q, options, { ...bare, profile: { ...bare.profile, needs_sponsorship: "No" }, facts: { ...bare.facts, needs_sponsorship: "No" }, posting: { ...bare.posting, location: "Trenton, NJ" } });
      const got2 = r2.source === "person" ? null : r2.answer ?? null;
      const h = half[k % 2 ? "dev" : "held"];
      const c = (byClass[exp.c.replace(/:.*$/, "")] ??= { wordings: 0, postings: 0, settled: 0 });
      total.wordings++; total.postings += n; h.wordings++; h.postings += n; c.wordings++; c.postings += n;
      if (exp.e.startsWith("S:")) total.expectedSettled++;
      if (exp.e === "C") total.masked++;
      const want = exp.e.startsWith("S:") ? exp.e.slice(2) : null;
      const bad = (g) => g !== null && exp.e !== "C" && g !== want;
      if (got !== null) { total.settled++; total.settledPostings += n; h.settled++; h.settledPostings += n; c.settled++; }
      if (got2 !== null) { total.asStands++; total.asStandsPostings += n; }
      // asr/rec3: as production stands since 3 Dec 2026 03:51 UTC: work authorization confirmed too (both U.S. facts).
      const r3 = ra.resolveQuestion(q, options, { ...bare, profile: { ...bare.profile, needs_sponsorship: "No", work_authorized: "Yes" }, facts: { ...bare.facts, needs_sponsorship: "No", work_authorized: "Yes" }, posting: { ...bare.posting, location: "Trenton, NJ" } });
      const got3 = r3.source === "person" ? null : r3.answer ?? null;
      if (got3 !== null) { total.asStandsBoth = (total.asStandsBoth ?? 0) + 1; total.asStandsBothPostings = (total.asStandsBothPostings ?? 0) + n; }
      if (bad(got3)) { total.wrong++; h.wrong++; wrongs.push(`line ${i + 1} [${exp.c}] expected ${exp.e}, answered ${got3} (both facts)`); }
      if (bad(got) || bad(got2)) { total.wrong++; h.wrong++; wrongs.push(`line ${i + 1} [${exp.c}] expected ${exp.e}, answered ${got ?? got2}`); }
      if (detail) quiet(`${String(i + 1).padStart(4)} ${k % 2 ? "dev " : "held"} ${exp.e.padEnd(6)} -> ${String(got ?? "(person)").padEnd(9)} as stands ${String(got2 ?? "(person)").padEnd(9)} on ${String(n).padStart(2)} [${exp.c}]`);
    }
  }
  return { total, half, byClass, wrongs };
}

const R = run();
export const RESULT = R;
const pct = (a, b) => (b ? `${Math.round((1000 * a) / b) / 10}%` : "n/a");
console.log(`production wordings: ${R.total.wordings} on ${R.total.postings} postings; share of production wordings settled ${R.total.settled} of ${R.total.wordings} (${pct(R.total.settled, R.total.wordings)}), postings ${R.total.settledPostings} of ${R.total.postings} (${pct(R.total.settledPostings, R.total.postings)}); wrong ${R.total.wrong}; expected settled ${R.total.expectedSettled}; masked beyond judging ${R.total.masked}`);
console.log(`  as production stands (sponsorship confirmed only): settled ${R.total.asStands} wordings on ${R.total.asStandsPostings} postings`);
console.log(`  as production stands since 3 Dec 03:51 UTC (both U.S. facts confirmed): settled ${R.total.asStandsBoth ?? 0} wordings on ${R.total.asStandsBothPostings ?? 0} postings`);
for (const [name, h] of Object.entries(R.half)) console.log(`  ${name === "dev" ? "development (odd lines)" : "held-out (even lines)"}: settled ${h.settled} of ${h.wordings} wordings, ${h.settledPostings} of ${h.postings} postings; wrong ${h.wrong}`);
for (const [c, e] of Object.entries(R.byClass).sort((a, b) => b[1].postings - a[1].postings)) console.log(`  class ${c}: ${e.wordings} wordings on ${e.postings} postings, settled ${e.settled}`);
for (const w of R.wrongs) console.log(`  WRONG ${w}`);
if (/production\.mjs$/.test(process.argv[1] ?? "")) process.exit(R.total.wrong ? 1 : 0);
