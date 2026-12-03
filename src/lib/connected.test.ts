// The Connected Intelligence section (connected.ts): one view of the rows the
// existing settings keep, one save by the Resumes card's rules, revoke.
import { describe, expect, it } from "vitest";

import { connectedSaveRow, connectedView, revokeColumns, type ResumeStatus } from "./connected";

const S: ResumeStatus = {
  ok: true, mode: "smart", scope: "every", capUsd: 5, model: "gpt-x", priceIn: 1, priceOut: 2, keySaved: true, anthropicKeySaved: false,
  provider: "openai", aiWorkloads: ["mail"], aiWorkloadsAvailable: true, ledger: true, spentThisMonthUsd: 1.25, callsThisMonth: 3, tokensThisMonth: 900,
};

describe("Connected Intelligence", () => {
  it("shows what is saved (never a key), the limit, the usage by workload and which allowed workload is ready", () => {
    const v = connectedView(S, { gemini: true, groq: false }, [{ workload: "mail", cost_usd: 0.5 }, { workload: null, cost_usd: 0.75 }, { workload: "mail", cost_usd: 0 }]);
    expect(v.providers.map((p) => [p.id, p.saved, p.inUse])).toEqual([["gemini", true, true], ["groq", false, false], ["openai", true, true], ["anthropic", false, false]]);
    expect(v.limit).toEqual({ monthlyUsd: 5, spentUsd: 1.25, remainingUsd: 3.75, ledgerReadable: true });
    expect(v.usage.byWorkload).toEqual({ mail: { calls: 2, usd: 0.5 }, resumes: { calls: 1, usd: 0.75 } });
    expect(v.workloads.mail).toEqual({ allowed: true, ready: true, why: "" });
    expect(v.workloads.answers.ready).toBe(false);
    expect(JSON.stringify(v)).not.toMatch(/sk-|AIza|gsk_/);
    const off = connectedView({ ...S, capUsd: 0 }, { gemini: false, groq: false }, null);
    expect(off.workloads.mail.ready).toBe(false);
    expect(off.providers.find((p) => p.id === "openai")?.inUse).toBe(false);
  });
  it("saves workloads and settings by the Resumes card's own rules, keeping what is not sent", () => {
    expect(connectedSaveRow(S, { workloads: ["answers", "mail"] })).toEqual({ ok: true, row: { ai_workloads: ["answers", "mail"] } });
    expect(connectedSaveRow(S, { workloads: ["everything"] }).ok).toBe(false);
    const r = connectedSaveRow(S, { capUsd: 10 });
    expect(r.ok && r.row).toMatchObject({ premium_cap_usd: 10, premium_model: "gpt-x", resume_mode: "smart", premium_price_in: 1 });
    expect(connectedSaveRow(S, { capUsd: 9999 }).ok).toBe(false);
    expect(connectedSaveRow(S, {}).ok).toBe(false);
  });
  it("revokes one connection, every paid one, or all", () => {
    expect(revokeColumns("groq")).toEqual(["groq_key"]);
    expect(revokeColumns("all_paid")).toEqual(["openai_key", "anthropic_key"]);
    expect(revokeColumns("all")).toEqual(["gemini_key", "groq_key", "openai_key", "anthropic_key"]);
    expect(revokeColumns("google_tokens")).toBeNull();
  });
});
