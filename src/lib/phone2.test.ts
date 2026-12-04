/* eslint-disable @typescript-eslint/no-explicit-any */
import { beforeEach, describe, expect, it, vi } from "vitest";

const sentMail: Array<{ subject: string; body: string; ics?: boolean }> = [];
vi.mock("@/lib/gmail.server", () => ({
  sendToSelf: async (_s: unknown, subject: string, body: string) => {
    sentMail.push({ subject, body });
    return { ok: true };
  },
  sendWithAttachment: async (_s: unknown, m: { subject: string; body: string }) => {
    sentMail.push({ subject: m.subject, body: m.body, ics: true });
    return { ok: true };
  },
  ownAddress: async () => "member@example.test",
}));
vi.mock("@/lib/calendar.server", () => ({ busyBetween: async () => [] }));
vi.mock("@/lib/sealed", () => ({ openOrNull: async (v: unknown) => v }));

const { runCalls } = await import("./dial.server");
const { agentConfig, callFacts, readCall } = await import("./dial");
const { extractContactName, menuKey, reply, start } = await import("./caller");

const NOW = new Date("2026-12-01T15:30:00Z"); // Tuesday 10:30 AM EST
const ZONE = "America/New_York";

function makeMemberDb(seed: Record<string, any[]>) {
  const tables: Record<string, any[]> = {
    job_events: [],
    communication_actions: [],
    companies: [],
    outreach: [],
    candidate_knowledge: [],
    review_marks: [],
    ...seed,
  };
  const from = (name: string) => {
    const rows = (tables[name] ??= []);
    const filters: Array<(r: any) => boolean> = [];
    let patch: any = null;
    let cap = Infinity;
    const run = () => {
      const hit = rows.filter((r) => filters.every((f) => f(r)));
      if (patch) {
        for (const r of hit) Object.assign(r, structuredClone(patch));
        return { data: hit, error: null };
      }
      return { data: hit.slice(0, cap).map((r) => structuredClone(r)), error: null };
    };
    const q: any = {
      select: () => q,
      eq: (c: string, v: unknown) => (filters.push((r) => r[c] === v), q),
      is: (c: string, v: unknown) => (filters.push((r) => (r[c] ?? null) === v), q),
      not: (c: string, _op: string, v: unknown) => (filters.push((r) => (r[c] ?? null) !== v), q),
      gte: (c: string, v: string) => (filters.push((r) => String(r[c] ?? "") >= v), q),
      lte: (c: string, v: string) => (filters.push((r) => r[c] != null && String(r[c]) <= v), q),
      in: (c: string, vs: unknown[]) => (filters.push((r) => vs.includes(r[c])), q),
      order: () => q,
      limit: (n: number) => ((cap = n), q),
      update: (p: any) => ((patch = p), q),
      insert: async (row: any) => {
        rows.push(structuredClone(row));
        return { data: [row], error: null };
      },
      maybeSingle: async () => ({ data: run().data[0] ?? null, error: null }),
      then: (ok: any, bad: any) => Promise.resolve(run()).then(ok, bad),
    };
    return q;
  };
  return { from, tables };
}

function baseMember(idx: number, over: { profile?: any; jobs?: any[]; companies?: any[]; knowledge?: any; marks?: any[]; outreach?: any[] } = {}) {
  return makeMemberDb({
    profile: [
      {
        id: 1,
        full_name: `Member${idx} Example`,
        phone: `(555) 010-${String(1000 + idx).slice(-4)}`,
        resume_text: `Managed warehouse inventory and customer support operations for member ${idx}.`,
        timezone: ZONE,
        calls_enabled: true,
        autopilot: true,
        calls_min_score: 7,
        work_authorized: "Yes",
        earliest_start: "Immediately",
        availability: null,
        availability_slots: [{ day: "2026-12-03", from: 14 * 60, to: 16 * 60, kinds: ["in_person"] }],
        interview_holds: [],
        ...over.profile,
      },
    ],
    call_keys: [
      {
        id: 1,
        voice_key: `vk-${idx}`,
        voice_id: `voice-${idx}`,
        phone_sid: `sid-${idx}`,
        phone_token: `tok-${idx}`,
        phone_number: `(555) 019-${String(2000 + idx).slice(-4)}`,
        agent_id: `agent-${idx}`,
        phone_id: `line-${idx}`,
        agent_version: null,
        call_jurisdiction: "CA",
      },
    ],
    jobs: over.jobs ?? [
      {
        id: `job-${idx}`,
        title: "Operations Coordinator",
        company: `Acme Corp ${idx}`,
        location: "Sample City, NJ",
        description: "Manage warehouse inventory and customer support operations.",
        phone: `555-011-${String(3000 + idx).slice(-4)}`,
        status: "applied",
        call_state: null,
        score: 9,
        applied_at: "2026-11-30T12:00:00Z",
      },
    ],
    companies: over.companies ?? [{ name: `Acme Corp ${idx}`, ats: "greenhouse", careers_url: "https://boards.greenhouse.io/acme" }],
    outreach: over.outreach ?? [],
    candidate_knowledge: over.knowledge ? [{ summary: over.knowledge }] : [],
    review_marks: over.marks ?? [],
  });
}

beforeEach(() => {
  sentMail.length = 0;
});

describe("Phone 2.0 — natural conversation, integrations, isolation, and recovery", () => {
  it("navigates recruiting/HR IVR menus first, retains contact name across transfers, and avoids repeating the pitch", () => {
    expect(menuKey("Press 1 for billing, press 2 for customer service, press 3 for recruiting and HR.")).toBe("3");
    expect(menuKey("For human resources press 4. For operator press 0.")).toBe("4");
    expect(extractContactName("Hi, this is Jordan Rivera, recruiting lead.")).toBe("Jordan Rivera");

    const job = { title: "Operations Coordinator", company: "Acme Corp", location: "Sample City, NJ" };
    const me = { full_name: "Taylor Brooks", phone: "(555) 010-1001", resume_text: "Managed operations and inventory for three years." };
    let call = start(job, me, "Thursday, December 3 at 2:00 PM EST", {
      zone: ZONE,
      now: NOW.toISOString(),
      slots: [{ start: "2026-12-03T19:00:00.000Z", end: "2026-12-03T20:00:00.000Z" }],
    });
    call = reply(call, "Press 3 for recruiting.", job, me);
    expect(call.lines.at(-1)?.said).toBe("[presses 3]");
    call = reply(call, "Let me transfer you to HR.", job, me);
    expect(call.holding).toBe(true);
    expect(call.department).toBe("recruiting");
    call = reply(call, "Hi, this is Dana from HR.", job, me);
    expect(call.contactName).toBe("Dana");
    expect(call.transferCount).toBe(1);
    expect(call.pitched).toBe(true);
    // Second transfer after pitch already delivered should not repeat full pitch
    call = reply(call, "Sorry, let me transfer you to the hiring manager.", job, me, { interrupted: true });
    expect(call.interruptedCount).toBe(1);
    expect(call.holding).toBe(true);
    call = reply(call, "Hi, this is Alex, the hiring manager.", job, me);
    expect(call.contactName).toBe("Alex");
    expect(call.transferCount).toBe(2);
    expect(call.lines.at(-1)?.said).not.toMatch(/strong fit/);
    // Pause during manager stage waits cleanly without restarting opening
    call = reply(call, "Hold on, one moment.", job, me);
    expect(call.lines.at(-1)?.said).toMatch(/take your time|no rush|Of course/i);
  });

  it("configures explicit turn-taking timeouts and silence handling while preserving disclosure-first barge-in lock", () => {
    const cfg = agentConfig("voice-1");
    expect(cfg.agent.disable_first_message_interruptions).toBe(true);
    expect(cfg.turn).toEqual({ turn_timeout: 7, silence_end_call_timeout: 20, mode: "turn" });
    expect(cfg.conversation.max_duration_seconds).toBe(240);
  });

  it("classifies all structured call outcomes accurately including recruiting referral, do-not-call, no-consent, and wrong number", () => {
    const referral = readCall(
      {
        status: "done",
        transcript: [
          { role: "agent", message: "Hi, this is an automated assistant..." },
          { role: "user", message: "This is Morgan. Please email recruiting@acme.example or call 555-014-2200." },
        ],
      },
      ZONE,
      NOW,
    );
    expect(referral.outcome).toBe("recruiting_referral");
    expect(referral.contactName).toBe("Morgan");
    expect(referral.referralEmail).toBe("recruiting@acme.example");
    expect(referral.referralPhone).toBe("(555) 014-2200");

    const dnc = readCall(
      {
        status: "done",
        transcript: [
          { role: "agent", message: "Hi..." },
          { role: "user", message: "Please do not call this number again." },
        ],
      },
      ZONE,
      NOW,
    );
    expect(dnc.outcome).toBe("do_not_call");
    expect(dnc.doNotCall).toBe(true);

    const wrong = readCall(
      {
        status: "done",
        transcript: [
          { role: "agent", message: "Hi..." },
          { role: "user", message: "Sorry, you have the wrong number, this is a personal line." },
        ],
      },
      ZONE,
      NOW,
    );
    expect(wrong.outcome).toBe("wrong_number");

    const vm = readCall(
      {
        status: "done",
        transcript: [
          { role: "agent", message: "Hi..." },
          { role: "user", message: "You have reached voicemail. At the tone, leave your name and number." },
        ],
      },
      ZONE,
      NOW,
    );
    expect(vm.outcome).toBe("voicemail");
    expect(vm.state).toBe("message");

    const failed = readCall({ status: "failed" }, ZONE, NOW);
    expect(failed.outcome).toBe("failed");
    expect(failed.state).toBe("no_answer");
  });

  it("integrates verified member knowledge, employer context, job_events, and Gmail follow-up alerts without leaking sensitive fields", async () => {
    const db = baseMember(1, {
      knowledge: {
        verified: [
          { id: "work_authorized", label: "Work authorization", value: "Yes" },
          { id: "cert_osha", label: "OSHA 10", value: "Active" },
          { id: "salary_expectation", label: "Desired salary", value: "$90,000" },
          { id: "ssn_last4", label: "SSN", value: "1234" },
        ],
      },
      outreach: [{ company: "Acme Corp 1", state: "sent", sent_at: "2026-11-30T15:00:00Z" }],
    });

    const capturedVars: Record<string, string>[] = [];
    vi.stubGlobal("fetch", async (url: string, init: any) => {
      const path = url.replace("https://api.elevenlabs.io/v1/convai", "");
      const body = init?.body ? JSON.parse(init.body) : undefined;
      const json = (j: unknown, status = 200) => ({ status, json: async () => j });
      if (init?.method === "PATCH") return json({ agent_id: "agent-1" });
      if (path === "/twilio/outbound-call") {
        capturedVars.push(body.conversation_initiation_client_data.dynamic_variables);
        return json({ success: true, conversation_id: "conv-1" });
      }
      if (path === "/conversations/conv-1") {
        return json({
          status: "done",
          transcript: [
            { role: "agent", message: capturedVars[0]!["opening"] },
            { role: "user", message: "This is Casey in HR. Please email hiring@acme1.example to schedule." },
          ],
        });
      }
      return json({}, 404);
    });

    const r1 = await runCalls(db, NOW);
    const r2 = await runCalls(db, new Date(NOW.getTime() + 5 * 60_000));
    vi.unstubAllGlobals();

    expect(r1.placed).toBe(1);
    expect(r2.read).toBe(1);
    // Verified knowledge used; sensitive fields (salary/SSN) strictly excluded.
    expect(capturedVars[0]!["work_authorized"]).toBe("authorized to work in the US");
    expect(capturedVars[0]!["member_highlights"]).toContain("OSHA 10: Active");
    expect(capturedVars[0]!["member_highlights"]).not.toMatch(/90,000|1234|salary|ssn/i);
    // Employer intelligence + prior outreach awareness injected.
    expect(capturedVars[0]!["employer_context"]).toContain("greenhouse");
    expect(capturedVars[0]!["employer_context"]).toContain("prior written follow-up sent");
    // Lifecycle events logged in communication_actions (job_events admits only application stages, no detail).
    expect(db.tables["communication_actions"]!.map((e) => e.kind)).toEqual(["call_placed", "call_completed"]);
    expect(db.tables["communication_actions"]![1].detail.outcome).toBe("recruiting_referral");
    expect(db.tables["job_events"]).toEqual([]);
    // Member notified via Gmail (never auto-emailing employer).
    expect(sentMail.length).toBe(1);
    expect(sentMail[0]!.subject).toMatch(/recruiting contact received/i);
    expect(sentMail[0]!.body).toContain("hiring@acme1.example");
  });

  it("enforces mid-pass START/STOP immediately, rolls back failed placements, and durably suppresses DO_NOT_CALL", async () => {
    const db = baseMember(2, {
      jobs: [
        { id: "j-dnc-old", title: "Clerk", company: "NoCall Inc", phone: "555-011-9001", status: "applied", call_state: "spoke", call_note: "AI CALL [DO_NOT_CALL]\nTHEM: Do not call us.", call_at: "2026-10-01T12:00:00Z", score: 9, applied_at: "2026-09-30T12:00:00Z" },
        { id: "j-dnc-new", title: "Lead", company: "NoCall Inc", phone: "555-011-9002", status: "applied", call_state: null, score: 9, applied_at: "2026-11-30T12:00:00Z" },
        { id: "j-1", title: "Coordinator", company: "Beta Co", phone: "555-011-9003", status: "applied", call_state: null, score: 9, applied_at: "2026-11-30T12:00:00Z" },
        { id: "j-2", title: "Specialist", company: "Gamma Co", phone: "555-011-9004", status: "applied", call_state: null, score: 9, applied_at: "2026-11-30T12:00:00Z" },
      ],
    });

    let dials = 0;
    vi.stubGlobal("fetch", async (url: string, init: any) => {
      const path = url.replace("https://api.elevenlabs.io/v1/convai", "");
      const json = (j: unknown, status = 200) => ({ status, json: async () => j });
      if (init?.method === "PATCH") return json({ agent_id: "agent-2" });
      if (path === "/twilio/outbound-call") {
        dials++;
        // Simulate member pressing STOP right after the first call is placed.
        db.tables["profile"]![0].autopilot = false;
        return json({ success: true, conversation_id: `conv-${dials}` });
      }
      return json({}, 404);
    });

    const res = await runCalls(db, NOW);
    vi.unstubAllGlobals();

    expect(res.state).toBe("stopped");
    expect(res.placed).toBe(1);
    // Durable DO_NOT_CALL suppressed j-dnc-new even with a different phone number at the same company and >14 days later.
    expect(db.tables["jobs"]!.find((j) => j.id === "j-dnc-new").call_state).toBe("skip");
    // j-2 was never dialed because STOP fired mid-pass.
    expect(db.tables["jobs"]!.find((j) => j.id === "j-2").call_state).toBeNull();

    // Failure recovery: provider 503 rolls back call_state reservation cleanly for retry.
    const failDb = baseMember(3);
    vi.stubGlobal("fetch", async (url: string, init: any) => {
      const path = url.replace("https://api.elevenlabs.io/v1/convai", "");
      const json = (j: unknown, status = 200) => ({ status, json: async () => j });
      if (init?.method === "PATCH") return json({ agent_id: "agent-3" });
      if (path === "/twilio/outbound-call") return json({ error: "upstream unavailable" }, 503);
      return json({}, 404);
    });
    const failRes = await runCalls(failDb, NOW);
    vi.unstubAllGlobals();
    expect(failRes.placed).toBe(0);
    expect(failRes.state).toMatch(/could not be placed \(503\)/);
    // Checkpoint 7 reliability: 503 leaves call placement uncertain -> never auto-retry.
    expect(failDb.tables["jobs"]![0].call_state).toBe("uncertain");
  });

  it("maintains strict isolation across 30 members with zero cross-member leakage", async () => {
    const members = Array.from({ length: 30 }, (_, i) => {
      const idx = i + 1;
      // Members 5 and 17 have autopilot off; member 23 has calls_enabled off.
      const autopilot = idx !== 5 && idx !== 17;
      const calls_enabled = idx !== 23;
      return { idx, db: baseMember(idx, { profile: { autopilot, calls_enabled } }) };
    });

    const placedByKey = new Map<string, Array<{ to: string; applicant: string; company: string }>>();
    vi.stubGlobal("fetch", async (url: string, init: any) => {
      const path = url.replace("https://api.elevenlabs.io/v1/convai", "");
      const key = String(init?.headers?.["xi-api-key"] ?? "");
      const body = init?.body ? JSON.parse(init.body) : undefined;
      const json = (j: unknown, status = 200) => ({ status, json: async () => j });
      if (init?.method === "PATCH") return json({ agent_id: "ok" });
      if (path === "/twilio/outbound-call") {
        const vars = body.conversation_initiation_client_data.dynamic_variables;
        const list = placedByKey.get(key) ?? [];
        list.push({ to: body.to_number, applicant: vars["applicant_name"], company: vars["company"] });
        placedByKey.set(key, list);
        return json({ success: true, conversation_id: `conv-${key}` });
      }
      return json({}, 404);
    });

    const results = await Promise.all(members.map((m) => runCalls(m.db, NOW)));
    vi.unstubAllGlobals();

    // 27 active members placed 1 call each; 3 stopped/disabled members placed 0.
    expect(results.filter((r) => r.placed === 1).length).toBe(27);
    expect(results.filter((r) => r.state === "off").length).toBe(3);
    for (const m of members) {
      const calls = placedByKey.get(`vk-${m.idx}`) ?? [];
      if (m.idx === 5 || m.idx === 17 || m.idx === 23) {
        expect(calls.length).toBe(0);
      } else {
        expect(calls.length).toBe(1);
        expect(calls[0]!.applicant).toBe(`Member${m.idx} Example`);
        expect(calls[0]!.company).toBe(`Acme Corp ${m.idx}`);
      }
    }
    // Also verify callFacts helper stays pure with explicit context.
    const f = callFacts({ title: "Analyst", company: "North Co" }, { full_name: "Alex Rivera" }, null, {}, { employerContext: "via greenhouse portal", memberHighlights: "Excel: Verified" });
    expect(f["employer_context"]).toBe("via greenhouse portal");
    expect(f["member_highlights"]).toBe("Excel: Verified");
  });
});