// The panel's copy of the label reading, held to the engine's (formintel.mjs),
// and the owner's live Questions page items of 1 Dec 2026 read as a person reads them.
import { describe, expect, it } from "vitest";
import * as F from "./formintel";
import { stopItems } from "./questionnaire";

// @ts-expect-error -- the engine's own JavaScript, read as it is
const engine = await import("../../formintel.mjs");

const LABELS = [
  "middle name middlename middlename",
  "overall result (gpa) gradeaverage gradeaverage",
  "application[process_information]",
  "acceptTermsAndAgreements",
  "enter search query q",
  "How did you hear about us? Search source",
  "Are you 21 or older?",
  "Desired hours per week",
  "Preferred weekly hours between 1 and 40",
  "Citizenship",
  "Are you currently a citizen of the European Union?",
  "Do you have your New Jersey LBA?",
  "Previous employment with CVS Health or its affiliates",
  "Are you seeking full-time employment?",
  "Will you require H-1B sponsorship?",
  "Available for 2nd shift?",
  "Are you bound by a non-compete agreement with your current employer?",
  "First Name firstName",
  "Question field0",
  "Subscribe to our newsletter",
  "Accept all cookies",
  "Search jobs",
];

describe("formintel.ts", () => {
  it("reads every label as the engine does", () => {
    for (const l of LABELS) {
      expect(F.cleanLabel(l), l).toBe(engine.cleanLabel(l));
      expect(F.notApplicationField(l), l).toBe(engine.notApplicationField(l));
      expect(F.rawIdentifier(l), l).toBe(engine.rawIdentifier(l));
      expect(F.priorPhraseQuestion(l), l).toBe(engine.priorPhraseQuestion(l));
    }
  });
  it("says the owner's items as a person reads them; a site's search bar is never one", () => {
    expect(F.personItem("middle name middlename middlename")).toBe("middle name");
    expect(F.personItem("overall result (gpa) gradeaverage gradeaverage")).toBe(
      "overall result (gpa)",
    );
    expect(F.personItem("acceptTermsAndAgreements")).toBe("accept terms and agreements");
    expect(F.personItem("application[process_information]")).toBe("process information");
    expect(F.personItem("enter search query q")).toBe("");
    expect(F.personItem("Are you seeking full-time employment?")).toBe(
      "Are you seeking full-time employment?",
    );
  });
  it("a parked posting's note: the search bar dropped, labels cleaned", () => {
    const items = stopItems(
      "Filled 4 fields, but 3 required items are still empty. Stopped before clicking: enter search query q; middle name middlename middlename; Are you 21 or older?",
    ).map((s) => s.item);
    expect(items).toEqual(["middle name", "Are you 21 or older?"]);
  });
});
