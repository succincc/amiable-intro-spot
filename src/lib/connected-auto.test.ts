import { describe, expect, it } from "vitest";
import { autoPaidSettings, PAID_DEFAULTS, DEFAULT_MONTHLY_USD, connectedSaveRow } from "./connected";

const none = { model: null, inPerMillion: 0, outPerMillion: 0, monthlyUsd: 0 };

describe("a paid key works the moment it is saved (no model or prices to type)", () => {
  it("fills the provider's model, prices and a monthly limit where the member chose nothing", () => {
    expect(autoPaidSettings("anthropic", none)).toEqual({ ...PAID_DEFAULTS.anthropic, capUsd: DEFAULT_MONTHLY_USD });
    expect(autoPaidSettings("openai", none)).toEqual({ ...PAID_DEFAULTS.openai, capUsd: DEFAULT_MONTHLY_USD });
  });
  it("keeps what the member chose, and changes nothing for a free provider", () => {
    const mine = { model: "claude-sonnet-5-5", inPerMillion: 2, outPerMillion: 10, monthlyUsd: 20 };
    expect(autoPaidSettings("anthropic", mine)).toBeNull();
    expect(autoPaidSettings("gemini", none)).toBeNull();
    expect(autoPaidSettings("openai", mine)).toEqual({ ...PAID_DEFAULTS.openai });
  });
  it("is a save the settings rules accept", () => {
    const cur = { mode: "smart", scope: "all", capUsd: 0, model: null, priceIn: 0, priceOut: 0 } as never;
    const r = connectedSaveRow(cur, autoPaidSettings("anthropic", none)!);
    expect(r.ok).toBe(true);
  });
});
