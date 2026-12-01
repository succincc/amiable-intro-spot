import { describe, expect, it } from "vitest";
import { classifyMessage, decideTransition, oneMoveEach, targetOf } from "./mailtransition";

const ME = "u-1";
const apps = [
  {
    id: "a1",
    user_id: ME,
    company: "Acme Robotics",
    title: "Senior Data Analyst",
    status: "interview",
  },
  { id: "a2", user_id: ME, company: "Acme Robotics", title: "Backend Engineer", status: "applied" },
  {
    id: "b1",
    user_id: ME,
    company: "Bluefin Analytics",
    title: "Logistics Coordinator",
    status: "applied",
  },
  { id: "c1", user_id: ME, company: "Cobalt Health", title: "Nurse", status: "offer" },
  { id: "d1", user_id: ME, company: "Driftwood Logistics", title: "Planner", status: "rejected" },
  {
    id: "x1",
    user_id: "u-2",
    company: "Evergreen Credit Union",
    title: "Teller",
    status: "applied",
  },
];
const mail = (over: Record<string, unknown>) => ({
  message_id: "m",
  user_id: ME,
  from_addr: "talent@bluefinanalytics.com",
  received_at: "2026-12-01T10:00:00Z",
  subject: "Your application to Bluefin Analytics",
  body: "Thank you for applying to Bluefin Analytics. After careful consideration we have decided to move forward with other candidates.",
  ...over,
});

describe("decideTransition: a status moves only on evidence", () => {
  it("moves a sent application to rejected on a high-confidence rejection matched firmly, with its evidence", () => {
    const d = decideTransition({ mail: mail({}), apps, owner: ME }, "test");
    expect([d.action, d.job_id, d.from, d.to, d.basis]).toEqual([
      "move",
      "b1",
      "applied",
      "rejected",
      "only",
    ]);
    expect(d.evidence).toMatchObject({
      by: "test",
      message_id: "m",
      class: "rejection",
      from: "applied",
      to: "rejected",
      confidence: "medium",
    });
  });

  it("flags a rejection at an employer with several applications that names none", () => {
    const d = decideTransition({
      mail: mail({
        from_addr: "jobs@acmerobotics.com",
        subject: "Your application to Acme Robotics",
        body: "Thank you for applying to Acme Robotics. Unfortunately we have decided not to move forward with your application.",
      }),
      apps,
      owner: ME,
    });
    expect([d.action, d.to, d.reason]).toEqual([
      "flag",
      null,
      "several applications at this employer, the message names none",
    ]);
  });

  it("closes an interview only with a strong rejection newer than the interview; flags a soft one", () => {
    const strong = decideTransition({
      mail: mail({
        from_addr: "jobs@acmerobotics.com",
        subject: "Senior Data Analyst - Acme Robotics",
        body: "Thank you for interviewing with us for the Senior Data Analyst role at Acme Robotics. We have decided not to move forward with your application.",
      }),
      apps,
      owner: ME,
      history: [{ category: "interview", received_at: "2026-11-20T10:00:00Z", message_id: "i1" }],
    });
    expect([strong.action, strong.job_id, strong.to, strong.evidence?.after_interview]).toEqual([
      "move",
      "a1",
      "rejected",
      true,
    ]);
    const soft = decideTransition({
      mail: mail({
        from_addr: "jobs@acmerobotics.com",
        subject: "Senior Data Analyst - Acme Robotics",
        body: "Thank you for your interest in the Senior Data Analyst role at Acme Robotics. Unfortunately it is not the right fit at this time.",
      }),
      apps,
      owner: ME,
    });
    expect([soft.action, soft.job_id]).toEqual(["flag", "a1"]);
    const older = decideTransition({
      mail: mail({
        received_at: "2026-11-10T10:00:00Z",
        from_addr: "jobs@acmerobotics.com",
        subject: "Senior Data Analyst - Acme Robotics",
        body: "We have decided not to move forward with your application for Senior Data Analyst at Acme Robotics.",
      }),
      apps,
      owner: ME,
      interviewAt: "2026-11-20T10:00:00Z",
    });
    expect([older.action, older.reason]).toEqual(["file", "older than the interview"]);
  });

  it("never touches an offer with a rejection, and flags it", () => {
    const d = decideTransition({
      mail: mail({
        from_addr: "hr@cobalthealth.org",
        subject: "Nurse - Cobalt Health",
        body: "Thank you for applying to Cobalt Health. We have decided not to move forward with your application.",
      }),
      apps,
      owner: ME,
    });
    expect([d.action, d.job_id, d.reason]).toEqual(["flag", "c1", "an offer stands"]);
  });

  it("moves a sent application to interview, never one on file as rejected (flagged)", () => {
    const inv = {
      subject: "Interview invitation",
      body: "Thank you for applying to Bluefin Analytics. We would like to invite you to a 30-minute video interview. Please pick a time that works for you.",
    };
    expect(decideTransition({ mail: mail(inv), apps, owner: ME }).to).toBe("interview");
    const late = decideTransition({
      mail: mail({
        ...inv,
        from_addr: "hr@driftwoodlogistics.com",
        body: inv.body.replace("Bluefin Analytics", "Driftwood Logistics"),
      }),
      apps,
      owner: ME,
      rejectedAt: "2026-11-01T00:00:00Z",
    });
    expect([late.action, late.reason]).toEqual([
      "flag",
      "an interview after a rejection: for the person",
    ]);
  });

  it("moves an application at interview to offer; files a receipt without a status change", () => {
    const off = decideTransition({
      mail: mail({
        from_addr: "jobs@acmerobotics.com",
        subject: "Offer of employment - Senior Data Analyst",
        body: "On behalf of Acme Robotics, I am delighted to offer you the position of Senior Data Analyst. Your offer letter is attached.",
      }),
      apps,
      owner: ME,
    });
    expect([off.action, off.job_id, off.from, off.to]).toEqual([
      "move",
      "a1",
      "interview",
      "offer",
    ]);
    const rec = decideTransition({
      mail: mail({
        subject: "Application received",
        body: "Thank you for applying to Bluefin Analytics. We have received your application.",
      }),
      apps,
      owner: ME,
    });
    expect([rec.action, rec.to]).toEqual(["file", null]);
  });

  it("files a recruiter's first word with no application", () => {
    const d = decideTransition({
      mail: mail({
        subject: "Opportunity",
        body: "Hi Sam, I came across your profile and I'm recruiting for a Logistics Coordinator role at Bluefin Analytics. Would you be open to a chat?",
      }),
      apps,
      owner: ME,
    });
    expect([d.action, d.job_id, d.reading.cls]).toEqual(["file", null, "recruiter_inquiry"]);
  });

  it("never moves a message from one application to another", () => {
    const d = decideTransition({ mail: mail({ job_id: "a2" }), apps, owner: ME });
    expect([d.action, d.job_id]).toEqual(["flag", "a2"]);
  });

  it("keeps accounts apart: another person's message is not judged, another person's application is never a candidate", () => {
    expect(decideTransition({ mail: mail({ user_id: "u-2" }), apps, owner: ME }).reason).toBe(
      "another person's message",
    );
    const d = decideTransition({
      mail: mail({
        from_addr: "hr@evergreencu.org",
        subject: "Teller - Evergreen Credit Union",
        body: "Thank you for applying to Evergreen Credit Union. We have decided not to move forward with your application.",
      }),
      apps,
      owner: ME,
    });
    expect([d.action, d.job_id, d.isolated]).toEqual(["file", null, 1]);
  });

  it("never takes the person's own mail or the program's notices as evidence", () => {
    expect(
      decideTransition({
        mail: mail({ from_addr: "me@example.test" }),
        apps,
        owner: ME,
        own: "me@example.test",
      }).action,
    ).toBe("none");
    expect(
      decideTransition({
        mail: mail({ subject: "ApplyNow: rejected at Bluefin" }),
        apps,
        owner: ME,
      }).action,
    ).toBe("none");
  });

  it("one move per application: an offer over all, else the latest; an interview after a rejection is flagged", () => {
    const at = (iso: string, to: string, id: string) =>
      ({ message_id: id, action: "move", job_id: "b1", to, evidence: { mail_at: iso } }) as never;
    const r1 = oneMoveEach([
      at("2026-11-01T00:00:00Z", "interview", "i"),
      at("2026-11-05T00:00:00Z", "rejected", "r"),
    ]);
    expect(r1.moves.map((m) => m.message_id)).toEqual(["r"]);
    const r2 = oneMoveEach([
      at("2026-11-01T00:00:00Z", "rejected", "r"),
      at("2026-11-05T00:00:00Z", "interview", "i"),
    ]);
    expect([r2.moves.length, r2.flagged.map((m) => m.message_id)]).toEqual([0, ["i"]]);
    const r3 = oneMoveEach([
      at("2026-11-01T00:00:00Z", "offer", "o"),
      at("2026-11-05T00:00:00Z", "rejected", "r"),
    ]);
    expect(r3.moves.map((m) => m.message_id)).toEqual(["o"]);
  });

  it("reads the classes the same way as the corpus", () => {
    expect(
      classifyMessage("Verification code", "Your careers portal verification code is 123456").cls,
    ).toBe("verification_code");
    expect(targetOf("status_update")).toBeNull();
    expect(targetOf("position_closed")).toBe("rejected");
  });
});
