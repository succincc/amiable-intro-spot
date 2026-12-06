// What the database holds and how fast it grows, measured; what retention
// would touch; and, when asked, retention itself (storage.yml).
//
//   MODE=report   (the default) sizes, growth, projections; changes nothing
//   MODE=thin     never-applied postings older than 45 days lose their
//                 description and resume, keeping the row
//   MODE=prune    the owner's windows: never-applied postings closed, skipped or failed and untouched 14 days, or
//                 posted over 30 days ago, pointed at by nothing (daily on schedule)
//   MODE=delete   the same, older than 180 days and pointed at by nothing,
//                 are removed
//
// The rules and what is never touched are in the migration
// 20261128030000_storage_and_retention.sql. Counts and sizes only are
// printed: no row of anybody's data.
import { signInBody } from "./enginecreds.mjs";
import "./quiet.mjs";
import { MEASURED, simulate } from "./growth.mjs";

const SUPABASE_URL = process.env.SUPABASE_URL;
const ANON_KEY = process.env.SUPABASE_ANON_KEY;
const MODE = String(process.env.MODE || "report");
const FREE_BYTES = 500 * 1024 * 1024; // the free database tier

const mb = (b) => `${(Number(b) / 1024 / 1024).toFixed(1)} MB`;

/** Tables that hold one person's rows; the rest (the employer list, places) are shared. */
const PER_PERSON = ["emails", "runs", "answers", "outreach", "site_accounts", "experience", "profile", "search_config", "email_sync", "google_tokens", "user_keys", "agent"];

/**
 * Superseded by growth.mjs (no longer printed): it took this week's finds,
 * a one-off backfill included, as the rate for good, and kept every find
 * for ever. Kept for its tests.
 *
 * The database's size after `days` for `people` active people, from what
 * one person found a day this week. Postings grow by people and days; other
 * per-person tables scale with people as they are now; shared tables stay.
 * With retention, a posting older than 45 days that nobody applied to keeps
 * only its row (the average row less its description and resume), and one
 * older than 180 days is removed.
 */
export function project(r, people, days, thinning) {
  const j = r.jobs ?? {};
  const tables = r.tables ?? {};
  const peopleNow = Math.max(1, Number(j.people) || 1);
  const perPersonDay = (Number(j.found_last_7_days) || 0) / 7 / peopleNow;
  const jobsTotal = Number(tables.jobs?.total) || 0;
  const jobsRows = Math.max(1, Number(j.rows) || 1);
  const bytesPerRow = jobsTotal / jobsRows; // the row, its indexes and its text kept apart, as now
  const heavy = (Number(j.avg_description_bytes) || 0) + (Number(j.avg_resume_bytes) || 0);
  const lean = Math.max(0, bytesPerRow - heavy);
  const appliedShare = Number(j.by_status?.applied || 0) / jobsRows;
  // With retention, never-applied postings older than 180 days are removed:
  // only the last 180 days' finds stay, and what was applied to.
  const found = perPersonDay * people * days;
  const kept = thinning ? perPersonDay * people * Math.min(days, 180) + found * appliedShare : found;
  const rows = jobsRows * (people / peopleNow) + kept;
  const heavyRows = thinning ? Math.min(rows, perPersonDay * people * 45 + rows * appliedShare) : rows;
  const jobs = heavyRows * bytesPerRow + (rows - heavyRows) * lean;
  let perPerson = 0;
  let shared = 0;
  for (const [t, v] of Object.entries(tables)) {
    if (t === "jobs") continue;
    if (PER_PERSON.includes(t)) perPerson += Number(v.total) || 0;
    else shared += Number(v.total) || 0;
  }
  return Math.round(jobs + perPerson * (people / peopleNow) + shared);
}

/**
 * One person's week, from their postings: found a day by ongoing discovery
 * (at an employer first seen 3 days or more before the find, as the
 * scorecard splits it) and by backfill (an employer read for the first
 * time brings its whole standing list once), and applications a day.
 */
export function weekRates(jobs, now = Date.now()) {
  const DAY = 86_400_000;
  const first = new Map();
  for (const j of jobs) {
    const k = String(j.company ?? "").trim().toLowerCase();
    const t = Date.parse(j.found_at ?? "");
    if (!k || !Number.isFinite(t)) continue;
    if (!first.has(k) || t < first.get(k)) first.set(k, t);
  }
  let finds = 0;
  let backfill = 0;
  let apps = 0;
  for (const j of jobs) {
    const t = Date.parse(j.found_at ?? "");
    if (Number.isFinite(t) && now - t <= 7 * DAY) {
      const f = first.get(String(j.company ?? "").trim().toLowerCase());
      if (f !== undefined && t - f >= 3 * DAY) finds++;
      else backfill++;
    }
    const a = Date.parse(j.applied_at ?? "");
    if (Number.isFinite(a) && now - a <= 7 * DAY) apps++;
  }
  return { finds: finds / 7, backfill: backfill / 7, apps: apps / 7 };
}

const SQLSTATES = { "57014": "past the time limit", "42883": "function not there", "42501": "not permitted", P0001: "refused by the function" };

if (process.env.STORAGE_IMPORT_ONLY !== "1") {
  const sign = await fetch(`${SUPABASE_URL}/auth/v1/token?grant_type=password`, {
    method: "POST",
    headers: { apikey: ANON_KEY, "Content-Type": "application/json" },
    body: signInBody(),
  });
  if (!sign.ok) throw new Error(`Sign-in failed ${sign.status}`);
  const headers = { apikey: ANON_KEY, Authorization: `Bearer ${(await sign.json()).access_token}`, "Content-Type": "application/json" };
  const rpc = async (name, body = {}) => {
    const res = await fetch(`${SUPABASE_URL}/rest/v1/rpc/${name}`, { method: "POST", headers, body: JSON.stringify(body) });
    if (!res.ok) {
      // The database's own error class (SQLSTATE, five characters) is said:
      // 57014 is a request past the time limit, 42883 a function not there.
      const text = await res.text();
      let code = "";
      try {
        code = String(JSON.parse(text).code ?? "");
      } catch {
        code = "";
      }
      const state = /^[0-9A-Z]{5}$/.test(code) ? ` SQLSTATE ${code}${SQLSTATES[code] ? ` (${SQLSTATES[code]})` : ""}` : "";
      throw new Error(`${name}: ${res.status}${state}`);
    }
    return res.json();
  };

  // Lean storage (migration 20261128080000): what it would do, always; done
  // only when asked (MODE=compact), in batches until nothing is left.
  try {
    if (MODE === "compact") {
      const total = { far: 0, scored: 0, applied: 0, mail: 0, expired: 0 };
      for (let i = 0; i < 200; i++) {
        const got = await rpc("compact_postings", { step: "apply", max_rows: 2000 });
        for (const k of Object.keys(total)) total[k] += Number(got[k]) || 0;
        if (!(Number(got.far) + Number(got.scored) + Number(got.applied) + Number(got.mail))) break;
      }
      console.log(`lean storage done: ${JSON.stringify(total)}`);
    }
    const c = await rpc("compact_postings", { step: "report" });
    console.log(`lean storage would: set aside for good ${c.far} far or excluded-title postings and ${c.scored} scored out over 21 days ago (${mb(c.far_bytes)}), each remembered; cut ${c.applied} applications' text and let go ${c.mail} alert bodies (none since migration 20261129100000: the slim tier moves both to a file first); ${c.remembered} postings remembered, ${c.expired} memories past 45 days`);
  } catch (e) {
    console.log(`lean storage: not done (${String(e?.message ?? e).slice(0, 80)})`);
  }

  // The owner's windows (6 Dec 2026, migration 20261218100000_retention_owner_windows.sql): daily on schedule.
  if (MODE === "prune") {
    let total = 0;
    try {
      for (let i = 0; i < 100; i++) {
        const { rows } = await rpc("retention_apply", { step: "prune", max_rows: 1000 });
        total += Number(rows) || 0;
        // Each call reads the table once: stop as soon as a call finds less than its fill (database load).
        if (!rows || Number(rows) < 1000) break;
      }
      console.log(`retention prune (never applied: closed or skipped 14 days, or posted over 30 days ago): ${total} postings`);
    } catch (e) {
      console.log(`retention prune: not done (${String(e?.message ?? e).slice(0, 80)}; the migration may not be applied yet); ${total} postings before it stopped`);
    }
  }
  if (MODE === "thin" || MODE === "delete") {
    let total = 0;
    for (let i = 0; i < 100; i++) {
      const { rows } = await rpc("retention_apply", { step: MODE, max_rows: 2000 });
      total += Number(rows) || 0;
      if (!rows) break;
    }
    console.log(`retention ${MODE}: ${total} postings`);
  }

  const r = await rpc("storage_report");
  const j = r.jobs ?? {};
  console.log(`database: ${mb(r.database_bytes)} of the free ${mb(FREE_BYTES)}`);
  const big = Object.entries(r.tables ?? {}).sort((a, b) => b[1].total - a[1].total).slice(0, 10);
  for (const [t, v] of big) console.log(`  ${t}: ${mb(v.total)} (indexes ${mb(v.indexes)}), ${v.rows} rows, ${v.dead} dead`);
  console.log(`jobs: ${j.rows} rows for ${j.people} people; a row ${j.avg_row_bytes} bytes on average (description ${j.avg_description_bytes}, resume ${j.avg_resume_bytes})`);
  console.log(`found: ${j.found_last_1_day} in a day, ${j.found_last_7_days} in 7 days, ${j.found_last_30_days} in 30; oldest ${j.oldest_found_days} days`);
  console.log(`by status: ${JSON.stringify(j.by_status ?? {})}`);
  // By kind of space, and index use (migration 20261128130000).
  try {
    const d = await rpc("storage_detail");
    for (const t of (d.tables ?? []).slice(0, 6)) {
      const total = Number(t.heap) + Number(t.toast) + Number(t.indexes);
      const rows = Number(t.live) + Number(t.dead);
      // Rows removed or replaced: their share of the table is space Postgres
      // reuses once vacuumed; it is not given back to the file system.
      const reusable = rows ? ((Number(t.heap) + Number(t.toast)) * Number(t.dead)) / rows : 0;
      console.log(`  ${t.name}: table ${mb(t.heap)}, text kept apart ${mb(t.toast)}, indexes ${mb(t.indexes)} (${mb(total)}); ${t.live} live rows, ${t.dead} dead, about ${mb(reusable)} reusable; last vacuumed ${t.last_vacuum ? `${Math.round((Date.now() - Date.parse(t.last_vacuum)) / 60000)} min ago` : "not since statistics began"}`);
    }
    const idle = (d.indexes ?? []).filter((i) => Number(i.scans) === 0 && Number(i.bytes) >= 64 * 1024);
    const used = (d.indexes ?? []).filter((i) => Number(i.scans) > 0).length;
    console.log(`indexes: ${(d.indexes ?? []).length}, ${used} used since ${d.stats_since ? String(d.stats_since).slice(0, 10) : "statistics began"}; unused and 64 KB or more: ${idle.length} (${mb(idle.reduce((a, i) => a + Number(i.bytes), 0))})${idle.length ? `: ${idle.slice(0, 8).map((i) => `${i.table}.${i.index} ${mb(i.bytes)}`).join(", ")}` : ""}`);
  } catch (e) {
    console.log(`space by kind: not available yet (${String(e?.message ?? e).slice(0, 60)})`);
  }
  const ret = r.retention ?? {};
  console.log(`retention would thin ${ret.thin?.rows ?? 0} postings (${mb(ret.thin?.bytes ?? 0)}) and delete ${ret.delete?.rows ?? 0} (${mb(ret.delete?.bytes ?? 0)})`);

  // How much of the postings table is the same posting saved once per
  // person: the measure a shared store of descriptions would rest on.
  // Counts only; addresses are compared, never printed.
  try {
    process.env.FORUSERS_IMPORT_ONLY = "1";
    const { others } = await import("./forusers.mjs");
    const people = [null, ...(await others())];
    const seen = new Map();
    let rows = 0;
    let skipped = 0;
    const live = [];
    const since7 = new Date(Date.now() - 7 * 86_400_000).toISOString();
    for (const who of people) {
      const h = who ? { ...headers, "x-act-as": who } : headers;
      const mine = [];
      for (let from = 0; from < 50000; from += 1000) {
        const res = await fetch(`${SUPABASE_URL}/rest/v1/jobs?select=url,status,company,found_at,applied_at&order=id.asc&offset=${from}&limit=1000`, { headers: h });
        if (!res.ok) break;
        const page = await res.json();
        for (const j of page) {
          const key = String(j.url ?? "").toLowerCase().replace(/[#?].*$/, "").replace(/\/+$/, "");
          seen.set(key, (seen.get(key) ?? 0) + 1);
          rows++;
          if (j.status === "skipped") skipped++;
          mine.push(j);
        }
        if (page.length < 1000) break;
      }
      // Alerts and unlinked "other" mail in 7 days, counted.
      let alerts = 0;
      const res = await fetch(`${SUPABASE_URL}/rest/v1/emails?select=id&category=eq.other&job_id=is.null&received_at=gte.${encodeURIComponent(since7)}&limit=10000`, { headers: h });
      if (res.ok) alerts = (await res.json()).length;
      live.push({ ...weekRates(mine), alerts: alerts / 7 });
    }
    const mean = (k) => live.reduce((a, x) => a + x[k], 0) / Math.max(1, live.length);
    const rates = { apps: mean("apps"), alerts: mean("alerts"), finds: mean("finds") };
    console.log(`this week a person a day: ${rates.finds.toFixed(0)} postings found by ongoing discovery (employers already read 3 days before), ${mean("backfill").toFixed(0)} by backfill (employers read for the first time: once, not growth), ${rates.apps.toFixed(1)} applications, ${rates.alerts.toFixed(0)} alerts`);
    console.log(`projected (growth.mjs: sizes measured on the production structure, ${MEASURED.measured_on}; this week's ongoing rates for everybody; database MB with the adaptive policy / lean storage only; file store MB with it):`);
    for (const n of [5, 10, 20, 30]) {
      const cells = [1, 3, 5].map((y) => {
        const w = simulate({ people: n, years: y, rates, adaptive: true });
        const wo = simulate({ people: n, years: y, rates, adaptive: false });
        return `${y} y ${Math.round(w.db / 1048576)} / ${Math.round(wo.db / 1048576)} MB, store ${Math.round(w.store / 1048576)} MB${w.holds_limit && w.holds_store ? "" : " (over a free limit)"}`;
      });
      console.log(`  ${String(n).padStart(2)} people: ${cells.join("; ")}`);
    }
    const shared = [...seen.values()].filter((n) => n > 1).length;
    const avg = Number(j.avg_description_bytes) || 0;
    console.log(`the same posting saved for more than one person: ${shared} of ${seen.size} postings (${rows} rows for ${people.length} people); one description each would save ${mb((rows - seen.size) * avg)} now`);
    console.log(`skipped postings: ${skipped} of ${rows} rows; their descriptions are ${mb(skipped * avg)} of the table`);
    // Why they were skipped, as shapes: a rule that costs nothing to apply
    // again (title, distance, age) need not be stored to be remembered; a
    // model's verdict must be. Reasons are shapes, digits as N, no names.
    const why = {};
    for (const who of people) {
      const h = who ? { ...headers, "x-act-as": who } : headers;
      for (let from = 0; from < 50000; from += 1000) {
        const res = await fetch(`${SUPABASE_URL}/rest/v1/jobs?status=eq.skipped&select=skip_reason,score&order=id.asc&offset=${from}&limit=1000`, { headers: h });
        if (!res.ok) break;
        const page = await res.json();
        for (const r of page) {
          const shape = String(r.skip_reason ?? "none").toLowerCase().replace(/\d+(\.\d+)?/g, "N").replace(/["'].*?["']/g, "…").replace(/\s+/g, " ").slice(0, 48);
          const k = `${shape}${r.score != null ? " [scored]" : ""}`;
          why[k] = (why[k] ?? 0) + 1;
        }
        if (page.length < 1000) break;
      }
    }
    const top = Object.entries(why).sort((a, b) => b[1] - a[1]).slice(0, 15);
    console.log("why skipped (top shapes):");
    for (const [k, n] of top) console.log(`  ${String(n).padStart(5)} x ${k}`);
  } catch (e) {
    console.log(`overlap: not measured (${String(e?.message ?? e).slice(0, 80)})`);
  }
}
