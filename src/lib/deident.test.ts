import { describe, expect, it } from "vitest";

import { deidentify, leftoverPlaceholder, personalFacts, reidentify, sensitiveQuestion } from "./deident";

// The engine's copy, which the runner uses at its own model boundary.
// @ts-expect-error -- the engine's own JavaScript, read as it is
const engine = (await import("../../deident.mjs")) as {
  deidentify: (t: string, f: unknown) => { text: string };
  personalFacts: (p: unknown) => unknown;
};

const profile = { full_name: "Jane Q Doe", email: "jane.doe@example.com", phone: "(555) 123-4567", address: "12 Elm Street", zip: "02139", linkedin_url: "https://www.linkedin.com/in/janedoe", city: "Boston" };
const text =
  "From: Jane Q Doe <jane.doe@example.com>\nPhone 555-123-4567, 12 Elm Street, Boston 02139. SSN 123-45-6789. DOB: 01/02/1990.\n" +
  "Worked at Acme Corp 2019-2023. Profile https://www.linkedin.com/in/janedoe; recruiter at hr@acme.example, book at https://cal.example.com/x";

describe("de-identification at the server's model boundary", () => {
  it("keeps the person's identifiers and other contacts back; cuts SSN and date of birth", () => {
    const d = deidentify(text, personalFacts(profile));
    for (const v of ["Jane", "Doe", "jane.doe@example.com", "555-123-4567", "12 Elm Street", "02139", "linkedin.com/in/janedoe", "123-45-6789", "01/02/1990", "hr@acme.example", "cal.example.com"])
      expect(d.text).not.toContain(v);
    expect(d.text).toContain("Acme Corp");
    expect(d.text).toContain("Boston");
    expect(d.cut).toBe(2);
  });
  it("round trip: placeholders in the reply are put back locally; what was cut never comes back", () => {
    const d = deidentify(text, personalFacts(profile));
    const back = reidentify(d.text, d.map);
    expect(back).toContain("Jane Q Doe");
    expect(back).toContain("https://cal.example.com/x");
    expect(back).not.toContain("123-45-6789");
    expect(leftoverPlaceholder(back)).toBe(false);
    expect(reidentify("Book at [[LINK2]], [NAME].", d.map)).toBe("Book at https://cal.example.com/x, Jane Q Doe.");
  });
  it("gives the same text as the engine's copy", () => {
    expect(deidentify(text, personalFacts(profile)).text).toBe(engine.deidentify(text, engine.personalFacts(profile)).text);
  });
  it("names the sensitive kinds no model is asked", () => {
    expect(["Are you Hispanic or Latino?", "Do you have a criminal record?", "Social Security Number", "Why us?"].map(sensitiveQuestion)).toEqual([true, true, true, false]);
  });
});
