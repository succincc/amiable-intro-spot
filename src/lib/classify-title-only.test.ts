// Assurance (agent EXE): a job title alone never places a message under an application.
//
// Found by loadtest/e2e "receipt-confirms": a receipt naming an employer nobody applied to, and one naming an
// employer only another person applied to, were each filed under this person's newest application with the same
// title, and the database confirmed it. The title scored 4 on its own, which is the threshold.
import { describe, expect, it } from "vitest";

import { matchJob } from "./classify.server";

const jobs = [
  { id: "a", company: "Northfield Supply 0", title: "Store Associate" },
  { id: "b", company: "Harbor Freight Lines", title: "Store Associate" },
  { id: "c", company: "Quillon Analytics", title: "Customer Service Representative" },
];
const mail = (company: string, title: string, from = "no-reply@ats.example.test") => ({
  from_addr: from,
  subject: `Thank you for applying to ${company}`,
  body: `We have received your application for ${title} at ${company}. Our team will review it.`,
});

describe("matchJob: the title counts only with the company", () => {
  it("a receipt naming another employer and the same title is filed under no application", () => {
    expect(matchJob(mail("Nowhere Trading Company", "Store Associate"), jobs)).toBeNull();
    expect(
      matchJob(mail("Meridian Outfitters", "Customer Service Representative"), jobs),
    ).toBeNull();
  });
  it("a rejection naming another employer and the same title moves no application", () => {
    expect(
      matchJob(
        {
          from_addr: "no-reply@ats.example.test",
          subject: "Your application",
          body: "Unfortunately we have decided to move forward with other candidates for the Store Associate position at Meridian Outfitters.",
        },
        jobs,
      ),
    ).toBeNull();
  });
  it("the employer named is still enough, and with its title it outranks another application at a like-named employer", () => {
    expect(matchJob(mail("Harbor Freight Lines", "Warehouse Lead"), jobs)).toBe("b");
    expect(matchJob(mail("Quillon Analytics", "Customer Service Representative"), jobs)).toBe("c");
    expect(matchJob(mail("Northfield Supply 0", "Store Associate"), jobs)).toBe("a");
  });
  it("the employer's own domain is still enough without a word of the body naming it", () => {
    expect(
      matchJob(
        {
          from_addr: "careers@quillon.example.test",
          subject: "Application received",
          body: "Thank you for applying.",
        },
        jobs,
      ),
    ).toBe("c");
  });
  it("free webmail still needs the company and the title", () => {
    expect(matchJob(mail("Quillon Analytics", "Analyst", "someone@gmail.com"), jobs)).toBeNull();
    expect(
      matchJob(
        mail("Quillon Analytics", "Customer Service Representative", "someone@gmail.com"),
        jobs,
      ),
    ).toBe("c");
  });
});
