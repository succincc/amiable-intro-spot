/* eslint-disable @typescript-eslint/no-explicit-any */
// ============================================================================
// booking.server.ts — asking for an interview time to be booked through an
// employer's scheduling link, for somebody who has switched that on.
//
// NOT LIVE AS SHIPPED. A request is only a row (booking_requests, migration
// 20261130221000). Nothing opens a page unless the runner's own switch is set
// and the page's provider is on its allow-list (booklink.mjs; as shipped the
// switch is off and the list is empty), so every scheduling link still comes
// to the person, who picks.
//
// A request is filed only when every one of these holds; otherwise the
// person picks, exactly as before:
//   - their "arrange interview times" switch is on, with autopilot and
//     auto-reply (the same three every automatic reply needs);
//   - their "book from links" sub-switch is on (scheduling_prefs);
//   - the link is a plain public booking page of a kind the flow is designed
//     for (schedlink.ts designedFor): never a page that needs their sign-in,
//     never a chat, never an employer system's page made for them alone;
//   - their calendar's free/busy could be read, and they have stated
//     availability;
//   - at least one time is acceptable: inside that availability and their
//     preferences, free, held for nobody else (schedprefs.ts
//     acceptableStarts).
// The acceptable times go into the request and are good for two hours; the
// database refuses any other time, and refuses the request itself for a
// person whose switches are not both on.
// ============================================================================

import { designedFor, schedProviderOf } from "@/lib/schedlink";
import { acceptableStarts, type SchedPrefs } from "@/lib/schedprefs";

const HOUR = 3_600_000;
/** How long the acceptable times stand before free/busy is read again. */
export const FRESH_HOURS = 2;

type Ctx = { profile: any; sched: SchedPrefs | null; zone: string; now: Date; mailOf: Map<string, any> };

/** The times one person may be booked into for one message, or why there are none. */
export async function acceptableFor(supabase: any, ctx: Ctx, n: { message_id: string; job_id?: string | null }, text: string): Promise<{ ok: true; starts: Date[]; minutes: number } | { ok: false; why: string }> {
  const { cleanSlots, cleanHolds, kindOf } = await import("@/lib/availability");
  const { busyBetween } = await import("@/lib/calendar.server");
  const { minutesOf, statedWindow, windowSlots } = await import("@/lib/replykind");
  const busy = await busyBetween(supabase, ctx.now, new Date(ctx.now.getTime() + 21 * 24 * HOUR));
  if (!busy) return { ok: false, why: "the calendar's free/busy could not be read" };
  const marked = cleanSlots(ctx.profile?.availability_slots);
  const stated = marked.length ? null : statedWindow(ctx.profile?.availability);
  if (!marked.length && !stated) return { ok: false, why: "no availability stated" };
  const windows = marked.length ? marked : windowSlots(stated!, ctx.zone, ctx.now, 21);
  const { data: fresh, error } = await supabase.from("profile").select("interview_holds").limit(1).maybeSingle();
  if (error) return { ok: false, why: "the times held could not be read" };
  const mine = new Set([n.job_id, n.message_id].filter(Boolean).map(String));
  const holds = cleanHolds(fresh?.interview_holds ?? ctx.profile?.interview_holds, ctx.now);
  if (holds.some((h) => mine.has(h.ref) && h.state === "booked")) return { ok: false, why: "an interview is booked with this employer already" };
  const minutes = minutesOf(text);
  const starts = acceptableStarts(windows, busy, holds.filter((h) => !mine.has(h.ref)), ctx.sched, { now: ctx.now, zone: ctx.zone, minutes, format: kindOf(text), days: 14, most: 300 });
  return starts.length ? { ok: true, starts, minutes } : { ok: false, why: "no time is open inside the availability" };
}

/**
 * A booking request for each open scheduling-link notice that may have one,
 * and fresh acceptable times for requests that are waiting on stale ones.
 * Returns how many were filed or refreshed.
 */
export async function requestBookings(supabase: any, notices: Array<{ message_id: string; job_id?: string | null; link?: string | null }>, ctx: Ctx): Promise<number> {
  if (ctx.sched?.book_from_links !== true) return 0;
  if (!(ctx.profile?.autopilot === true && ctx.profile?.auto_reply === true)) return 0;
  const { loadSwitches } = await import("@/lib/replyplan.server");
  const { switches } = await loadSwitches(supabase);
  if (switches?.scheduling !== true) return 0;
  const wanted = notices.filter((n) => n.link && designedFor(schedProviderOf(n.link)));
  if (!wanted.length) return 0;
  const { data: have, error } = await supabase.from("booking_requests").select("id, message_id, state, valid_until").in("message_id", wanted.map((n) => n.message_id)).limit(100);
  // Before the migration there is nowhere to ask.
  if (error) return 0;
  const haveOf = new Map<string, any>((have ?? []).map((b: any) => [String(b.message_id), b]));
  let done = 0;
  for (const n of wanted.slice(0, 3)) {
    const was = haveOf.get(String(n.message_id));
    const stale = was && was.state === "requested" && (!was.valid_until || Date.parse(was.valid_until) < ctx.now.getTime() + 20 * 60_000);
    if (was && !stale) continue;
    const e = ctx.mailOf.get(String(n.message_id));
    const got = await acceptableFor(supabase, ctx, n, `${e?.subject ?? ""}\n${e?.body ?? ""}`);
    if (!got.ok) continue;
    const times = { acceptable: got.starts.map((d) => Math.round(d.getTime() / 1000)), minutes: got.minutes, valid_until: new Date(ctx.now.getTime() + FRESH_HOURS * HOUR).toISOString() };
    const r = was
      ? await supabase.from("booking_requests").update(times).eq("id", was.id).eq("state", "requested").select("id")
      : await supabase.from("booking_requests").insert({ message_id: n.message_id, job_id: n.job_id ?? null, link: n.link, provider: schedProviderOf(n.link)!.key, ...times }).select("id");
    if (!r.error && r.data?.length) done++;
  }
  return done;
}

/**
 * What became of each booking the runner worked on, told to the person
 * once: booked (with the time), stopped (it is theirs to pick, and why), or
 * uncertain (to be checked before anything else is done). To their own
 * address only. Returns how many were told.
 */
export async function tellBookings(supabase: any, ctx: { zone: string; now: Date; send: (subject: string, body: string) => Promise<{ ok: boolean }> }): Promise<number> {
  const { data: rows, error } = await supabase.from("booking_requests").select("id, message_id, job_id, link, state, slot_start, stop_reason, evidence, updated_at").in("state", ["booked", "stopped", "uncertain"]).gte("updated_at", new Date(ctx.now.getTime() - 3 * 24 * HOUR).toISOString()).limit(20);
  if (error || !rows?.length) return 0;
  const { sayWhen } = await import("@/lib/moments");
  let told = 0;
  for (const b of rows) {
    if (b.evidence?.told_at) continue;
    const { data: job } = b.job_id ? await supabase.from("jobs").select("title, company").eq("id", b.job_id).maybeSingle() : { data: null };
    const about = [job?.company, job?.title].filter(Boolean).join(" - ") || "an employer";
    const when = b.slot_start ? sayWhen(new Date(b.slot_start), ctx.zone) : null;
    const [subject, lines] =
      b.state === "booked"
        ? [`ApplyNow: interview time booked from their link, ${when} - ${about}`, [`A time was booked for you on the employer's scheduling page: ${when}.`, "It is inside the availability you set and was free on your calendar. The employer's own confirmation will follow by email; the interview goes on your calendar when it does.", `The page: ${b.link}`]]
        : b.state === "uncertain"
          ? [`ApplyNow: check this booking - ${about}`, [`A time (${when ?? "not recorded"}) was chosen on the employer's scheduling page and Confirm was pressed, but the page did not show that it went through.`, "It is not tried again. Look for the employer's confirmation email, or open the page and see, before you pick another time.", `The page: ${b.link}`]]
          : [`ApplyNow: pick this interview time yourself - ${about}`, [`The employer's scheduling page could not be completed for you${b.stop_reason ? `: ${String(b.stop_reason).slice(0, 160)}` : ""}.`, "Nothing was booked and nothing was sent. Open the link and pick a time.", `The page: ${b.link}`]];
    const sent = await ctx.send(String(subject).slice(0, 150), [...(lines as string[]), "", "This was sent only to you."].join("\n\n"));
    if (!sent.ok) continue;
    await supabase.from("booking_requests").update({ evidence: { ...(b.evidence ?? {}), told_at: ctx.now.toISOString() } }).eq("id", b.id);
    told++;
  }
  return told;
}
