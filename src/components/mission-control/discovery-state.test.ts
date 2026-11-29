import { describe, expect, it } from "vitest";
import { discoveryFieldMap, sumDiscovery, validateDiscoverySource } from "./discovery-state";
describe("discovery source rules", () => {
  it("requires https", () => { expect(() => validateDiscoverySource("http://example.org/feed", "")).toThrow(); expect(() => validateDiscoverySource("https://example.org/feed", "")).not.toThrow(); });
  it("limits labels to 120 characters", () => { expect(() => validateDiscoverySource("https://example.org/feed", "a".repeat(121))).toThrow(); expect(() => validateDiscoverySource("https://example.org/feed", "a".repeat(120))).not.toThrow(); });
  it("requires a field map object", () => { expect(() => discoveryFieldMap("[]")).toThrow(); expect(() => discoveryFieldMap("null")).toThrow(); expect(discoveryFieldMap('{"title":"name"}')).toEqual({ title: "name" }); });
  it("sums discovery counts per source and flags report mode", () => {
    const result = sumDiscovery([{ mode: "report", by_source: { feed: { listed: 3, saved: 0 } }, systems: { lever: 2 }, unfamiliar: {} }, { mode: "save", by_source: { feed: { listed: 4, saved: 2 } }, systems: { lever: 1 }, unfamiliar: {} }]);
    expect(result.sources["feed"]?.["listed"]).toBe(7); expect(result.sources["feed"]?.["saved"]).toBe(2); expect(result.systems).toEqual([["lever", 3]]); expect(result.reportOnly).toBe(true);
  });
});