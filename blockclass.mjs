/**
 * asr/thru: every blocked application, by what really blocked it (owner's scope of 3 Dec).
 *
 * A posting parked as a human check, a sign-in or account wall, an error or
 * "no form" is one of:
 *   (a) genuine: the employer's page (or its hiring system, or a job board)
 *       requires a person: a challenge rendered on the posting, a sign-in or
 *       account only the person holds, a board that takes applications only
 *       on its own site, a system the owner hands over (HANDOFF_SYSTEMS);
 *   (b) an ordinary form failure filed as verification: nothing rendered (an
 *       invisible check's field, a refusal with nothing shown, words only),
 *       or set out unopened by a rule with no evidence of its own;
 *   (c) an expired or invalid session: the portal signed this program out,
 *       or the posting was never tried because an earlier one's sign-in failed
 *       in the same run;
 *   (d) a recoverable technical error: a timeout, a page that closed, was
 *       redrawn or stayed blank, a navigation that failed, a busy server or
 *       a rate limit ("try again later").
 * A saved sign-in the portal refused is (c) too, but never offered again
 * from here (a portal locks an account after a few refusals).
 * Anything else is "person" (a question only the person answers), "pressed"
 * (Submit was or may have been pressed: never offered again from here) or
 * "other".
 *
 * (b), (c) and (d) are offered again automatically (recoverableOffers),
 * bounded: only below three attempts (the claim takes nothing at three, and
 * the attempts are kept, never reset, so each posting is opened at most
 * three times in all), only after it has waited twelve hours, never one whose
 * Submit was or may have been pressed, never one held for sending. A check
 * met again on the page is held again; nothing here passes a CAPTCHA, a
 * human check, a sign-in wall or a platform restriction, and an employer
 * resting after three checks stays resting (the claim's own rule).
 *
 * For (a), alternatives (alternativesFor): the same vacancy (samejob.mjs
 * jobKey: role, employer, place) under another address of the person's own
 * record that is not blocked (queued, new or review), so the opportunity is
 * applied for there; otherwise the person's hand-off, which the parked
 * posting already is (its link and note on the review page).
 *
 * Pure but for main(), a read-only report: counts per class and per
 * hiring system, and how many are recoverable, before and after. Logs are
 * public: counts only, no employer, posting or person.
 */
// Everything printed here goes through the nets in quiet.mjs: this log is public.
import "./quiet.mjs";
import { holdClass } from "./humangate.mjs";
import { jobKey, employerKey, roleKey, placeKey } from "./samejob.mjs";

export const CLASSES = ["a", "b", "c", "d", "person", "pressed", "other"];
/** How long a posting waits before an automatic offer (a busy portal or a closed page is often fine later). */
export const RETRY_AFTER_MS = 12 * 3_600_000;
/** The claim's own ceiling (apply.mjs attempts=lt.3): offers stop below it. */
export const MAX_ATTEMPTS = 3;

const TRANSIENT = /time(d)? ?out|timeout \d+ ?ms|net::ERR_|ECONNRESET|ECONNREFUSED|socket hang up|target (page, context or browser )?(has been )?closed|browser has been closed|frame was detached|execution context was destroyed|navigation (failed|timeout|to .* was interrupted)|page crashed|was redrawn while it was read|drew its application step with nothing on it|held nothing to press|nothing to press, follow or type into|stayed (blank|empty)|blank page|please try again later|try again later|too many (requests|attempts)|temporarily unavailable|service unavailable|\b50[234]\b|gateway time|server error/i;
const NAVIGATION = /never reached an application form|no form after \d+ press|the page has no fields on it|no submit button found after filling 0 fields/i;
const UNSHOWN = /showed no human check|invisible (h?captcha|recaptcha|human) check|nothing to solve/i;
const CREDENTIAL = /did not accept the saved sign-?in|saved sign-?in (was )?(refused|not accepted)|password (was )?(refused|not accepted)|wrong password/i;
const SESSION = /session (has |had )?(expired|ended|timed out)|signed (you|us|this program)? ?out|logged out|sign-?in (session )?expired|token (has )?(expired|is invalid)|invalid session|please sign in again|log in again|this portal's sign-in already refused an earlier job in this run/i;
const ACCOUNT_WALL = /only (from )?(a )?signed-?in|takes applications (only )?(from it )?only signed in|account already exists|already has an account|sign in to ADP|sign-in only|single sign-on|sign in with (google|linkedin|apple|microsoft)|create (an )?account (is )?required|requires an account|password (was )?refused|wrong password|could not get past the sign/i;
const PRESSED_NOTE = /submit was pressed|pressed submit|after the press|may (already )?be with the employer|sent and unconfirmed/i;

/** The class of one parked posting: { cls, why }. Pure. */
export function blockClass(row) {
  const r = row ?? {};
  const reason = String(r.help_reason ?? "");
  const note = String(r.last_error ?? "");
  if (r.applied_at || r.confirm_state || r.confirmed_at || r.submitted_at || r.send_hold || ["unconfirmed", "interrupted", "submitting"].includes(reason)) return { cls: "pressed", why: "Submit was or may have been pressed, or the send is held" };
  if (PRESSED_NOTE.test(note)) return { cls: "pressed", why: "the note says Submit was pressed" };
  if (reason === "captcha") {
    const h = holdClass(r);
    if (h?.cls === "rendered") return { cls: "a", why: "a challenge rendered on this posting" };
    if (h?.cls === "setting") return { cls: "a", why: "handed over unopened by the owner's setting (HANDOFF_SYSTEMS: its Submit meets a challenge)" };
    if (h?.cls === "pressed") return { cls: "pressed", why: h.why };
    if (h?.cls === "not a check") return { cls: "d", why: "a rate limit or the portal's 'try again later', not a challenge" };
    if (h?.cls === "rule") return { cls: "b", why: "set out unopened by a rule, no evidence of its own" };
    return { cls: "b", why: h?.cls === "false" ? "called a human check with nothing rendered" : "a human check note this program does not recognise" };
  }
  if (reason === "apply_yourself") return { cls: "a", why: "a job board that takes the application only on its own site" };
  if (reason === "login") {
    if (SESSION.test(note)) return { cls: "c", why: "an expired session, or never tried after an earlier sign-in failed in the run" };
    // A saved sign-in the portal refused: invalid, not expired. Never tried again from here (a portal locks an
    // account after a few refusals): the person's password, or the portal's own reset (fc paths), first.
    if (CREDENTIAL.test(note)) return { cls: "c", why: "a saved sign-in the portal refused (invalid): the person's or the portal's reset first", retry: false };
    if (/human check|captcha/i.test(note) && !/rendered|picture|checkbox|challenge frame/i.test(note)) return { cls: "b", why: "a sign-in stopped by a check's script with nothing rendered" };
    if (TRANSIENT.test(note)) return { cls: "d", why: "the sign-in page timed out or closed" };
    return { cls: "a", why: ACCOUNT_WALL.test(note) ? "a sign-in or account only the person holds" : "a sign-in wall" };
  }
  if (reason === "error" || reason === "no_form") {
    if (SESSION.test(note)) return { cls: "c", why: "the portal's session ended" };
    if (UNSHOWN.test(note)) return { cls: "b", why: "a step refused with no challenge shown (an invisible check's field at most)" };
    if (TRANSIENT.test(note)) return { cls: "d", why: "a timeout, a closed or blank page, a failed navigation or a busy server" };
    if (reason === "no_form" && ACCOUNT_WALL.test(note)) return { cls: "a", why: "the form is behind a sign-in only the person holds" };
    if (NAVIGATION.test(note)) return { cls: "d", why: "the way from the posting to its form was not found (navigation)" };
    return { cls: "other", why: reason === "no_form" ? "no form found, cause not named" : "an error this program does not classify" };
  }
  if (reason === "incomplete" || reason === "private_detail" || reason === "assessment" || reason === "email_verification") return { cls: "person", why: "the person's answer, code or test" };
  return { cls: "other", why: reason ? `help_reason ${reason}` : "no reason on record" };
}

/** Whether a class is offered again automatically. */
export const retried = (cls) => cls === "b" || cls === "c" || cls === "d";

/**
 * The parked postings to offer again now: (b), (c) or (d), below three
 * attempts, parked at least RETRY_AFTER_MS ago, and passed by the send
 * guards (submitgate.mjs sentPerhaps / mayOfferAgain, handed in). Pure.
 */
export function recoverableOffers(rows, { now = Date.now(), sentPerhaps = () => false, mayOfferAgain = () => true, after = RETRY_AFTER_MS } = {}) {
  const out = [];
  for (const r of rows ?? []) {
    if (!r || r.status !== "needs_help") continue;
    const c = blockClass(r);
    if (!retried(c.cls) || c.retry === false) continue;
    if ((Number(r.attempts) || 0) >= MAX_ATTEMPTS) continue;
    const at = Date.parse(r.updated_at ?? "");
    if (!Number.isFinite(at) || now - at < after) continue;
    if (sentPerhaps(r) || !mayOfferAgain(r)) continue;
    out.push({ id: r.id, cls: c.cls, ats: String(r.ats ?? "none").toLowerCase() });
  }
  return out;
}

/**
 * asr/un (owner, 3 Dec): every block by whose it is.
 *   "i"   a genuine external restriction: a challenge or account wall rendered on that employer's own page, a job
 *         board that takes applications only on its own site;
 *   "ii"  ApplyNow's own configuration: a system handed over by name (HANDOFF_SYSTEMS / HOLD_SYSTEMS), the own-site hold;
 *   "iii" an incomplete integration: a form, navigation or session this program did not get through (b's technical
 *         cousins c and d, and "other");
 *   "iv"  an overly conservative classification: called a check with nothing rendered, set out by a rule with no
 *         evidence of its own (class b).
 * "person" and "pressed" are neither: a question only the person answers, and a Submit that was or may have been
 * pressed (never resent). Pure.
 */
export function ownerClass(row) {
  const c = blockClass(row);
  if (c.cls === "person" || c.cls === "pressed") return { cls: c.cls, why: c.why };
  // ADP's own sign-in or registration, which this program does not do yet: the person's own account on the
  // employer's ADP site, an integration to build (pageshape.mjs ADP_SIGNIN_NOTE), not a restriction rendered against it.
  if (c.cls === "a" && /this program does not sign in to ADP for you/.test(String(row?.last_error ?? ""))) return { cls: "iii", why: "ADP's own sign-in or registration, not built yet (the person's own account)" };
  if (c.cls === "a") return /owner's setting|HANDOFF_SYSTEMS/.test(c.why) ? { cls: "ii", why: c.why } : { cls: "i", why: c.why };
  if (c.cls === "b") return { cls: "iv", why: c.why };
  return { cls: "iii", why: c.why };
}

/** Counts by owner class, and by system within each. Pure. */
export function ownerAudit(rows) {
  const by = { i: 0, ii: 0, iii: 0, iv: 0, person: 0, pressed: 0 };
  const bySystem = {};
  for (const r of rows ?? []) {
    const k = ownerClass(r).cls;
    by[k]++;
    const s = String(r.ats ?? "none").toLowerCase();
    (bySystem[k] ??= {})[s] = (bySystem[k][s] ?? 0) + 1;
  }
  return { by, bySystem };
}

/** The families of an unclassified block's note, fixed words only (logs are public: never the note itself). */
const OTHER_FAMILIES = [
  ["no submit button", /no submit button|submit button (was )?not found|nothing to press/i],
  ["upload refused", /upload|resume (box|field)|file (was )?(refused|rejected)/i],
  ["required field the page kept empty", /required|missing entry|left empty|not kept/i],
  ["did not move past a step", /did not (move|go) past|stayed on|still on the/i],
  ["refused by the form", /refused|rejected|invalid|error message|the page said/i],
  ["place or address picker", /picker|start typing|location (box|field)|address (box|field)/i],
  ["closed or expired posting", /no longer (accepting|available)|closed|expired|has been filled/i],
  ["outbound protection", /leave the employer|another site|outbound/i],
  ["a step this program does not know", /unknown step|did not recogni[sz]e|unrecogni[sz]ed/i],
];
export function otherFamily(row) {
  const note = String(row?.last_error ?? "");
  for (const [name, re] of OTHER_FAMILIES) if (re.test(note)) return name;
  return note ? "unrecognised wording" : "no note";
}

const OPEN = new Set(["queued", "new", "review", "applying"]);

/** The employer a hosted hiring-system address names (its board's slug), flattened as employerKey; null if none. */
export function boardSlug(url) {
  let u;
  try { u = new URL(String(url ?? "")); } catch { return null; }
  const h = u.hostname.toLowerCase(), seg = u.pathname.split("/").filter(Boolean);
  const sub = h.match(/^([a-z0-9-]+)\.(bamboohr\.com|applytojob\.com|breezy\.hr|recruitee\.com|workable\.com|teamtailor\.com|pinpointhq\.com)$/);
  if (sub && !/^(www|app|apply|jobs|careers)$/.test(sub[1])) return employerKey(sub[1].replace(/-/g, " "));
  if (/^(jobs\.ashbyhq\.com|boards\.greenhouse\.io|job-boards\.greenhouse\.io|jobs\.lever\.co|jobs\.smartrecruiters\.com|apply\.workable\.com|jobs\.jobvite\.com)$/.test(h) && seg[0]) return employerKey(decodeURIComponent(seg[0]).replace(/[-_]+/g, " "));
  return null;
}

/** The employer as either name or board slug says, spaces dropped ("Acme Robotics" and "acmerobotics" agree). */
const employerForms = (j) => [employerKey(j?.company), boardSlug(j?.url)].filter(Boolean).map((x) => x.replace(/\s+/g, ""));

/**
 * A wider same-vacancy key, used only where the exact key finds nothing: the same role at the same employer (by
 * name or by its board's slug), and the place either the same or unsaid / "remote" on one side. Taken only when
 * exactly one such posting is open (two or more could be different vacancies: none taken). Pure.
 */
function looseMatch(b, all) {
  const role = roleKey(b?.title);
  if (!role || role.split(" ").length < 2) return null;
  const emp = new Set(employerForms(b));
  if (!emp.size) return null;
  const vague = (p) => !p || /^(remote|anywhere|united states|us|usa|multiple locations?|various|hybrid)\|?$/.test(p);
  const pb = placeKey(b?.location);
  const cand = (all ?? []).filter((j) => j.id !== b.id && roleKey(j.title) === role && employerForms(j).some((e) => emp.has(e)) && (placeKey(j.location) === pb || vague(placeKey(j.location)) || vague(pb)));
  return cand;
}
/**
 * For each (a) posting, the same vacancy under another address of the
 * person's own record that is not blocked: { routed: [{ id, to, toStatus }],
 * handoff: [id] }. A sent one of the same vacancy ends it (never a second
 * application). all: every posting of the person ({ id, title, company,
 * location, status, ats, url }). Pure.
 */
export function alternativesFor(blocked, all) {
  const byKey = new Map();
  for (const j of all ?? []) {
    const k = jobKey(j);
    if (!k) continue;
    (byKey.get(k) ?? byKey.set(k, []).get(k)).push(j);
  }
  const routed = [], handoff = [], done = [];
  for (const b of blocked ?? []) {
    const k = jobKey(b);
    let same = (k ? byKey.get(k) ?? [] : []).filter((j) => j.id !== b.id);
    // asr/un: the exact key found nothing: the same role and employer (name or board slug), one side's place unsaid
    // or remote, taken only when unambiguous (a sent one of them still ends it).
    if (!same.length) {
      const loose = looseMatch(b, all) ?? [];
      const sent = loose.filter((j) => ["applied", "interview", "offer", "rejected"].includes(String(j.status)));
      const open = loose.filter((j) => OPEN.has(String(j.status)));
      same = sent.length ? sent : open.length === 1 ? open : [];
    }
    if (same.some((j) => ["applied", "interview", "offer", "rejected"].includes(String(j.status)))) { done.push(b.id); continue; }
    const alt = same.find((j) => OPEN.has(String(j.status)) && (String(j.ats ?? "") !== String(b.ats ?? "") || String(j.url ?? "") !== String(b.url ?? "")));
    if (alt) routed.push({ id: b.id, to: alt.id, toStatus: alt.status });
    else handoff.push(b.id);
  }
  return { routed, handoff, done };
}

/** Counts per class and per hiring system, the recoverable now, and the (a) routes. Pure. */
export function blockAudit(rows, { all = [], now = Date.now(), sentPerhaps, mayOfferAgain } = {}) {
  const byClass = Object.fromEntries(CLASSES.map((c) => [c, 0]));
  const bySystem = {};
  const genuine = [];
  for (const r of rows ?? []) {
    const c = blockClass(r).cls;
    byClass[c]++;
    const s = String(r.ats ?? "none").toLowerCase();
    (bySystem[s] ??= {})[c] = (bySystem[s][c] ?? 0) + 1;
    if (c === "a") genuine.push(r);
  }
  const offers = recoverableOffers(rows, { now, sentPerhaps, mayOfferAgain });
  const recoverableNow = { b: 0, c: 0, d: 0 };
  for (const o of offers) recoverableNow[o.cls]++;
  const waitingOrSpent = { b: 0, c: 0, d: 0 };
  for (const c of ["b", "c", "d"]) waitingOrSpent[c] = byClass[c] - recoverableNow[c];
  const routes = alternativesFor(genuine, all);
  return { rows: (rows ?? []).length, byClass, bySystem, recoverableNow, waitingOrSpent, genuine: { total: genuine.length, sameVacancyElsewhere: routes.routed.length, alreadySentElsewhere: routes.done.length, handoff: routes.handoff.length } };
}

/** One line for the log: counts only. */
export function auditLine(a) {
  return `blocked applications: ${a.rows} parked; by class ${JSON.stringify(a.byClass)}; offered again now (b, c, d below ${MAX_ATTEMPTS} attempts, parked ${RETRY_AFTER_MS / 3_600_000} h or more) ${JSON.stringify(a.recoverableNow)}; not offered now (parked under 12 h, at 3 attempts, or a sign-in the portal refused) ${JSON.stringify(a.waitingOrSpent)}; genuine (a) ${a.genuine.total}: the same vacancy open under another address ${a.genuine.sameVacancyElsewhere}, already sent there ${a.genuine.alreadySentElsewhere}, the person's hand-off ${a.genuine.handoff}`;
}

/**
 * The automatic offer inside a round (apply.mjs, one call): reads the parked
 * postings of the classes concerned, offers the recoverable ones again with
 * their attempts kept, and says how many. db(path, init) is the applier's.
 * Never in a rehearsal (dryRun). Returns the count offered.
 */
export async function requeueRecoverable(db, { dryRun = false, sentPerhaps, mayOfferAgain, submitColumn = true, log = console.log, used = () => {} } = {}) {
  if (dryRun) return 0;
  const before = new Date(Date.now() - RETRY_AFTER_MS).toISOString();
  // send_hold (migration 20261129171000) where the database has it; without it the database's own press guard stands.
  const read = (hold) => db(
    `jobs?status=eq.needs_help&help_reason=in.(captcha,login,error,no_form)&attempts=lt.${MAX_ATTEMPTS}` +
      `&applied_at=is.null&confirm_state=is.null&confirmed_at=is.null${hold ? "&send_hold=is.null" : ""}${submitColumn ? "&submitted_at=is.null" : ""}` +
      `&updated_at=lt.${encodeURIComponent(before)}` +
      `&select=id,ats,status,help_reason,last_error,attempts,updated_at,applied_at,confirm_state,confirmed_at${hold ? ",send_hold" : ""}${submitColumn ? ",submitted_at" : ""}&order=score.desc.nullslast&limit=300`,
  );
  let hold = true;
  const rows = (await read(true).catch(() => { hold = false; return read(false); }).catch(() => null)) ?? [];
  const offers = recoverableOffers(rows, { sentPerhaps, mayOfferAgain });
  const by = {};
  let back = 0;
  for (const o of offers) {
    const row = rows.find((r) => r.id === o.id);
    // Every condition of the read, again on the write: a hold or a send recorded since is never sent back.
    const ok = await db(`jobs?id=eq.${o.id}&status=eq.needs_help&help_reason=eq.${encodeURIComponent(row.help_reason)}&attempts=lt.${MAX_ATTEMPTS}&applied_at=is.null&confirm_state=is.null&confirmed_at=is.null${hold ? "&send_hold=is.null" : ""}${submitColumn ? "&submitted_at=is.null" : ""}`, {
      method: "PATCH",
      headers: { Prefer: "return=representation" },
      body: JSON.stringify({ status: "queued", help_reason: null, updated_at: new Date().toISOString() }),
    }).then((got) => Array.isArray(got) && got.length > 0).catch(() => false);
    if (ok) { back++; const k = `${o.cls}/${o.ats}`; by[k] = (by[k] ?? 0) + 1; }
  }
  if (back) { log(`offered again automatically, a block that was not the employer's requirement (b ordinary failure filed as a check, c session, d technical), attempts kept: ${back} ${JSON.stringify(by)}`); used("blocked posting offered again: not a genuine requirement (blockclass.mjs)", back); }
  return back;
}

async function main() {
  const { signInBody } = await import("./enginecreds.mjs");
  const { allRows } = await import("./pages.mjs");
  const { sentPerhaps, mayOfferAgain } = await import("./submitgate.mjs");
  const SUPABASE_URL = process.env.SUPABASE_URL, ANON_KEY = process.env.SUPABASE_ANON_KEY;
  const ACT_AS = process.env.AP_ACT_AS ? { "x-act-as": process.env.AP_ACT_AS } : {};
  const sign = await fetch(`${SUPABASE_URL}/auth/v1/token?grant_type=password`, { method: "POST", headers: { apikey: ANON_KEY, ...ACT_AS, "Content-Type": "application/json" }, body: signInBody() });
  if (!sign.ok) { console.log(`blocked applications: not signed in (${sign.status}); nothing read`); return; }
  const headers = { apikey: ANON_KEY, ...ACT_AS, Authorization: `Bearer ${(await sign.json()).access_token}` };
  const db = async (path) => { const r = await fetch(`${SUPABASE_URL}/rest/v1/${path}`, { headers }); if (!r.ok) throw new Error(`read ${r.status}`); return r.json(); };
  const parked = await allRows(db, "jobs?status=eq.needs_help&select=id,ats,status,help_reason,last_error,attempts,updated_at,applied_at,confirm_state,confirmed_at,send_hold,submitted_at,title,company,location,url&order=id.asc");
  const all = await allRows(db, "jobs?status=in.(queued,new,review,applying,applied,interview,offer,rejected)&select=id,ats,status,title,company,location,url&order=id.asc");
  const a = blockAudit(parked, { all, sentPerhaps, mayOfferAgain });
  console.log(auditLine(a));
  console.log(`blocked applications by hiring system and class: ${JSON.stringify(a.bySystem)}`);
  const o = ownerAudit(parked);
  console.log(`blocked applications by whose they are (i external restriction rendered on the employer's page, ii ApplyNow's own setting, iii incomplete integration, iv overly conservative): ${JSON.stringify(o.by)}; by system ${JSON.stringify(o.bySystem)}`);
  const fam = {};
  for (const r of parked) if (blockClass(r).cls === "other") { const k = `${String(r.help_reason ?? "none")}/${String(r.ats ?? "none").toLowerCase()}/${otherFamily(r)}`; fam[k] = (fam[k] ?? 0) + 1; }
  console.log(`blocked applications not classified ("other"), by reason, system and the note's family (fixed words): ${JSON.stringify(fam)}`);
}

if (process.argv[1]?.endsWith("blockclass.mjs")) {
  await main().catch((e) => { console.log(`blocked applications: not read (${String(e?.message ?? e).slice(0, 60)})`); });
}
