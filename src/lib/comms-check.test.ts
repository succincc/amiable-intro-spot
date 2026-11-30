import { describe, expect, it } from "vitest";

import * as assessfill from "./assessfill";
import * as classify from "./classify.server";
import * as deadline from "./deadline";
import * as urgent from "./urgent";

// The two reporters of 1 Dec (noticecheck.mjs, assessgap.mjs), with the
// engine's own reading code handed in as on GitHub. Made-up mail only.
// @ts-expect-error: a plain script, untyped
const { noticeCheck, wrongBy } = await import("../../noticecheck.mjs");
// @ts-expect-error: a plain script, untyped
const { assessGap } = await import("../../assessgap.mjs");

const NOW = Date.parse("2026-12-01T15:00:00Z");
const ago = (h: number) => new Date(NOW - h * 3_600_000).toISOString();
const lib = { ...classify, ...urgent };
const mail = (id: string, category: string, subject: string, body: string, h: number, extra: Record<string, unknown> = {}) => ({ message_id: id, thread_id: `t-${id}`, job_id: "j1", direction: "in", category, confidence: "high", from_addr: "jordan.lee@northwind-retail.test", subject, body, received_at: ago(h), created_at: ago(h - 0.2), ...extra });
const row = (id: string, kind: string, h: number, extra: Record<string, unknown> = {}) => ({ message_id: id, thread_id: `t-${id}`, job_id: "j1", kind, mode: "recorded", state: "open", received_at: ago(h), recorded_at: ago(h - 0.5), noticed_at: null, email_state: "none", reminders: 0, ...extra });
const find = (lines: string[], start: string) => (lines.find((l) => l.trim().startsWith(start)) ?? "").trim();

describe("noticecheck: are the recorded notices right, and each said once", () => {
  const emails = [
    mail("req", "interview", "Interview request", "We would like to schedule an interview. Could you let us know your availability this week?", 5),
    mail("req2", "interview", "Re: Interview request", "Following up: could you share your availability for an interview?", 2, { thread_id: "t-req" }),
    mail("code", "action_needed", "Your verification code", "Your verification code is 123456. It expires in 10 minutes.", 6, { from_addr: "jordan.lee@northwind-retail.test" }),
    mail("due", "action_needed", "Form needed", "Please submit the attached form by Friday.", 30, { thread_id: "t-due", job_id: "j2", from_addr: "hr@contoso-care.test" }),
    mail("old", "interview", "Interview", "We would like to invite you to interview. When are you available?", 100, { thread_id: "t-old", job_id: "j3", from_addr: "maria@fabrikam-foods.test" }),
    mail("missed", "interview", "Interview", "We would like to invite you to an interview. What times work for you?", 8, { thread_id: "t-missed", job_id: "j4", from_addr: "li@tailspin-toys.test" }),
  ];
  const notices = [
    row("req", "interview_request", 5),
    row("req2", "interview_request", 2, { thread_id: "t-req" }),
    row("code", "deadline", 6, { thread_id: "t-code", job_id: "j9" }),
    row("due", "deadline", 30, { thread_id: "t-due", job_id: "j2", due_at: new Date(NOW + 50 * 3_600_000).toISOString() }),
    row("old", "interview_request", 100, { thread_id: "t-old", job_id: "j3" }),
  ];
  const base = { notices, emails, profile: { email: "sam@example.test" }, live: false, now: NOW, days: 14, lib };

  it("counts rows by kind and mode, duplicates per message and conversation, wrong ones by rule, misses, and the switch-on", () => {
    const lines: string[] = noticeCheck(base);
    expect(lines[0]).toBe("immediate notices, 14 days: 5 rows; notices are not live (recorded only, nothing sent)");
    expect(find(lines, "by kind and mode")).toBe('by kind and mode {"interview_request recorded":3,"deadline recorded":2}');
    // Two open notices from one sender in one conversation: the newer should have overtaken the older.
    expect(find(lines, "once:")).toBe("once: rows for one message (must be 0) 0; conversations with more than one row 1, with more than one told or open 1, of those from one sender (must be 0) 1; applications with more than one open row of one kind 1");
    // What that conversation is: neither told yet, both open, one application, a link each (none).
    expect(find(lines, "told twice by one sender")).toBe('told twice by one sender: who told {"not told yet (open)":2}; kinds {"interview_request":2}; each {"one application, a link shared, open now 2, told by this pass 0":1}');
    expect(find(lines, "gate before switching on")).toBe("gate before switching on: wrong 1, missed 1, rows for one message 0, two open from one sender in a conversation (not an assessment) 1, one assessment told or open twice (the same address) 0, told twice by this pass 0: holds (small sample)");
    expect(find(lines, "wrong by a fixed rule")).toContain('1 of 5 whose message was read {"a code":1}');
    expect(find(lines, "missed:")).toBe('missed: urgent by the rules since the pass began, over an hour old, with no row (must be 0) 1 of 5 {"interview_request":1}');
    expect(find(lines, "how fast:")).toContain("arriving to recorded (when the person would have been told) median 30 min");
    // Switch-on: only messages up to 72 hours old are emailed; the 100-hour-old one is shown in the panel only.
    expect(find(lines, "switch-on")).toBe('switch-on, the first live reading: open and not yet told 5 {"emailed at the first reading":4,"shown in the panel only: over 72 hours old":1}; emails at most 4 (must be 6 or fewer)');
    expect(lines.join("\n")).not.toMatch(/@|https?:|Northwind|northwind|Interview request|123456/);
  });
  it("never emails more than six at the first live reading, and none where the person's emails are off", () => {
    const many = Array.from({ length: 9 }, (_, i) => mail(`m${i}`, "interview", "Interview", "We would like to invite you to interview. When are you available?", 3 + i, { thread_id: `t${i}`, job_id: `j${i}`, from_addr: `p${i}@contoso-care.test` }));
    const rows = many.map((m, i) => row(m.message_id, "interview_request", 3 + i, { thread_id: `t${i}`, job_id: `j${i}` }));
    expect(find(noticeCheck({ ...base, emails: many, notices: rows }), "switch-on")).toBe('switch-on, the first live reading: open and not yet told 9 {"emailed at the first reading":6,"emailed at a later reading (six a reading)":3}; emails at most 6 (must be 6 or fewer)');
    expect(find(noticeCheck({ ...base, emails: many, notices: rows, profile: { email: "sam@example.test", notify_moments: false } }), "switch-on")).toContain('{"shown in the panel only: the person\'s emails are off":9}; emails at most 0');
  });
  it("reads each wrong notice by the first rule that holds", () => {
    const n = { kind: "interview_request", link: null, due_at: null };
    expect(wrongBy(n, null, lib)).toBe("message not found");
    expect(wrongBy(n, { ...mail("x", "interview", "ApplyNow: action needed", "x", 1) }, lib)).toBe("the person's own or this program's mail");
    expect(wrongBy(n, mail("x", "interview", "Interview", "We would like to invite you to interview. When are you available?", 1, { from_addr: "no-reply@ats.example.test" }), lib)).toBe("an automated sender, nothing to open or act by");
    expect(wrongBy(n, mail("x", "interview", "Thank you for applying", "We have received your application and will review it.", 1), lib)).toBe("a receipt");
    expect(wrongBy(n, mail("x", "interview", "Interview", "We would like to invite you to interview. When are you available?", 1), lib)).toBeNull();
  });
  it("passes the gate on assessments the older notices told one by one, and holds it on one assessment told twice or a notice this pass told twice", () => {
    const a = (id: string, h: number, link: string, extra: Record<string, unknown> = {}) =>
      row(id, "assessment", h, { thread_id: "t-a", mode: "live", noticed_at: ago(h - 0.1), noticed_by: "moment_email", email_state: "sent", link, ...extra });
    const am = (id: string, h: number) => mail(id, "action_needed", "Your assessment", "Please complete the online assessment for your application within 5 days.", h, { thread_id: "t-a", from_addr: "noreply@assess-provider.test" });
    const emails2 = [am("a1", 50), am("a2", 20)];
    const two = [a("a1", 50, "https://assess-provider.test/invite/111?utm=1"), a("a2", 20, "https://assess-provider.test/invite/222?utm=2")];
    expect(find(noticeCheck({ ...base, emails: emails2, notices: two }), "gate before switching on")).toMatch(/assessment\) 0, one assessment told or open twice \(the same address\) 0, told twice by this pass 0: /);
    const again = [a("a1", 50, "https://assess-provider.test/invite/111?utm=1"), a("a2", 20, "https://assess-provider.test/invite/111?utm=2")];
    expect(find(noticeCheck({ ...base, emails: emails2, notices: again }), "gate before switching on")).toContain("one assessment told or open twice (the same address) 1");
    const byPass = [a("a1", 50, "https://assess-provider.test/invite/111", { noticed_by: "email" }), a("a2", 20, "https://assess-provider.test/invite/222", { noticed_by: "feed" })];
    expect(find(noticeCheck({ ...base, emails: emails2, notices: byPass }), "gate before switching on")).toContain("told twice by this pass 1: holds");
  });

  it("says so where the database has no notices", () => {
    expect(noticeCheck({ notices: null })).toEqual(["immediate notices: the database has none yet (migration 20261130220000 not applied)"]);
  });
});

describe("assessgap: why no due date, and what the backfill would fill", () => {
  const glib = { ...assessfill, ...deadline };
  const emails = [
    // An invitation stored before links were kept: no address, and no deadline.
    mail("inv1", "action_needed", "Complete your assessment", "Please complete the online assessment for the Store Associate role. Click the button below to begin.", 200, { job_id: "j1" }),
    // An invitation that states its deadline.
    mail("inv2", "action_needed", "Next step: skills test", "Please complete the skills test within 5 days.\n\n[Links in this message]\nStart the test: https://app.testgorilla.com/invite/abc", 30, { job_id: "j2", thread_id: "t-inv2" }),
    // Mail about an application stopped at the employer's page: a reminder that states the deadline.
    mail("rem3", "action_needed", "Reminder: your assessment", "Your assessment expires in 3 days. Complete it here: https://tts.traitify.com/assess/xyz", 20, { job_id: "j3", thread_id: "t-rem3" }),
    // A completion for the second.
    mail("done2", "other", "Assessment completed", "Thank you for completing the skills test.", 10, { job_id: "j2", thread_id: "t-inv2" }),
  ];
  const assessments = [
    { id: "a1", job_id: "j1", message_id: "inv1", source: "email", link: null, due_at: null, provider_key: null, test_kind: "unknown", status: "invited", invited_at: ago(200) },
    { id: "a2", job_id: "j2", message_id: "inv2", source: "email", link: "https://app.testgorilla.com/invite/abc", due_at: null, provider_key: null, test_kind: "unknown", status: "invited", invited_at: ago(30) },
    { id: "a3", job_id: "j3", message_id: "portal:j3", source: "portal", link: "https://jobs.example.test/apply/3", due_at: null, provider_key: null, test_kind: "unknown", status: "invited", invited_at: ago(22) },
    { id: "a4", job_id: "j4", message_id: "portal:j4", source: "portal", link: "https://jobs.example.test/apply/4", due_at: null, provider_key: null, test_kind: "unknown", status: "invited", invited_at: ago(22) },
  ];
  it("says why, per record, and the backfill fills each gap once", () => {
    const lines: string[] = assessGap({ assessments, emails, profile: { email: "sam@example.test" }, now: NOW, lib: glib });
    expect(lines[0]).toBe('assessments open, 60 days: 4 of 4; by where recorded {"email":2,"portal":2}; no due date 4; no link 1');
    expect(find(lines, "why no due date")).toBe('why no due date {"the invitation states no deadline":1,"the invitation states one (the backfill takes it)":1,"recorded at the employer\'s page; mail about its assessment states one (the backfill takes it)":1,"recorded at the employer\'s page; no mail about its assessment":1}');
    expect(find(lines, "why no link")).toBe('why no link {"stored before links were kept (no links section): read again once from Gmail":1}');
    expect(find(lines, "the backfill")).toContain('"due":2');
    expect(find(lines, "the backfill")).toContain('"done":1');
    expect(find(lines, "the backfill")).toContain("a second run fills more (must be 0) 0");
    expect(lines.join("\n")).not.toMatch(/@|https?:|Store Associate|testgorilla\.com/);
  });
});
