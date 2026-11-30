import { describe, expect, it } from "vitest";
import { menuKey, opening, reply, start, transcript } from "./caller";

const job = { title: "Sales Associate", company: "Example Office Supply", location: "Exampleton, NJ", description: "• Experience helping customers and managing inventory on the sales floor" };
const me = { full_name: "Sam Sample", resume_text: "Helped customers on a busy sales floor and kept inventory counts accurate for two years.", earliest_start: "two weeks", phone: "(732) 555-0100" };

describe("the calling assistant", () => {
  it("says it is an automated assistant calling on behalf of the owner in its first sentence, every call, whatever the job, the owner or the opening", () => {
    for (const j of [job, {}, { title: "X" }]) for (const m of [me, {}, { full_name: "A B" }]) for (const variant of [0, 1, 2]) {
      const firstSentence = opening(j, m, { variant }).split(/(?<=[.?!])\s/)[0] ?? "";
      expect(firstSentence).toMatch(/^(Hi|Hello), this is an automated assistant calling on behalf of \S/);
      expect(start(j, m, null, { variant }).lines[0]?.said).toBe(opening(j, m, { variant }));
    }
    expect(opening(job, me)).toMatch(/^Hi, this is an automated assistant calling on behalf of Sam Sample, about the application for the Sales Associate position\./);
  });
  it("never says it is the owner, and says again what it is when asked", () => {
    const c = reply(start(job, me), "Wait, is this a real person?", job, me);
    expect(c.lines.at(-1)?.said).toMatch(/I'm an automated assistant calling on behalf of Sam; I'm not Sam/);
  });
  it("holds, then makes the case to the manager from the resume", () => {
    let c = reply(start(job, me), "Sure, one moment, let me get her.", job, me);
    expect(c.lines.at(-1)?.said).toBe("Thank you, I'll hold.");
    c = reply(c, "Hi, this is the manager.", job, me);
    expect(c.stage).toBe("manager");

    // A new person after the hold: one short line says what is calling, then the case; never the whole opening again.
    const said = c.lines.at(-1)?.said ?? "";
    expect(said).toBe("Hi, I'm an automated assistant calling on behalf of Sam Sample. Thanks for your time. Sam Sample's application for the Sales Associate position at Example Office Supply is in. Sam looks like a strong fit: helped customers on a busy sales floor and kept inventory counts accurate for two years. Is there a time that works to meet?");
    expect(said).not.toContain(opening(job, me));
    // No narrator: it neither claims to be the applicant nor speaks about them.
    expect(said).not.toMatch(/\bI (applied|helped|can start)\b|\bSam (applied|asked|can|is)\b/);
  });
  it("answers facts from the profile and leaves the person's own questions to the person", () => {
    let c = reply(reply(start(job, me), "Speaking.", job, me), "When can he start?", job, me);
    expect(c.lines.at(-1)?.said).toBe("Available to start with two weeks' notice.");
    c = reply(c, "Why does he want to work here?", job, me);
    expect(c.lines.at(-1)?.said).toMatch(/deserves a proper answer in person.*interview/);
  });
  it("takes no for an answer, and a message when the manager is out", () => {
    expect(reply(start(job, me), "We're not hiring, please don't call again.", job, me)).toMatchObject({ stage: "done", outcome: "declined" });
    const out = reply(start(job, me), "She's not in today.", job, me);
    expect(out.outcome).toBe("callback");
    expect(out.lines.at(-1)?.said).toContain("(732) 555-0100");
  });
  it("agrees only to one of the owner's open times, and keeps the whole call as a record", () => {
    // Tuesday 1 December 2026, 10:30 in New York; Thursday 2 pm there is 19:00 UTC.
    const setup = { zone: "America/New_York", now: "2026-12-01T15:30:00Z", slots: [{ start: "2026-12-03T19:00:00Z", end: "2026-12-03T20:00:00Z" }] };
    const c = reply(reply(start(job, me, "Thursday at 2 pm", setup), "This is the manager.", job, me), "Have him come in Thursday at 2 pm for an interview.", job, me);
    expect(c.outcome).toBe("spoke");
    expect(c.agreed).toBe("2026-12-03T19:00:00Z");
    expect(c.lines.at(-1)?.said).toMatch(/^(?:Great, t|T)hat works\. Sam will confirm it with you directly/);
    // Another time is not agreed: the open ones are offered instead.
    const other = reply(reply(start(job, me, "Thursday at 2 pm", setup), "This is the manager.", job, me), "Can he come in Friday at 9 am for an interview?", job, me);
    expect(other.agreed).toBeNull();
    expect(other.lines.at(-1)?.said).toBe("That time isn't one Sam has open, I'm afraid. Sam is free Thursday at 2 pm. Would that work?");
    // With no open times at all, nothing is agreed.
    const none = reply(reply(start(job, me), "This is the manager.", job, me), "Have him come in Thursday at 2 pm for an interview.", job, me);
    expect(none.agreed ?? null).toBeNull();
    expect(none.outcome).not.toBe("spoke");
    const t = transcript(c, job);
    expect(t.split("\n")[0]).toBe("Example Office Supply - Sales Associate (Exampleton, NJ)");
    expect(t).toContain("THEM: Have him come in Thursday at 2 pm for an interview.");
  });
  it("gives the name on the application when asked for it", () => {
    const c = reply(reply(start(job, me), "This is the manager.", job, me), "Sure, what's the name on the application?", job, me);
    expect(c.lines.at(-1)?.said).toBe("The name on the application is Sam Sample.");
  });
  it("gets through a recorded menu to a person, and never to billing", () => {
    expect(menuKey("For English press one, para español oprima dos.")).toBe("1");
    expect(menuKey("Press 1 for billing, press 2 for print services, press 3 for customer service.")).toBe("3");
    expect(menuKey("For store hours, press 1. For the pharmacy, press 2. To speak to a store associate, press 0.")).toBe("0");
    expect(menuKey("Press 1 for billing or press 2 for print services.")).toBeNull();
    expect(menuKey("Thanks for calling, how can I help?")).toBeNull();
    expect(reply(start(job, me), "Press 1 for billing, press 2 for customer service.", job, me).lines.at(-1)?.said).toBe("[presses 2]");
  });
});
