/* eslint-disable @typescript-eslint/no-explicit-any */
import { beforeEach, describe, expect, it } from "vitest";

import { COMMS_DEFAULTS, fakeDb as rawDb } from "./fakedb.testkit";
import { markNotice, readNotices, runUrgent, saveNoticePrefs } from "./urgent.server";

// The pass, against an in-memory database. Every email is made up; "sent"
// mail is recorded here and goes nowhere.
const T0 = new Date("2026-12-01T15:00:00Z"); // Tuesday, 10:00 in New York
const fakeDb = (tables: Record<string, any[]>, opts: Parameters<typeof rawDb>[1] = {}) => rawDb(tables, { defaults: COMMS_DEFAULTS, ...opts });
const at = (h: number) => new Date(T0.getTime() + h * 3_600_000);
const iso = (h: number) => at(h).toISOString();

const email = (id: string, over: Record<string, unknown> = {}) => ({
  message_id: id,
  thread_id: `t-${id}`,
  direction: "in",
  category: "interview",
  confidence: "high",
  from_addr: "jordan.lee@northwind-retail.test",
  subject: "Interview for Store Associate",
  body: "Hi Sam, we would like to schedule an interview with you. Could you let us know your availability over the next few days?",
  job_id: "job-1",
  received_at: iso(-0.5),
  reply_state: "none",
  replied_at: null,
  notified_at: null,
  moment: null,
  ...over,
});
const world = (emails: any[], over: Record<string, any[]> = {}) => ({
  emails,
  urgent_notices: [],
  notice_prefs: [],
  scheduling_prefs: [],
  booking_requests: [],
  assessments: [],
  jobs: [{ id: "job-1", title: "Store Associate", company: "Northwind Retail", status: "applied" }],
  profile: [{ id: 1, email: "sam@example.test", timezone: "America/New_York", notify_moments: true, interview_holds: [], availability_slots: [] }],
  ...over,
});
// The database's own rule: never a third reminder (urgent_notices.reminders between 0 and 2).
const rules = { urgent_notices: (next: any) => (Number(next.reminders ?? 0) > 2 ? 'violates check constraint "urgent_notices_reminders_check"' : null) };

describe("the pass that gets what cannot wait in front of the person", () => {
  let sent: Array<{ subject: string; body: string }>;
  let gmailSays: boolean | null;
  const deps = (live: boolean, send?: (s: string, b: string) => Promise<{ ok: boolean; error?: string }>) => ({
    live,
    send: send ?? (async (subject: string, body: string) => (sent.push({ subject, body }), { ok: true })),
    answered: async () => gmailSays,
  });
  beforeEach(() => {
    sent = [];
    gmailSays = false;
  });

  it("does nothing, and says so, on a database that has nowhere to record a notice", async () => {
    const db = fakeDb(world([email("m1")]), { missing: ["urgent_notices"] });
    expect(await runUrgent(db, T0, deps(true))).toMatchObject({ state: "not migrated", noticed: 0 });
    expect(sent).toEqual([]);
  });

  it("as shipped (not live) it only records and measures: nothing is sent, nothing is shown, and a second pass records nothing twice", async () => {
    const db = fakeDb(world([email("m1"), email("m2", { subject: "Your verification code", category: "action_needed", body: "Your verification code is 123456." })]), { rules });
    const first = await runUrgent(db, T0, deps(false));
    expect(first).toMatchObject({ state: "done", live: false, recorded: 1, noticed: 0, reminded: 0, open: 1 });
    expect(db.tables["urgent_notices"]).toHaveLength(1);
    expect(db.tables["urgent_notices"]![0]).toMatchObject({ message_id: "m1", kind: "interview_request", mode: "recorded", asked: "asks when you are free for an interview", job_id: "job-1" });
    expect(db.tables["urgent_notices"]![0].noticed_at ?? null).toBeNull();
    expect((await runUrgent(db, at(1), deps(false))).recorded).toBe(0);
    expect(db.tables["urgent_notices"]).toHaveLength(1);
    expect(sent).toEqual([]);
    // Still settled, so time to action is measured: the person replies from the panel.
    Object.assign(db.tables["emails"]![0]!, { reply_state: "sent", replied_at: iso(2) });
    expect(await runUrgent(db, at(3), deps(false))).toMatchObject({ acted: 1, open: 0 });
    expect(db.tables["urgent_notices"]![0]).toMatchObject({ state: "acted", acted_how: "replied", acted_at: iso(2) });
  });

  it("live: tells the person once, at the next reading, then reminds at twelve hours and a day after, and never a third time", async () => {
    const db = fakeDb(world([email("m1")]), { rules });
    expect(await runUrgent(db, T0, deps(true))).toMatchObject({ live: true, recorded: 1, noticed: 1, reminded: 0 });
    expect(sent).toHaveLength(1);
    expect(sent[0]!.subject).toBe("ApplyNow: action needed - an interview request to answer - Northwind Retail (Store Associate)");
    expect(sent[0]!.body).toContain("To do:    Reply to them with the times that suit you");
    expect(db.tables["urgent_notices"]![0]).toMatchObject({ mode: "live", email_state: "sent", noticed_by: "email", reminders: 0 });
    // The next readings, every half hour: nothing more.
    for (const h of [0.5, 1, 6, 11.5]) await runUrgent(db, at(h), deps(true));
    expect(sent).toHaveLength(1);
    // Twelve hours on (22:00 in New York): the first reminder.
    expect(await runUrgent(db, at(12.2), deps(true))).toMatchObject({ reminded: 1 });
    expect(sent[1]!.subject).toMatch(/^ApplyNow: reminder 1 of 2 - an interview request to answer/);
    for (const h of [13, 24, 35]) await runUrgent(db, at(h), deps(true));
    expect(sent).toHaveLength(2);
    // A day after that: the second, and last.
    expect(await runUrgent(db, at(36.5), deps(true))).toMatchObject({ reminded: 1 });
    expect(sent[2]!.subject).toMatch(/^ApplyNow: reminder 2 of 2/);
    for (const h of [48, 72, 120, 200]) await runUrgent(db, at(h), deps(true));
    expect(sent).toHaveLength(3);
    expect(db.tables["urgent_notices"]![0].reminders).toBe(2);
    // Nothing was ever addressed to the employer: every message is one of ours to the person.
    for (const m of sent) expect(m.subject).toMatch(/^ApplyNow: /);
  });

  it("stops the moment the person has answered: from the panel, in the conversation, or from their own Gmail", async () => {
    const db = fakeDb(world([email("m1"), email("m2", { thread_id: "t-m2", from_addr: "casey@fabrikam-foods.test", job_id: null }), email("m3", { thread_id: "t-m3", from_addr: "robin@contoso-care.test", job_id: null })]), { rules });
    await runUrgent(db, T0, deps(true));
    expect(sent).toHaveLength(3);
    // m1: replied from the panel. m2: their own address writes in the conversation.
    Object.assign(db.tables["emails"]!.find((e) => e.message_id === "m1")!, { reply_state: "sent", replied_at: iso(1) });
    db.tables["emails"]!.push({ message_id: "m2-out", thread_id: "t-m2", direction: "in", from_addr: "sam@example.test", category: "other", received_at: iso(2) });
    expect(await runUrgent(db, at(3), deps(true))).toMatchObject({ acted: 2, open: 1 });
    // m3: answered from Gmail itself, which only Gmail knows: asked before a reminder goes.
    gmailSays = true;
    const r = await runUrgent(db, at(12.5), deps(true));
    expect(r.reminded).toBe(0);
    expect(sent).toHaveLength(3);
    expect(db.tables["urgent_notices"]!.map((n) => [n.message_id, n.state, n.acted_how]).sort()).toEqual([
      ["m1", "acted", "replied"],
      ["m2", "acted", "replied"],
      ["m3", "acted", "replied"],
    ]);
  });

  it("leaves to the older notice what it tells (a link to pick a time, an offer, an assessment), counts it as told, and reminds from then", async () => {
    const link = email("m1", { subject: "Pick a time", body: "Please pick a time for your interview: https://calendly.com/northwind/interview-30", notified_at: iso(-0.4), moment: "pick_a_time" });
    const db = fakeDb(world([link]), { rules });
    expect(await runUrgent(db, T0, deps(true))).toMatchObject({ recorded: 1, noticed: 0 });
    expect(sent).toEqual([]);
    expect(db.tables["urgent_notices"]![0]).toMatchObject({ kind: "scheduling_link", link_provider: "calendly", link: "https://calendly.com/northwind/interview-30", noticed_by: "moment_email", noticed_at: iso(-0.4), email_state: "sent" });
    expect(await runUrgent(db, at(12), deps(true))).toMatchObject({ reminded: 1 });
    expect(sent[0]!.subject).toMatch(/^ApplyNow: reminder 1 of 2 - pick an interview time - Northwind Retail/);
    expect(sent[0]!.body).toContain("Link:     https://calendly.com/northwind/interview-30");
  });

  it("records a told and an untold message read in one pass: written together, as the database writes them (production, 30 Nov: nothing recorded)", async () => {
    const told = email("m1", { subject: "Pick a time", body: "Please pick a time for your interview: https://calendly.com/northwind/interview-30", notified_at: iso(-0.4), moment: "pick_a_time" });
    const asked = email("m2", { thread_id: "t-m2", from_addr: "casey@fabrikam-foods.test", job_id: null });
    const db = fakeDb(world([told, asked]), { rules });
    // PostgREST writes an array as one statement over the union of its rows'
    // columns: a column one row names and another does not is NULL for that
    // other (supabase-js sends no "missing=default"), and one refused row
    // refuses them all. email_state is NOT NULL.
    const from = db.from;
    (db as any).from = (t: string) => {
      const q = from(t);
      if (t !== "urgent_notices") return q;
      const up = q.upsert;
      return {
        ...q,
        upsert: (v: any, o: any) => {
          if (!Array.isArray(v)) return up(v, o);
          const cols = [...new Set(v.flatMap((r: any) => Object.keys(r)))];
          const rows = v.map((r: any) => Object.fromEntries(cols.map((c) => [c, c in r ? r[c] : null])));
          if (rows.some((r: any) => r.email_state === null)) {
            const refused: any = { select: () => refused, then: (ok: any, bad: any) => Promise.resolve({ data: null, error: { message: 'null value in column "email_state" violates not-null constraint' } }).then(ok, bad) };
            return refused;
          }
          return up(rows, o);
        },
      };
    };
    expect(await runUrgent(db, T0, deps(false))).toMatchObject({ recorded: 2 });
    expect(db.tables["urgent_notices"]!.map((n: any) => [n.message_id, n.mode, n.email_state, n.noticed_by ?? null])).toEqual([
      ["m1", "live", "sent", "moment_email"],
      ["m2", "recorded", "none", null],
    ]);
  });

  it("a link not yet told is left for the older notice while it still may tell it, and told here once that time has gone", async () => {
    const fresh = email("m1", { subject: "Pick a time", body: "Please pick a time: https://calendly.com/northwind/interview-30", received_at: iso(-2) });
    const old = email("m2", { thread_id: "t-m2", from_addr: "casey@fabrikam-foods.test", job_id: null, subject: "Pick a time", body: "Please pick a time: https://cal.com/fabrikam/interview", received_at: iso(-43) });
    const db = fakeDb(world([fresh, old]), { rules });
    expect(await runUrgent(db, T0, deps(true))).toMatchObject({ recorded: 2, noticed: 1 });
    expect(sent).toHaveLength(1);
    expect(sent[0]!.subject).toBe("ApplyNow: action needed - pick an interview time - Fabrikam-foods");
    expect(sent[0]!.body).toContain("(43 hours ago)");
  });

  it("a later confirmation of a time settles a scheduling link as booked; a rejection or a passed deadline ends it", async () => {
    const db = fakeDb(
      world([
        email("m1", { subject: "Pick a time", body: "Please pick a time: https://calendly.com/northwind/interview-30", received_at: iso(-40) }),
        email("m2", { thread_id: "t-m2", job_id: "job-2", from_addr: "casey@fabrikam-foods.test" }),
        email("m3", { thread_id: "t-m3", job_id: null, category: "action_needed", from_addr: "robin@contoso-care.test", subject: "Form needed", body: "Please submit the attached form by end of day.", received_at: iso(-30) }),
      ]),
      { rules },
    );
    db.tables["jobs"]!.push({ id: "job-2", title: "Cook", company: "Fabrikam Foods", status: "rejected" });
    db.tables["emails"]!.push({ message_id: "m1-c", thread_id: "t-other", job_id: "job-1", direction: "in", category: "interview", from_addr: "notifications@calendly.com", subject: "Confirmed: Interview", body: "Your interview is confirmed for Thursday, December 3 at 2:00 PM. See you then.", received_at: iso(-1) });
    const r = await runUrgent(db, T0, deps(true));
    expect(r).toMatchObject({ acted: 1, superseded: 1, expired: 1, open: 0, noticed: 0 });
    expect(sent).toEqual([]);
    const by = Object.fromEntries(db.tables["urgent_notices"]!.map((n) => [n.message_id, `${n.state}/${n.acted_how}`]));
    expect(by).toEqual({ m1: "acted/booked", m2: "superseded/rejected", m3: "expired/deadline_passed" });
  });

  it("a message filed again as something that asks nothing closes its notice: nobody is told or reminded about a receipt", async () => {
    const db = fakeDb(world([email("m1"), email("m2", { thread_id: "t-m2", from_addr: "casey@fabrikam-foods.test", job_id: null })]), { rules });
    await runUrgent(db, T0, deps(true));
    expect(sent).toHaveLength(2);
    // The mailbox's own re-reading files m1 as a receipt; m2 is removed altogether.
    db.tables["emails"]!.find((e) => e.message_id === "m1")!.category = "confirmation";
    db.tables["emails"]!.splice(db.tables["emails"]!.findIndex((e) => e.message_id === "m2"), 1);
    expect(await runUrgent(db, at(13), deps(true))).toMatchObject({ superseded: 2, reminded: 0, open: 0 });
    expect(sent).toHaveLength(2);
    expect(db.tables["urgent_notices"]!.map((n) => `${n.state}/${n.acted_how}`)).toEqual(["superseded/nothing_to_do", "superseded/nothing_to_do"]);
  });

  it("honours the person's own switches: no email with notices off or immediate off (the feed still shows it), and no reminders when they ask for none", async () => {
    const off = fakeDb(world([email("m1")], { profile: [{ id: 1, email: "sam@example.test", timezone: "America/New_York", notify_moments: false }] }), { rules });
    expect(await runUrgent(off, T0, deps(true))).toMatchObject({ noticed: 1 });
    expect(off.tables["urgent_notices"]![0]).toMatchObject({ email_state: "off", noticed_by: "feed", mode: "live" });
    await runUrgent(off, at(13), deps(true));
    expect(sent).toEqual([]);

    const later = fakeDb(world([email("m1")], { notice_prefs: [{ immediate: false, reminders: 2 }] }), { rules });
    await runUrgent(later, T0, deps(true));
    expect(sent).toEqual([]);
    expect(later.tables["urgent_notices"]![0]).toMatchObject({ noticed_by: "feed" });

    const none = fakeDb(world([email("m1")], { notice_prefs: [{ immediate: true, reminders: 0 }] }), { rules });
    await runUrgent(none, T0, deps(true));
    for (const h of [13, 40, 80]) await runUrgent(none, at(h), deps(true));
    expect(sent).toHaveLength(1);
  });

  it("a send Gmail refused is tried again; one whose end is not known is never made twice", async () => {
    const db = fakeDb(world([email("m1")]), { rules });
    let calls = 0;
    await runUrgent(db, T0, deps(true, async () => (calls++, { ok: false, error: "Gmail HTTP 503: backend error" })));
    expect(db.tables["urgent_notices"]![0]).toMatchObject({ email_state: "none" });
    expect(db.tables["urgent_notices"]![0].noticed_at ?? null).toBeNull();
    await runUrgent(db, at(0.5), deps(true));
    expect(sent).toHaveLength(1);

    const lost = fakeDb(world([email("m1")]), { rules });
    await runUrgent(lost, T0, deps(true, async () => (calls++, { ok: false, error: "The operation was aborted due to timeout" })));
    expect(lost.tables["urgent_notices"]![0]).toMatchObject({ email_state: "failed", noticed_by: "feed" });
    const before = sent.length;
    await runUrgent(lost, at(0.5), deps(true));
    expect(sent.length).toBe(before);
  });

  it("sends a handful at most in one reading; the rest go at the next", async () => {
    const many = Array.from({ length: 9 }, (_, i) => email(`m${i}`, { thread_id: `t${i}`, from_addr: `recruiter${i}@employer${i}.test`, job_id: null }));
    const db = fakeDb(world(many), { rules });
    expect((await runUrgent(db, T0, deps(true))).noticed).toBe(6);
    expect((await runUrgent(db, at(0.5), deps(true))).noticed).toBe(3);
    expect(sent).toHaveLength(9);
    expect(new Set(sent.map((s) => s.subject)).size).toBe(9);
  });

  it("switch-on: what was recorded while not live is emailed only where its message is up to 72 hours old, six a reading; older ones are shown, never emailed or reminded", async () => {
    // Recorded over four days while not live: four new enough to email, three a backlog.
    const hoursOld = [2, 10, 30, 60, 80, 100, 150];
    const many = hoursOld.map((h, i) => email(`m${i}`, { thread_id: `t${i}`, from_addr: `recruiter${i}@employer${i}.test`, job_id: null, received_at: iso(-h) }));
    const db = fakeDb(world(many), { rules });
    // Recording happens while each was new (judged within 72 hours): replay that, as the passes did.
    for (const h of [...hoursOld].sort((a, b) => b - a)) await runUrgent(db, at(-h + 0.3), deps(false));
    expect(db.tables["urgent_notices"]).toHaveLength(7);
    expect(db.tables["urgent_notices"]!.every((n: any) => n.mode === "recorded" && !n.noticed_at)).toBe(true);
    expect(sent).toEqual([]);
    // The first live reading.
    const first = await runUrgent(db, T0, deps(true));
    expect(sent).toHaveLength(4);
    expect(first.noticed).toBe(7);
    const by = (id: string) => db.tables["urgent_notices"]!.find((n: any) => n.message_id === id);
    for (const id of ["m0", "m1", "m2", "m3"]) expect(by(id)).toMatchObject({ noticed_by: "email", email_state: "sent", mode: "live" });
    for (const id of ["m4", "m5", "m6"]) expect(by(id)).toMatchObject({ noticed_by: "feed", email_state: "off", mode: "live" });
    // Readings over the next days: reminders for the four emailed (two each at most), never for the backlog.
    for (let h = 1; h <= 60; h += 1) await runUrgent(db, at(h), deps(true));
    const about = (id: string) => sent.filter((s) => s.body.includes(`recruiter${id.slice(1)}@`)).length;
    for (const id of ["m4", "m5", "m6"]) expect(about(id)).toBe(0);
    // Each emailed one: its notice and two reminders, its email beneath each, even once the message is older than the 72 hours read whole-list.
    for (const id of ["m0", "m1", "m2", "m3"]) expect(about(id), id).toBe(3);
    // Never more than six in one reading, whatever was waiting.
    const nine = Array.from({ length: 9 }, (_, i) => email(`n${i}`, { thread_id: `u${i}`, from_addr: `hr${i}@firm${i}.test`, job_id: null, received_at: iso(-5) }));
    const db2 = fakeDb(world(nine), { rules });
    await runUrgent(db2, at(-4.5), deps(false));
    sent = [];
    expect((await runUrgent(db2, T0, deps(true))).noticed).toBe(6);
    expect(sent).toHaveLength(6);
  });

  it("the person marks one done or sets it aside from the panel: no more reminders, and only an open one changes", async () => {
    const db = fakeDb(world([email("m1")]), { rules, rpcs: { urgent_notices_live: () => true } });
    await runUrgent(db, T0, deps(true));
    const id = db.tables["urgent_notices"]![0].id;
    const seen = await readNotices(db);
    expect(seen).toMatchObject({ ready: true, live: true, emails: true });
    expect(seen.open).toEqual([expect.objectContaining({ kind: "interview_request", employer: "Northwind Retail", role: "Store Associate", reminders: 0 })]);
    expect(await markNotice(db, id, "done")).toMatchObject({ ok: true });
    expect(db.tables["urgent_notices"]![0]).toMatchObject({ state: "acted", acted_how: "done_by_person" });
    expect(await markNotice(db, id, "dismiss")).toMatchObject({ ok: false });
    await runUrgent(db, at(13), deps(true));
    expect(sent).toHaveLength(1);
    expect((await readNotices(db)).open).toEqual([]);
  });

  it("the settings page says notices are only being counted until the owner's switch is on, and saves the person's own settings", async () => {
    const db = fakeDb(world([email("m1")]), { rpcs: { urgent_notices_live: () => false } });
    await runUrgent(db, T0, { answered: async () => false });
    expect(sent).toEqual([]);
    expect(await readNotices(db)).toMatchObject({ ready: true, live: false, open: [], prefs: { immediate: true, reminders: 2 } });
    expect(await saveNoticePrefs(db, { reminders: 1, quiet_from: 1260, quiet_to: 420 })).toEqual({ ok: true });
    expect(db.tables["notice_prefs"]![0]).toMatchObject({ reminders: 1, quiet_from: 1260, quiet_to: 420 });
    expect(await saveNoticePrefs(db, { reminders: 5 })).toMatchObject({ ok: false });
    expect(await saveNoticePrefs(db, { immediate: false, quiet_from: null })).toEqual({ ok: true });
    expect(db.tables["notice_prefs"]![0]).toMatchObject({ immediate: false, quiet_from: null, quiet_to: null, reminders: 1 });
    expect(await readNotices(fakeDb({ profile: [{ id: 1 }] }, { missing: ["urgent_notices"] }))).toMatchObject({ ready: false, live: false });
  });
});

describe("the daily catch-up: a message an older reader passed by (urgent.server.ts 1b)", () => {
  // 07:30 UTC on 1 December: the catch-up's hour.
  const T7 = new Date("2026-12-01T07:30:00Z");
  const old = (id: string, hoursAgo: number, over: Record<string, unknown> = {}) =>
    email(id, {
      // The shape the build live on 30 November filed as an interview and told nobody of.
      category: "interview",
      from_addr: "no-reply@ats.example.test",
      subject: "Next step: online assessment",
      body: "Hello Sam, the next step in your application is an online assessment. Please complete our online skills assessment using the link below.\n\n[Links in this message]\nhttps://assess.example.test/x",
      received_at: new Date(T7.getTime() - hoursAgo * 3_600_000).toISOString(),
      ...over,
    });
  const deps = { live: false, send: async () => ({ ok: true }), answered: async () => false };

  it("records it once, as it would have been read on arrival, and never emails it", async () => {
    const db = fakeDb(world([old("late-1", 100), old("fresh-1", 2)]), { rules });
    const first = await runUrgent(db, T7, deps);
    const rows = db.tables["urgent_notices"]!;
    expect(rows.map((r: any) => [r.message_id, r.kind, r.mode, r.email_state])).toEqual(
      expect.arrayContaining([["late-1", "assessment", "recorded", "none"], ["fresh-1", "assessment", "recorded", "none"]]),
    );
    expect(first.recorded).toBe(2);
    expect((await runUrgent(db, new Date(T7.getTime() + 600_000), deps)).recorded).toBe(0);
    expect(db.tables["urgent_notices"]).toHaveLength(2);
  });

  it("only at its hour, only within fourteen days, and never for a message that asks nothing", async () => {
    const db = fakeDb(
      world([old("late-2", 100), old("too-old", 15 * 24), old("code", 100, { category: "action_needed", subject: "Your verification code", body: "Your verification code is 123456." })]),
      { rules },
    );
    await runUrgent(db, new Date("2026-12-01T09:30:00Z"), deps);
    expect(db.tables["urgent_notices"]).toHaveLength(0);
    await runUrgent(db, T7, deps);
    expect(db.tables["urgent_notices"]!.map((r: any) => r.message_id)).toEqual(["late-2"]);
  });
});
