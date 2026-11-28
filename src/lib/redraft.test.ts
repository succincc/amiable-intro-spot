import { describe, expect, it } from "vitest";

import { retryVerdict } from "./redraft";

const now = new Date("2026-11-28T19:00:00Z");
const rules = {
  answered: (c: string) => !["rejection", "confirmation", "other"].includes(c),
  replyable: (f: string | null) => !/no-?reply/.test(String(f)),
};
const e = (over: Record<string, unknown> = {}) => ({
  message_id: "m1",
  thread_id: "t1",
  from_addr: "recruiter@employer.test",
  category: "action_needed",
  received_at: "2026-11-27T15:00:00Z",
  ...over,
});

describe("retryVerdict: one more try only where the conversation still asks for an answer", () => {
  it("a recent message from a person, the newest in its thread, is tried", () => {
    expect(retryVerdict(e(), [], null, now, rules)).toEqual({
      retry: true,
      why: "needs an answer",
    });
  });
  it("informational mail and automated senders are not", () => {
    expect(retryVerdict(e({ category: "confirmation" }), [], null, now, rules).why).toBe(
      "informational",
    );
    expect(retryVerdict(e({ from_addr: "no-reply@ats.test" }), [], null, now, rules).why).toBe(
      "automated sender",
    );
  });
  it("a message older than five days is stale", () => {
    expect(retryVerdict(e({ received_at: "2026-11-20T15:00:00Z" }), [], null, now, rules).why).toBe(
      "stale",
    );
  });
  it("a closed application is already resolved", () => {
    expect(retryVerdict(e(), [], "rejected", now, rules).why).toBe("already resolved");
  });
  it("a thread with a reply drafted or sent, or something sent since, is already answered", () => {
    const drafted = [
      {
        message_id: "m0",
        direction: "in",
        received_at: "2026-11-26T10:00:00Z",
        reply_state: "sent",
      },
    ];
    const sentSince = [
      {
        message_id: "m2",
        direction: "out",
        received_at: "2026-11-27T16:00:00Z",
        reply_state: null,
      },
    ];
    expect(retryVerdict(e(), drafted, null, now, rules).why).toBe("already answered");
    expect(retryVerdict(e(), sentSince, null, now, rules).why).toBe("already answered");
  });
  it("a newer message in the thread makes this one a duplicate: the newer one is what to answer", () => {
    const newer = [
      {
        message_id: "m2",
        direction: "in",
        received_at: "2026-11-27T18:00:00Z",
        reply_state: "none",
      },
    ];
    expect(retryVerdict(e(), newer, null, now, rules).why).toBe("duplicate");
  });
});
