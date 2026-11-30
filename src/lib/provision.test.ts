import { describe, expect, it } from "vitest";

import { buildReport, capacity, fairShare, poolPerDay, stateFromCheck } from "./provision";

describe("the shared free-model pool", () => {
  it("adds only the providers whose shared keys are set; more keys under one account add nothing", () => {
    expect(poolPerDay({ gemini: true, groq: true })).toBe(1500);
    expect(poolPerDay({})).toBe(0);
  });
  it("gives each active person an equal share, keeping 10% for the panel", () => {
    expect(fairShare(1500, 1)).toBe(1350);
    expect(fairShare(1500, 30)).toBe(45);
    expect(fairShare(0, 30)).toBe(0);
  });
  it("reads a no-cost check: 401/403 revoked, 429 quota, 5xx or none an outage", () => {
    expect([200, 401, 403, 429, 503].map((s) => stateFromCheck(s))).toEqual(["valid", "revoked", "revoked", "quota-exhausted", "outage"]);
    expect(stateFromCheck("timeout")).toBe("outage");
    expect(stateFromCheck(null)).toBe("not set");
  });
  it("says what degrades to deterministic processing as people are added", () => {
    const at = [1, 5, 10, 20, 30].map((n) => capacity(1500, n));
    expect(at.map((c) => c.sharePerPerson)).toEqual([1350, 270, 135, 67, 45]);
    expect(at.map((c) => c.modelApplicationsPerPerson)).toEqual([81, 16, 8, 4, 2]);
    expect(at[4]!.deterministic).toMatch(/almost all deterministic/);
  });
  it("reports states and counts only, never a key, at $0", () => {
    const r = buildReport({ gemini: "valid", groq: "revoked" }, 12, 3);
    expect(r.poolPerDay).toBe(500);
    expect(r.sharePerPerson).toBe(37);
    expect(r.estimatedCostUsd).toBe(0);
    expect(r.providers.find((p) => p.name === "openrouter")?.state).toBe("not set");
    expect(JSON.stringify(r)).not.toMatch(/AIza|gsk_|sk-or-/);
  });
});
