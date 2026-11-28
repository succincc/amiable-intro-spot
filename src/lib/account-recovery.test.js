import { describe, expect, it } from "vitest";
import { resetRecently } from "../../recovery.mjs";

describe("account recovery weekly portal limit", () => {
  it("blocks another reset for seven days, then permits it", () => {
    const now = Date.parse("2026-11-28T19:57:00Z");
    const week = 7 * 24 * 60 * 60 * 1000;
    const note = "password reset requested through the portal's own email link";
    expect(resetRecently(note, new Date(now - week + 1).toISOString(), now)).toBe(true);
    expect(resetRecently(note, new Date(now - week).toISOString(), now)).toBe(false);
  });
});