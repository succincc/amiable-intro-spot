import { describe, expect, it } from "vitest";
import { discoveryFieldMap, sumDiscovery, validateDiscoverySource } from "./discovery-state";
describe("discovery source rules", () => {
  it("requires https", () => { expect(() => validateDiscoverySource("http://example.org/feed", "")).toThrow(); expect(() => validateDiscoverySource("https://example.org/feed", "")).not.toThrow(); });
  it("limits labels to 120 characters", () => { expect(() => validateDiscoverySource("https://example.org/feed", "a".repeat(121))).toThrow(); expect(() => validateDiscoverySource("https://example.org/feed", "a".repeat(120))).not.toThrow(); });
  it("requires a field map object", () => { expect(() => discoveryFieldMap("[]")).toThrow(); expect(() => discoveryFieldMap("null")).toThrow(); expect(discoveryFieldMap('{"title":"name"}')).toEqual({ title: "name" }); });
  it("sums discovery counts per source and flags report mode", () => {
    const result = sumDiscovery([
      { mode: "report", by_source: { feed: { postings: 3, saved: 0, mode: "report", age_h: 4 }, board: { postings: 1, saved: 0, mode: "report" }, stopped: true }, systems: { lever: 2 }, unfamiliar: {} },
      { mode: "save", by_source: { feed: { postings: 4, saved: 2, mode: "save", age_h: 9 } }, systems: { lever: 1 }, unfamiliar: {} },
    ]);
    expect(result.sources["feed"]?.["postings"]).toBe(7);
    expect(result.sources["feed"]?.["saved"]).toBe(2);
    expect(result.modes["feed"]).toBe("save");
    expect(result.ageMedianH["feed"]).toBe(7);
    expect(result.ageMedianH["board"]).toBeNull();
    expect(result.stoppedEarly).toBe(true);
    expect(result.sources["stopped"]).toBeUndefined();
    expect(result.systems).toEqual([["lever", 3]]);
  });
});