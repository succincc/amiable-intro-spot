import { describe, expect, it } from "vitest";

import * as classify from "./classify.server";
import * as moments from "./moments";
import * as guard from "./replyguard.server";
import * as kinds from "./replykind";

// The reporter is the engine's (actionable.mjs), with the panel's own reading
// code handed in, as it is when it runs on GitHub.
// @ts-expect-error: a plain script, untyped
const { actionable } = await import("../../actionable.mjs");

const lib = { ...kinds, ...classify, ...guard, ...moments };
const NOW = Date.parse("2026-11-29T15:00:00Z");
const ago = (h: number) => new Date(NOW - h * 3_600_000).toISOString();
const mail = (
  id: string,
  category: string,
  subject: string,
  body: string,
  h: number,
  extra: Record<string, unknown> = {},
) => ({
  message_id: id,
  thread_id: `t-${id}`,
  job_id: "j1",
  direction: "in",
  category,
  confidence: "high",
  from_addr: "jordan.lee@northwind-retail.test",
  subject,
  body,
  received_at: ago(h),
  reply_state: "none",
  ...extra,
});

describe("which messages asking for an answer still do", () => {
  const emails = [
    // Still actionable, time-sensitive: an interview request with a draft waiting.
    mail(
      "iv",
      "interview",
      "Interview request",
      "We would like to schedule an interview. Could you let us know your availability this week?",
      5,
      { reply_state: "draft", kind: "interview_invitation" },
    ),
    // Answered: a reply went.
    mail("sent", "interview", "Interview request", "Are you available for a call this week?", 30, {
      reply_state: "sent",
      replied_at: ago(29),
    }),
    // Superseded: the same sender wrote again in the same conversation.
    mail("old", "action_needed", "Quick question", "Are you authorized to work in the US?", 40, {
      thread_id: "t-shared",
    }),
    mail(
      "new",
      "action_needed",
      "Quick question",
      "Are you authorized to work in the US? Will you require sponsorship?",
      20,
      { thread_id: "t-shared", reply_state: "draft" },
    ),
    // An automated sender.
    mail(
      "noreply",
      "action_needed",
      "Action required",
      "Please complete the attached form within 3 days.",
      10,
      { from_addr: "no-reply@ats.example.test" },
    ),
    // Misfiled: a receipt that the current rules read as a receipt.
    mail(
      "receipt",
      "interview",
      "Thank you for applying",
      "Thank you for applying. We have received your application and will be in touch.",
      10,
    ),
    // Expired: three weeks old and nothing done.
    mail("stale", "action_needed", "Checking in", "Are you still interested in the role?", 21 * 24),
    // The person answered from their own address in the conversation.
    mail(
      "mine",
      "offer",
      "Offer",
      "We are pleased to extend you an offer for the Analyst role.",
      8,
      { thread_id: "t-mine", job_id: "j2" },
    ),
    {
      message_id: "mine-out",
      thread_id: "t-mine",
      direction: "in",
      category: "other",
      from_addr: "Sam <sam@example.test>",
      received_at: ago(7),
      reply_state: "none",
    },
  ];
  const jobs = [
    { id: "j1", status: "applied", company: "Northwind Retail" },
    { id: "j2", status: "offer", company: "Contoso" },
  ];
  const lines: string[] = actionable({
    emails,
    jobs,
    profile: { email: "sam@example.test", timezone: "America/New_York" },
    now: NOW,
    days: 30,
    lib,
    alias: (s: string) => `employer-${s.length}`,
  });
  const line = (start: string) => lines.find((l) => l.trim().startsWith(start)) ?? "";

  it("sorts each one, and counts only", () => {
    expect(line("messages asking for an answer")).toBe(
      "messages asking for an answer, 30 days: 8; still actionable 2; not 6",
    );
    const not = JSON.parse(line("not actionable:").replace(/^\s*not actionable: /, ""));
    expect(not).toEqual({
      "answered: a reply went from here": 1,
      "superseded: a newer message from the same sender": 1,
      "automated sender": 1,
      "misfiled: the rules now read it as confirmation": 1,
      "expired: over 14 days old, unanswered": 1,
      "answered: mail out in the conversation since": 1,
    });
  });

  it("puts the time-sensitive first, with the reply each would get", () => {
    expect(line("time-sensitive and still actionable")).toBe(
      "  time-sensitive and still actionable: 1",
    );
    const first = lines[lines.findIndex((l) => l.includes("time-sensitive")) + 1]!;
    expect(first).toContain(
      "interview, a time stated or asked; 5 h old; a draft waiting for the person; would be automatic as scheduling (propose)",
    );
    expect(line("still actionable by the reply it would get")).toContain(
      "would be automatic as verified_facts",
    );
  });

  it("never prints an address, a subject or a word of a message", () => {
    const all = lines.join("\n");
    for (const e of emails) {
      expect(all).not.toContain(String(e.from_addr));
      if ("subject" in e && e.subject) expect(all).not.toContain(String(e.subject));
    }
    expect(all).not.toMatch(/Northwind|Contoso|availability this week/);
  });
});
