import { beforeEach, describe, expect, it, vi } from "vitest";

// draftReply is the expensive call this test is about; everything else in
// classify.server.ts is pure and used as written.
const draftReply = vi.fn(async () => "drafted body");
vi.mock("@/lib/classify.server", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/classify.server")>()),
  draftReply,
}));

const { ingestMessages } = await import("./email.server");

type Row = Record<string, unknown>;

/**
 * A fake Supabase that records upserts.
 *
 * Only the four call shapes ingestMessages uses are supported, which is
 * enough to assert on what it writes without a database.
 */
function fakeSupabase(opts: {
  existing?: Row[];
  autoReply?: boolean;
  jobs?: Row[];
  autopilot?: boolean;
  switches?: Row | null;
}) {
  const upserts: Row[] = [];
  const deleted: string[] = [];
  const updates: Row[] = [];

  // Every filter method returns the builder; awaiting it, or calling
  // maybeSingle(), yields the result. That is the whole surface used here.
  const chain = (result: unknown): any => {
    const self: any = {
      maybeSingle: async () => result,
      then: (ok: (v: unknown) => unknown, bad?: (e: unknown) => unknown) =>
        Promise.resolve(result).then(ok, bad),
    };
    for (const method of ["select", "in", "order", "limit", "eq", "not", "update", "delete", "gte", "is", "or"]) {
      self[method] = () => self;
    }
    return self;
  };

  const supabase = {
    from(table: string) {
      if (table === "profile")
        return chain({
          data: { auto_reply: opts.autoReply ?? false, autopilot: opts.autopilot ?? true, full_name: "Sam Rivera" },
        });
      // No key of their own: the shared key, or none (allowance.ts).
      if (table === "user_keys") return chain({ data: null });
      if (table === "reply_switches") return chain({ data: opts.switches ?? null, error: null });
      if (table === "jobs")
        return chain({
          data: opts.jobs ?? [
            { id: "job-1", company: "Ramp", title: "Operations Analyst", status: "applied" },
          ],
        });
      if (table === "emails") {
        const emails = chain({ data: opts.existing ?? [] });
        emails.update = (patch: Row) => {
          updates.push(patch);
          return emails;
        };
        // One write may carry every message (email.server.ts files them together).
        emails.upsert = async (row: Row | Row[]) => {
          upserts.push(...(Array.isArray(row) ? row : [row]));
          return { error: null };
        };
        emails.delete = () => ({
          in: async (_column: string, ids: string[]) => {
            deleted.push(...ids);
            return { error: null };
          },
        });
        return emails;
      }
      return chain({ data: null });
    },
  };
  return { supabase, upserts, deleted, updates };
}

const message = {
  message_id: "msg-1",
  thread_id: "thread-1",
  from_addr: "recruiting@ramp.com",
  to_addr: "owner@example.com",
  subject: "Thank you for applying to Ramp",
  body: "Thank you for applying to Ramp. We have received your application for the Operations Analyst role.",
  received_at: "2026-11-23T02:00:00Z",
};

describe("ingestMessages on a re-sync", () => {
  beforeEach(() => {
    draftReply.mockClear();
    process.env["GEMINI_API_KEY"] = "test-key";
  });

  it("does not re-draft a message it has already drafted", async () => {
    const { supabase, upserts } = fakeSupabase({
      existing: [{ message_id: "msg-1", reply_draft: "drafted body", reply_state: "draft" }],
    });
    await ingestMessages(supabase, [message]);
    expect(draftReply).not.toHaveBeenCalled();
    expect(upserts[0]?.["reply_draft"]).toBe("drafted body");
  });

  it("keeps a sent reply sent, so it is never queued and sent twice", async () => {
    // pendingReplies sends everything marked "approved". Resetting a sent
    // reply to "approved" on re-sync would mail the recruiter again on every
    // sync, which is the bug this guards.
    const { supabase, upserts } = fakeSupabase({
      autoReply: true,
      existing: [{ message_id: "msg-1", reply_draft: "drafted body", reply_state: "sent" }],
    });
    await ingestMessages(supabase, [message]);
    expect(upserts[0]?.["reply_state"]).toBe("sent");
  });

  it("rations drafting so one sync cannot run for minutes", async () => {
    // A receipt is deliberately never drafted (replyPolicy -> "none"), so the
    // cap has to be shown with mail that does earn a reply: recruiter mail
    // that matches an application but fits no rule, which falls to "draft".
    const many = Array.from({ length: 20 }, (_, i) => ({
      ...message,
      message_id: `msg-${i}`,
      from_addr: `recruiter${i}@ramp.com`,
      subject: "Ramp - a question about your background",
      body: "Ramp here. Following up on the Operations Analyst role you applied to.",
    }));
    const { supabase } = fakeSupabase({});
    await ingestMessages(supabase, many);
    expect(draftReply.mock.calls.length).toBeLessThanOrEqual(6);
    // Everything still gets stored; only the drafting is capped.
    expect(draftReply.mock.calls.length).toBeGreaterThan(0);
  });

  it("a reply the model has no allowance or time for waits for the next reading, never marked as failed", async () => {
    const { DraftDeferred } = await import("@/lib/classify.server");
    draftReply.mockImplementationOnce(async () => {
      throw new DraftDeferred("quota reached");
    });
    const many = Array.from({ length: 3 }, (_, i) => ({
      ...message,
      message_id: `wait-${i}`,
      from_addr: `recruiter${i}@ramp.com`,
      subject: "Ramp - a question about your background",
      body: "Ramp here. Following up on the Operations Analyst role you applied to.",
    }));
    const { supabase, upserts, updates } = fakeSupabase({});
    const out: any = await ingestMessages(supabase, many);
    // Every message is filed, in one write; drafting stops at the first refusal.
    expect(upserts.length).toBe(3);
    expect(draftReply.mock.calls.length).toBe(1);
    expect(updates.some((u) => u["reply_error"])).toBe(false);
    expect(out.drafts_waiting).toBe(3);
  });

  it("never files the system's own notices, under the old name or the new", async () => {
    const own = [
      "ApplyNow: an assessment is due within a day",
      "ApplyPilot: 3 sent, 1 to read, 0 stuck",
    ].map((subject, i) => ({
      ...message,
      message_id: `self-${i}`,
      from_addr: "owner@example.com",
      to_addr: "owner@example.com",
      subject,
    }));
    const { supabase, upserts } = fakeSupabase({});
    const out: any = await ingestMessages(supabase, own);
    expect(upserts.length).toBe(0);
    expect(out.skipped).toBe(2);
  });

  it("drafts nothing on the shared key for a person whose autopilot is off", async () => {
    // Mail that would earn a model-written draft; the person is not being
    // applied for and has no key of their own, so no model is asked.
    const many = Array.from({ length: 3 }, (_, i) => ({
      ...message,
      message_id: `off-${i}`,
      from_addr: `recruiter${i}@ramp.com`,
      subject: "Ramp - a question about your background",
      body: "Ramp here. Following up on the Operations Analyst role you applied to.",
    }));
    const { supabase, upserts } = fakeSupabase({ autopilot: false });
    await ingestMessages(supabase, many);
    expect(draftReply.mock.calls.length).toBe(0);
    // The mail is still read and kept.
    expect(upserts.length).toBe(3);
  });

  // A promotional mail that an earlier, looser classifier stored as
  // action_needed. Correcting the rules does not unstore it, so the sync
  // that now classifies it as unrelated has to take it back out.
  const spam = {
    ...message,
    message_id: "spam-1",
    from_addr: "no-reply@doordash.example",
    subject: "Earn 8% credits back on Lyft rides",
    body: "Limited time only. This offer expires in 3 days. Terms apply.",
  };

  it("removes stored mail that no longer qualifies to be stored", async () => {
    const { supabase, deleted } = fakeSupabase({
      existing: [{ message_id: "spam-1", reply_draft: null, reply_state: "none" }],
    });
    await ingestMessages(supabase, [spam]);
    expect(deleted).toEqual(["spam-1"]);
  });

  // A message the applicant sent themselves once matched a Ramp application
  // and a database trigger walked that job to "interview". A receipt has to
  // come from outside.
  it("never matches a job to mail the applicant sent themselves", async () => {
    const { supabase, upserts } = fakeSupabase({});
    await ingestMessages(supabase, [
      { ...message, from_addr: "owner@example.com", to_addr: "owner@example.com" },
    ]);
    expect(upserts[0]?.["job_id"] ?? null).toBeNull();
  });

  it("still matches a receipt from the employer", async () => {
    const { supabase, upserts } = fakeSupabase({});
    await ingestMessages(supabase, [{ ...message, from_addr: "no-reply@ramp.com" }]);
    expect(upserts[0]?.["job_id"]).toBe("job-1");
  });

  it("files a receipt that names nobody with the one application its hiring system sent minutes before (receiptmatch.ts)", async () => {
    const sentAt = "2026-11-23T01:50:00Z";
    const { supabase, upserts } = fakeSupabase({
      jobs: [
        { id: "job-a", company: "Globex", title: "Account Executive", status: "needs_help", ats: "ashby", applied_at: null, submitted_at: sentAt },
        { id: "job-b", company: "Initech", title: "Analyst", status: "applied", ats: "workday", applied_at: "2026-11-20T10:00:00Z" },
      ],
    });
    await ingestMessages(supabase, [
      { ...message, message_id: "r-1", from_addr: "no-reply@ashbyhq.com", subject: "Thanks for applying!", body: "We've received your application and our team will review it soon." },
    ]);
    expect(upserts[0]?.["category"]).toBe("confirmation");
    expect(upserts[0]?.["job_id"]).toBe("job-a");
  });

  it("once a day, files again as a receipt mail with its application that older rules read as nothing; never at another hour", async () => {
    const stale = { message_id: "old-1", job_id: "job-1", category: "other", from_addr: "no-reply@ramp.com", to_addr: "owner@example.com", subject: "Thank you for applying to Ramp", body: "Thank you for applying to Ramp. We have received your application for the Operations Analyst role." };
    vi.useFakeTimers({ toFake: ["Date"] });
    try {
      vi.setSystemTime(new Date("2026-11-23T07:04:00Z"));
      const morning = fakeSupabase({ existing: [stale] });
      await ingestMessages(morning.supabase, [message]);
      expect(morning.updates.filter((u) => u["category"] === "confirmation")).toHaveLength(1);
      vi.setSystemTime(new Date("2026-11-23T15:04:00Z"));
      const later = fakeSupabase({ existing: [stale] });
      await ingestMessages(later.supabase, [message]);
      expect(later.updates.filter((u) => u["category"] === "confirmation")).toHaveLength(0);
    } finally {
      vi.useRealTimers();
    }
  });

  it("never removes mail that has already been replied to", async () => {
    const { supabase, deleted } = fakeSupabase({
      existing: [{ message_id: "spam-1", reply_draft: "sent body", reply_state: "sent" }],
    });
    await ingestMessages(supabase, [spam]);
    expect(deleted).toEqual([]);
  });

  it("never approves a written reply by itself, even with auto-reply and autopilot on: it is a draft", async () => {
    const { supabase, updates } = fakeSupabase({ autoReply: true, autopilot: true });
    await ingestMessages(supabase, [
      {
        ...message,
        message_id: "iv-1",
        from_addr: "talent@ramp.com",
        subject: "Interview request: Operations Analyst",
        body: "Hi, we would like to schedule an interview for the Operations Analyst role at Ramp. Could you let us know your availability this week?",
      },
    ]);
    const written = updates.filter((u) => u["reply_draft"]);
    expect(written.length).toBe(1);
    expect(written[0]?.["reply_state"]).toBe("draft");
    // Said which kind it was, and why it waits.
    expect(written[0]?.["reply_kind"]).toBe("scheduling");
    expect((written[0]?.["reply_plan"] as any)?.why).toBe("this kind of reply is switched off");
  });

  it("approves a fixed reply of a kind the person switched on, saying it was the engine's", async () => {
    const { supabase, updates } = fakeSupabase({ autoReply: true, autopilot: true, switches: { follow_up: true } });
    await ingestMessages(supabase, [
      {
        ...message,
        message_id: "ci-1",
        from_addr: "talent@ramp.com",
        subject: "Checking in",
        body: "Hi, just checking in on your application for the Operations Analyst role at Ramp. Are you still interested in the position?",
      },
    ]);
    expect(draftReply).not.toHaveBeenCalled();
    const approved = updates.find((u) => u["reply_state"] === "approved");
    expect(approved?.["reply_by"]).toBe("auto");
    expect(approved?.["reply_kind"]).toBe("follow_up");
    expect(String(approved?.["reply_draft"])).toContain("I remain interested");
  });
});

describe("a rejection is filed under an application only on firm evidence (mailstatus.ts)", () => {
  beforeEach(() => {
    draftReply.mockClear();
    process.env["GEMINI_API_KEY"] = "";
  });
  const twoAtAcme = [
    { id: "acme-analyst", company: "Acme Robotics", title: "Senior Data Analyst", status: "interview", applied_at: "2026-11-01T10:00:00Z" },
    { id: "acme-engineer", company: "Acme Robotics", title: "Backend Engineer", status: "applied", applied_at: "2026-11-05T10:00:00Z" },
  ];
  const no = (body: string, extra: Record<string, unknown> = {}) => ({
    message_id: "rej-1",
    thread_id: "rej-thread",
    from_addr: "careers@acmerobotics.com",
    to_addr: "owner@example.com",
    subject: "Your application to Acme Robotics",
    body,
    received_at: "2026-11-20T10:00:00Z",
    ...extra,
  });

  it("several applications at the employer and none named: filed with none, never the newest by default", async () => {
    const { supabase, upserts } = fakeSupabase({ jobs: twoAtAcme });
    await ingestMessages(supabase, [no("Thank you for applying to Acme Robotics. We have decided to move forward with other candidates.")]);
    expect(upserts[0]?.["category"]).toBe("rejection");
    expect(upserts[0]?.["job_id"]).toBeNull();
  });

  it("names its title: that application", async () => {
    const { supabase, upserts } = fakeSupabase({ jobs: twoAtAcme });
    await ingestMessages(supabase, [no("Thank you for applying for the Backend Engineer position at Acme Robotics. We will not be moving forward with your application.")]);
    expect(upserts[0]?.["job_id"]).toBe("acme-engineer");
  });

  it("in a conversation that holds one application: that one", async () => {
    const { supabase, upserts } = fakeSupabase({
      jobs: twoAtAcme,
      existing: [{ message_id: "int-1", thread_id: "rej-thread", job_id: "acme-analyst", reply_state: "none" }],
    });
    await ingestMessages(supabase, [no("Thanks for interviewing with us. Unfortunately we have decided to go with another candidate.")]);
    expect(upserts[0]?.["job_id"]).toBe("acme-analyst");
  });

  it("a softly worded rejection in an interview's conversation is left for the person, the interview untouched", async () => {
    const { supabase, upserts } = fakeSupabase({
      jobs: twoAtAcme,
      existing: [{ message_id: "int-1", thread_id: "rej-thread", job_id: "acme-analyst", reply_state: "none" }],
    });
    await ingestMessages(supabase, [no("Thanks for meeting the team. Unfortunately it is not the right fit for this particular role.")]);
    expect(upserts[0]?.["category"]).toBe("rejection");
    expect(upserts[0]?.["job_id"]).toBeNull();
  });

    it("a recruiter's first word about a role is filed under no application", async () => {
    const { supabase, upserts } = fakeSupabase({ jobs: twoAtAcme });
    await ingestMessages(supabase, [no("Hi Sam, I came across your profile and think you'd be a great fit for a role on our team at Acme Robotics. Would you be open to a quick conversation?", { subject: "Opportunity at Acme Robotics", message_id: "cold-1", thread_id: "cold-thread" })]);
    expect(upserts[0]?.["category"]).toBe("interview");
    expect(upserts[0]?.["job_id"]).toBeNull();
  });
});
