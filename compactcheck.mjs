// Before lean storage runs: whether anything that compact_postings does not
// yet ask about (assessments, job_events; migration 20261128120000 adds
// them) points at a posting set aside. Each person's own rows. Exits 1 when
// any does, so the cleanup does not run until that migration is in.
//
//   node forusers.mjs compactcheck.mjs
//
// Counts only.
import "./quiet.mjs";

const SUPABASE_URL = process.env.SUPABASE_URL;
const ANON_KEY = process.env.SUPABASE_ANON_KEY;
const ACT_AS = process.env.AP_ACT_AS ? { "x-act-as": process.env.AP_ACT_AS } : {};

/** Ids pointed at, in groups small enough for one address. */
export function groups(ids, size = 100) {
  const u = [...new Set(ids.filter(Boolean))];
  const out = [];
  for (let i = 0; i < u.length; i += size) out.push(u.slice(i, i + size));
  return out;
}

async function main() {
  const sign = await fetch(`${SUPABASE_URL}/auth/v1/token?grant_type=password`, {
    method: "POST",
    headers: { apikey: ANON_KEY, "Content-Type": "application/json" },
    body: JSON.stringify({ email: process.env.APPLYPILOT_EMAIL, password: process.env.APPLYPILOT_PASSWORD }),
  });
  if (!sign.ok) throw new Error(`Sign-in failed ${sign.status}`);
  const headers = { apikey: ANON_KEY, ...ACT_AS, Authorization: `Bearer ${(await sign.json()).access_token}` };
  const get = async (path) => {
    const res = await fetch(`${SUPABASE_URL}/rest/v1/${path}`, { headers });
    if (!res.ok) throw new Error(`DB ${res.status} reading ${path.split("?")[0]}`);
    return res.json();
  };
  const assessed = (await get("assessments?select=job_id&job_id=not.is.null&limit=5000")).map((r) => r.job_id);
  const evented = (await get("job_events?select=job_id&limit=50000")).map((r) => r.job_id);
  let hit = 0;
  for (const [what, ids] of [["assessments", assessed], ["events", evented]]) {
    let n = 0;
    for (const g of groups(ids)) n += (await get(`jobs?select=id&status=eq.skipped&id=in.(${g.join(",")})`)).length;
    console.log(`${what}: ${new Set(ids).size} postings pointed at, ${n} of them set aside (would be at risk)`);
    hit += n;
  }
  if (hit) {
    console.log("not safe yet: lean storage waits for migration 20261128120000");
    process.exit(1);
  }
  console.log("safe: nothing that lean storage does not yet ask about points at a posting it could remove");
}

if (process.env.COMPACTCHECK_IMPORT_ONLY !== "1") main().catch((e) => { console.error(`compactcheck: ${String(e?.message ?? e).slice(0, 120)}`); process.exit(1); });
