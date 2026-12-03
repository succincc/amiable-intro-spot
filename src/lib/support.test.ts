// Beta "Report a Problem" (support.ts): what a report may keep.
import { describe, expect, it } from "vitest";

import { ownerNotice, ownScreenshot, reportRow, sanitizeDiag, scrubText } from "./support";

const ME = "0b5c2d1e-1111-4222-8333-444455556666";
const OTHER = "9f9f9f9f-1111-4222-8333-444455556666";
const FILE = "1a2b3c4d-5e6f-4a1b-8c2d-3e4f5a6b7c8d";

describe("a problem report keeps nothing it should not", () => {
  it("cuts keys, tokens, cookies, other people's addresses and SSN-shaped numbers out of diagnostics", () => {
    const d = sanitizeDiag(
      {
        route: "/dashboard",
        build: "2026.12.03",
        token: "abc",
        cookie: "sb=1",
        headers: { Authorization: "Bearer xyz", "user-agent": "Firefox" },
        sessionId: "s",
        gemini_key: "AIzaSyD-not-a-real-key-123456",
        errors: [
          "fetch failed for me@example.test and boss@example.test",
          "jwt eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.dozjgNryP4J3jVmNHl0w5N_XgL0n3I9PlFUP0THsR8U leaked",
          "key sk-ant-api03-abcdefghijklmnopqrstuvwxyz and gsk_abcdefghijklmnopqrstuvwxyz0123",
          "ssn 123-45-6789",
          "url https://x.test/cb?code=4/0AbCdEfGhIjKlMnOp&state=xyzxyzxyzxyz",
        ],
        deep: { a: { b: { c: { d: "too deep" } } } },
      },
      "me@example.test",
    );
    const text = JSON.stringify(d);
    expect(d["route"]).toBe("/dashboard");
    expect(d["headers"]).toEqual({ "user-agent": "Firefox" });
    for (const gone of ["abc", "sb=1", "Bearer", "AIzaSy", "eyJhbGci", "sk-ant-", "gsk_", "123-45-6789", "boss@example.test", "4/0AbCdEf", "too deep"]) expect([gone, text.includes(gone)]).toEqual([gone, false]);
    expect(text).toContain("me@example.test");
    expect(text.length).toBeLessThan(12_001);
  });
  it("keeps the diagnostics under 12 KB", () => {
    const d = sanitizeDiag({ a: "x".repeat(400), list: Array.from({ length: 20 }, () => ({ s: "y ".repeat(240) })), more: Array.from({ length: 20 }, () => "z ".repeat(240)) }, null);
    expect(JSON.stringify(d).length).toBeLessThanOrEqual(12_000);
  });
  it("takes a description of 1 to 2000 characters, with a pasted key cut out", () => {
    expect(reportRow({ description: "   " }, { userId: ME, email: null }).ok).toBe(false);
    expect(reportRow({ description: "x".repeat(2001) }, { userId: ME, email: null }).ok).toBe(false);
    const r = reportRow({ description: "Broken after I pasted sk-abcdefghijklmnopqrstuvwx1234 into settings", page: "/settings?tab=ai#x", appVersion: "v1" }, { userId: ME, email: null });
    expect(r.ok && r.row.description).toBe("Broken after I pasted [removed] into settings");
    expect(r.ok && r.row.page).toBe("/settings");
  });
  it("attaches a screenshot only from the member's own folder of the support bucket", () => {
    expect(ownScreenshot(`${ME}/${FILE}.png`, ME)).toBe(`${ME}/${FILE}.png`);
    expect(ownScreenshot(`${OTHER}/${FILE}.png`, ME)).toBeNull();
    expect(ownScreenshot(`${ME}/../${OTHER}/${FILE}.png`, ME)).toBeNull();
    expect(ownScreenshot(`${ME}/${FILE}.svg`, ME)).toBeNull();
    expect(reportRow({ description: "x", screenshotPath: `${OTHER}/${FILE}.png` }, { userId: ME, email: null }).ok).toBe(false);
  });
  it("tells the owner where a report came from, never what it says", () => {
    const n = ownerNotice({ id: FILE, page: "/dashboard", app_version: "v1", screenshot_path: null });
    expect(n.body).toContain("/dashboard");
    expect(n.body).toContain(FILE);
    expect(scrubText("plain words")).toBe("plain words");
  });
});
