// Final Ascension (3 Dec 2026): resume provenance per submitted application, measured.
//
// What each submitted application carried is recorded by the applier in the
// person's own resume_submissions rows (resumesubmit.mjs; row level security:
// the person's own rows only). This report reads them with the person's own
// session, joins each to its posting's state, and prints COUNTS ONLY: never a
// resume's text, an employer, a title or a place.
//
//   tailored vs the person's own, by the mode kept and the last look's swap;
//   why the own resume went instead (checks.swap; the read-back's outcome);
//   essential qualifications shown (shown / total) by version;
//   read-back clean; model requests;
//   submitted -> employer-confirmed -> interview or offer, by version.
//
//   node forusers.mjs resumeprov.mjs      (answers.yml, the resolve event; read only)

import "./quiet.mjs";

const APPLIED = new Set(["applied", "interview", "offer", "rejected"]);

/** Which version went: "own" where the record says so, "tailored" otherwise. Pure. */
export function versionOf(row) {
  const mode = String(row?.mode ?? "");
  const out = String(row?.outcome ?? "");
  if (row?.checks?.swap || mode === "original" || row?.file_kind === "own" || /^own/.test(out)) return "own";
  return "tailored";
}

/** The counts, from the person's submission rows and their postings. Pure. */
export function provenance(rows, jobs) {
  const byId = new Map((jobs ?? []).map((j) => [j.id, j]));
  // One row a posting: the latest (a retried send can record twice).
  const latest = new Map();
  for (const r of rows ?? []) {
    const had = latest.get(r.job_id);
    if (!had || String(r.at ?? "") > String(had.at ?? "")) latest.set(r.job_id, r);
  }
  const blank = () => ({ recorded: 0, submitted: 0, confirmed: 0, interview: 0, essShown: 0, essTotal: 0, readOk: 0, readChecked: 0 });
  const v = { tailored: blank(), own: blank() };
  const why = {};
  let modelRequests = 0;
  for (const r of latest.values()) {
    const k = versionOf(r);
    const c = v[k];
    c.recorded++;
    const j = byId.get(r.job_id) ?? {};
    const submitted = APPLIED.has(String(j.status ?? "")) || Boolean(j.applied_at);
    if (submitted) c.submitted++;
    if (j.confirm_state === "confirmed") c.confirmed++;
    if (j.status === "interview" || j.status === "offer") c.interview++;
    const ess = r.checks?.ess;
    if (Array.isArray(ess) && ess.length === 2) { c.essShown += Number(ess[0]) || 0; c.essTotal += Number(ess[1]) || 0; }
    if (r.checks?.read) { c.readChecked++; if (r.checks.read.ok) c.readOk++; }
    if (k === "own") {
      const reason = String(r.checks?.swap ?? (r.outcome ? `read-back: ${r.outcome}` : "no tailored version kept")).slice(0, 60);
      why[reason] = (why[reason] ?? 0) + 1;
    }
    modelRequests += Number(r.model_requests) || 0;
  }
  return { postings: latest.size, ...v, why, modelRequests };
}

const pct = (a, b) => (b ? `${Math.round((100 * a) / b)}%` : "n/a");

/** One counts-only line a person. */
export function provenanceLine(p) {
  const part = (name, c) =>
    `${name} ${c.recorded} recorded, ${c.submitted} submitted, ${c.confirmed} employer-confirmed (${pct(c.confirmed, c.submitted)}), ` +
    `${c.interview} to interview or offer (${pct(c.interview, c.submitted)}); essential shown ${pct(c.essShown, c.essTotal)}; read back clean ${c.readOk}/${c.readChecked}`;
  const total = p.tailored.submitted + p.own.submitted;
  return (
    `resume provenance: ${p.postings} posting(s) with a recorded resume; submitted tailored ${pct(p.tailored.submitted, total)} of ${total}. ` +
    `${part("tailored:", p.tailored)} | ${part("own:", p.own)} | own sent because: ${JSON.stringify(p.why)} | model requests ${p.modelRequests}`
  );
}

async function main() {
  const { signInBody } = await import("./enginecreds.mjs");
  const { allRows } = await import("./pages.mjs");
  const SUPABASE_URL = process.env.SUPABASE_URL, ANON_KEY = process.env.SUPABASE_ANON_KEY;
  const ACT_AS = process.env.AP_ACT_AS ? { "x-act-as": process.env.AP_ACT_AS } : {};
  const sign = await fetch(`${SUPABASE_URL}/auth/v1/token?grant_type=password`, { method: "POST", headers: { apikey: ANON_KEY, ...ACT_AS, "Content-Type": "application/json" }, body: signInBody() });
  if (!sign.ok) { console.log(`resume provenance: not signed in (${sign.status}); nothing read`); return; }
  const headers = { apikey: ANON_KEY, ...ACT_AS, Authorization: `Bearer ${(await sign.json()).access_token}` };
  const db = async (path) => { const r = await fetch(`${SUPABASE_URL}/rest/v1/${path}`, { headers }); if (!r.ok) throw new Error(`read ${r.status}`); return r.json(); };
  let rows;
  try {
    rows = await allRows(db, "resume_submissions?select=job_id,at,mode,outcome,file_kind,model_requests,checks&order=id.asc");
  } catch (e) {
    console.log(`resume provenance: not read (${String(e?.message ?? e).slice(0, 40)}; the table may not be on this database)`);
    return;
  }
  const ids = [...new Set(rows.map((r) => r.job_id))];
  const jobs = [];
  for (let i = 0; i < ids.length; i += 100) {
    jobs.push(...(await db(`jobs?id=in.(${ids.slice(i, i + 100).join(",")})&select=id,status,applied_at,confirm_state`)));
  }
  console.log(provenanceLine(provenance(rows, jobs)));
}

if (process.argv[1]?.endsWith("resumeprov.mjs")) {
  await main().catch((e) => { console.log(`resume provenance: not read (${String(e?.message ?? e).slice(0, 60)})`); });
}
