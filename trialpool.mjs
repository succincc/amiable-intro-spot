// Which of a person's postings a trial of the fall-back reader could take,
// read from their own rows: the parked ones a trial run would put back for
// itself (apply.mjs requeueForTrial, agent.mjs trialReoffer), counted by the
// apply.yml lane they belong to, by hiring system and by the shape of the
// engine's stop; and the queued ones of each lane the engine would work
// first in such a run. Read only; changes nothing.
//
//   node forusers.mjs trialpool.mjs
//
// So that a rehearsal is started on a lane where a form can actually be
// filled: the line "a trial on lane L would put back N" names the input
// (`-f ats=L`). Counts only: no posting, employer, question or person.
import "./quiet.mjs";
import nodePath from "node:path";
import { fileURLToPath } from "node:url";
import { reofferable, heldFromRounds, trialScope, fallbackFits, SMALL_FIRST, LIST_REFUSED, ACCOUNT_FIRST, AGENT_MARK, unreadable, TRIAL_MAX, TRIAL_REOFFER_EACH } from "./agent.mjs";
import { mayOfferAgain, sentPerhaps } from "./submitgate.mjs";

/** The lanes of apply.yml a hand-started run takes by name (its `ats` input); anything else with a system named is "other". */
export const NAMED_LANES = ["workday", "greenhouse", "oracle", "successfactors", "ashby", "lever", "linkedin", "indeed", "ziprecruiter"];

/** The apply.yml lane a posting belongs to (requeueForTrial's own reading). */
export function laneOf(row) {
  const ats = String(row?.ats ?? "").toLowerCase().trim();
  if (!ats) return "none";
  return NAMED_LANES.includes(ats) ? ats : "other";
}

/**
 * The shape of the engine's stop on a parked posting, in a few words: which
 * of the reader's entry conditions it is, or what it is instead. Pure.
 */
export function stopShape(row) {
  const why = String(row?.help_reason ?? "");
  const note = String(row?.last_error ?? "");
  if (trialScope(row ?? {}) === "board") return "a job board's posting";
  if (row?.submitted_at || row?.applied_at || row?.confirmed_at || row?.confirm_state || ["unconfirmed", "interrupted"].includes(why)) return "pressed, or may have been";
  if (new RegExp(`\\[${AGENT_MARK}: `).test(note) && /^(no_form|error|incomplete)$/.test(why)) return `the reader's stop: ${(note.match(/\[fall-back reader: ([^\]]{1,60})\]/) ?? [])[1] ?? "kept"}`;
  if (ACCOUNT_FIRST.test(String(row?.ats ?? "")) && /^(no_form|error)$/.test(why) && /^(Never reached|No submit button)/.test(note)) return "entry, on a system behind an account: no button to send by";
  if (why === "no_form") return /^Never reached an application form/.test(note) ? "entry: no form reached" : SMALL_FIRST.test(note) ? "entry: a small first screen, no resume box" : "no form, another shape";
  if (why === "error") {
    if (/^No submit button found after filling/.test(note)) return "entry: no button to send by";
    if (sentPerhaps(row)) return "pressed, or may have been";
    return /refused to move past/i.test(note) ? "a screen refused its answers" : "another fault";
  }
  if (why === "incomplete") {
    const items = String((note.match(/Stopped before clicking:\s*(.*)$/) ?? [])[1] ?? "").split(/\s*;\s*/).filter(Boolean);
    if (items.length && items.every((x) => unreadable(x))) return "entry: boxes with machine names only";
    if (items.length && items.every((x) => unreadable(x) || LIST_REFUSED.test(x))) return "entry: a drawn list that would not take its answer";
    return "a question nothing on file answers";
  }
  if (why === "captcha") return "a human check";
  if (why === "login" || why === "registered") return "a sign-in or an account";
  if (why === "email_verification") return "an emailed code";
  if (why === "assessment") return "an assessment";
  if (why === "private_detail") return "a private detail";
  return why || "no reason given";
}

/**
 * The pool, from a person's parked and queued rows: per lane, per system and
 * per stop shape, how many parked postings a trial would put back for itself
 * (its own conditions, exactly: trialDecision with a trial's cap, Submit
 * never pressed, nothing on the record of a send), and how many are queued
 * in each lane already. `owner` false: another person's round, where a trial
 * takes nothing. Pure.
 */
export function trialPool(rows, { owner = true } = {}) {
  // As a trial would see the pool once apply.yml's holds are lifted; the
  // postings those holds keep unopened today are counted apart (heldNow).
  const env = { AGENT_TRIAL: String(TRIAL_MAX) };
  const holdsNow = { OWN_SITE_HOLD: "1", HOLD_SYSTEMS: "ashby,bamboohr,jazzhr" };
  const lanes = {};
  const lane = (k) => (lanes[k] ??= { parked: 0, eligible: 0, heldNow: 0, queued: 0, systems: {}, shapes: {}, eligibleBy: {}, queuedBy: {} });
  for (const r of rows ?? []) {
    if (!r) continue;
    const L = lane(laneOf(r));
    const sys = String(r.ats ?? "none").toLowerCase() || "none";
    if (r.status === "queued") { L.queued++; L.queuedBy[sys] = (L.queuedBy[sys] ?? 0) + 1; continue; }
    if (r.status !== "needs_help") continue;
    L.parked++;
    const shape = stopShape(r);
    const key = `${sys} / ${shape}`;
    L.shapes[key] = (L.shapes[key] ?? 0) + 1;
    // requeueForTrial's own conditions: its query (no_form, error,
    // incomplete; nothing of a send on the record), then trialReoffer
    // (trialDecision, Submit never pressed).
    const pre = ["no_form", "error", "incomplete"].includes(r.help_reason) && !r.applied_at && !r.confirm_state && !r.confirmed_at && !r.submitted_at;
    const takes = owner && pre && reofferable(r, { env, mayOffer: (x) => !sentPerhaps(x) && mayOfferAgain(x) });
    if (takes) { L.eligible++; L.eligibleBy[key] = (L.eligibleBy[key] ?? 0) + 1; if (heldFromRounds(r, holdsNow)) L.heldNow++; }
  }
  return lanes;
}

const listed = (o) => {
  const keys = Object.keys(o).filter((k) => o[k]).sort((a, b) => o[b] - o[a] || a.localeCompare(b));
  return keys.length ? keys.map((k) => `${k} ${o[k]}`).join(", ") : "none";
};

/** The lines the reporter prints. Pure. */
export function poolLines(lanes, { owner = true } = {}) {
  const out = [];
  const names = Object.keys(lanes).sort((a, b) => lanes[b].eligible - lanes[a].eligible || lanes[b].parked - lanes[a].parked || a.localeCompare(b));
  const all = names.reduce((n, k) => n + lanes[k].eligible, 0);
  out.push(`fall-back reader trial pool: ${owner ? `${all} parked posting(s) a trial would put back for itself, across ${names.filter((k) => lanes[k].eligible).length} lane(s)` : "another person's round: a trial takes nothing here (the owner's round only)"}`);
  for (const k of names) {
    const L = lanes[k];
    out.push(`  lane ${k}: parked ${L.parked}, of them a trial's ${L.eligible}${L.eligible ? ` (${listed(L.eligibleBy)})` : ""}${L.heldNow ? `, of which ${L.heldNow} left unopened by every round while apply.yml sets OWN_SITE_HOLD or HOLD_SYSTEMS (a trial can reach them only once the hold is lifted)` : ""}; queued now ${L.queued}${L.queued ? ` (${listed(L.queuedBy)})` : ""}`);
    out.push(`    parked, by system and the engine's stop: ${listed(L.shapes)}`);
    if (owner && L.eligible) out.push(`    a trial on lane ${k} (apply.yml -f ats=${k} -f agent_trial=N) puts back up to ${TRIAL_REOFFER_EACH} for each place, the best match first: ${Math.min(L.eligible, TRIAL_REOFFER_EACH)} at N=1, ${Math.min(L.eligible, 2 * TRIAL_REOFFER_EACH)} at N=2, ${Math.min(L.eligible, TRIAL_MAX * TRIAL_REOFFER_EACH)} at N=${TRIAL_MAX}`);
  }
  return out;
}

async function main() {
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
  // A thousand rows at most per request, whatever is asked (pages.mjs).
  const all = async (path, most = 6000) => {
    const out = [];
    for (let from = 0; from < most; from += 1000) {
      const res = await fetch(`${SUPABASE_URL}/rest/v1/${path}&offset=${from}&limit=1000`, { headers });
      if (!res.ok) throw new Error(`DB ${res.status}`);
      const page = await res.json();
      out.push(...page);
      if (page.length < 1000) break;
    }
    return out;
  };
  const cols = "id,ats,url,apply_url,source,status,help_reason,last_error,applied_at,confirm_state,confirmed_at";
  const rows = (await all(`jobs?select=${cols},submitted_at&status=in.(needs_help,queued)&order=id.asc`).catch(() => null)) ?? (await all(`jobs?select=${cols}&status=in.(needs_help,queued)&order=id.asc`));
  const owner = !process.env.AP_ACT_AS;
  for (const line of poolLines(trialPool(rows, { owner }), { owner })) console.log(line);
  // What a trial on each kind of posting would be: a hiring system's posting
  // only where the engine's own way stopped at an entry condition.
  const scopes = {};
  for (const r of rows) if (r.status === "needs_help" && fallbackFits({ status: "needs_help", help_reason: r.help_reason, note: r.last_error }, r)) scopes[trialScope(r)] = (scopes[trialScope(r)] ?? 0) + 1;
  console.log(`  parked at an entry condition, by kind of posting (before the record's own checks on a press): ${listed(scopes)}`);
}

// Run as a script (node trialpool.mjs, or through forusers.mjs); imported, it only lends its pure parts.
const asScript = (() => { try { return nodePath.resolve(process.argv[1] ?? "") === fileURLToPath(import.meta.url); } catch { return false; } })();
if (asScript && process.env.TRIALPOOL_IMPORT_ONLY !== "1") main().catch((e) => { console.error(`trialpool: ${String(e?.message ?? e).slice(0, 120)}`); process.exit(1); });
