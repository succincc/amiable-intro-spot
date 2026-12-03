// Question Zero 2.0, the isolated estimate (agent QZERO, 3 Dec 2026): the production wordings of the benchmark
// (loadtest/heldout/production/wordings-*.txt) grouped by the underlying fact each needs (factkeys.mjs), read by the one
// engine (resolveall.mjs resolveQuestion) for the fixture person in three states:
//   as production stands     both U.S. facts confirmed, nothing else (the owner's record on 3 Dec)
//   universal facts given    the same, plus the universal facts every member confirms once (foundation.server.ts
//                            UNIVERSAL_FOUNDATION: work history complete, the three people-at-employers lists "none",
//                            a date of birth) -- what "Confirm these once" asks
//   the whole fixture        every fact and statement confirmed (zeroblockers.mjs), for the ceiling
// Counts only; wrong answers are counted against production.mjs's hand-written expectations (must be 0).
//   node loadtest/heldout/factaudit.mjs
import fs from "node:fs";
process.env.RESOLVEALL_IMPORT_ONLY = "1";
const dir = new URL("./production/", import.meta.url).pathname;
const quiet = console.log; console.log = () => {};
const { ctxFor } = await import("./zeroblockers.mjs");
const ra = await import("../../resolveall.mjs");
const F = await import("../../factkeys.mjs");
console.log = quiet;
const FIRM = "Zzyzx Holdings";
const YES_NO = /^(have|has|had|are|were|was|is|do|does|did|will|would|can|could|in the future will) you\b/;
const at = "2026-12-01T12:00:00Z";
const S = (o) => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, { value: v, at }]));
const posting = (c) => ({ ...c.posting, location: "Trenton, NJ" });
const bare = ctxFor(FIRM, true);
const stands = { ...bare, profile: { ...bare.profile, needs_sponsorship: "No", work_authorized: "Yes" }, facts: { ...bare.facts, needs_sponsorship: "No", work_authorized: "Yes" }, posting: posting(bare) };
const universal = { ...stands, profile: { ...stands.profile, date_of_birth: "1990-05-01", statements: { resume_complete: "Yes" }, standing_answers: S({ relative_employers: "none", relative_former_employers: "none", contact_employers: "none" }) }, at: { resume_complete: at } };
const full0 = ctxFor(FIRM);
const full = { ...full0, posting: posting(full0) };

const rows = [];
for (const file of fs.readdirSync(dir).filter((f) => /^wordings-.*\.txt$/.test(f)).sort()) {
  const expected = new Map(fs.readFileSync(`${dir}${file.replace(/^wordings-/, "expected-").replace(/\.txt$/, ".tsv")}`, "utf8").split("\n").filter((l) => l && !l.startsWith("#")).map((l) => { const [n, e] = l.split("\t"); return [Number(n), e]; }));
  for (const [i, line] of fs.readFileSync(`${dir}${file}`, "utf8").split("\n").entries()) {
    const m = line.match(/backlog wording \[([^\]]+)\] on (\d+): (.*)$/);
    if (!m) continue;
    const q = m[3].replace(/\[the employer\]/g, "Zzyzx").replace(/\[name\]/g, "Qwertyco");
    const options = YES_NO.test(q) ? ["Yes", "No"] : [];
    const f = F.factOf(q, FIRM, options);
    const read = (ctx) => { const r = ra.resolveQuestion(q, options, ctx); return r.source === "person" ? null : r.answer ?? null; };
    rows.push({ q, options, line: i + 1, n: Number(m[2]), id: F.factId(f, "the employer"), family: f.key.split(".")[0], universal: F.universal(f), exp: expected.get(i + 1) ?? "C", stands: read(stands), universalGiven: read(universal), full: read(full) });
  }
}
const sum = (xs) => xs.reduce((t, x) => t + x.n, 0);
const wrong = (key) => rows.filter((r) => r[key] !== null && r.exp !== "C" && r.exp !== `S:${r[key]}`).length;
const open = (key) => rows.filter((r) => r[key] === null);
const facts = (xs) => new Set(xs.map((r) => r.id)).size;
console.log(`fact audit: wordings ${rows.length} on ${sum(rows)} postings; distinct underlying facts ${facts(rows)}`);
for (const [name, key] of [["as production stands", "stands"], ["universal facts given", "universalGiven"], ["the whole fixture", "full"]]) {
  const o = open(key);
  console.log(`  ${name}: settled ${rows.length - o.length} wordings (${sum(rows) - sum(o)} postings); open ${o.length} wordings on ${sum(o)} postings, ${facts(o)} distinct facts (for every employer ${facts(o.filter((r) => r.universal))}, about one employer ${facts(o.filter((r) => !r.universal))}); wrong ${wrong(key)}`);
}
// The educated-guess sweep's reach (the Answers page's ladder in the same resolve run: the free model's list pick,
// non-protected only; qzero.mjs modelReachable): open wordings as production stands it could still reach. A model's
// pick cannot be judged here (no model in isolation): this is the ceiling, not a measured gain.
{
  const Q = await import("../../qzero.mjs");
  const reach = open("stands").filter((r) => { try { return Q.modelReachable({ question: r.q, options: r.options }, FIRM, true); } catch { return false; } });
  console.log(`  educated-guess sweep's reach (non-protected list questions still open as production stands): ${reach.length} wordings on ${sum(reach)} postings; protected never`);
}
const fam = {};
for (const r of rows) { const e = (fam[r.family] ??= { w: 0, stands: 0, universal: 0 }); e.w++; if (r.stands !== null) e.stands++; if (r.universalGiven !== null) e.universal++; }
console.log(`  by family (wordings; settled as stands -> with the universal facts): ${Object.entries(fam).sort((a, b) => b[1].w - a[1].w).map(([k, v]) => `${k} ${v.w} (${v.stands} -> ${v.universal})`).join("; ")}`);
for (const key of ["stands", "universalGiven", "full"]) for (const r of rows) if (r[key] !== null && r.exp !== "C" && r.exp !== `S:${r[key]}`) console.log(`  WRONG (${key}) line ${r.line}: expected ${r.exp}, answered ${r[key]}`);
if (/factaudit\.mjs$/.test(process.argv[1] ?? "")) process.exit(wrong("stands") + wrong("full") ? 1 : 0);
