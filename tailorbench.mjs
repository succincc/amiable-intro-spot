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

guardLogs();
const LIMIT = Math.max(100, Math.min(300, Number(process.env.TAILORBENCH_LIMIT ?? 150) || 150));

/** One version's measures. Pure. */
export function measureText(text, { record, job, profile }) {
  const got = { reader: "text", lines: text.split("\n"), text, pages: null };
  const v = verifyExtracted({ got, expected: text, record, job, profile });
  const cov = qualificationCoverage(text, analyzePosting(job), record);
  const named = requirementReport(text, job.description, job.company).named;
  const al = alignment(text, record, job);
  return { claims: v.claims.length, ess: cov.essential, pref: cov.preferred, named, align: al.score, essLines: al.essentialLines };
}

/** The version the applier sends first for this posting, as apply.mjs makes it (no model). */
export function tailoredFor(record, job, profile, roles) {
  try { const r = craftResume(record, job, profile); if (r?.text) return { how: "crafted", text: r.text }; } catch { /* next */ }
  const a = arrangedResume(profile, job, roles);
  if (a?.text) return { how: "arranged", text: a.text };
  const s = smartTailor(record, job, profile, { bankRows: roles });
  return s?.text ? { how: "smart", text: s.text } : null;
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
  const better = out.filter((x) => x.t.align > x.o.align).length;
  const same = out.filter((x) => x.t.align === x.o.align).length;
  console.log(`per posting, alignment: tailored higher ${better}, equal ${same}, lower ${out.length - better - same}; essential shown higher ${out.filter((x) => x.t.ess.shown > x.o.ess.shown).length}, lower ${out.filter((x) => x.t.ess.shown < x.o.ess.shown).length}`);
  console.log("model-written and premium (the member's own OpenAI or Anthropic key) not run: no key here, nothing spent");
}

if (process.argv[1]?.endsWith("tailorbench.mjs")) main().catch((e) => { console.error(`tailorbench: ${String(e?.message ?? e).slice(0, 200)}`); process.exit(1); });
