// Résumé tailoring benchmark on real postings (beta acceptance, item 8): the owner's own record against up to 150 of
// the owner's own postings, the original (standard layout) against the version the applier sends first (resumecraft
// craftResume, else the arrangement, else smartTailor), measured by the applier's own checks: unsupported claims
// (resumeverify), essential and preferred qualifications shown (resumerecord), named qualifications (quality.mjs) and
// semantic alignment (resumecraft). In-house only: no model is asked, nothing is spent, nothing is written (a branch
// run is read-only: budget.mjs readOnlyRefusal). Counts only: no title, employer or text is printed.
//
//   node tailorbench.mjs        (verify.yml, only: tailorbench)
import { guardLogs } from "./quiet.mjs";
import { signedIn } from "./resolveall.mjs";
import { buildRecord, smartTailor, analyzePosting, qualificationCoverage, resetRecordCaches } from "./resumerecord.mjs";
import { verifyExtracted } from "./resumeverify.mjs";
import { arrangedResume, standardResume } from "./tailor.mjs";
import { requirementReport } from "./quality.mjs";
import { craftResume, alignment, resetCraftCaches } from "./resumecraft.mjs";
import { pickTailored } from "./tailorpick.mjs";

guardLogs();
const LIMIT = Math.max(100, Math.min(300, Number(process.env.TAILORBENCH_LIMIT ?? 150) || 150));

/** One version's measures. Pure. */
export function measureText(text, { record, job, profile }) {
  const got = { reader: "text", lines: text.split("\n"), text, pages: null };
  const v = verifyExtracted({ got, expected: text, record, job, profile });
  const cov = qualificationCoverage(text, analyzePosting(job), record);
  const named = requirementReport(text, job.description, job.company).named;
  const al = alignment(text, record, job);
  return { claims: v.claims.length, claimList: v.claims, ess: cov.essential, pref: cov.preferred, named, align: al.score, essLines: al.essentialLines };
}

/** The version the applier sends, as apply.mjs chooses it (no model): the first tailored version that loses nothing. */
export function tailoredFor(record, job, profile, roles) {
  const base = standardResume(profile.resume_text, profile);
  const crafted = (() => { try { const r = craftResume(record, job, profile); return r?.text ? { how: "crafted", text: r.text } : null; } catch { return null; } })();
  const arranged = (() => { const a = arrangedResume(profile, job, roles); return a?.text ? { how: "arranged", text: a.text } : null; })();
  const smart = (() => { const s = smartTailor(record, job, profile, { bankRows: roles }); return s?.text ? { how: "smart", text: s.text } : null; })();
  return pickTailored([crafted, arranged, smart], base, record, job) ?? { how: "original (no tailored version lost nothing)", text: base };
}

async function main() {
  const db = await signedIn();
  const [profile] = (await db("profile?select=*&limit=1")) ?? [];
  guardLogs(profile);
  if (!profile?.resume_text) { console.log("tailorbench: no résumé on the owner's record; nothing measured"); return; }
  const roles = (await db("experience?select=company,title,location,start_date,end_date,details&order=created_at.desc&limit=40").catch(() => [])) ?? [];
  const rows = (await db(`jobs?select=id,title,company,score,description:full_description&status=in.(queued,needs_help,review,applied)&order=found_at.desc&limit=${LIMIT * 2}`)) ?? [];
  const jobs = rows.filter((j) => String(j.description ?? "").length >= 400).slice(0, LIMIT);
  const record = buildRecord(profile, roles, []);
  const original = standardResume(profile.resume_text, profile);
  const out = [];
  const how = {};
  for (const job of jobs) {
    resetRecordCaches();
    resetCraftCaches();
    const t = tailoredFor(record, job, profile, roles);
    if (!t) { how.none = (how.none ?? 0) + 1; continue; }
    how[t.how] = (how[t.how] ?? 0) + 1;
    out.push({ o: measureText(original, { record, job, profile }), t: measureText(t.text, { record, job, profile }) });
  }
  const sum = (f) => out.reduce((a, x) => a + (f(x) ?? 0), 0);
  const pct = (a, b) => `${a}/${b} (${Math.round((100 * a) / Math.max(1, b))}%)`;
  const mean = (f) => Math.round((10 * sum(f)) / Math.max(1, out.length)) / 10;
  const median = (f) => { const s = out.map(f).sort((a, b) => a - b); return s.length ? s[Math.floor(s.length / 2)] : 0; };
  console.log(`tailorbench: ${out.length} real postings measured (of ${rows.length} read; ${jobs.length} with a description of 400+ characters); tailored by ${JSON.stringify(how)}; no model, nothing spent, nothing written`);
  for (const [label, k] of [["original", "o"], ["tailored", "t"]]) {
    console.log(`${label}: unsupported claims ${sum((x) => x[k].claims)}; essential qualifications shown ${pct(sum((x) => x[k].ess.shown), sum((x) => x[k].ess.total))}; preferred shown ${pct(sum((x) => x[k].pref.shown), sum((x) => x[k].pref.total))}; named qualifications ${pct(sum((x) => x[k].named.covered), sum((x) => x[k].named.total))}; essential lines met ${pct(sum((x) => x[k].essLines[0]), sum((x) => x[k].essLines[1]))}; alignment mean ${mean((x) => x[k].align)}, median ${median((x) => x[k].align)}`);
  }
  // What the read-back called unsupported, by kind (a posting's skill word is the posting's, not the person's; the nets
  // strike out anything of the person's own).
  for (const [label, k] of [["original", "o"], ["tailored", "t"]]) {
    const kinds = {};
    for (const x of out) for (const c of x[k].claimList ?? []) { const kind = /^skill: /.test(c) ? c.slice(0, 40) : c.split(":")[0]; kinds[kind] = (kinds[kind] ?? 0) + 1; }
    console.log(`${label}: unsupported, by kind ${JSON.stringify(kinds)}`);
  }
  const better = out.filter((x) => x.t.align > x.o.align).length;
  const same = out.filter((x) => x.t.align === x.o.align).length;
  console.log(`per posting, alignment: tailored higher ${better}, equal ${same}, lower ${out.length - better - same}; essential shown higher ${out.filter((x) => x.t.ess.shown > x.o.ess.shown).length}, lower ${out.filter((x) => x.t.ess.shown < x.o.ess.shown).length}`);
  console.log("model-written and premium (the member's own OpenAI or Anthropic key) not run: no key here, nothing spent");
}

if (process.argv[1]?.endsWith("tailorbench.mjs")) main().catch((e) => { console.error(`tailorbench: ${String(e?.message ?? e).slice(0, 200)}`); process.exit(1); });
