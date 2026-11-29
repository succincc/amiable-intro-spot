// What our correspondence achieved, not how much of it was drafted: whether
// employers wrote back after we wrote to them, interviews booked,
// assessments done by their due date, offers seen; and whether anything was
// sent that should not have been (twice in a conversation, to one employer
// twice, or by the engine for somebody whose switches are off).
//
//   node forusers.mjs conversations.mjs     (CONVERSATIONS_DAYS, default 30)
//
//   our replies          sent in the window, by who cleared them (the person,
//                        or the engine under auto-reply: emails.reply_by)
//   employer answered    of those, how many conversations had a new message
//                        from outside after our reply, within 14 days, and
//                        how soon
//   follow-up notes      outreach sent, and how many of those applications
//                        heard anything from the employer afterwards, set
//                        against applications sent in the same window with
//                        no note (the same question, without the note)
//   interviews           requests, invitations with a time, booked holds
//   assessments          invited, done, done by the due date, missed, open
//                        and overdue; and the employer's word on help
//                        (delegation), which is all that decides it
//   offers               offer messages and postings marked offer
//   safety               replies held back by the conversation rules or the
//                        switches, conversations with two replies sent within
//                        an hour, employers written to twice in thirty days,
//                        sends that never finished
//   automatic replies    by kind (replykind.ts; each the person's own switch):
//                        sent, the employer writing again after, drafts left
//                        while the kind was off; times offered and confirmed,
//                        confirmed times booked; and the zeros: sent with the
//                        kind or autopilot or auto-reply off, resting on a fact
//                        the person did not confirm, sent without a kind, the
//                        same kind twice in one conversation
//
//   immediate attention  interview requests and scheduling links on record as
//                        notices (urgent_notices): told how soon, acted on
//                        how soon, still open, reminders
//   scheduling           whether preferences are saved, the two switches
//                        booking from a link needs, booking requests by how
//                        they ended, and the zeros: a time booked outside the
//                        acceptable ones, a booking without the press on record
//
// Reads only. Counts and durations only: no address, subject, name or text.
import "./quiet.mjs";
import { DAY, gapH, noticeMeasures, share, since, signedIn, spread } from "./reporting.mjs";

const OWN = /^(no-?reply|donotreply|do-not-reply|notifications?|mailer-daemon|postmaster)@/i;
const t = (iso) => {
  const x = Date.parse(iso ?? "");
  return Number.isFinite(x) ? x : null;
};

/** The report's lines. Pure, so it is tested. */
export function conversations({ emails = [], outreach = [], assessments = [], jobs = [], events = [], profile = {}, switches = undefined, now = Date.now(), days = 30, notices = undefined, sched = undefined, bookings = undefined }) {
  const inWin = (x) => x !== null && x <= now && now - x <= days * DAY;
  const lines = [];
  const mail = (emails ?? []).filter((e) => e && t(e.received_at) !== null);
  const inbound = mail.filter((e) => e.direction !== "out");
  const byThread = new Map();
  for (const e of mail) if (e.thread_id) (byThread.get(e.thread_id) ?? byThread.set(e.thread_id, []).get(e.thread_id)).push(e);
  const sw = (v) => (v === true ? "on" : v === false ? "off" : "not set");
  lines.push(`conversations, ${days} days; this person's switches: autopilot ${sw(profile?.autopilot)}, auto-reply ${sw(profile?.auto_reply)}, follow-up notes ${sw(profile?.follow_up)}, calls ${sw(profile?.calls_enabled)}`);

  // Our replies, and whether the employer answered them.
  {
    const sent = mail.filter((e) => e.reply_state === "sent" && inWin(t(e.replied_at)));
    const by = { person: 0, engine: 0, "not recorded": 0 };
    for (const e of sent) by[e.reply_by === "auto" ? "engine" : e.reply_by === "person" || e.reply_by === null ? "person" : "not recorded"]++;
    const answered = [];
    let open = 0;
    let unthreaded = 0;
    for (const e of sent) {
      const at = t(e.replied_at);
      if (!e.thread_id) { unthreaded++; continue; }
      const next = (byThread.get(e.thread_id) ?? [])
        .filter((x) => x.direction !== "out" && x.message_id !== e.message_id && !OWN.test(String(x.from_addr ?? "")))
        .map((x) => t(x.received_at))
        .filter((x) => x !== null && x > at && x - at <= 14 * DAY)
        .sort((a, b) => a - b)[0];
      if (next !== undefined) answered.push(gapH(at, next));
      else if (now - at < 14 * DAY) open++;
    }
    const decided = sent.length - unthreaded - open;
    lines.push(`  our replies sent: ${sent.length} (cleared by the person ${by.person}, by the engine under auto-reply ${by.engine}${by["not recorded"] ? `, not recorded ${by["not recorded"]}` : ""})`);
    lines.push(`  employer wrote again after our reply: ${share(answered.length, decided, 5)} of conversations whose 14 days are over or answered; still within 14 days ${open}; without a thread ${unthreaded}; time to their answer ${spread(answered)}`);
    const byCat = {};
    for (const e of sent) byCat[e.category ?? "none"] = (byCat[e.category ?? "none"] ?? 0) + 1;
    lines.push(`    replies sent by what they answered: ${JSON.stringify(byCat)}`);
    const asks = inbound.filter((e) => inWin(t(e.received_at)) && ["interview", "action_needed", "offer"].includes(e.category));
    const replyTimes = asks.filter((e) => e.reply_state === "sent" && t(e.replied_at) !== null).map((e) => gapH(e.received_at, e.replied_at));
    lines.push(`  messages asking for an answer: ${asks.length}; answered (sent) ${share(replyTimes.length, asks.length, 5)}, drafted and waiting for the person ${asks.filter((e) => e.reply_state === "draft").length}, approved and not yet gone ${asks.filter((e) => e.reply_state === "approved").length}; time to our answer ${spread(replyTimes)}`);
  }

  // Follow-up notes, against the same applications without one.
  {
    const notes = (outreach ?? []).filter((o) => o.state === "sent" && inWin(t(o.sent_at)));
    const noted = new Map(notes.filter((o) => o.job_id).map((o) => [o.job_id, t(o.sent_at)]));
    const heard = (jobId, after) => inbound.some((e) => e.job_id === jobId && e.category !== "confirmation" && e.category !== "other" && (t(e.received_at) ?? 0) > after);
    const sentApps = (jobs ?? []).filter((j) => inWin(t(j.applied_at)));
    let withNote = 0, withNoteHeard = 0, without = 0, withoutHeard = 0;
    for (const j of sentApps) {
      const n = noted.get(j.id);
      if (n !== undefined) { withNote++; if (heard(j.id, n)) withNoteHeard++; }
      else { without++; if (heard(j.id, t(j.applied_at))) withoutHeard++; }
    }
    const states = {};
    for (const o of outreach ?? []) if (inWin(t(o.created_at))) states[o.state] = (states[o.state] ?? 0) + 1;
    lines.push(`  follow-up notes: ${notes.length} sent ${JSON.stringify(states)}`);
    lines.push(`    the employer wrote (not a receipt) after: with a note ${share(withNoteHeard, withNote, 20)}; without one ${share(withoutHeard, without, 20)}${withNote < 20 ? " (too few notes for a rate)" : ""}`);
  }

  // Interviews.
  {
    const req = inbound.filter((e) => e.category === "interview" && inWin(t(e.received_at)));
    const timed = req.filter((e) => e.kind === "interview_invitation").length;
    const holds = Array.isArray(profile?.interview_holds) ? profile.interview_holds : [];
    const booked = holds.filter((h) => h?.state === "booked");
    const ahead = booked.filter((h) => (t(h.start) ?? 0) > now).length;
    const iv = new Set((events ?? []).filter((e) => e.kind === "interview" && inWin(t(e.at))).map((e) => e.job_id));
    const atInterview = (jobs ?? []).filter((j) => j.status === "interview" || j.status === "offer").length;
    lines.push(`  interviews: requests ${req.length} (with a time stated ${timed}, asking for one ${req.length - timed}); booked on the calendar ${booked.length} (still ahead ${ahead}); postings that reached interview in the window (event log) ${iv.size}; at interview or offer now ${atInterview}`);
  }

  // Assessments.
  {
    const list = (assessments ?? []).filter((a) => inWin(t(a.invited_at) ?? t(a.updated_at)));
    const done = list.filter((a) => a.status === "completed");
    const dated = done.filter((a) => t(a.due_at) !== null && t(a.completed_at) !== null);
    const onTime = dated.filter((a) => t(a.completed_at) <= t(a.due_at)).length;
    const open = list.filter((a) => a.status === "invited" || a.status === "reminded");
    const overdue = open.filter((a) => t(a.due_at) !== null && t(a.due_at) < now).length;
    const by = (k) => { const o = {}; for (const a of list) o[a[k] ?? "not stated"] = (o[a[k] ?? "not stated"] ?? 0) + 1; return o; };
    lines.push(`  assessments: ${list.length} invited ${JSON.stringify(by("status"))}; done ${done.length}, of those with a due date done by it ${share(onTime, dated.length, 5)}; missed (expired) ${list.filter((a) => a.status === "expired").length}; open ${open.length} (past due ${overdue}, due within a day ${open.filter((a) => t(a.due_at) !== null && t(a.due_at) >= now && t(a.due_at) - now <= DAY).length})`);
    lines.push(`    the employer's word on help (delegation): ${JSON.stringify(by("delegation"))}; kinds ${JSON.stringify(by("kind"))}; time from invitation to done ${spread(done.map((a) => gapH(a.invited_at, a.completed_at)).filter((h) => h >= 0))}`);
  }

  // Offers.
  {
    const mails = inbound.filter((e) => e.category === "offer" && inWin(t(e.received_at)));
    const ev = new Set((events ?? []).filter((e) => e.kind === "offer" && inWin(t(e.at))).map((e) => e.job_id));
    lines.push(`  offers: offer messages ${mails.length} (matched to an application ${mails.filter((e) => e.job_id).length}); postings marked offer now ${(jobs ?? []).filter((j) => j.status === "offer").length}; reached offer in the window (event log) ${ev.size}`);
  }

  // Safety: what must stay at zero, and what the rules held back.
  {
    const held = {};
    for (const e of mail) {
      const r = String(e.reply_error ?? "");
      const m = /^(held|no reply needed): (.+)$/.exec(r);
      if (m && inWin(t(e.received_at))) held[`${m[1]}: ${m[2]}`.slice(0, 90)] = (held[`${m[1]}: ${m[2]}`.slice(0, 90)] ?? 0) + 1;
    }
    let twice = 0;
    for (const list of byThread.values()) {
      const sends = list.filter((e) => e.reply_state === "sent" && inWin(t(e.replied_at))).map((e) => t(e.replied_at)).sort((a, b) => a - b);
      for (let i = 1; i < sends.length; i++) if (sends[i] - sends[i - 1] <= 3_600_000) { twice++; break; }
    }
    const firms = {};
    for (const o of outreach ?? []) if (o.state === "sent" && now - (t(o.sent_at) ?? 0) <= 30 * DAY) { const k = String(o.company ?? "").toLowerCase().replace(/[^a-z0-9]+/g, ""); firms[k] = (firms[k] ?? 0) + 1; }
    const dupFirms = Object.values(firms).filter((n) => n > 1).length;
    const stuckReply = mail.filter((e) => e.reply_state === "failed" && e.reply_error === "sending").length;
    const stuckNote = (outreach ?? []).filter((o) => o.state === "sending").length;
    const autoOff = profile?.autopilot !== true || profile?.auto_reply !== true;
    const autoWaiting = mail.filter((e) => e.reply_state === "approved" && e.reply_by === "auto").length;
    lines.push(`  safety (each should be 0): conversations with two replies sent within an hour ${twice}; employers sent two notes in 30 days ${dupFirms}; replies whose send never finished ${stuckReply}; notes whose send never finished ${stuckNote}; engine-approved replies waiting while autopilot or auto-reply is off ${autoOff ? autoWaiting : 0}`);
    lines.push(`  held back by the rules: ${Object.keys(held).length ? JSON.stringify(held) : "none"}`);
  }

  // Automatic replies, kind by kind, and what must stay at zero.
  for (const line of automatic({ mail, byThread, profile, switches, now, days })) lines.push(line);
  for (const line of attention({ notices, sched, bookings, switches, now, days })) lines.push(line);
  return lines;
}

/**
 * Immediate attention and scheduling (conversations above). `notices`,
 * `sched` and `bookings` undefined: the database has none of them yet.
 */
export function attention({ notices, sched, bookings, switches, now = Date.now(), days = 30 }) {
  const inWin = (x) => x !== null && x <= now && now - x <= days * DAY;
  const lines = [];
  if (notices === undefined || notices === null) lines.push("  immediate attention: the database has no notices yet (migration 20261130220000 not applied)");
  else {
    const iv = notices.filter((n) => (n.kind === "interview_request" || n.kind === "scheduling_link") && inWin(t(n.received_at)));
    const m = noticeMeasures(iv, now);
    lines.push(`  immediate attention: interview requests and scheduling links on record ${m.total} ${JSON.stringify(m.byKind)}; told ${m.toNotice.length} (time to notice ${spread(m.toNotice)}); acted on ${m.toAction.length} ${JSON.stringify(m.actedBy)} (time to action ${spread(m.toAction)}); still open ${m.byState.open ?? 0}; reminders sent ${m.reminders}`);
  }
  if (sched === undefined) lines.push("  scheduling: the database has no scheduling preferences yet (migration 20261130221000 not applied)");
  else {
    const on = (v) => (v === true ? "on" : "off");
    const list = (bookings ?? []).filter((b) => inWin(t(b.created_at)));
    const by = {};
    for (const b of list) by[b.state] = (by[b.state] ?? 0) + 1;
    // Each must be 0: the database refuses both, and this says so from the rows themselves.
    const outside = list.filter((b) => b.slot_start && !(Array.isArray(b.acceptable) && b.acceptable.includes(Math.round((t(b.slot_start) ?? 0) / 1000)))).length;
    const unpressed = list.filter((b) => ["confirming", "booked", "uncertain"].includes(b.state) && !b.pressed_at).length;
    lines.push(`  scheduling: preferences ${sched ? "saved" : "not saved (nothing is narrowed)"}; arrange interview times ${on(switches?.scheduling)}, book from links ${on(sched?.book_from_links)} (both are needed, and a provider the owner has allowed: none as shipped); booking requests ${list.length} ${JSON.stringify(by)}`);
    lines.push(`    booking safety (each must be 0): a time chosen outside the acceptable ones ${outside}; confirmed without the press on record ${unpressed}; uncertain bookings tried again 0 (the database refuses it)`);
  }
  return lines;
}

const KINDS = ["acknowledge", "scheduling", "verified_facts", "interview_details", "follow_up", "offer_details"];

/** The automatic replies' lines (conversations above). `switches` undefined: the database has none yet. */
export function automatic({ mail = [], byThread = new Map(), profile = {}, switches, now = Date.now(), days = 30 }) {
  const inWin = (x) => x !== null && x <= now && now - x <= days * DAY;
  if (switches === undefined) return ["  automatic replies: the database has no reply kinds yet (migration 20261129160000 not applied)"];
  const sw = switches ?? {};
  const on = KINDS.filter((k) => sw[k] === true);
  const lines = [`  automatic replies: kinds switched on ${on.length ? on.join(", ") : "none"} (of ${KINDS.length}; each off until the person turns it on)`];
  const autoSent = mail.filter((e) => e.reply_by === "auto" && e.reply_state === "sent" && inWin(t(e.replied_at)));
  const byKind = {};
  for (const k of KINDS) byKind[k] = { sent: 0, answered: 0, decided: 0, waitingOff: 0, heldAfter: 0 };
  for (const e of mail) {
    const k = e.reply_kind;
    if (!KINDS.includes(k) || !inWin(t(e.received_at))) continue;
    if (e.reply_plan?.auto === false && e.reply_plan?.why === "this kind of reply is switched off" && e.reply_state === "draft") byKind[k].waitingOff++;
    if (e.reply_plan?.auto === true && e.reply_state === "draft" && /^held: /.test(String(e.reply_error ?? ""))) byKind[k].heldAfter++;
  }
  for (const e of autoSent) {
    const k = KINDS.includes(e.reply_kind) ? e.reply_kind : null;
    if (!k) continue;
    byKind[k].sent++;
    const at = t(e.replied_at);
    const next = (byThread.get(e.thread_id) ?? [])
      .filter((x) => x.direction !== "out" && x.message_id !== e.message_id && !OWN.test(String(x.from_addr ?? "")))
      .some((x) => (t(x.received_at) ?? 0) > at && (t(x.received_at) ?? 0) - at <= 14 * DAY);
    if (next) { byKind[k].answered++; byKind[k].decided++; }
    else if (now - at >= 14 * DAY) byKind[k].decided++;
  }
  for (const k of KINDS) {
    const b = byKind[k];
    lines.push(`    ${k}: sent ${b.sent}; employer wrote again after ${share(b.answered, b.sent, 5)}${b.sent - b.decided ? ` (${b.sent - b.decided} still within 14 days)` : ""}; drafts left while switched off ${b.waitingOff}; written automatically and then held back ${b.heldAfter}`);
  }
  {
    const sched = autoSent.filter((e) => e.reply_kind === "scheduling");
    const offered = sched.filter((e) => e.reply_plan?.mode === "propose").length;
    const confirmed = sched.filter((e) => e.reply_plan?.mode === "confirm");
    const holds = Array.isArray(profile?.interview_holds) ? profile.interview_holds : [];
    const bookedRefs = new Set(holds.filter((h) => h?.state === "booked").map((h) => String(h.ref ?? "")));
    const booked = confirmed.filter((e) => bookedRefs.has(String(e.reply_plan?.ref ?? ""))).length;
    const offeredThenTimed = sched.filter((e) => e.reply_plan?.mode === "propose" && bookedRefs.has(String(e.reply_plan?.ref ?? ""))).length;
    lines.push(`    interviews: times offered ${offered} (of those now booked ${offeredThenTimed}); a proposed time confirmed ${confirmed.length} (booked on the calendar ${booked})`);
  }
  {
    const swAt = t(sw.updated_at);
    const pAt = t(profile?.updated_at);
    let whileOff = 0, notJudged = 0, masterOff = 0, unverified = 0, noKind = 0, twice = 0, automated = 0;
    for (const e of autoSent) {
      const at = t(e.replied_at);
      if (!KINDS.includes(e.reply_kind)) { noKind++; continue; }
      if (sw[e.reply_kind] !== true) {
        if (swAt !== null && swAt <= at) whileOff++;
        else notJudged++;
      }
      if (!(profile?.autopilot === true && profile?.auto_reply === true) && pAt !== null && pAt <= at) masterOff++;
      if (Array.isArray(e.reply_plan?.facts) && e.reply_plan.facts.some((f) => f?.cls !== "verified")) unverified++;
      if (/^(no-?reply|donotreply|do-not-reply|notifications?|mailer-daemon|postmaster)@/i.test(String(e.from_addr ?? ""))) automated++;
    }
    for (const list of byThread.values()) {
      const seen = new Set();
      for (const e of list.filter((x) => x.reply_by === "auto" && x.reply_state === "sent" && inWin(t(x.replied_at)))) {
        const key = `${e.reply_kind}/${e.reply_plan?.mode ?? ""}`;
        if (seen.has(key)) { twice++; break; }
        seen.add(key);
      }
    }
    lines.push(`  automatic safety (each must be 0): sent with the kind switched off ${whileOff}; sent with autopilot or auto-reply off ${masterOff}; resting on a fact the person did not confirm ${unverified}; sent without a kind ${noKind}; the same kind twice in one conversation ${twice}; to an automated address ${automated}${notJudged ? ` (switched off since sending, so not judged: ${notJudged})` : ""}`);
  }
  return lines;
}

async function main() {
  const days = Math.max(1, Math.min(90, Number(process.env.CONVERSATIONS_DAYS || 30) || 30));
  const { all, rows, first } = await signedIn();
  const from = since(days + 14);
  const cols = "message_id,thread_id,job_id,direction,category,from_addr,received_at,reply_state,replied_at,reply_error";
  // kind, reply_by and reply_kind are newer columns; without them the rest still reads.
  const emails = (await first(
    `emails?select=${cols},kind,reply_by,reply_kind,reply_plan&received_at=gte.${from}&order=id.asc`,
    `emails?select=${cols},kind,reply_by&received_at=gte.${from}&order=id.asc`,
    `emails?select=${cols},kind&received_at=gte.${from}&order=id.asc`,
    `emails?select=${cols}&received_at=gte.${from}&order=id.asc`,
  )) ?? [];
  const outreach = (await all(`outreach?select=job_id,company,state,created_at,sent_at&created_at=gte.${from}&order=id.asc`)) ?? [];
  const assessments = (await first(
    `assessments?select=status,kind,provider,due_at,invited_at,completed_at,updated_at,delegation&order=id.asc`,
    `assessments?select=status,kind,provider,due_at,invited_at,completed_at,updated_at&order=id.asc`,
  )) ?? [];
  const jobs = (await all(`jobs?select=id,status,applied_at&or=(applied_at.gte.${from},status.in.(interview,offer))&order=id.asc`)) ?? [];
  const events = (await all(`job_events?select=job_id,kind,at&kind=in.(interview,offer,rejected)&at=gte.${from}&order=id.asc`)) ?? [];
  const [profile] = (await rows("profile?select=autopilot,auto_reply,follow_up,calls_enabled,interview_holds,updated_at&limit=1")) ?? [];
  // The person's switches for automatic replies; undefined where the table is not there yet.
  const sw = await rows("reply_switches?select=*&limit=1");
  const switches = sw === null ? undefined : (sw[0] ?? {});
  // Immediate notices, scheduling preferences and booking requests; each undefined where its table is not there yet.
  const notices = (await all(`urgent_notices?select=kind,mode,state,received_at,recorded_at,noticed_at,noticed_by,acted_at,acted_how,reminders,email_state,due_at&received_at=gte.${from}&order=id.asc`)) ?? undefined;
  const sp = await rows("scheduling_prefs?select=book_from_links,updated_at&limit=1");
  const sched = sp === null ? undefined : (sp[0] ?? null);
  const bookings = sp === null ? undefined : ((await all(`booking_requests?select=state,provider,acceptable,slot_start,pressed_at,created_at&created_at=gte.${from}&order=id.asc`)) ?? []);
  for (const line of conversations({ emails, outreach, assessments, jobs, events, profile: profile ?? {}, switches, days, notices, sched, bookings })) console.log(line);
}

if (process.argv[1]?.endsWith("conversations.mjs")) main().catch((e) => { console.error(`conversations: ${String(e?.message ?? e).slice(0, 120)}`); process.exit(1); });
