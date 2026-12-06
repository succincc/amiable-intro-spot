import { describe, expect, it } from "vitest";
import { phoneProblem } from "./phone";

describe("phoneProblem (a number a U.S. employer's form takes)", () => {
  it("passes a dialable U.S. number in any common writing", () => {
    for (const n of ["(732) 555-1234", "732-555-1234", "7325551234", "+1 732 555 1234", "1-732-555-1234", "732.555.1234", "", null])
      expect(phoneProblem(n)).toBeNull();
  });
  it("names what is wrong with one no U.S. form takes", () => {
    expect(phoneProblem("123-456-7890")).toMatch(/area code/);
    expect(phoneProblem("732-155-1234")).toMatch(/3 digits after the area code/);
    expect(phoneProblem("911-555-1234")).toMatch(/911/);
    expect(phoneProblem("732-555-0123")).toMatch(/555-01xx/);
    expect(phoneProblem("555-1234")).toMatch(/10-digit/);
  });
  it("leaves another country's number alone", () => {
    expect(phoneProblem("+44 20 7946 0958")).toBeNull();
  });
});
