/* eslint-disable @typescript-eslint/no-explicit-any */
// ============================================================================
// urgent.server.ts — the pass that gets the few employer messages that
// cannot wait in front of the person at once (urgent.ts says which, and
// what is said). Called on every reading of the mailbox (cron/tick.ts),
// after the mail is filed and moments.server.ts has told what it tells, for
// one person at a time (forUser).
//
// Each pass:
//
//   1. records each urgent message once (urgent_notices, one row a message):
//      what is asked, by when, the one thing to do. A message is judged
//      while it is under three days old; an open notice is followed for
//      fourteen
//   2. settles each open one against the conversation as it now stands:
//      answered (from here, in the thread, or as Gmail itself reports),
//      an interview settled since, its assessment done, overtaken by a newer
//      word, the application turned down, its time passed
//   3. tells the person of each not yet told: an email to their own address
//      from their own Gmail, and the top of their panel's feed. Once: the
//      send is claimed in the database first, and a send whose end is not
//      known is never made again
//   4. reminds them where it is still open: twelve hours on, then a day
//      after that, and never more (the database refuses a third reminder).
//      Gmail is asked first whether they answered from their own mail
//   5. where the person has switched booking from links on (two switches,
//      both theirs) and the link is a page the booking flow is designed
//      for, files a booking request (booking.server.ts); the runner's own
//      switch decides whether anything is ever opened
//
// As shipped the pass only RECORDS (public.urgent_notices_live() answers
// false): steps 1 and 2 run so the reporter can measure what would have been
// told and how fast; nothing is sent and nothing is shown. Steps 3 to 5 run
// once that function answers true.
//
// Nothing here is ever sent to an employer. What comes back is counts: the
// caller's log is public.
// ============================================================================

import {
  cleanNoticePrefs,
  EMAIL_WITHIN_H,
  noticeEmail,
  reminderDue,
  standing,
  STALE_DAYS,
  TOLD_BY_MOMENTS,
  urgentOf,
  type NoticePrefs,
  type ThreadMail,
  type Urgent,
  type UrgentKind,
} from "@/lib/urgent";

const HOUR = 3_600_000;
/** No more than this many emails to the person in one pass. */
const MOST = 6;
/** Conversations Gmail is asked about in one pass, besides those about to be reminded (fewer while only recording). */
const GMAIL_ASKS = 4;
/** A message is judged while it is this new; by then it has been read many times over. */
const JUDGE_WITHIN_H = 72;
/** Messages judged in one pass, at most. */
const JUDGE_MOST = 60;
/** The hour (UTC) of the daily catch-up (1b): messages an older reader passed by. */
export const CATCH_UP_HOUR = 7;
/** Messages judged by the catch-up in one day, at most. */
const CATCH_UP_MOST = 25;
/** moments.server.ts tells what it tells within this long of a message arriving. */
const MOMENTS_WINDOW_H = 36;

export type UrgentCounts = {
  state: "done" | "not migrated";
  live: boolean;
  looked: number;
  recorded: number;
  noticed: number;
  reminded: number;
  acted: number;
  superseded: number;
  expired: number;
  open: number;
  booking: number;
};

type Deps = {
  /** Whether notices are sent; asked of the database where not given. */
  live?: boolean;
  send?: (subject: string, body: string) => Promise<{ ok: boolean; error?: string }>;
  answered?: (threadId: string | null, after: string | null) => Promise<boolean | null>;
};

/** Whether notices are sent at all: the database's own switch (migration 20261130220000). False on any doubt. */
export async function noticesLive(supabase: any): Promise<boolean> {
  try {
    const { data, error } = await supabase.rpc("urgent_notices_live");
    return !error && data === true;
  } catch {
    return false;
  }
}

// Read light: no subject and no text. Those are fetched only for the few
// messages being judged or written about, so a mailbox of hundreds costs a
// reading of hundreds of short rows, not of their bodies.
const MAIL_COLS = "message_id, thread_id, from_addr, category, job_id, received_at, reply_state, replied_at, notified_at, moment, direction";
const FULL_COLS = `${MAIL_COLS}, subject, body, confidence`;

/** The employer as the person would know it: the posting's, or else the sender's domain. */
function employerOf(job: any, from: string | null | undefined): string | null {
  if (job?.company) return String(job.company);
  const host = String(from ?? "").split("@")[1]?.replace(/>.*$/, "").trim() ?? "";
  const name = host.split(".").slice(-2, -1)[0] ?? "";
  return name ? name[0]!.toUpperCase() + name.slice(1) : null;
}

/** A send that plainly did not happen (Gmail said no, or is not connected) may be tried again; anything else is not known and is not. */
const knownNotSent = (error: string | undefined) => /Gmail HTTP \d{3}|not connected|could not read the connected address/i.test(String(error ?? ""));

export async function runUrgent(supabase: any, now = new Date(), deps: Deps = {}): Promise<UrgentCounts> {
  const out: UrgentCounts = { state: "done", live: false, looked: 0, recorded: 0, noticed: 0, reminded: 0, acted: 0, superseded: 0, expired: 0, open: 0, booking: 0 };
  // Before the migration there is nowhere to record that a notice was sent, so none is.
  const probe = await supabase.from("urgent_notices").select("id").limit(1);
  if (probe.error) return { ...out, state: "not migrated" };
  out.live = deps.live ?? (await noticesLive(supabase));

  const { data: profile } = await supabase.from("profile").select("*").eq("id", 1).maybeSingle();
  if (!profile) return out;
  const { loadSchedPrefs } = await import("@/lib/schedprefs.server");
  const sched = await loadSchedPrefs(supabase);
  const zone = sched?.timezone || String(profile.timezone ?? "").trim() || "America/New_York";
  const own = String(profile.email ?? "").trim().toLowerCase();
  const speak = profile.notify_moments !== false;
  let prefs: NoticePrefs = cleanNoticePrefs(null);
  try {
    const { data } = await supabase.from("notice_prefs").select("*").limit(1).maybeSingle();
    prefs = cleanNoticePrefs(data);
  } catch {
    /* the defaults */
  }

  const since = new Date(now.getTime() - STALE_DAYS * 24 * HOUR).toISOString();
  // Only what can still be judged (the last 72 hours) is read whole-list; the
  // open notices' own messages are read by id below. Every reading of every
  // mailbox reads this, so it is kept small: the free plan's egress is 5 GB
  // a month for everyone together.
  const judgeSince = new Date(now.getTime() - JUDGE_WITHIN_H * HOUR).toISOString();
  const { data: light, error: mailError } = await supabase.from("emails").select(MAIL_COLS).eq("direction", "in").in("category", ["interview", "offer", "action_needed"]).gte("received_at", judgeSince).order("received_at", { ascending: false }).limit(300);
  if (mailError) return out;
  const mail: any[] = light ?? [];
  out.looked = mail.length;
  const mailOf = new Map<string, any>(mail.map((e: any) => [String(e.message_id), e]));
  /** Whole messages, by id: asked for only as each is needed, and once. */
  const whole = async (ids: string[]): Promise<void> => {
    const want = ids.filter((id) => mailOf.get(id) && mailOf.get(id).body === undefined);
    if (!want.length) return;
    const { data } = await supabase.from("emails").select(FULL_COLS).in("message_id", want).limit(want.length);
    for (const e of data ?? []) mailOf.set(String(e.message_id), { ...mailOf.get(String(e.message_id)), ...e, body: e.body ?? "" });
  };

  const { data: kept } = await supabase.from("urgent_notices").select("*").gte("received_at", new Date(now.getTime() - (STALE_DAYS + 2) * 24 * HOUR).toISOString()).limit(500);
  const noticeOf = new Map<string, any>((kept ?? []).map((n: any) => [String(n.message_id), n]));
  // The open notices' messages older than that, by id (light; their text only when written about).
  {
    const older = [...noticeOf.values()].filter((n: any) => n.state === "open" && !mailOf.has(String(n.message_id))).map((n: any) => String(n.message_id)).slice(0, 200);
    if (older.length) {
      const { data: theirs } = await supabase.from("emails").select(MAIL_COLS).in("message_id", older).eq("direction", "in").in("category", ["interview", "offer", "action_needed"]).gte("received_at", since).limit(older.length);
      for (const e of theirs ?? []) mailOf.set(String(e.message_id), e);
    }
  }

  // 1. Each urgent message recorded, once: judged while it is new.
  const fresh: any[] = [];
  const newSince = now.getTime() - JUDGE_WITHIN_H * HOUR;
  const toJudge = mail.filter((e) => !noticeOf.has(String(e.message_id)) && Date.parse(e.received_at) >= newSince).slice(0, JUDGE_MOST);
  await whole(toJudge.map((e) => String(e.message_id)));
  for (const light_ of toJudge) {
    const e = mailOf.get(String(light_.message_id));
    if (!e || e.body === undefined) continue;
    const u = urgentOf(e, zone, now, own);
    if (!u) continue;
    const told = e.notified_at && TOLD_BY_MOMENTS[String(e.moment ?? "")] === u.kind && speak;
    fresh.push({
      message_id: e.message_id,
      thread_id: e.thread_id ?? null,
      job_id: e.job_id ?? null,
      kind: u.kind,
      asked: u.asked.slice(0, 300),
      action: u.action.slice(0, 300),
      link: u.link,
      link_provider: u.provider,
      due_text: u.dueText ? u.dueText.slice(0, 120) : null,
      due_at: u.dueAt ? u.dueAt.toISOString() : null,
      received_at: e.received_at,
      // A notice moments.server.ts already sent was sent, whatever this pass's own switch says.
      mode: told || out.live ? "live" : "recorded",
      // Every row carries every column. Rows written together are one
      // statement, and a column one row names and another does not is written
      // as NULL for that other: an untold row beside a told one had no
      // email_state (NOT NULL), the whole write was refused, and nothing was
      // ever recorded (production, 30 Nov: 0 rows in a day of readings).
      noticed_at: told ? e.notified_at : null,
      noticed_by: told ? "moment_email" : null,
      email_state: told ? "sent" : "none",
    });
  }
  if (fresh.length) {
    const opts = { onConflict: "user_id,message_id", ignoreDuplicates: true };
    const { error } = await supabase.from("urgent_notices").upsert(fresh, opts);
    let stored = error ? 0 : fresh.length;
    // One the database refuses never keeps the others from being recorded.
    if (error) for (const f of fresh) if (!(await supabase.from("urgent_notices").upsert([f], opts)).error) stored++;
    if (stored) {
      out.recorded = stored;
      const { data: again } = await supabase.from("urgent_notices").select("*").in("message_id", fresh.map((f) => f.message_id)).limit(100);
      for (const n of again ?? []) noticeOf.set(String(n.message_id), n);
    }
  }

  // 1b. Caught up, once a day: a message of the last fourteen days the reader
  // as it is now calls urgent, that has no row because an older reader passed
  // it by (production, 1 Dec: an assessment filed as an interview by the
  // build then live, past its 72 hours before the fix was published, so no
  // reading would ever record it and the accuracy gate held on it). Judged as
  // it would have been when it arrived, recorded only: older than 72 hours,
  // it is never emailed or reminded (below), only shown once notices are on.
  if (now.getUTCHours() === CATCH_UP_HOUR) {
    try {
      const caught = await catchUp(supabase, { now, zone, own, noticeOf, speak, live: out.live });
      out.recorded += caught.length;
      for (const n of caught) noticeOf.set(String(n.message_id), n);
    } catch {
      /* tomorrow */
    }
  }

  let open = [...noticeOf.values()].filter((n) => n.state === "open");
  if (!open.length) return out;

  // A notice whose message is no longer mail that asks anything (filed again
  // as a receipt by the reading above, or removed) is closed: nobody is told
  // or reminded about it.
  {
    const absent = open.filter((n) => !mailOf.has(String(n.message_id)));
    if (absent.length) {
      const { data: there, error: unread } = await supabase.from("emails").select("message_id, category, direction").in("message_id", absent.map((n) => n.message_id)).limit(absent.length);
      if (!unread) {
        const asking = new Set((there ?? []).filter((e: any) => e.direction === "in" && ["interview", "offer", "action_needed"].includes(String(e.category))).map((e: any) => String(e.message_id)));
        for (const n of absent) {
          if (asking.has(String(n.message_id))) continue;
          const { data: closed } = await supabase.from("urgent_notices").update({ state: "superseded", acted_how: "nothing_to_do", acted_at: now.toISOString() }).eq("id", n.id).eq("state", "open").select("id");
          if (closed?.length) {
            n.state = "superseded";
            out.superseded++;
          }
        }
        open = open.filter((n) => n.state === "open");
        if (!open.length) return out;
      }
    }
  }

  // 2. Each open one settled against the conversation as it now stands.
  const threads = [...new Set(open.map((n) => n.thread_id).filter(Boolean))];
  const jobIds = [...new Set(open.map((n) => n.job_id).filter(Boolean))];
  const REL = "message_id, thread_id, job_id, direction, from_addr, received_at, reply_state, replied_at, category, subject, body";
  const { data: inThread } = threads.length ? await supabase.from("emails").select(REL).in("thread_id", threads).gte("received_at", since).limit(400) : { data: [] };
  const { data: aboutJob } = jobIds.length ? await supabase.from("emails").select(REL).in("job_id", jobIds).gte("received_at", since).limit(400) : { data: [] };
  const { data: jobs } = jobIds.length ? await supabase.from("jobs").select("id, title, company, status").in("id", jobIds).limit(200) : { data: [] };
  const jobOf = new Map<string, any>((jobs ?? []).map((j: any) => [String(j.id), j]));
  const assessIds = open.filter((n) => n.kind === "assessment").map((n) => n.message_id);
  const { data: assess } = assessIds.length ? await supabase.from("assessments").select("message_id, status, completed_at").in("message_id", assessIds).limit(100) : { data: [] };
  const assessOf = new Map<string, any>((assess ?? []).map((a: any) => [String(a.message_id), a]));
  const { cleanHolds } = await import("@/lib/availability");
  const booked = cleanHolds(profile.interview_holds, new Date(now.getTime() - 30 * 24 * HOUR)).filter((h) => h.state === "booked").map((h) => ({ ref: h.ref, start: h.start }));

  const answered =
    deps.answered ??
    (async (threadId: string | null, after: string | null) => {
      const { answeredInGmail } = await import("@/lib/gmail.server");
      return answeredInGmail(supabase, threadId, after);
    });
  const related = (n: any): ThreadMail[] => {
    const seen = new Set<string>();
    const rows: ThreadMail[] = [];
    for (const m of [...(inThread ?? []).filter((t: any) => n.thread_id && t.thread_id === n.thread_id), ...(aboutJob ?? []).filter((t: any) => n.job_id && t.job_id === n.job_id)]) {
      if (seen.has(String(m.message_id))) continue;
      seen.add(String(m.message_id));
      rows.push(m);
    }
    return rows;
  };
  const settle = async (n: any, gmail: boolean | null): Promise<boolean> => {
    const e = mailOf.get(String(n.message_id)) ?? { message_id: n.message_id, received_at: n.received_at };
    const rel = related(n);
    const a = assessOf.get(String(n.message_id));
    const st = standing({
      kind: n.kind as UrgentKind,
      message: { ...e, message_id: String(n.message_id) },
      related: rel,
      own,
      answeredInGmail: gmail,
      jobStatus: n.job_id ? jobOf.get(String(n.job_id))?.status ?? null : null,
      booked,
      refs: [n.job_id, n.message_id, ...rel.map((r) => r.message_id)].filter(Boolean).map(String),
      assessmentStatus: a?.status ?? null,
      assessmentCompletedAt: a?.completed_at ?? null,
      dueAt: n.due_at ?? null,
      zone,
      now,
    });
    if (st.state === "open") return false;
    const { data: done } = await supabase.from("urgent_notices").update({ state: st.state, acted_how: st.how, acted_at: st.at.toISOString() }).eq("id", n.id).eq("state", "open").select("id");
    if (done?.length) {
      n.state = st.state;
      out[st.state]++;
    }
    return true;
  };

  // Gmail is asked about a few each pass, in turn, so that an answer written
  // from the person's own mail is seen within a few readings.
  const askable = open.filter((n) => n.thread_id && n.kind !== "assessment").sort((a, b) => String(a.received_at).localeCompare(String(b.received_at)));
  const turn = askable.length ? Math.floor(now.getTime() / (25 * 60_000)) % askable.length : 0;
  const asks = out.live ? GMAIL_ASKS : 2;
  const askNow = new Set(askable.slice(turn, turn + asks).concat(askable.slice(0, Math.max(0, turn + asks - askable.length))).map((n) => n.id));
  for (const n of open) {
    let gmail: boolean | null = null;
    if (askNow.has(n.id)) gmail = await answered(n.thread_id, n.received_at).catch(() => null);
    await settle(n, gmail);
  }

  const still = open.filter((n) => n.state === "open");
  out.open = still.length;
  if (!out.live || !still.length) return out;

  // What a notice says of one message.
  const send =
    deps.send ??
    (async (subject: string, body: string) => {
      const { sendToSelf } = await import("@/lib/gmail.server");
      return sendToSelf(supabase, subject, body).catch((e: unknown) => ({ ok: false, error: String((e as Error)?.message ?? e) }));
    });
  let openTimes: string | null | undefined;
  const timesOpen = async (): Promise<string | null> => {
    if (openTimes !== undefined) return openTimes;
    try {
      const { cleanSlots, offerable } = await import("@/lib/availability");
      const { narrowSlots, offerOptions } = await import("@/lib/schedprefs");
      const { sayTimes } = await import("@/lib/calendar.server");
      const holds = cleanHolds(profile.interview_holds, now);
      const times = offerable(narrowSlots(cleanSlots(profile.availability_slots), sched), [], holds, { now, zone, kind: null, ...offerOptions(sched, holds, zone) });
      openTimes = times.length ? sayTimes(times.map((t) => t.start), zone) : null;
    } catch {
      openTimes = null;
    }
    return openTimes;
  };
  const { data: bookings } = await supabase.from("booking_requests").select("message_id, state").in("message_id", still.map((n) => n.message_id)).limit(100).then((r: any) => r, () => ({ data: [] }));
  const bookingOf = new Map<string, string>((bookings ?? []).map((b: any) => [String(b.message_id), String(b.state)]));
  const letter = async (n: any, reminder: 0 | 1 | 2) => {
    await whole([String(n.message_id)]);
    const e = mailOf.get(String(n.message_id));
    const job = n.job_id ? jobOf.get(String(n.job_id)) : null;
    const u: Pick<Urgent, "kind" | "asked" | "action" | "link" | "dueText"> & { dueAt: string | null } = { kind: n.kind, asked: n.asked, action: n.action, link: n.link ?? null, dueText: n.due_text ?? null, dueAt: n.due_at ?? null };
    return noticeEmail({
      urgent: u,
      employer: employerOf(job, e?.from_addr),
      role: job?.title ?? null,
      from: e?.from_addr ?? null,
      subject: e?.subject ?? null,
      body: e?.body ?? null,
      zone,
      receivedAt: new Date(n.received_at),
      now,
      reminder,
      allowed: prefs.reminders,
      drafted: e?.reply_state === "draft",
      openTimes: n.kind === "scheduling_link" || n.kind === "interview_request" ? await timesOpen() : null,
      bookingUncertain: bookingOf.get(String(n.message_id)) === "uncertain",
    });
  };

  // 3. The first notice, once.
  let sentNow = 0;
  for (const n of still) {
    if (n.noticed_at) continue;
    const e = mailOf.get(String(n.message_id));
    // A send that never finished is not made again: it counts as shown, not as emailed.
    if (n.email_state === "sending") {
      if (now.getTime() - Date.parse(n.updated_at ?? n.recorded_at) > 10 * 60_000) {
        await supabase.from("urgent_notices").update({ email_state: "failed", noticed_at: now.toISOString(), noticed_by: "feed", mode: "live" }).eq("id", n.id).eq("email_state", "sending");
      }
      continue;
    }
    if (!speak || !prefs.immediate) {
      const { data: shown } = await supabase.from("urgent_notices").update({ email_state: "off", noticed_at: now.toISOString(), noticed_by: "feed", mode: "live" }).eq("id", n.id).is("noticed_at", null).select("id");
      if (shown?.length) out.noticed++;
      continue;
    }
    // What moments.server.ts tells, it tells with its fuller brief: left to it while it still may.
    const byMoments = Object.values(TOLD_BY_MOMENTS).includes(n.kind);
    if (byMoments && e) {
      if (e.notified_at && TOLD_BY_MOMENTS[String(e.moment ?? "")] === n.kind) {
        await supabase.from("urgent_notices").update({ email_state: "sent", noticed_at: e.notified_at, noticed_by: "moment_email", mode: "live" }).eq("id", n.id).is("noticed_at", null);
        continue;
      }
      if (!e.notified_at && now.getTime() - Date.parse(e.received_at) < MOMENTS_WINDOW_H * HOUR) continue;
    }
    // Emailed only while it is news. An older one (the backlog recorded while
    // notices were not live, above all) is shown in the panel, never emailed
    // and never reminded: switching notices on cannot flood the person.
    if (!(now.getTime() - Date.parse(n.received_at) <= EMAIL_WITHIN_H * HOUR)) {
      const { data: shown } = await supabase.from("urgent_notices").update({ email_state: "off", noticed_at: now.toISOString(), noticed_by: "feed", mode: "live" }).eq("id", n.id).eq("email_state", "none").is("noticed_at", null).select("id");
      if (shown?.length) {
        n.noticed_at = now.toISOString();
        n.noticed_by = "feed";
        n.email_state = "off";
        out.noticed++;
      }
      continue;
    }
    if (sentNow >= MOST) continue;
    // Claimed before it is sent: of two passes at once, one sends.
    const { data: mine } = await supabase.from("urgent_notices").update({ email_state: "sending", mode: "live" }).eq("id", n.id).eq("email_state", "none").is("noticed_at", null).select("id");
    if (!mine?.length) continue;
    const mailOut = await letter(n, 0);
    const r = await send(mailOut.subject, mailOut.body);
    sentNow++;
    if (r.ok) {
      await supabase.from("urgent_notices").update({ email_state: "sent", noticed_at: now.toISOString(), noticed_by: "email" }).eq("id", n.id);
      n.noticed_at = now.toISOString();
      out.noticed++;
    } else if (knownNotSent(r.error)) {
      await supabase.from("urgent_notices").update({ email_state: "none" }).eq("id", n.id).eq("email_state", "sending");
    } else {
      await supabase.from("urgent_notices").update({ email_state: "failed", noticed_at: now.toISOString(), noticed_by: "feed" }).eq("id", n.id);
    }
  }

  // 4. A reminder where it is still open, the person allows one, and Gmail
  //    does not show them having answered from their own mail.
  if (speak) {
    for (const n of still) {
      if (sentNow >= MOST) break;
      if (n.state !== "open") continue;
      const which = reminderDue(n, prefs, zone, now);
      if (!which) continue;
      if (n.thread_id) {
        const gmail = await answered(n.thread_id, n.received_at).catch(() => null);
        if (gmail === true && (await settle(n, true))) continue;
      }
      // Counted before it is sent: a reminder whose send is not known is still one of the two.
      const { data: mine } = await supabase.from("urgent_notices").update({ reminders: which, last_reminded_at: now.toISOString() }).eq("id", n.id).eq("state", "open").eq("reminders", which - 1).select("id");
      if (!mine?.length) continue;
      const mailOut = await letter(n, which);
      const r = await send(mailOut.subject, mailOut.body);
      sentNow++;
      if (r.ok) out.reminded++;
    }
  }

  // 5. A booking request, where the person switched it on (booking.server.ts decides; the database refuses the rest).
  try {
    const { requestBookings, tellBookings } = await import("@/lib/booking.server");
    const links = still.filter((n) => n.state === "open" && n.kind === "scheduling_link");
    if (links.length && sched?.book_from_links === true) await whole(links.map((n) => String(n.message_id)));
    out.booking = await requestBookings(supabase, links, { profile, sched, zone, now, mailOf });
    // What became of each booking the runner worked on, told once.
    if (speak) await tellBookings(supabase, { zone, now, send });
  } catch {
    out.booking = 0;
  }
  return out;
}

/** What the person did about a notice themselves, from the panel: done, or set aside. Their own row only. */
/**
 * The catch-up (1b above): messages of the last STALE_DAYS, past the 72
 * hours a reading judges, with no row, judged by the reader as it is now as
 * they would have been when they arrived; each urgent one recorded once
 * (mode recorded unless notices are live; never emailed: older than
 * EMAIL_WITHIN_H). Light columns first; whole messages only for those with
 * no row, CATCH_UP_MOST a day.
 */
export async function catchUp(
  supabase: any,
  ctx: { now: Date; zone: string; own: string; noticeOf: Map<string, any>; speak?: boolean; live?: boolean },
): Promise<any[]> {
  const { now, zone, own, noticeOf } = ctx;
  const from = new Date(now.getTime() - STALE_DAYS * 24 * HOUR).toISOString();
  const to = new Date(now.getTime() - JUDGE_WITHIN_H * HOUR).toISOString();
  const { data: light, error } = await supabase
    .from("emails")
    .select("message_id, received_at")
    .eq("direction", "in")
    .in("category", ["interview", "offer", "action_needed"])
    .gte("received_at", from)
    .lt("received_at", to)
    .order("received_at", { ascending: false })
    .limit(300);
  if (error) return [];
  const want = (light ?? []).map((e: any) => String(e.message_id)).filter((id: string) => !noticeOf.has(id));
  if (!want.length) return [];
  // Rows of messages older than the window the pass keeps in memory.
  const { data: have } = await supabase.from("urgent_notices").select("message_id").in("message_id", want.slice(0, 300)).limit(300);
  const known = new Set((have ?? []).map((n: any) => String(n.message_id)));
  const ids = want.filter((id: string) => !known.has(id)).slice(0, CATCH_UP_MOST);
  if (!ids.length) return [];
  const { data: whole } = await supabase.from("emails").select(FULL_COLS).in("message_id", ids).limit(ids.length);
  const rows: any[] = [];
  for (const e of whole ?? []) {
    const arrived = new Date(String(e.received_at ?? ""));
    if (Number.isNaN(arrived.getTime())) continue;
    const u = urgentOf({ ...e, body: e.body ?? "" }, zone, arrived, own);
    if (!u) continue;
    const told = e.notified_at && TOLD_BY_MOMENTS[String(e.moment ?? "")] === u.kind && ctx.speak;
    rows.push({
      message_id: e.message_id,
      thread_id: e.thread_id ?? null,
      job_id: e.job_id ?? null,
      kind: u.kind,
      asked: u.asked.slice(0, 300),
      action: u.action.slice(0, 300),
      link: u.link,
      link_provider: u.provider,
      due_text: u.dueText ? u.dueText.slice(0, 120) : null,
      due_at: u.dueAt ? u.dueAt.toISOString() : null,
      received_at: e.received_at,
      mode: told || ctx.live ? "live" : "recorded",
      noticed_at: told ? e.notified_at : null,
      noticed_by: told ? "moment_email" : null,
      email_state: told ? "sent" : "none",
    });
  }
  if (!rows.length) return [];
  const opts = { onConflict: "user_id,message_id", ignoreDuplicates: true };
  const { error: refused } = await supabase.from("urgent_notices").upsert(rows, opts);
  const kept: any[] = [];
  if (!refused) kept.push(...rows);
  else for (const r of rows) if (!(await supabase.from("urgent_notices").upsert([r], opts)).error) kept.push(r);
  if (!kept.length) return [];
  const { data: again } = await supabase.from("urgent_notices").select("*").in("message_id", kept.map((r) => r.message_id)).limit(100);
  return again ?? [];
}

export async function markNotice(supabase: any, id: string, how: "done" | "dismiss"): Promise<{ ok: boolean; said: string }> {
  const now = new Date().toISOString();
  const { data, error } = await supabase
    .from("urgent_notices")
    .update(how === "done" ? { state: "acted", acted_how: "done_by_person", acted_at: now } : { state: "dismissed", acted_how: "dismissed", acted_at: now })
    .eq("id", id)
    .eq("state", "open")
    .select("id");
  if (error) return { ok: false, said: "That could not be saved." };
  if (!data?.length) return { ok: false, said: "It is not open any more; nothing was changed." };
  return { ok: true, said: how === "done" ? "Marked done. No more reminders for this one." : "Set aside. No more reminders for this one." };
}

export type NoticeSettings = {
  /** False until the database has notices (migration 20261130220000). */
  ready: boolean;
  /** Whether notices are being sent at all yet (the owner's switch); false means they are only being counted. */
  live: boolean;
  /** The master switch for every email this system sends you (profile.notify_moments). */
  emails: boolean;
  prefs: NoticePrefs;
  says: { title: string; summary: string; will: string[]; never: string[] };
  /** What is open now, newest first. */
  open: Array<{ id: string; kind: string; asked: string; action: string; link: string | null; dueText: string | null; dueAt: string | null; receivedAt: string; noticedAt: string | null; reminders: number; employer: string | null; role: string | null }>;
};

export const NOTICE_COPY = {
  title: "Immediate notices",
  summary: "When an employer asks for an interview, sends a link to pick a time, or asks for something by a deadline, you are told at once, and reminded if it is still unanswered.",
  will: [
    "Email you, from your own Gmail to your own address, the moment the message is read (the mailbox is read about every half hour)",
    "Say what is asked, by when, and the one thing to do, with their email beneath",
    "Put it at the top of your activity feed until it is answered",
    "Remind you 12 hours later if it is still unanswered, and once more a day after that",
  ],
  never: ["Send anything to the employer", "Send more than three messages about one email", "Remind you once you have answered, booked, or marked it done"],
};

export async function readNotices(supabase: any): Promise<NoticeSettings> {
  const probe = await supabase.from("urgent_notices").select("id, kind, asked, action, link, due_text, due_at, received_at, noticed_at, reminders, job_id, message_id").eq("state", "open").order("received_at", { ascending: false }).limit(50);
  const ready = !probe.error;
  const live = ready ? await noticesLive(supabase) : false;
  const { data: profile } = await supabase.from("profile").select("notify_moments").limit(1).maybeSingle();
  let prefs = cleanNoticePrefs(null);
  if (ready) {
    const { data } = await supabase.from("notice_prefs").select("*").limit(1).maybeSingle();
    prefs = cleanNoticePrefs(data);
  }
  const rows: any[] = ready && live ? (probe.data ?? []) : [];
  const jobIds = [...new Set(rows.map((r) => r.job_id).filter(Boolean))];
  const { data: jobs } = jobIds.length ? await supabase.from("jobs").select("id, title, company").in("id", jobIds).limit(100) : { data: [] };
  const jobOf = new Map<string, any>((jobs ?? []).map((j: any) => [String(j.id), j]));
  return {
    ready,
    live,
    emails: profile?.notify_moments !== false,
    prefs,
    says: NOTICE_COPY,
    open: rows.map((r) => ({
      id: String(r.id),
      kind: String(r.kind),
      asked: String(r.asked ?? ""),
      action: String(r.action ?? ""),
      link: r.link ?? null,
      dueText: r.due_text ?? null,
      dueAt: r.due_at ?? null,
      receivedAt: String(r.received_at),
      noticedAt: r.noticed_at ?? null,
      reminders: Number(r.reminders) || 0,
      employer: r.job_id ? jobOf.get(String(r.job_id))?.company ?? null : null,
      role: r.job_id ? jobOf.get(String(r.job_id))?.title ?? null : null,
    })),
  };
}

/** Save the person's notice settings (their own row). */
export async function saveNoticePrefs(supabase: any, input: Partial<Record<keyof NoticePrefs, unknown>>): Promise<{ ok: boolean; error?: string }> {
  const { data: row, error } = await supabase.from("notice_prefs").select("*").limit(1).maybeSingle();
  if (error) return { ok: false, error: "Notice settings are not set up yet." };
  const was = cleanNoticePrefs(row);
  const patch: Record<string, unknown> = {};
  if (typeof input.immediate === "boolean") patch["immediate"] = input.immediate;
  if (typeof input.assessment_reminders === "boolean") patch["assessment_reminders"] = input.assessment_reminders;
  if (input.reminders !== undefined) {
    const n = Math.round(Number(input.reminders));
    if (!(n >= 0 && n <= 2)) return { ok: false, error: "Reminders: none, one or two." };
    patch["reminders"] = n;
  }
  if (input.quiet_from !== undefined || input.quiet_to !== undefined) {
    const from = input.quiet_from === null ? null : Math.round(Number(input.quiet_from ?? was.quiet_from));
    const to = input.quiet_to === null ? null : Math.round(Number(input.quiet_to ?? was.quiet_to));
    if (from === null || to === null) {
      patch["quiet_from"] = null;
      patch["quiet_to"] = null;
    } else {
      if (!(from >= 0 && from <= 1439 && to >= 0 && to <= 1439)) return { ok: false, error: "Quiet hours are times of day." };
      patch["quiet_from"] = from;
      patch["quiet_to"] = to;
    }
  }
  if (!Object.keys(patch).length) return { ok: true };
  const { data: changed, error: e1 } = await supabase.from("notice_prefs").update(patch).not("user_id", "is", null).select("user_id");
  if (e1) return { ok: false, error: "The settings could not be saved." };
  if (!changed?.length) {
    const { error: e2 } = await supabase.from("notice_prefs").insert(patch);
    if (e2) {
      const { error: e3 } = await supabase.from("notice_prefs").update(patch).not("user_id", "is", null);
      if (e3) return { ok: false, error: "The settings could not be saved." };
    }
  }
  return { ok: true };
}
