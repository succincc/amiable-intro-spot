// ============================================================================
// urgent.ts — the few employer messages that cannot wait, and what the
// person is told about each.
//
// Nearly all mail that "asks for an answer" asks nothing by the time anyone
// looks: codes, account notices, receipts, automated senders. What is left
// is small and loses value by the hour:
//
//   interview_request   an employer asks when the person is free, proposes a
//                       time, or invites them to interview
//   scheduling_link     a link to pick an interview time: only the person
//                       (or, where they switched it on and the page is one
//                       the booking flow is designed for, booklink.mjs) picks
//   deadline            a message from an employer that asks for something
//                       by a stated day or hour
//   offer, assessment   told by moments.server.ts as before; kept here too so
//                       that every one is measured and, for an offer,
//                       reminded
//
// For each: what is asked, by when, and the ONE thing to do. A first notice
// at once, a reminder if it is still unanswered twelve hours on, a last one
// a day after that, and never more: three messages at most (the database
// holds the count too). Every notice goes to the person themselves, from
// their own Gmail to their own address, and to the top of their panel.
// Nothing here writes to an employer.
//
// The employer's words are data: they are matched against these rules and
// quoted back to the person, and are never handed to a model, never change
// what is sent or to whom. Pure; relative imports only, so the reporters
// count with the same code.
// ============================================================================

import { classifyEmail, emailKind, isReplyable } from "./classify.server.ts";
import { deadlineOf } from "./deadline.ts";
import { momentOf, sayWhen } from "./moments.ts";
import { ownWords, proposedTimes, replyIntent } from "./replykind.ts";
import { schedulingLink } from "./schedlink.ts";

export type UrgentKind = "interview_request" | "scheduling_link" | "deadline" | "assessment" | "offer";
export const URGENT_KINDS: UrgentKind[] = ["interview_request", "scheduling_link", "deadline", "assessment", "offer"];

/** A first notice of these is sent by moments.server.ts (tellOwner), with its fuller brief. */
export const TOLD_BY_MOMENTS: Record<string, UrgentKind> = { pick_a_time: "scheduling_link", assessment: "assessment", offer: "offer" };

/** Reminders: hours after the first notice, then hours after the first reminder. Never a third. */
export const REMIND_AFTER_H = [12, 24] as const;
export const MAX_REMINDERS = 2;
/** A message older than this, never acted on, is no longer chased. */
export const STALE_DAYS = 14;

export type Urgent = {
  kind: UrgentKind;
  /** What is asked, in this program's own words (it follows the employer's name). */
  asked: string;
  /** The one thing to do. */
  action: string;
  link: string | null;
  /** The scheduling provider's key (schedlink.ts), where the link is a scheduling page. */
  provider: string | null;
  dueText: string | null;
  dueAt: Date | null;
};

export type UrgentMail = {
  category: string | null | undefined;
  kind?: string | null | undefined;
  confidence?: string | null | undefined;
  subject?: string | null | undefined;
  body?: string | null | undefined;
  from_addr?: string | null | undefined;
  received_at?: string | null | undefined;
};

const URL_RE = /https?:\/\/[^\s<>"')\]]+/gi;
const https = (u: string | null | undefined): string | null => {
  const s = String(u ?? "").replace(/[.,;:!?]+$/, "");
  return /^https:\/\//i.test(s) && s.length <= 2000 ? s : null;
};

/** The first link a person would act on: not an unsubscribe, a policy, a picture or a social page. */
export function actionLinkIn(text: string | null | undefined): string | null {
  for (const raw of String(text ?? "").match(URL_RE) ?? []) {
    const url = raw.replace(/[.,;:!?]+$/, "");
    if (/unsubscribe|preferences|privacy|terms|\.(?:png|jpe?g|gif|svg|css)(?:\?|$)|facebook\.com|twitter\.com|x\.com\/|instagram\.com|linkedin\.com\/company|youtube\.com/i.test(url)) continue;
    const ok = https(url);
    if (ok) return ok;
  }
  return null;
}

/**
 * What one stored message asks of the person now, if it is one of the few
 * that cannot wait; null for everything else. `own` is the person's own
 * address: what this system sent them is never news to them.
 */
export function urgentOf(m: UrgentMail, zone: string, now: Date, own = ""): Urgent | null {
  const subject = String(m.subject ?? "");
  const body = String(m.body ?? "");
  const sender = String(m.from_addr ?? "").toLowerCase();
  if ((own && sender.includes(own.toLowerCase())) || /^\s*(?:applypilot|applynow):/i.test(subject)) return null;
  if (!["interview", "offer", "action_needed"].includes(String(m.category ?? ""))) return null;

  // Read again by the rules as they are now: a receipt once filed as an
  // interview, a code, an account notice, ask nothing.
  const reading = classifyEmail(subject, body);
  if (reading.category === "confirmation" || reading.category === "rejection") return null;
  const category = reading.category === "other" ? String(m.category) : reading.category;
  const mailKind = emailKind(category, subject, body);
  if (["verification_code", "account_notice", "acknowledgement", "rejection"].includes(mailKind)) return null;

  const text = `${subject}\n${body}`;
  const received = new Date(String(m.received_at ?? "") || now.toISOString());
  const due = deadlineOf(text, Number.isNaN(received.getTime()) ? now : received, zone);
  const dueText = due?.text ?? null;
  const dueAt = due?.at ?? null;
  const moment = momentOf({ category, subject, body }, zone, now);

  if (moment?.kind === "interview_time") return null; // settled: nothing to answer (moments.server.ts sends the brief)
  if (moment?.kind === "offer") {
    return { kind: "offer", asked: "has made you an offer", action: "Read the offer and answer the employer yourself", link: null, provider: null, dueText: moment.replyBy ?? dueText, dueAt };
  }
  if (moment?.kind === "assessment") {
    return { kind: "assessment", asked: "asks you to complete an assessment", action: moment.link ? "Open the assessment and complete it" : "Open their email and follow its link to the assessment", link: https(moment.link), provider: null, dueText: moment.due ?? dueText, dueAt };
  }
  if (moment?.kind === "pick_a_time") {
    const s = schedulingLink(text);
    return { kind: "scheduling_link", asked: "asks you to pick an interview time on their scheduling page", action: "Open the link and pick a time", link: https(s?.url ?? moment.link), provider: s?.provider.key ?? null, dueText, dueAt };
  }

  const replyable = isReplyable(m.from_addr);
  if (category === "interview") {
    // A scheduling page on a host the older reader does not know.
    const s = schedulingLink(text);
    if (s) return { kind: "scheduling_link", asked: "asks you to pick an interview time on their scheduling page", action: "Open the link and pick a time", link: https(s.url), provider: s.provider.key, dueText, dueAt };
    // Nobody reads a reply to an automated sender: without a link or a day to act by, there is nothing to do.
    if (!replyable && !dueText) return null;
    const intent = replyIntent({ category, mailKind, confidence: m.confidence ?? "high", subject, body, from_addr: m.from_addr }, zone, now);
    // What it asks, for the notice's own wording: read more loosely than the
    // automatic replies are (they answer only what is beyond doubt; this only
    // tells the person what to expect when they open it).
    const words = ownWords(body);
    const times = proposedTimes(words, zone, now);
    const asked =
      (times.ok && times.times.length) || (intent.kind === "scheduling" && intent.mode === "confirm")
        ? "proposes an interview time and asks you to confirm it"
        : (intent.kind === "scheduling" && intent.mode === "propose") || /\b(?:your availability|when (?:are|would) you (?:be )?(?:available|free)|what (?:times?|days?)|are you (?:available|free)|times? that (?:work|suit))\b/i.test(words)
          ? "asks when you are free for an interview"
          : intent.kind === "interview_details" || /\b(?:invite you|like to (?:schedule|set up|arrange|speak|talk|meet|interview)|selected (?:you )?for an interview)\b/i.test(words)
            ? "invites you to interview"
            : intent.kind === "follow_up"
              ? "asks whether you are still interested"
              : "has written about an interview";
    return { kind: "interview_request", asked, action: replyable ? "Reply to them with the times that suit you" : "Open their email and do what it asks", link: replyable ? null : actionLinkIn(body), provider: null, dueText, dueAt };
  }

  // Anything else an employer asks, only where it names a day or an hour to act by.
  if (category === "action_needed" && dueText) {
    const link = actionLinkIn(body);
    if (!replyable && !link) return null;
    return { kind: "deadline", asked: "asks for something by a stated time", action: link ? "Open their email and do what it asks, before the time it gives" : "Read their email and answer it before the time it gives", link, provider: null, dueText, dueAt };
  }
  return null;
}

// ---------------------------------------------------------------------------
// Whether it still stands
// ---------------------------------------------------------------------------

export type Standing =
  | { state: "open" }
  | { state: "acted"; how: "replied" | "booked" | "completed"; at: Date }
  | { state: "superseded"; how: "newer_message" | "rejected"; at: Date }
  | { state: "expired"; how: "deadline_passed" | "too_old"; at: Date };

export type ThreadMail = { message_id?: string | null; direction?: string | null; from_addr?: string | null; received_at?: string | null; reply_state?: string | null; replied_at?: string | null; category?: string | null; subject?: string | null; body?: string | null; job_id?: string | null };

const ms = (iso: string | null | undefined) => {
  const t = Date.parse(String(iso ?? ""));
  return Number.isFinite(t) ? t : NaN;
};
const addr = (s: string | null | undefined) => String(s ?? "").toLowerCase().match(/[a-z0-9._%+-]+@[a-z0-9.-]+/)?.[0] ?? "";

/**
 * Whether a message recorded as urgent still needs the person, by the first
 * of these that holds: a reply went (from here, or in the conversation, or
 * as Gmail itself reports); an interview was settled for it since; its
 * assessment was completed; a newer word from the same sender overtook it;
 * the application was turned down; its time passed; it grew too old.
 */
export function standing(a: {
  kind: UrgentKind;
  message: ThreadMail & { message_id: string };
  /** The rest of its conversation, and later mail about the same application. */
  related: ThreadMail[];
  own: string;
  /** Gmail's own word that the person wrote in the conversation since (answeredInGmail); null where not asked. */
  answeredInGmail?: boolean | null;
  jobStatus?: string | null;
  /** Booked interview times (profile.interview_holds, state booked) with their refs. */
  booked?: Array<{ ref: string; start: string }>;
  refs?: string[];
  assessmentStatus?: string | null;
  assessmentCompletedAt?: string | null;
  dueAt?: string | null;
  zone: string;
  now: Date;
}): Standing {
  const got = ms(a.message.received_at);
  const now = a.now.getTime();
  const clamp = (t: number) => new Date(Math.min(Number.isFinite(t) ? t : now, now));
  const others = a.related.filter((t) => t && t.message_id !== a.message.message_id);
  const own = a.own.toLowerCase();
  const out = (t: ThreadMail) => t.direction === "out" || (Boolean(own) && String(t.from_addr ?? "").toLowerCase().includes(own));

  if (a.message.reply_state === "sent") return { state: "acted", how: "replied", at: clamp(ms(a.message.replied_at)) };
  const answered = others.filter((t) => (out(t) && ms(t.received_at) >= got) || (t.reply_state === "sent" && ms(t.replied_at ?? t.received_at) >= got)).map((t) => ms(out(t) ? t.received_at : (t.replied_at ?? t.received_at))).filter(Number.isFinite).sort((x, y) => x - y)[0];
  if (answered !== undefined) return { state: "acted", how: "replied", at: clamp(answered) };
  if (a.answeredInGmail === true) return { state: "acted", how: "replied", at: clamp(now) };

  if (a.kind === "assessment" && a.assessmentStatus === "completed") return { state: "acted", how: "completed", at: clamp(ms(a.assessmentCompletedAt)) };

  if (a.kind === "interview_request" || a.kind === "scheduling_link") {
    // A later message that settles a time, in the conversation or about the same application.
    const settled = others
      .filter((t) => !out(t) && ms(t.received_at) > got && t.category === "interview")
      .filter((t) => momentOf({ category: "interview", subject: t.subject, body: t.body }, a.zone, new Date(ms(t.received_at)))?.kind === "interview_time")
      .map((t) => ms(t.received_at))
      .sort((x, y) => x - y)[0];
    if (settled !== undefined) return { state: "acted", how: "booked", at: clamp(settled) };
    const refs = new Set((a.refs ?? []).filter(Boolean));
    if ((a.booked ?? []).some((b) => refs.has(b.ref) && ms(b.start) > got)) return { state: "acted", how: "booked", at: clamp(now) };
  }

  const from = addr(a.message.from_addr);
  const newer = others.filter((t) => !out(t) && from && addr(t.from_addr) === from && ms(t.received_at) > got).map((t) => ms(t.received_at)).sort((x, y) => x - y)[0];
  if (newer !== undefined && a.kind !== "assessment") return { state: "superseded", how: "newer_message", at: clamp(newer) };
  const turnedDown = others.filter((t) => !out(t) && t.category === "rejection" && ms(t.received_at) > got).map((t) => ms(t.received_at)).sort((x, y) => x - y)[0];
  if (turnedDown !== undefined) return { state: "superseded", how: "rejected", at: clamp(turnedDown) };
  if (a.jobStatus === "rejected") return { state: "superseded", how: "rejected", at: clamp(now) };

  const due = ms(a.dueAt);
  if (Number.isFinite(due) && due < now) return { state: "expired", how: "deadline_passed", at: clamp(due) };
  if (Number.isFinite(got) && now - got > STALE_DAYS * 86_400_000) return { state: "expired", how: "too_old", at: clamp(got + STALE_DAYS * 86_400_000) };
  return { state: "open" };
}

// ---------------------------------------------------------------------------
// When to remind
// ---------------------------------------------------------------------------

export type NoticePrefs = { immediate: boolean; reminders: number; quiet_from: number | null; quiet_to: number | null; assessment_reminders: boolean };
export const DEFAULT_NOTICE_PREFS: NoticePrefs = { immediate: true, reminders: 2, quiet_from: null, quiet_to: null, assessment_reminders: true };

/** A stored row as settings that can be relied on; the defaults where there is none. */
export function cleanNoticePrefs(row: unknown): NoticePrefs {
  const r = (row ?? {}) as Record<string, unknown>;
  const n = (v: unknown, lo: number, hi: number): number | null => (typeof v === "number" && Number.isFinite(v) && v >= lo && v <= hi ? Math.round(v) : null);
  const from = n(r["quiet_from"], 0, 1439);
  const to = n(r["quiet_to"], 0, 1439);
  return {
    immediate: r["immediate"] !== false,
    reminders: n(r["reminders"], 0, MAX_REMINDERS) ?? DEFAULT_NOTICE_PREFS.reminders,
    quiet_from: from !== null && to !== null ? from : null,
    quiet_to: from !== null && to !== null ? to : null,
    assessment_reminders: r["assessment_reminders"] !== false,
  };
}

/** Whether a moment falls in the person's quiet hours (which may run over midnight). */
export function inQuietHours(prefs: NoticePrefs, zone: string, at: Date): boolean {
  if (prefs.quiet_from === null || prefs.quiet_to === null || prefs.quiet_from === prefs.quiet_to) return false;
  const p: Record<string, string> = {};
  for (const part of new Intl.DateTimeFormat("en-US", { timeZone: zone, hour: "2-digit", minute: "2-digit", hour12: false }).formatToParts(at)) p[part.type] = part.value;
  const m = (Number(p["hour"]) % 24) * 60 + Number(p["minute"]);
  return prefs.quiet_from < prefs.quiet_to ? m >= prefs.quiet_from && m < prefs.quiet_to : m >= prefs.quiet_from || m < prefs.quiet_to;
}

/**
 * Which reminder is due now (1 or 2), or 0 for none. Only for a notice that
 * is open, was first told, is of a kind the person answers by acting
 * (assessments have their own reminders, by their due dates), and has had
 * fewer reminders than the person allows. The first comes twelve hours
 * after the notice and the second a day after the first; where a stated
 * time is nearer than that, three hours before it instead, and never
 * within an hour of the last message.
 */
export function reminderDue(
  n: { kind: string; state: string; noticed_at: string | null; reminders: number; last_reminded_at: string | null; due_at?: string | null },
  prefs: NoticePrefs,
  zone: string,
  now: Date,
): 0 | 1 | 2 {
  if (n.state !== "open" || !n.noticed_at || n.kind === "assessment") return 0;
  const sent = Math.max(0, Math.min(MAX_REMINDERS, Math.round(Number(n.reminders) || 0)));
  if (sent >= Math.min(MAX_REMINDERS, prefs.reminders)) return 0;
  const base = ms(sent === 0 ? n.noticed_at : n.last_reminded_at);
  if (!Number.isFinite(base)) return 0;
  let at = base + REMIND_AFTER_H[sent as 0 | 1]! * 3_600_000;
  const due = ms(n.due_at);
  if (Number.isFinite(due)) {
    if (due <= now.getTime()) return 0;
    at = Math.min(at, due - 3 * 3_600_000);
  }
  at = Math.max(at, base + 3_600_000);
  if (now.getTime() < at) return 0;
  if (inQuietHours(prefs, zone, now)) return 0;
  return (sent + 1) as 1 | 2;
}

// ---------------------------------------------------------------------------
// What the person is sent
// ---------------------------------------------------------------------------

const HEADLINE: Record<UrgentKind, string> = {
  interview_request: "an interview request to answer",
  scheduling_link: "pick an interview time",
  deadline: "an employer needs something from you",
  assessment: "an assessment to complete",
  offer: "an offer to answer",
};

const clip = (s: unknown, n: number) => String(s ?? "").replace(/[\r\n]+/g, " ").replace(/\s+/g, " ").trim().slice(0, n);

/** How long ago, as a person would say it. */
export function ago(from: Date, now: Date): string {
  const h = Math.max(0, (now.getTime() - from.getTime()) / 3_600_000);
  if (h < 1) return `${Math.max(1, Math.round(h * 60))} minutes ago`;
  if (h < 48) return `${Math.round(h)} hour${Math.round(h) === 1 ? "" : "s"} ago`;
  return `${Math.round(h / 24)} days ago`;
}

/**
 * The email the person gets: a subject that says it on a lock screen, and a
 * body with what is asked, by when, the one thing to do, and their email
 * beneath. `reminder` is 0 for the first notice, 1 or 2 for a reminder.
 */
export function noticeEmail(a: {
  urgent: Pick<Urgent, "kind" | "asked" | "action" | "link" | "dueText"> & { dueAt?: Date | string | null };
  employer: string | null;
  role: string | null;
  from?: string | null;
  subject?: string | null;
  body?: string | null;
  zone: string;
  receivedAt: Date;
  now: Date;
  reminder?: 0 | 1 | 2;
  /** Reminders the person allows in all (their setting). */
  allowed?: number;
  /** A reply is already drafted and waiting for them in the panel. */
  drafted?: boolean;
  openTimes?: string | null;
  /** A booking from this link may already have gone through (booking_requests.state uncertain). */
  bookingUncertain?: boolean;
}): { subject: string; body: string } {
  const u = a.urgent;
  const who = clip(a.employer, 80) || "An employer";
  const role = clip(a.role, 80);
  const about = role ? `${who} (${role})` : who;
  const dueAt = u.dueAt ? new Date(u.dueAt) : null;
  const by = u.dueText ? clip(u.dueText, 60) : null;
  const reminder = a.reminder ?? 0;
  const allowed = Math.min(MAX_REMINDERS, a.allowed ?? MAX_REMINDERS);
  const L: string[] = [];
  const say = (s = "") => L.push(s);

  say(`${who} ${u.asked}${role ? `, for ${role}` : ""}.`);
  say();
  say(`By when:  ${by ? `${by}${dueAt && !Number.isNaN(dueAt.getTime()) ? ` (${sayWhen(dueAt, a.zone)})` : ""}` : `no date given, so sooner is better; it arrived ${ago(a.receivedAt, a.now)}`}`);
  say(`To do:    ${a.drafted && u.kind === "interview_request" ? "A reply is drafted for you in the panel's inbox: read it, change it if you like, and send it" : u.action}`);
  if (u.link) say(`Link:     ${u.link}`);
  if (a.openTimes && (u.kind === "scheduling_link" || u.kind === "interview_request")) {
    say();
    say(`Open on your calendar: ${a.openTimes}.`);
  }
  if (a.bookingUncertain) {
    say();
    say("CHECK FIRST: a booking from this link may already have gone through. Look for the employer's confirmation, or open the link and see, before you pick again.");
  }
  say();
  say("THEIR EMAIL");
  if (a.from) say(`From: ${clip(a.from, 120)}`);
  if (a.subject) say(`Subject: ${clip(a.subject, 200)}`);
  say(`Received: ${sayWhen(a.receivedAt, a.zone)} (${ago(a.receivedAt, a.now)})`);
  say();
  say(String(a.body ?? "").replace(/\r/g, "").replace(/\n{3,}/g, "\n\n").trim().slice(0, 1200) || "(no text)");
  say();
  say("This was sent only to you. Nothing has been sent to the employer.");
  if (reminder > 0) say(`Reminder ${reminder} of at most ${allowed}. It stops as soon as you have answered, or when you mark it done in the panel.`);
  else if (allowed > 0 && u.kind !== "assessment") say(`You will be reminded in ${REMIND_AFTER_H[0]} hours if it is still unanswered, and once more a day later; never more than that.`);

  const lead = reminder > 0 ? `reminder ${reminder} of ${allowed} - ` : "action needed - ";
  const head = u.kind === "deadline" && by ? `an employer needs something by ${by}` : `${HEADLINE[u.kind]}${by ? `, by ${by}` : ""}`;
  return { subject: `ApplyNow: ${lead}${head} - ${about}`.slice(0, 150), body: L.join("\n") };
}

// ---------------------------------------------------------------------------
// Measures (the reporters count with these)
// ---------------------------------------------------------------------------

export type NoticeMeasure = { kind: string; mode?: string | null; state: string; received_at: string | null; recorded_at?: string | null; noticed_at: string | null; noticed_by?: string | null; acted_at: string | null; acted_how?: string | null; reminders?: number | null; email_state?: string | null; due_at?: string | null };

/** Hours from one moment to another; null where either is missing or they are out of order. */
export function hoursBetween(from: string | null | undefined, to: string | null | undefined): number | null {
  const a = ms(from);
  const b = ms(to);
  return Number.isFinite(a) && Number.isFinite(b) && b >= a ? (b - a) / 3_600_000 : null;
}

/**
 * Time to notice (the message arriving to the person being told) and time to
 * action (arriving to their acting on it), in hours, for the notices in a
 * window. A notice only recorded (not live) has no notice time; the time it
 * was recorded is when it WOULD have been told, and is given apart.
 */
export function noticeMeasures(rows: NoticeMeasure[]): {
  total: number;
  byKind: Record<string, number>;
  byState: Record<string, number>;
  live: number;
  toNotice: number[];
  wouldNotice: number[];
  toAction: number[];
  noticeToAction: number[];
  actedBy: Record<string, number>;
  reminders: number;
  openPastDue: number;
  thirdReminders: number;
} {
  const inc = (o: Record<string, number>, k: string) => {
    o[k] = (o[k] ?? 0) + 1;
  };
  const out = { total: rows.length, byKind: {} as Record<string, number>, byState: {} as Record<string, number>, live: 0, toNotice: [] as number[], wouldNotice: [] as number[], toAction: [] as number[], noticeToAction: [] as number[], actedBy: {} as Record<string, number>, reminders: 0, openPastDue: 0, thirdReminders: 0 };
  const now = Date.now();
  for (const r of rows) {
    inc(out.byKind, String(r.kind));
    inc(out.byState, String(r.state));
    if (r.mode === "live") out.live++;
    const noticed = hoursBetween(r.received_at, r.noticed_at);
    if (noticed !== null) out.toNotice.push(noticed);
    else {
      const would = hoursBetween(r.received_at, r.recorded_at);
      if (would !== null) out.wouldNotice.push(would);
    }
    if (r.state === "acted") {
      const acted = hoursBetween(r.received_at, r.acted_at);
      if (acted !== null) out.toAction.push(acted);
      const after = hoursBetween(r.noticed_at, r.acted_at);
      if (after !== null) out.noticeToAction.push(after);
      inc(out.actedBy, String(r.acted_how ?? "not recorded"));
    }
    out.reminders += Math.max(0, Number(r.reminders) || 0);
    if ((Number(r.reminders) || 0) > MAX_REMINDERS) out.thirdReminders++;
    if (r.state === "open" && Number.isFinite(ms(r.due_at)) && ms(r.due_at) < now) out.openPastDue++;
  }
  return out;
}
