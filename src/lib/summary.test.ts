import { describe, expect, it } from "vitest";
import { composeSummary, whyStuck } from "./summary";

describe("the daily summary", () => {
  const day = composeSummary({
    sent: [
      { company: "Acme Parts", title: "Store Manager", ats: "workday" },
      { company: "Garden State Foods", title: "Assistant Manager", ats: "workday" },
      { company: "Shore Medical", title: "Office Lead", ats: "greenhouse" },
    ],
    replies: [
      { from_addr: "recruiting@acme.com", subject: "Interview availability", category: "interview", reply_state: "sent" },
      { from_addr: "no-reply@other.com", subject: "Your application", category: "rejection" },
      { from_addr: "jobs@third.com", subject: "We received it", category: "confirmation" },
    ],
    stuck: [
      { company: "Lowe's", help_reason: "Filled 30 fields… what are the last 4 digits of your social security number" },
      { company: "Capital Health", help_reason: "This portal's sign-in rendered no fields at all: registration did not complete" },
      { company: "State Street", help_reason: "registration did not complete — the password screen is still showing" },
    ],
    ready: 24,
    review: 21,
    followUps: 0,
    questions: 4,
  });

  it("puts the counts in the subject", () => {
    expect(day.subject).toBe("ApplyNow: 3 sent, 1 to read, 3 stuck");
  });

  it("names what was sent and where", () => {
    expect(day.body).toContain("SENT: 3  (workday 2, greenhouse 1)");
    expect(day.body).toContain("Acme Parts - Store Manager");
  });

  it("shows the replies worth reading and only counts the rest", () => {
    expect(day.body).toContain("REPLIES: 1 to read, 1 turned down");
    expect(day.body).toContain("[interview] recruiting@acme.com - Interview availability (replied)");
    expect(day.body).toContain("QUESTIONS: 4 that employers asked");
    expect(day.body).not.toContain("We received it");
  });

  it("groups what is stuck by a reason a person can act on", () => {
    expect(day.body).toContain("2 - could not get past the portal's sign-in: Capital Health, State Street");
    expect(day.body).toContain("1 - asks for SSN digits or a birth date, which are never filled in: Lowe's");
    expect(day.body).toContain("WAITING: 24 ready to apply, 21 held for review.");
  });

  it("says so plainly on a day when nothing went out", () => {
    const quiet = composeSummary({ sent: [], replies: [], stuck: [], ready: 0, review: 0, followUps: 0 });
    expect(quiet.subject).toBe("ApplyNow: 0 sent, 0 to read, 0 stuck");
    expect(quiet.body).toContain("Nothing went out.");
  });

  it("an application the person made themselves is said as theirs, never counted as sent", () => {
    const mixed = composeSummary({
      sent: [
        { company: "Acme Parts", title: "Store Manager", ats: "workday" },
        { company: "Board Co", title: "Cashier", ats: null, apply_mode: "by_hand" },
        { company: "Shore Medical", title: "Office Lead", ats: "greenhouse", apply_mode: "by_hand" },
        { company: "Old Portal", title: "Clerk", ats: "oracle", apply_mode: "found_applied" },
      ],
      replies: [],
      stuck: [],
      ready: 0,
      review: 0,
      followUps: 0,
      month: { sent: 40, interviews: 2, offers: 0, rejected: 5, byYou: 3 },
    });
    expect(mixed.subject).toBe("ApplyNow: 1 sent, 0 to read, 0 stuck");
    expect(mixed.body).toContain("SENT: 1  (workday 1)");
    expect(mixed.body).toContain("APPLIED BY YOU: 2");
    expect(mixed.body).toContain("ALREADY WITH THE EMPLOYER: 1");
    // The person's own are listed under their own heading only.
    const sentBlock = mixed.body.slice(mixed.body.indexOf("SENT: 1"), mixed.body.indexOf("APPLIED BY YOU"));
    expect(sentBlock).toContain("Acme Parts");
    expect(sentBlock).not.toMatch(/Board Co|Shore Medical|Old Portal/);
    expect(mixed.body).toContain("LAST 30 DAYS: 40 sent.");
    expect(mixed.body).toContain("(3 more applied by you, not counted here.)");
    // Only the person's own, nothing sent by ApplyNow: the day still says nothing went out.
    const own = composeSummary({ sent: [{ company: "Board Co", title: "Cashier", apply_mode: "by_hand" }], replies: [], stuck: [], ready: 0, review: 0, followUps: 0 });
    expect(own.subject).toBe("ApplyNow: 0 sent, 0 to read, 0 stuck");
    expect(own.body).toContain("Nothing went out.");
    expect(own.body).toContain("APPLIED BY YOU: 1");
  });

  it("keeps a long reason short", () => {
    expect(whyStuck("x".repeat(300)).length).toBeLessThanOrEqual(70);
    expect(whyStuck(null)).toBe("no reason recorded");
  });
});

import { draftReply, plainInterviewReply, replyPolicy } from "./classify.server";

describe("a reply to an interview request with no model", () => {
  const profile = { full_name: "Pat Example", phone: "555-0100", availability: "weekdays between 9am and 5pm Eastern, with a day's notice." };
  const job = { company: "Acme Parts", title: "Store Manager" };

  it("says yes, when, and how to reach me", () => {
    const r = plainInterviewReply({ job, profile });
    expect(r).toContain("about the Store Manager role at Acme Parts");
    expect(r).toContain("I am available weekdays between 9am and 5pm Eastern, with a day's notice. If one of those times suits you");
    expect(r).toContain("reach me directly at 555-0100");
    expect(r.trim().endsWith("Pat Example\n555-0100")).toBe(true);
    expect(r).not.toMatch(/\[[A-Za-z]/);
  });

  it("does not invent times when none are on file", () => {
    const r = plainInterviewReply({ job, profile: { full_name: "Pat Example" } });
    expect(r).toContain("My schedule is flexible");
    expect(r).not.toContain("I am available");
  });

  it("is what an interview request gets when there is no model key", async () => {
    const email = { from_addr: "recruiter@acme.com", subject: "Interview", body: "Can we talk this week?" };
    expect(await draftReply({ email, category: "interview", job, profile, apiKey: "" })).toContain("I would be glad to speak with you");
    // An offer still waits for a person: a plain draft only (never approved
    // from here: replyPolicy "draft"), neither accepting nor declining.
    // A rejection and a no-reply address get nothing.
    const offer = await draftReply({ email, category: "offer", job, profile, apiKey: "" });
    expect(offer).toContain("written details");
    expect(offer).not.toMatch(/\baccept|\bdecline|\$/i);
    expect(replyPolicy("offer")).toBe("draft");
    expect(await draftReply({ email, category: "rejection", job, profile, apiKey: "" })).toBeNull();
    expect(await draftReply({ email: { ...email, from_addr: "no-reply@acme.com" }, category: "interview", job, profile, apiKey: "" })).toBeNull();
  });
});

describe("the summary's week ahead and month behind", () => {
  const base = { sent: [], replies: [], stuck: [], ready: 0, review: 0, followUps: 0 };
  it("opens with the interviews booked for the week", () => {
    const s = composeSummary({ ...base, coming: [{ when: "Tuesday, December 1 at 10:00 AM EST", what: "Store Manager at Example Co" }] });
    expect(s.body.split("\n").slice(0, 2)).toEqual(["COMING UP: 1 interview this week", "  Tuesday, December 1 at 10:00 AM EST - Store Manager at Example Co"]);
  });
  it("says how the month has been answered, once there is enough to say", () => {
    expect(composeSummary({ ...base, month: { sent: 400, interviews: 6, offers: 1, rejected: 40 } }).body).toContain("LAST 30 DAYS: 400 sent. 6 asked to interview (1.5%), 1 offer, 40 turned down, 353 no word yet.");
    expect(composeSummary({ ...base, month: { sent: 4, interviews: 0, offers: 0, rejected: 0 } }).body).not.toContain("LAST 30 DAYS");
    expect(composeSummary(base).body.startsWith("The last 24 hours.")).toBe(true);
  });
});
