/**
 * catsummary.mjs: the Companies panel's numbers, worked out once and kept as
 * one small row per person (panel_summary, migration 20261204101000), so the
 * panel asks one cheap query instead of listing every row (the live panel
 * showed "Companies (1000)" and "Failed employers (1000)": one list request,
 * cut at 1,000 rows by the database).
 *
 *   node forusers.mjs catsummary.mjs      (measure.yml, after the fit order)
 *
 * Counts only, each by a HEAD request with an exact count (no rows read),
 * except the failure classes, which read the failed records' class (or, where
 * none is stored yet, their note) in pages of 1,000 by id. Each figure says
 * where it comes from: "production measurement" (counted in the database at
 * as_of), "published-release manifest" (the catalogue-cold release's
 * manifest.json: never loaded into the database or the browser), or
 * "estimate" (classified from a note by failclass.mjs, not yet stored).
 *
 * The owner's round adds the shared catalogue (the cold tier, the candidate
 * list and its failures); a member's round has the member's own counts only.
 * Writes only with APPLY=true, through save_panel_summary; feature-detected:
 * on a database without it, it counts and says so. Prints counts only.
 */
import { login, ownerRound } from "./enginecreds.mjs";
import { guardLogs } from "./quiet.mjs";
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
guardLogs();

/** The parts of a person's panel_summary row other engine steps keep (fc/ops): kept as they are when this one saves. */
export const KEPT_PARTS = ["watchdog", "maintenance", "daily", "days"];

export const SOURCES = { measured: "production measurement", manifest: "published-release manifest", estimate: "estimate" };

/** The count in a Content-Range header ("0-0/123" or "*\/123"), or null. */
export function countIn(contentRange) {
  const m = /\/(\d+)\s*$/.exec(String(contentRange ?? ""));
  return m ? Number(m[1]) : null;
}

/** The cold tier's figures from its release manifest (natcold.yml), or null. */
export function coldFrom(manifest) {
  const t = manifest?.totals;
  if (!t || !Number.isFinite(Number(t.employers))) return null;
  const pick = (r) => (r ? { employers: Number(r.employers) || 0, employers_with_website: Number(r.employers_with_website) || 0, locations: Number(r.locations) || 0 } : null);
  return {
    source: SOURCES.manifest,
    as_of: manifest.finished ?? manifest.started ?? null,
    states: Array.isArray(manifest.states) ? manifest.states.length : null,
    all: pick(t),
    nj: pick(manifest.regions?.NJ ?? manifest.by_state?.NJ),
    note: "Cold records are candidates: not verified employers, not actively hiring.",
  };
}

/** Failure classes over failed rows: stored class first, else failclass.mjs on the note (an estimate), else unclassified. */
export function classTally(rows, classify = null) {
  const stored = {}, estimated = {};
  let unclassified = 0;
  for (const r of rows ?? []) {
    if (r?.cls) { stored[r.cls] = (stored[r.cls] ?? 0) + 1; continue; }
    let c = null;
    try { c = classify ? classify(r) : null; } catch { c = null; }
    if (c?.cls) estimated[c.cls] = (estimated[c.cls] ?? 0) + 1;
    else unclassified++;
  }
  const sum = (o) => Object.values(o).reduce((a, b) => a + b, 0);
  return {
    source: sum(estimated) ? (sum(stored) ? `${SOURCES.measured} (stored class) and ${SOURCES.estimate} (class read from the note)` : `${SOURCES.estimate} (class read from the note)`) : sum(stored) ? `${SOURCES.measured} (stored class)` : null,
    stored, estimated, unclassified,
  };
}

/**
 * The shared catalogue the owner's round handed on (CATALOGUE_FILE), for a
 * member's row: counts only, its shape checked; null when there is none.
 */
export function sharedCatalogue(file) {
  if (!file) return null;
  try {
    const c = JSON.parse(fs.readFileSync(file, "utf8"));
    return c && typeof c === "object" && !Array.isArray(c) && "candidates" in c ? { cold: c.cold ?? null, candidates: c.candidates ?? null, failed_by_class: c.failed_by_class ?? null } : null;
  } catch { return null; }
}

/** The row kept for one person: their own counts, and the shared catalogue (the same for the owner and every member). */
export function summaryBody({ asOf, mine, catalogue = null }) {
  return { v: 1, as_of: asOf, mine: { source: SOURCES.measured, as_of: asOf, ...mine }, catalogue };
}

const isMain = (() => { try { return import.meta.url === pathToFileURL(path.resolve(process.argv[1] ?? "")).href; } catch { return false; } })();
if (isMain && process.env.CATSUMMARY_IMPORT_ONLY !== "1") {
  const env = process.env;
  const { SUPABASE_URL, SUPABASE_ANON_KEY: ANON } = env;
  const { email: EMAIL, password: PASSWORD } = login(env);
  if (!SUPABASE_URL || !ANON || !EMAIL || !PASSWORD) { console.error("Missing SUPABASE_URL, SUPABASE_ANON_KEY, APPLYPILOT_EMAIL or APPLYPILOT_PASSWORD."); process.exit(1); }
  const APPLY = env.APPLY === "true";
  const ACT_AS = env.AP_ACT_AS ? { "x-act-as": env.AP_ACT_AS } : {};
  const res = await fetch(`${SUPABASE_URL}/auth/v1/token?grant_type=password`, { method: "POST", headers: { apikey: ANON, "Content-Type": "application/json" }, body: JSON.stringify({ email: EMAIL, password: PASSWORD }) });
  if (!res.ok) { console.error(`Sign-in failed ${res.status}`); process.exit(1); }
  const access = (await res.json()).access_token;
  const headers = { apikey: ANON, ...ACT_AS, Authorization: `Bearer ${access}`, "Content-Type": "application/json" };
  const db = async (p, init = {}) => {
    const r = await fetch(`${SUPABASE_URL}/rest/v1/${p}`, { ...init, headers: { ...headers, ...(init.headers || {}) } });
    if (!r.ok) throw new Error(`DB ${r.status}`);
    const t = await r.text();
    return t ? JSON.parse(t) : null;
  };
  const count = async (p) => {
    try {
      const r = await fetch(`${SUPABASE_URL}/rest/v1/${p}`, { method: "HEAD", headers: { ...headers, Prefer: "count=exact" } });
      return r.ok ? countIn(r.headers.get("content-range")) : null;
    } catch { return null; }
  };
  const asOf = new Date().toISOString();
  const SENT = "submitted_at=not.is.null&or=(apply_mode.is.null,apply_mode.not.in.(by_hand,found_applied))";
  const mine = {
    employer_records: await count("companies?select=id"),
    monitored: await count("companies?select=id&enabled=is.true"),
    hiring: await count("companies?select=id&enabled=is.true&job_count=gt.0"),
    with_errors: await count("companies?select=id&last_error=not.is.null"),
    eligible_vacancies: await count("jobs?select=id&status=eq.queued&submitted_at=is.null"),
    applications_submitted: await count(`jobs?select=id&${SENT}`),
  };
  let catalogue = null;
  if (ownerRound(env)) {
    // The owner's round: the shared catalogue.
    const [stats] = (await db("v_candidate_stats?select=total,pending,resolved,failed,skipped").catch(() => null)) ?? [];
    const candidates = {
      source: SOURCES.measured,
      total: stats?.total ?? null, resolved: stats?.resolved ?? null, failed: stats?.failed ?? null, pending: stats?.pending ?? null, skipped: stats?.skipped ?? null,
      verified_careers_pages: await count("company_candidates?select=id&status=eq.ok"),
      with_verified_website: await count("company_candidates?select=id&status=eq.ok&resolved_url=not.is.null"),
      pending_never_checked: await count("company_candidates?select=id&status=eq.pending&checked_at=is.null"),
      pending_checked_before: await count("company_candidates?select=id&status=eq.pending&checked_at=not.is.null"),
    };
    // The structured failure class (fc/cov: company_candidates.discovery->fail->>cls), when the column is there.
    const hasDiscovery = Array.isArray(await db("company_candidates?select=discovery&limit=1").catch(() => null));
    const cols = `id,status,note,ats${hasDiscovery ? ",cls:discovery->fail->>cls" : ""}`;
    const failed = [];
    let after = "";
    for (let n = 0; n < 50; n++) {
      const rows = (await db(`company_candidates?status=eq.failed&select=${cols}${after ? `&id=gt.${after}` : ""}&order=id.asc&limit=1000`).catch(() => null)) ?? [];
      failed.push(...rows);
      if (rows.length < 1000) break;
      after = rows[rows.length - 1].id;
    }
    let classify = null;
    try { ({ failureClass: classify } = await import("./failclass.mjs")); } catch { classify = null; }
    const classes = classTally(failed, classify);
    let cold = null;
    try {
      const gh = { Accept: "application/vnd.github+json", "User-Agent": "applynow-engine", ...(env.GH_TOKEN ? { Authorization: `Bearer ${env.GH_TOKEN}` } : {}) };
      const repo = env.GITHUB_REPOSITORY || "succincc/amiable-intro-spot";
      const rel = await (await fetch(`https://api.github.com/repos/${repo}/releases/tags/catalogue-cold`, { headers: gh })).json();
      const asset = (rel?.assets ?? []).find((a) => a.name === "manifest.json");
      // The key goes to GitHub's own API only (the download then redirects without it).
      if (asset && String(asset.url ?? "").startsWith("https://api.github.com/")) cold = coldFrom(await (await fetch(asset.url, { headers: { ...gh, Accept: "application/octet-stream" } })).json());
    } catch { cold = null; }
    if (!cold) {
      // Keep the last one read, if any: the release changes rarely.
      const [prev] = (await db("panel_summary?select=body").catch(() => null)) ?? [];
      cold = prev?.body?.catalogue?.cold ?? null;
    }
    catalogue = { cold, candidates, failed_by_class: { ...classes, failed_read: failed.length, structured_column: hasDiscovery, classifier: Boolean(classify) } };
    // apx/perf: handed on to every member's round in this job (counts only, nothing of anybody's).
    if (env.CATALOGUE_FILE) { try { fs.writeFileSync(env.CATALOGUE_FILE, JSON.stringify(catalogue)); } catch { /* the members' rows keep the panel's own read */ } }
  } else {
    // apx/perf (owner requirement, 1 Dec): every active member is shown the same shared catalogue, from the owner's round.
    catalogue = sharedCatalogue(env.CATALOGUE_FILE);
  }
  const body = summaryBody({ asOf, mine, catalogue });
  let saved = "counts only (APPLY=true saves)";
  if (APPLY) {
    // fc/ops: the parts other engine steps keep in the same row (watchdog.mjs, maintreg.mjs, dailyops.mjs) are kept as they were.
    // A row that could not be read first is not overwritten: its other parts would be lost.
    let read = true;
    const [prev] = (await db("panel_summary?select=body").catch((e) => { read = /DB 404/.test(String(e?.message)) ? "missing" : false; return null; })) ?? [];
    const others = Object.fromEntries(Object.entries(prev?.body ?? {}).filter(([k]) => KEPT_PARTS.includes(k)));
    if (read === false) saved = "not saved (the row could not be read first; kept as it was)";
    else {
      try { saved = (await db("rpc/save_panel_summary", { method: "POST", body: JSON.stringify({ p_body: { ...others, ...body } }) })) === true ? "saved" : "not saved (refused)"; }
      catch (e) { saved = /DB 404/.test(String(e?.message)) ? "not saved (panel_summary not on this database: migration 20261204101000)" : "not saved (the database refused)"; }
    }
  }
  console.log(`panel summary: ${JSON.stringify(mine)}`);
  if (catalogue) {
    const c = catalogue.candidates;
    console.log(`  catalogue: candidates ${c?.total} (resolved ${c?.resolved}, failed ${c?.failed}, pending ${c?.pending}); careers pages verified ${c?.verified_careers_pages}; cold tier ${catalogue.cold ? `${catalogue.cold.all?.employers} employers, NJ ${catalogue.cold.nj?.employers}` : "not read"}`);
    console.log(`  failed by class: ${JSON.stringify({ stored: catalogue.failed_by_class?.stored, estimated: catalogue.failed_by_class?.estimated, unclassified: catalogue.failed_by_class?.unclassified })}`);
  }
  console.log(`  ${saved}`);
}
