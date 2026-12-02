/**
 * secaudit.mjs: three read-only security checks against the database, for
 * the coordinator to run from main (secaudit.yml). Counts and masks only:
 * a person is person-xxxxx, an employer or a recipient's domain is
 * employer-xxxxx (quiet.mjs aliasFor), never an address, a name, a password
 * or a message's words.
 *
 *   node secaudit.mjs portal
 *     The owner's panel password in portal accounts (hotfix 970c0e5): every
 *     person's saved portal accounts (site_accounts) are opened in this
 *     process (SEAL_KEY / SEAL_KEY_PREVIOUS) and compared with the owner's
 *     panel password (APPLYPILOT_PASSWORD) by HMAC under a key made for this
 *     run, in constant time. Nothing opened is printed or kept. Counted per
 *     person: accounts, accounts holding the panel password (created inside
 *     the window members' rounds could do it, after it, before it), plain
 *     (unsealed) and unopenable ones. Run it BEFORE the owner changes the
 *     panel password: afterwards nothing matches.
 *
 *   node --experimental-strip-types secaudit.mjs outreach
 *     Every follow-up note the outreach endpoint recorded as sent, judged
 *     again by today's rules (src/lib/outreachgate.ts authorizeOutreach)
 *     against the sender's own records: the application is that person's and
 *     was sent, the address is on the site it was found on and that site is
 *     the employer's, at most one note per application, the text carries only
 *     the person's own address and links. The attachment was never stored:
 *     its check is reported as not checkable, never as passed.
 *
 *   node secaudit.mjs provenance
 *     Confirmations and outcomes on record whose source is not shown to be
 *     the mailbox or the engine (deep scan C2/C3; before migration
 *     20261209100000 a member's own session could write them). The database
 *     never recorded who wrote a row, so these are the signs a row was not
 *     the mailbox's: a message id not in Gmail's shape, no sender, the
 *     person's own address as sender, no time, a receipt older than the
 *     application it confirms; an application confirmed or moved to an
 *     outcome with no mail on file saying so; one sent by the engine with no
 *     record of the press. Counts per person-xxxxx only; nothing is changed
 *     or deleted.
 *
 *   node secaudit.mjs booking
 *     Whether migration 20261208120000_booking_transitions is live, without
 *     writing: (1) a change of a row's person, refused whatever is live (the
 *     guard, or row-level security); only the guard's own refusal lets step 2
 *     run; (2) requested -> confirming with no time chosen, refused by the
 *     old guard too ("not one of the times"), and by the new one first with
 *     "one step at a time". Needs one booking request in state requested;
 *     with none, it says so and proves nothing.
 *
 * Signs in through enginecreds.mjs (the engine login where provisioned, the
 * owner's otherwise) and reads each person by x-act-as, as a round does.
 */
import crypto from "node:crypto";
import { actAsFor, hasLogin, loginKind, signInBody } from "./enginecreds.mjs";
import { aliasFor, secret } from "./quiet.mjs";
import { isSealed, openOrNull, sealKeys } from "./sealed.mjs";
import { prodFence } from "./signinretry.mjs";
import { allRows } from "./pages.mjs";

/** Members' rounds could put the owner's panel password in a member's portal account from cdfc462 (members' rounds) until 970c0e5. */
export const PORTAL_WINDOW = { from: "2026-11-27T02:41:56Z", to: "2026-12-01T22:48:03Z" };

/** A person, masked: person-xxxxx (the same alias key as employers). */
export const personAlias = (id) => aliasFor(`person ${id}`).replace(/^employer-/, "person-");
/** A recipient's domain, masked. */
export const domainAlias = (addr) => aliasFor(String(addr ?? "").split("@").pop() ?? "");

/** Equal in constant time, by HMAC under a key made for this run; false for anything empty. */
export function sameSecret(a, b, key) {
  if (!a || !b) return false;
  const h = (v) => crypto.createHmac("sha256", key).update(String(v)).digest();
  return crypto.timingSafeEqual(h(a), h(b));
}

/** Which side of the window a time falls on: "before", "inside", "after", or "unknown". */
export function windowOf(at, w = PORTAL_WINDOW) {
  const t = Date.parse(String(at ?? ""));
  if (!Number.isFinite(t)) return "unknown";
  return t < Date.parse(w.from) ? "before" : t <= Date.parse(w.to) ? "inside" : "after";
}

/**
 * One person's portal accounts counted against the panel password. Pure but for opening
 * (open(value) -> plain or null). Never returns a password.
 */
export async function countPortal(rows, panelPassword, open, key = crypto.randomBytes(32)) {
  const out = { accounts: 0, plain: 0, unopenable: 0, panelPassword: { before: 0, inside: 0, after: 0, unknown: 0 }, hosts: [] };
  for (const r of rows ?? []) {
    out.accounts++;
    if (!r?.password) continue;
    if (!isSealed(r.password)) out.plain++;
    const plain = isSealed(r.password) ? await open(r.password) : r.password;
    if (plain == null) { out.unopenable++; continue; }
    secret(plain);
    if (sameSecret(plain, panelPassword, key)) {
      out.panelPassword[windowOf(r.created_at)]++;
      out.hosts.push(aliasFor(r.host));
    }
  }
  return out;
}

// The reasons authorizeOutreach gives, in this program's words (a public log prints only these).
const WHY = [
  [/no application of this person's/, "no application of this person's is named"],
  [/names no employer/, "the application names no employer"],
  [/was not sent/, "the application was not sent"],
  [/already sent/, "a note for this application was already sent"],
  [/not an address/, "not an address"],
  [/no page of the employer's/, "no page of the employer's is named for the address"],
  [/send is not confirmed/, "the application's send is not confirmed"],
  [/not on the site it was found on/, "the address is not on the site it was found on"],
  [/not on a site known/, "the address is not on a site known to be this employer's"],
  [/copied address/, "the copied address is not the employer's"],
  [/note's length/, "the note is not of a note's length"],
  [/address that is not the person's/, "the note carries an address that is not the person's"],
  [/link that is not the person's/, "the note carries a link that is not the person's"],
];
export const whyWords = (why) => WHY.find(([re]) => re.test(String(why ?? "")))?.[1] ?? "another reason";

/**
 * One sent note judged by today's rules. `gate` is outreachgate.ts's authorizeOutreach; `job` is
 * the sender's own application (null when it is not theirs or is gone); `earlier` says a note for
 * the same application was sent before this one. The attachment is assumed a PDF of a resume's
 * size here (it was never stored): the line says so.
 */
export function judgeNote(gate, note, { job, earlier, knownSites, ownAddresses, ownLinks }) {
  const [to, cc] = String(note.to_addr ?? "").split(",").map((s) => s.trim()).filter(Boolean);
  const verdict = gate({
    job: job ?? null,
    to: to ?? "",
    cc: cc ?? null,
    foundOn: note.found_on ?? null,
    body: String(note.body ?? ""),
    fileHead: "%PDF-1.7",
    fileBytes: 50_000,
    knownSites,
    ownAddresses,
    ownLinks,
    alreadyForJob: Boolean(earlier),
  });
  return { ok: verdict.ok, why: verdict.ok ? "" : whyWords(verdict.why), applied: job?.status === "applied", theirs: Boolean(job) };
}

const RECEIPT = (m) => m.direction === "in" && m.job_id && (m.category === "confirmation" || m.kind === "acknowledgement");
const OUTCOME_MAIL = { interview: ["interview", "offer"], offer: ["offer"], rejected: ["rejection"] };
/** Gmail's own message ids: 16 (rarely more) hexadecimal characters. */
export const GMAIL_ID = /^[0-9a-f]{16,24}$/i;

/**
 * One person's confirmations and outcomes, signs of an untrusted source counted. Pure.
 * mail: their emails rows; jobs: their jobs rows; own: their own addresses (lower case).
 */
export function provenanceOf(mail, jobs, own = []) {
  const out = { receipts: 0, notGmailId: 0, noSender: 0, ownSender: 0, noTime: 0, olderThanApplication: 0, confirmedNoReceipt: 0, outcomeNoMail: 0, sentNoPress: 0, flaggedReceipts: 0 };
  const byJob = new Map(jobs.map((j) => [j.id, j]));
  const mailOf = new Map();
  for (const m of mail) if (m.job_id) (mailOf.get(m.job_id) ?? mailOf.set(m.job_id, []).get(m.job_id)).push(m);
  const mine = new Set(own.map((a) => String(a ?? "").toLowerCase()).filter(Boolean));
  for (const m of mail) {
    if (!RECEIPT(m)) continue;
    out.receipts++;
    const from = String(m.from_addr ?? "").toLowerCase();
    const addr = (from.match(/[a-z0-9._%+-]+@[a-z0-9.-]+/) ?? [""])[0];
    const j = byJob.get(m.job_id);
    const sentAt = Date.parse(j?.submitted_at ?? j?.applied_at ?? "");
    const at = Date.parse(m.received_at ?? "");
    const signs = [
      !GMAIL_ID.test(String(m.message_id ?? "")) && "notGmailId",
      !addr && "noSender",
      addr && mine.has(addr) && "ownSender",
      !Number.isFinite(at) && "noTime",
      Number.isFinite(at) && Number.isFinite(sentAt) && at < sentAt - 10 * 60_000 && "olderThanApplication",
    ].filter(Boolean);
    for (const k of signs) out[k]++;
    if (signs.length) out.flaggedReceipts++;
  }
  for (const j of jobs) {
    const theirs = mailOf.get(j.id) ?? [];
    if (j.confirm_state === "confirmed" && !theirs.some(RECEIPT)) out.confirmedNoReceipt++;
    const want = OUTCOME_MAIL[j.status];
    if (want && !theirs.some((m) => m.direction === "in" && want.includes(m.category))) out.outcomeNoMail++;
    if (["applied", "interview", "offer", "rejected"].includes(j.status) && !j.apply_mode && !j.submitted_at && Date.parse(j.applied_at ?? "") >= Date.parse("2026-11-29T00:00:00Z")) out.sentNoPress++;
  }
  return out;
}

/**
 * The three largest provenance signs, each broken down by what the code can
 * tell apart (ren/sys; counts only, reads only; nothing here is a verdict):
 *
 *   olderThanApplication  by who sent the application (jobs.apply_mode: the
 *     engine, by_hand, found_applied, assisted) and by how much older the
 *     receipt is. A receipt is put with a posting by employer and role
 *     (emailsync), with no comparison of times, and the database marks the
 *     posting confirmed whatever the order (sync_job_from_email). By code,
 *     found_applied and by_hand are expected here: "applied" is written when
 *     the engine found the earlier application, or when the person said "I
 *     applied", both after the employer's receipt. For an engine send the
 *     receipt belongs to an earlier application to the same employer and
 *     role (a posting put up again, or one the person made themselves).
 *   confirmedNoReceipt    by who sent it, and whether any other mail is
 *     filed with the posting. by_hand with none: a job board's own receipt
 *     recorded as an application (alerts.server.ts writes confirmed with no
 *     mail row of the posting's). With other mail: a receipt later filed
 *     again under another kind (a change of kind does not take the
 *     confirmation back; only a move to another posting does). With none,
 *     the engine's: the receipt's row is gone (retention) or was never the
 *     mailbox's.
 *   sentNoPress           by the day it was sent and whether a receipt
 *     confirmed it. The press record (jobs.submitted_at) began with
 *     migration 20261129090000 and is written only where the database has
 *     the column; the sign counts from 29 Nov 00:00 UTC, so sends of the
 *     hours before the column was live carry none. A confirmed one after
 *     that was made "applied" by its receipt (a posting parked unconfirmed).
 * Pure.
 */
export function provenanceBreakdown(mail, jobs) {
  const who = (j) => (j?.apply_mode ? String(j.apply_mode) : "engine");
  const bump = (o, k) => { o[k] = (o[k] ?? 0) + 1; };
  const out = { olderThanApplication: { bySender: {}, byGap: {}, againstPressRecord: 0, againstAppliedOnly: 0 }, confirmedNoReceipt: { bySender: {}, otherMailFiled: 0, noMailFiled: 0, withOutcome: 0 }, sentNoPress: { byDay: {}, confirmed: 0, notConfirmed: 0, byStatus: {} } };
  const byJob = new Map(jobs.map((j) => [j.id, j]));
  const mailOf = new Map();
  for (const m of mail) if (m.job_id) (mailOf.get(m.job_id) ?? mailOf.set(m.job_id, []).get(m.job_id)).push(m);
  for (const m of mail) {
    if (!RECEIPT(m)) continue;
    const j = byJob.get(m.job_id);
    const sentAt = Date.parse(j?.submitted_at ?? j?.applied_at ?? "");
    const at = Date.parse(m.received_at ?? "");
    if (!(Number.isFinite(at) && Number.isFinite(sentAt) && at < sentAt - 10 * 60_000)) continue;
    const o = out.olderThanApplication;
    bump(o.bySender, who(j));
    const days = (sentAt - at) / 86_400_000;
    bump(o.byGap, days < 1 ? "under a day" : days <= 7 ? "1 to 7 days" : "over 7 days");
    if (j?.submitted_at) o.againstPressRecord++; else o.againstAppliedOnly++;
  }
  for (const j of jobs) {
    const theirs = mailOf.get(j.id) ?? [];
    if (j.confirm_state === "confirmed" && !theirs.some(RECEIPT)) {
      const o = out.confirmedNoReceipt;
      bump(o.bySender, who(j));
      if (theirs.length) o.otherMailFiled++; else o.noMailFiled++;
      if (["interview", "offer", "rejected"].includes(j.status)) o.withOutcome++;
    }
    if (["applied", "interview", "offer", "rejected"].includes(j.status) && !j.apply_mode && !j.submitted_at && Date.parse(j.applied_at ?? "") >= Date.parse("2026-11-29T00:00:00Z")) {
      const o = out.sentNoPress;
      bump(o.byDay, String(j.applied_at).slice(0, 10));
      bump(o.byStatus, j.status);
      if (j.confirm_state === "confirmed") o.confirmed++; else o.notConfirmed++;
    }
  }
  return out;
}

/** Two breakdowns added, count by count. Pure. */
export function addBreakdown(a, b) {
  const out = structuredClone(a ?? {});
  const walk = (into, from) => { for (const [k, v] of Object.entries(from ?? {})) { if (v && typeof v === "object") walk((into[k] ??= {}), v); else into[k] = (into[k] ?? 0) + v; } };
  walk(out, b);
  return out;
}

/** The booking probe's two answers read. Pure. */
export function bookingVerdict(step1, step2) {
  const said = (r) => `${r?.code ?? ""} ${r?.message ?? ""}`;
  if (!step1) return "no booking request in state requested: nothing to try, nothing proven (too few to tell)";
  if (step1.status < 400) return "STOP: a change of person was accepted; the guard is not live at all (report this at once)";
  if (!/BK001/.test(said(step1)) || !/keeps its person/.test(said(step1))) return "the booking guard is not live (row-level security refused the change of person); step 2 not tried";
  if (!step2) return "the booking guard is live; step 2 not tried";
  if (step2.status < 400) return "STOP: requested -> confirming was accepted (report this at once)";
  if (/BK001/.test(said(step2)) && /one step at a time/.test(said(step2))) return "migration 20261208120000 is live: requested -> confirming refused as not a step (BK001)";
  if (/BK001/.test(said(step2))) return "the older guard is live, migration 20261208120000 is not: refused for another reason (BK001)";
  return `refused, not by the guard (${step2.status})`;
}

// ---------------------------------------------------------------------------
async function main(what) {
  const base = String(process.env.SUPABASE_URL ?? "").replace(/\/+$/, "");
  const anon = process.env.SUPABASE_ANON_KEY;
  if (!base || !anon) { console.error("secaudit: SUPABASE_URL and SUPABASE_ANON_KEY are needed"); process.exit(1); }
  // A branch run never signs in to production (signinretry.mjs), and nothing is asked without a login.
  const fenced = prodFence(base);
  if (fenced) { console.error(`secaudit: ${fenced}`); process.exit(1); }
  if (!hasLogin()) { console.error("secaudit: no sign-in configured (main only)"); process.exit(1); }
  const sign = await fetch(`${base}/auth/v1/token?grant_type=password`, { method: "POST", headers: { apikey: anon, "Content-Type": "application/json" }, body: signInBody() });
  if (!sign.ok) { console.error(`secaudit: sign-in refused (${sign.status})`); process.exit(1); }
  const s = await sign.json();
  secret(s.access_token, s.refresh_token);
  const engine = loginKind() === "engine";
  const ownerId = engine ? String(process.env.AP_OWNER_ID ?? "") : String(s.user?.id ?? "");
  const headers = { apikey: anon, Authorization: `Bearer ${s.access_token}` };
  const as = (id) => (actAsFor(id === ownerId ? null : id) ? { ...headers, "x-act-as": actAsFor(id === ownerId ? null : id) } : headers);
  const get = async (path, id) => {
    const r = await fetch(`${base}/rest/v1/${path}`, { headers: as(id) });
    if (!r.ok) return { error: r.status };
    return { rows: await r.json() };
  };
  const members = engine
    ? await fetch(`${base}/rest/v1/rpc/engine_members`, { method: "POST", headers: { ...headers, "Content-Type": "application/json" }, body: "{}" }).then((r) => (r.ok ? r.json() : null))
    : (await get("members?status=eq.approved&select=user_id&order=created_at.asc&limit=1000", ownerId)).rows;
  if (!Array.isArray(members)) { console.error("secaudit: the list of members could not be read"); process.exit(1); }
  const people = [ownerId, ...members.map((m) => m.user_id).filter((id) => id && id !== ownerId)];
  if (!engine) {
    const all = (await get("members?select=status&limit=1000", ownerId)).rows ?? [];
    const notApproved = all.filter((m) => m.status !== "approved").length;
    console.log(`people read: ${people.length} (the owner and ${people.length - 1} approved member(s)); ${notApproved} member row(s) not approved, whose rows a round cannot read (not counted)`);
  } else {
    console.log(`people read: ${people.length} (the owner and ${people.length - 1} approved member(s)), on the engine login`);
  }

  if (what === "portal") {
    const panel = String(process.env.APPLYPILOT_PASSWORD ?? "");
    if (!panel) { console.error("secaudit: APPLYPILOT_PASSWORD (the owner's panel password) is needed to compare"); process.exit(1); }
    const keys = await sealKeys();
    const key = crypto.randomBytes(32);
    console.log(`portal: window ${PORTAL_WINDOW.from} .. ${PORTAL_WINDOW.to}; seal keys held ${keys.length}`);
    const total = { accounts: 0, plain: 0, unopenable: 0, unread: 0, owner: 0, members: { before: 0, inside: 0, after: 0, unknown: 0 }, membersAffected: 0 };
    for (const id of people) {
      const got = await get("site_accounts?select=host,password,created_at&order=created_at.asc", id);
      if (got.error) { total.unread++; console.log(`  ${personAlias(id)}: not read (${got.error})`); continue; }
      const c = await countPortal(got.rows, panel, (v) => openOrNull(v, "site_accounts.password", keys), key);
      const hits = Object.values(c.panelPassword).reduce((a, b) => a + b, 0);
      total.accounts += c.accounts; total.plain += c.plain; total.unopenable += c.unopenable;
      if (id === ownerId) total.owner += hits;
      else {
        for (const k of Object.keys(c.panelPassword)) total.members[k] += c.panelPassword[k];
        if (hits) total.membersAffected++;
      }
      console.log(`  ${id === ownerId ? "owner" : personAlias(id)}: accounts ${c.accounts}, holding the panel password ${hits} ${JSON.stringify(c.panelPassword)}, plain ${c.plain}, unopenable ${c.unopenable}${hits ? `; at ${c.hosts.join(" ")}` : ""}`);
    }
    console.log(`portal: accounts ${total.accounts}; members' accounts holding the owner's panel password ${JSON.stringify(total.members)} across ${total.membersAffected} member(s); the owner's own accounts holding it ${total.owner}; plain ${total.plain}; unopenable ${total.unopenable}; people not read ${total.unread}`);
    return;
  }

  if (what === "outreach") {
    let gate;
    try {
      ({ authorizeOutreach: gate } = await import("./src/lib/outreachgate.ts"));
    } catch {
      console.error("secaudit: outreachgate.ts could not be loaded (run with Node 22 and --experimental-strip-types)");
      process.exit(1);
    }
    let n = 0;
    const flagged = [];
    const tally = {};
    for (const id of people) {
      const got = await get("outreach?state=eq.sent&select=id,job_id,company,to_addr,found_on,body,sent_at,created_at&order=sent_at.asc&limit=1000", id);
      if (got.error) { console.log(`  ${personAlias(id)}: not read (${got.error})`); continue; }
      if (!got.rows.length) continue;
      const profile = (await get("profile?select=*&limit=1", id)).rows?.[0] ?? {};
      const ownAddresses = [profile.email].filter((x) => typeof x === "string");
      const ownLinks = Object.entries(profile).filter(([k, v]) => typeof v === "string" && /linkedin|portfolio|website|github|url|link/i.test(k)).map(([, v]) => String(v));
      const seen = new Set();
      for (const note of got.rows) {
        n++;
        const job = note.job_id ? (await get(`jobs?id=eq.${encodeURIComponent(note.job_id)}&select=id,company,title,status,url,apply_url,submitted_at,confirmed_at,apply_mode`, id)).rows?.[0] ?? null : null;
        const named = String(job?.company ?? "");
        const sites = [];
        if (named) {
          for (const t of ["companies", "company_candidates"]) {
            const r = await get(`${t}?select=careers_url&name=ilike.${encodeURIComponent(named.replace(/[\\%_*]/g, (c) => `\\${c}`))}&limit=5`, id);
            for (const row of r.rows ?? []) sites.push(row.careers_url ?? null);
          }
        }
        const earlier = note.job_id ? seen.has(note.job_id) : false;
        if (note.job_id) seen.add(note.job_id);
        const j = judgeNote(gate, note, { job, earlier, knownSites: sites, ownAddresses, ownLinks });
        tally[j.ok ? "authorized" : j.why] = (tally[j.ok ? "authorized" : j.why] ?? 0) + 1;
        const at = String(note.sent_at ?? note.created_at ?? "").slice(0, 16);
        const line = `  #${n} ${personAlias(id)} ${at} to ${domainAlias(String(note.to_addr ?? "").split(",")[0])} (${job ? aliasFor(job.company) : "employer-none"}): application theirs ${j.theirs ? "yes" : "no"}, sent by them ${j.applied ? "yes" : "no"}; today's rules ${j.ok ? "authorize it" : `REFUSE it: ${j.why}`}; attachment not checkable (not stored)`;
        console.log(line);
        if (!j.ok) flagged.push(n);
      }
    }
    console.log(`outreach: notes recorded as sent ${n}; authorized by today's rules ${n - flagged.length}; not authorized ${flagged.length}${flagged.length ? ` (#${flagged.join(", #")})` : ""}; by reason ${JSON.stringify(tally)}`);
    console.log("outreach: a note's own address is checked against the person's profile address only (their mailbox address is the panel's to read), so an address refusal may be the person's own mailbox: such a note is to be read by the owner in the panel, not taken as proven wrong");
    return;
  }

  if (what === "provenance") {
    const total = {};
    let parts = {};
    // Every row, a thousand at a time (pages.mjs): the database answers a thousand at most whatever limit is asked,
    // and a list cut at a thousand reads as receipts that are not there (ren/sys).
    const every = async (path, id) => allRows(async (q) => { const r = await get(q, id); if (r.error) throw new Error(`DB ${r.error}`); return r.rows; }, path).catch(() => null);
    for (const id of people) {
      const mail = await every("emails?select=message_id,from_addr,received_at,category,kind,direction,job_id&direction=eq.in&job_id=not.is.null", id);
      const jobs = await every("jobs?select=id,status,confirm_state,applied_at,submitted_at,apply_mode&or=(confirm_state.eq.confirmed,status.in.(applied,interview,offer,rejected))", id);
      if (!Array.isArray(mail) || !Array.isArray(jobs)) { console.log(`  ${id === ownerId ? "owner" : personAlias(id)}: not read`); continue; }
      const profile = (await get("profile?select=email&limit=1", id)).rows?.[0] ?? {};
      const c = provenanceOf(mail, jobs, [profile.email]);
      for (const [k, v] of Object.entries(c)) total[k] = (total[k] ?? 0) + v;
      parts = addBreakdown(parts, provenanceBreakdown(mail, jobs));
      console.log(`  ${id === ownerId ? "owner" : personAlias(id)}: rows read ${mail.length} mail, ${jobs.length} applications; ${JSON.stringify(c)}`);
    }
    console.log(`provenance: ${JSON.stringify(total)}`);
    console.log(`provenance, receipts older than their application: ${JSON.stringify(parts.olderThanApplication ?? {})}`);
    console.log(`provenance, confirmed with no receipt on file: ${JSON.stringify(parts.confirmedNoReceipt ?? {})}`);
    console.log(`provenance, sent by the engine with no press record: ${JSON.stringify(parts.sentNoPress ?? {})}`);
    console.log("provenance: how to read the three: found_applied and by_hand receipts are older by design; a confirmation with other mail filed was a receipt filed again under another kind; a send with no press record on 29 or 30 Nov predates the press column (docs/SYSTEM-MAP.md, accounting)");
    console.log("provenance: signs, not proof: a receipt with a sign is for the owner to look at; nothing was changed or deleted");
    return;
  }

  if (what === "booking") {
    let step1 = null;
    let step2 = null;
    let row = null;
    let owner = null;
    for (const id of people) {
      const r = await get("booking_requests?state=eq.requested&select=id&limit=1", id);
      if (r.error === 404) { console.log("booking: no booking_requests table on this database"); return; }
      if (r.rows?.length) { row = r.rows[0]; owner = id; break; }
    }
    const patch = async (body) => {
      const r = await fetch(`${base}/rest/v1/booking_requests?id=eq.${encodeURIComponent(row.id)}&state=eq.requested`, { method: "PATCH", headers: { ...as(owner), "Content-Type": "application/json", Prefer: "return=minimal" }, body: JSON.stringify(body) });
      const j = await r.json().catch(() => ({}));
      return { status: r.status, code: j?.code ?? "", message: String(j?.message ?? "").slice(0, 200) };
    };
    if (row) {
      step1 = await patch({ user_id: "00000000-0000-4000-8000-0000000000ff" });
      if (step1.status >= 400 && /BK001/.test(step1.code) && /keeps its person/.test(step1.message)) step2 = await patch({ state: "confirming", slot_start: null });
    }
    console.log(`booking: step 1 ${step1 ? `${step1.status} ${step1.code}` : "not tried"}; step 2 ${step2 ? `${step2.status} ${step2.code}` : "not tried"}`);
    console.log(`booking: ${bookingVerdict(step1, step2)}`);
    return;
  }
  console.error("secaudit: say portal, outreach, provenance or booking");
  process.exit(2);
}

if (process.argv[1] && import.meta.url === new URL(`file://${process.argv[1]}`).href) {
  main(process.argv[2]).catch(() => { console.error("secaudit: stopped on an error (nothing written)"); process.exit(1); });
}
