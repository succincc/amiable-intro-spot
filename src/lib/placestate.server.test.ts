import { describe, expect, it } from "vitest";
import { countOnly, statesWritten } from "./placestate.server";

describe("statesWritten: the state a location names, however it is written", () => {
  it("reads a state written with hyphens, first, beside a building, dotted, or as a region", () => {
    expect(statesWritten("US-NJ-Florham Park-100 Park Ave")).toEqual(["NJ"]);
    expect(statesWritten("NJ - Florham Park")).toEqual(["NJ"]);
    expect(statesWritten("Edison NJ Distribution Center")).toEqual(["NJ"]);
    expect(statesWritten("Princeton, N.J.")).toEqual(["NJ"]);
    expect(statesWritten("Central New Jersey")).toEqual(["NJ"]);
    expect(statesWritten("USA-New Jersey-Princeton")).toEqual(["NJ"]);
  });
  it("reads every state of a posting open in several places", () => {
    expect(statesWritten("Austin, TX; Princeton, NJ")).toEqual(["TX", "NJ"]);
  });
  it("supplies none that is not written, and takes no word for a state", () => {
    expect(statesWritten("Princeton")).toEqual([]);
    expect(statesWritten("Princeton OR Trenton")).toEqual([]);
    expect(statesWritten("Remote - US")).toEqual([]);
    expect(statesWritten("")).toEqual([]);
    expect(statesWritten("Washington, DC")).toEqual(["DC"]);
    expect(statesWritten("Charleston, West Virginia")).toEqual(["WV"]);
    expect(statesWritten("Portland, OR")).toEqual(["OR"]);
  });
  it("knows a count of places for what it is", () => {
    expect(countOnly("2 Locations")).toBe(true);
    expect(countOnly("Multiple Locations")).toBe(true);
    expect(countOnly("Princeton, NJ")).toBe(false);
  });
});
