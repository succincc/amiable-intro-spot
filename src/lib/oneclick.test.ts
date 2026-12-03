import { describe, expect, it } from "vitest";

import { decide, explicitReason, parseKey, versionOf } from "./oneclick";

describe("one click on a structured answer (oneclick.ts)", () => {
  const v = versionOf(["Yes", "confirmed", "Yes", "2026-12-03T00:00:00Z"]);

  it("the same answer again is saved and unchanged: nothing to write, nothing to confirm", () => {
    expect(decide({ current: "Yes", version: v, answer: "yes", explicit: "sensitive" })).toEqual({
      act: "unchanged",
    });
    expect(
      decide({ current: "Yes", version: v, answer: "Yes", seen: "stale", explicit: null }),
    ).toEqual({ act: "unchanged" });
  });

  it("a sensitive or consent item is never written on the first click", () => {
    expect(decide({ current: null, version: v, answer: "No", explicit: "sensitive" })).toEqual({
      act: "confirm",
      reason: "sensitive",
    });
    expect(
      decide({ current: null, version: v, answer: "Yes", explicit: "consent", confirm: false }),
    ).toEqual({ act: "confirm", reason: "consent" });
    expect(
      decide({ current: null, version: v, answer: "Yes", explicit: "consent", confirm: true }),
    ).toEqual({ act: "write" });
  });

  it("compare-and-set: a stale version, or replacing the person's value without saying which was seen, writes nothing", () => {
    expect(
      decide({ current: "Yes", version: v, answer: "No", seen: "vOld", explicit: null }),
    ).toEqual({ act: "conflict" });
    expect(decide({ current: "Yes", version: v, answer: "No", explicit: null })).toEqual({
      act: "conflict",
    });
    expect(decide({ current: "Yes", version: v, answer: "No", seen: v, explicit: null })).toEqual({
      act: "write",
    });
    expect(decide({ current: null, version: v, answer: "No", explicit: null })).toEqual({
      act: "write",
    });
    // A sensitive item confirmed against a stale version is still refused.
    expect(
      decide({
        current: "Yes",
        version: v,
        answer: "No",
        seen: "vOld",
        explicit: "sensitive",
        confirm: true,
      }),
    ).toEqual({ act: "conflict" });
  });

  it("the version is stable for the same state and changes with the value or the time", () => {
    expect(versionOf(["Yes", "confirmed", "Yes", "2026-12-03T00:00:00Z"])).toBe(v);
    expect(versionOf(["No", "confirmed", "No", "2026-12-03T00:00:00Z"])).not.toBe(v);
    expect(versionOf(["Yes", "confirmed", "Yes", "2026-12-03T00:00:01Z"])).not.toBe(v);
    expect(v).toMatch(/^v[0-9a-z]{2,14}$/);
  });

  it("keeps the explicit confirmation for every legal answer and consent, and only for those", () => {
    for (const f of [
      "work_authorized",
      "needs_sponsorship",
      "citizenship",
      "date_of_birth",
      "over_18",
      "veteran_status",
      "can_background_check",
    ])
      expect(explicitReason({ profileField: f, question: "x" })).toBe("sensitive");
    for (const s of [
      "statement:terminated",
      "statement:restrictive_agreement",
      "statement:debarment",
      "statement:resume_complete",
    ])
      expect(explicitReason({ key: s, question: "x" })).toBe("sensitive");
    for (const q of [
      "Are you legally authorized to work in the United States?",
      "Have you ever been employed by Example Corp?",
      "Do you have a relative who works here?",
      "Have you ever been convicted of a felony?",
      "Are you a protected veteran?",
    ])
      expect(explicitReason({ question: q })).toBe("sensitive");
    for (const q of [
      "I consent to the processing of my personal data",
      "I acknowledge that the information provided is true",
      "Do you agree to a background check?",
      "I certify that my answers are complete",
      "Electronic signature",
    ])
      expect(explicitReason({ question: q })).toBe("consent");
    for (const q of [
      "How many years of Python experience do you have?",
      "Are you willing to relocate?",
      "Highest education level",
      "Desired yearly salary (US dollars)",
    ])
      expect(explicitReason({ question: q })).toBeNull();
    expect(explicitReason({ question: "Anything", sensitive: true })).toBe("sensitive");
  });

  it("reads the three confirmed-information keys and passes every other key as a waiting item", () => {
    expect(parseKey("fact:education_level")).toEqual({ kind: "fact", field: "education_level" });
    expect(parseKey("fact:Robert'); drop")).toBeNull();
    expect(parseKey("statement:terminated")).toEqual({
      kind: "statement",
      statement: "terminated",
    });
    expect(parseKey("answer:years of python")).toEqual({ kind: "answer", qKey: "years of python" });
    expect(parseKey("q:how many years")).toEqual({ kind: "waiting", key: "q:how many years" });
    expect(parseKey("")).toBeNull();
  });
});
