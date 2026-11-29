// What the free plan counts, measured on the live project, read only: the
// database's size, each bucket's objects and bytes and its largest object,
// the archive by state and codec, uploads stored twice in one person's
// folder, set against the free plan's allowances as Supabase's own pages
// gave them (ALLOWANCES below: the page and the day each was read).
//
// Signs in as the owner (storage_usage, migration 20261129120000, is the
// owner's only; before it is applied, the database's size and the whole
// store from storage_report and archive_policy). Changes nothing. Counts and
// sizes only: no name, no path, no person.
//
//   SUPABASE_URL=... SUPABASE_ANON_KEY=... APPLYPILOT_EMAIL=... APPLYPILOT_PASSWORD=... node usage.mjs
import "./quiet.mjs";

const SUPABASE_URL = process.env.SUPABASE_URL;
const ANON_KEY = process.env.SUPABASE_ANON_KEY;
const MiB = 1024 * 1024;

/**
 * The free plan, as Supabase's pages said on 29 Nov 2026 (read through a web
 * search: supabase.com itself could not be fetched from the session that
 * wrote this). Check the live pages before relying on a figure.
 */
export const ALLOWANCES = {
  read_on: "2026-11-29",
  database_bytes: { value: 500 * MiB, source: "https://supabase.com/docs/guides/platform/billing-on-supabase", note: "500 MB a project; past it read-only (one page) or a billing quota with read-only at 95% of the 1 GB disk (https://supabase.com/docs/guides/database/database-size)" },
  disk_bytes: { value: 1024 * MiB, source: "https://supabase.com/docs/guides/database/database-size" },
  store_bytes: { value: 1024 * MiB, source: "https://supabase.com/pricing", note: "1 GB file storage" },
  file_bytes: { value: 50 * MiB, source: "https://supabase.com/docs/guides/storage/uploads/file-limits", note: "the global largest file on Free; a bucket may set less" },
  egress_bytes: { value: 5 * 1024 * MiB, source: "https://supabase.com/pricing", note: "5 GB, and 5 GB cached, a month" },
  pausing: { source: "https://supabase.com/docs/guides/platform/free-project-pausing", note: "paused after 7 days of low database activity; restorable from the dashboard (90 days)" },
  projects: { value: 2, source: "https://supabase.com/docs/guides/platform/billing-on-supabase", note: "2 active free projects" },
};

const mb = (b) => `${(Number(b) / MiB).toFixed(1)} MB`;
const pct = (b, of) => `${((100 * Number(b)) / of).toFixed(1)}%`;

/** The lines the report prints, from storage_usage()'s answer. Pure. */
export function usageLines(u, a = ALLOWANCES) {
  const out = [];
  out.push(`database: ${mb(u.database_bytes)} of ${mb(a.database_bytes.value)} (${pct(u.database_bytes, a.database_bytes.value)})`);
  const total = (u.buckets ?? []).reduce((s, b) => s + Number(b.bytes || 0), 0);
  out.push(`file store: ${mb(total)} of ${mb(a.store_bytes.value)} (${pct(total, a.store_bytes.value)}) in ${(u.buckets ?? []).reduce((s, b) => s + Number(b.objects || 0), 0)} objects`);
  for (const b of u.buckets ?? []) {
    const name = ["archive", "artifacts"].includes(b.bucket) ? b.bucket : "another bucket";
    out.push(`  ${name}: ${b.objects} objects, ${mb(b.bytes)}, largest ${mb(b.largest)} (${pct(b.largest, a.file_bytes.value)} of the largest file allowed), in ${b.folders} folders`);
  }
  const twice = u.same_file_twice ?? {};
  out.push(`uploads stored twice in one person's folder: ${twice.copies ?? 0} copies, ${mb(twice.bytes ?? 0)} (what keying uploads by their content would save)`);
  for (const r of u.archive ?? []) out.push(`  archive ${r.kind} files ${r.state}, ${r.codec}: ${r.files}, ${mb(r.bytes)} (${mb(r.raw_bytes)} of text inside, ${(Number(r.raw_bytes) / Math.max(1, Number(r.bytes))).toFixed(1)} times)`);
  if (u.packs) out.push(`  shared description packs: ${u.packs.packs ?? 0}, ${u.packs.entries ?? 0} descriptions kept once, ${mb(u.packs.bytes ?? 0)}; ${u.packs.files_naming_packs ?? 0} archive files name them`);
  out.push(`people with archives: ${u.people_with_archives ?? 0}; application stubs ${u.stubs ?? 0}; archived fingerprints ${u.fingerprints ?? 0}`);
  out.push(`allowances as read ${a.read_on}: database ${mb(a.database_bytes.value)}, disk ${mb(a.disk_bytes.value)}, file store ${mb(a.store_bytes.value)}, largest file ${mb(a.file_bytes.value)}, egress ${mb(a.egress_bytes.value)} a month (sources in usage.mjs and docs/STORAGE.md)`);
  return out;
}

async function main() {
  const sign = await fetch(`${SUPABASE_URL}/auth/v1/token?grant_type=password`, {
    method: "POST",
    headers: { apikey: ANON_KEY, "Content-Type": "application/json" },
    body: JSON.stringify({ email: process.env.APPLYPILOT_EMAIL, password: process.env.APPLYPILOT_PASSWORD }),
  });
  if (!sign.ok) throw new Error(`Sign-in failed ${sign.status}`);
  const headers = { apikey: ANON_KEY, Authorization: `Bearer ${(await sign.json()).access_token}`, "Content-Type": "application/json" };
  const rpc = async (name) => {
    const res = await fetch(`${SUPABASE_URL}/rest/v1/rpc/${name}`, { method: "POST", headers, body: "{}" });
    if (!res.ok) throw new Error(`${name}: ${res.status}`);
    return res.json();
  };
  try {
    for (const l of usageLines(await rpc("storage_usage"))) console.log(l);
  } catch (e) {
    // Before migration 20261129120000: the database and the whole store only.
    console.log(`usage by bucket: not available yet (${String(e?.message ?? e).slice(0, 40)})`);
    const r = await rpc("storage_report").catch(() => ({}));
    const p = await rpc("archive_policy").catch(() => ({}));
    if (r.database_bytes != null) console.log(`database: ${mb(r.database_bytes)} of ${mb(ALLOWANCES.database_bytes.value)} (${pct(r.database_bytes, ALLOWANCES.database_bytes.value)})`);
    if (p.store_bytes != null) console.log(`file store: ${mb(p.store_bytes)} of ${mb(ALLOWANCES.store_bytes.value)} (${pct(p.store_bytes, ALLOWANCES.store_bytes.value)})`);
  }
}

if (process.env.USAGE_IMPORT_ONLY !== "1") await main();
