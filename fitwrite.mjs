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
import { login } from "./enginecreds.mjs";
import { guardLogs } from "./quiet.mjs";
import { fitOf, personContext, textInfo } from "./fitrank.mjs";
import { DescCache, readStamps, readTexts } from "./descache.mjs";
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

/**
 * Rows per call of set_fit_ranks (the function takes at most 5,000). Measured
 * on the benchmark (4,300 queued, then 300 changed), WAL against one PATCH a
 * row: first write 4.6 MiB per row, 4.7 in calls of 25, 4.7 of 50, 4.8 of
 * 200, 9.7 in one call; the later 300: 1.52 MiB per row, 1.83 in calls of 25,
 * 1.85 of 50, 1.94 of 100. A call's rows share one transaction, so an update
 * cannot reuse room an earlier one in the same call freed on its page (fewer
 * in-page updates); 50 keeps that near the floor with 86 calls instead of
 * 4,300 for a first fill and 6 instead of 300 for a later run.
 */
export const RANK_BATCH = 50;

/** The batch size from FIT_RANK_BATCH (1..5000; default RANK_BATCH); 0: one PATCH a posting, as before. */
export function rankBatch(env = process.env) {
  const n = Number(env.FIT_RANK_BATCH ?? RANK_BATCH);
  return Number.isFinite(n) && n >= 0 ? Math.min(5000, Math.floor(n)) : RANK_BATCH;
}

/**
 * Writes the patches: one call of set_fit_ranks (migration 20261204100000)
 * per RANK_BATCH, which writes only a changed value on the caller's own
 * posting still queued and never pressed. Where the database has no such
 * function, one PATCH a posting as before, with the same conditions.
 * Returns { written, how }.
 */
export async function writeRanks(db, patches, size = rankBatch()) {
  if (!patches.length) return { written: 0, how: "nothing to write" };
  let written = 0;
  let batch = size > 0;
  for (let i = 0; i < patches.length && batch; i += size) {
    try {
      const n = await db("rpc/set_fit_ranks", { method: "POST", body: JSON.stringify({ p_ranks: patches.slice(i, i + size) }) });
      written += Number(n) || 0;
    } catch (e) {
      if (i === 0 && /DB 404/.test(String(e?.message))) batch = false;
      else throw e;
    }
  }
  if (batch) return { written, how: "in batches" };
  for (const p of patches) {
    const r = await db(`jobs?id=eq.${p.id}&status=eq.queued&submitted_at=is.null`, { method: "PATCH", headers: { Prefer: "return=representation" }, body: JSON.stringify({ fit_rank: p.fit_rank }) }).catch(() => null);
    if (Array.isArray(r) && r.length) written++;
  }
  return { written, how: size > 0 ? "one at a time (set_fit_ranks not on this database)" : "one at a time (FIT_RANK_BATCH=0)" };
}

/** Whether the database has the column: a one-row select of it answers. */
export async function hasFitColumn(db) {
  try { await db("jobs?select=fit_rank&limit=1"); return true; } catch { return false; }
}

const isMain = (() => { try { return import.meta.url === pathToFileURL(path.resolve(process.argv[1] ?? "")).href; } catch { return false; } })();
if (isMain && process.env.FITWRITE_IMPORT_ONLY !== "1") {
  const env = process.env;
  const { SUPABASE_URL, SUPABASE_ANON_KEY: ANON } = env;
  const { email: EMAIL, password: PASSWORD } = login(env);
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
  // The posting's own fields first, without its text; the text only where
  // what was read of it before no longer holds (descache.mjs), by id.
  const cols = `id,status,submitted_at,title,company,score,posted_at,found_at,salary_text,salary_min,salary_max,employment_type${column ? ",fit_rank" : ""}`;
  const queued = [];
  let after = "";
  for (let n = 0; n < 5; n++) {
    const rows = (await db(`jobs?status=eq.queued&submitted_at=is.null${after ? `&id=gt.${after}` : ""}&select=${cols}&order=id.asc&limit=1000`).catch(() => null)) ?? [];
    queued.push(...rows);
    if (rows.length < 1000) break;
    after = rows[rows.length - 1].id;
  }
  const stamps = column ? await readStamps(db, ["queued"]) : null;
  const stamped = Boolean(stamps);
  for (const j of queued) j.stamp = stamps?.get(j.id) ?? null;
  const cache = DescCache.open(env);
  const need = [];
  for (const j of queued) {
    const kept = stamped ? cache.get(j.id, j.stamp, j.company) : null;
    if (kept?.fit) j.textInfo = kept.fit;
    else need.push(j);
  }
  const texts = await readTexts(db, need.map((j) => j.id), "&status=eq.queued");
  let gone = 0;
  for (const j of need) {
    if (!texts.has(j.id)) { j.status = "gone"; gone++; continue; }
    const description = texts.get(j.id);
    j.textInfo = textInfo({ description, company: j.company });
    if (stamped) cache.put(j.id, j.stamp, j.company, { fit: j.textInfo, w: String(description ?? "").trim().length });
  }
  const [search] = (await db("search_config?select=*&limit=1").catch(() => null)) ?? [];
  const [profile] = (await db("profile?select=*&limit=1").catch(() => null)) ?? [];
  const roles = (await db("experience?select=company,title,start_date,end_date,details&order=created_at.desc&limit=40").catch(() => null)) ?? [];
  const patches = fitPatches(queued, { profile: profile ?? {}, roles, search: search ?? null });
  let written = 0, how = "";
  if (WRITE && column) ({ written, how } = await writeRanks(db, patches));
  if (WRITE) cache.save();
  console.log(`texts: read ${need.length - gone} of ${queued.length}${stamped ? `, the rest unchanged since read (${queued.length - need.length})` : " (no text stamp on this database: every text read)"}${gone ? `; ${gone} left the queue meanwhile` : ""}`);
  const up = patches.filter((p) => p.fit_rank > 0).length;
  const down = patches.filter((p) => p.fit_rank < 0).length;
  console.log(`fit rank (ordering only): queued ${queued.length}; to write ${patches.length} (raises ${up}, lowers ${down}); column ${column ? "present" : "absent (migration 20261202130000 not applied): nothing written"}; ${WRITE ? `written ${written}${how ? ` (${how})` : ""}` : "counts only (FIT_RANK_WRITE=1 and APPLY=true write)"}`);
}
