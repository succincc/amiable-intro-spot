// The last day's applications and their employers' receipts (beta acceptance, the owner's canary of 4 Dec 2026):
// for each application sent in the last 36 hours, its system, state, whether the employer's confirmation was matched
// (confirm_state, confirmed_at) and how many incoming messages are linked to it, by category. Read-only; counts and
// hiring systems only: no employer, title, address or text is printed.
import { guardLogs } from "./quiet.mjs";
import { signedIn } from "./resolveall.mjs";

guardLogs();
const db = await signedIn();
const since = new Date(Date.now() - 36 * 3_600_000).toISOString();
const sent = (await db(`jobs?select=id,ats,status,confirm_state,confirmed_at,applied_at,submitted_at&or=(applied_at.gte.${since},submitted_at.gte.${since})&order=applied_at.desc&limit=50`)) ?? [];
console.log(`applications sent or pressed since ${since.slice(0, 16)}Z: ${sent.length}`);
for (const [i, j] of sent.entries()) {
  const mail = (await db(`emails?select=category,received_at&direction=eq.in&job_id=eq.${j.id}&limit=20`).catch(() => [])) ?? [];
  const cats = mail.reduce((a, m) => ((a[m.category ?? "none"] = (a[m.category ?? "none"] ?? 0) + 1), a), {});
  const lag = j.confirmed_at && j.applied_at ? `${Math.round((Date.parse(j.confirmed_at) - Date.parse(j.applied_at)) / 60000)} min after sending` : "";
  console.log(`  #${i + 1} ${j.ats ?? "own site"}: ${j.status}; confirmation ${j.confirm_state ?? "none"}${j.confirmed_at ? ` (matched ${lag})` : ""}; incoming messages linked ${mail.length} ${JSON.stringify(cats)}`);
}
const recent = (await db(`emails?select=category,job_id&direction=eq.in&received_at=gte.${since}&limit=500`).catch(() => [])) ?? [];
const conf = recent.filter((m) => m.category === "confirmation");
console.log(`incoming messages since then: ${recent.length}; confirmations ${conf.length} (linked to an application ${conf.filter((m) => m.job_id).length}, not linked ${conf.filter((m) => !m.job_id).length})`);
