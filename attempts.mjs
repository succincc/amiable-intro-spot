// What became of the postings each hiring system was tried on, the last
// 7 days (ATTEMPTS_DAYS): sent, or set out and why, by the shape of the
// reason the record gives. For finding a portal that is tried and sends
// nothing (Greenhouse, 29 Nov: 45 tried, 0 sent).
//
//   node forusers.mjs attempts.mjs
//
// Reads only. Prints counts and reason shapes (quoted words, numbers and
// addresses taken out, the employer's name hidden), never a name, title,
// address or answer.
import { hideNames } from "./quiet.mjs";

const SUPABASE_URL = process.env.SUPABASE_URL;
const ANON_KEY = process.env.SUPABASE_ANON_KEY;
const ACT_AS = process.env.AP_ACT_AS ? { "x-act-as": process.env.AP_ACT_AS } : {};
const DAYS = Number(process.env.ATTEMPTS_DAYS || 7);

/** A reason without what it says about anyone: its words' shape only. */
export function reasonShape(text) {
  return String(text ?? "")
    // Any capitalised word after the first (a place, an employer, a person).
    .replace(/(?<=\S\s+)\b[A-Z][\w.-]*/g, "<name>")
    .toLowerCase()
    .replace(/https?:\/\/\S+/g, "<link>")
    .replace(/"[^"]*"|“[^”]*”|'[^']{3,}'/g, "<…>")
    .replace(/[\w.+-]+@[\w-]+\.[\w.]+/g, "<address>")
    .replace(/\d+/g, "N")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 80);
}

if (process.env.ATTEMPTS_IMPORT_ONLY !== "1") {
  const sign = await fetch(`${SUPABASE_URL}/auth/v1/token?grant_type=password`, {
    method: "POST",
    headers: { apikey: ANON_KEY, "Content-Type": "application/json" },
    body: JSON.stringify({ email: process.env.APPLYPILOT_EMAIL, password: process.env.APPLYPILOT_PASSWORD }),
  });
  if (!sign.ok) throw new Error(`Sign-in failed ${sign.status}`);
  const headers = { apikey: ANON_KEY, ...ACT_AS, Authorization: `Bearer ${(await sign.json()).access_token}` };
  const since = encodeURIComponent(new Date(Date.now() - DAYS * 86_400_000).toISOString());
  const rows = [];
  for (let from = 0; from < 20000; from += 1000) {
    const res = await fetch(`${SUPABASE_URL}/rest/v1/jobs?attempts=gt.0&updated_at=gte.${since}&select=company,ats,status,help_reason,last_error,applied_at&order=id.asc&offset=${from}&limit=1000`, { headers });
    if (!res.ok) break;
    const page = await res.json();
    rows.push(...page);
    if (page.length < 1000) break;
  }
  hideNames(rows.map((r) => r.company).filter(Boolean));
  console.log(`attempts, ${DAYS} days: ${rows.length} posting(s) tried and touched in the window`);
  const byAts = new Map();
  for (const r of rows) {
    const k = r.ats ?? "none";
    if (!byAts.has(k)) byAts.set(k, []);
    byAts.get(k).push(r);
  }
  for (const [ats, list] of [...byAts].sort((a, b) => b[1].length - a[1].length)) {
    const sent = list.filter((r) => r.applied_at).length;
    const status = {};
    for (const r of list) status[`${r.status}${r.help_reason ? `/${r.help_reason}` : ""}`] = (status[`${r.status}${r.help_reason ? `/${r.help_reason}` : ""}`] ?? 0) + 1;
    console.log(`  ${ats}: ${list.length} tried, ${sent} sent; ${JSON.stringify(status)}`);
    const why = {};
    for (const r of list.filter((x) => !x.applied_at && x.last_error)) {
      const s = reasonShape(r.last_error);
      why[s] = (why[s] ?? 0) + 1;
    }
    for (const [s, n] of Object.entries(why).sort((a, b) => b[1] - a[1]).slice(0, 8)) console.log(`    ${n} x ${s}`);
  }
}
