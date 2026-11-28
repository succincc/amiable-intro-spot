// Why postings at employers already read arrive old, reader by reader.
//
// Each posting found in the last 7 days at an employer read before (since
// at least 3 days earlier) is one of:
//   new      put up after reading began: its age when found is the real
//            discovery delay
//   late     put up before reading began, yet found days after: a gap in
//            what the reader covers (pages, limits, rotation), not delay
//   undated  no date given
// and its date's kind is noted: Workday says "Posted N Days Ago" and
// "30+ Days Ago", so a date there is whole days and capped at 30.
//
//   node forusers.mjs freshness.mjs
//
// Counts and hours only; no employer, title or address.
import "./quiet.mjs";

const SUPABASE_URL = process.env.SUPABASE_URL;
const ANON_KEY = process.env.SUPABASE_ANON_KEY;
const ACT_AS = process.env.AP_ACT_AS ? { "x-act-as": process.env.AP_ACT_AS } : {};
const HOUR = 3_600_000;
const DAY = 24 * HOUR;

const pct = (xs, p) => {
  const s = xs.filter(Number.isFinite).sort((a, b) => a - b);
  return s.length ? s[Math.min(s.length - 1, Math.floor((s.length - 1) * p))] : null;
};

/** The breakdown, pure: postings and when each employer began to be read. */
export function freshness(jobs, startedAt, now = Date.now()) {
  const key = (c) => String(c ?? "").trim().toLowerCase();
  const begun = new Map();
  for (const [k, t] of startedAt) if (!begun.has(k) || t < begun.get(k)) begun.set(k, t);
  for (const j of jobs) {
    const t = Date.parse(j.found_at ?? "");
    const k = key(j.company);
    if (!k || !Number.isFinite(t)) continue;
    if (!begun.has(k) || t < begun.get(k)) begun.set(k, t);
  }
  const by = {};
  for (const j of jobs) {
    const found = Date.parse(j.found_at ?? "");
    if (!Number.isFinite(found) || now - found > 7 * DAY) continue;
    const start = begun.get(key(j.company));
    if (start === undefined || found - start < 3 * DAY) continue; // backfill: a first reading
    const reader = `${j.source ?? "unknown"}/${j.ats ?? "unknown"}`;
    const r = (by[reader] ??= { n: 0, new: [], late: [], undated: 0, capped: 0, whole: 0 });
    r.n++;
    const posted = Date.parse(j.posted_at ?? "");
    if (!Number.isFinite(posted)) { r.undated++; continue; }
    const age = (found - posted) / HOUR;
    if (age >= 29.5 * 24) r.capped++;
    if (Math.abs(age / 24 - Math.round(age / 24)) < 0.02) r.whole++;
    (posted >= start ? r.new : r.late).push(age);
  }
  const lines = [];
  for (const [reader, r] of Object.entries(by).sort((a, b) => b[1].n - a[1].n)) {
    const say = (xs) => (xs.length ? `${xs.length}, median ${Math.round(pct(xs, 0.5))} h (quarter within ${Math.round(pct(xs, 0.25))} h), within a day ${xs.filter((h) => h <= 24).length}` : "0");
    lines.push(`${reader}: ${r.n} found at employers already read; new ${say(r.new)}; late ${say(r.late)}; undated ${r.undated}; dated in whole days ${r.whole}, at the 30-day cap ${r.capped}`);
  }
  return lines;
}

async function main() {
  const sign = await fetch(`${SUPABASE_URL}/auth/v1/token?grant_type=password`, {
    method: "POST",
    headers: { apikey: ANON_KEY, "Content-Type": "application/json" },
    body: JSON.stringify({ email: process.env.APPLYPILOT_EMAIL, password: process.env.APPLYPILOT_PASSWORD }),
  });
  if (!sign.ok) throw new Error(`Sign-in failed ${sign.status}`);
  const headers = { apikey: ANON_KEY, ...ACT_AS, Authorization: `Bearer ${(await sign.json()).access_token}` };
  const all = async (path) => {
    const out = [];
    for (let from = 0; from < 60000; from += 1000) {
      const res = await fetch(`${SUPABASE_URL}/rest/v1/${path}&offset=${from}&limit=1000`, { headers });
      if (!res.ok) throw new Error(`DB ${res.status}`);
      const page = await res.json();
      out.push(...page);
      if (page.length < 1000) break;
    }
    return out;
  };
  const jobs = await all("jobs?select=company,source,ats,posted_at,found_at&order=id.asc");
  const companies = await all("companies?select=name,created_at&order=id.asc");
  const started = companies.map((c) => [String(c.name ?? "").trim().toLowerCase(), Date.parse(c.created_at ?? "")]).filter(([k, t]) => k && Number.isFinite(t));
  const lines = freshness(jobs, started);
  console.log(`postings found in 7 days at employers read at least 3 days before, by reader (source/ats):`);
  if (!lines.length) console.log("  none");
  for (const l of lines) console.log(`  ${l}`);
}

if (process.env.FRESHNESS_IMPORT_ONLY !== "1") main().catch((e) => { console.error(`freshness: ${String(e?.message ?? e).slice(0, 120)}`); process.exit(1); });
