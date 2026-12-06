import { describe, expect, it } from "vitest";

import { censusAddresses, withNumber } from "@/lib/places";

// 6 Dec 2026: a beta tester's own address was not offered; the open map holds few house numbers in many towns.
describe("addresses beyond the open map's houses", () => {
  it("reads the Census Bureau's matches", () => {
    const answer = { result: { addressMatches: [{ matchedAddress: "1600 PENNSYLVANIA AVE NW, WASHINGTON, DC, 20500" }] } };
    expect(censusAddresses(answer)).toEqual([
      { street: "1600 Pennsylvania Ave Nw", city: "Washington", state: "DC", zip: "20500", country: "United States", label: "1600 Pennsylvania Ave Nw, Washington, DC 20500" },
    ]);
    expect(censusAddresses(null)).toEqual([]);
  });
  it("puts the typed number on a street the map knows", () => {
    const street = { street: "Main Street", city: "Trenton", state: "NJ", zip: "08608", country: "United States" as const, label: "Main Street, Trenton, NJ 08608" };
    expect(withNumber([street], "52")[0]?.label).toBe("52 Main Street, Trenton, NJ 08608");
    expect(withNumber([street], "")).toEqual([]);
  });
});
