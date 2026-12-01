import { describe, expect, it } from "vitest";
import {
  availabilityComplete,
  normalizeAvailability,
  waitsOnAvailability,
} from "./workavailability";

describe("work availability", () => {
  it("keeps only the known parts, in their own order", () => {
    expect(
      normalizeAvailability({
        days: ["Friday", "mon", "xyz"],
        shifts: ["evening", "MORNING", "lunch"],
        hours: { min: 30, max: 40 },
        overtime: true,
        travel: "some",
        extra: 1,
      }),
    ).toEqual({
      days: ["mon", "fri"],
      shifts: ["morning", "evening"],
      hours: { min: 30, max: 40 },
      overtime: true,
      travel: "some",
    });
    expect(normalizeAvailability({ hours: { min: 50, max: 10 }, travel: "always" })).toEqual({});
  });
  it("needs a day and a time of day to be complete", () => {
    expect(availabilityComplete({ days: ["mon"], shifts: ["morning"] })).toBe(true);
    expect(availabilityComplete({ days: ["mon"] })).toBe(false);
    expect(availabilityComplete(null)).toBe(false);
  });
  it("reads a parked posting's note for a question about when the person can work, not a start date", () => {
    expect(
      waitsOnAvailability(
        "Filled 7 fields, but 2 required items are still empty — submitting would be rejected. Stopped before clicking: what days are you available to work? any day monday tuesday ; what times are you available to work?",
      ),
    ).toBe(true);
    expect(
      waitsOnAvailability(
        "Filled 3 fields, but 1 required item is still empty — submitting would be rejected. Stopped before clicking: when are you available to start?",
      ),
    ).toBe(false);
    expect(
      waitsOnAvailability(
        "Filled 14 fields, then the portal refused to move past this screen over: Have you previously worked for Acme?",
      ),
    ).toBe(false);
  });
});
