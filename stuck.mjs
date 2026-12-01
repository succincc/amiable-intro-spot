// Every posting waiting for its person (status needs_help), sorted by what
// its own record proves stopped it, and whether it can be recovered without
// them. Counts and question shapes only: no employer, no title, no answer.
//
//   node forusers.mjs stuck.mjs
//
// The classes (waitingClass) follow the evidence rules of review.mjs
// stopClass for human checks, and extend them to every other reason.
import { hideNames } from "./quiet.mjs";
import { unseenCheckRefusal } from "./stoprecovery.mjs";
process.env.REVIEW_IMPORT_ONLY = "1";
const { stopClass } = await import("./review.mjs");

const SUPABASE_URL = process.env.SUPABASE_URL;
const ANON_KEY = process.env.SUPABASE_ANON_KEY;
const ACT_AS = process.env.AP_ACT_AS ? { "x-act-as": process.env.AP_ACT_AS } : {};

/** The question a form stopped on, as a shape ("are you N or older?"), or null. */
export function stoppedOn(note) {
  const n = String(note ?? "");
  const m = n.match(/stopped on:\s*(?:Error-)?([^;[|]{3,90})/i) ?? n.match(/stopped before clicking:\s*([^;[|]{3,90})/i) ?? n.match(/refused to move past this screen over:\s*(?:Error-)?([^;[|]{3,90})/i);
  if (!m) return null;
  return m[1].replace(/\d+/g, "N").replace(/\s+/g, " ").trim().toLowerCase().replace(/[.?]*\s*the field.*$/, "").slice(0, 70);
}

/**
 * What stopped one waiting posting, and whether it can go on without its
 * person: { group, detail, recover } where recover is "the person's answer",
 * "this program" (a defect to fix), "never" (a person must do it) or
 * "not to be resent" (it may already have gone).
 */
export function waitingClass(job) {
  const r = String(job.help_reason ?? "");
  const n = String(job.last_error ?? "");
  const again = /the same again after a retry/.test(n);
  const ats = String(job.ats ?? "none");
  const out = (group, detail, recover) => ({ group, detail, recover, again });
  // A job board's own posting: the person applies there (docs/BOARDS.md).
  if (r === "apply_yourself") return out("unsupported workflow: a job board takes this application only on its own site", "job board: the person applies themselves, resume and verified answers ready", "the person");
  if (r === "captcha") {
    const c = stopClass(r, n);
    if (c.startsWith("genuine")) return out("genuine human check", c, "never");
    if (c.startsWith("not shown")) return out("set out by a rule, nothing seen on the posting", c, "this program");
    if (c.startsWith("unproven")) return out("possibly misclassified: a check's field present, cause not shown", c, "this program");
    if (c.startsWith("not a check")) return out("portal said try again later", c, "this program");
    if (/no submit button found/i.test(n)) return out("programming defect", "no submit button found, filed as a check", "this program");
    if (/^\s*$|please verify/i.test(n)) return out("possibly misclassified: no evidence on record", c, "this program");
    return out("possibly misclassified: no evidence on record", c, "this program");
  }
  if (r === "incomplete") {
    // fin/run: the resume box sits in a frame on a site off the posting's own: outbound protection refused to
    // attach it there (outbound.mjs). Not the person's answer: held by this program's protection.
    if (/attaching the resume failed: outbound: not typed/i.test(n)) return out("held: a form box on a site off the posting's own (outbound protection)", `${ats}: the resume box is on another site`, "this program");
    const q = stoppedOn(n);
    // Where no question is named, the note's own shape (digits as N), so
    // what is missing can still be read.
    const shape = n.replace(/\[the same again.*$/, "").replace(/\d+/g, "N").replace(/\s+/g, " ").trim().slice(0, 80);
    return out("missing candidate information", q ? `stopped on: ${q}` : `note: ${shape || "none"}`, "the person's answer");
  }
  if (r === "login") {
    if (/only from a signed-in account|account already exists|takes applications from it only signed in/i.test(n)) return out("unsupported workflow: the board takes only a signed-in account", `${ats}: sign-in only`, "never");
    if (/registration form did not go through/i.test(n)) return out("programming defect", `${ats}: registration did not go through`, "this program");
    if (/already refused an earlier job in this run/i.test(n)) return out("authentication", `${ats}: sign-in refused earlier in the run`, "this program");
    return out("authentication", `${ats}: sign-in`, "this program");
  }
  if (r === "email_verification") {
    if (/could not be read from the inbox/i.test(n)) return out("authentication", `${ats}: emailed code not read`, "this program");
    return out("authentication", `${ats}: emailed code or link`, "this program");
  }
  if (r === "assessment") return out("assessment", `${ats}: an assessment in the application`, "never");
  if (r === "unconfirmed") return out("sent, not confirmed (never resent)", `${ats}`, "not to be resent");
  if (r === "no_form") return out("programming defect", `${ats}: no form reached`, "this program");
  if (r === "error") {
    // Submit pressed, and the page went on to another ("Search for Jobs
    // page is loaded"): may be with the employer, so never resent.
    if (/\bpage (is |has )?(now )?(loaded|loading)\b/i.test(n)) return out("sent, not confirmed (never resent)", `${ats}: submitted, then the page left the form`, "not to be resent");
    if (/try again later/i.test(n)) return out("portal said try again later", `${ats}`, "this program");
    // fin/run: a portal's first step refused by its own invisible check, nothing shown to solve (iCIMS and Oracle
    // email steps, inventory A7): the portal's decision, not a defect here; the person finishes it on their own device.
    if (unseenCheckRefusal(n)) return out("human check: the portal's unseen check refused the step (external)", `${ats}: email step refused, nothing shown to solve`, "never");
    if (/no submit button|search for jobs page|not an application form|issues\)/i.test(n)) return out("programming defect", `${ats}: ${n.replace(/\[.*$/, "").replace(/\d+/g, "N").slice(0, 60).trim()}`, "this program");
    if (/\?\s*\*|\* \|/.test(n)) return out("missing candidate information", "a written question nothing on file answers", "the person's answer");
    return out("programming defect", `${ats}: error`, "this program");
  }
  return out("other", r || "no reason recorded", "this program");
}

async function main() {
  const sign = await fetch(`${SUPABASE_URL}/auth/v1/token?grant_type=password`, {
    method: "POST",
    headers: { apikey: ANON_KEY, "Content-Type": "application/json" },
    body: JSON.stringify({ email: process.env.APPLYPILOT_EMAIL, password: process.env.APPLYPILOT_PASSWORD }),
  });
  if (!sign.ok) throw new Error(`Sign-in failed ${sign.status}`);
  const headers = { apikey: ANON_KEY, ...ACT_AS, Authorization: `Bearer ${(await sign.json()).access_token}` };
  const rows = [];
  for (let from = 0; from < 20000; from += 1000) {
    const res = await fetch(`${SUPABASE_URL}/rest/v1/jobs?status=eq.needs_help&select=id,ats,company,help_reason,last_error&order=id.asc&offset=${from}&limit=1000`, { headers });
    if (!res.ok) throw new Error(`DB ${res.status}`);
    const page = await res.json();
    rows.push(...page);
    if (page.length < 1000) break;
  }
  hideNames(rows.map((r) => r.company).filter(Boolean));
  const byGroup = {};
  const byRecover = {};
  const details = {};
  let again = 0;
  for (const j of rows) {
    const c = waitingClass(j);
    byGroup[c.group] = (byGroup[c.group] ?? 0) + 1;
    byRecover[c.recover] = (byRecover[c.recover] ?? 0) + 1;
    const k = `${c.group} | ${c.detail}`;
    details[k] = (details[k] ?? 0) + 1;
    if (c.again) again++;
  }
  const sorted = (o) => Object.fromEntries(Object.entries(o).sort((a, b) => b[1] - a[1]));
  console.log(`waiting for the person: ${rows.length}`);
  console.log(`by what stopped them: ${JSON.stringify(sorted(byGroup))}`);
  console.log(`by who can move them on: ${JSON.stringify(sorted(byRecover))}`);
  console.log(`stopped the same way after a retry: ${again}`);
  for (const [k, v] of Object.entries(sorted(details))) console.log(`  ${String(v).padStart(3)} x ${k}`);
}

if (process.env.STUCK_IMPORT_ONLY !== "1") main().catch((e) => { console.error(`stuck: ${String(e?.message ?? e).slice(0, 120)}`); process.exit(1); });
