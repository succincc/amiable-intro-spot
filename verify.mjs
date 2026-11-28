// What is actually happening, per person, in counts: the evidence that a
// deployed change works, kept apart from what was only deployed.
//
//   node forusers.mjs verify.mjs
//
// The mailbox's last reading and its status; mail filed in the last hour
// and day; replies waiting to be drafted (deferred, not failed) and drafts
// marked failed; assessments by status; postings the shared Workday reader
// saved in the last day; portal sign-ins and sessions sealed or not. No
// address, no subject, no employer, no value.
import "./quiet.mjs";

const SUPABASE_URL = process.env.SUPABASE_URL;
const ANON_KEY = process.env.SUPABASE_ANON_KEY;
const ACT_AS = process.env.AP_ACT_AS ? { "x-act-as": process.env.AP_ACT_AS } : {};

const sign = await fetch(`${SUPABASE_URL}/auth/v1/token?grant_type=password`, {
  method: "POST",
  headers: { apikey: ANON_KEY, "Content-Type": "application/json" },
  body: JSON.stringify({ email: process.env.APPLYPILOT_EMAIL, password: process.env.APPLYPILOT_PASSWORD }),
});
if (!sign.ok) throw new Error(`Sign-in failed ${sign.status}`);
const headers = { apikey: ANON_KEY, ...ACT_AS, Authorization: `Bearer ${(await sign.json()).access_token}`, Prefer: "count=exact" };
/** How many rows match, from the count the database gives (no rows read). */
const count = async (path) => {
  const res = await fetch(`${SUPABASE_URL}/rest/v1/${path}${path.includes("?") ? "&" : "?"}limit=1`, { headers: { ...headers, Range: "0-0" } });
  if (!res.ok) return `n/a (${res.status})`;
  return Number(String(res.headers.get("content-range") ?? "").split("/")[1] ?? 0);
};
const rows = async (path) => {
  const res = await fetch(`${SUPABASE_URL}/rest/v1/${path}`, { headers });
  return res.ok ? res.json() : [];
};
const since = (h) => encodeURIComponent(new Date(Date.now() - h * 3_600_000).toISOString());

const [sync] = await rows("email_sync?id=eq.1&select=last_run_at,last_status,last_error");
const age = sync?.last_run_at ? Math.round((Date.now() - Date.parse(sync.last_run_at)) / 60000) : null;
console.log(`mailbox: last read ${age === null ? "never" : `${age} min ago`}; status "${String(sync?.last_status ?? "none").slice(0, 140)}"; error ${sync?.last_error ? "yes" : "none"}`);
console.log(`mail filed: ${await count(`emails?direction=eq.in&created_at=gte.${since(1)}`)} in the last hour, ${await count(`emails?direction=eq.in&created_at=gte.${since(24)}`)} in the last day`);
console.log(`replies: ${await count("emails?reply_state=eq.draft")} drafted and waiting for the person, ${await count("emails?reply_state=eq.sent")} sent, ${await count("emails?reply_error=eq.no%20draft%20was%20written")} marked "no draft was written"`);
console.log(`  of those marked "no draft", in the last 72 hours (what a limited reset would offer again): ${await count(`emails?reply_error=eq.no%20draft%20was%20written&received_at=gte.${since(72)}`)}`);
{
  const judged = await rows(`emails?reply_error=like.${encodeURIComponent("no reply needed:*")}&select=reply_error&limit=1000`);
  const by = {};
  for (const r of Array.isArray(judged) ? judged : []) { const k = String(r.reply_error).replace(/^no reply needed:\s*/, ""); by[k] = (by[k] ?? 0) + 1; }
  console.log(`  tried once more: ${await count("emails?reply_error=eq.no%20draft%20was%20written%20(retried)")} with no draft again; judged needing no reply ${JSON.stringify(by)}`);
}
const assess = await rows("assessments?select=status,kind,due_at,provider");
if (Array.isArray(assess)) {
  const by = {};
  for (const a of assess) by[a.status] = (by[a.status] ?? 0) + 1;
  console.log(`assessments: ${assess.length} recorded ${JSON.stringify(by)}; with a due date ${assess.filter((a) => a.due_at).length}`);
  // By provider (the testing companies, not employers) and kind, to show which invitations were recorded.
  const byProv = {};
  for (const a of assess) { const k = `${a.provider ?? "unknown provider"} / ${a.kind}`; byProv[k] = (byProv[k] ?? 0) + 1; }
  console.log(`  by provider and kind: ${JSON.stringify(byProv)}`);
} else console.log("assessments: the table cannot be read");
{
  // Migration 20261128060000 (the delegation column): the database answers for it, or does not.
  const res = await fetch(`${SUPABASE_URL}/rest/v1/assessments?select=delegation&limit=1`, { headers });
  console.log(`assessments.delegation (migration 060000): ${res.ok ? "applied" : `not applied (${res.status})`}`);
  const rec = await fetch(`${SUPABASE_URL}/rest/v1/profile?select=account_recovery&limit=1`, { headers });
  const [p] = rec.ok ? await rec.json() : [];
  console.log(`profile.account_recovery (migration 070000): ${rec.ok ? `applied; this person has it ${p?.account_recovery ? "on" : "off"}` : `not applied (${rec.status})`}`);
}
console.log(`Workday postings saved without a description in the last day (the fresh reader saves none): ${await count(`jobs?source=eq.workday&description=is.null&found_at=gte.${since(24)}`)}`);
const accounts = await rows("site_accounts?select=password,session_state");
if (Array.isArray(accounts)) {
  const sealed = (v) => typeof v === "string" && v.startsWith("sealed:v1:");
  console.log(`portal sign-ins: ${accounts.length}; passwords sealed ${accounts.filter((a) => sealed(a.password)).length}; sessions stored ${accounts.filter((a) => a.session_state != null).length}, sealed ${accounts.filter((a) => sealed(a.session_state)).length}`);
}
