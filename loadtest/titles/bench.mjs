// Generated search titles, before and after the ranking (titlerank.ts, the
// owner's decision 3 of 1 Dec 2026), on fictional people only: the mock
// journey's five (loadtest/e2e/candidates.mjs, with the two titles each typed
// in the panel) and five more (corpus.mjs MORE, who typed none). Per person:
// titles saved before (every generated title, as afterResume saved them) and
// after (the kept ones), what is offered, what is called off-family; then the
// postings of the hand-labelled corpus each list matches by the readers' own
// title rule (wdfresh.mjs wantedTitle): those the person is a fair fit for
// (qualified) and those they are not. The floor is what their own titles
// (held and typed) match; the kept list must match every qualified posting
// the floor does.
//
//   node loadtest/titles/bench.mjs [out.json]
import fs from "node:fs";

process.env.WDFRESH_IMPORT_ONLY = "1";
const { wantedTitle } = await import("../../wdfresh.mjs");
const { suggestTitles } = await import("../../src/lib/titles.server.ts");
const { rolesFrom } = await import("../../src/lib/roles.ts");
const { heldTitles, rankTitles, familiesOf } = await import("../../src/lib/titlerank.ts");
const { CANDIDATES, emailOf } = await import("../e2e/candidates.mjs");
const { resumeLines } = await import("../e2e/resumefile.mjs");
const { MORE, POSTINGS } = await import("./corpus.mjs");

const people = [
  ...CANDIDATES.map((c, i) => ({ key: c.key, resume: resumeLines(c, emailOf(i)).join("\n"), typed: c.titles, set: "mock journey" })),
  ...MORE.map((m) => ({ key: m.key, resume: m.resume, typed: [], set: "synthetic" })),
];
const match = (titles) => POSTINGS.filter(([t]) => wantedTitle(t, titles, []));
const rows = [];
for (const p of people) {
  const generated = suggestTitles({ resume: p.resume, profile: {}, exclude: [], limit: 75 });
  const held = heldTitles(rolesFrom(p.resume).map((r) => r.title));
  // At upload nothing is typed yet: what is saved then, and the titles typed afterwards beside it.
  const r = rankTitles({ resume: p.resume, candidates: generated, held, typed: [] });
  const before = [...new Set([...generated, ...p.typed])];
  const after = [...new Set([...r.kept, ...p.typed])];
  const withOffered = [...new Set([...after, ...r.offered])];
  const floor = [...new Set([...held, ...p.typed])];
  const qualified = POSTINGS.filter(([, fits]) => fits.includes(p.key));
  const count = (titles) => { const m = match(titles); return { matched: m.length, qualified: m.filter(([, f]) => f.includes(p.key)).length, unqualified: m.filter(([, f]) => !f.includes(p.key)).length }; };
  const floorQ = match(floor).filter(([, f]) => f.includes(p.key)).map(([t]) => t);
  const afterQ = new Set(match(after).filter(([, f]) => f.includes(p.key)).map(([t]) => t));
  rows.push({
    who: p.key, set: p.set, generated: generated.length, savedBefore: before.length, savedAfter: after.length, offered: r.offered.length, offFamily: r.off.length,
    offFamilyTitles: r.off, keptTitles: r.kept, qualifiedInCorpus: qualified.length,
    before: count(before), after: count(after), afterWithOffered: count(withOffered), floor: count(floor),
    floorKept: floorQ.every((t) => afterQ.has(t)),
  });
}
const out = process.argv[2];
if (out) fs.writeFileSync(out, JSON.stringify(rows, null, 2));
console.log("who | set | generated | saved before -> after | offered | off-family | qualified matched before / after / after+offered / floor (of N) | unqualified matched before -> after | floor kept");
for (const r of rows) console.log(`${r.who} | ${r.set} | ${r.generated} | ${r.savedBefore} -> ${r.savedAfter} | ${r.offered} | ${r.offFamily} | ${r.before.qualified} / ${r.after.qualified} / ${r.afterWithOffered.qualified} / ${r.floor.qualified} (of ${r.qualifiedInCorpus}) | ${r.before.unqualified} -> ${r.after.unqualified} | ${r.floorKept}`);
const sum = (f) => rows.reduce((a, r) => a + f(r), 0);
console.log(`TOTAL | | ${sum((r) => r.generated)} | ${sum((r) => r.savedBefore)} -> ${sum((r) => r.savedAfter)} | ${sum((r) => r.offered)} | ${sum((r) => r.offFamily)} | ${sum((r) => r.before.qualified)} / ${sum((r) => r.after.qualified)} / ${sum((r) => r.afterWithOffered.qualified)} / ${sum((r) => r.floor.qualified)} (of ${sum((r) => r.qualifiedInCorpus)}) | ${sum((r) => r.before.unqualified)} -> ${sum((r) => r.after.unqualified)} | ${rows.every((r) => r.floorKept)}`);
void familiesOf;
