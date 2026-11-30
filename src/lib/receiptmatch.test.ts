import { describe, expect, it } from "vitest";
import { matchJob } from "./classify.server";
import { joinedName, namedEmployer, placeReceipt, systemOfSender, type SentApp } from "./receiptmatch";

// Real-shaped receipts (synthetic employers): the hiring systems' own wording.
const T0 = "2026-11-20T15:00:00.000Z";
const plus = (min: number) => new Date(Date.parse(T0) + min * 60_000).toISOString();
const app = (over: Partial<SentApp> & { id: string }): SentApp => ({ company: "Acmecorp", title: "Sales Manager", ats: "greenhouse", applied_at: T0, ...over });

describe("placeReceipt", () => {
  it("places a receipt that writes the employer's name another way (the name matcher misses it)", () => {
    const sent = [app({ id: "a" }), app({ id: "b", company: "Northwind Traders", ats: "workday", applied_at: plus(-300) })];
    const mail = {
      from_addr: "no-reply@us.greenhouse-mail.io",
      subject: "Thank you for applying to Acme Corp",
      body: "Hi,\n\nThanks for applying to Acme Corp. Your application has been received and we will review it right away.\n\nBest,\nAcme Corp Recruiting",
      received_at: plus(4),
    };
    expect(matchJob(mail, sent)).toBeNull();
    expect(placeReceipt(mail, sent)).toEqual({ id: "a", how: "name_joined" });
  });

  it("places a Workday receipt by the employer's mailbox at the hiring system", () => {
    const sent = [app({ id: "w", company: "Acmecorp Holdings", ats: "workday" }), app({ id: "x", company: "Initech", ats: "workday", applied_at: plus(-2) })];
    const mail = {
      from_addr: "acmecorp@myworkday.com",
      subject: "Application Received",
      body: "Thank you for your interest. We have received your application and will be in touch.",
      received_at: plus(6),
    };
    expect(matchJob(mail, sent)).toBeNull();
    expect(placeReceipt(mail, sent)).toEqual({ id: "w", how: "sender_mailbox" });
  });

  it("places a receipt that names nobody, sent by the hiring system minutes after the one application through it", () => {
    const sent = [app({ id: "s", company: "Globex", ats: "ashby", applied_at: plus(-10) }), app({ id: "old", company: "Hooli", ats: "ashby", applied_at: plus(-600) })];
    const mail = { from_addr: "no-reply@ashbyhq.com", subject: "Thanks for applying!", body: "We've received your application and our team will review it soon.", received_at: plus(0) };
    expect(placeReceipt(mail, sent)).toEqual({ id: "s", how: "system_and_time" });
  });

  it("places one for a held, uncertain application by when its Submit was pressed", () => {
    const sent = [{ id: "u", company: "Globex", title: "Coordinator", ats: "ashby", applied_at: null, submitted_at: plus(-5) }];
    const mail = { from_addr: "no-reply@ashbyhq.com", subject: "Thanks for applying", body: "Your application was received.", received_at: plus(0) };
    expect(placeReceipt(mail, sent)?.id).toBe("u");
  });

  it("refuses where two applications were sent in that window, even through other systems", () => {
    const sent = [app({ id: "s", company: "Globex", ats: "ashby", applied_at: plus(-10) }), app({ id: "t", company: "Umbrella", ats: "greenhouse", applied_at: plus(-20) })];
    const mail = { from_addr: "no-reply@ashbyhq.com", subject: "Thanks for applying!", body: "We've received your application.", received_at: plus(0) };
    expect(placeReceipt(mail, sent)).toBeNull();
  });

  it("refuses a receipt that names another employer", () => {
    const sent = [app({ id: "s", company: "Globex", ats: "ashby", applied_at: plus(-10) })];
    const mail = { from_addr: "no-reply@ashbyhq.com", subject: "Thank you for applying to Zenith Robotics", body: "We received your application.", received_at: plus(0) };
    expect(placeReceipt(mail, sent)).toBeNull();
  });

  it("takes the job title said where an employer could be as no other employer", () => {
    const sent = [app({ id: "s", company: "Globex", title: "Account Executive", ats: "ashby", applied_at: plus(-10) })];
    const mail = { from_addr: "no-reply@ashbyhq.com", subject: "Application received", body: "Thank you for your application for Account Executive. We will be in touch.", received_at: plus(0) };
    expect(placeReceipt(mail, sent)?.id).toBe("s");
  });

  it("refuses free webmail, a job board, a late receipt and one before anything was sent", () => {
    const sent = [app({ id: "s", company: "Globex", ats: "ashby", applied_at: plus(-10) })];
    const base = { subject: "Thanks for applying!", body: "We've received your application.", received_at: plus(0) };
    expect(placeReceipt({ ...base, from_addr: "globex.hiring@gmail.com" }, sent)).toBeNull();
    expect(placeReceipt({ ...base, from_addr: "alerts@ziprecruiter.com" }, sent)).toBeNull();
    expect(placeReceipt({ ...base, from_addr: "no-reply@ashbyhq.com", received_at: plus(120) }, sent)).toBeNull();
    expect(placeReceipt({ ...base, from_addr: "no-reply@ashbyhq.com", received_at: plus(-30) }, sent)).toBeNull();
  });

  it("refuses a name that fits two employers, and gives several applications at one employer to the latest sent before it", () => {
    const two = [app({ id: "a", company: "Acmecorp" }), app({ id: "b", company: "Acmecorp Rockets", ats: "lever", applied_at: plus(-30) })];
    const mail = { from_addr: "jobs@careers-mail.example", subject: "Thank you for applying to AcmeCorp Rockets", body: "Received.", received_at: plus(5) };
    // "acmecorp" fits both; "acmecorprockets" only one: the narrower wins only where one employer is left.
    expect(placeReceipt(mail, two)).toBeNull();
    const same = [app({ id: "early", applied_at: plus(-40) }), app({ id: "late", applied_at: plus(-3) }), app({ id: "after", applied_at: plus(30) })];
    const r = { from_addr: "no-reply@us.greenhouse-mail.io", subject: "Thank you for applying to Acme Corp", body: "Received.", received_at: plus(0) };
    expect(placeReceipt(r, same)?.id).toBe("late");
  });
});

describe("receipt helpers", () => {
  it("reads the hiring system of a sender, the employer a receipt names and a joined name", () => {
    expect(systemOfSender("no-reply@us.greenhouse-mail.io")).toBe("greenhouse");
    expect(systemOfSender("acme@myworkday.com")).toBe("workday");
    expect(systemOfSender("no-reply@ashbyhq.com")).toBe("ashby");
    expect(systemOfSender("someone@acme.com")).toBeNull();
    expect(namedEmployer("Thank you for applying to the Sales Manager position at Acme Corp.")).toBe("Acme Corp.");
    expect(namedEmployer("Thank you for your interest in Globex\nWe will review")).toBe("Globex");
    expect(namedEmployer("We received your application.")).toBeNull();
    expect(joinedName("Acme Corp, Inc.")).toBe("acme");
    expect(joinedName("Acmecorp")).toBe("acmecorp");
  });
});
