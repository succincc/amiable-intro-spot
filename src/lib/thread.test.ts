// The conversation a reply is written in: what they sent, what the person
// sent back (kept on the message it answered), oldest first, nothing after
// the message being answered, and all of it fenced as somebody's text.
import { describe, expect, it, vi } from "vitest";

const prompts: string[] = [];
vi.mock("@/lib/gemini.server", () => ({
  callGemini: vi.fn(async (o: { prompt: string }) => {
    prompts.push(o.prompt);
    return "Thank you for the update. Tuesday still works for me, and I will bring the documents you mentioned.";
  }),
}));

import { conversation } from "./thread.server";
import { conversationBefore, draftReply } from "./classify.server";

describe("a conversation", () => {
  const rows = [
    { message_id: "m1", direction: "in", received_at: "2026-11-20T10:00:00Z", subject: "Interview", body: "Can you do Tuesday?", reply_state: "sent", reply_draft: "Tuesday works.", replied_at: "2026-11-20T11:00:00Z" },
    { message_id: "m2", direction: "in", received_at: "2026-11-21T09:00:00Z", subject: "Re: Interview", body: "Please bring ID.", reply_state: "none" },
    { message_id: "m3", direction: "in", received_at: "2026-11-22T09:00:00Z", subject: "Re: Interview", body: "Room changed.", reply_state: "none" },
  ];

  it("puts the person's sent reply back in as theirs, at the time it went, and leaves out the message answered", () => {
    const c = conversation(rows, "m3");
    expect(c.map((t) => `${t.direction}:${t.body}`)).toEqual(["in:Can you do Tuesday?", "out:Tuesday works.", "in:Please bring ID."]);
  });

  it("keeps only what came before the message answered, the latest three", () => {
    const c = conversation(rows, "m2");
    const before = conversationBefore(c, "2026-11-21T09:00:00Z");
    expect(before.map((t) => t.body)).toEqual(["Can you do Tuesday?", "Tuesday works."]);
  });

  it("reaches the model fenced, what the person wrote marked as theirs", async () => {
    prompts.length = 0;
    const out = await draftReply({
      email: { from_addr: "recruiter@employer.test", subject: "Re: Interview", body: "Room changed.", received_at: "2026-11-22T09:00:00Z" },
      category: "action_needed",
      job: { company: "Employer", title: "Analyst" },
      profile: { full_name: "Pat Example", resume_text: "Analyst." },
      apiKey: "k",
      thread: conversation(rows, "m3"),
    });
    expect(out).toMatch(/Tuesday still works/);
    const p = prompts[0] ?? "";
    expect(p).toMatch(/<<<YOU_WROTE[\s\S]*Tuesday works\.[\s\S]*YOU_WROTE>>>/);
    expect(p).toMatch(/<<<THEY_WROTE[\s\S]*Please bring ID\.[\s\S]*THEY_WROTE>>>/);
    expect(p.indexOf("Can you do Tuesday?")).toBeLessThan(p.indexOf("Please bring ID."));
  });

  it("says there is none on a first message", async () => {
    prompts.length = 0;
    await draftReply({ email: { from_addr: "recruiter@employer.test", subject: "Hello", body: "Next step?" }, category: "action_needed", job: null, profile: { full_name: "Pat Example" }, apiKey: "k" });
    expect(prompts[0]).toMatch(/\(none: this is the first message\)/);
  });
});
