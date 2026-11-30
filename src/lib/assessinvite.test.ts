import { describe, expect, it } from "vitest";

import { classifyEmail, emailKind } from "./classify.server";

// An assessment invitation in an employer's own words ("Next step: online
// assessment", "please complete our online skills assessment") was filed as
// an interview with no time, so a recruiter inquiry: no assessment recorded,
// its deadline never watched. Found by the mock-candidate journey
// (loadtest/e2e/mock.mjs) on generated employer mail.
describe("assessment invitations in the employer's own words", () => {
  const s = "Next step: online assessment for Personal Banker";
  const b =
    "Hello,\n\nAs the next step for the Personal Banker position, please complete our online skills assessment within 5 days: https://assess.example.test/a/2\n\nThis assessment is untimed.\n\nRegards,\nTalent Team";
  it("is an assessment, not an interview", () => {
    const c = classifyEmail(s, b);
    expect(c.category).toBe("action_needed");
    expect(emailKind(c.category, s, b)).toBe("assessment");
  });
  it("a next step that is an interview stays an interview", () => {
    const c = classifyEmail(
      "Next steps for your application",
      "We would like to schedule a phone screen. Are you available Tuesday at 10am?",
    );
    expect(c.category).toBe("interview");
  });
  it("a promotion asking to take our survey is not made an assessment by this", () => {
    const c = classifyEmail("Tell us how we did", "Take our customer survey and win a gift card.");
    expect(c.category).not.toBe("action_needed");
  });
});

describe("an employer's written permission for AI in its own words", () => {
  it('"expressly permits the use of AI assistance" is permission; a negated one is not', async () => {
    const { aiPermission } = await import("./assessagent");
    const yes = aiPermission(
      "The Bank expressly permits the use of AI assistance for this assessment, and you may authorize an assistant to complete it on your behalf.",
    );
    expect(yes.stance).toBe("permitted");
    expect(
      aiPermission("The Bank does not permit the use of AI tools for this assessment.").stance,
    ).toBe("prohibited");
    expect(aiPermission("Please complete the assessment within 5 days.").stance).toBe("not stated");
  });
});
