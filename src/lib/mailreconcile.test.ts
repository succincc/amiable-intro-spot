import { describe, expect, it } from "vitest";
import * as classify from "./classify.server";
import * as status from "./mailstatus";
import * as transition from "./mailtransition";
// @ts-expect-error plain JavaScript modules, no declarations
import { planReconcile, reconcileLines } from "../../mailreconcile.mjs";
// @ts-expect-error plain JavaScript modules, no declarations
import { planRejections } from "../../rejectaudit.mjs";

const lib = { ...classify, ...status, ...transition };
const ME = "u-1";
type Row = Record<string, string | null>;

function world() {
  const jobs: Row[] = [
    {
      id: "b1",
      user_id: ME,
      company: "Bluefin Analytics",
      title: "Logistics Coordinator",
      status: "applied",
    },
    { id: "c1", user_id: ME, company: "Cobalt Health", title: "Nurse", status: "interview" },
    { id: "d1", user_id: ME, company: "Driftwood Logistics", title: "Planner", status: "rejected" },
    {
      id: "e1",
      user_id: ME,
      company: "Evergreen Credit Union",
      title: "Teller",
      status: "applied",
    },
    {
      id: "g1",
      user_id: ME,
      company: "Granite Mutual",
      title: "Claims Adjuster",
      status: "applied",
    },
    { id: "g2", user_id: ME, company: "Granite Mutual", title: "Underwriter", status: "applied" },
    {
      id: "h1",
      user_id: ME,
      company: "Harborline Shipping",
      title: "Dispatcher",
      status: "interview",
    },
  ];
  const mail: Row[] = [
    // An interview read as "other" by an older reader, no application.
    {
      message_id: "m-int",
      category: "other",
      job_id: null,
      from_addr: "talent@bluefinanalytics.com",
      received_at: "2026-11-20T10:00:00Z",
      subject: "Interview invitation - Logistics Coordinator",
      body: "Thank you for applying to Bluefin Analytics. We would like to invite you to a 30-minute video interview. Please pick a time that works for you.",
    },
    // An offer filed as a receipt under the interview.
    {
      message_id: "m-c-int",
      category: "interview",
      job_id: "c1",
      from_addr: "hr@cobalthealth.org",
      received_at: "2026-11-10T10:00:00Z",
      subject: "Interview - Nurse",
      body: "We would like to invite you to an interview for the Nurse position at Cobalt Health on Tuesday at 10am. Please confirm.",
    },
    {
      message_id: "m-off",
      category: "confirmation",
      job_id: "c1",
      from_addr: "hr@cobalthealth.org",
      received_at: "2026-11-25T10:00:00Z",
      subject: "Offer of employment - Nurse",
      body: "On behalf of Cobalt Health, I am delighted to offer you the position of Nurse. Your offer letter is attached.",
    },
    // An interview for an application on file as rejected: flagged.
    {
      message_id: "m-d",
      category: "other",
      job_id: null,
      from_addr: "hr@driftwoodlogistics.com",
      received_at: "2026-11-28T10:00:00Z",
      subject: "Interview - Planner",
      body: "Thank you for applying to Driftwood Logistics. We would like to invite you to a phone interview for the Planner role. What does your availability look like?",
    },
    // A missed rejection.
    {
      message_id: "m-rej",
      category: "confirmation",
      job_id: "e1",
      from_addr: "hr@evergreencu.org",
      received_at: "2026-11-22T10:00:00Z",
      subject: "Your application to Evergreen Credit Union",
      body: "Thank you for applying to Evergreen Credit Union. After careful consideration we have decided to move forward with other candidates.",
    },
    // Several applications at one employer, none named: flagged.
    {
      message_id: "m-g",
      category: "other",
      job_id: null,
      from_addr: "jobs@granitemutual.com",
      received_at: "2026-11-23T10:00:00Z",
      subject: "Your application to Granite Mutual",
      body: "Thank you for applying to Granite Mutual. We have decided not to move forward with your application.",
    },
    // An interview on file that is a receipt: counted, never walked back.
    {
      message_id: "m-h",
      category: "interview",
      job_id: "h1",
      from_addr: "jobs@harborline.com",
      received_at: "2026-11-21T10:00:00Z",
      subject: "Application received",
      body: "Thank you for applying to Harborline Shipping. We have received your application for Dispatcher and will be in touch if your background is a match.",
    },
  ];
  const events: Row[] = [
    { job_id: "c1", kind: "interview", at: "2026-11-10T10:00:00Z" },
    { job_id: "d1", kind: "rejected", at: "2026-11-15T10:00:00Z" },
    { job_id: "h1", kind: "interview", at: "2026-11-21T10:00:00Z" },
  ];
  return { jobs, mail, events };
}

describe("mailreconcile: every class read again, one move an application, evidence with each", () => {
  it("plans the missed interview, offer and rejection; flags what the evidence does not settle; never walks an interview back", () => {
    const w = world();
    const plan = planReconcile({ ...w, own: "me@example.test", owner: ME, lib, planRejections });
    const moves = plan.moves
      .map((m: { job_id: string; from: string; to: string }) => `${m.job_id}:${m.from}->${m.to}`)
      .sort();
    expect(moves).toEqual(["b1:applied->interview", "c1:interview->offer", "e1:applied->rejected"]);
    expect(
      plan.refiles.map((r: { evidence: { by: string; basis: string | null } }) => [
        r.evidence.by,
        Boolean(r.evidence.basis),
      ]),
    ).toEqual([
      ["mailreconcile", true],
      ["mailreconcile", true],
    ]);
    expect(plan.flags["an interview after a rejection: for the person"]).toBe(1);
    expect(
      plan.flags["several applications at this employer, the message names none"],
    ).toBeGreaterThanOrEqual(1);
    expect(plan.walkBack).toEqual({ "interview on file, now receipt": 1 });
    const text = reconcileLines(plan).join("\n");
    expect(text).not.toMatch(/Bluefin|Cobalt|Evergreen|Granite|Harborline|example\.test/);
  });

  it("changes nothing the second time (the writes applied as the database functions make them)", () => {
    const w = world();
    const plan = planReconcile({ ...w, own: "me@example.test", owner: ME, lib, planRejections });
    // What mail_refile and mail_reconcile do: file the message, move the status, record the event.
    for (const m of plan.moves as Array<{
      message_id: string;
      job_id: string;
      to: string;
      evidence: { mail_at: string };
    }>) {
      const row = w.mail.find((x) => x["message_id"] === m.message_id)!;
      row["category"] = m.to === "rejected" ? "rejection" : m.to;
      row["kind"] =
        m.to === "rejected" ? "rejection" : m.to === "offer" ? "offer" : "interview_invitation";
      row["job_id"] = m.job_id;
      w.jobs.find((j) => j["id"] === m.job_id)!["status"] = m.to;
      w.events.push({ job_id: m.job_id, kind: m.to, at: "2026-12-01T00:00:00Z" });
    }
    // mail_reconcile files a rejection naming no single application under none.
    for (const d of plan.rejectWrites as Array<{
      message_id: string;
      target: string | null;
      kind: string;
    }>) {
      if (d.target) continue;
      const row = w.mail.find((x) => x["message_id"] === d.message_id)!;
      row["category"] = "rejection";
      row["kind"] = d.kind;
    }
    const again = planReconcile({ ...w, own: "me@example.test", owner: ME, lib, planRejections });
    expect([again.moves.length, again.refiles.length, again.rejectWrites.length]).toEqual([
      0, 0, 0,
    ]);
  });
});
