import { describe, expect, it } from "vitest";

import { mayAutoApprove, mayDraft, maySend, type ThreadRow } from "@/lib/replyguard.server";
import { completionOf } from "@/lib/moments.server";

const at = (h: number) => new Date(Date.UTC(2026, 10, 29, h)).toISOString();
const msg = (
  id: string,
  h: number,
  from = "recruiter@employer.test",
  extra: Partial<ThreadRow> = {},
): ThreadRow => ({
  message_id: id,
  direction: "in",
  from_addr: from,
  received_at: at(h),
  reply_state: "none",
  ...extra,
});
const on = { autopilot: true, auto_reply: true };

describe("one reply to one word", () => {
  it("drafts the newest message of a conversation, and not the one it overtook", () => {
    const thread = [msg("a", 1), msg("b", 2)];
    expect(
      mayDraft(
        {
          message_id: "b",
          thread_id: "t",
          from_addr: "recruiter@employer.test",
          received_at: at(2),
        },
        thread,
      ).ok,
    ).toBe(true);
    const older = mayDraft(
      {
        message_id: "a",
        thread_id: "t",
        from_addr: "Recruiter <recruiter@employer.test>",
        received_at: at(1),
      },
      thread,
    );
    expect(older.ok).toBe(false);
  });

  it("sees a newer message in the same reading even before it is stored", () => {
    const v = mayDraft(
      { message_id: "a", thread_id: "t", from_addr: "r@e.test", received_at: at(1) },
      [],
      [
        { message_id: "b", thread_id: "t", from_addr: "r@e.test", received_at: at(2) },
        { message_id: "c", thread_id: "other", from_addr: "r@e.test", received_at: at(3) },
      ],
    );
    expect(v.ok).toBe(false);
    expect(
      mayDraft(
        { message_id: "a", thread_id: "t", from_addr: "r@e.test", received_at: at(1) },
        [],
        [{ message_id: "c", thread_id: "other", from_addr: "r@e.test", received_at: at(3) }],
      ).ok,
    ).toBe(true);
  });

  it("does not answer what was answered since it arrived, but does answer a new question after an old answer", () => {
    const answered = [
      msg("a", 1, "r@e.test", { reply_state: "sent", replied_at: at(3) }),
      msg("b", 2, "other@e.test"),
    ];
    expect(
      mayDraft(
        { message_id: "b", thread_id: "t", from_addr: "other@e.test", received_at: at(2) },
        answered,
      ).ok,
    ).toBe(false);
    const later = [
      msg("a", 1, "r@e.test", { reply_state: "sent", replied_at: at(2) }),
      msg("b", 4),
    ];
    expect(
      mayDraft(
        {
          message_id: "b",
          thread_id: "t",
          from_addr: "recruiter@employer.test",
          received_at: at(4),
        },
        later,
      ).ok,
    ).toBe(true);
    const outAfter = [{ message_id: "o", direction: "out", received_at: at(5), reply_state: null }];
    expect(mayDraft({ message_id: "b", thread_id: "t", received_at: at(4) }, outAfter).ok).toBe(
      false,
    );
  });

  it("never sends where a send in the conversation may already have gone", () => {
    const thread = [
      msg("a", 1, "r@e.test", { reply_state: "failed", reply_error: "sending" }),
      msg("b", 2, "x@e.test", { reply_state: "approved" }),
    ];
    const v = maySend(
      { message_id: "b", from_addr: "x@e.test", received_at: at(2), reply_draft: "Thank you" },
      thread,
      on,
      null,
    );
    expect(v.ok).toBe(false);
  });

  it("of two approved replies in one conversation from one sender, sends the newer only; from two senders, the second waits for the first and is then answered-since", () => {
    const two = [
      msg("a", 1, "r@e.test", { reply_state: "approved" }),
      msg("b", 2, "r@e.test", { reply_state: "approved" }),
    ];
    expect(
      maySend(
        { message_id: "a", from_addr: "r@e.test", received_at: at(1), reply_draft: "x" },
        two,
        on,
        "auto",
      ).ok,
    ).toBe(false);
    expect(
      maySend(
        { message_id: "b", from_addr: "r@e.test", received_at: at(2), reply_draft: "x" },
        two,
        on,
        "auto",
      ).ok,
    ).toBe(true);
    const senders = [
      msg("a", 1, "r@e.test", { reply_state: "sent", replied_at: at(3) }),
      msg("b", 2, "c@e.test", { reply_state: "approved" }),
    ];
    expect(
      maySend(
        { message_id: "b", from_addr: "c@e.test", received_at: at(2), reply_draft: "x" },
        senders,
        on,
        null,
      ).ok,
    ).toBe(false);
  });

  it("sends the engine's own approval only while autopilot and auto-reply are both on; the person's own approval regardless", () => {
    const row = {
      message_id: "a",
      from_addr: "r@e.test",
      received_at: at(1),
      reply_draft: "Thank you",
    };
    expect(maySend(row, [], on, "auto").ok).toBe(true);
    expect(maySend(row, [], { autopilot: false, auto_reply: true }, "auto").ok).toBe(false);
    expect(maySend(row, [], { autopilot: true, auto_reply: false }, "auto").ok).toBe(false);
    expect(maySend(row, [], { autopilot: false, auto_reply: false }, null).ok).toBe(true);
    expect(maySend(row, [], { autopilot: false }, undefined).ok).toBe(true);
    expect(maySend({ ...row, reply_draft: "  " }, [], on, null).ok).toBe(false);
    expect(mayAutoApprove(on)).toBe(true);
    expect(mayAutoApprove({ autopilot: false, auto_reply: true })).toBe(false);
    expect(mayAutoApprove({ autopilot: true })).toBe(false);
  });

  it("once replies have kinds, sends the engine's own only as a kind switched on, resting on no fact unconfirmed", () => {
    const row = { message_id: "a", from_addr: "r@e.test", received_at: at(1), reply_draft: "Thank you" };
    const sw = { scheduling: true, acknowledge: false };
    expect(maySend(row, [], on, "auto", { kind: "scheduling", switches: sw }).ok).toBe(true);
    expect(maySend(row, [], on, "auto", { kind: "acknowledge", switches: sw }).ok).toBe(false);
    expect(maySend(row, [], on, "auto", { kind: null, switches: sw }).ok).toBe(false);
    expect(maySend(row, [], on, "auto", { kind: "scheduling", switches: null }).ok).toBe(false);
    expect(maySend(row, [], on, "auto", { kind: "scheduling", switches: sw, facts: [{ field: "over_18", cls: "unverified" }] }).ok).toBe(false);
    expect(maySend(row, [], on, "auto", { kind: "scheduling", switches: sw, facts: [{ field: "over_18", cls: "verified" }] }).ok).toBe(true);
    // The person's own approval is theirs, whatever the switches.
    expect(maySend(row, [], on, null, { kind: null, switches: {} }).ok).toBe(true);
    // Still one reply to one word.
    expect(maySend(row, [{ message_id: "b", direction: "out", received_at: at(2), reply_state: "none" }], on, "auto", { kind: "scheduling", switches: sw }).ok).toBe(false);
  });
});

describe("an assessment's completion, dated by the employer's word", () => {
  const done = (s: string | null | undefined) => /thank you for completing/i.test(String(s ?? ""));
  it("is the first completion message after the invitation, never later than now", () => {
    const a = { job_id: "j", invited_at: at(1) };
    const mail = [
      { job_id: "j", subject: "Thank you for completing", received_at: at(5) },
      { job_id: "j", subject: "Thank you for completing", received_at: at(3) },
      { job_id: "j", subject: "Thank you for completing", received_at: at(0) },
      { job_id: "k", subject: "Thank you for completing", received_at: at(2) },
      { job_id: "j", subject: "Reminder", received_at: at(2) },
    ];
    expect(completionOf(a, mail, done, new Date(at(9)))?.toISOString()).toBe(at(3));
    expect(completionOf(a, mail, done, new Date(at(2)))?.toISOString()).toBe(at(2));
    expect(
      completionOf({ job_id: null, invited_at: at(1) }, mail, done, new Date(at(9))),
    ).toBeNull();
    expect(completionOf(a, [], done, new Date(at(9)))).toBeNull();
  });
});
