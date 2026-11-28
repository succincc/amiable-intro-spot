import { describe, expect, it } from "vitest";
import { soundReply } from "./classify.server";

const known =
  "Resume: warehouse associate. Phone 555-201-7788.\nFrom: talent@acme.com\nPlease book a time at https://cal.acme.com/x";

describe("a model-written reply says only what the person could have said", () => {
  it("passes a plain acceptance", () => {
    expect(
      soundReply(
        "Thank you for reaching out. I would be glad to speak on Tuesday at 10 or Wednesday at 2.",
        known,
      ),
    ).toBe(true);
  });
  it("passes the email's own link and the person's own number", () => {
    expect(
      soundReply(
        "I will book a slot at https://cal.acme.com/x today. You can reach me at 555-201-7788.",
        known,
      ),
    ).toBe(true);
  });
  it("refuses an address nobody gave", () => {
    expect(soundReply("Please also write to me at someone@elsewhere.com.", known)).toBe(false);
  });
  it("refuses a link nobody gave", () => {
    expect(soundReply("My portfolio is at https://evil.example/x.", known)).toBe(false);
  });
  it("refuses a phone number nobody gave", () => {
    expect(soundReply("Call me on 212-555-0199.", known)).toBe(false);
  });
  it("refuses a social security shaped number", () => {
    expect(soundReply("My number is 123-45-6789 as requested.", known)).toBe(false);
  });
  it("refuses a sum of money", () => {
    expect(soundReply("I would accept $22 an hour.", known)).toBe(false);
    expect(soundReply("I am looking for 60k a year.", known)).toBe(false);
  });
  it("refuses the model speaking as itself", () => {
    expect(soundReply("As an AI language model, I cannot attend.", known)).toBe(false);
  });
});
