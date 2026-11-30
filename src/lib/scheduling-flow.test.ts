/* eslint-disable @typescript-eslint/no-explicit-any */
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { Slot } from "./availability";
import { COMMS_DEFAULTS, fakeDb as rawDb } from "./fakedb.testkit";

// Automatic interview scheduling, end to end, against an in-memory database:
// the person's explicit authorisation (reply_switches.scheduling, autopilot,
// auto-reply), their stated availability, their calendar's free/busy and
// their scheduling preferences. An employer asks for availability -> a reply
// offering only acceptable times, held; the employer picks one -> a reply
// confirming exactly that one -> booked once, the others let go. Nothing is
// committed beyond the time; nothing is offered twice; a link to book is
// never acted on. Made-up mail; nothing is sent anywhere.
let busy: Array<{ start: string; end: string }> | null = [];
vi.mock("@/lib/calendar.server", () => ({ busyBetween: async () => busy, sayTimes: (ts: Date[]) => ts.map((t) => t.toISOString()).join(", ") }));

const { planReply, bookConfirmed } = await import("./replyplan.server");
const { requestBookings } = await import("./booking.server");

const fakeDb = (tables: Record<string, any[]>) => rawDb(tables, { defaults: COMMS_DEFAULTS });
const ZONE = "America/New_York";
const NOW = new Date("2026-12-01T15:00:00Z"); // Tuesday 1 December, 10:00 in New York
const ALL: Slot["kinds"] = ["in_person", "phone", "virtual"];
const WINDOWS: Slot[] = ["2026-12-02", "2026-12-03", "2026-12-04"].map((day) => ({ day, from: 540, to: 1020, kinds: ALL }));
const job = { id: "job-1", company: "Northwind Retail", title: "Store Associate", status: "applied" };
const otherHold = { start: "2026-12-03T15:00:00.000Z", end: "2026-12-03T16:00:00.000Z", kind: "phone", ref: "job-9", state: "offered" };
const profile = () => ({ id: 1, full_name: "Sam Sample", phone: "(732) 555-0100", timezone: ZONE, autopilot: true, auto_reply: true, availability_slots: WINDOWS, interview_holds: [otherHold] });
const on = { acknowledge: false, scheduling: true, verified_facts: false, interview_details: false, follow_up: false, offer_details: false };
const msg = (id: string, body: string, h = 0) => ({ message_id: id, thread_id: "t1", from_addr: "jordan.lee@northwind-retail.test", subject: "Interview", body, category: "interview", kind: "interview_invitation", confidence: "high", received_at: new Date(NOW.getTime() + h * 3_600_000).toISOString() });
const hourIn = (iso: string) => Number(new Intl.DateTimeFormat("en-US", { timeZone: ZONE, hour: "numeric", hour12: false }).format(new Date(iso)));
const weekdayIn = (iso: string) => new Intl.DateTimeFormat("en-US", { timeZone: ZONE, weekday: "short" }).format(new Date(iso));
// Words that would commit the person to more than a time.
const COMMITS = /\b(?:accept|agree to|salary|pay rate|compensation|start (?:date|on)|sign|relocat|background check|references?|guarantee)\b/i;

describe("automatic interview scheduling, end to end", () => {
  beforeEach(() => {
    // Wednesday 10:00-12:00 is busy on the calendar.
    busy = [{ start: "2026-12-02T15:00:00Z", end: "2026-12-02T17:00:00Z" }];
  });

  it("asked for availability: offers only acceptable times, holds them, commits to nothing else; the employer picks one: confirms exactly it, books it once, lets the others go; never twice", async () => {
    const prefs = [{ earliest_min: 600, latest_min: 960, days: ["wed", "thu", "fri"], min_notice_hours: 24, gap_minutes: 30 }];
    const db = fakeDb({ scheduling_prefs: prefs, profile: [profile()], emails: [], reply_switches: [on] });

    // 1. The employer asks when the person is free.
    const ask = msg("m1", "Hi Sam, we would like to interview you for the Store Associate role. Could you share your availability over the next few days?");
    const offer = await planReply(db, { email: ask, job, profile: profile(), switches: on, now: NOW });
    expect(offer).toMatchObject({ kind: "scheduling", auto: true, mode: "propose" });
    const times = offer.times ?? [];
    expect(times.length).toBeGreaterThan(0);
    for (const t of times) {
      // Inside the stated windows and the preferences (10:00 to 16:00, Wed-Fri), with the notice and clear of the calendar and of the other employer's hold.
      expect(["Wed", "Thu", "Fri"]).toContain(weekdayIn(t));
      expect(hourIn(t)).toBeGreaterThanOrEqual(10);
      expect(hourIn(t)).toBeLessThan(16);
      expect(Date.parse(t) - NOW.getTime()).toBeGreaterThanOrEqual(24 * 3_600_000);
      expect(Date.parse(t) >= Date.parse("2026-12-02T14:30:00Z") && Date.parse(t) < Date.parse("2026-12-02T17:30:00Z")).toBe(false);
      expect(Math.abs(Date.parse(t) - Date.parse(otherHold.start)) >= 90 * 60_000).toBe(true);
    }
    expect(offer.draft).toContain("I am available");
    expect(offer.draft ?? "").not.toMatch(COMMITS);
    // Held for this employer; the other employer's hold kept.
    const held = () => (db.tables["profile"]![0].interview_holds as any[]) ?? [];
    expect(held().filter((h) => h.ref === "job-1").map((h) => h.start).sort()).toEqual([...times].map((t) => new Date(t).toISOString()).sort());
    expect(held().some((h) => h.ref === "job-9")).toBe(true);

    // 2. The offer goes; asked again in the same conversation, nothing is offered twice.
    db.tables["emails"]!.push({ ...ask, direction: "in", reply_by: "auto", reply_kind: "scheduling", reply_plan: { kind: "scheduling", mode: "propose", times, ref: "job-1" }, reply_state: "sent", replied_at: NOW.toISOString() });
    const twice = await planReply(db, { email: msg("m2", "Hi Sam, just checking: could you share your availability for an interview?", 2), job, profile: { ...profile(), interview_holds: held() }, switches: on, now: new Date(NOW.getTime() + 2 * 3_600_000) });
    expect(twice).toMatchObject({ auto: false, why: "times were offered in this conversation already" });

    // 3. The employer picks one of the offered times: confirmed, exactly that one.
    // (The last offered: the first may by now be inside the 24 hours of notice the person asked for.)
    const pick = new Date(times[times.length - 1]!);
    const said = new Intl.DateTimeFormat("en-US", { timeZone: ZONE, weekday: "long", month: "long", day: "numeric", hour: "numeric", minute: "2-digit" }).format(pick).replace(/ at /, " at ");
    const pickMail = msg("m3", `Thanks Sam. Let's do ${said} Eastern for a 30-minute phone interview. Does that work?`, 3);
    const confirm = await planReply(db, { email: pickMail, job, profile: { ...profile(), interview_holds: held() }, switches: on, now: new Date(NOW.getTime() + 3 * 3_600_000) });
    expect(confirm, confirm.why).toMatchObject({ kind: "scheduling", auto: true, mode: "confirm" });
    expect(confirm.times).toEqual([pick.toISOString()]);
    expect(confirm.draft ?? "").not.toMatch(COMMITS);

    // 4. Once its reply has gone: booked, the others let go; done again, nothing changes.
    const sentConfirm = { message_id: "m3", reply_plan: { kind: "scheduling", mode: "confirm", times: confirm.times, minutes: 30, ref: "job-1" } };
    expect(await bookConfirmed(db, sentConfirm, NOW)).toBe(true);
    const mine = () => held().filter((h) => h.ref === "job-1");
    expect(mine()).toEqual([expect.objectContaining({ start: pick.toISOString(), state: "booked" })]);
    expect(held().some((h) => h.ref === "job-9")).toBe(true);
    await bookConfirmed(db, sentConfirm, NOW);
    expect(mine()).toHaveLength(1);
  });

  it("nothing automatic without the person's own switch, a readable calendar or stated availability; a scheduling link is never booked while booking from links is off", async () => {
    const ask = msg("m1", "Hi Sam, could you share your availability for an interview this week?");
    const db = () => fakeDb({ scheduling_prefs: [], profile: [profile()], emails: [], reply_switches: [on] });
    expect(await planReply(db(), { email: ask, job, profile: profile(), switches: { ...on, scheduling: false }, now: NOW })).toMatchObject({ auto: false });
    expect(await planReply(db(), { email: ask, job, profile: { ...profile(), autopilot: false }, switches: on, now: NOW })).toMatchObject({ auto: false });
    busy = null;
    expect(await planReply(db(), { email: ask, job, profile: profile(), switches: on, now: NOW })).toMatchObject({ auto: false, why: "the calendar's free/busy could not be read" });
    busy = [];
    expect(await planReply(db(), { email: ask, job, profile: { ...profile(), availability_slots: [], availability: "flexible" }, switches: on, now: NOW })).toMatchObject({ auto: false });
    // A link to pick a time, with every switch but the booking one on: no booking request is filed.
    const d = fakeDb({ scheduling_prefs: [{ book_from_links: false }], profile: [profile()], emails: [], reply_switches: [on], booking_requests: [] });
    const n = { id: "n1", message_id: "m9", job_id: "job-1", kind: "scheduling_link", link: "https://calendly.com/northwind/interview", link_provider: "calendly", state: "open" };
    const filed = await requestBookings(d, [n], { profile: profile(), sched: { book_from_links: false } as any, zone: ZONE, now: NOW, mailOf: new Map() });
    expect(filed).toBe(0);
    expect(d.tables["booking_requests"]).toEqual([]);
  });
});
