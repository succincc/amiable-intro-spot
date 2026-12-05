/* eslint-disable @typescript-eslint/no-explicit-any */
import { beforeEach, describe, expect, it } from "vitest";

import { executorFor, finalReminderWanted, nudgeWanted, providerOf, PROVIDERS, testKindOf } from "./assessagent";
import { markAssessment, runAssessmentAgent } from "./assessagent.server";
import { assessmentDone } from "./assessment";
import { fakeDb } from "./fakedb.testkit";
import { LINKS_MARK } from "./maillinks";
import { assessmentType, momentOf } from "./moments";

// Made-up invitations only.
const NOW = new Date("2026-12-01T15:00:00Z");
const hours = (h: number) => new Date(NOW.getTime() + h * 3_600_000).toISOString();

describe("what an invitation is, from more of the shapes they come in", () => {
  it("a background check and a reference check are the person's own whatever the employer says, and never the form engine's", () => {
    const bg = "Please complete your background check authorization. Our partner Checkr will ask for your details.";
    const provider = providerOf({ link: "https://apply.checkr.com/invite/abc", text: bg });
    expect(provider?.key).toBe("checkr");
    expect(testKindOf(bg, provider, "screening_questionnaire")).toBe("background_check");
    expect(testKindOf("To move forward, please provide three professional references using the link below.", null, "screening_questionnaire")).toBe("reference_check");
    for (const kind of ["background_check", "reference_check"] as const) {
      const d = executorFor({ test_kind: kind, link: "https://x.example.test/y", ai: "permitted", delegation: "permitted", agentLive: true });
      expect(d.executor).toBe("person");
    }
    expect(executorFor({ test_kind: "background_check", link: "https://x.example.test", ai: "not stated", delegation: "not stated" })).toEqual({ executor: "person", reason: "consent_and_identity" });
    expect(executorFor({ test_kind: "reference_check", link: "https://x.example.test", ai: "not stated", delegation: "not stated" })).toEqual({ executor: "person", reason: "their_referees" });
    // A skills test whose footer mentions that an offer depends on a background check is still a skills test.
    expect(testKindOf("Please complete the skills test. Offers are contingent on a background check.", null, "skills_exam")).toBe("skills_test");
  });

  it("more providers are known by their link, their sender or their name, each with its usual kind", () => {
    const k = (m: { link?: string; from?: string; text?: string }) => {
      const p = providerOf(m);
      return p ? `${p.key}:${p.kind}` : null;
    };
    expect(k({ link: "https://app.testdome.com/t/abc" })).toBe("testdome:skills_test");
    expect(k({ from: "no-reply@hireflix.com" })).toBe("hireflix:video_interview");
    expect(k({ text: "Complete your CodinGame assessment" })).toBe("codingame:coding");
    expect(k({ text: "You are invited to a Watson-Glaser critical thinking test" })).toBe("talentlens:cognitive");
    expect(k({ link: "https://www.hireright.com/screening/abc" })).toBe("hireright:background_check");
    expect(k({ text: "SkillSurvey reference request" })).toBe("skillsurvey:reference_check");
    expect(k({ text: "Let your work prove it to us" })).toBeNull();
    // Every provider has one key, a host, and a kind the database knows.
    expect(new Set(PROVIDERS.map((p) => p.key)).size).toBe(PROVIDERS.length);
    for (const p of PROVIDERS) expect(p.hosts.length).toBeGreaterThan(0);
  });

  it("a personality questionnaire's provider is not filed as a test of skill", () => {
    expect(assessmentType("Please complete your Traitify assessment for the role.")).toBe("personality");
    expect(assessmentType("Please complete the online assessment for the role.")).toBe("skills_exam");
  });

  it("a questionnaire behind a button has its link; an invitation's deadline is read from more wordings", () => {
    const body = `Thanks for applying. Please complete a short questionnaire about your availability.${LINKS_MARK}Start the questionnaire: https://careers.northwind-retail.test/q/9f2`;
    expect(momentOf({ category: "action_needed", subject: "A few questions", body }, "America/New_York", NOW)).toMatchObject({ kind: "assessment", link: "https://careers.northwind-retail.test/q/9f2", type: "screening_questionnaire" });
  });

  it("more ways of saying it is done, and a reminder is still not a completion", () => {
    expect(assessmentDone("Your HireVue interview has been completed", "Thank you.")).toBe(true);
    expect(assessmentDone("Assessment complete", "We have what we need.")).toBe(true);
    expect(assessmentDone("Northwind", "We received your completed assessment and will be in touch.")).toBe(true);
    expect(assessmentDone("Thanks", "Thank you for recording your video interview answers.")).toBe(true);
    expect(assessmentDone("Reminder", "Your assessment has not yet been completed. It expires on Friday.")).toBe(false);
    expect(assessmentDone("Your application", "Your application has been received.")).toBe(false);
  });
});

describe("deadlines kept", () => {
  it("the last three hours: once, only for one the person does, and not on top of the last day's reminder", () => {
    const a = { status: "reminded", executor: "person", due_at: hours(2), invited_at: hours(-48), reminded_at: hours(-20), final_reminded_at: null };
    expect(finalReminderWanted(a, NOW)).toBe(true);
    expect(finalReminderWanted({ ...a, final_reminded_at: hours(-1) }, NOW)).toBe(false);
    expect(finalReminderWanted({ ...a, due_at: hours(5) }, NOW)).toBe(false);
    expect(finalReminderWanted({ ...a, due_at: hours(-1) }, NOW)).toBe(false);
    expect(finalReminderWanted({ ...a, executor: "form_engine" }, NOW)).toBe(false);
    expect(finalReminderWanted({ ...a, reminded_at: hours(-1) }, NOW)).toBe(false);
    expect(finalReminderWanted({ ...a, invited_at: hours(-1) }, NOW)).toBe(false);
    expect(finalReminderWanted({ ...a, status: "completed" }, NOW)).toBe(false);
  });
  it("no deadline stated: a note at two days and one at five, and never a third", () => {
    const a = { status: "invited", executor: "person", due_at: null, invited_at: hours(-49), nudges: 0, nudged_at: null };
    expect(nudgeWanted(a, NOW)).toBe(1);
    expect(nudgeWanted({ ...a, invited_at: hours(-30) }, NOW)).toBe(0);
    expect(nudgeWanted({ ...a, invited_at: hours(-121), nudges: 1, nudged_at: hours(-72) }, NOW)).toBe(2);
    expect(nudgeWanted({ ...a, invited_at: hours(-100), nudges: 1, nudged_at: hours(-50) }, NOW)).toBe(0);
    expect(nudgeWanted({ ...a, invited_at: hours(-400), nudges: 2, nudged_at: hours(-200) }, NOW)).toBe(0);
    expect(nudgeWanted({ ...a, due_at: hours(50) }, NOW)).toBe(0);
    expect(nudgeWanted({ ...a, invited_at: hours(-15 * 24) }, NOW)).toBe(0);
    expect(nudgeWanted({ ...a, executor: "form_engine" }, NOW)).toBe(0);
  });
});

describe("the assessment agent's pass, with deadlines", () => {
  const record = (over: any) => ({ status: "invited", kind: "unknown", ai_stance: "not stated", delegation: "not stated", test_kind: "unknown", executor: "person", permission_evidence: [], invited_at: hours(-72), source: "email", nudges: 0, ...over });
  const invite = (id: string, subject: string, body: string, over: any = {}) => ({ message_id: id, thread_id: `t-${id}`, from_addr: "recruiting@employer.example.test", subject, body, received_at: hours(-72), direction: "in", ...over });
  let sent: string[];
  const deps = (live: boolean) => ({ readPage: async () => ({ ok: false as const, why: "failed" }), send: async (subject: string) => (sent.push(subject), { ok: true }), live });
  beforeEach(() => {
    sent = [];
  });

  it("fills in what the record lacked from the invitation: the link behind its button, and its deadline", async () => {
    const db = fakeDb({
      assessments: [record({ id: "a1", message_id: "m1", kind: "screening_questionnaire", link: null, due_at: null, due_text: null })],
      emails: [invite("m1", "A few questions", `Please complete a short questionnaire. You have 10 days to complete it.${LINKS_MARK}Start the questionnaire: https://careers.employer.example.test/q/1`)],
      jobs: [],
      profile: [{ id: 1, timezone: "America/New_York", notify_moments: true }],
    });
    const out = await runAssessmentAgent(db, NOW, deps(false));
    expect(out.filled).toBe(1);
    const a = db.tables["assessments"]![0];
    expect(a).toMatchObject({ link: "https://careers.employer.example.test/q/1", due_text: "10 days", due_from: "stated", test_kind: "screening_questionnaire", executor: "form_engine" });
    expect(a.due_at).toBe(hours(-72 + 240));
    // With a link at last, the factual questionnaire goes to the form engine, once.
    expect(out.queued).toBe(1);
    expect(db.tables["jobs"]!.filter((j) => j.source === "questionnaire")).toHaveLength(1);
  });

  it("the three-hour reminder and the notes for an undated one go only once notices are live", async () => {
    const tables = () => ({
      assessments: [
        // Each was already paused for the member, and they were told (the paused note, owner 5 Dec 2026): what follows is
        // the reminders alone.
        record({ id: "a1", message_id: "m1", provider_key: "shl", link: "https://talentcentral.shl.com/x", due_at: hours(2), due_text: "today", status: "reminded", reminded_at: hours(-20), brief: { paused_told_at: "2026-11-28T16:00:00Z" } }),
        record({ id: "a2", message_id: "m2", provider_key: "testgorilla", link: "https://app.testgorilla.com/x", due_at: null, brief: { paused_told_at: "2026-11-28T16:00:00Z" } }),
      ],
      emails: [invite("m1", "SHL assessment", "Please complete your SHL numerical reasoning test."), invite("m2", "TestGorilla assessment", "Please complete your TestGorilla skills test.")],
      jobs: [],
      profile: [{ id: 1, notify_moments: true }],
      notice_prefs: [],
    });
    const off = fakeDb(tables());
    expect((await runAssessmentAgent(off, NOW, deps(false))).reminded).toBe(0);
    expect(sent).toEqual([]);
    const on = fakeDb(tables());
    expect((await runAssessmentAgent(on, NOW, deps(true))).reminded).toBe(2);
    expect(sent).toEqual(["ApplyNow: an assessment is due within three hours (SHL)", "ApplyNow: an assessment is still open, invited 3 days ago (TestGorilla)"]);
    expect(on.tables["assessments"]![0].final_reminded_at).toBe(NOW.toISOString());
    expect(on.tables["assessments"]![1]).toMatchObject({ nudges: 1, nudged_at: NOW.toISOString() });
    // The same hour again: neither is sent twice.
    await runAssessmentAgent(on, NOW, deps(true));
    expect(sent).toHaveLength(2);
    // The person has switched assessment reminders off: none.
    const quiet = fakeDb({ ...tables(), notice_prefs: [{ assessment_reminders: false }] });
    sent = [];
    await runAssessmentAgent(quiet, NOW, deps(true));
    expect(sent).toEqual([]);
  });

  it("one whose application was turned down is closed, not chased", async () => {
    const db = fakeDb({
      assessments: [record({ id: "a1", message_id: "m1", job_id: "j1", provider_key: "shl", link: "https://talentcentral.shl.com/x" })],
      emails: [invite("m1", "SHL assessment", "Please complete your SHL test.")],
      jobs: [{ id: "j1", status: "rejected", company: "Northwind Retail" }],
      profile: [{ id: 1, notify_moments: true }],
    });
    const out = await runAssessmentAgent(db, NOW, deps(true));
    expect(out.closed).toBe(1);
    expect(db.tables["assessments"]![0]).toMatchObject({ status: "expired", closed_reason: "rejected" });
    expect(sent).toEqual([]);
  });

  it("of several open with one provider, its completion mail completes the one whose employer it names", async () => {
    const db = fakeDb({
      assessments: [
        record({ id: "a1", message_id: "m1", job_id: "j1", provider_key: "hirevue", link: "https://app.hirevue.com/i/1" }),
        record({ id: "a2", message_id: "m2", job_id: "j2", provider_key: "hirevue", link: "https://app.hirevue.com/i/2" }),
      ],
      emails: [
        invite("m1", "HireVue interview", "Record your video interview for Northwind Retail."),
        invite("m2", "HireVue interview", "Record your video interview for Fabrikam Foods."),
        { message_id: "m3", thread_id: "t-x", direction: "in", from_addr: "no-reply@hirevue.com", subject: "Your interview has been completed", body: "Thank you for completing your interview with Fabrikam Foods.", received_at: hours(-1) },
      ],
      jobs: [{ id: "j1", status: "applied", company: "Northwind Retail" }, { id: "j2", status: "applied", company: "Fabrikam Foods, Inc." }],
      profile: [{ id: 1, notify_moments: true }],
    });
    const out = await runAssessmentAgent(db, NOW, deps(false));
    expect(out.completed).toBe(1);
    expect(db.tables["assessments"]!.map((a) => [a.id, a.status, a.completed_by ?? null])).toEqual([["a1", "invited", null], ["a2", "completed", "provider_email"]]);
  });

  it("the person says they did it: their step is done and its reminders stop; the application that waited on it does NOT move on their word", async () => {
    const db = fakeDb({
      assessments: [
        record({ id: "00000000-0000-4000-8000-0000000000a1", message_id: "portal:j1", job_id: "j1", source: "portal" }),
        record({ id: "00000000-0000-4000-8000-0000000000a2", message_id: "portal:j2", job_id: "j2", source: "portal" }),
        record({ id: "00000000-0000-4000-8000-0000000000a3", message_id: "m3" }),
      ],
      jobs: [
        { id: "j1", status: "needs_help", help_reason: "assessment", submitted_at: null, send_hold: null, attempts: 2 },
        { id: "j2", status: "needs_help", help_reason: "assessment", submitted_at: "2026-11-30T10:00:00Z", send_hold: null },
      ],
    });
    const said = await markAssessment(db, "00000000-0000-4000-8000-0000000000a1", "done", NOW);
    expect(said).toMatchObject({ ok: true, resumed: false });
    expect(said.said).toMatch(/once the employer's page or their mail shows the assessment complete/);
    expect(db.tables["assessments"]![0]).toMatchObject({ status: "completed", completed_by: "person" });
    expect(db.tables["assessments"]![0]!.resumed_at ?? null).toBeNull();
    // Deep scan of 0949b97: a self-reported completion resumes nothing by itself.
    expect(db.tables["jobs"]![0]).toMatchObject({ status: "needs_help", help_reason: "assessment", attempts: 2 });
    expect(db.writes.filter((w) => w.table === "jobs")).toEqual([]);
    expect(await markAssessment(db, "00000000-0000-4000-8000-0000000000a2", "done", NOW)).toMatchObject({ ok: true, resumed: false });
    expect(db.tables["jobs"]![1]).toMatchObject({ status: "needs_help", help_reason: "assessment" });
    expect(await markAssessment(db, "00000000-0000-4000-8000-0000000000a3", "not_needed", NOW)).toMatchObject({ ok: true });
    expect(db.tables["assessments"]![2]).toMatchObject({ status: "expired", closed_reason: "not_needed" });
    expect(await markAssessment(db, "00000000-0000-4000-8000-0000000000a1", "done", NOW)).toMatchObject({ ok: false });
    expect(await markAssessment(db, "00000000-0000-4000-8000-0000000000ff", "done", NOW)).toMatchObject({ ok: false });
  });

  it("the engine resumes an application the person reported done only on its own evidence: the provider's page, or mail in the invitation's own conversation", async () => {
    const before = new Date(NOW.getTime() - 3 * 86_400_000).toISOString();
    const reported = (id: string, over: Record<string, unknown>) => ({ ...record({ id, ...over }), status: "completed", completed_by: "person", completed_at: before, resumed_at: null, invited_at: new Date(NOW.getTime() - 6 * 86_400_000).toISOString() });
    const waits = (id: string, over: Record<string, unknown> = {}) => ({ id, status: "needs_help", help_reason: "assessment", submitted_at: null, send_hold: null, attempts: 2, ...over });
    const db = fakeDb({
      assessments: [
        reported("a-page", { message_id: "portal:j-page", job_id: "j-page", link: "https://app.hirevue.com/i/done" }),
        reported("a-mail", { message_id: "m-mail", job_id: "j-mail", link: null }),
        reported("a-none", { message_id: "m-none", job_id: "j-none", link: "https://app.hirevue.com/i/open" }),
        reported("a-pressed", { message_id: "portal:j-pressed", job_id: "j-pressed", link: "https://app.hirevue.com/i/done" }),
        reported("a-held", { message_id: "portal:j-held", job_id: "j-held", link: "https://app.hirevue.com/i/done" }),
        reported("a-own", { message_id: "m-own", job_id: "j-own", link: null }),
      ],
      emails: [
        { message_id: "m-mail", thread_id: "t-mail", direction: "in", subject: "Your assessment", body: "Please complete it.", received_at: new Date(NOW.getTime() - 6 * 86_400_000).toISOString() },
        { message_id: "m-mail-2", thread_id: "t-mail", direction: "in", subject: "Your assessment has been completed", body: "Thank you for completing your assessment.", received_at: new Date(NOW.getTime() - 86_400_000).toISOString() },
        { message_id: "m-none", thread_id: "t-none", direction: "in", subject: "Your assessment", body: "Please complete it.", received_at: new Date(NOW.getTime() - 6 * 86_400_000).toISOString() },
        { message_id: "m-none-2", thread_id: "t-none", direction: "in", subject: "Reminder: your assessment is waiting", body: "You have not completed your assessment yet.", received_at: new Date(NOW.getTime() - 86_400_000).toISOString() },
        // The person's own words in the conversation are not the employer's.
        { message_id: "m-own", thread_id: "t-own", direction: "in", subject: "Your assessment", body: "Please complete it.", received_at: new Date(NOW.getTime() - 6 * 86_400_000).toISOString() },
        { message_id: "m-own-2", thread_id: "t-own", direction: "out", subject: "Re: Your assessment", body: "I have completed the assessment. Thank you.", received_at: new Date(NOW.getTime() - 86_400_000).toISOString() },
      ],
      jobs: [waits("j-page"), waits("j-mail"), waits("j-none"), waits("j-pressed", { submitted_at: before }), waits("j-held", { send_hold: "uncertain" }), waits("j-own")],
    });
    const { resumeReported } = await import("./assessagent.server");
    const readPage = async (link: string) => (/\/done$/.test(link)
      ? { ok: true as const, host: "app.hirevue.com", text: "Thank you. Your interview has been completed and submitted." }
      : { ok: true as const, host: "app.hirevue.com", text: "Welcome. Start your interview when you are ready." });
    const n = await resumeReported(db, NOW, { readPage } as never);
    expect(n).toBe(2);
    const job = (id: string) => db.tables["jobs"]!.find((j) => j.id === id)!;
    const a = (id: string) => db.tables["assessments"]!.find((x) => x.id === id)!;
    expect(job("j-page")).toMatchObject({ status: "queued", help_reason: null, attempts: 0 });
    expect(a("a-page")).toMatchObject({ completed_by: "provider_page", resumed_at: NOW.toISOString() });
    expect(job("j-mail")).toMatchObject({ status: "queued", help_reason: null });
    expect(a("a-mail")).toMatchObject({ completed_by: "employer_email", resumed_at: NOW.toISOString() });
    // No evidence of this program's own: it waits, however long the person has said "done".
    expect(job("j-none")).toMatchObject({ status: "needs_help", help_reason: "assessment", attempts: 2 });
    expect(a("a-none")).toMatchObject({ completed_by: "person", resumed_at: null });
    expect(job("j-own")).toMatchObject({ status: "needs_help", help_reason: "assessment" });
    // Evidence or not, never one whose Submit was pressed or that is held.
    expect(job("j-pressed")).toMatchObject({ status: "needs_help", submitted_at: before });
    expect(job("j-held")).toMatchObject({ status: "needs_help", send_hold: "uncertain" });
    // A second pass finds nothing more to do.
    expect(await resumeReported(db, NOW, { readPage } as never)).toBe(0);
  });
});
