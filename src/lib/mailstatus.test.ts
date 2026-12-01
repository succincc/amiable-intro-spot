import { describe, expect, it } from "vitest";
import { coreTitle, placeDecisive, ruling } from "./mailstatus";
import * as classify from "./classify.server";
import * as status from "./mailstatus";
// @ts-expect-error plain JavaScript modules, no declarations
import { planRejections } from "../../rejectaudit.mjs";
// @ts-expect-error plain JavaScript modules, no declarations
import { classOf } from "../../mailaudit.mjs";

const apps = [
  {
    id: "a1",
    company: "Acme Robotics",
    title: "Senior Data Analyst (Remote)",
    status: "interview",
    url: "https://acme.wd1.myworkdayjobs.com/x/job/Senior-Data-Analyst_R48812",
    applied_at: "2026-11-01T10:00:00Z",
  },
  {
    id: "a2",
    company: "Acme Robotics, Inc.",
    title: "Backend Engineer",
    status: "applied",
    applied_at: "2026-11-05T10:00:00Z",
  },
  {
    id: "b1",
    company: "Bluefin Analytics",
    title: "Logistics Coordinator",
    status: "applied",
    applied_at: "2026-11-03T10:00:00Z",
  },
  {
    id: "c1",
    company: "Cobalt Health",
    title: "Nurse",
    status: "offer",
    applied_at: "2026-11-03T10:00:00Z",
  },
];
const mail = (body: string, extra: Record<string, unknown> = {}) => ({
  message_id: "m",
  from_addr: "careers@acmerobotics.com",
  subject: "Your application",
  body,
  received_at: "2026-11-20T10:00:00Z",
  ...extra,
});

describe("which application a rejection is about", () => {
  it("the conversation's own application first", () => {
    expect(
      placeDecisive(mail("We have decided to pursue other candidates."), apps, ["a1"]),
    ).toMatchObject({ id: "a1", basis: "thread" });
  });
  it("its requisition number", () => {
    expect(
      placeDecisive(
        mail("Regarding requisition R48812 at Acme Robotics: we will not be moving forward."),
        apps,
      ),
    ).toMatchObject({ id: "a1", basis: "requisition" });
  });
  it("its title, as the employer writes it", () => {
    expect(coreTitle("Senior Data Analyst (Remote) - Austin, TX")).toBe("senior data analyst");
    expect(
      placeDecisive(
        mail(
          "Thank you for applying for Senior Data Analyst at Acme Robotics. Unfortunately we have filled the role.",
        ),
        apps,
      ),
    ).toMatchObject({ id: "a1", basis: "title" });
  });
  it("the only application at the employer", () => {
    expect(
      placeDecisive(
        mail("Thank you for applying to Bluefin Analytics. We regret to inform you...", {
          from_addr: "jobs@bluefinanalytics.com",
        }),
        apps,
      ),
    ).toMatchObject({ id: "b1", basis: "only" });
  });
  it("several at the employer and none named: none", () => {
    expect(
      placeDecisive(
        mail("Thank you for applying to Acme Robotics. We will not be moving forward."),
        apps,
      ),
    ).toMatchObject({ id: null, candidates: 2 });
  });
  it("a conversation holding another employer's application is not believed", () => {
    expect(
      placeDecisive(
        mail("Thank you for applying to Acme Robotics. We will not be moving forward."),
        apps,
        ["b1"],
      ).id,
    ).toBeNull();
  });
});

describe("the status precedence", () => {
  it("never an offer", () => {
    expect(ruling({ status: "offer" }, "2026-11-20T10:00:00Z")).toEqual({
      to: null,
      held: "an offer stands",
    });
  });
  it("an application that was sent is closed", () => {
    expect(ruling({ status: "applied" }, "2026-11-20T10:00:00Z")).toMatchObject({
      to: "rejected",
      afterInterview: false,
    });
    expect(ruling({ status: "needs_help" }, "2026-11-20T10:00:00Z")).toMatchObject({
      to: "rejected",
    });
  });
  it("an interview: only by a newer rejection", () => {
    const history = [
      { message_id: "i", category: "interview", received_at: "2026-11-10T10:00:00Z" },
    ];
    expect(ruling({ status: "interview" }, "2026-11-20T10:00:00Z", history)).toMatchObject({
      to: "rejected",
      afterInterview: true,
    });
    expect(ruling({ status: "interview" }, "2026-11-05T10:00:00Z", history)).toEqual({
      to: null,
      held: "older than the interview",
    });
    expect(
      ruling({ status: "interview" }, "2026-11-20T10:00:00Z", history, "2026-11-21T00:00:00Z"),
    ).toEqual({ to: null, held: "older than the interview" });
  });
  it("an interview only by a strongly worded rejection", () => {
    const history = [
      { message_id: "i", category: "interview", received_at: "2026-11-10T10:00:00Z" },
    ];
    expect(
      ruling({ status: "interview" }, "2026-11-20T10:00:00Z", history, null, null, false),
    ).toEqual({
      to: null,
      held: "a softer wording against an interview: left for the person",
    });
    expect(ruling({ status: "applied" }, "2026-11-20T10:00:00Z", [], null, null, false).to).toBe(
      "rejected",
    );
  });
  it("leaves alone what was never sent, and what is already rejected", () => {
    expect(ruling({ status: "queued" }, "2026-11-20T10:00:00Z").to).toBeNull();
    expect(ruling({ status: "rejected" }, "2026-11-20T10:00:00Z").to).toBeNull();
  });
});

describe("the reconciler's plan (rejectaudit.mjs)", () => {
  const lib = { ...classify, ...status };
  const jobs = apps.map((a) => ({ ...a }));
  const rows = [
    {
      message_id: "i1",
      thread_id: "t1",
      job_id: "a1",
      category: "interview",
      from_addr: "careers@acmerobotics.com",
      subject: "Interview",
      body: "We would like to schedule an interview. Are you available Tuesday?",
      received_at: "2026-11-10T10:00:00Z",
    },
    {
      message_id: "r1",
      thread_id: "t1",
      job_id: null,
      category: "other",
      from_addr: "careers@acmerobotics.com",
      subject: "Re: Interview",
      body: "Thank you for interviewing. Unfortunately we have decided to go with another candidate.",
      received_at: "2026-11-20T10:00:00Z",
    },
    {
      message_id: "r2",
      thread_id: "t2",
      job_id: null,
      category: "confirmation",
      from_addr: "careers@acmerobotics.com",
      subject: "Your application",
      body: "Thank you for applying to Acme Robotics. We will not be moving forward.",
      received_at: "2026-11-21T10:00:00Z",
    },
    {
      message_id: "r3",
      thread_id: "t3",
      job_id: "c1",
      category: "other",
      from_addr: "hr@cobalthealth.com",
      subject: "Update",
      body: "Thank you for applying to Cobalt Health. You were not selected.",
      received_at: "2026-11-22T10:00:00Z",
    },
    {
      message_id: "c0",
      thread_id: "t4",
      job_id: "b1",
      category: "rejection",
      from_addr: "jobs@bluefinanalytics.com",
      subject: "Received",
      body: "Thank you for applying to Bluefin Analytics. If we decide not to move forward, we will let you know.",
      received_at: "2026-11-22T10:00:00Z",
    },
  ];
  const plan = planRejections({
    jobs,
    mail: rows,
    events: [],
    own: "me@example.com",
    lib,
    classOf,
  });

  it("a rejection after interview, in the interview's own conversation, closes it", () => {
    expect(
      plan.transitions.map((d: { message_id: string; ruling: { from: string } }) => [
        d.message_id,
        d.ruling.from,
      ]),
    ).toEqual([["r1", "interview"]]);
  });
  it("one that names no application among several is filed as a rejection under none, moving nothing", () => {
    expect(plan.decisions.find((d: { message_id: string }) => d.message_id === "r2")).toMatchObject(
      { target: null, write: true, ruling: null },
    );
  });
  it("an offer is never moved", () => {
    expect(
      plan.decisions.find((d: { message_id: string }) => d.message_id === "r3").ruling,
    ).toEqual({ to: null, held: "an offer stands" });
  });
  it("a receipt once filed as a rejection is not a rejection now", () => {
    expect(plan.decisions.some((d: { message_id: string }) => d.message_id === "c0")).toBe(false);
    expect(plan.reads.find((r: { message_id: string }) => r.message_id === "c0")).toMatchObject({
      stored: "rejection",
      now: "receipt",
    });
  });
  it("run on its own result, it plans nothing more", () => {
    const after = rows.map((m) => {
      const d = plan.decisions.find((x: { message_id: string }) => x.message_id === m.message_id);
      return d && d.write ? { ...m, category: "rejection", kind: d.kind, job_id: d.target } : m;
    });
    const jobsAfter = jobs.map((j) =>
      plan.transitions.some((d: { target: string }) => d.target === j.id)
        ? { ...j, status: "rejected" }
        : j,
    );
    const again = planRejections({
      jobs: jobsAfter,
      mail: after,
      events: [],
      own: "me@example.com",
      lib,
      classOf,
    });
    expect(again.transitions).toEqual([]);
    expect(again.decisions.filter((d: { write: boolean }) => d.write)).toEqual([]);
  });
});
