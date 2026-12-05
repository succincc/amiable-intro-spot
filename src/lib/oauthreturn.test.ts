import { describe, expect, it } from "vitest";

import { DEFAULT_RETURN, returnPathFrom, safeReturnPath, withResult } from "./oauthreturn";

// The first beta tester (5 Dec 2026): Gmail connected during onboarding must come back to onboarding,
// and nothing but one of the panel's own pages may ever be a destination (no open redirect).
describe("where a Google connection returns to", () => {
  it("keeps the panel's own pages, path and query only", () => {
    expect(safeReturnPath("/onboarding?step=boards")).toBe("/onboarding?step=boards");
    expect(safeReturnPath("/settings")).toBe("/settings");
    // Home's "Before the first application" list connects Gmail and comes back to Home.
    expect(safeReturnPath("/dashboard")).toBe("/dashboard");
    expect(safeReturnPath("/onboarding?step=boards#x")).toBe("/onboarding?step=boards");
    // A result is the callback's to add, never the page's.
    expect(safeReturnPath("/onboarding?gmail=connected&detail=hi&step=ai")).toBe(
      "/onboarding?step=ai",
    );
  });
  it("refuses every other site, scheme or page", () => {
    for (const bad of [
      "",
      "onboarding",
      "//evil.example/onboarding",
      "/\\evil.example",
      "\\\\evil.example",
      "https://evil.example/onboarding",
      "javascript:alert(1)",
      "/admin",
      "/onboarding/../admin",
      "/on boarding",
      "/onboarding\n",
      `/onboarding?${"x".repeat(300)}`,
      null,
      42,
    ]) {
      expect(safeReturnPath(bad), String(bad)).toBeNull();
    }
  });
  it("reads the cookie, checked again, and adds the result", () => {
    expect(returnPathFrom("a=1; apn_greturn=%2Fonboarding%3Fstep%3Dboards")).toBe(
      "/onboarding?step=boards",
    );
    expect(returnPathFrom("apn_greturn=%2F%2Fevil.example")).toBeNull();
    expect(returnPathFrom("apn_greturn=%E0%A4%A")).toBeNull();
    expect(returnPathFrom(null)).toBeNull();
    const u = new URL(
      withResult("/onboarding?step=boards", true, "Connected a@b.test"),
      "https://x.test",
    );
    expect(u.pathname).toBe("/onboarding");
    expect(u.searchParams.get("step")).toBe("boards");
    expect(u.searchParams.get("gmail")).toBe("connected");
    expect(u.searchParams.get("detail")).toBe("Connected a@b.test");
    expect(withResult(null, false, "x").startsWith(`${DEFAULT_RETURN}?gmail=failed`)).toBe(true);
    expect(withResult("//evil.example", false, "x").startsWith("/settings?")).toBe(true);
  });
});
