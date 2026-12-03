import { describe, expect, it } from "vitest";

import { STAGE_ORDER, STAGE_WORDS, isSentApplication, stageOf } from "./appstatus";

const j = (
  status: string,
  applied_at: string | null = null,
  confirm_state: string | null = null,
  apply_mode: string | null = null,
) => ({
  status,
  applied_at,
  confirm_state,
  apply_mode,
});
const T = "2026-12-01T10:00:00Z";

describe("Applications: only postings actually sent, in plain words", () => {
  it("never lists an attempt or a parked posting as an application", () => {
    for (const s of ["new", "review", "queued", "applying", "failed", "skipped"]) {
      expect(stageOf(j(s))).toBeNull();
      expect(stageOf(j(s, T))).toBeNull();
    }
    // Parked and never sent: not an application.
    expect(stageOf(j("needs_help"))).toBeNull();
    // Sent, then held for a question (owner-approved, 3 Dec): one application with its own words.
    expect(stageOf(j("needs_help", T))).toBe("more_info");
    // Sent statuses without applied_at were never sent.
    expect(stageOf(j("applied"))).toBeNull();
    expect(stageOf(j("rejected"))).toBeNull();
    expect(stageOf(j("interview"))).toBeNull();
  });
  it("has no 'Needs you' stage at all", () => {
    expect(Object.values(STAGE_WORDS)).not.toContain("Needs you");
    expect(STAGE_ORDER).toEqual(["awaiting", "confirmed", "more_info", "interview", "offer", "not_selected"]);
  });
  it("keeps sent-awaiting-confirmation apart from confirmed", () => {
    expect(stageOf(j("applied", T))).toBe("awaiting");
    expect(stageOf(j("applied", T, "pending"))).toBe("awaiting");
    expect(stageOf(j("applied", T, "confirmed"))).toBe("confirmed");
    expect(STAGE_WORDS.awaiting).toBe("Sent, awaiting confirmation");
  });
  it("names the employer's answer", () => {
    expect(stageOf(j("interview", T))).toBe("interview");
    expect(stageOf(j("offer", T, "confirmed"))).toBe("offer");
    expect(stageOf(j("rejected", T))).toBe("not_selected");
  });
  it("counts what Home counts: the person's own sends and ones found already there are not ApplyNow's", () => {
    expect(isSentApplication(j("applied", T, null, "by_hand"))).toBe(false);
    expect(isSentApplication(j("applied", T, null, "found_applied"))).toBe(false);
    expect(isSentApplication(j("applied", T, null, "assisted"))).toBe(true);
    expect(isSentApplication(j("applied", T, null, null))).toBe(true);
  });
});

describe("the Applications list's database filter", () => {
  it("keeps one `or` per query (two would not combine as intended)", async () => {
    const { AWAITING, narrow } = await import("./applications.server");
    const calls: Array<[string, unknown[]]> = [];
    const q: Record<string, (...a: unknown[]) => unknown> = {};
    for (const m of ["in", "not", "eq", "or"]) q[m] = (...a: unknown[]) => (calls.push([m, a]), q);
    for (const stage of [
      "all",
      "awaiting",
      "confirmed",
      "interview",
      "offer",
      "not_selected",
    ] as const) {
      calls.length = 0;
      narrow(q, stage);
      expect(calls.filter(([m]) => m === "or")).toHaveLength(1);
    }
    expect(AWAITING).toBe(
      "and(apply_mode.is.null,confirm_state.is.null),and(apply_mode.is.null,confirm_state.neq.confirmed),and(apply_mode.not.in.(by_hand,found_applied),confirm_state.is.null),and(apply_mode.not.in.(by_hand,found_applied),confirm_state.neq.confirmed)",
    );
  });
});
