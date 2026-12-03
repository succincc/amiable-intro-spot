import { describe, expect, it } from "vitest";

import { APPLICATIONS_FILTER, STAGE_WORDS, isApplication, stageOf } from "./appstatus";

const j = (
  status: string,
  applied_at: string | null = null,
  confirm_state: string | null = null,
) => ({ status, applied_at, confirm_state });
const T = "2026-12-01T10:00:00Z";

describe("Applications: status in words", () => {
  it("never counts an attempt as an application", () => {
    for (const s of ["new", "review", "queued", "applying", "failed", "skipped"]) {
      expect(stageOf(j(s))).toBeNull();
      expect(isApplication(stageOf(j(s)))).toBe(false);
    }
    // Not selected only when something was sent.
    expect(stageOf(j("rejected"))).toBeNull();
    expect(stageOf(j("rejected", T))).toBe("not_selected");
  });
  it("keeps sent-awaiting-confirmation apart from confirmed", () => {
    expect(stageOf(j("applied", T))).toBe("awaiting");
    expect(stageOf(j("applied", T, "pending"))).toBe("awaiting");
    expect(stageOf(j("applied", T, "confirmed"))).toBe("confirmed");
    expect(STAGE_WORDS.awaiting).toBe("Sent, awaiting confirmation");
  });
  it("lists the person's open items apart, not as applications", () => {
    expect(stageOf(j("needs_help"))).toBe("needs_you");
    expect(isApplication("needs_you")).toBe(false);
    // A job sent and then flagged is still the application it was.
    expect(stageOf(j("needs_help", T))).toBe("awaiting");
  });
  it("names interviews and offers whatever else is on the row", () => {
    expect(stageOf(j("interview"))).toBe("interview");
    expect(stageOf(j("offer", T, "confirmed"))).toBe("offer");
  });
  it("reads the rows it can place", () => {
    expect(APPLICATIONS_FILTER).toContain("applied_at.not.is.null");
    expect(APPLICATIONS_FILTER).toContain("needs_help");
  });
});
