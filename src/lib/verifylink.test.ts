import { describe, expect, it } from "vitest";

import { employerWord, pickVerificationLink, verificationQueries } from "./gmail.server";

const now = Date.parse("2026-12-05T20:00:00Z");
const at = (minAgo: number) => new Date(now - minAgo * 60_000).toISOString();
const mail = (subject: string, body: string, minAgo = 5) => ({ subject, body, received_at: at(minAgo) });
const HOST = "axalta.wd1.myworkdayjobs.com";

describe("the emailed verification link (Tim's and Linda's Workday sign-ups, 5 Dec 2026)", () => {
  it("searches for that employer's verification mail by name first, then any recent verification subject, a few at a time", () => {
    const qs = verificationQueries(HOST);
    expect(qs[0]).toEqual({ q: "in:anywhere newer_than:2d axalta (verify OR verification OR confirm OR activate OR activation)", max: 5 });
    expect(qs[1]!.q).toMatch(/^in:anywhere newer_than:2d subject:\(verify/);
    expect(qs.every((q) => q.max <= 12)).toBe(true);
    // Never the whole mailbox's newest few.
    expect(qs.some((q) => /^in:anywhere newer_than:1h$/.test(q.q))).toBe(false);
    expect(verificationQueries(HOST, "reset")[0]!.q).toBe("in:anywhere newer_than:1d axalta (reset OR password)");
  });

  it("names the employer past a generic first part, and never puts anything but a plain word in the search", () => {
    expect(employerWord("careers.firstenergycorp.com")).toBe("firstenergycorp");
    expect(employerWord("www.jobs.example.com")).toBe("example");
    expect(employerWord("nvidia.wd5.myworkdayjobs.com")).toBe("nvidia");
    expect(employerWord('evil") OR (from:x')).not.toMatch(/[\s"():]/);
  });

  it("finds the link among a round's other mail, newest first, from a mail sent hours ago, and never a reset link for an activation", () => {
    const msgs = [
      mail("Continue to apply for the job", "We saved a draft https://careers.example.com/draft/1", 1),
      mail("Thank you for applying!", "https://wexinc.wd1.myworkdayjobs.com/en-US/careers", 2),
      mail("Verify your candidate account", "Click this link to confirm your email address\nhttps://axalta.wd1.myworkdayjobs.com/en-US/Axalta/activate/abc123?redirect=x", 180),
      mail("Reset your password", "https://axalta.wd1.myworkdayjobs.com/en-US/Axalta/passwordreset/zzz", 3),
    ];
    const cutoff = now - 24 * 60 * 60_000;
    expect(pickVerificationLink(msgs, HOST, cutoff)).toBe("https://axalta.wd1.myworkdayjobs.com/en-US/Axalta/activate/abc123?redirect=x");
    expect(pickVerificationLink(msgs, HOST, cutoff, "reset")).toBe("https://axalta.wd1.myworkdayjobs.com/en-US/Axalta/passwordreset/zzz");
    // Another employer's link is never taken; nothing older than the window either.
    expect(pickVerificationLink(msgs, "nvidia.wd5.myworkdayjobs.com", cutoff)).toBeNull();
    expect(pickVerificationLink(msgs, HOST, now - 60 * 60_000)).toBeNull();
  });
});
