import { describe, expect, it } from "vitest";
import { confirmedFact } from "./provenance";

// assurance (owner's live test, 2 Dec): the work-authorization buttons must show the person's own saved answer, and
// never a former default the person did not give (workAuthState reads confirmedFact for both columns).
describe("work authorization state shown on the buttons", () => {
  it("shows a confirmed answer, and nothing for an unconfirmed former default", () => {
    const profile = { work_authorized: "Yes", needs_sponsorship: "No" };
    expect(confirmedFact("work_authorized", profile, [], [])).toBeNull();
    expect(confirmedFact("needs_sponsorship", profile, [], [])).toBeNull();
    const marks = [
      { item: "fact:work_authorized", state: "confirmed", value: "Yes" },
      { item: "fact:needs_sponsorship", state: "confirmed", value: "No" },
    ];
    expect(confirmedFact("work_authorized", profile, marks, [])).toBe("Yes");
    expect(confirmedFact("needs_sponsorship", profile, marks, [])).toBe("No");
  });
});
