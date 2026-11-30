// Mail ingest (moments.ts aiPolicy) and the assessment lane (assessagent.ts
// aiPermission) read an invitation's AI wording the same way (30 Nov 2026):
// an employer's plain written permission is heard at ingest, and any sentence
// naming AI with a negation is a prohibition first.
import { describe, expect, it } from "vitest";

import { aiPermission } from "./assessagent";
import { aiPolicy } from "./moments";

const cases: Array<[string, "permitted" | "prohibited" | "not stated"]> = [
  [
    "The employer expressly permits the use of AI assistance and delegated completion in writing.",
    "permitted",
  ],
  ["AI tools are permitted for this exercise.", "permitted"],
  ["You may use AI tools such as ChatGPT.", "permitted"],
  ["You may not use AI tools.", "prohibited"],
  ["Use of ChatGPT is not permitted.", "prohibited"],
  ["AI tools are permitted, but not during the timed section.", "prohibited"],
  ["Please complete the assessment within 3 days.", "not stated"],
];

describe("AI wording in an assessment invitation", () => {
  for (const [text, want] of cases) {
    it(`${want}: ${text.slice(0, 50)}`, () => {
      expect(aiPolicy(text).stance).toBe(want);
      expect(aiPermission(text).stance).toBe(want);
    });
  }
});
