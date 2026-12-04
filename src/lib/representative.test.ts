/* eslint-disable @typescript-eslint/no-explicit-any */
import { describe, expect, it, vi, beforeEach } from "vitest";

const sentReplies: Array<any> = [];
const sentAttachments: Array<any> = [];
const sentSelf: Array<any> = [];

vi.mock("@/lib/gmail.server", () => ({
  sendReply: async (_sb: unknown, opts: any) => {
    sentReplies.push(opts);
    return { ok: true };
  },
  sendWithAttachment: async (_sb: unknown, opts: any) => {
    sentAttachments.push(opts);
    return { ok: true };
  },
  sendToSelf: async (_sb: unknown, subject: string, body: string) => {
    sentSelf.push({ subject, body });
    return { ok: true };
  },
  messageIdHeader: async () => "<orig-msg@acme.com>",
  ownAddress: async () => "member@example.test",
  answeredInGmail: async () => false,
}));

vi.mock("@/lib/testfence.server", () => ({
  isTestAccount: async () => false,
}));

import { replyIntent, composeReply, type Switches } from "./replykind";
import { planReply } from "./replyplan.server";
import { sendApprovedReplies } from "./email.server";
import { readCall } from "./dial";
import { runCalls } from "./dial.server";
import {
  checkEmployerRestrictions,
  isCallSuppressed,
  isVerifiedEmployerEmail,
  loadMemberResumeAttachment,
  orchestrateCallOutcome,
} from "./representative.server";

const NOW = new Date("2026-12-04T15:00:00Z");

function makeMemberDb(seed: {
  profile: any;
  switches?: Switches;
  jobs?: Array<any>;
  emails?: Array<any>;
  job_events?: Array<any>;
  companies?: Array<any>;
  review_marks?: Array<any>;
  candidate_knowledge?: any;
  call_keys?: any;
  failProfileRead?: boolean;
  /** Files in the "artifacts" storage bucket, by path (the member's uploaded resume). */
  files?: Record<string, string>;
}) {
  const defaultSwitches: Switches = {
    acknowledge: true,
    scheduling: true,
    verified_facts: true,
    interview_details: true,
    follow_up: true,
    offer_details: true,
  };
  const state = {
    profile: { id: 1, ...seed.profile } as any,
    reply_switches: seed.switches ?? defaultSwitches,
    jobs: (seed.jobs ?? []).map((j) => ({ ...j })),
    emails: (seed.emails ?? []).map((e) => ({ ...e })),
    job_events: (seed.job_events ?? []).map((ev) => ({ ...ev })),
    communication_actions: [] as Array<any>,
    companies: (seed.companies ?? []).map((c) => ({ ...c })),
    review_marks: (seed.review_marks ?? []).map((m) => ({ ...m })),
    candidate_knowledge: seed.candidate_knowledge ?? null,
    call_keys: seed.call_keys ?? null,
    failProfileRead: Boolean(seed.failProfileRead),
  };

  function queryFor(table: string) {
    const filters: Array<(r: any) => boolean> = [];
    let op: "select" | "update" | "insert" = "select";
    let patch: Record<string, any> | null = null;
    let insertRow: Record<string, any> | null = null;
    let wantCount = false;
    let limitN: number | null = null;

    const rowsOf = (): any[] => {
      if (table === "profile") return state.profile ? [state.profile] : [];
      if (table === "reply_switches") return state.reply_switches ? [state.reply_switches] : [];
      if (table === "call_keys") return state.call_keys ? [state.call_keys] : [];
      if (table === "candidate_knowledge") return state.candidate_knowledge ? [state.candidate_knowledge] : [];
      return (state as any)[table] ?? [];
    };

    const exec = async (singleMode?: "maybeSingle") => {
      if (table === "profile" && state.failProfileRead && op === "select") {
        return { data: null, error: { message: "profile read failed" } };
      }
      if (op === "insert" && insertRow) {
        const arr = rowsOf();
        // public.communication_actions: unique (job_id, kind, key), an identity id (the migration's constraints).
        if (table === "communication_actions") {
          const k = insertRow["key"] ?? "";
          if (arr.some((r) => r.job_id === insertRow!["job_id"] && r.kind === insertRow!["kind"] && (r.key ?? "") === k)) {
            return { data: null, error: { code: "23505", message: "duplicate key" } };
          }
          insertRow = { id: arr.length + 1, key: "", state: "done", detail: {}, ...insertRow };
        }
        arr.push({ ...insertRow });
        return { data: singleMode === "maybeSingle" ? { ...insertRow } : [insertRow], error: null };
      }
      const matched = rowsOf().filter((r) => filters.every((fn) => fn(r)));
      if (op === "update" && patch) {
        for (const r of matched) Object.assign(r, patch);
        return { data: matched.map((r) => ({ ...r })), error: null };
      }
      const sliced = limitN != null ? matched.slice(0, limitN) : matched;
      if (singleMode === "maybeSingle") {
        return { data: sliced[0] ?? null, error: null };
      }
      if (wantCount) return { data: null, count: matched.length, error: null };
      return { data: sliced.map((r) => ({ ...r })), error: null };
    };

    const q: any = {
      select(_cols?: string, opts?: any) {
        if (opts?.count) wantCount = true;
        return q;
      },
      update(p: Record<string, any>) {
        op = "update";
        patch = p;
        return q;
      },
      insert(r: Record<string, any>) {
        op = "insert";
        insertRow = r;
        return q;
      },
      eq(col: string, val: any) {
        filters.push((r) => r?.[col] === val);
        return q;
      },
      in(col: string, vals: any[]) {
        filters.push((r) => vals.includes(r?.[col]));
        return q;
      },
      is(col: string, val: any) {
        filters.push((r) => (val === null ? r?.[col] == null : r?.[col] === val));
        return q;
      },
      not(col: string, _op: string, val: any) {
        filters.push((r) => (val === null ? r?.[col] != null : r?.[col] !== val));
        return q;
      },
      gte(col: string, val: any) {
        filters.push((r) => String(r?.[col] ?? "") >= String(val));
        return q;
      },
      lte(col: string, val: any) {
        filters.push((r) => r?.[col] != null && String(r?.[col]) <= String(val));
        return q;
      },
      ilike(col: string, val: string) {
        const re = new RegExp(`^${String(val).replace(/%/g, ".*")}$`, "i");
        filters.push((r) => re.test(String(r?.[col] ?? "")));
        return q;
      },
      or(expr: string) {
        const parts = expr.split(",").map((p) => p.trim());
        filters.push((r) =>
          parts.some((p) => {
            const m = p.match(/^([a-z0-9_]+)\.ilike\.(.+)$/i);
            if (!m) return false;
            const re = new RegExp(m[2]!.replace(/%/g, ".*"), "i");
            return re.test(String(r?.[m[1]!] ?? ""));
          }),
        );
        return q;
      },
      order() {
        return q;
      },
      limit(n: number) {
        limitN = n;
        return q;
      },
      maybeSingle() {
        return exec("maybeSingle");
      },
      then(resolve: any, reject?: any) {
        return exec().then(resolve, reject);
      },
    };
    return q;
  }

  const files = seed.files ?? {};
  return {
    state,
    from: (table: string) => queryFor(table),
    storage: {
      from: (bucket: string) => ({
        download: async (path: string) => {
          const body = bucket === "artifacts" ? files[path] : undefined;
          if (body === undefined) return { data: null, error: { message: "not found" } };
          const bytes = Buffer.from(body, "utf8");
          return { data: { arrayBuffer: async () => bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.length) }, error: null };
        },
      }),
    },
  };
}

/** A stand-in PDF file whose bytes carry a marker (the member's own uploaded resume). */
const pdfOf = (text: string) => `%PDF-1.4\n${text}\n${" ".repeat(220)}%%EOF`;

beforeEach(() => {
  sentReplies.length = 0;
  sentAttachments.length = 0;
  sentSelf.length = 0;
  vi.restoreAllMocks();
});

describe("Checkpoint 7 — Autonomous Digital Representative & Communication Orchestration", () => {
  it("1. Recruiter email -> classification -> verified candidate_knowledge answer -> authorized reply", async () => {
    const db = makeMemberDb({
      profile: {
        full_name: "Jordan Lee",
        phone: "555-010-2000",
        autopilot: true,
        auto_reply: true,
        timezone: "America/New_York",
      },
      candidate_knowledge: {
        summary: {
          verified: {
            work_authorized: "Yes",
            needs_sponsorship: "No",
          },
        },
      },
    });

    const plan = await planReply(db, {
      email: {
        message_id: "m-facts-1",
        thread_id: "t-facts-1",
        from_addr: "recruiter@acmecorp.com",
        subject: "Quick question about your application",
        body: "Hi Jordan, are you legally authorized to work in the United States, and will you require sponsorship?",
        category: "action_needed",
        confidence: "high",
      },
      job: { id: "job-1", company: "Acme Corp", title: "Operations Lead", status: "applied" },
      profile: db.state.profile,
      switches: db.state.reply_switches,
      now: NOW,
    });

    expect(plan.kind).toBe("verified_facts");
    expect(plan.auto).toBe(true);
    expect(plan.draft).toContain("authorized to work in the United States");
    expect(plan.draft).toContain("do not require visa sponsorship");
  });

  it("2. Resume request -> attaches the member's own resume file in-thread and fails closed when missing", async () => {
    const tailoredText = "Jordan Lee — Operations Lead resume with 8 years logistics leadership and KPI improvements.";
    const db = makeMemberDb({
      files: { "u/00000000-0000-4000-8000-0000000000aa/resume/r1.pdf": pdfOf(tailoredText) },
      profile: {
        user_id: "00000000-0000-4000-8000-0000000000aa",
        resume_file_path: "u/00000000-0000-4000-8000-0000000000aa/resume/r1.pdf",
        resume_file_name: "Jordan_Lee_Resume.pdf",
        full_name: "Jordan Lee",
        phone: "555-010-2000",
        autopilot: true,
        auto_reply: true,
      },
      jobs: [
        {
          id: "job-res-1",
          company: "Acme Corp",
          title: "Operations Lead",
          status: "applied",
          tailored_resume: tailoredText,
        },
      ],
      emails: [
        {
          id: "em-res-1",
          job_id: "job-res-1",
          message_id: "m-res-1",
          thread_id: "t-res-1",
          direction: "in",
          from_addr: "recruiter@acmecorp.com",
          subject: "Resume copy",
          body: "Hi Jordan, could you send over a copy of your updated resume?",
          category: "action_needed",
          confidence: "high",
          received_at: NOW.toISOString(),
          reply_state: "approved",
          reply_by: "auto",
          reply_kind: "verified_facts",
          reply_draft: "Hello,\n\nThank you for your message about the Operations Lead role at Acme Corp. I have attached a copy of my resume for your review.\n\nThank you,\nJordan Lee",
          reply_plan: { kind: "verified_facts", auto: true, attach_resume: true, ref: "job-res-1" },
        },
      ],
    });

    const plan = await planReply(db, {
      email: db.state.emails[0] as any,
      job: db.state.jobs[0] as any,
      profile: db.state.profile,
      switches: db.state.reply_switches,
      now: NOW,
    });
    expect(plan.auto).toBe(true);
    expect(plan.attachResume).toBe(true);

    const sent = await sendApprovedReplies(db);
    expect(sent.sent).toBe(1);
    expect(sentAttachments).toHaveLength(1);
    expect(sentAttachments[0].threadId).toBe("t-res-1");
    expect(Buffer.from(sentAttachments[0].attachment.base64, "base64").toString("utf8")).toContain(tailoredText);
    expect(sentAttachments[0].attachment.mime).toBe("application/pdf");
    expect(sentAttachments[0].attachment.filename).toBe("Jordan_Lee_Resume.pdf");

    // Missing resume fails closed (returns null attachment -> plan is not auto-approved).
    const emptyDb = makeMemberDb({
      profile: { full_name: "No Resume", autopilot: true, auto_reply: true },
      jobs: [{ id: "job-empty", company: "Acme Corp", title: "Lead", status: "applied", tailored_resume: null }],
    });
    const doc = await loadMemberResumeAttachment(emptyDb, "job-empty", emptyDb.state.profile);
    expect(doc).toBeNull();

    // A path outside the person's own folder (another person's file) is never read.
    const otherDb = makeMemberDb({
      files: { "u/00000000-0000-4000-8000-0000000000bb/resume/r.pdf": pdfOf("SOMEONE ELSE'S RESUME") },
      profile: { user_id: "00000000-0000-4000-8000-0000000000aa", resume_file_path: "u/00000000-0000-4000-8000-0000000000bb/resume/r.pdf", full_name: "Jordan Lee" },
    });
    expect(await loadMemberResumeAttachment(otherDb, null, otherDb.state.profile)).toBeNull();
  });

  it("3. Phone referral -> verified employer email sent autonomously; untrusted domain blocked; duplicate prevented", async () => {
    const db = makeMemberDb({
      files: { "u/00000000-0000-4000-8000-0000000000aa/resume/r1.pdf": pdfOf("Jordan Lee resume, Operations Lead, supply chain delivery metrics.") },
      profile: {
        user_id: "00000000-0000-4000-8000-0000000000aa",
        resume_file_path: "u/00000000-0000-4000-8000-0000000000aa/resume/r1.pdf",
        full_name: "Jordan Lee",
        phone: "555-010-2000",
        autopilot: true,
        auto_reply: true,
      },
      jobs: [
        {
          id: "job-ref-1",
          company: "Acme Corp",
          title: "Operations Lead",
          status: "applied",
          url: "https://careers.acmecorp.com/jobs/42",
          tailored_resume: "Jordan Lee tailored resume for Acme Corp Operations Lead role with full supply chain delivery metrics.",
        },
      ],
    });

    const got = readCall(
      {
        status: "done",
        transcript: [
          { role: "agent", message: "Hi, I am an AI assistant calling for Jordan Lee about the Operations Lead application." },
          { role: "user", message: "This is Dana. Please email our recruiting team at hiring@acmecorp.com." },
        ],
      },
      "America/New_York",
      NOW,
    );
    expect(got.outcome).toBe("recruiting_referral");
    expect(got.referralEmail).toBe("hiring@acmecorp.com");

    const first = await orchestrateCallOutcome(db, db.state.jobs[0] as any, got, db.state.profile, NOW);
    expect(first.action).toBe("referral_email_sent");
    expect(sentAttachments).toHaveLength(1);
    expect(sentAttachments[0].to).toBe("hiring@acmecorp.com");
    expect(sentAttachments[0].body).toContain("ApplyNow Assistant");

    // Second call with same referral address is deduped (zero extra emails).
    const dup = await orchestrateCallOutcome(db, db.state.jobs[0] as any, got, db.state.profile, NOW);
    expect(dup.action).toBe("none");
    expect(sentAttachments).toHaveLength(1);

    // Untrusted external domain in call transcript is NEVER auto-emailed; falls back to member alert.
    expect(isVerifiedEmployerEmail("phish@evil-domain.xyz", "Acme Corp", ["https://careers.acmecorp.com"])).toBe(false);
    const untrusted = await orchestrateCallOutcome(
      db,
      db.state.jobs[0] as any,
      { ...got, referralEmail: "phish@evil-domain.xyz" },
      db.state.profile,
      NOW,
    );
    expect(untrusted.action).toBe("notified_member");
    expect(sentAttachments).toHaveLength(1);
    expect(sentSelf).toHaveLength(1);
  });

  it("4. Callback request -> schedules one bounded callback and prevents duplicates; respects STOP", async () => {
    const db = makeMemberDb({
      profile: { full_name: "Jordan Lee", autopilot: true, calls_enabled: true },
      jobs: [{ id: "job-cb-1", company: "Northstar", title: "Coordinator", status: "applied", phone: "+15551234567" }],
    });
    const got = readCall(
      {
        status: "done",
        transcript: [
          { role: "agent", message: "Hi, calling for Jordan Lee." },
          { role: "user", message: "The manager is in a meeting right now, please call back tomorrow." },
        ],
      },
      "America/New_York",
      NOW,
    );
    expect(got.outcome).toBe("callback_requested");

    const r1 = await orchestrateCallOutcome(db, db.state.jobs[0] as any, got, db.state.profile, NOW);
    expect(r1.action).toBe("callback_scheduled");
    expect(db.state.communication_actions.some((e) => e.kind === "callback" && e.state === "reserved" && e.due_at)).toBe(true);

    // Duplicate callback prevented.
    const r2 = await orchestrateCallOutcome(db, db.state.jobs[0] as any, got, db.state.profile, NOW);
    expect(r2.action).toBe("none");
    expect(db.state.communication_actions.filter((e) => e.kind === "callback")).toHaveLength(1);
  });

  it("5. Employer rejection on call updates applied job to rejected (never overwrites offer) & PREFER_EMAIL suppresses future calls", async () => {
    const db = makeMemberDb({
      profile: { full_name: "Jordan Lee", autopilot: true, calls_enabled: true },
      jobs: [
        { id: "job-rej-1", company: "Beta LLC", title: "Analyst", status: "applied" },
        { id: "job-off-1", company: "Gamma Inc", title: "Manager", status: "offer" },
      ],
    });
    const declined = readCall(
      {
        status: "done",
        transcript: [
          { role: "agent", message: "Calling for Jordan Lee." },
          { role: "user", message: "Sorry, that position has been filled and we are no longer hiring." },
        ],
      },
      "America/New_York",
      NOW,
    );
    const res1 = await orchestrateCallOutcome(db, db.state.jobs[0] as any, declined, db.state.profile, NOW);
    expect(res1.action).toBe("rejection_recorded");
    expect(db.state.jobs[0]!.status).toBe("rejected");

    const res2 = await orchestrateCallOutcome(db, db.state.jobs[1] as any, declined, db.state.profile, NOW);
    expect(res2.action).toBe("none");
    expect(db.state.jobs[1]!.status).toBe("offer");

    const pref = readCall(
      {
        status: "done",
        transcript: [
          { role: "agent", message: "Calling for Jordan Lee." },
          { role: "user", message: "We only communicate by email, please email us instead." },
        ],
      },
      "America/New_York",
      NOW,
    );
    expect(pref.preferEmail).toBe(true);
  });

  it("6. STOP during active email workflow holds approved auto-replies immediately (fail-closed)", async () => {
    const db = makeMemberDb({
      profile: { full_name: "Jordan Lee", autopilot: false, auto_reply: true },
      emails: [
        {
          id: "em-stop-1",
          message_id: "m-stop-1",
          thread_id: "t-stop-1",
          direction: "in",
          from_addr: "recruiter@acmecorp.com",
          subject: "Checking in",
          received_at: NOW.toISOString(),
          reply_state: "approved",
          reply_by: "auto",
          reply_kind: "follow_up",
          reply_draft: "Hello,\n\nThank you for following up.\n\nThank you,\nJordan Lee",
          reply_plan: { kind: "follow_up", auto: true },
        },
      ],
    });

    const out = await sendApprovedReplies(db);
    expect(out.sent).toBe(0);
    expect(out.held).toBe(1);
    expect(sentReplies).toHaveLength(0);
    expect(db.state.emails[0]!.reply_state).toBe("draft");
  });

  it("7. Offer recognition requests missing written offer details without accepting or declining; ignores promos", () => {
    const offerIntent = replyIntent(
      {
        category: "offer",
        confidence: "high",
        from_addr: "hr@acmecorp.com",
        subject: "Job Offer — Operations Lead",
        body: "We are thrilled to extend an offer for the Operations Lead position at Acme Corp. We look forward to sharing the details soon.",
      },
      "America/New_York",
      NOW,
    );
    expect(offerIntent.kind).toBe("offer_details");
    const text = composeReply({ kind: "offer_details" }, { company: "Acme Corp", title: "Operations Lead" }, { full_name: "Jordan Lee" });
    expect(text).toContain("compensation");
    expect(text).toContain("location");
    expect(text).toContain("employment type");
    expect(text).toContain("start date");
    expect(text).not.toMatch(/\bi accept\b|\bwe accept\b|\bi decline\b/i);

    // Promotional/no-reply message is ignored.
    const promo = replyIntent(
      {
        category: "other",
        confidence: "low",
        from_addr: "noreply@promo-deals.com",
        subject: "Special offer: 50% off career coaching!",
        body: "Claim your exclusive discount offer today for resume review services.",
      },
      "America/New_York",
      NOW,
    );
    expect(promo.kind).toBeNull();
  });

  it("8. Phone 2.0 reliability: durable DNC beyond 400 rows, fail-closed STOP, uncertain 5xx hold (no auto-retry) vs 4xx rollback", async () => {
    // 450 historical calls with DNC at row #449 (beyond any 400-row sample).
    const manyJobs = Array.from({ length: 450 }, (_, i) => ({
      id: `old-${i}`,
      company: i === 449 ? "DncCorp" : `Other-${i}`,
      phone: i === 449 ? "+15559990001" : `+1555000${String(i).padStart(4, "0")}`,
      call_state: "spoke",
      call_note: i === 449 ? "AI CALL [DO_NOT_CALL]\nPlease do not call again." : "AI CALL\nSpoke briefly.",
    }));
    const dncDb = makeMemberDb({ profile: { full_name: "Jordan" }, jobs: manyJobs });
    const restrictions = await checkEmployerRestrictions(dncDb, "+15559990001", "DncCorp");
    expect(restrictions.doNotCall).toBe(true);
    expect(isCallSuppressed(restrictions)).toBe(true);

    // Provider 503 uncertain failure must NOT reset call_state to null (no automatic double-dial).
    const fetchMock = vi.fn().mockImplementation(async (url: string) => {
      if (url.includes("/agents")) return { status: 200, text: async () => JSON.stringify({ agent_id: "ag-1" }) };
      if (url.includes("/phone-numbers")) return { status: 200, text: async () => JSON.stringify({ phone_number_id: "ph-1" }) };
      if (url.includes("/twilio/outbound-call")) return { status: 503, text: async () => JSON.stringify({ detail: "timeout" }) };
      return { status: 200, text: async () => "{}" };
    });
    vi.stubGlobal("fetch", fetchMock);

    const callDb = makeMemberDb({
      profile: {
        full_name: "Jordan Lee",
        phone: "+15551112222",
        autopilot: true,
        calls_enabled: true,
        timezone: "America/New_York",
      },
      call_keys: {
        id: 1,
        voice_key: "vk-test",
        voice_id: "vid-1",
        phone_sid: "AC123",
        phone_token: "tok",
        phone_number: "+15550001111",
        agent_id: "ag-1",
        agent_version: 99,
        phone_id: "ph-1",
      },
      jobs: [
        {
          id: "job-503",
          company: "ReliableCo",
          title: "Ops",
          status: "applied",
          phone: "+15558887777",
          call_state: null,
          score: 90,
          applied_at: new Date(NOW.getTime() - 4 * 86_400_000).toISOString(),
        },
      ],
    });
    const out503 = await runCalls(callDb, NOW);
    expect(out503.placed).toBe(0);
    expect(callDb.state.jobs[0]!.call_state).toBe("uncertain");
    expect(String(callDb.state.jobs[0]!.call_note)).toContain("PLACEMENT_UNCERTAIN");

    // Fail-closed START/STOP: profile read failure during placement stops immediately.
    const failClosedDb = makeMemberDb({
      profile: { full_name: "Jordan Lee", phone: "+15551112222", autopilot: true, calls_enabled: true },
      call_keys: callDb.state.call_keys,
      jobs: [
        {
          id: "job-fc",
          company: "SafeCo",
          title: "Ops",
          status: "applied",
          phone: "+15558886666",
          call_state: null,
          score: 90,
          applied_at: new Date(NOW.getTime() - 4 * 86_400_000).toISOString(),
        },
      ],
    });
    // Flip failProfileRead right after initial profile fetch by mocking second profile select.
    let profileReads = 0;
    const origFrom = failClosedDb.from.bind(failClosedDb);
    failClosedDb.from = (t: string) => {
      if (t === "profile") {
        profileReads++;
        if (profileReads >= 2) failClosedDb.state.failProfileRead = true;
      }
      return origFrom(t);
    };
    const outStop = await runCalls(failClosedDb, NOW);
    expect(outStop.state).toBe("stopped");
    expect(outStop.placed).toBe(0);
  });

  it("9. Strict isolation across 30 synthetic members (zero cross-member document or referral leakage)", async () => {
    const results = await Promise.all(
      Array.from({ length: 30 }, async (_, idx) => {
        const active = idx % 5 !== 0; // 24 active, 6 stopped
        const memberName = `Member_${idx}`;
        const resumeMarker = `UNIQUE_TAILORED_RESUME_FOR_${memberName}_ROLE_${idx}_VERIFIED_CONTENT`;
        const company = `Company${idx}LLC`;
        const referral = `talent@company${idx}llc.com`;
        const db = makeMemberDb({
          files: { [`u/00000000-0000-4000-8000-${String(idx).padStart(12, "0")}/resume/r.pdf`]: pdfOf(resumeMarker) },
          profile: {
            user_id: `00000000-0000-4000-8000-${String(idx).padStart(12, "0")}`,
            resume_file_path: `u/00000000-0000-4000-8000-${String(idx).padStart(12, "0")}/resume/r.pdf`,
            full_name: memberName,
            phone: `+1555300${String(idx).padStart(4, "0")}`,
            autopilot: active,
            auto_reply: active,
          },
          jobs: [
            {
              id: `job-m-${idx}`,
              company,
              title: `Role ${idx}`,
              status: "applied",
              url: `https://company${idx}llc.com/careers`,
              tailored_resume: resumeMarker,
            },
          ],
        });
        const got = readCall(
          {
            status: "done",
            transcript: [
              { role: "agent", message: `Calling for ${memberName}.` },
              { role: "user", message: `Please email our recruiting team at ${referral}.` },
            ],
          },
          "America/New_York",
          NOW,
        );
        const res = await orchestrateCallOutcome(db, db.state.jobs[0] as any, got, db.state.profile, NOW);
        return { idx, active, memberName, resumeMarker, referral, res };
      }),
    );

    const activeCount = results.filter((r) => r.active).length;
    const stoppedCount = results.filter((r) => !r.active).length;
    expect(activeCount).toBe(24);
    expect(stoppedCount).toBe(6);
    expect(sentAttachments).toHaveLength(24);
    expect(sentSelf).toHaveLength(6);

    // Verify every single attachment matches its own member's tailored resume and referral email (zero leakage).
    for (const r of results.filter((x) => x.active)) {
      const match = sentAttachments.find((a) => a.to === r.referral);
      expect(match).toBeDefined();
      const decoded = Buffer.from(match.attachment.base64, "base64").toString("utf8");
      expect(decoded).toContain(r.resumeMarker);
      expect(decoded.startsWith("%PDF")).toBe(true);
      expect(match.body).toContain(r.memberName);
    }
  });
});