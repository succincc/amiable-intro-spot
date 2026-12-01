// apx-rec (H6 fixes): the employer withdrawing the job by name is a withdrawn job; an interview, a call
// or a test cancelled "for the X role" is not (it must never move an application to rejected).
import { describe, expect, it } from "vitest";
import { classifyEmail, emailKind } from "./classify.server";
// @ts-expect-error plain JavaScript modules, no declarations
import { readClass } from "../../mailaudit.mjs";

const cls = (subject: string, body: string) => readClass({ classifyEmail, emailKind }, subject, body).cls;

describe("a withdrawn job, named by the employer", () => {
  it("is position_closed", () => {
    expect(cls("Update: Store Manager opening withdrawn", "Hello Alex, we wanted to let you know that Ridgeback Outfitters has withdrawn the Store Manager opening due to budget changes. We appreciate your application.")).toBe("position_closed");
  });
  it("an interview, a phone screen or a test cancelled for the role is never a withdrawn job or a rejection", () => {
    const msgs: Array<[string, string]> = [
      ["Phone screen", "Hi Alex, we have cancelled the phone screen for the Analyst role scheduled Tuesday; please pick a new time."],
      ["Interview update", "Hi Alex, the recruiter has cancelled the interview for the Planner role while we review our hiring needs."],
      ["Your assessment", "Hi Alex, we have cancelled the assessment for the QA Analyst position because of a platform outage. A new link will follow."],
      ["Your application", "Hi Alex, as you asked, you have withdrawn the application for the Teller position."],
    ];
    for (const [s, b] of msgs) expect([s, cls(s, b)]).not.toEqual([s, "position_closed"]);
    for (const [s, b] of msgs) expect([s, cls(s, b)]).not.toEqual([s, "rejection"]);
  });
});

describe("receipts and updates H6 found", () => {
  it("a submission received for a named position is a receipt; 'is now being reviewed' is an update", () => {
    expect(cls("Confirmation of your submission", "Hello Alex, your submission for the Front Desk Agent position has been received. Please allow two to three weeks for our recruiters to review it.")).toBe("receipt");
    expect(cls("Your application is under review", "Hi Alex, just a quick note to let you know your application for Dental Hygienist is now being reviewed by the hiring manager. We'll be in touch soon.")).toBe("status_update");
  });
});
