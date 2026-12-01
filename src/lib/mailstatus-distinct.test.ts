// A decisive rejection is placed when it names the employer, the title and
// what tells one application from another at that employer (its employer's
// full name, its place), and is left with none when nothing does (fc/sec, R4).
import { describe, expect, it } from "vitest";

import { placeDecisive } from "@/lib/mailstatus";

const reject = (subject: string, body: string) => ({ message_id: "m1", from_addr: "jordan.recruiter@raritan-widget-works.example.test", subject, body });

describe("placing a rejection among applications with the same title", () => {
  it("the employer's full name as written on one application places it", () => {
    const apps = [
      { id: "sent", company: "Raritan Widget Works Example 2", title: "Office Manager", status: "applied", location: "Edison, NJ" },
      { id: "other", company: "Raritan Widget Works Example 4", title: "Office Manager", status: "needs_help", location: "Edison, NJ" },
    ];
    const p = placeDecisive(
      reject("Your application to Raritan Widget Works Example 2", "Thank you for your interest in the Office Manager role at Raritan Widget Works Example 2. We have decided to move forward with other candidates."),
      apps,
    );
    expect([p.id, p.basis, p.why]).toEqual(["sent", "title", "names its title and its employer's full name"]);
  });

  it("the location named places it where the names are the same", () => {
    const apps = [
      { id: "edison", company: "Raritan Widget Works", title: "Office Manager", status: "applied", location: "Edison, NJ" },
      { id: "trenton", company: "Raritan Widget Works", title: "Office Manager", status: "applied", location: "Trenton, NJ" },
    ];
    const p = placeDecisive(
      reject("Your application to Raritan Widget Works", "Thank you for applying for the Office Manager position in Trenton. We will not be moving forward."),
      apps,
    );
    expect([p.id, p.why]).toEqual(["trenton", "names its title and its location"]);
  });

  it("two identical applications the message cannot tell apart stay with none", () => {
    const apps = [
      { id: "a", company: "Raritan Widget Works", title: "Office Manager", status: "applied", location: "Edison, NJ" },
      { id: "b", company: "Raritan Widget Works", title: "Office Manager", status: "applied", location: "Edison, NJ" },
    ];
    const p = placeDecisive(
      reject("Your application to Raritan Widget Works", "Thank you for applying for the Office Manager position in Edison. We will not be moving forward."),
      apps,
    );
    expect([p.id, p.why]).toEqual([null, "names a title several applications at this employer share"]);
  });

  it("a name that only begins another's (Example 2 inside Example 23) does not tell them apart", () => {
    const apps = [
      { id: "x2", company: "Raritan Example 2", title: "Office Manager", status: "applied" },
      { id: "x23", company: "Raritan Example 23", title: "Office Manager", status: "applied" },
    ];
    const p = placeDecisive(reject("Your application to Raritan Example 23", "The Office Manager role at Raritan Example 23 has been filled. We will not be moving forward."), apps);
    expect(p.id).toBe("x23");
  });
});
