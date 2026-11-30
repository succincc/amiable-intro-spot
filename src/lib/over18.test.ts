import { describe, expect, it } from "vitest";
import { factClass, yearsSaid } from "./review";

const now = new Date("2026-11-30T12:00:00Z");
const cls = (p: Record<string, unknown>) => factClass("over_18", { over_18: "Yes", ...p }, [], now).cls;

describe("over_18 from the person's own total years of work (same rule as factgate.mjs)", () => {
  it("18 or more years worked: derived", () => {
    expect(cls({ years_experience: "20" })).toBe("derived");
    expect(cls({ years_experience: "18+" })).toBe("derived");
    expect(cls({ years_experience: "18 years" })).toBe("derived");
  });
  it("fewer, a range, words, blank: still the person's to confirm", () => {
    for (const v of ["17.5", "15-20", "many", "", null]) expect(cls({ years_experience: v })).toBe("unverified");
  });
  it("a date of birth under 18 wins, and says so", () => {
    expect(factClass("over_18", { over_18: "Yes", years_experience: "20", date_of_birth: "2010-01-01" }, [], now)).toEqual({ cls: "unverified", conflict: true });
  });
  it("never reaches any other fact", () => {
    for (const f of ["needs_sponsorship", "can_background_check", "willing_to_relocate"]) {
      const p = { needs_sponsorship: "No", can_background_check: "Yes", willing_to_relocate: "No", years_experience: "30" };
      expect(factClass(f, p, [], now).cls).toBe("unverified");
    }
  });
  it("reads only a plain number", () => {
    expect([yearsSaid("20"), yearsSaid(" 7 yrs"), Number.isNaN(yearsSaid("about 20")), Number.isNaN(yearsSaid("2020"))]).toEqual([20, 7, true, true]);
  });
});
