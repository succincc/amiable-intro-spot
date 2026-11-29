import { describe, expect, it } from "vitest";

import * as classify from "./classify.server";
import * as moments from "./moments";
import * as guard from "./replyguard.server";
import * as kinds from "./replykind";
import * as schedlink from "./schedlink";
import * as urgent from "./urgent";

// The reporters are the engine's plain scripts, with the panel's own reading
// code handed in, as when they run on GitHub. Made-up mail only.
// @ts-expect-error: a plain script, untyped
const { actionable } = await import("../../actionable.mjs");
// @ts-expect-error: a plain script, untyped
const { attention, conversations } = await import("../../conversations.mjs");
// @ts-expect-error: a plain script, untyped
const { assessReport, WORDS } = await import("../../assessreport.mjs");

const lib = { ...kinds, ...classify, ...guard, ...moments, ...schedlink, ...urgent };
const NOW = Date.parse("2026-12-01T15:00:00Z");
const ago = (h: number) => new Date(NOW - h * 3_600_000).toISOString();
const mail = (id: string, category: string, subject: string, body: string, h: number, extra: Record<string, unknown> = {}) => ({ message_id: id, thread_id: `t-${id}`, job_id: "j1", direction: "in", category, confidence: "high", from_addr: "jordan.lee@northwind-retail.test", subject, body, received_at: ago(h), reply_state: "none", ...extra });

describe("the actionable report, with what cannot wait", () => {
  const emails = [
    mail("req", "interview", "Interview request", "We would like to schedule an interview. Could you let us know your availability this week?", 5, { kind: "interview_invitation" }),
    mail("link", "interview", "Pick a time", "Please pick a time for your interview: https://calendly.com/northwind/interview", 43, { thread_id: "t-link", from_addr: "talent@fabrikam-foods.test", notified_at: ago(42.6), moment: "pick_a_time" }),
    mail("gt", "interview", "Schedule your interview", "Please select a time: https://goodtime.io/c/abc123", 3, { thread_id: "t-gt", from_addr: "no-reply@goodtime.io", job_id: null }),
    mail("due", "action_needed", "Form needed", "Please submit the attached form by Friday.", 30, { thread_id: "t-due", from_addr: "hr@contoso-care.test" }),
    mail("code", "action_needed", "Your verification code", "Your verification code is 123456.", 2, { thread_id: "t-code", from_addr: "no-reply@ats.example.test" }),
  ];
  const notices = [
    { message_id: "req", kind: "interview_request", mode: "live", state: "open", received_at: ago(5), recorded_at: ago(4.6), noticed_at: ago(4.6), noticed_by: "email", acted_at: null, reminders: 0, email_state: "sent" },
    { message_id: "link", kind: "scheduling_link", mode: "live", state: "acted", received_at: ago(43), recorded_at: ago(42.6), noticed_at: ago(42.6), noticed_by: "moment_email", acted_at: ago(20), acted_how: "booked", reminders: 1, email_state: "sent" },
    { message_id: "due", kind: "deadline", mode: "recorded", state: "open", received_at: ago(30), recorded_at: ago(29.5), noticed_at: null, acted_at: null, reminders: 0, email_state: "none", due_at: new Date(NOW + 80 * 3_600_000).toISOString() },
  ];
  const base = { emails, jobs: [{ id: "j1", status: "applied", company: "Northwind Retail" }], profile: { email: "sam@example.test" }, now: NOW, days: 30, lib, alias: (s: string) => `employer-${s.length}` };
  const find = (lines: string[], start: string) => lines.find((l) => l.trim().startsWith(start)) ?? "";

  it("counts what cannot wait by the engine's own rules, scheduling links by whose page, and how soon each was told and acted on", () => {
    const lines: string[] = actionable({ ...base, notices, live: true });
    expect(find(lines, "what cannot wait")).toBe('  what cannot wait, by the rules as they are now (30 days): {"interview_request":1,"scheduling_link":2,"deadline":1}');
    expect(find(lines, "scheduling links by whose page")).toBe('    scheduling links by whose page {"calendly":1,"goodtime":1}; what is done with them {"notice now; the booking flow is designed for it (off)":1,"notice only: candidate token":1}');
    expect(find(lines, "the older notices")).toContain('told to the person: {"pick_a_time":1}; from arriving to told median 24 min');
    expect(find(lines, "immediate notices, 30 days")).toBe("  immediate notices, 30 days: 3 on record (told or shown 2, recorded only 1); notices are live");
    expect(find(lines, "time to notice")).toContain("median 24 min, p90 24 min, n=2");
    expect(find(lines, "time to notice")).toContain('told by {"email":1,"moment_email":1}');
    expect(find(lines, "time to action")).toContain('median 23.0 h, p90 23.0 h, n=1 (small sample); from told to action median 22.6 h, p90 22.6 h, n=1 (small sample); how {"booked":1}');
    // The GoodTime link is three hours old and has no notice on record: said, as a number that must be 0.
    expect(find(lines, "urgent by the rules, over an hour old")).toBe("    urgent by the rules, over an hour old, with no notice on record (must be 0 once the pass has run) 1");
    // Counts only: no address, link or word of any message.
    expect(lines.join("\n")).not.toMatch(/@|https?:|calendly\.com|Northwind|Please/);
  });
  it("says so plainly where the database has no notices yet, or they are not live", () => {
    expect(find(actionable(base), "immediate notices")).toBe("  immediate notices: the database has none yet (migration 20261130220000 not applied)");
    expect(find(actionable({ ...base, notices: [], live: false }), "immediate notices")).toContain("notices are not live: recorded and measured only, nothing sent");
    // The lines the report always printed are still its first.
    expect(actionable(base)[0]).toBe("messages asking for an answer, 30 days: 5; still actionable 3; not 2");
  });
});

describe("the correspondence report, with immediate attention and scheduling", () => {
  const notices = [
    { kind: "interview_request", state: "acted", received_at: ago(50), noticed_at: ago(49.5), acted_at: ago(40), acted_how: "replied", reminders: 0 },
    { kind: "scheduling_link", state: "open", received_at: ago(10), noticed_at: ago(9.5), acted_at: null, reminders: 0 },
    { kind: "deadline", state: "open", received_at: ago(10), noticed_at: ago(9.5), acted_at: null, reminders: 2 },
  ];
  const slot = "2026-12-03T19:00:00Z";
  const bookings = [
    { state: "booked", provider: "synthetic", acceptable: [Date.parse(slot) / 1000], slot_start: slot, pressed_at: ago(3), created_at: ago(5) },
    { state: "stopped", provider: "synthetic", acceptable: [Date.parse(slot) / 1000], slot_start: null, pressed_at: null, created_at: ago(4) },
  ];
  it("says how soon interview requests reached the person, and what became of each booking", () => {
    const lines: string[] = attention({ notices, sched: { book_from_links: true }, bookings, switches: { scheduling: true }, now: NOW, days: 30 });
    expect(lines[0]).toBe('  immediate attention: interview requests and scheduling links on record 2 {"interview_request":1,"scheduling_link":1}; told 2 (time to notice median 30 min, p90 30 min, n=2 (small sample)); acted on 1 {"replied":1} (time to action median 10.0 h, p90 10.0 h, n=1 (small sample)); still open 1; reminders sent 0');
    expect(lines[1]).toBe('  scheduling: preferences saved; arrange interview times on, book from links on (both are needed, and a provider the owner has allowed: none as shipped); booking requests 2 {"booked":1,"stopped":1}');
    expect(lines[2]).toBe("    booking safety (each must be 0): a time chosen outside the acceptable ones 0; confirmed without the press on record 0; uncertain bookings tried again 0 (the database refuses it)");
  });
  it("counts what must be zero from the rows themselves, and says where the tables are not there yet", () => {
    const bad = [{ state: "booked", acceptable: [1], slot_start: slot, pressed_at: null, created_at: ago(1) }];
    expect(attention({ notices: [], sched: null, bookings: bad, switches: {}, now: NOW, days: 30 })[2]).toContain("a time chosen outside the acceptable ones 1; confirmed without the press on record 1");
    expect(attention({ notices: [], sched: null, bookings: [], switches: {}, now: NOW, days: 30 })[1]).toContain("preferences not saved (nothing is narrowed); arrange interview times off, book from links off");
    expect(attention({ now: NOW })).toEqual(["  immediate attention: the database has no notices yet (migration 20261130220000 not applied)", "  scheduling: the database has no scheduling preferences yet (migration 20261130221000 not applied)"]);
    // They are the report's last lines; everything it printed before is still there.
    const all: string[] = conversations({ now: NOW, days: 30 });
    expect(all[0]).toMatch(/^conversations, 30 days/);
    expect(all.slice(-2)).toEqual(attention({ now: NOW }));
  });
});

describe("the words the reporters print", () => {
  it("every scheduling provider, kind of page and kind of notice the engine can write is listed for the public log", async () => {
    // @ts-expect-error: a plain script, untyped
    const { NOTICE_WORDS } = await import("../../reporting.mjs");
    const listed = new Set(Object.values(NOTICE_WORDS as Record<string, string>).join(" ").split(" "));
    expect(schedlink.SCHED_PROVIDERS.map((p) => p.key).filter((k) => !listed.has(k))).toEqual([]);
    expect(urgent.URGENT_KINDS.filter((k) => !listed.has(k))).toEqual([]);
    for (const p of schedlink.SCHED_PROVIDERS) for (const w of p.flow.split("_")) expect(listed.has(w)).toBe(true);
  });
});

describe("the assessment report, with deadlines", () => {
  const at = (h: number) => new Date(NOW - h * 3_600_000).toISOString();
  const row = (over: Record<string, unknown>) => ({ status: "invited", provider_key: null, test_kind: "unknown", ai_stance: "not stated", delegation: "not stated", executor: "person", executor_reason: "delegation_not_stated", invited_at: at(100), nudges: 0, has_link: true, ...over });
  it("says how many have a date and a link at all, reminders by stage, and why any was closed", () => {
    const rows = [
      row({ due_at: at(-40), due_from: "stated", early_reminded_at: at(30), reminded_at: at(5) }),
      row({ has_link: false, nudges: 2 }),
      row({ status: "expired", closed_reason: "rejected" }),
      row({ status: "completed", completed_by: "person", completed_at: at(3), due_at: at(-10), final_reminded_at: at(5) }),
      row({ test_kind: "background_check", executor_reason: "consent_and_identity", provider_key: "checkr" }),
    ];
    const lines: string[] = assessReport({ assessments: rows, now: NOW, days: 60 });
    const find = (s: string) => lines.find((l) => l.includes(s)) ?? "";
    expect(find("deadline keeping")).toBe("  deadline keeping: a due date on record 2 of 5 (read from the invitation's own words 1); a link on record 4 of 5; still open with neither a date nor a link 1");
    expect(find("reminders by stage")).toBe("    reminders by stage: three days ahead 1, the last day 1, the last three hours 1; notes on ones with no date 2 (two at most each; more than two, must be 0: 0)");
    expect(find("closed without being done")).toBe('    closed without being done {"rejected":1}; marked done by the person 1; a background or reference check left to the person 1 of 1');
    expect(lines.join("\n")).not.toMatch(/https?:/);
  });
  it("on a database without the deadline columns says so, and the production shape of today reads as it is: no dates, links missing", () => {
    // Six invited, none with a due date, two with no link: what the public log of 29 Nov showed.
    const rows = Array.from({ length: 6 }, (_, i) => ({ status: "invited", kind: i < 2 ? "screening_questionnaire" : "skills_exam", ai_stance: "not stated", invited_at: at(100 + i), has_link: i >= 2 }));
    const lines: string[] = assessReport({ assessments: rows, now: NOW, days: 60 });
    expect(lines.find((l) => l.includes("deadline keeping"))).toBe("  deadline keeping: a due date on record 0 of 6; a link on record 4 of 6; still open with neither a date nor a link 2");
    expect(lines.at(-1)).toBe("    the three-hour reminder, notes on undated ones and closing reasons are not in the database yet (migration 20261130222000 not applied)");
  });
  it("every provider, kind and reason the agent can write is a word the public log prints whole", async () => {
    const { PROVIDERS, TEST_KINDS } = await import("./assessagent");
    const words = new Set(`${WORDS.providers} ${WORDS.kinds} ${WORDS.reasons} ${WORDS.states}`.split(" "));
    expect(PROVIDERS.map((p) => p.key).filter((k) => !words.has(k))).toEqual([]);
    expect(TEST_KINDS.filter((k) => !words.has(k))).toEqual([]);
    for (const w of ["consent_and_identity", "their_referees", "past_due", "page_expired", "rejected", "not_needed", "person", "stated"]) expect(words.has(w)).toBe(true);
  });
});
