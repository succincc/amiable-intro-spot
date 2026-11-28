// What the database holds and how fast it grows, measured; what retention
// would touch; and, when asked, retention itself (storage.yml).
//
//   MODE=report   (the default) sizes, growth, projections; changes nothing
//   MODE=thin     never-applied postings older than 45 days lose their
//                 description and resume, keeping the row
//   MODE=delete   the same, older than 180 days and pointed at by nothing,
//                 are removed
//
// The rules and what is never touched are in the migration
// 20261128030000_storage_and_retention.sql. Counts and sizes only are
// printed: no row of anybody's data.
import "./quiet.mjs";

const SUPABASE_URL = process.env.SUPABASE_URL;
const ANON_KEY = process.env.SUPABASE_ANON_KEY;
const MODE = String(process.env.MODE || "report");
const FREE_BYTES = 500 * 1024 * 1024; // the free database tier

const mb = (b) => `${(Number(b) / 1024 / 1024).toFixed(1)} MB`;

/** Tables that hold one person's rows; the rest (the employer list, places) are shared. */
const PER_PERSON = ["emails", "runs", "answers", "outreach", "site_accounts", "experience", "profile", "search_config", "email_sync", "google_tokens", "user_keys", "agent"];

/**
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

const SQLSTATES = { "57014": "past the time limit", "42883": "function not there", "42501": "not permitted", P0001: "refused by the function" };

if (process.env.STORAGE_IMPORT_ONLY !== "1") {
  const sign = await fetch(`${SUPABASE_URL}/auth/v1/token?grant_type=password`, {
    method: "POST",
    headers: { apikey: ANON_KEY, "Content-Type": "application/json" },
    body: JSON.stringify({ email: process.env.APPLYPILOT_EMAIL, password: process.env.APPLYPILOT_PASSWORD }),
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
    console.log(`lean storage would: set aside for good ${c.far} far or excluded-title postings and ${c.scored} scored out over 21 days ago (${mb(c.far_bytes)}), each remembered; cut ${c.applied} applications over 30 days old to 600 characters of posting (${mb(c.applied_bytes)}); let go ${c.mail} old alert bodies (${mb(c.mail_bytes)}); ${c.remembered} postings remembered, ${c.expired} memories past 45 days`);
  } catch (e) {
    console.log(`lean storage: not done (${String(e?.message ?? e).slice(0, 80)})`);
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
  console.log("projected size (as now / with retention), from this week's finds per person:");
  for (const people of [2, 5, 10, 20, 30]) {
    const cells = [30, 90, 365].map((d) => `${d} days ${mb(project(r, people, d, false))} / ${mb(project(r, people, d, true))}`);
    console.log(`  ${String(people).padStart(2)} people: ${cells.join("; ")}`);
  }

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
    for (const who of people) {
      const h = who ? { ...headers, "x-act-as": who } : headers;
      for (let from = 0; from < 50000; from += 1000) {
        const res = await fetch(`${SUPABASE_URL}/rest/v1/jobs?select=url,status&order=id.asc&offset=${from}&limit=1000`, { headers: h });
        if (!res.ok) break;
        const page = await res.json();
        for (const j of page) {
          const key = String(j.url ?? "").toLowerCase().replace(/[#?].*$/, "").replace(/\/+$/, "");
          seen.set(key, (seen.get(key) ?? 0) + 1);
          rows++;
          if (j.status === "skipped") skipped++;
        }
        if (page.length < 1000) break;
      }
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
