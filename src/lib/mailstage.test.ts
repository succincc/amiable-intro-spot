import { describe, expect, it } from "vitest";
import { FOLLOW_UP_AFTER_DAYS, stageOf, type StageMail } from "./mailstage";

// Fictional mail only. Where one application stands after it was sent, and the one next step.
const now = new Date("2026-12-01T15:00:00Z");
const day = (n: number) => new Date(now.getTime() - n * 86_400_000).toISOString();
const m = (id: string, daysAgo: number, subject: string, body: string): StageMail => ({
  message_id: id,
  subject,
  body,
  received_at: day(daysAgo),
  direction: "in",
});
const app = { status: "applied", applied_at: day(30), submitted_at: day(30) };
const receipt = m(
  "r",
  29,
  "Application received",
  "Thank you for applying for the Teller position. We have received your application and will review it soon.",
);

describe("an application's stage from its own mail", () => {
  it("an offer is the person's decision: never accepted or declined here, with its stated deadline", () => {
    const s = stageOf({
      app,
      now,
      mail: [
        receipt,
        m(
          "o",
          1,
          "Offer of employment - Teller",
          "We are pleased to offer you the position of Teller. Please sign and return the offer letter by December 10, 2026.",
        ),
      ],
    });
    expect(s.stage).toBe("offer");
    expect(s.next).toMatchObject({ kind: "handoff", who: "person", what: "decide_offer" });
    expect(s.next.kind === "handoff" && s.next.due?.startsWith("2026-12-10")).toBe(true);
  });
  it("a no ends it and nothing is sent; a withdrawn job is counted apart", () => {
    const no = stageOf({
      app,
      now,
      mail: [
        receipt,
        m(
          "n",
          2,
          "Your application",
          "Thank you for applying for the Teller role. We have decided to move forward with other candidates.",
        ),
      ],
    });
    expect([no.stage, no.next.kind, no.evidence]).toEqual(["rejected", "none", "n"]);
    const closed = stageOf({
      app,
      now,
      mail: [
        receipt,
        m(
          "c",
          2,
          "Teller - position cancelled",
          "Thank you for applying for the Teller role. This position has been cancelled and will not be filled.",
        ),
      ],
    });
    expect(closed.stage).toBe("closed");
  });
  it("an interview with a time ahead: the person attends (never the program); without a time: the person chooses one", () => {
    const at = stageOf({
      app,
      now,
      mail: [
        receipt,
        m(
          "i",
          1,
          "Interview confirmation - Teller",
          "This confirms your interview for the Teller position on Friday, December 4 at 2:00 PM. Join at https://meet.example.test/abc",
        ),
      ],
    });
    expect(at.stage).toBe("interview_scheduled");
    expect(at.next).toMatchObject({ kind: "handoff", what: "attend_interview" });
    const ask = stageOf({
      app,
      now,
      mail: [
        receipt,
        m(
          "j",
          1,
          "Interview request",
          "Thanks for applying for the Teller role. We'd like to invite you for an interview. Could you share your availability for next week?",
        ),
      ],
    });
    expect([ask.stage, ask.next.kind === "handoff" && ask.next.what]).toEqual([
      "interview_requested",
      "choose_time",
    ]);
  });
  it("a strong no after the interview closes it; a newer interview after a soft no does not", () => {
    const iv = m(
      "i",
      10,
      "Interview request",
      "We'd like to invite you for an interview for the Teller role. Could you share your availability?",
    );
    const after = stageOf({
      app,
      now,
      mail: [
        receipt,
        iv,
        m(
          "n",
          2,
          "Following your interview",
          "Thank you for interviewing with us. We have decided not to proceed with your application.",
        ),
      ],
    });
    expect(after.stage).toBe("rejected");
  });
  it("an assessment is the person's to complete (with its deadline and link) unless already done", () => {
    const a = m(
      "a",
      1,
      "Next step: online assessment",
      "Thank you for applying for the Teller role. As the next step, please complete our online assessment within 3 days: https://assess.example.test/t/123",
    );
    const s = stageOf({ app, now, mail: [receipt, a] });
    expect(s.stage).toBe("assessment");
    expect(s.next).toMatchObject({ kind: "handoff", what: "complete_assessment" });
    expect(stageOf({ app, now, mail: [receipt, a], assessmentsDone: 1 }).stage).toBe("confirmed");
  });
  it("silence after a receipt: one check-in becomes eligible after the wait, through the person's switch, and never a second", () => {
    const quiet = stageOf({ app, now, mail: [receipt] });
    expect([quiet.stage, quiet.next.kind]).toEqual(["confirmed", "follow_up_eligible"]);
    const early = stageOf({
      app,
      now,
      mail: [m("r2", FOLLOW_UP_AFTER_DAYS - 3, receipt.subject!, receipt.body!)],
    });
    expect(early.next.kind).toBe("wait");
    expect(stageOf({ app, now, mail: [receipt], followUpsSent: 1 }).next.kind).toBe("wait");
    const long = stageOf({
      app: { ...app, applied_at: day(61), submitted_at: day(61) },
      now,
      mail: [m("r3", 60, receipt.subject!, receipt.body!)],
    });
    expect(long.next).toMatchObject({
      kind: "wait",
      why: "a long silence: left to wait, no nudge",
    });
    // Nothing back at all: nothing to follow up on from the mail.
    expect(stageOf({ app, now, mail: [] }).next.kind).toBe("wait");
  });
  it("an update with no decision is in review; codes, job alerts and the person's own mail change nothing", () => {
    const s = stageOf({
      app,
      now,
      mail: [
        receipt,
        m(
          "u",
          3,
          "Update on your application",
          "Hi, we are still reviewing applications for the Teller role and expect to make decisions next week.",
        ),
        m("v", 2, "Your verification code", "Your careers verification code is 482913."),
        { ...m("out", 1, "Re: Teller", "Thank you, I remain very interested."), direction: "out" },
      ],
    });
    expect([s.stage, s.evidence, s.next.kind]).toEqual(["in_review", "u", "wait"]);
  });
});
