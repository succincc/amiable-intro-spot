/* eslint-disable @typescript-eslint/no-explicit-any */
import { beforeEach, describe, expect, it, vi } from "vitest";

import { offerable, type Hold, type Slot } from "./availability";
import { COMMS_DEFAULTS, fakeDb as rawDb } from "./fakedb.testkit";
import { acceptableStarts, allows, BOOK_LINKS_COPY, cleanPrefs, dayLoad, DEFAULT_PREFS, narrowSlots, offerOptions, validatePrefs, weekdayOf, zoneFor, type SchedPrefs } from "./schedprefs";

// The calendar's free/busy is a stand-in: nothing is asked of Google here.
let busy: Array<{ start: string; end: string }> | null = [];
vi.mock("@/lib/calendar.server", () => ({ busyBetween: async () => busy, sayTimes: (ts: Date[]) => ts.map((t) => t.toISOString()).join(", ") }));

const { loadSchedPrefs, readScheduling, saveScheduling } = await import("./schedprefs.server");
const { planReply } = await import("./replyplan.server");
const { acceptableFor, requestBookings } = await import("./booking.server");

const fakeDb = (tables: Record<string, any[]>, opts: Parameters<typeof rawDb>[1] = {}) => rawDb(tables, { defaults: COMMS_DEFAULTS, ...opts });
const ZONE = "America/New_York";
const NOW = new Date("2026-12-01T15:00:00Z"); // Tuesday 1 December, 10:00 in New York
const ALL: Slot["kinds"] = ["in_person", "phone", "virtual"];
// Marked windows: Wed 2, Thu 3, Fri 4 and Sat 5 December, 8:00 to 18:00.
const WINDOWS: Slot[] = ["2026-12-02", "2026-12-03", "2026-12-04", "2026-12-05"].map((day) => ({ day, from: 480, to: 1080, kinds: ALL }));
const prefs = (over: Partial<SchedPrefs> = {}): SchedPrefs => ({ ...DEFAULT_PREFS, ...over });
const ny = (day: string, hhmm: string) => new Date(`${day}T${hhmm}:00-05:00`);

describe("scheduling preferences only ever narrow", () => {
  it("with none saved, nothing changes", () => {
    expect(narrowSlots(WINDOWS, null)).toBe(WINDOWS);
    expect(offerOptions(null, [], ZONE)).toEqual({});
    expect(cleanPrefs(null)).toBeNull();
    expect(cleanPrefs({ earliest_min: "nine" })).toBeNull();
    expect(zoneFor(null, "America/Chicago")).toBe("America/Chicago");
    expect(zoneFor(null, "")).toBe("America/New_York");
    expect(zoneFor(prefs({ timezone: "America/Denver" }), "America/Chicago")).toBe("America/Denver");
  });

  it("windows are cut to the person's days and hours, never widened", () => {
    const cut = narrowSlots(WINDOWS, prefs({ earliest_min: 600, latest_min: 960, days: ["wed", "fri"] }));
    expect(cut).toEqual([
      { day: "2026-12-02", from: 600, to: 960, kinds: ALL },
      { day: "2026-12-04", from: 600, to: 960, kinds: ALL },
    ]);
    // Hours wider than the window add nothing to it.
    expect(narrowSlots(WINDOWS, prefs({ earliest_min: 0, latest_min: 1440, days: ["wed"] }))).toEqual([WINDOWS[0]]);
    expect(weekdayOf("2026-12-05")).toBe("sat");
  });

  it("offers keep the notice, the gap and the most interviews in a day", () => {
    const held: Hold[] = [
      { start: ny("2026-12-03", "10:00").toISOString(), end: ny("2026-12-03", "11:00").toISOString(), kind: "phone", ref: "other-1", state: "booked" },
      { start: ny("2026-12-03", "14:00").toISOString(), end: ny("2026-12-03", "15:00").toISOString(), kind: "phone", ref: "other-2", state: "offered" },
      { start: ny("2026-12-03", "16:00").toISOString(), end: ny("2026-12-03", "17:00").toISOString(), kind: "phone", ref: "other-2", state: "offered" },
    ];
    expect([...dayLoad(held, ZONE)]).toEqual([["2026-12-03", 2]]);
    const p = prefs({ min_notice_hours: 30, buffer_min: 60, max_per_day: 2 });
    const windows = narrowSlots(WINDOWS, p);
    const offers = offerable(windows, [], held, { now: NOW, zone: ZONE, kind: null, want: 6, ...offerOptions(p, held, ZONE) });
    const said = offers.map((o) => o.start.toISOString());
    // Wednesday is inside the notice until 16:00 there; Thursday is full; Saturday is not one of their days.
    expect(said.every((s) => s >= new Date(NOW.getTime() + 30 * 3_600_000).toISOString())).toBe(true);
    expect(said.some((s) => s.startsWith("2026-12-03"))).toBe(false);
    expect(said.some((s) => s.startsWith("2026-12-05"))).toBe(false);
    expect(said).toContain(ny("2026-12-04", "09:00").toISOString());
    // Without preferences the same call is what it always was: Thursday still offered, a quarter-hour gap.
    const before = offerable(WINDOWS, [], held, { now: NOW, zone: ZONE, kind: null, want: 6 });
    expect(before.some((o) => o.start.toISOString().startsWith("2026-12-03"))).toBe(true);
  });

  it("a proposed time is confirmed only inside the availability and the preferences, free, with the gap, on a day with room", () => {
    const ctx = { windows: WINDOWS, busy: [{ start: ny("2026-12-04", "13:00").toISOString(), end: ny("2026-12-04", "14:00").toISOString() }], others: [] as Hold[], now: NOW, zone: ZONE };
    const p = prefs({ earliest_min: 600, latest_min: 960, buffer_min: 30 });
    expect(allows(ny("2026-12-04", "10:00"), 60, { ...ctx, prefs: p })).toEqual({ ok: true });
    expect(allows(ny("2026-12-04", "09:00"), 60, { ...ctx, prefs: p })).toEqual({ ok: false, why: "outside the availability" });
    expect(allows(ny("2026-12-04", "15:30"), 60, { ...ctx, prefs: p })).toEqual({ ok: false, why: "outside the availability" });
    expect(allows(ny("2026-12-04", "14:15"), 60, { ...ctx, prefs: p })).toEqual({ ok: false, why: "not free" });
    expect(allows(ny("2026-12-05", "10:00"), 60, { ...ctx, prefs: p })).toEqual({ ok: false, why: "outside the availability" });
    expect(allows(ny("2026-12-02", "10:30"), 60, { ...ctx, prefs: p })).toEqual({ ok: true });
    expect(allows(ny("2026-12-02", "10:30"), 60, { ...ctx, prefs: { ...p, min_notice_hours: 30 } })).toEqual({ ok: false, why: "sooner than the notice asked for" });
    // No preferences: as before they existed (9:00 on Friday is inside the marked window; a quarter-hour gap).
    expect(allows(ny("2026-12-04", "09:00"), 60, { ...ctx, prefs: null })).toEqual({ ok: true });
    expect(allows(ny("2026-12-04", "14:15"), 60, { ...ctx, prefs: null })).toEqual({ ok: true });
    // A time outside every window is never confirmed, whatever the preferences say.
    expect(allows(ny("2026-12-07", "10:00"), 60, { ...ctx, prefs: prefs({ days: ["mon"], earliest_min: 0, latest_min: 1440 }) })).toEqual({ ok: false, why: "outside the availability" });
  });

  it("what is saved is checked, in the person's words", () => {
    expect(validatePrefs({ earliest_min: 600, latest_min: 630 })).toEqual({ ok: false, error: "Leave at least an hour between the earliest and the latest time." });
    expect(validatePrefs({ days: [] })).toEqual({ ok: false, error: "Choose at least one day." });
    expect(validatePrefs({ days: ["mon", "funday"] })).toMatchObject({ ok: false });
    expect(validatePrefs({ min_notice_hours: 1 })).toMatchObject({ ok: false });
    expect(validatePrefs({ timezone: "Mars/Olympus" })).toMatchObject({ ok: false });
    expect(validatePrefs({ max_per_day: 9 })).toMatchObject({ ok: false });
    const ok = validatePrefs({ earliest_min: 600, days: ["fri", "mon"], timezone: "America/Chicago", book_from_links: true });
    expect(ok).toEqual({ ok: true, prefs: { ...DEFAULT_PREFS, earliest_min: 600, days: ["mon", "fri"], timezone: "America/Chicago", book_from_links: true } });
  });

  it("the times a booking page may be asked for are exactly the acceptable ones", () => {
    const p = prefs({ earliest_min: 600, latest_min: 780, days: ["thu", "fri"], min_notice_hours: 24, buffer_min: 15 });
    const taken: Hold[] = [{ start: ny("2026-12-03", "10:00").toISOString(), end: ny("2026-12-03", "11:00").toISOString(), kind: "phone", ref: "other", state: "offered" }];
    const starts = acceptableStarts(WINDOWS, [{ start: ny("2026-12-04", "11:00").toISOString(), end: ny("2026-12-04", "12:00").toISOString() }], taken, p, { now: NOW, zone: ZONE, minutes: 60 });
    // Thursday after the held hour and its gap; Friday has no hour left around what is busy.
    expect(starts.map((d) => d.toISOString())).toEqual([ny("2026-12-03", "11:30"), ny("2026-12-03", "12:00")].map((d) => d.toISOString()));
    // Every one passes the same test a confirmation would.
    for (const s of starts) expect(allows(s, 60, { windows: WINDOWS, busy: [], others: taken, prefs: p, now: NOW, zone: ZONE }).ok).toBe(true);
    expect(acceptableStarts([], [], [], p, { now: NOW, zone: ZONE, minutes: 60 })).toEqual([]);
  });
});

describe("the person's own scheduling settings", () => {
  it("are the defaults until saved, and say that booking from links is not live", async () => {
    const db = fakeDb({ scheduling_prefs: [], profile: [{ id: 1, timezone: "America/Chicago" }], reply_switches: [{ scheduling: true }] });
    expect(await loadSchedPrefs(db)).toBeNull();
    const s = await readScheduling(db);
    expect(s).toMatchObject({ ready: true, saved: false, prefs: DEFAULT_PREFS, zone: "America/Chicago" });
    expect(s.bookFromLinks).toMatchObject({ on: false, schedulingOn: true, effective: false });
    expect(s.bookFromLinks.status).toMatch(/^Not live yet/);
    expect(s.bookFromLinks.copy).toBe(BOOK_LINKS_COPY);
    expect(s.bookFromLinks.providers.find((p) => p.key === "workday")).toMatchObject({ design: "notice_only", flow: "candidate_account" });
  });
  it("are saved once and changed in place; a bad value saves nothing", async () => {
    const db = fakeDb({ scheduling_prefs: [], profile: [{ id: 1, timezone: "America/New_York" }], reply_switches: [] });
    expect(await saveScheduling(db, { earliest_min: 600, days: ["tue", "thu"] })).toMatchObject({ ok: true });
    expect(await saveScheduling(db, { book_from_links: true })).toMatchObject({ ok: true });
    expect(db.tables["scheduling_prefs"]).toHaveLength(1);
    expect(db.tables["scheduling_prefs"]![0]).toMatchObject({ earliest_min: 600, days: ["tue", "thu"], book_from_links: true, latest_min: 1020 });
    expect(await saveScheduling(db, { latest_min: 610 })).toMatchObject({ ok: false });
    expect(db.tables["scheduling_prefs"]![0]).toMatchObject({ latest_min: 1020 });
    expect(await loadSchedPrefs(db)).toMatchObject({ earliest_min: 600, book_from_links: true });
    // Both switches on: effective, and still said to be not live.
    db.tables["reply_switches"]!.push({ scheduling: true });
    expect((await readScheduling(db)).bookFromLinks).toMatchObject({ on: true, effective: true });
    // Before the migration: not ready, nothing saved, nothing narrowed.
    const old = fakeDb({ profile: [{ id: 1 }] }, { missing: ["scheduling_prefs"] });
    expect(await readScheduling(old)).toMatchObject({ ready: false, saved: false });
    expect(await saveScheduling(old, { earliest_min: 600 })).toMatchObject({ ok: false });
    expect(await loadSchedPrefs(old)).toBeNull();
  });
});

describe("automatic scheduling replies inside the preferences", () => {
  const profile = { id: 1, full_name: "Sam Sample", phone: "(732) 555-0100", timezone: ZONE, autopilot: true, auto_reply: true, availability_slots: WINDOWS, interview_holds: [] };
  const job = { id: "job-1", company: "Northwind Retail", title: "Store Associate", status: "applied" };
  const switches = { acknowledge: false, scheduling: true, verified_facts: false, interview_details: false, follow_up: false, offer_details: false };
  const ask = (body: string) => ({ message_id: "m1", thread_id: "t1", from_addr: "jordan.lee@northwind-retail.test", subject: "Interview", body, category: "interview", kind: "interview_invitation", confidence: "high", received_at: NOW.toISOString() });
  const db = (rows: any[] = []) => fakeDb({ scheduling_prefs: rows, profile: [structuredClone(profile)], emails: [], reply_switches: [{ scheduling: true }] });
  beforeEach(() => {
    busy = [];
  });

  it("a proposed time outside the person's hours is left for them; the same time is confirmed with no preferences saved", async () => {
    const body = "Hi Sam, would Friday, December 4 at 8:30 AM work for a phone interview? Please let me know if that works.";
    const none = await planReply(db(), { email: ask(body), job, profile, switches, now: NOW });
    expect(none).toMatchObject({ kind: "scheduling", auto: true, mode: "confirm" });
    const narrowed = await planReply(db([{ earliest_min: 600 }]), { email: ask(body), job, profile, switches, now: NOW });
    expect(narrowed).toMatchObject({ kind: "scheduling", auto: false, why: "none of the proposed times is inside the availability and free" });
  });

  it("offered times keep to the person's days, hours and notice", async () => {
    const body = "Hi Sam, we would like to interview you. Could you share your availability for next week?";
    const plan = await planReply(db([{ earliest_min: 780, latest_min: 1020, days: ["fri"], min_notice_hours: 48 }]), { email: ask(body), job, profile, switches, now: NOW });
    expect(plan).toMatchObject({ kind: "scheduling", auto: true, mode: "propose" });
    expect(plan.times).toEqual([ny("2026-12-04", "13:00").toISOString(), ny("2026-12-04", "15:00").toISOString()]);
    // Preferences that leave no window at all: nothing is offered, and it says why.
    const shut = await planReply(db([{ days: ["sun"] }]), { email: ask(body), job, profile, switches, now: NOW });
    expect(shut).toMatchObject({ auto: false, why: "no availability inside the scheduling preferences" });
  });
});

describe("asking for a booking from a scheduling link", () => {
  const profile = { id: 1, full_name: "Sam Sample", timezone: ZONE, autopilot: true, auto_reply: true, availability_slots: WINDOWS, interview_holds: [] };
  const notice = { message_id: "m1", job_id: "job-1", link: "https://calendly.com/northwind/interview-30" };
  const mailOf = new Map([["m1", { subject: "Interview", body: "Please pick a time for a 30-minute phone interview: https://calendly.com/northwind/interview-30" }]]);
  const ctx = (sched: SchedPrefs | null, p: any = profile) => ({ profile: p, sched, zone: ZONE, now: NOW, mailOf });
  const tables = (over: Record<string, any[]> = {}) => ({ booking_requests: [], profile: [structuredClone(profile)], reply_switches: [{ scheduling: true }], ...over });
  beforeEach(() => {
    busy = [];
  });

  it("is never filed unless both of the person's switches are on, with autopilot and auto-reply", async () => {
    const on = prefs({ book_from_links: true });
    for (const [sched, sw, p] of [
      [null, [{ scheduling: true }], profile],
      [prefs(), [{ scheduling: true }], profile],
      [on, [{ scheduling: false }], profile],
      [on, [], profile],
      [on, [{ scheduling: true }], { ...profile, autopilot: false }],
      [on, [{ scheduling: true }], { ...profile, auto_reply: false }],
    ] as Array<[SchedPrefs | null, any[], any]>) {
      const db = fakeDb(tables({ reply_switches: sw }));
      expect(await requestBookings(db, [notice], ctx(sched, p))).toBe(0);
      expect(db.tables["booking_requests"]).toEqual([]);
    }
  });

  it("is filed only for a plain public booking page, with exactly the acceptable times, good for two hours", async () => {
    const on = prefs({ book_from_links: true, earliest_min: 600, latest_min: 720, days: ["thu"] });
    const db = fakeDb(tables());
    const others = [
      { message_id: "m2", job_id: null, link: "https://goodtime.io/c/abc" },
      { message_id: "m3", job_id: null, link: "https://acme.wd5.myworkdayjobs.com/en-US/careers/schedule/1" },
      { message_id: "m4", job_id: null, link: "https://olivia.paradox.ai/co/acme/schedule" },
      { message_id: "m5", job_id: null, link: null },
    ];
    expect(await requestBookings(db, [notice, ...others], ctx(on))).toBe(1);
    expect(db.tables["booking_requests"]).toHaveLength(1);
    const r: any = db.tables["booking_requests"]![0];
    expect(r).toMatchObject({ message_id: "m1", provider: "calendly", link: notice.link, state: "requested", minutes: 30 });
    expect(r.acceptable).toEqual([ny("2026-12-03", "10:00"), ny("2026-12-03", "10:30"), ny("2026-12-03", "11:00"), ny("2026-12-03", "11:30")].map((d) => d.getTime() / 1000));
    expect(r.valid_until).toBe(new Date(NOW.getTime() + 2 * 3_600_000).toISOString());
    // A second pass files nothing more while those times are fresh; stale ones are worked out again.
    expect(await requestBookings(db, [notice], ctx(on))).toBe(0);
    busy = [{ start: ny("2026-12-03", "10:00").toISOString(), end: ny("2026-12-03", "10:45").toISOString() }];
    expect(await requestBookings(db, [notice], { ...ctx(on), now: new Date(NOW.getTime() + 1.8 * 3_600_000) })).toBe(1);
    expect((db.tables["booking_requests"]![0] as any).acceptable).toEqual([ny("2026-12-03", "11:00"), ny("2026-12-03", "11:30")].map((d) => d.getTime() / 1000));
  });

  it("is not filed where the calendar cannot be read, no availability is stated, no time is open, or an interview is already booked", async () => {
    const on = prefs({ book_from_links: true });
    busy = null;
    expect(await acceptableFor(fakeDb(tables()), ctx(on), notice, "pick a time")).toEqual({ ok: false, why: "the calendar's free/busy could not be read" });
    expect(await requestBookings(fakeDb(tables()), [notice], ctx(on))).toBe(0);
    busy = [];
    const bare = { ...profile, availability_slots: [], availability: "" };
    expect(await acceptableFor(fakeDb(tables({ profile: [bare] })), ctx(on, bare), notice, "pick a time")).toEqual({ ok: false, why: "no availability stated" });
    expect(await acceptableFor(fakeDb(tables()), ctx(prefs({ book_from_links: true, days: ["sun"] })), notice, "pick a time")).toEqual({ ok: false, why: "no time is open inside the availability" });
    const booked = { ...profile, interview_holds: [{ start: ny("2026-12-03", "10:00").toISOString(), end: ny("2026-12-03", "11:00").toISOString(), kind: "phone", ref: "job-1", state: "booked" }] };
    expect(await acceptableFor(fakeDb(tables({ profile: [booked] })), ctx(on, booked), notice, "pick a time")).toEqual({ ok: false, why: "an interview is booked with this employer already" });
  });
});
