/**
 * Writes fitrank.mjs's adjustment to jobs.fit_rank for the person's queued
 * postings, so that claim_next_job (migration 20261202130000, OWNER-APPROVAL
 * REQUIRED) takes the best fit first among postings already cleared to apply.
 *
 * Ordering only: nothing is queued, skipped or held here, and only fit_rank is
 * written, only on a posting still queued and never pressed. Feature-detected:
 * on a database without the column it writes nothing and says so. Off unless
 * FIT_RANK_WRITE=1 (and APPLY=true); otherwise it counts what it would write.
 *
 *   node forusers.mjs fitwrite.mjs
 */
import { guardLogs } from "./quiet.mjs";
import { fitOf, personContext } from "./fitrank.mjs";
import path from "node:path";
import { pathToFileURL } from "node:url";
guardLogs();

/** The bound the database holds fit_rank to (jobs_fit_rank_bound). */
export const FIT_BOUND = 5;

/** What to write: [{ id, fit_rank }] for queued postings whose stored value differs. Pure. */
export function fitPatches(queued, person, now = Date.now()) {
  const ctx = person?.kb ? person : personContext(person ?? {}, now);
  const out = [];
  for (const job of queued ?? []) {
    if (!job?.id || job.status !== "queued" || job.submitted_at) continue;
    let adjust = 0;
    try { adjust = fitOf(job, ctx, now).adjust; } catch { continue; }
    const v = Math.max(-FIT_BOUND, Math.min(FIT_BOUND, Math.round(Number(adjust) * 100) / 100));
    if (!Number.isFinite(v)) continue;
    if (job.fit_rank != null && Math.abs(Number(job.fit_rank) - v) < 0.005) continue;
    out.push({ id: job.id, fit_rank: v });
  }
  return out;
}

/** Whether the database has the column: a one-row select of it answers. */
export async function hasFitColumn(db) {
  try { await db("jobs?select=fit_rank&limit=1"); return true; } catch { return false; }
}

const isMain = (() => { try { return import.meta.url === pathToFileURL(path.resolve(process.argv[1] ?? "")).href; } catch { return false; } })();
if (isMain && process.env.FITWRITE_IMPORT_ONLY !== "1") {
  const env = process.env;
  const { SUPABASE_URL, SUPABASE_ANON_KEY: ANON, APPLYPILOT_EMAIL: EMAIL, APPLYPILOT_PASSWORD: PASSWORD } = env;
  if (!SUPABASE_URL || !ANON || !EMAIL || !PASSWORD) { console.error("Missing SUPABASE_URL, SUPABASE_ANON_KEY, APPLYPILOT_EMAIL or APPLYPILOT_PASSWORD."); process.exit(1); }
  const WRITE = env.APPLY === "true" && env.FIT_RANK_WRITE === "1";
  const ACT_AS = env.AP_ACT_AS ? { "x-act-as": env.AP_ACT_AS } : {};
  const res = await fetch(`${SUPABASE_URL}/auth/v1/token?grant_type=password`, { method: "POST", headers: { apikey: ANON, ...ACT_AS, "Content-Type": "application/json" }, body: JSON.stringify({ email: EMAIL, password: PASSWORD }) });
  if (!res.ok) { console.error(`Sign-in failed ${res.status}`); process.exit(1); }
  const access = (await res.json()).access_token;
  const db = async (p, init = {}) => {
    const r = await fetch(`${SUPABASE_URL}/rest/v1/${p}`, { ...init, headers: { apikey: ANON, ...ACT_AS, Authorization: `Bearer ${access}`, "Content-Type": "application/json", ...(init.headers || {}) } });
    if (!r.ok) throw new Error(`DB ${r.status}`);
    const t = await r.text();
    return t ? JSON.parse(t) : null;
  };
  const column = await hasFitColumn(db);
  const cols = `id,status,submitted_at,title,company,description:full_description,score,posted_at,found_at,salary_text,salary_min,salary_max,employment_type${column ? ",fit_rank" : ""}`;
  const queued = [];
  for (let from = 0; from < 5000; from += 1000) {
    const rows = (await db(`jobs?status=eq.queued&submitted_at=is.null&select=${cols}&order=id.asc&offset=${from}&limit=1000`).catch(() => null)) ?? [];
    queued.push(...rows);
    if (rows.length < 1000) break;
  }
  const [search] = (await db("search_config?select=*&limit=1").catch(() => null)) ?? [];
  const [profile] = (await db("profile?select=*&limit=1").catch(() => null)) ?? [];
  const roles = (await db("experience?select=company,title,start_date,end_date,details&order=created_at.desc&limit=40").catch(() => null)) ?? [];
  const patches = fitPatches(queued, { profile: profile ?? {}, roles, search: search ?? null });
  let written = 0;
  if (WRITE && column) {
    for (const p of patches) {
      const r = await db(`jobs?id=eq.${p.id}&status=eq.queued&submitted_at=is.null`, { method: "PATCH", headers: { Prefer: "return=representation" }, body: JSON.stringify({ fit_rank: p.fit_rank }) }).catch(() => null);
      if (Array.isArray(r) && r.length) written++;
    }
  }
  const up = patches.filter((p) => p.fit_rank > 0).length;
  const down = patches.filter((p) => p.fit_rank < 0).length;
  console.log(`fit rank (ordering only): queued ${queued.length}; to write ${patches.length} (raises ${up}, lowers ${down}); column ${column ? "present" : "absent (migration 20261202130000 not applied): nothing written"}; ${WRITE ? `written ${written}` : "counts only (FIT_RANK_WRITE=1 and APPLY=true write)"}`);
}
