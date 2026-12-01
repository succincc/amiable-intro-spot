/**
 * wdhistory.mjs: which SENT Workday applications the old work-history
 * reader may have reached. Report only: it reads, classifies and prints
 * counts. It writes nothing, contacts no employer, and sends no correction.
 *
 * The defect (fixed on fc/thru3 2b6bdb0, workblock.mjs): every Work
 * Experience block's empty date boxes were answered from the LATEST role on
 * the resume, and "I currently work here" was ticked in every block whose
 * box was unticked when the latest role reads current. It is in the first
 * commit on record (0f6f70e, 2026-11-25T21:37Z); what ran before that is not
 * in this repository's history.
 *
 * What is on record per application, and what is not:
 *   - No per-field value of any sent form is kept (no table holds one;
 *     job_events.detail keeps the score, system, source, mode and resume
 *     kind; past_application_audit keeps default facts only).
 *   - How many Work Experience blocks Workday drew (its own reading of the
 *     resume, or a previous application's) is never recorded.
 *   - The public apply logs survive only from 2026-11-30 09:00Z, and they
 *     name labels, never values.
 * So this counts the PRECONDITIONS, from the resume each application was
 * sent with (its tailored resume, else the person's own): how many dated
 * roles it names (two or more: Workday's reading can make two or more
 * blocks) and whether its latest role reads current (then the old code
 * ticked "I currently work here" in every unticked block). And any earlier
 * stop of the same posting on a work-history box (its note), which shows
 * the multi-block screen was met.
 *
 *   node forusers.mjs wdhistory.mjs        (counts only; AP_DB_MAX_REQUESTS bounds it)
 *
 * About six requests a person: the resume, the sent Workday postings (one
 * page), their tailored resumes in pages of 40. Never prints a value, a
 * title, an employer or a person.
 */
import { pathToFileURL } from "node:url";
import path from "node:path";
import "./quiet.mjs";
import { latestRoleFrom, parseWorkFromResume } from "./resumeread.mjs";
import { buildRecord } from "./resumerecord.mjs";
import { rolesOf } from "./workblock.mjs";

/** The first commit on record, which already has the old reader. */
export const CODE_SINCE = "2026-11-25T21:37:25Z";
/** The oldest public apply log that survives. */
export const LOGS_SINCE = "2026-11-30T09:00:00Z";
/** A note of an earlier stop on a work-history box (the multi-block screen met). */
export const WORK_STOP = /Error-(To|From)\b|Must end after start date|currently work here|work history|workExperience/i;

/**
 * One sent Workday application's class: { cls, roles, current, met, logs }.
 * job: { applied_at, submitted_at, apply_mode, tailored_resume, last_error };
 * ownResume: the person's resume text. Pure.
 */
export function wdClass(job, ownResume) {
  const at = job?.submitted_at || job?.applied_at || null;
  const mode = String(job?.apply_mode ?? "");
  const logs = Boolean(at && at >= LOGS_SINCE);
  if (mode === "by_hand" || mode === "found_applied" || mode === "assisted") return { cls: "not filled by the engine", roles: null, current: null, met: false, logs };
  if (at && at < CODE_SINCE) return { cls: "sent before the first commit on record (code not known)", roles: null, current: null, met: false, logs };
  const text = String(job?.tailored_resume || ownResume || "");
  const roles = text ? rolesOf(buildRecord({ resume_text: text })).filter((r) => r.dated).length : 0;
  // As apply.mjs workHistory reads the latest role: the known layouts, then the general reader.
  const latest = latestRoleFrom({ tailored_resume: job?.tailored_resume ?? "" }, { resume_text: ownResume ?? "" }) ?? (text ? parseWorkFromResume(text) : null);
  const current = latest ? Boolean(latest.current) : null;
  const met = WORK_STOP.test(String(job?.last_error ?? ""));
  let cls;
  if (!text) cls = "no resume on record to read";
  else if (roles >= 2 && current) cls = "2+ roles, latest current: any unticked block could have been ticked current";
  else if (roles >= 2) cls = "2+ roles, latest ended: empty date boxes of other blocks could have taken the latest role's dates";
  else cls = "1 role or none read: at most one block from the resume (a previous application's blocks not known)";
  return { cls, roles, current, met, logs };
}

/** The counts for one person. Pure. */
export function tally(jobs, ownResume) {
  const out = { sent: 0, byClass: {}, metWorkStop: 0, inLogWindow: 0, rolesBuckets: {} };
  for (const j of jobs ?? []) {
    out.sent++;
    const c = wdClass(j, ownResume);
    out.byClass[c.cls] = (out.byClass[c.cls] ?? 0) + 1;
    if (c.met) out.metWorkStop++;
    if (c.logs) out.inLogWindow++;
    if (c.roles != null) { const b = c.roles >= 4 ? "4+" : String(c.roles); out.rolesBuckets[b] = (out.rolesBuckets[b] ?? 0) + 1; }
  }
  return out;
}

async function main() {
  const env = process.env;
  const { SUPABASE_URL, SUPABASE_ANON_KEY: ANON } = env;
  const ACT_AS = env.AP_ACT_AS ? { "x-act-as": env.AP_ACT_AS } : {};
  const sign = await fetch(`${SUPABASE_URL}/auth/v1/token?grant_type=password`, { method: "POST", headers: { apikey: ANON, ...ACT_AS, "Content-Type": "application/json" }, body: JSON.stringify({ email: env.APPLYPILOT_EMAIL, password: env.APPLYPILOT_PASSWORD }) });
  if (!sign.ok) throw new Error(`Sign-in failed ${sign.status}`);
  const headers = { apikey: ANON, ...ACT_AS, Authorization: `Bearer ${(await sign.json()).access_token}` };
  const db = async (p) => {
    const r = await fetch(`${SUPABASE_URL}/rest/v1/${p}`, { headers });
    if (!r.ok) throw new Error(`DB ${r.status}`);
    return r.json();
  };
  const days = Math.max(1, Math.min(60, Number(env.WDHISTORY_DAYS || 30)));
  const since = encodeURIComponent(new Date(Date.now() - days * 86_400_000).toISOString());
  const [profile] = (await db("profile?id=eq.1&select=resume_text").catch(() => [])) ?? [];
  // Sent (applied_at) or pressed (submitted_at) on Workday in the window: one page (a person sends far fewer).
  const base = "id,applied_at,apply_mode,last_error";
  const rows = (await db(`jobs?ats=eq.workday&or=(applied_at.gte.${since},submitted_at.gte.${since})&select=${base},submitted_at&order=id.asc&limit=1000`)
    .catch((e) => (/DB 400/.test(String(e?.message)) ? db(`jobs?ats=eq.workday&applied_at=gte.${since}&select=${base}&order=id.asc&limit=1000`) : Promise.reject(e)))) ?? [];
  // Their tailored resumes, forty at a time (the text only; never printed).
  const tailored = new Map();
  for (let i = 0; i < rows.length; i += 40) {
    const ids = rows.slice(i, i + 40).map((r) => r.id).join(",");
    for (const t of (await db(`jobs?id=in.(${ids})&select=id,tailored_resume`).catch(() => [])) ?? []) tailored.set(t.id, t.tailored_resume ?? null);
  }
  const jobs = rows.map((r) => ({ ...r, tailored_resume: tailored.get(r.id) ?? null }));
  const t = tally(jobs, profile?.resume_text ?? "");
  console.log(`work history on sent Workday applications, last ${days} days (report only; nothing written, no employer contacted): ${t.sent} sent or pressed`);
  for (const [k, n] of Object.entries(t.byClass).sort((a, b) => b[1] - a[1])) console.log(`  ${String(n).padStart(4)} ${k}`);
  console.log(`  dated roles on the resume sent: ${JSON.stringify(t.rolesBuckets)}`);
  console.log(`  an earlier stop of the same posting on a work-history box (the multi-block screen met): ${t.metWorkStop}`);
  console.log(`  sent since the oldest surviving public apply log (${LOGS_SINCE}): ${t.inLogWindow}; before it, no log of the form exists`);
  console.log("  not on record anywhere: how many Work Experience blocks Workday drew, and what each block held when sent");
}

const isMain = (() => { try { return import.meta.url === pathToFileURL(path.resolve(process.argv[1] ?? "")).href; } catch { return false; } })();
if (isMain && process.env.WDHISTORY_IMPORT_ONLY !== "1") main().catch((e) => { console.error(`wdhistory: ${String(e?.message ?? e).slice(0, 120)}`); process.exit(1); });
