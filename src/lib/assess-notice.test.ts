/* eslint-disable @typescript-eslint/no-explicit-any */
import { beforeEach, describe, expect, it, vi } from "vitest";

// The invitation's notice (moments.server.ts tellOwner) hands a questionnaire
// to the form engine only where the assessment agent's rule does
// (assessagent.ts executorFor): a factual form, nothing in writing keeping
// it to the person, and never a testing provider's test however it is worded.

const notices: Array<{ subject: string; body: string }> = [];
vi.mock("@/lib/gmail.server", () => ({
  sendToSelf: async (_s: unknown, subject: string, body: string) => (notices.push({ subject, body }), { ok: true }),
  sendWithAttachment: async () => ({ ok: true }),
  ownAddress: async () => "owner@example.test",
}));
const { tellOwner } = await import("./moments.server");

function db(email: any) {
  const queued: any[] = [];
  const chain = (data: unknown): any => {
    const self: any = { then: (ok: any, bad: any) => Promise.resolve({ data, error: null }).then(ok, bad), maybeSingle: async () => ({ data: Array.isArray(data) ? data[0] ?? null : data }) };
    for (const m of ["select", "in", "eq", "is", "gte", "limit", "order", "update"]) self[m] = () => self;
    self.upsert = async (row: any) => (queued.push(row), { error: null });
    return self;
  };
  return {
    queued,
    from(t: string) {
      if (t === "profile") return chain({ id: 1, timezone: "America/New_York", email: "owner@example.test", notify_moments: true });
      if (t === "emails") return chain([email]);
      if (t === "jobs") {
        const c = chain(null);
        c.upsert = async (row: any) => (queued.push(row), { error: null });
        return c;
      }
      const c = chain([]);
      c.upsert = async () => ({ error: null });
      return c;
    },
  };
}
const NOW = new Date("2026-12-01T15:00:00Z");
const email = (subject: string, body: string) => ({ message_id: "m1", thread_id: "t1", from_addr: "recruiting@employer.example.test", subject, body, category: "action_needed", job_id: null, received_at: "2026-12-01T14:00:00Z" });

describe("the invitation's notice, and the form engine", () => {
  beforeEach(() => {
    notices.length = 0;
  });

  it("hands a factual questionnaire to the form engine", async () => {
    const d = db(email("A few more questions", "Please complete this short questionnaire about your availability and work authorization: https://careers.example.test/q/1"));
    await tellOwner(d, NOW);
    expect(d.queued.map((r) => r.source)).toEqual(["questionnaire"]);
    expect(notices[0]?.body).toMatch(/BEING DONE FOR YOU/);
  });

  it("never a personality test on a provider's site, however the invitation words it; and the notice says what it is", async () => {
    const d = db(email("Please complete the questionnaire", "Please complete this short questionnaire: https://www.traitify.com/assessment/abc"));
    await tellOwner(d, NOW);
    expect(d.queued).toEqual([]);
    expect(notices[0]?.subject).toMatch(/a personality questionnaire to take/);
    expect(notices[0]?.body).not.toMatch(/BEING DONE FOR YOU|a form of facts/);
  });

  it("never one the employer keeps to the candidate in writing", async () => {
    const d = db(email("A few more questions", "Please complete this short questionnaire about your availability: https://careers.example.test/q/2. It must be completed by the candidate personally."));
    await tellOwner(d, NOW);
    expect(d.queued).toEqual([]);
  });
});
