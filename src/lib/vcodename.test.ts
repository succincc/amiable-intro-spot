import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

import { employerNames } from "./gmail.server";

// A beta tester's inbox (6 Dec 2026): four Oracle employers' "Confirm your identity" codes at once, named only by the
// sender ("Marriott Careers", "Caesars Careers"). The employer is tied to its code by its whole name or its first
// distinctive word; a generic first word ("American", "United") never stands for the employer alone.
describe("the emailed code's employer, by name", () => {
  it("the whole name, and the first word where it names the employer alone", () => {
    expect(employerNames("marriott international")).toEqual(["marriott international", "marriott"]);
    expect(employerNames("caesars entertainment")).toEqual(["caesars entertainment", "caesars"]);
    expect(employerNames("adt")).toEqual(["adt"]);
    expect(employerNames("ul solutions")).toEqual(["ul solutions"]);
    expect(employerNames("american express")).toEqual(["american express"]);
    expect(employerNames("united airlines")).toEqual(["united airlines"]);
    expect(employerNames("")).toEqual([]);
  });

  it("the applier: one Oracle first step at a time for the mailbox, a code in one box per character, a longer wait", () => {
    const src = readFileSync(new URL("../../apply.mjs", import.meta.url), "utf8");
    expect(src).toMatch(/withHostLock\("oracle:mailbox", \(\) => oracleStart\(page, profile, job\)\)/);
    expect(src).toMatch(/const typedIn = await typeCode\(page, first, String\(code\)\);/);
    expect(src).toMatch(/waitForVerificationCode\(host, job\.company, 15, 10_000, askedAt\)/);
    expect(src).toMatch(/async function typeCode\(page, first, code\)/);
  });
});
