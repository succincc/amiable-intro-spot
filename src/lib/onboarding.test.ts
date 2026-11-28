import { describe, expect, it } from "vitest";

import { ageFrom, essentials } from "./onboarding";

const now = new Date(Date.UTC(2026, 10, 28));

describe("onboarding: the same rules as the engine's onboarding.mjs", () => {
  it("age from a date of birth, the day before and on the birthday; unreadable or future dates", () => {
    expect([
      ageFrom("2005-11-28", now),
      ageFrom("2005-11-29", now),
      ageFrom("11/28/2005", now),
      ageFrom("2-30-2000", now),
      ageFrom("2030-01-01", now),
      ageFrom("", now),
    ]).toEqual([21, 20, 21, null, null, null]);
  });
  it("what the record settles by rule counts, a blank is a blank", () => {
    const e = essentials(
      { citizenship: "United States", date_of_birth: "2000-01-02", full_name: "A" },
      now,
    );
    expect([
      e["needs_sponsorship"],
      e["work_authorized"],
      e["over_18"],
      e["name"],
      e["phone"],
    ]).toEqual(["settled by rule", "settled by rule", "settled by rule", "on file", "blank"]);
    const none = essentials({}, now);
    expect([none["over_18"], none["needs_sponsorship"]]).toEqual(["blank", "blank"]);
  });
  it("a non-US citizenship settles nothing about sponsorship", () => {
    expect(essentials({ citizenship: "Canada" }, now)["needs_sponsorship"]).toBe("blank");
  });
});
