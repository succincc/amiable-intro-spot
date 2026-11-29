// Submissions whose outcome is uncertain, against the employer's own word.
//
//   node forusers.mjs uncertain.mjs
//
// For every posting filed as sent and unconfirmed (Submit pressed, no
// confirmation page), and every posting whose record shows it was taken in
// hand more than once after a Submit may have been pressed: how many
// confirmation emails the employer sent for it, and how far apart. Two
// confirmations of one posting, hours apart, are the employer saying it
// received the application twice; one is a receipt; none says nothing.
//
// Reads only. Changes nothing, resends nothing. Prints counts, hours apart,
// and the employer as employer-xxxxx (a hash), never a name, address,
// subject or value.
import "./quiet.mjs";
import { createHash } from "node:crypto";

const SUPABASE_URL = process.env.SUPABASE_URL;
const ANON_KEY = process.env.SUPABASE_ANON_KEY;
const ACT_AS = process.env.AP_ACT_AS ? { "x-act-as": process.env.AP_ACT_AS } : {};

const sign = await fetch(`${SUPABASE_URL}/auth/v1/token?grant_type=password`, {
  method: "POST",
  headers: { apikey: ANON_KEY, "Content-Type": "application/json" },
  body: JSON.stringify({ email: process.env.APPLYPILOT_EMAIL, password: process.env.APPLYPILOT_PASSWORD }),
});
if (!sign.ok) throw new Error(`Sign-in failed ${sign.status}`);
const headers = { apikey: ANON_KEY, ...ACT_AS, Authorization: `Bearer ${(await sign.json()).access_token}` };
const rows = async (path) => {
  const res = await fetch(`${SUPABASE_URL}/rest/v1/${path}`, { headers });
  return res.ok ? res.json() : [];
};
const tag = (s) => `employer-${createHash("sha256").update(String(s ?? "").toLowerCase()).digest("hex").slice(0, 5)}`;
const words = (s) => String(s ?? "").toLowerCase().replace(/[^a-z0-9 ]+/g, " ").split(/\s+/).filter((w) => w.length > 3);

// Uncertain by its record: filed as sent-unconfirmed, or parked for a page
// that left the form after Submit (the shape the two 28 Nov cases had).
const uncertain = await rows(
  "jobs?or=(help_reason.eq.unconfirmed,last_error.ilike.*page%20is%20loaded*,last_error.ilike.*never%20sent%20again*)" +
    "&select=id,company,title,ats,status,help_reason,attempts,applied_at,confirmed_at,updated_at&limit=500",
);
console.log(`uncertain submissions on record: ${uncertain.length} ${JSON.stringify(uncertain.reduce((o, j) => ((o[`${j.ats ?? "none"}/${j.status}/${j.help_reason ?? "-"}`] = (o[`${j.ats ?? "none"}/${j.status}/${j.help_reason ?? "-"}`] ?? 0) + 1), o), {}))}`);
if (!uncertain.length) process.exit(0);

const ids = uncertain.map((j) => j.id);
const linked = [];
for (let i = 0; i < ids.length; i += 80) linked.push(...(await rows(`emails?direction=eq.in&category=eq.confirmation&job_id=in.(${ids.slice(i, i + 80).join(",")})&select=job_id,received_at`)));
const events = [];
for (let i = 0; i < ids.length; i += 80) events.push(...(await rows(`job_events?job_id=in.(${ids.slice(i, i + 80).join(",")})&select=job_id,kind,at`)));
// Confirmations not linked to any posting, read once, matched here by the
// posting's employer and title words (in memory; nothing of them is printed).
const loose = await rows("emails?direction=eq.in&category=eq.confirmation&job_id=is.null&select=from_addr,subject,snippet,received_at&order=received_at.desc&limit=1000");

let twice = 0;
let once = 0;
let none = 0;
for (const j of uncertain) {
  const mine = linked.filter((e) => e.job_id === j.id).map((e) => Date.parse(e.received_at));
  const firm = words(j.company)[0];
  const title = words(j.title);
  const near = loose.filter((e) => {
    const t = `${e.from_addr ?? ""} ${e.subject ?? ""} ${e.snippet ?? ""}`.toLowerCase();
    return firm && t.includes(firm) && title.filter((w) => t.includes(w)).length >= Math.min(2, title.length);
  }).map((e) => Date.parse(e.received_at));
  const all = [...new Set([...mine, ...near])].filter(Number.isFinite).sort((a, b) => a - b);
  const apart = all.length > 1 ? Math.round((all[all.length - 1] - all[0]) / 360_000) / 10 : null;
  const taken = events.filter((e) => e.job_id === j.id && e.kind === "attempted").length;
  if (all.length > 1) twice++;
  else if (all.length === 1) once++;
  else none++;
  console.log(`  ${tag(j.company)} ${j.ats ?? "none"}: ${j.status}/${j.help_reason ?? "-"}, attempts ${j.attempts ?? 0}, taken in hand (event log) ${taken}; confirmations from the employer ${all.length} (linked ${mine.length}, matched by employer and title ${near.length})${apart != null ? `, ${apart} h apart` : ""}${j.confirmed_at ? "; marked confirmed" : ""}`);
}
console.log(`by the employer's word: received twice ${twice}, received once ${once}, nothing from the employer ${none}`);
