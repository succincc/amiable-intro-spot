// Before the immediate notices are switched on: are the ones production has
// RECORDED (urgent_notices, mode 'recorded' while public.urgent_notices_live()
// answers false) right, and each said once? And what would the first live
// reading send?
//
//   node forusers.mjs noticecheck.mjs        (NOTICECHECK_DAYS, default 14)
//
// Per person, from their own rows:
//   rows          by kind, by mode, by state
//   once          rows for one message (the database allows one: must be 0);
//                 conversations and applications with more than one notice,
//                 and with more than one that is or would be told (must be 0
//                 for the second: a newer word overtakes an older one)
//   wrong         each notice's message read again by fixed rules, the
//                 engine's own (urgent.ts, classify.server.ts): not found,
//                 the person's own or this program's mail, mail out, an
//                 automated sender with nothing to open or act by, a receipt,
//                 a rejection, an acknowledgement, a code, an account notice,
//                 a code in the words, a stated time before the message
//                 arrived or months after it, and where the rules as they are
//                 now find nothing to do or another kind (each must be 0, or
//                 explained)
//   missed        urgent by the rules, arrived since the pass began, over an
//                 hour old, with no row (must be 0)
//   how fast      arriving to stored (emails.created_at), stored to recorded,
//                 arriving to recorded: when the person WOULD have been told
//   switch-on     what the first live reading would do with the open rows:
//                 emailed (only messages up to 72 hours old, six a person a
//                 reading at most, urgent.server.ts), left to the older
//                 notices' fuller brief, shown in the panel only (older than
//                 72 hours), and with no email at all (the person's own
//                 switches)
//
// Reads only. Counts only: never an address, a subject, a link or a word of
// any message. Runs the panel's TypeScript as it is (Node 22.18 or later;
// verify.yml sets it up before this step).
import "./quiet.mjs";
import { DAY, gapH, since, signedIn, spread } from "./reporting.mjs";

const HOUR = 3_600_000;
/** The switch-on rules of urgent.server.ts, said again here so the report can be read against them. */
export const EMAIL_WITHIN_H = 72;
export const MOST_A_READING = 6;
const MOMENTS_WINDOW_H = 36;
const MOMENT_KINDS = new Set(["scheduling_link", "assessment", "offer"]);

const inc = (o, k, n = 1) => { o[k] = (o[k] ?? 0) + n; };
const t = (iso) => { const x = Date.parse(iso ?? ""); return Number.isFinite(x) ? x : null; };
// A one-time code said in the words (gmail.server.ts extractCode's surest forms; that file is not plain TypeScript Node can read).
const CODE_RE = /\b(?:verification|security|confirmation|one[-\s]?time|access|pass)\s*code\b[^0-9]{0,80}?\d{4,8}\b|\b\d{4,8}\s+is\s+your\s+(?:verification|security|one[-\s]?time)\s+code\b/i;
const addr = (s) => String(s ?? "").toLowerCase().match(/[a-z0-9._%+-]+@[a-z0-9.-]+/)?.[0] ?? "";

/**
 * Why a recorded notice is wrong by a fixed rule, or null where none says so.
 * `lib` is the engine's own reading code (urgent.ts, classify.server.ts).
 */
export function wrongBy(n, e, lib, { own = "", zone = "America/New_York" } = {}) {
  if (!e) return "message not found";
  const sender = String(e.from_addr ?? "").toLowerCase();
  if (e.direction === "out") return "mail out, not in";
  if ((own && sender.includes(own)) || /^\s*(?:applypilot|applynow):/i.test(String(e.subject ?? ""))) return "the person's own or this program's mail";
  const reading = lib.classifyEmail(e.subject, e.body);
  if (reading.category === "confirmation") return "a receipt";
  if (reading.category === "rejection") return "a rejection";
  const mk = lib.emailKind(reading.category === "other" ? e.category : reading.category, e.subject, e.body);
  if (mk === "acknowledgement") return "an acknowledgement";
  if (mk === "verification_code") return "a code";
  if (mk === "account_notice") return "an account notice";
  if (n.kind !== "assessment" && CODE_RE.test(String(e.body ?? "").split("[Links in this message]")[0])) return "a code in the words";
  if (!lib.isReplyable(e.from_addr) && n.kind === "interview_request" && !n.link && !n.due_at) return "an automated sender, nothing to open or act by";
  const got = t(e.received_at);
  const due = t(n.due_at);
  if (got !== null && due !== null && due < got) return "a stated time before the message arrived";
  if (got !== null && due !== null && due - got > 60 * DAY) return "a stated time months after the message";
  const now = lib.urgentOf(e, zone, new Date(got ?? Date.now()), own);
  if (!now) return "the rules now find nothing to do";
  if (now.kind !== n.kind) return "the rules now read another kind";
  return null;
}

/** The report's lines. Pure, given the engine's reading code, so it is tested. */
/**
 * Whether the gate can be judged yet (fc-mail2): a message past its 72 hours
 * is recorded only by the daily catch-up (urgent.server.ts, the first reading
 * in the 07:00 UTC hour). So after a publish that carries the catch-up, the
 * gate is judged only once a catch-up hour has passed since the publish.
 * Returns when that is, and whether it has come. Without a publish time, it
 * reads the rows: a row recorded over 72 hours after its message arrived was
 * recorded by a catch-up.
 */
export function gateReady({ rows = [], publishedAt = null, now = Date.now(), catchUpHour = 7 } = {}) {
  const t = (x) => { const v = Date.parse(String(x ?? "")); return Number.isFinite(v) ? v : null; };
  const byCatchUp = rows.filter((n) => { const a = t(n.received_at), r = t(n.recorded_at); return a !== null && r !== null && r - a > EMAIL_WITHIN_H * HOUR; });
  const lastCatchUp = byCatchUp.reduce((m, n) => Math.max(m, t(n.recorded_at) ?? 0), 0) || null;
  const pub = t(publishedAt);
  if (pub === null) return { known: false, ready: null, after: null, byCatchUp: byCatchUp.length, lastCatchUp };
  const d = new Date(pub);
  let first = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate(), catchUpHour + 1);
  // The whole 07:00 hour must follow the publish: published at 07:20, the next day's hour is the first.
  if (first - HOUR < pub) first += 24 * HOUR;
  return { known: true, ready: now >= first, after: new Date(first).toISOString(), byCatchUp: byCatchUp.length, lastCatchUp };
}

export function noticeCheck({ notices, emails = [], profile = {}, sched = null, prefs = null, live = null, now = Date.now(), days = 14, lib, publishedAt = null }) {
  if (notices === null || notices === undefined) return ["immediate notices: the database has none yet (migration 20261130220000 not applied)"];
  const own = String(profile?.email ?? "").trim().toLowerCase();
  const zone = String(sched?.timezone ?? "").trim() || String(profile?.timezone ?? "").trim() || "America/New_York";
  const mailOf = new Map((emails ?? []).map((e) => [String(e.message_id), e]));
  const rows = (notices ?? []).filter(Boolean);
  const lines = [];
  const byKind = {}, byMode = {}, byState = {}, byKindMode = {};
  for (const n of rows) {
    inc(byKind, String(n.kind));
    inc(byMode, String(n.mode));
    inc(byState, String(n.state));
    inc(byKindMode, `${n.kind} ${n.mode}`);
  }
  lines.push(`immediate notices, ${days} days: ${rows.length} rows; notices are ${live === true ? "live" : live === false ? "not live (recorded only, nothing sent)" : "in a state that could not be read"}`);
  lines.push(`  by kind ${JSON.stringify(byKind)}; by mode ${JSON.stringify(byMode)}; by state ${JSON.stringify(byState)}`);
  lines.push(`  by kind and mode ${JSON.stringify(byKindMode)}`);

  // Once a message; once a conversation.
  const perMessage = {};
  for (const n of rows) inc(perMessage, String(n.message_id));
  const dupMessages = Object.values(perMessage).filter((k) => k > 1).length;
  const told = (n) => Boolean(n.noticed_at) || n.state === "open";
  const group = (key) => {
    const g = new Map();
    for (const n of rows) {
      const k = key(n);
      if (!k) continue;
      (g.get(k) ?? g.set(k, []).get(k)).push(n);
    }
    return [...g.values()];
  };
  const threads = group((n) => n.thread_id);
  const jobsSameKind = group((n) => (n.job_id ? `${n.job_id} ${n.kind}` : null));
  // Two messages from the same sender in one conversation, both told or open: the newer should have overtaken the older.
  const sameSender = threads.filter((g) => {
    const open = g.filter(told);
    const senders = {};
    for (const n of open) inc(senders, addr(mailOf.get(String(n.message_id))?.from_addr) || "unknown");
    return Object.values(senders).some((k) => k > 1);
  }).length;
  // What those conversations are: who told each (the older moments.server.ts notice, already live, or this pass), the kinds, and whether they are one application and one link.
  let twiceLine = null;
  {
    const twice = threads.filter((g) => {
      const senders = {};
      for (const n of g.filter(told)) inc(senders, addr(mailOf.get(String(n.message_id))?.from_addr) || "unknown");
      return Object.values(senders).some((k) => k > 1);
    });
    if (twice.length) {
      const by = {}, kinds = {}, shape = {};
      for (const g of twice) {
        const tt = g.filter(told);
        for (const n of tt) { inc(by, n.noticed_by ? String(n.noticed_by) : `not told yet (${n.state})`); inc(kinds, String(n.kind)); }
        const jobs = new Set(tt.map((n) => n.job_id ?? "none"));
        const links = new Set(tt.map((n) => n.link ?? "none"));
        const openNow = tt.filter((n) => n.state === "open").length;
        inc(shape, `${jobs.size === 1 ? "one application" : "several applications"}, ${links.size === tt.length ? "a link each" : "a link shared"}, open now ${openNow}, told by this pass ${tt.filter((n) => n.noticed_by && n.noticed_by !== "moment_email").length}`);
      }
      twiceLine = `    told twice by one sender: who told ${JSON.stringify(by)}; kinds ${JSON.stringify(kinds)}; each ${JSON.stringify(shape)}`;
    }
  }
  lines.push(`  once: rows for one message (must be 0) ${dupMessages}; conversations with more than one row ${threads.filter((g) => g.length > 1).length}, with more than one told or open ${threads.filter((g) => g.filter(told).length > 1).length}, of those from one sender (must be 0) ${sameSender}; applications with more than one open row of one kind ${jobsSameKind.filter((g) => g.filter((n) => n.state === "open").length > 1).length}`);
  if (twiceLine) lines.push(twiceLine);

  // Wrong by a fixed rule.
  const wrong = {};
  const wrongKind = {};
  let found = 0;
  for (const n of rows) {
    const e = mailOf.get(String(n.message_id));
    if (e) found++;
    const why = wrongBy(n, e, lib, { own, zone });
    if (why) {
      inc(wrong, why);
      inc(wrongKind, String(n.kind));
    }
  }
  const sure = Object.entries(wrong).filter(([k]) => k !== "message not found").reduce((s, [, v]) => s + v, 0);
  lines.push(`  wrong by a fixed rule (each must be 0, or explained): ${sure} of ${found} whose message was read ${JSON.stringify(wrong)}; by kind ${JSON.stringify(wrongKind)}`);

  // Missed: urgent by the rules, arrived since the pass began judging (72 hours before its first row), over an hour old, no row.
  const firstRow = Math.min(...rows.map((n) => t(n.recorded_at) ?? Infinity));
  const missedKinds = {};
  let missed = 0;
  let urgentNow = 0;
  if (Number.isFinite(firstRow)) {
    const from = firstRow - EMAIL_WITHIN_H * HOUR;
    for (const e of emails ?? []) {
      const got = t(e.received_at);
      if (got === null || got < from || now - got < HOUR || e.direction === "out") continue;
      if (!["interview", "offer", "action_needed"].includes(String(e.category))) continue;
      const u = lib.urgentOf(e, zone, new Date(got), own);
      if (!u) continue;
      urgentNow++;
      if (!perMessage[String(e.message_id)]) { missed++; inc(missedKinds, u.kind); }
    }
  }
  lines.push(`  missed: urgent by the rules since the pass began, over an hour old, with no row (must be 0) ${missed} of ${urgentNow} ${JSON.stringify(missedKinds)}`);

  // The switch-on gate, on what this pass decides. A newer message from one
  // sender overtakes an older one, except an assessment (each is its own,
  // urgent.ts standing): so two OPEN from one sender in one conversation is
  // a duplicate for every other kind; for an assessment, two told or open
  // for the very same address (its query, a tracking code, set aside). The
  // older notices of moments.server.ts are live already and are not changed
  // by the switch: what they told is said apart, above.
  {
    const path = (u) => { try { const x = new URL(String(u)); return `${x.host}${x.pathname}`.toLowerCase(); } catch { return null; } };
    const bySender = (g) => {
      const m = new Map();
      for (const n of g) { const k = addr(mailOf.get(String(n.message_id))?.from_addr) || "unknown"; (m.get(k) ?? m.set(k, []).get(k)).push(n); }
      return [...m.values()];
    };
    let openTwice = 0, sameAssessment = 0, byPassTwice = 0;
    for (const g of threads) for (const s of bySender(g)) {
      if (s.filter((n) => n.state === "open" && n.kind !== "assessment").length > 1) openTwice++;
      const paths = {};
      for (const n of s.filter((x) => x.kind === "assessment" && told(x))) { const p = path(n.link); if (p) inc(paths, p); }
      if (Object.values(paths).some((k) => k > 1)) sameAssessment++;
      if (s.filter((n) => n.noticed_by && n.noticed_by !== "moment_email").length > 1) byPassTwice++;
    }
    const pass = sure === 0 && missed === 0 && dupMessages === 0 && openTwice === 0 && sameAssessment === 0 && byPassTwice === 0;
    const ready = gateReady({ rows, publishedAt, now });
    lines.push(`  the daily catch-up: rows it recorded (over 72 hours after their message) ${ready.byCatchUp}${ready.lastCatchUp ? `, the last at ${new Date(ready.lastCatchUp).toISOString().slice(0, 16)}Z` : ""}; ${ready.known ? (ready.ready ? `a catch-up hour has passed since the publish (from ${ready.after.slice(0, 16)}Z): the gate can be judged` : `TOO EARLY: judge the gate again after ${ready.after.slice(0, 16)}Z (the first catch-up hour after the publish)`) : "publish time not given (NOTICES_PUBLISHED_AT): a miss older than 72 hours may still be the catch-up's to record"}`);
    lines.push(`  gate before switching on: wrong ${sure}, missed ${missed}, rows for one message ${dupMessages}, two open from one sender in a conversation (not an assessment) ${openTwice}, one assessment told or open twice (the same address) ${sameAssessment}, told twice by this pass ${byPassTwice}: ${rows.length ? (ready.known && !ready.ready ? "not judged yet (too early)" : pass ? "passes" : "holds") : "nothing recorded yet"}${rows.length && rows.length < 20 ? " (small sample)" : ""}`);
  }

  // How fast.
  const stored = [], storedToRec = [], toRec = [];
  const toRecKind = {};
  for (const n of rows) {
    const e = mailOf.get(String(n.message_id));
    const a = gapH(n.received_at, n.recorded_at);
    if (Number.isFinite(a) && a >= 0) { toRec.push(a); (toRecKind[n.kind] ??= []).push(a); }
    if (e?.created_at) {
      const s = gapH(n.received_at, e.created_at);
      const r = gapH(e.created_at, n.recorded_at);
      if (Number.isFinite(s) && s >= 0) stored.push(s);
      if (Number.isFinite(r) && r >= 0) storedToRec.push(r);
    }
  }
  lines.push(`  how fast: arriving to stored ${spread(stored)}; stored to recorded ${spread(storedToRec)}; arriving to recorded (when the person would have been told) ${spread(toRec)}`);
  for (const [k, xs] of Object.entries(toRecKind)) lines.push(`    ${k}: arriving to recorded ${spread(xs)}`);

  // The first live reading, from the open rows as they stand.
  const speak = profile?.notify_moments !== false;
  const immediate = prefs?.immediate !== false;
  const waiting = rows.filter((n) => n.state === "open" && !n.noticed_at && n.email_state !== "sending");
  const fate = {};
  let emailed = 0;
  for (const n of waiting.sort((a, b) => String(b.received_at).localeCompare(String(a.received_at)))) {
    const age = gapH(n.received_at, now);
    const e = mailOf.get(String(n.message_id));
    if (!speak || !immediate) { inc(fate, "shown in the panel only: the person's emails are off"); continue; }
    if (MOMENT_KINDS.has(n.kind) && e?.notified_at) { inc(fate, "already told by the older notice"); continue; }
    if (MOMENT_KINDS.has(n.kind) && !e?.notified_at && age < MOMENTS_WINDOW_H) { inc(fate, "left to the older notice's fuller brief"); continue; }
    if (!(age <= EMAIL_WITHIN_H)) { inc(fate, "shown in the panel only: over 72 hours old"); continue; }
    if (emailed >= MOST_A_READING) { inc(fate, "emailed at a later reading (six a reading)"); continue; }
    emailed++;
    inc(fate, "emailed at the first reading");
  }
  lines.push(`  switch-on, the first live reading: open and not yet told ${waiting.length} ${JSON.stringify(fate)}; emails at most ${emailed} (must be 6 or fewer)`);
  lines.push(`  the person's switches: emails ${speak ? "on" : "off"}; the immediate email ${immediate ? "on" : "off"}; reminders ${prefs?.reminders ?? 2}; quiet hours ${prefs && prefs.quiet_from !== null && prefs.quiet_from !== undefined ? "set" : "not set"}`);
  return lines;
}

async function main() {
  process.removeAllListeners("warning");
  const days = Math.max(1, Math.min(30, Number(process.env.NOTICECHECK_DAYS || 14) || 14));
  const { all, rows, first } = await signedIn();
  const from = since(days + 4);
  const notices = await all(`urgent_notices?select=message_id,thread_id,job_id,kind,mode,state,link,due_at,received_at,recorded_at,noticed_at,noticed_by,email_state,reminders,acted_at,acted_how&received_at=gte.${since(days)}&order=id.asc`);
  if (notices === null) {
    for (const l of noticeCheck({ notices: null })) console.log(l);
    return;
  }
  const cols = "message_id,thread_id,job_id,direction,category,confidence,from_addr,subject,body,received_at,notified_at,moment";
  const emails = (await first(
    `emails?select=${cols},created_at&received_at=gte.${from}&category=in.(interview,offer,action_needed)&order=id.asc`,
    `emails?select=${cols}&received_at=gte.${from}&category=in.(interview,offer,action_needed)&order=id.asc`,
  )) ?? [];
  // A notice's message filed since as something else is read too, by its id.
  const have = new Set(emails.map((e) => String(e.message_id)));
  const rest = [...new Set(notices.map((n) => String(n.message_id)).filter((m) => !have.has(m)))];
  for (let i = 0; i < rest.length; i += 40) {
    const ids = rest.slice(i, i + 40).map((m) => `"${m.replace(/"/g, "")}"`).join(",");
    const got = (await first(`emails?select=${cols},created_at&message_id=in.(${encodeURIComponent(ids)})&order=id.asc`, `emails?select=${cols}&message_id=in.(${encodeURIComponent(ids)})&order=id.asc`)) ?? [];
    emails.push(...got);
  }
  const [profile] = (await rows("profile?select=email,timezone,notify_moments&limit=1")) ?? (await rows("profile?select=email,notify_moments&limit=1")) ?? [];
  const [sched] = (await rows("scheduling_prefs?select=timezone&limit=1")) ?? [];
  const [prefs] = (await rows("notice_prefs?select=immediate,reminders,quiet_from,quiet_to&limit=1")) ?? [];
  const lib = {
    ...(await import("./src/lib/classify.server.ts")),
    ...(await import("./src/lib/urgent.ts")),
  };
  const liveSaid = await rows("rpc/urgent_notices_live");
  for (const line of noticeCheck({ notices, emails, profile: profile ?? {}, sched: sched ?? null, prefs: prefs ?? null, live: liveSaid === true ? true : liveSaid === false ? false : null, days, lib, publishedAt: process.env.NOTICES_PUBLISHED_AT || null })) console.log(line);
}

if (process.argv[1]?.endsWith("noticecheck.mjs")) main().catch((e) => { console.error(`noticecheck: ${String(e?.message ?? e).slice(0, 120)}`); process.exit(1); });
