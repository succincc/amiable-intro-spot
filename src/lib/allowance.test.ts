import { describe, expect, it } from "vitest";
import { keyFor, mayUseShared } from "./allowance";

describe("the shared model allowance is spent only on people being applied for", () => {
  it("autopilot on: the shared key", () => {
    expect(mayUseShared({ autopilot: true })).toBe(true);
    expect(keyFor({ autopilot: true }, "", "shared-key")).toBe("shared-key");
  });
  it("autopilot off: no shared key", () => {
    expect(mayUseShared({ autopilot: false })).toBe(false);
    expect(keyFor({ autopilot: false }, "", "shared-key")).toBe("");
    expect(keyFor({}, null, "shared-key")).toBe("");
    expect(keyFor(null, undefined, "shared-key")).toBe("");
  });
  it("their own key is theirs, whatever the switch", () => {
    expect(keyFor({ autopilot: false }, "own-key", "shared-key")).toBe("own-key");
    expect(keyFor({ autopilot: true }, " own-key ", "shared-key")).toBe("own-key");
  });
  it("a string 'true' is not the switch on", () => {
    expect(mayUseShared({ autopilot: "true" })).toBe(false);
  });
});
