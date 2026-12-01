import { describe, expect, it } from "vitest";
import { unsealAllowed } from "./sealscope.server";

describe("unsealing needs its own key", () => {
  it("is refused when no unseal key is configured, or it is short, or nothing is presented", () => {
    expect(unsealAllowed("anything-at-all-here", undefined)).toBe(false);
    expect(unsealAllowed("anything-at-all-here", "")).toBe(false);
    expect(unsealAllowed("short", "short")).toBe(false);
    expect(unsealAllowed(null, "a-long-enough-unseal-key")).toBe(false);
  });
  it("is allowed only with the exact configured key", () => {
    expect(unsealAllowed("a-long-enough-unseal-key", "a-long-enough-unseal-key")).toBe(true);
    expect(unsealAllowed("a-long-enough-unseal-kez", "a-long-enough-unseal-key")).toBe(false);
  });
});
