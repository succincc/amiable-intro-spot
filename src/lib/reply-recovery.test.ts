// When the first model cannot answer: the second model is asked, a message
// that has already waited gets a plain draft, and one that has not waits.
// Nothing here is ever approved for sending; the plain drafts say nothing
// the person did not give.
import { beforeEach, describe, expect, it, vi } from "vitest";

const state = { first: "busy" as "ok" | "busy" | "spent" | "bad_key", second: "ok" as "ok" | "none", secondCalls: 0 };

vi.mock("@/lib/gemini.server", () => ({
  callGemini: vi.fn(async () => {
    if (state.first === "ok") return "Thank you for the note. I have seen what is needed and will complete it this week as asked.";
    const kind = state.first === "spent" ? "rate_limit" : state.first;
    const status = state.first === "busy" ? 503 : state.first === "spent" ? 429 : 400;
    throw Object.assign(new Error(`model ${kind}`), { kind, status });
  }),
}));
vi.mock("@/lib/second-model.server", () => ({
  callSecond: vi.fn(async () => {
    state.secondCalls++;
    return state.second === "ok" ? "Thank you for letting me know. I will complete the requested step and confirm once it is done." : null;
  }),
  secondRefusal: () => "HTTP 429",
}));

import { draftReply, DraftDeferred, plainReply } from "./classify.server";

const profile = { full_name: "Pat Example", phone: "555-201-7788", resume_text: "Cashier, 2021-2024." };
const job = { company: "Acme", title: "Store Associate" };
const email = { from_addr: "recruiter@acme.com", subject: "Next step", body: "Please complete the form by Friday." };
const later = () => Date.now() + 20_000;

beforeEach(() => {
  state.first = "busy";
  state.second = "ok";
  state.secondCalls = 0;
});

describe("plain replies", () => {
  it("an action request is acknowledged and its deadline asked for, with nothing invented", () => {
    const out = plainReply({ category: "action_needed", job, profile }) ?? "";
    expect(out).toMatch(/Store Associate role at Acme/);
    expect(out).toMatch(/deadline/);
    expect(out).toMatch(/Pat Example/);
    expect(out).not.toMatch(/\d{1,2}(:\d\d)?\s?(am|pm)|monday|tuesday|wednesday|thursday|friday|\$/i);
  });
  it("an offer is neither accepted nor declined, and no number is named", () => {
    const out = plainReply({ category: "offer", job, profile }) ?? "";
    expect(out).toMatch(/written details/);
    expect(out).not.toMatch(/\baccept|\bdecline|\$|salary/i);
  });
  it("a message that must be read to be answered has no plain reply", () => {
    expect(plainReply({ category: "other", job, profile })).toBeNull();
    expect(plainReply({ category: "action_needed", job, profile: { full_name: "" } })).toBeNull();
  });
});

describe("recovery when the first model cannot answer", () => {
  it("the second model is asked and its draft used", async () => {
    const out = await draftReply({ email, category: "action_needed", job, profile, apiKey: "k", secondKey: "gsk_x", deadline: later() });
    expect(state.secondCalls).toBe(1);
    expect(out).toMatch(/requested step/);
  });

  it("busy, no second model, not waited yet: it waits for a later reading (no longer marked as failed)", async () => {
    state.second = "none";
    await expect(draftReply({ email, category: "action_needed", job, profile, apiKey: "k", secondKey: "gsk_x", deadline: later() })).rejects.toBeInstanceOf(DraftDeferred);
  });

  it("spent, no second model, already waited: a plain draft", async () => {
    state.first = "spent";
    state.second = "none";
    const out = await draftReply({ email, category: "action_needed", job, profile, apiKey: "k", deadline: later(), plainIfSpent: true });
    expect(out).toBe(plainReply({ category: "action_needed", job, profile }));
  });

  it("an 'other' message that has waited still waits: it has no plain reply", async () => {
    state.first = "spent";
    await expect(draftReply({ email, category: "other", job, profile, apiKey: "k", deadline: later(), plainIfSpent: true })).rejects.toBeInstanceOf(DraftDeferred);
  });

  it("with no key at all, an action request gets its plain draft; a no-reply sender gets nothing", async () => {
    expect(await draftReply({ email, category: "action_needed", job, profile, apiKey: "" })).toBe(plainReply({ category: "action_needed", job, profile }));
    expect(await draftReply({ email: { ...email, from_addr: "no-reply@acme.com" }, category: "action_needed", job, profile, apiKey: "" })).toBeNull();
  });

  it("a receipt or a rejection is never answered, model or not", async () => {
    expect(await draftReply({ email, category: "confirmation", job, profile, apiKey: "" })).toBeNull();
    expect(await draftReply({ email, category: "rejection", job, profile, apiKey: "k", secondKey: "gsk_x" })).toBeNull();
    expect(state.secondCalls).toBe(0);
  });
});
