/* eslint-disable @typescript-eslint/no-explicit-any */
// What cannot wait, end to end, for several synthetic people at once,
// against the real database API (PostgREST): each person's mail filed by
// the real pipeline, the urgent pass run through the same per-person client
// the scheduled job uses (scope.server.ts forUser), and the database's own
// rules asked directly. Gmail and the calendar are recording stand-ins:
// nothing is sent anywhere, and nothing is ever addressed to an employer.
//
// Run by itself, after the mail pipeline's own test (loadtest/e2e/run.mjs
// does): that one counts each person's mail, and this adds to it. What this
// adds is removed again when it ends.
//
// Skipped unless E2E_REST_URL is set. On a database without the
// communication migrations (20261130220000 to 222000) it checks the one
// thing that must hold there: the pass does nothing, and says so.
import crypto from "node:crypto";

import { createClient } from "@supabase/supabase-js";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

const REST = process.env["E2E_REST_URL"];
const SECRET = process.env["E2E_JWT_SECRET"] ?? "";
const N = Math.max(2, Number(process.env["E2E_PEOPLE"] ?? "2"));

const sent: Array<{ who: string; subject: string; body: string }> = [];
vi.mock("@/lib/gmail.server", () => ({
  sendToSelf: async (sb: any, subject: string, body: string) => {
    sent.push({ who: String(sb.forUserId), subject, body: String(body ?? "") });
    return { ok: true };
  },
  sendWithAttachment: async (sb: any, o: any) => {
    sent.push({ who: String(sb.forUserId), subject: String(o?.subject ?? ""), body: String(o?.body ?? "") });
    return { ok: true };
  },
  ownAddress: async (sb: any) => `${String(sb.forUserId)}@example.test`,
  fetchMessages: async () => [],
  sendReply: async () => {
    throw new Error("nothing in this test may write to an employer");
  },
  messageIdHeader: async () => null,
  answeredInGmail: async () => false,
}));
// The calendar shows nothing busy; only the reading of it is a stand-in.
vi.mock("@/lib/calendar.server", async (original) => ({ ...(await original<Record<string, unknown>>()), busyBetween: async () => [] }));

const b64 = (o: unknown) => Buffer.from(JSON.stringify(o)).toString("base64url");
function serviceJwt() {
  const head = b64({ alg: "HS256", typ: "JWT" });
  const body = b64({ role: "service_role", iss: "e2e", exp: Math.floor(Date.now() / 1000) + 3600 });
  return `${head}.${body}.${crypto.createHmac("sha256", SECRET).update(`${head}.${body}`).digest("base64url")}`;
}
const uid = (i: number) => `00000000-0000-4000-8000-${String(i + 1).padStart(12, "0")}`;

/** One person's mail: a request for availability, a link to pick a time, a deadline, and what asks nothing. */
function mailFor(i: number, now: Date) {
  const n = i * 1000;
  const at = (h: number) => new Date(now.getTime() - h * 3_600_000).toISOString();
  const m = (k: string, from: string, subject: string, body: string, h: number) => ({ message_id: `c${i + 1}-${k}`, thread_id: `c${i + 1}-t-${k}`, from_addr: from, to_addr: `person${i + 1}@example.test`, subject, body, received_at: at(h) });
  return [
    m("request", `recruiter${i + 1}@employer${n}.example.test`, `Interview request: Store Associate at Synthetic Employer ${n}`, `Hi, thank you for your application to Synthetic Employer ${n}. We would like to schedule an interview with you for the Store Associate role. Could you let us know your availability over the next few days?`, 1),
    m("link", `talent${i + 1}@employer${n}.example.test`, `Pick a time for your interview with Synthetic Employer ${n}`, `Hello, we would like to schedule an interview with you. Please pick a time for a 30-minute phone interview here: https://calendly.com/synthetic-employer-${n}/interview`, 43),
    m("deadline", `hr${i + 1}@employer${n}.example.test`, `Action required for your application to Synthetic Employer ${n}`, `Hello, to continue with your application for the Store Associate position, please submit the attached form by Friday.`, 2),
    m("code", "no-reply@ats.example.test", "Your verification code", `Verify your email for your candidate account at Synthetic Employer ${n}. Your verification code is 48${String(1000 + i).slice(-4)}.`, 1),
    m("receipt", "no-reply@ats.example.test", `Thank you for applying to Synthetic Employer ${n + 1}`, `We have received your application for Store Associate at Synthetic Employer ${n + 1}. If your qualifications match, we will contact you to schedule an interview.`, 3),
  ];
}

describe.skipIf(!REST)(`what cannot wait, for ${N} people at once`, () => {
  let admin: any;
  let migrated = false;
  let booking = false;
  const now = new Date();
  const later = (h: number) => new Date(now.getTime() + h * 3_600_000);
  const pass = async (i: number, at: Date, live?: boolean) => {
    const { forUser } = await import("@/lib/scope.server");
    const { runUrgent } = await import("@/lib/urgent.server");
    return runUrgent(forUser(admin, uid(i)), at, { ...(live === undefined ? {} : { live }), answered: async () => false });
  };
  const everyone = (f: (i: number) => Promise<unknown>) => Promise.all(Array.from({ length: N }, (_, i) => f(i)));

  beforeAll(async () => {
    admin = createClient(String(REST), serviceJwt(), { auth: { persistSession: false } });
    migrated = !(await admin.from("urgent_notices").select("id").limit(1)).error;
    booking = !(await admin.from("booking_requests").select("id").limit(1)).error;
    const { forUser } = await import("@/lib/scope.server");
    const { ingestMessages } = await import("@/lib/email.server");
    const { tellOwner } = await import("@/lib/moments.server");
    await everyone(async (i) => {
      const scoped = forUser(admin, uid(i));
      await ingestMessages(scoped, mailFor(i, now));
      await tellOwner(scoped, now);
    });
  }, 600_000);

  afterAll(async () => {
    // E2E_KEEP leaves the rows for a look by hand (the reporters read them).
    if (!admin || process.env["E2E_KEEP"]) return;
    for (const table of ["booking_requests", "urgent_notices", "emails"]) await admin.from(table).delete().like("message_id", "c%-%").then(() => undefined, () => undefined);
  });

  it("on a database without the migration the pass does nothing and says so", async () => {
    if (migrated) return;
    sent.length = 0;
    expect(await pass(0, now, true)).toMatchObject({ state: "not migrated", noticed: 0 });
    expect(sent).toEqual([]);
  });

  it("recorded, not sent: each person's urgent mail is recorded under them, measured, and nothing is sent (as the database says: live once 20261201150000 is applied)", async () => {
    if (!migrated) return;
    sent.length = 0;
    const { noticesLive } = await import("@/lib/urgent.server");
    // Every migration applied (E2E_MIGRATIONS=1) includes the switch-on, so the
    // database says live; the stack's own structure stops before it.
    const live = await noticesLive(admin);
    expect(live).toBe(process.env["E2E_MIGRATIONS"] === "1");
    // This pass records only, either way: the next test is the first that sends.
    const counts = (await everyone((i) => pass(i, now, live ? false : undefined))) as any[];
    for (const c of counts) expect(c).toMatchObject({ state: "done", live: false, noticed: 0, reminded: 0 });
    expect(sent).toEqual([]);
    for (let i = 0; i < N; i++) {
      const { data } = await admin.from("urgent_notices").select("message_id, kind, mode, state, noticed_at, link_provider, due_text").eq("user_id", uid(i)).like("message_id", "c%-%");
      const mine = Object.fromEntries((data ?? []).map((r: any) => [String(r.message_id).replace(/^c\d+-/, ""), r]));
      // The request, the link and the deadline; never the code or the receipt; never another person's.
      expect(Object.keys(mine).sort()).toEqual(["deadline", "link", "request"]);
      expect((data ?? []).every((r: any) => String(r.message_id).startsWith(`c${i + 1}-`))).toBe(true);
      expect(mine["request"]).toMatchObject({ kind: "interview_request", mode: "recorded", state: "open", noticed_at: null });
      expect(mine["link"]).toMatchObject({ kind: "scheduling_link", link_provider: "calendly", state: "open" });
      expect(mine["deadline"]).toMatchObject({ kind: "deadline", due_text: "Friday", state: "open" });
    }
  });

  it("live: each person is told once, of their own mail only, with what is asked and the one thing to do; a second reading sends nothing more", async () => {
    if (!migrated) return;
    sent.length = 0;
    const first = (await everyone((i) => pass(i, now, true))) as any[];
    for (const c of first) expect(c).toMatchObject({ live: true, noticed: 3 });
    await everyone((i) => pass(i, later(0.5), true));
    expect(sent).toHaveLength(3 * N);
    for (let i = 0; i < N; i++) {
      const mine = sent.filter((s) => s.who === uid(i));
      expect(mine.map((s) => s.subject.replace(/ - (?!an |pick ).*$/, "")).sort()).toEqual(["ApplyNow: action needed - an employer needs something by Friday", "ApplyNow: action needed - an interview request to answer", "ApplyNow: action needed - pick an interview time"]);
      const link = mine.find((s) => /pick an interview time/.test(s.subject))!;
      expect(link.body).toContain(`Link:     https://calendly.com/synthetic-employer-${i * 1000}/interview`);
      expect(link.body).toContain("To do:    Open the link and pick a time");
      expect(link.body).toContain("(43 hours ago)");
      for (const s of mine) {
        expect(s.body).toContain("This was sent only to you. Nothing has been sent to the employer.");
        // Nobody else's employer is in it.
        for (let k = 0; k < N; k++) if (k !== i) expect(s.body.includes(`Synthetic Employer ${k * 1000} `) || s.body.includes(`synthetic-employer-${k * 1000}/`)).toBe(false);
      }
    }
    const { data } = await admin.from("urgent_notices").select("email_state, noticed_by, mode, reminders").like("message_id", "c%-%");
    expect((data ?? []).every((r: any) => r.email_state === "sent" && r.noticed_by === "email" && r.mode === "live" && r.reminders === 0)).toBe(true);
  });

  it("reminds at twelve hours and a day after, never a third time, and the database itself refuses a third", async () => {
    if (!migrated) return;
    sent.length = 0;
    // The deadline ("by Friday") may pass inside this span on some days; the request and the link have none.
    await everyone((i) => pass(i, later(12.5), true));
    const afterFirst = sent.filter((s) => /reminder 1 of 2/.test(s.subject)).length;
    expect(afterFirst).toBeGreaterThanOrEqual(2 * N);
    await everyone((i) => pass(i, later(20), true));
    expect(sent.filter((s) => /reminder 2 of 2/.test(s.subject))).toHaveLength(0);
    await everyone((i) => pass(i, later(37), true));
    const afterSecond = sent.filter((s) => /reminder 2 of 2/.test(s.subject)).length;
    expect(afterSecond).toBeGreaterThanOrEqual(2 * N);
    const total = sent.length;
    for (const h of [60, 96, 150]) await everyone((i) => pass(i, later(h), true));
    expect(sent.length).toBe(total);
    expect(sent.some((s) => /reminder 3/.test(s.subject))).toBe(false);
    const { data } = await admin.from("urgent_notices").select("id, reminders").eq("user_id", uid(0)).eq("reminders", 2).limit(1);
    expect((data ?? []).length).toBe(1);
    const { error } = await admin.from("urgent_notices").update({ reminders: 3 }).eq("id", data[0].id);
    expect(String(error?.message ?? "")).toMatch(/check constraint/);
  });

  it("an answer stops it: a reply sent from the panel settles that person's notice and nobody else's", async () => {
    if (!migrated) return;
    // A fresh request for everyone; person 1 answers theirs.
    const { forUser } = await import("@/lib/scope.server");
    const { ingestMessages } = await import("@/lib/email.server");
    const t = later(200);
    await everyone((i) =>
      ingestMessages(forUser(admin, uid(i)), [{ message_id: `c${i + 1}-again`, thread_id: `c${i + 1}-t-again`, from_addr: `lead${i + 1}@employer${i * 1000}.example.test`, to_addr: `person${i + 1}@example.test`, subject: "Interview next week?", body: "Hi, we would like to schedule an interview with you. Could you let us know your availability next week?", received_at: new Date(t.getTime() - 600_000).toISOString() }]),
    );
    sent.length = 0;
    await everyone((i) => pass(i, t, true));
    expect(sent).toHaveLength(N);
    await admin.from("emails").update({ reply_state: "sent", replied_at: new Date(t.getTime() + 3_600_000).toISOString() }).eq("user_id", uid(0)).eq("message_id", "c1-again");
    sent.length = 0;
    await everyone((i) => pass(i, new Date(t.getTime() + 13 * 3_600_000), true));
    expect(sent.filter((s) => s.who === uid(0))).toHaveLength(0);
    expect(sent.filter((s) => s.who !== uid(0))).toHaveLength(N - 1);
    const { data } = await admin.from("urgent_notices").select("user_id, state, acted_how, acted_at, received_at").like("message_id", "%-again");
    for (const r of data ?? []) {
      if (r.user_id === uid(0)) expect(r).toMatchObject({ state: "acted", acted_how: "replied" });
      else expect(r.state).toBe("open");
    }
    // Time to action is on the record: an hour and ten minutes from arrival.
    const mine = (data ?? []).find((r: any) => r.user_id === uid(0));
    expect(Math.round((Date.parse(mine.acted_at) - Date.parse(mine.received_at)) / 60_000)).toBe(70);
  });

  it("the feed puts what cannot wait first, for its own person, once notices are live", async () => {
    if (!migrated) return;
    const { forUser } = await import("@/lib/scope.server");
    const { readActivity } = await import("@/lib/journey.server");
    const a = await readActivity(forUser(admin, uid(1)), 90, 50);
    const urgent = a.items.filter((x) => x.urgent);
    expect(urgent.length).toBeGreaterThan(0);
    expect(a.items[0]!.urgent).toBe(true);
    expect(urgent.every((x) => x.needsYou && Boolean(x.noticeId))).toBe(true);
    expect(urgent.some((x) => String(x.link).startsWith("https://calendly.com/synthetic-employer-1000/"))).toBe(true);
  });

  it("a message the older notice already told and one it did not, read in one pass, are both recorded: the database takes them written together (production, 30 Nov: neither was)", async () => {
    if (!migrated) return;
    const { forUser } = await import("@/lib/scope.server");
    const { ingestMessages } = await import("@/lib/email.server");
    const { tellOwner } = await import("@/lib/moments.server");
    const scoped = forUser(admin, uid(0));
    const at = (h: number) => new Date(now.getTime() - h * 3_600_000).toISOString();
    await ingestMessages(scoped, [
      { message_id: "c1-mixlink", thread_id: "c1-t-mixlink", from_addr: "talent1@employer77.example.test", to_addr: "person1@example.test", subject: "Pick a time for your interview with Synthetic Employer 77", body: "Hello, we would like to schedule an interview with you. Please pick a time for a 30-minute phone interview here: https://calendly.com/synthetic-employer-77/interview", received_at: at(2) },
      { message_id: "c1-mixreq", thread_id: "c1-t-mixreq", from_addr: "recruiter1@employer78.example.test", to_addr: "person1@example.test", subject: "Interview request: Store Associate at Synthetic Employer 78", body: "Hi, thank you for your application to Synthetic Employer 78. We would like to schedule an interview with you for the Store Associate role. Could you let us know your availability over the next few days?", received_at: at(1) },
    ] as any);
    await tellOwner(scoped, now);
    const { data: told } = await admin.from("emails").select("message_id, notified_at, moment").eq("user_id", uid(0)).in("message_id", ["c1-mixlink", "c1-mixreq"]);
    // The mix this is about: the link told by the older notice (its "pick a time"), the request not as an interview request (no older notice tells that).
    const said = Object.fromEntries((told ?? []).map((e: any) => [e.message_id, e]));
    expect(Boolean(said["c1-mixlink"]?.notified_at) && said["c1-mixlink"]?.moment === "pick_a_time").toBe(true);
    const r = await pass(0, now, false);
    expect(r.recorded).toBe(2);
    const { data } = await admin.from("urgent_notices").select("message_id, kind, mode, email_state, noticed_by").eq("user_id", uid(0)).in("message_id", ["c1-mixlink", "c1-mixreq"]);
    const by = Object.fromEntries((data ?? []).map((n: any) => [n.message_id, n]));
    expect(by["c1-mixlink"]).toMatchObject({ kind: "scheduling_link", mode: "live", email_state: "sent", noticed_by: "moment_email" });
    expect(by["c1-mixreq"]).toMatchObject({ kind: "interview_request", mode: "recorded", email_state: "none", noticed_by: null });
  });

  it("a booking from a link is asked for only where both of the person's switches are on, and the database refuses it otherwise", async () => {
    if (!migrated || !booking) return;
    const { forUser } = await import("@/lib/scope.server");
    const { saveScheduling } = await import("@/lib/schedprefs.server");
    // Everyone has availability, autopilot and auto-reply; only person 2 turns on both switches.
    const t = later(400);
    const day = (d: number) => new Date(t.getTime() + d * 86_400_000).toISOString().slice(0, 10);
    const slots = [2, 3, 4, 5, 6, 7, 8].map((d) => ({ day: day(d), from: 480, to: 1200, kinds: ["phone", "virtual", "in_person"] }));
    await admin.from("profile").update({ availability_slots: slots, autopilot: true, auto_reply: true }).in("user_id", [uid(0), uid(1)]);
    await admin.from("reply_switches").upsert([{ user_id: uid(0), scheduling: true }, { user_id: uid(1), scheduling: true }], { onConflict: "user_id" });
    expect(await saveScheduling(forUser(admin, uid(1)), { book_from_links: true, days: ["sun", "mon", "tue", "wed", "thu", "fri", "sat"], earliest_min: 480, latest_min: 1200 })).toMatchObject({ ok: true });
    // A fresh link for both, so each has an open scheduling-link notice.
    const { ingestMessages } = await import("@/lib/email.server");
    for (const i of [0, 1])
      await ingestMessages(forUser(admin, uid(i)), [{ message_id: `c${i + 1}-book`, thread_id: `c${i + 1}-t-book`, from_addr: `sched${i + 1}@employer${i * 1000}.example.test`, to_addr: `person${i + 1}@example.test`, subject: "Schedule your interview", body: `We would like to schedule an interview with you. Please pick a time for a 30-minute call: https://calendly.com/synthetic-employer-${i * 1000}/screen`, received_at: new Date(t.getTime() - 40 * 3_600_000).toISOString() }]);
    const r0 = await pass(0, t, true);
    const r1 = await pass(1, t, true);
    expect(r0.booking).toBe(0);
    expect(r1.booking).toBe(1);
    const { data } = await admin.from("booking_requests").select("user_id, message_id, provider, state, minutes, acceptable, valid_until, slot_start, pressed_at");
    expect(data).toHaveLength(1);
    expect(data[0]).toMatchObject({ user_id: uid(1), message_id: "c2-book", provider: "calendly", state: "requested", minutes: 30, slot_start: null, pressed_at: null });
    expect(Array.isArray(data[0].acceptable) && data[0].acceptable.length).toBeGreaterThan(0);
    // Every acceptable time is at least the notice ahead and inside the marked windows.
    for (const s of data[0].acceptable as number[]) expect(s * 1000).toBeGreaterThanOrEqual(t.getTime() + 18 * 3_600_000);
    // The database's own refusals: person 1 has the sub-switch off; a time outside the list is never held.
    const refused = await admin.from("booking_requests").insert({ user_id: uid(0), message_id: "c1-book", link: "https://calendly.com/synthetic-employer-0/screen", provider: "calendly" });
    expect(String(refused.error?.message ?? "")).toMatch(/switched off for this person/);
    const wrong = await admin.from("booking_requests").update({ state: "holding", slot_start: new Date(t.getTime() + 3_600_000).toISOString(), slot_end: new Date(t.getTime() + 5_400_000).toISOString() }).eq("user_id", uid(1)).eq("message_id", "c2-book");
    expect(String(wrong.error?.message ?? "")).toMatch(/not one of the times this person may be booked into/);
  });
});
