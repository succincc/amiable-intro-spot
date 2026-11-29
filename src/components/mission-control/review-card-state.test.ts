import { describe, expect, it } from "vitest";

import { reviewItemDisabled } from "./review-card-state";

describe("review availability", () => {
  it("disables statements until the review is ready", () => {
    expect(reviewItemDisabled("statement", false)).toBe(true);
    expect(reviewItemDisabled("statement", true)).toBe(false);
  });
  it("disables facts until the review is ready", () => {
    expect(reviewItemDisabled("fact", false)).toBe(true);
    expect(reviewItemDisabled("fact", true)).toBe(false);
  });

  it("disables saved answers until the review is ready", () => {
    expect(reviewItemDisabled("answer", false)).toBe(true);
    expect(reviewItemDisabled("answer", true)).toBe(false);
  });

  it("keeps application-blocking questions answerable", () => {
    expect(reviewItemDisabled("question", false)).toBe(false);
    expect(reviewItemDisabled("question", true)).toBe(false);
  });
});
