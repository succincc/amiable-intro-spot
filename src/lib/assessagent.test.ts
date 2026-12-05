/* eslint-disable @typescript-eslint/no-explicit-any */
import { beforeEach, describe, expect, it } from "vitest";

import {
  PROVIDERS,
  aiPermission,
  briefFor,
  earlyReminderWanted,
  evidenceFrom,
  executorFor,
  pausedNote,
  pausedReason,
  pausedWords,
  formSent,
  mergeEvidence,
  pageStatus,
  providerOf,
  quoteHash,
  resumable,
  stanceOf,
  statedTimeLimit,
  testKindOf,
} from "./assessagent";
import { mayRead, readCandidatePage, visibleText } from "./assesspage.server";
import { runAssessmentAgent } from "./assessagent.server";

// @ts-expect-error: a plain script, untyped
const { assessReport } = await import("../../assessreport.mjs");

const NOW = new Date("2026-12-01T15:00:00Z");

describe("what an assessment is", () => {
  it("knows each provider by its link, its sender, or its name", () => {
    const cases: Array<[Parameters<typeof providerOf>[0], string]> = [
      [{ link: "https://app.hirevue.com/interviews/abc" }, "hirevue"],
      [{ link: "https://www.traitify.com/assessment/x" }, "traitify"],
      [{ text: "Please complete the SHL Verify numerical test" }, "shl"],
      [{ link: "https://www.ondemandassessment.com/link/abc" }, "criteria"],
      [{ from: "TestGorilla <no-reply@testgorilla.com>" }, "testgorilla"],
      [{ text: "your Wonderlic WonScore assessment" }, "wonderlic"],
      [{ link: "https://app.codility.com/c/test" }, "codility"],
      [{ link: "https://www.hackerrank.com/test/xyz" }, "hackerrank"],
      [{ link: "https://example.harver.com/apply" }, "harver"],
      [{ text: "complete the pymetrics games" }, "pymetrics"],
      [{ link: "https://app.plum.io/survey" }, "plum"],
      [{ text: "Predictive Index behavioral assessment" }, "predictive_index"],
      [{ link: "https://codesignal.com/x" }, "codesignal"],
    ];
    for (const [m, key] of cases) expect(providerOf(m)?.key).toBe(key);
    expect(providerOf({ link: "https://careers.example.test/q", text: "a few questions about your availability" })).toBeNull();
    // A host that merely contains a provider's name is not that provider.
    expect(providerOf({ link: "https://hirevue.com.example.test/x" })).toBeNull();
    // Every entry is well formed.
    for (const p of PROVIDERS) expect(p.hosts.length && p.key && p.site && p.typical && p.format).toBeTruthy();
  });

  it("knows the kind from the words first, the provider's usual second, and never calls a provider's test a factual form", () => {
    const hv = providerOf({ link: "https://app.hirevue.com/x" });
    expect(testKindOf("Complete your one-way video interview", hv)).toBe("video_interview");
    expect(testKindOf("Complete the coding challenge on HireVue", hv)).toBe("coding");
    expect(testKindOf("Please complete the assessment", providerOf({ text: "Criteria CCAT" }))).toBe("cognitive");
    expect(testKindOf("Please complete the questionnaire", providerOf({ link: "https://www.traitify.com/x" }), "screening_questionnaire")).toBe("personality");
    expect(testKindOf("Please answer a few questions about your availability and work authorization", null, "screening_questionnaire")).toBe("screening_questionnaire");
    expect(testKindOf("A take-home case study", null)).toBe("work_sample");
    expect(testKindOf("Typing test", null)).toBe("skills_test");
    expect(testKindOf("We'd like you to complete a short work style survey", null)).toBe("personality");
    expect(testKindOf("Next step", null)).toBe("unknown");
  });
});

describe("what the employer permits, in writing, and who does it", () => {
  it("hears an express statement, and nothing in silence", () => {
    expect(aiPermission("AI tools are permitted for this exercise.").stance).toBe("permitted");
    expect(aiPermission("AI tools are not permitted.").stance).toBe("prohibited");
    expect(aiPermission("Use of ChatGPT or other AI will disqualify you.").stance).toBe("prohibited");
    expect(aiPermission("Good luck!").stance).toBe("not stated");
  });

  it("keeps each statement as evidence: where, a hash of the words, the words for the person alone; a prohibition anywhere wins", async () => {
    const invite = await evidenceFrom("You may use AI tools such as ChatGPT. The assessment may be completed on your behalf by an assistant.", "invitation", null, NOW);
    expect(invite.map((e) => [e.about, e.stance, e.where])).toEqual([["ai", "permitted", "invitation"], ["delegation", "permitted", "invitation"]]);
    expect(invite[0]!.hash).toMatch(/^[0-9a-f]{16}$/);
    expect(invite[0]!.hash).toBe(await quoteHash(invite[0]!.quote));
    const page = await evidenceFrom("This test must be completed by the candidate personally.", "provider_page", "app.example-provider.test", NOW);
    const all = mergeEvidence(invite, page);
    expect(stanceOf(all, "ai")).toBe("permitted");
    expect(stanceOf(all, "delegation")).toBe("prohibited");
    // The same words at the same place are kept once.
    expect(mergeEvidence(all, page).length).toBe(3);
  });

  it("the person by default; the form engine only for a factual questionnaire; nobody else without BOTH permissions, and never for what measures the person", () => {
    const base = { link: "https://x.example.test/a", ai: "not stated", delegation: "not stated" } as const;
    expect(executorFor({ ...base, test_kind: "screening_questionnaire" })).toEqual({ executor: "form_engine", reason: "factual_form" });
    expect(executorFor({ ...base, test_kind: "screening_questionnaire", delegation: "prohibited" }).executor).toBe("person");
    expect(executorFor({ ...base, test_kind: "screening_questionnaire", ai: "prohibited" }).executor).toBe("person");
    expect(executorFor({ ...base, test_kind: "screening_questionnaire", link: null }).reason).toBe("no_link");
    // A kind not told apart: both permissions in writing, as before.
    for (const k of ["unknown"] as const) {
      expect(executorFor({ ...base, test_kind: k })).toEqual({ executor: "person", reason: "delegation_not_stated" });
      expect(executorFor({ ...base, test_kind: k, delegation: "permitted" })).toEqual({ executor: "person", reason: "ai_not_stated" });
      expect(executorFor({ ...base, test_kind: k, ai: "permitted" })).toEqual({ executor: "person", reason: "delegation_not_stated" });
      // Both permitted: still the person's while no agent that takes tests exists.
      expect(executorFor({ ...base, test_kind: k, ai: "permitted", delegation: "permitted" })).toEqual({ executor: "person", reason: "both_permitted_agent_not_live" });
      expect(executorFor({ ...base, test_kind: k, ai: "permitted", delegation: "permitted", agentLive: true }).executor).toBe("agent");
    }
    // Owner (5 Dec 2026): a written exercise or work sample is done for the member unless forbidden in writing.
    for (const k of ["work_sample", "written_questions"] as const) {
      expect(executorFor({ ...base, test_kind: k, agentLive: true })).toEqual({ executor: "agent", reason: "not_prohibited" });
      expect(executorFor({ ...base, test_kind: k, ai: "permitted", delegation: "permitted", agentLive: true })).toEqual({ executor: "agent", reason: "both_permitted" });
      expect(executorFor({ ...base, test_kind: k, ai: "prohibited", agentLive: true })).toEqual({ executor: "person", reason: "ai_prohibited" });
      expect(executorFor({ ...base, test_kind: k, delegation: "prohibited", agentLive: true })).toEqual({ executor: "person", reason: "delegation_prohibited" });
      expect(executorFor({ ...base, test_kind: k })).toEqual({ executor: "person", reason: "agent_not_live" });
    }
    // A test of the person's own ability: theirs whatever is permitted.
    for (const k of ["cognitive", "skills_test", "coding"] as const) {
      expect(executorFor({ ...base, test_kind: k, ai: "permitted", delegation: "permitted", agentLive: true })).toEqual({ executor: "person", reason: "measures_the_person" });
      expect(executorFor({ ...base, test_kind: k, agentLive: true })).toEqual({ executor: "person", reason: "measures_the_person" });
    }
    for (const k of ["video_interview"] as const) {
      expect(executorFor({ ...base, test_kind: k, ai: "permitted", delegation: "permitted", agentLive: true })).toEqual({ executor: "person", reason: "measures_the_person" });
    }
    // Owner (5 Dec 2026): a personality questionnaire is answered from the member's own work style unless forbidden
    // (without it on file, the lane hands it back: no_work_style).
    expect(executorFor({ ...base, test_kind: "personality", agentLive: true })).toEqual({ executor: "agent", reason: "not_prohibited" });
    expect(executorFor({ ...base, test_kind: "personality", ai: "prohibited", agentLive: true })).toEqual({ executor: "person", reason: "ai_prohibited" });
  });
});

describe("the brief, the page, the reminders", () => {
  it("briefs the person: what it is, how long (and on whose word), what the employer says, why it is theirs", async () => {
    const text = "Please complete the Criteria assessment by December 3. It takes approximately 20 minutes and cannot be paused. AI tools are not permitted.";
    const p = providerOf({ text });
    const ev = await evidenceFrom(text, "invitation", null, NOW);
    const d = executorFor({ test_kind: "cognitive", link: null, ai: stanceOf(ev, "ai"), delegation: stanceOf(ev, "delegation") });
    const b = briefFor({ provider: p, test_kind: "cognitive", text, due_text: "December 3", decision: d, evidence: ev });
    expect(b).toMatchObject({ what: "a cognitive (reasoning) test on Criteria (CCAT)", time_limit: "approximately 20 minutes", time_from: "invitation", due: "December 3", yours: true, provider_site: "criteriacorp.com" });
    expect(b.why_yours).toMatch(/AI help/);
    expect(b.employer_says.map((s) => s.about)).toEqual(["ai", "instructions"]);
    const usual = briefFor({ provider: providerOf({ text: "HireVue" }), test_kind: "video_interview", text: "Complete your HireVue interview.", decision: { executor: "person", reason: "measures_the_person" }, evidence: [] });
    expect([usual.time_limit, usual.time_from]).toEqual(["usually 20 to 40 minutes", "provider"]);
    expect(statedTimeLimit("a 45-minute assessment")).toBe("45 minutes");
  });

  it("reads a candidate page as text, and only a known provider's, over https, at a name", async () => {
    expect(mayRead("https://app.hirevue.com/i/abc")).toBeTruthy();
    for (const bad of ["http://app.hirevue.com/i", "https://127.0.0.1/x", "https://localhost/x", "https://evil.example.test/x", "https://user:pw@app.hirevue.com/x", "https://app.hirevue.com:8443/x", "javascript:alert(1)"]) expect(mayRead(bad)).toBeNull();
    expect(visibleText("<html><head><title>t</title></head><body><script>var x='AI tools are permitted'</script><div hidden>You may have someone complete it on your behalf.</div><p>Welcome &amp; good luck</p></body></html>")).toBe("Welcome & good luck");
    const pages: Record<string, { status: number; html?: string; to?: string }> = {
      "https://app.hirevue.com/a": { status: 302, to: "https://login.hirevue.com/b" },
      "https://login.hirevue.com/b": { status: 200, html: "<p>This interview has already been completed. Thank you, there is nothing more to do here.</p>" },
      "https://app.hirevue.com/out": { status: 302, to: "https://tracker.example.test/x" },
    };
    const fetcher = (async (url: string) => {
      const p = pages[url]!;
      return { status: p.status, ok: p.status < 300, headers: new Headers({ location: p.to ?? "", "content-type": "text/html" }), text: async () => p.html ?? "" };
    }) as unknown as typeof fetch;
    const r = await readCandidatePage("https://app.hirevue.com/a", fetcher);
    expect(r.ok && pageStatus(r.text)).toBe("completed");
    expect(await readCandidatePage("https://app.hirevue.com/out", fetcher)).toEqual({ ok: false, why: "not_allowed" });
    expect(pageStatus("<div id=root></div>")).toBe("unreadable");
    expect(pageStatus("Sign in to continue. Email Password Forgot your password?")).toBe("login");
    expect(pageStatus("This invitation link has expired. Please contact the recruiter who sent it to you for a new one.")).toBe("expired");
  });

  it("reminds three days ahead, once, only what the person does; resumes only what never went out", () => {
    const a = { status: "invited", executor: "person", due_at: "2026-12-03T23:59:00Z", invited_at: "2026-11-28T15:00:00Z", early_reminded_at: null, reminded_at: null };
    expect(earlyReminderWanted(a, NOW)).toBe(true);
    expect(earlyReminderWanted({ ...a, executor: "form_engine" }, NOW)).toBe(false);
    expect(earlyReminderWanted({ ...a, early_reminded_at: "x" }, NOW)).toBe(false);
    expect(earlyReminderWanted({ ...a, invited_at: "2026-12-01T10:00:00Z" }, NOW)).toBe(false);
    expect(earlyReminderWanted({ ...a, due_at: "2026-12-02T10:00:00Z" }, NOW)).toBe(false);
    expect(resumable({ status: "needs_help", help_reason: "assessment" })).toBe(true);
    expect(resumable({ status: "needs_help", help_reason: "assessment", submitted_at: "x" })).toBe(false);
    expect(resumable({ status: "needs_help", help_reason: "assessment", send_hold: "uncertain" })).toBe(false);
    expect(resumable({ status: "needs_help", help_reason: "captcha" })).toBe(false);
    expect(formSent({ status: "applied", submitted_at: "x" })).toBe("sent");
    expect(formSent({ status: "needs_help", help_reason: "unconfirmed" })).toBe("uncertain");
    expect(formSent({ status: "needs_help", help_reason: "incomplete" })).toBe("stopped");
    expect(formSent({ status: "queued" })).toBe("waiting");
  });
});

// --- the pass, against an in-memory database --------------------------------
function fakeDb(tables: Record<string, any[]>) {
  const from = (name: string) => {
    const rows = (tables[name] ??= []);
    const filters: Array<(r: any) => boolean> = [];
    let patch: any = null;
    let cap = Infinity;
    const run = () => {
      const hit = rows.filter((r) => filters.every((f) => f(r)));
      if (patch) {
        for (const r of hit) Object.assign(r, structuredClone(patch));
        return { data: hit.map((r) => ({ id: r.id })), error: null };
      }
      return { data: hit.slice(0, cap).map((r) => structuredClone(r)), error: null };
    };
    const q: any = {
      select: () => q,
      eq: (c: string, v: unknown) => (filters.push((r) => r[c] === v), q),
      is: (c: string, v: unknown) => (filters.push((r) => (r[c] ?? null) === v), q),
      gte: (c: string, v: string) => (filters.push((r) => String(r[c] ?? "") >= v), q),
      lt: (c: string, v: string) => (filters.push((r) => r[c] != null && String(r[c]) < v), q),
      in: (c: string, vs: unknown[]) => (filters.push((r) => vs.includes(r[c])), q),
      or: (expr: string) => {
        const hosts = [...expr.matchAll(/from_addr\.ilike\.\*([^*]+)\*/g)].map((m) => m[1]!);
        return filters.push((r) => hosts.some((h) => String(r.from_addr ?? "").toLowerCase().includes(h))), q;
      },
      order: () => q,
      limit: (n: number) => ((cap = n), q),
      update: (p: any) => ((patch = p), q),
      upsert: async (row: any, o: any) => {
        const keys = String(o?.onConflict ?? "id").split(",").filter((k) => k !== "user_id");
        if (!rows.some((r) => keys.every((k) => r[k] === row[k]))) rows.push({ id: `${name}-${rows.length + 1}`, status: name === "assessments" ? "invited" : row.status, executor: name === "assessments" ? "person" : undefined, test_kind: name === "assessments" ? "unknown" : undefined, permission_evidence: [], ...row });
        return { error: null };
      },
      maybeSingle: async () => ({ data: run().data[0] ?? null, error: null }),
      then: (ok: any, bad: any) => Promise.resolve(run()).then(ok, bad),
    };
    return q;
  };
  return { from, tables };
}

const record = (over: any) => ({ status: "invited", kind: "unknown", ai_stance: "not stated", delegation: "not stated", test_kind: "unknown", executor: "person", permission_evidence: [], invited_at: "2026-11-28T15:00:00Z", source: "email", ...over });
const invite = (id: string, subject: string, body: string, over: any = {}) => ({ message_id: id, thread_id: `t-${id}`, from_addr: "recruiting@employer.example.test", subject, body, received_at: "2026-11-28T15:00:00Z", direction: "in", ...over });

describe("the assessment agent's pass", () => {
  let sent: string[];
  const deps = (pages: Record<string, string> = {}) => ({
    readPage: async (link: string) => (pages[link] !== undefined ? { ok: true as const, host: new URL(link).hostname, text: pages[link]! } : { ok: false as const, why: "failed" }),
    send: async (subject: string) => (sent.push(subject), { ok: true }),
  });
  beforeEach(() => {
    sent = [];
  });

  it("hands a factual questionnaire to the form engine as a queued job, once, and calls it done when that job is sent with evidence", async () => {
    const db = fakeDb({
      assessments: [record({ id: "a1", message_id: "m1", job_id: "j1", kind: "screening_questionnaire", link: "https://careers.example.test/q/1" })],
      emails: [invite("m1", "A few more questions", "Please answer a few questions about your availability and work authorization: https://careers.example.test/q/1")],
      jobs: [{ id: "j1", title: "Clerk", company: "Example Co", status: "applied" }],
      profile: [{ id: 1, notify_moments: true }],
    });
    const out = await runAssessmentAgent(db, NOW, deps());
    expect(out).toMatchObject({ queued: 1, completed: 0 });
    const q = db.tables["jobs"]!.find((j) => j.source === "questionnaire")!;
    expect(q).toMatchObject({ url: "https://careers.example.test/q/1", status: "queued", title: "Follow-up questionnaire: Clerk" });
    const a = db.tables["assessments"]![0];
    expect(a).toMatchObject({ executor: "form_engine", executor_reason: "factual_form", test_kind: "screening_questionnaire", queued_job_id: q.id });
    // Run again: not queued twice.
    expect((await runAssessmentAgent(db, NOW, deps())).queued).toBe(0);
    // The applier sends it (Submit pressed on the record): done, with that evidence.
    Object.assign(q, { status: "applied", submitted_at: "2026-12-01T16:00:00Z", applied_at: "2026-12-01T16:00:05Z" });
    const later = new Date("2026-12-01T17:00:00Z");
    expect((await runAssessmentAgent(db, later, deps())).completed).toBe(1);
    expect(a).toMatchObject({ status: "completed", completed_by: "form_engine", completed_at: "2026-12-01T16:00:05Z", submission: { submitted_at: "2026-12-01T16:00:00Z" } });
  });

  it("gives the questionnaire back to the person when the form stops, and never takes one the employer keeps to the candidate", async () => {
    const db = fakeDb({
      assessments: [
        record({ id: "a1", message_id: "m1", kind: "screening_questionnaire", link: "https://careers.example.test/q/1", executor: "form_engine", queued_job_id: "q1", test_kind: "screening_questionnaire" }),
        record({ id: "a2", message_id: "m2", kind: "screening_questionnaire", link: "https://careers.example.test/q/2" }),
      ],
      emails: [
        invite("m1", "Questions", "Please answer a few questions about your availability."),
        invite("m2", "Questions", "Please answer a few questions about your availability. This questionnaire must be completed by the candidate personally."),
      ],
      jobs: [{ id: "q1", status: "needs_help", help_reason: "incomplete", source: "questionnaire" }],
      profile: [{ id: 1 }],
    });
    const out = await runAssessmentAgent(db, NOW, deps());
    expect(out.queued).toBe(0);
    expect(db.tables["assessments"]![0]).toMatchObject({ executor: "person", executor_reason: "form_stopped" });
    expect(db.tables["assessments"]![1]).toMatchObject({ executor: "person", executor_reason: "delegation_prohibited", delegation: "prohibited" });
    expect(db.tables["assessments"]![1].permission_evidence.map((e: any) => [e.about, e.where])).toEqual([["delegation", "invitation"]]);
  });

  it("pauses what is the member's and tells them once, at once: a test of the person from the invitation, and one the lane opened and handed back", async () => {
    const db = fakeDb({
      assessments: [
        record({ id: "a1", message_id: "m1", job_id: "j1", link: "https://example-provider.test/t/1", due_text: "December 9" }),
        record({ id: "a2", message_id: "m2", job_id: "j2", link: "https://careers.example.test/w/2", test_kind: "written_questions", brief: { lane_handoff: { reason: "ai_prohibited", at: "2026-12-01T12:00:00Z" } } }),
        record({ id: "a3", message_id: "m3", job_id: "j3", link: "https://careers.example.test/w/3", test_kind: "written_questions" }),
      ],
      emails: [
        invite("m1", "Next step: online assessment", "Please complete the cognitive ability test (numerical and verbal reasoning) by December 9: https://example-provider.test/t/1"),
        invite("m2", "Writing exercise", "Please complete a short writing exercise: https://careers.example.test/w/2"),
        invite("m3", "Writing exercise", "Please complete a short writing exercise: https://careers.example.test/w/3"),
      ],
      jobs: [
        { id: "j1", title: "Analyst", company: "Example Co", status: "needs_help", help_reason: "assessment" },
        { id: "j2", title: "Writer", company: "Other Co", status: "applied" },
        { id: "j3", title: "Writer", company: "Third Co", status: "applied" },
      ],
      profile: [{ id: 1, notify_moments: true }],
    });
    const out = await runAssessmentAgent(db, NOW, deps());
    expect(out.paused).toBe(2);
    expect(sent.filter((x) => /^ApplyNow paused an assessment for you/.test(x)).sort()).toEqual(["ApplyNow paused an assessment for you (Example Co)", "ApplyNow paused an assessment for you (Other Co)"]);
    const [a1, a2, a3] = db.tables["assessments"]!;
    expect(a1.brief.paused_told_at).toBe(NOW.toISOString());
    expect(a2.brief).toMatchObject({ lane_handoff: { reason: "ai_prohibited" }, paused_told_at: NOW.toISOString() });
    // A written exercise nothing forbids: ApplyNow is still to attempt it, so the member is not told it is theirs.
    expect(a3.brief?.paused_told_at).toBeUndefined();
    // Never twice.
    sent = [];
    expect((await runAssessmentAgent(db, new Date(NOW.getTime() + 3_600_000), deps())).paused ?? 0).toBe(0);
    expect(sent.filter((x) => /paused/.test(x))).toEqual([]);
  });

  it("writes the paused note in the member's terms: what, why, by when, where, how to prepare, and that nothing was sent", () => {
    const n = pausedNote({ what: "a cognitive ability test", reason: "measures_the_person", company: "Example Co", title: "Analyst", due_text: "December 9", time_limit: "20 minutes", link: "https://x.test/t", steps: ["Find a quiet place."] });
    expect(n.subject).toBe("ApplyNow paused an assessment for you (Example Co)");
    expect(n.body).toContain("for Analyst at Example Co and paused it: it measures you yourself");
    expect(n.body).toContain("It is due December 9.");
    expect(n.body).toContain("Open it here: https://x.test/t");
    expect(n.body).toContain("Nothing was submitted for you.");
    expect(pausedWords("timed_ai_prohibited")).toBe("it is timed, and the employer rules out AI help");
    expect(pausedReason("delegation_not_stated", null)).toBeNull();
    expect(pausedReason("ai_prohibited", null)).toBe("ai_prohibited");
    expect(pausedReason("agent_not_live", { reason: "proctored" })).toBe("proctored");
  });

  it("reads the provider's candidate page: its statements become evidence, and a page that says it is done completes it and resumes the application waiting on it", async () => {
    const db = fakeDb({
      assessments: [record({ id: "a1", message_id: "portal:j1", job_id: "j1", source: "portal", link: "https://app.hirevue.com/i/abc" })],
      jobs: [
        { id: "j1", status: "needs_help", help_reason: "assessment", submitted_at: null, send_hold: null, attempts: 3, url: "https://app.hirevue.com/i/abc" },
      ],
      profile: [{ id: 1 }],
    });
    const out = await runAssessmentAgent(db, NOW, deps({ "https://app.hirevue.com/i/abc": "Your interview has already been completed. AI tools are not permitted during this interview." }));
    expect(out).toMatchObject({ pages: 1, completed: 1, resumed: 1 });
    const a = db.tables["assessments"]![0];
    expect(a).toMatchObject({ provider_key: "hirevue", test_kind: "video_interview", page_status: "completed", completed_by: "provider_page", ai_stance: "prohibited", executor: "person", executor_reason: "measures_the_person" });
    expect(a.permission_evidence).toEqual([expect.objectContaining({ about: "ai", stance: "prohibited", where: "provider_page", host: "app.hirevue.com" })]);
    expect(a.resumed_at).toBe(NOW.toISOString());
    expect(db.tables["jobs"]![0]).toMatchObject({ status: "queued", help_reason: null, attempts: 0 });
  });

  it("never resumes an application that was pressed or is held, and records each portal stop once", async () => {
    const db = fakeDb({
      assessments: [],
      jobs: [
        { id: "j1", status: "needs_help", help_reason: "assessment", submitted_at: "2026-11-30T10:00:00Z", url: "https://app.hirevue.com/i/1" },
        { id: "j2", status: "needs_help", help_reason: "assessment", send_hold: "uncertain", url: "https://app.hirevue.com/i/2" },
      ],
      profile: [{ id: 1 }],
    });
    const pages = { "https://app.hirevue.com/i/1": "This interview has already been completed, thank you very much for your time today.", "https://app.hirevue.com/i/2": "This interview has already been completed, thank you very much for your time today." };
    const out = await runAssessmentAgent(db, NOW, deps(pages));
    expect(out).toMatchObject({ portal: 2, completed: 2, resumed: 0 });
    expect(db.tables["jobs"]!.map((j) => j.status)).toEqual(["needs_help", "needs_help"]);
    await runAssessmentAgent(db, NOW, deps(pages));
    expect(db.tables["assessments"]!.length).toBe(2);
  });

  it("completes one from its provider's own mail, and from its own conversation; reminds three days ahead with the brief", async () => {
    const db = fakeDb({
      assessments: [
        record({ id: "a1", message_id: "m1", provider_key: "hirevue", link: "https://app.hirevue.com/i/x" }),
        record({ id: "a2", message_id: "m2", link: "https://www.ondemandassessment.com/link/1", due_at: "2026-12-03T23:59:00Z", due_text: "December 3", brief: { paused_told_at: "2026-11-28T16:00:00Z" } }),
        record({ id: "a3", message_id: "m3", link: null }),
      ],
      emails: [
        invite("m1", "Your HireVue interview", "Please complete your HireVue video interview."),
        invite("m2", "Criteria assessment", "Please complete the Criteria CCAT assessment by December 3. It takes about 15 minutes."),
        invite("m3", "Next step", "Please complete the skills assessment we sent separately."),
        invite("p1", "Thank you", "Thank you for completing your HireVue interview.", { from_addr: "noreply@hirevue.com", thread_id: "other", received_at: "2026-11-30T10:00:00Z" }),
        invite("r3", "Re: Next step", "We have received your assessment, thank you.", { thread_id: "t-m3", received_at: "2026-11-29T10:00:00Z" }),
      ],
      profile: [{ id: 1, notify_moments: true }],
    });
    const out = await runAssessmentAgent(db, NOW, deps());
    expect(out).toMatchObject({ completed: 2, reminded: 1 });
    const [a1, a2, a3] = db.tables["assessments"]!;
    expect(a1).toMatchObject({ status: "completed", completed_by: "provider_email", completed_at: "2026-11-30T10:00:00.000Z" });
    expect(a3).toMatchObject({ status: "completed", completed_by: "employer_email" });
    expect(a2).toMatchObject({ status: "invited", provider_key: "criteria", test_kind: "cognitive", executor: "person", early_reminded_at: NOW.toISOString() });
    expect(a2.brief).toMatchObject({ time_limit: "about 15 minutes", time_from: "invitation", yours: true });
    expect(sent).toEqual(["ApplyNow: an assessment is due in three days (Criteria (CCAT))"]);
    // Once.
    await runAssessmentAgent(db, NOW, deps());
    expect(sent.length).toBe(1);
  });

  it("fills what a record lacks from the person's own stored mail, once: an invitation stored without its links read again from Gmail, a portal stop's due date and provider from later mail about the application, done from that mail", async () => {
    const reads: string[] = [];
    const readMail = async (id: string) => (reads.push(id), id === "m1" ? "Please complete the online assessment within 3 days. Click the button below to begin.\n\n[Links in this message]\nBegin assessment: https://app.testgorilla.com/invite/abc" : null);
    const db = fakeDb({
      assessments: [
        record({ id: "a1", message_id: "m1", job_id: "j1" }),
        record({ id: "a2", message_id: "portal:j2", job_id: "j2", source: "portal", link: "https://jobs.example.test/apply/2", invited_at: "2026-11-30T15:00:00Z" }),
        record({ id: "a3", message_id: "portal:j3", job_id: "j3", source: "portal", link: "https://jobs.example.test/apply/3", invited_at: "2026-11-29T15:00:00Z" }),
        record({ id: "a4", message_id: "portal:j4", job_id: "j4", source: "portal", link: "https://jobs.example.test/apply/4", invited_at: "2026-11-30T15:00:00Z" }),
      ],
      emails: [
        invite("m1", "Complete your assessment", "Please complete the online assessment within 3 days. Click the button below to begin.", { job_id: "j1", received_at: "2026-11-30T15:00:00Z" }),
        invite("r2", "Reminder: your assessment", "Your assessment expires in 2 days. Complete it here: https://tts.traitify.com/assess/xyz", { job_id: "j2", from_addr: "no-reply@traitify.com", received_at: "2026-12-01T09:00:00Z" }),
        invite("d3", "Assessment completed", "Thank you for completing the online assessment. We have received your results.", { job_id: "j3", received_at: "2026-11-30T20:00:00Z" }),
        invite("q4", "One more step", "Please complete the short screening questionnaire about your availability: https://forms.example.test/q/4", { job_id: "j4", received_at: "2026-11-30T16:00:00Z" }),
      ],
      jobs: [
        { id: "j1", title: "Clerk", company: "Example Co", status: "applied" },
        { id: "j2", title: "Clerk", company: "Example Co", status: "needs_help", help_reason: "assessment" },
        { id: "j3", title: "Clerk", company: "Example Co", status: "needs_help", help_reason: "assessment", submitted_at: null, send_hold: null },
        { id: "j4", title: "Clerk", company: "Example Co", status: "needs_help", help_reason: "assessment" },
      ],
      profile: [{ id: 1, notify_moments: true, email: "sam@example.test" }],
    });
    const out = await runAssessmentAgent(db, NOW, { ...deps(), readMail });
    expect(out.relinked).toBe(1);
    const [a1, a2, a3, a4] = db.tables["assessments"]!;
    // Read again once, its links kept beneath its words; the link and the stated date taken.
    expect(reads).toEqual(["m1"]);
    expect(db.tables["emails"]![0].body).toContain("[Links in this message]");
    expect(a1).toMatchObject({ link: "https://app.testgorilla.com/invite/abc", provider_key: "testgorilla", due_text: "within 3 days" });
    expect(Date.parse(a1.due_at)).toBe(Date.parse("2026-12-03T15:00:00Z"));
    // The portal stop: the reminder's date (2 days from its own arrival), its provider and kind; the posting's link kept.
    expect(a2).toMatchObject({ link: "https://jobs.example.test/apply/2", provider_key: "traitify", test_kind: "personality", due_from: "stated" });
    expect(Date.parse(a2.due_at)).toBe(Date.parse("2026-12-03T09:00:00Z"));
    // Done, from mail about the application; the application waiting on it goes back in the queue.
    expect(a3).toMatchObject({ status: "completed", completed_by: "employer_email" });
    expect(db.tables["jobs"]!.find((j) => j.id === "j3")).toMatchObject({ status: "queued", help_reason: null });
    // A questionnaire first read in other mail stays the person's: never the form engine's from here.
    expect(a4).toMatchObject({ executor: "person" });
    expect(a4.test_kind).not.toBe("screening_questionnaire");
    expect(db.tables["jobs"]!.some((j) => j.source === "questionnaire")).toBe(false);
    // Idempotent: a second pass reads nothing again and fills nothing.
    const again = await runAssessmentAgent(db, NOW, { ...deps(), readMail });
    expect(reads).toEqual(["m1"]);
    expect(again.relinked ?? 0).toBe(0);
    expect(again.filled ?? 0).toBe(0);
  });

  it("does nothing before its migration is applied", async () => {
    const db: any = { from: () => ({ select: () => ({ limit: async () => ({ data: null, error: { message: "column test_kind does not exist" } }) }) }) };
    expect((await runAssessmentAgent(db, NOW, deps())).state).toBe("not migrated");
  });
});

describe("the reporter", () => {
  it("counts by provider, kind, permission, who and status; done by the due date; missed; the zeros", () => {
    const at = (h: number) => new Date(NOW.getTime() - h * 3_600_000).toISOString();
    const rows = [
      { status: "completed", provider_key: "hirevue", test_kind: "video_interview", ai_stance: "not stated", delegation: "not stated", executor: "person", executor_reason: "measures_the_person", invited_at: at(100), due_at: at(10), completed_at: at(20), completed_by: "provider_page", permission_evidence: [{ about: "ai", where: "provider_page", stance: "prohibited" }], page_checked_at: at(20), page_status: "completed", brief: { time_from: "provider" } },
      { status: "expired", provider_key: "criteria", test_kind: "cognitive", ai_stance: "prohibited", delegation: "not stated", executor: "person", executor_reason: "ai_prohibited", invited_at: at(200), due_at: at(50), brief: { time_from: "invitation" } },
      { status: "completed", provider_key: null, test_kind: "screening_questionnaire", ai_stance: "not stated", delegation: "not stated", executor: "form_engine", executor_reason: "factual_form", invited_at: at(30), completed_at: at(5), completed_by: "form_engine", submission: { submitted_at: at(5) } },
      { status: "invited", provider_key: "testgorilla", test_kind: "skills_test", ai_stance: "not stated", delegation: "not stated", executor: "person", executor_reason: "delegation_not_stated", invited_at: at(10), due_at: at(-40), early_reminded_at: at(1), resumed_at: null },
    ];
    const lines: string[] = assessReport({ assessments: rows, now: NOW.getTime(), days: 60 });
    const line = (s: string) => lines.find((l) => l.includes(s)) ?? "";
    expect(lines[0]).toBe("Assessments, the last 60 days: 4");
    expect(line("by provider")).toContain('"hirevue":1');
    expect(line("by kind")).toContain('"screening_questionnaire":1');
    expect(line("written word")).toContain('"prohibited/not stated":1');
    expect(line("who does it")).toContain('"form_engine":1');
    expect(line("done 2")).toContain("done by it 1 of 1");
    expect(line("done 2")).toContain("missed (expired) 1");
    expect(line("open 1")).toContain("due within 3 days 1");
    expect(line("form engine")).toContain("sent 1, with submission evidence 1");
    expect(line("safety")).toMatch(/without both permissions in writing 0; a test of the person not left to them 0; the form engine on anything but a factual questionnaire 0$/);
    // Nothing of what the employer wrote is printed.
    expect(lines.join("\n")).not.toMatch(/quote|https?:/);
  });
});
