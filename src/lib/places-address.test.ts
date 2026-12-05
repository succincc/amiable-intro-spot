import { describe, expect, it } from "vitest";
import { addressesFrom, placeFromZip, stateCode } from "./places";

describe("address search", () => {
  it("reads U.S. street addresses from the open map's answer, the state as its code", () => {
    const answer = {
      features: [
        { properties: { countrycode: "US", housenumber: "52", street: "Langeveld Drive", city: "Freehold", state: "New Jersey", postcode: "07728" } },
        { properties: { countrycode: "US", housenumber: "52", street: "Langeveld Drive", city: "Freehold", state: "New Jersey", postcode: "07728" } },
        { properties: { countrycode: "CA", housenumber: "1", street: "Main St", city: "Toronto", state: "Ontario" } },
        { properties: { countrycode: "US", street: "Main Street", town: "Manalapan", state: "New Jersey" } },
        { properties: { countrycode: "US", housenumber: "9", city: "Nowhere", state: "New Jersey" } },
      ],
    };
    expect(addressesFrom(answer)).toEqual([
      { street: "52 Langeveld Drive", city: "Freehold", state: "NJ", zip: "07728", country: "United States", label: "52 Langeveld Drive, Freehold, NJ 07728" },
      { street: "Main Street", city: "Manalapan", state: "NJ", zip: "", country: "United States", label: "Main Street, Manalapan, NJ" },
    ]);
    expect(addressesFrom(null)).toEqual([]);
  });
  it("keeps a state as its two-letter code", () => {
    expect(["nj", "NJ", "N.J.", "New Jersey", "new jersey", "Ontario", ""].map(stateCode)).toEqual(["NJ", "NJ", "NJ", "NJ", "NJ", "Ontario", ""]);
  });
  it("reads a postal code's town and state", () => {
    expect(placeFromZip({ places: [{ "place name": "Freehold", "state abbreviation": "NJ" }] })).toEqual({ city: "Freehold", state: "NJ" });
    expect(placeFromZip({ places: [] })).toBeNull();
    expect(placeFromZip(null)).toBeNull();
  });
});
