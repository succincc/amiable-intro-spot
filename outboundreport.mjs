// Which postings the engine's own window worked on before it was held to the
// posting's own sites (outbound.mjs), per person, in counts.
//
//   node forusers.mjs outboundreport.mjs
//
// From each person's own rows, read with their own session: the postings of
// the last 30 days the engine opened (anything but queued, new or skipped
// before opening), by where they are (an employer's own site or an unknown
// system: "own"; a known hiring system: "system"; a job board's: "board",
// never opened), and how they ended (applied, needs you, by reason). What a
// page's requests carried was never recorded before 30 Nov 2026 and cannot be
// read back from anything: this says only how many pages there were.
//
// Reads only; changes nothing. Prints counts and kinds only: never an
// address, an employer, a value.
import "./quiet.mjs";
import { allRows } from "./pages.mjs";
import { trialScope } from "./agent.mjs";

const SUPABASE_URL = process.env.SUPABASE_URL;
const ANON_KEY = process.env.SUPABASE_ANON_KEY;
const ACT_AS = process.env.AP_ACT_AS ? { "x-act-as": process.env.AP_ACT_AS } : {};

/** The counts for one person's postings, as lines. */
export function outboundReportLines(rows, now = Date.now()) {
  const since = now - 30 * 86400_000;
  const by = {};
  for (const j of rows) {
    const at = Date.parse(j.applied_at ?? j.updated_at ?? "");
    if (!Number.isFinite(at) || at < since) continue;
    // Opened: applied, or parked by the applier for a reason other than the
    // hand-off of a job board's posting or a blocked employer.
    const opened = j.applied_at || (j.status === "needs_help" && !/^(apply_yourself|blocked)$/.test(String(j.help_reason ?? ""))) || /^(applied|interview|offer|rejected)$/.test(String(j.status ?? ""));
    if (!opened) continue;
    const scope = trialScope(j);
    const b = (by[scope] ??= { opened: 0, applied: 0, reasons: {} });
    b.opened++;
    if (j.applied_at) b.applied++;
    else { const r = String(j.help_reason ?? "none"); b.reasons[r] = (b.reasons[r] ?? 0) + 1; }
  }
  const out = [];
  for (const scope of ["own", "system", "board"]) {
    const b = by[scope];
    if (!b) { out.push(`${scope}: none opened in the last 30 days`); continue; }
    const top = Object.entries(b.reasons).sort((x, y) => y[1] - x[1]).slice(0, 8).map(([k, v]) => `${k} ${v}`).join(", ");
    out.push(`${scope}: ${b.opened} opened in the last 30 days, ${b.applied} applied${top ? `; the rest by reason: ${top}` : ""}`);
  }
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
    if (!res.ok) throw new Error(`DB ${res.status}`);
    return res.json();
  };
  const since = new Date(Date.now() - 30 * 86400_000).toISOString();
  const rows = await allRows(get, `jobs?or=(updated_at.gte.${encodeURIComponent(since)},applied_at.gte.${encodeURIComponent(since)})&status=not.in.(queued,new)&select=id,url,apply_url,ats,status,help_reason,applied_at,updated_at`, 20000);
  console.log("postings the engine's own window worked on before outbound protection, by where they are (counts only; what their requests carried was not recorded):");
  for (const line of outboundReportLines(rows)) console.log(`  ${line}`);
}

if (process.env.OUTBOUNDREPORT_IMPORT_ONLY !== "1") main().catch((err) => { console.error(`outboundreport: ${String(err?.message ?? err).slice(0, 120)}`); process.exit(1); });
