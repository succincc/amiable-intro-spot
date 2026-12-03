// The panel's router guard (airouter.ts), held equal to the engine's
// (airouter.mjs) on one shared case list: the masked production wordings of
// 2 Dec, the prior-employment examples of loadtest/answer-path.json and
// loadtest/airouter-guard-cases.json. And the gate every panel model call
// passes (callGemini, callSecond), at each call site.
import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import * as R from "./airouter";

// @ts-expect-error -- the engine's own JavaScript, read as it is
const engine = await import("../../airouter.mjs");

type Case = { q: string; company: string };
const shared = JSON.parse(readFileSync(new URL("../../loadtest/airouter-guard-cases.json", import.meta.url), "utf8")) as {
  guard: Case[];
  facts: Array<{ text: string; source: string }>;
};
const production: Case[] = readFileSync(new URL("../../loadtest/heldout/production/wordings-2026-12-02.txt", import.meta.url), "utf8")
  .split("\n")
  .filter((l) => l.startsWith("backlog wording ["))
  .map((l) => ({ q: l.replace(/^backlog wording \[[^\]]*\] on \d+: /, ""), company: "" }));
const prior: Case[] = (
  JSON.parse(readFileSync(new URL("../../loadtest/answer-path.json", import.meta.url), "utf8")) as { prior: Case[]; relatives: Case[] }
).prior.map((e) => ({ q: e.q, company: e.company }));
const ALL = [...production, ...prior, ...shared.guard];

describe("the panel's router guard is the engine's", () => {
  it("names the same guarded kind for every case on the shared list", () => {
    expect(production.length).toBeGreaterThan(100);
    let guarded = 0;
    for (const c of ALL) {
      const mine = R.guardOf(c.q, c.company);
      expect([c.q, c.company, mine]).toEqual([c.q, c.company, engine.guardOf(c.q, c.company)]);
      if (mine) guarded++;
    }
    // The list exercises both sides of the guard.
    expect(guarded).toBeGreaterThan(50);
    expect(ALL.length - guarded).toBeGreaterThan(10);
  });
  it("the same workloads, key shapes, new-facts check, cost estimate and external rule", () => {
    expect(JSON.parse(JSON.stringify(R.WORKLOADS))).toEqual(JSON.parse(JSON.stringify(engine.WORKLOADS)));
    expect(R.TIER).toEqual(engine.TIER);
    for (const p of ["openai", "anthropic"] as const) expect(R.MEMBER_PROVIDERS[p].keyShape.source).toBe(engine.MEMBER_PROVIDERS[p].keyShape.source);
    for (const f of shared.facts) expect([f, R.noNewFacts(f.text, f.source)]).toEqual([f, engine.noNewFacts(f.text, f.source)]);
    const est = { inputChars: 12345, maxOutputTokens: 800, priceIn: 3, priceOut: 15 };
    expect(R.estimateCost(est)).toBe(engine.estimateCost(est));
    for (const workload of [...Object.keys(R.WORKLOADS), "nope"])
      for (const c of shared.guard.slice(0, 12)) expect(R.externalAllowed({ workload, question: c.q, company: c.company })).toEqual(engine.externalAllowed({ workload, question: c.q, company: c.company }));
  });
});

describe("the panel gate", () => {
  it("lets a free request through and refuses a guarded question or a workload the free models may not do", () => {
    R.resetPanelRouterCounts();
    expect(() => R.panelGate({ workload: "ranking" })).not.toThrow();
    expect(() => R.panelGate({ workload: "mail", questions: ["Are you available Tuesday at 3pm?"] })).not.toThrow();
    expect(() => R.panelGate({ workload: "mail", questions: ["Do you require visa sponsorship now or in the future?"] })).toThrow(R.GuardedRequest);
    expect(() => R.panelGate({ workload: "answer", questions: ["Have you ever worked for Acme Parts?"], company: "Acme Parts" })).toThrow(/guarded: prior/);
    expect(() => R.panelGate({ workload: "diagnose" })).toThrow(/may not use/);
    expect(() => R.panelGate({ workload: "ranking", tier: 3 })).toThrow(/may not use/);
    expect(R.panelRouterCounts()).toEqual({ "ranking:tier2": 1, "mail:tier2": 1, "mail:guarded": 1, "answer:guarded": 1, "diagnose:refused-workload": 1, "ranking:refused-workload": 1 });
  });
  it("finds the questions a message asks", () => {
    expect(R.questionsIn("Hi Sam. Thanks for applying! Are you authorized to work in the US? Also, when are you free?")).toEqual([
      "Are you authorized to work in the US?",
      "Also, when are you free?",
    ]);
    expect(R.guardedAmong(R.questionsIn("Are you authorized to work in the US? When are you free?"))).toEqual(["workauth"]);
  });
  it("a member's own paid key only with consent, a key, a model, prices, a readable ledger and room under the limit", () => {
    const base = { workload: "mail", aiWorkloads: ["mail"], keySaved: true, model: "gpt-x", capUsd: 5, priceIn: 1, priceOut: 2, spentUsd: 0, inputChars: 4000, maxOutputTokens: 500 };
    expect(R.memberTierAllowed(base).ok).toBe(true);
    expect(R.memberTierAllowed({ ...base, aiWorkloads: [] }).why).toMatch(/did not allow/);
    expect(R.memberTierAllowed({ ...base, aiWorkloads: ["answers"] }).ok).toBe(false);
    expect(R.memberTierAllowed({ ...base, keySaved: false }).ok).toBe(false);
    expect(R.memberTierAllowed({ ...base, capUsd: 0 }).ok).toBe(false);
    expect(R.memberTierAllowed({ ...base, spentUsd: null }).why).toMatch(/ledger/);
    expect(R.memberTierAllowed({ ...base, spentUsd: 4.9999 }).why).toMatch(/limit/);
    expect(R.memberTierAllowed({ ...base, workload: "ranking", aiWorkloads: ["mail"] }).ok).toBe(false);
    expect(R.memberTierAllowed({ ...base, question: "Are you authorized to work in the US?" }).why).toMatch(/guarded/);
  });
});

describe("every panel model call passes the gate", () => {
  it("each call site names its workload, and no other file calls a model", () => {
    for (const s of R.PANEL_CALL_SITES) {
      const src = readFileSync(s.file, "utf8");
      const calls = src.match(/\b(callGemini|callSecond)\(\{/g) ?? [];
      const named = src.match(new RegExp(`\\b(callGemini|callSecond)\\(\\{\\s*(?:\\/\\/[^\\n]*\\n\\s*)*workload: "${s.workload}"`, "g")) ?? [];
      expect([s.file, calls.length > 0, named.length]).toEqual([s.file, true, calls.length]);
    }
    const sites = new Set<string>(R.PANEL_CALL_SITES.map((s) => s.file));
    for (const dir of ["src/lib", "src/routes/api"]) {
      const walk = (d: string): string[] => readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(`${d}/${e.name}`) : [`${d}/${e.name}`]));
      for (const f of walk(dir).filter((f) => /\.tsx?$/.test(f) && !/\.test\.ts$|gemini\.server\.ts$|second-model\.server\.ts$/.test(f))) {
        const src = readFileSync(f, "utf8");
        // A generation request (not a model listing, which spends nothing) is made only through the gated clients.
        const direct = /:generateContent|\/chat\/completions|\/v1\/messages\b|\/v1\/responses\b/.test(src);
        expect([f, direct]).toEqual([f, false]);
        if (/\b(callGemini|callSecond)\(\{/.test(src)) expect([f, sites.has(f)]).toEqual([f, true]);
      }
    }
  });
});
