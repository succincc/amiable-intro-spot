import { describe, expect, it } from "vitest";

import { validResumeSettings } from "./resumemode";

describe("resume settings", () => {
  it("defaults to the free mode and never to a spend", () => {
    const v = validResumeSettings({});
    expect(v.ok && v.row).toEqual({
      tailor_resumes: true,
      resume_mode: "smart",
      premium_scope: "every",
      premium_cap_usd: 0,
      premium_model: null,
      premium_price_in: 0,
      premium_price_out: 0,
    });
  });
  it("mode A is the person's own resume, the long-standing switch", () => {
    const v = validResumeSettings({ mode: "original" });
    expect(v.ok && v.row.tailor_resumes).toBe(false);
  });
  it("refuses a limit, price or model outside what the database accepts", () => {
    expect(validResumeSettings({ mode: "premium", capUsd: 501 }).ok).toBe(false);
    expect(validResumeSettings({ mode: "premium", priceIn: -1 }).ok).toBe(false);
    expect(validResumeSettings({ mode: "premium", model: "bad model;" }).ok).toBe(false);
    expect(validResumeSettings({ mode: "other" }).ok).toBe(false);
  });
  it("keeps a premium choice with its limit, scope and prices", () => {
    const v = validResumeSettings({
      mode: "premium",
      scope: "strongest",
      capUsd: 12.345,
      model: "chosen-model",
      priceIn: 1,
      priceOut: 4,
    });
    expect(v.ok && v.row).toEqual({
      tailor_resumes: true,
      resume_mode: "premium",
      premium_scope: "strongest",
      premium_cap_usd: 12.35,
      premium_model: "chosen-model",
      premium_price_in: 1,
      premium_price_out: 4,
    });
  });
});
