// The human-check holds on record, benchmarked (fc/cov; the owner's
// requirement of 1 Dec). Counts only; reads only.
//
//   node forusers.mjs holdaudit.mjs
//
// For each person's postings held as a human check (help_reason captcha, and
// UKG's sign-in stops for a check): (a) how many rest on no rendered challenge
// (humangate.mjs holdClass "false"/"unknown") or on a rule's unopened set-out
// ("rule"), and so are offered once more by the capability change; (b) of
// the postings offered once for it (jobs.reoffered_for hc2*, where that column
// is in the database), how many were then actually sent, confirmed, or held
// again with a rendered challenge; (c) the genuine ones remaining, a challenge
// rendered on that posting with its evidence in the note, by system.
// The log is public: counts and system names only.

import { guardLogs } from "./quiet.mjs";
import { holdAudit, holdClass, capabilityOffer, CAPABILITIES } from "./humangate.mjs";
import { sentPerhaps, mayOfferAgain } from "./submitgate.mjs";
guardLogs();

const SUPABASE_URL = process.env.SUPABASE_URL;
const ANON_KEY = process.env.SUPABASE_ANON_KEY;
const ACT_AS = process.env.AP_ACT_AS ? { "x-act-as": process.env.AP_ACT_AS } : {};
const SENT = new Set(["applied", "interview", "offer", "rejected"]);

/** The benchmark from rows: { before: holdAudit, offer: {key: n}, recovered: {...}, genuine_by_system }. Pure. */
export function benchmark(held = [], reoffered = []) {
  const before = holdAudit(held);
  const offer = {};
  for (const r of held) { const c = capabilityOffer(r, CAPABILITIES, { sentPerhaps, mayOfferAgain }); if (c) offer[c.key] = (offer[c.key] ?? 0) + 1; }
  const keys = new Set(CAPABILITIES.map((c) => c.key));
  const recovered = { offered: 0, sent: 0, confirmed: 0, held_again_rendered: 0, held_again_other: 0, waiting: 0 };
  for (const r of reoffered) {
    if (!keys.has(String(r.reoffered_for ?? ""))) continue;
    recovered.offered++;
    if (SENT.has(String(r.status)) && r.apply_mode !== "by_hand" && r.apply_mode !== "found_applied") { recovered.sent++; if (r.confirmed_at) recovered.confirmed++; }
    else if (r.status === "needs_help" && holdClass(r)?.cls === "rendered") recovered.held_again_rendered++;
    else if (r.status === "needs_help") recovered.held_again_other++;
    else recovered.waiting++;
  }
  const genuine = {};
  for (const r of held) if (holdClass(r)?.cls === "rendered") genuine[String(r.ats ?? "none")] = (genuine[String(r.ats ?? "none")] ?? 0) + 1;
  return { before, offer, recovered, genuine_by_system: genuine };
}

async function main() {
  const sign = await fetch(`${SUPABASE_URL}/auth/v1/token?grant_type=password`, { method: "POST", headers: { apikey: ANON_KEY, ...ACT_AS, "Content-Type": "application/json" }, body: JSON.stringify({ email: process.env.APPLYPILOT_EMAIL, password: process.env.APPLYPILOT_PASSWORD }) });
  if (!sign.ok) throw new Error(`sign-in ${sign.status}`);
  const ACCESS = (await sign.json()).access_token;
  const db = async (path) => {
    const res = await fetch(`${SUPABASE_URL}/rest/v1/${path}`, { headers: { apikey: ANON_KEY, ...ACT_AS, Authorization: `Bearer ${ACCESS}` } });
    if (!res.ok) throw new Error(`DB ${res.status}`);
    const t = await res.text();
    return t ? JSON.parse(t) : [];
  };
  const has = async (col) => Array.isArray(await db(`jobs?select=${col}&limit=1`).catch(() => null));
  const [reCol, subCol, holdCol] = [await has("reoffered_for"), await has("submitted_at"), await has("send_hold")];
  const cols = ["id", "status", "ats", "help_reason", "last_error", "updated_at", "applied_at", "confirm_state", "confirmed_at", "apply_mode", ...(subCol ? ["submitted_at"] : []), ...(holdCol ? ["send_hold"] : []), ...(reCol ? ["reoffered_for"] : [])].join(",");
  const held = await db(`jobs?status=eq.needs_help&help_reason=in.(captcha,login)&select=${cols}&limit=5000`);
  const reoffered = reCol ? await db(`jobs?reoffered_for=like.hc2*&select=${cols}&limit=5000`).catch(() => []) : [];
  const b = benchmark(held, reoffered);
  const login = held.filter((r) => r.help_reason === "login").length;
  console.log(`holds: ${b.before.rows} human-check hold(s) (and ${login} sign-in stop(s) read for UKG's check)`);
  console.log(`  by what they rest on: rendered ${b.before.rendered}, false (nothing rendered) ${b.before.false}, rule (unopened) ${b.before.rule}, owner's handoff setting ${b.before.setting}, rate limit ${b.before["not a check"]}, met after a press (never re-offered) ${b.before.pressed}, unknown ${b.before.unknown}`);
  console.log(`  by system: ${JSON.stringify(b.before.by_system)}`);
  console.log(`  (a) offered once more by the capability change, by capability: ${JSON.stringify(b.offer)}`);
  console.log(`  (b) offered once for it so far: ${reCol ? JSON.stringify(b.recovered) : "jobs.reoffered_for is not in this database: not measurable"}`);
  console.log(`  (c) genuine, rendered on the posting with evidence, by system: ${JSON.stringify(b.genuine_by_system)}`);
}

if (import.meta.url === `file://${process.argv[1]}`) await main();
