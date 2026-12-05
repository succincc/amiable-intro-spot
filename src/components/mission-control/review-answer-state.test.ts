import { describe, expect, it } from "vitest";
import {
  formatAvailabilitySummary,
  groupRemaining,
  handlingResolveItems,
  handlingStatusLabel,
  isStandingConsent,
  needsAttentionResolveItems,
  relativeAnswer,
  relativeDraft,
  reviewLayer,
} from "./review-answer-state";
import type { ResolveItem } from "@/lib/resolveall.server";

describe("relatives answer", () => {
  it("saves no employers and None as none", () => expect(relativeAnswer("", "none")).toEqual({ text: "none" }));
  it("saves no employers and Not sure as unsure", () => expect(relativeAnswer("", "unsure")).toEqual({ text: "unsure" }));
  it("trims and joins employers with None", () => expect(relativeAnswer(" A \n B\n\n C ", "none")).toEqual({ text: "none other: A; B; C" }));
  it("trims and joins employers with Not sure", () => expect(relativeAnswer(" A\nB \n C", "unsure")).toEqual({ text: "unsure other: A; B; C" }));
  it("refuses over 400 characters", () => { expect(relativeAnswer("A".repeat(388), "none").text).toHaveLength(400); expect(relativeAnswer("A".repeat(389), "none").error).toBeTruthy(); });
  it("requires a deliberate choice", () => expect(relativeAnswer("A", null).text).toBeUndefined());
  it("reads existing answers without assuming a choice for legacy lists", () => { expect(relativeDraft("unsure other: A; B")).toEqual({ choice: "unsure", employers: "A\nB" }); expect(relativeDraft("A; B").choice).toBeNull(); });
});
describe("remaining question layers", () => {
  const item = (ask: string, layer: string): ResolveItem => ({ ask, layer: layer as ResolveItem["layer"], kind: "text", label: ask, options: [], postings: 2, freesAlone: 1, freesInOrder: 1, freedSoFar: 1, cut: false });
  it("groups in the required order and counts unknown layers as yours", () => {
    const groups = groupRemaining([item("a", "external"), item("b", "new"), item("c", "recognition"), item("d", "researchable"), item("e", "form execution"), item("f", "yours")]);
    expect(groups.map((group) => [group.layer, group.items.length])).toEqual([["yours", 2], ["researchable", 1], ["recognition", 1], ["form execution", 1], ["external", 1]]);
  });
  it("only yours qualifies for release counts", () => expect(["external", "recognition", "researchable", "form execution", "yours", "unknown"].filter((layer) => reviewLayer(layer) === "yours")).toEqual(["yours", "unknown"]));
});
describe("questions page three-section partitioning", () => {
  const item = (ask: string, layer: string, answeredSincePass?: boolean): ResolveItem => ({
    ask,
    layer: layer as ResolveItem["layer"],
    kind: "text",
    label: ask,
    options: [],
    postings: 2,
    freesAlone: 1,
    freesInOrder: 1,
    freedSoFar: 1,
    cut: false,
    ...(answeredSincePass !== undefined ? { answeredSincePass } : {}),
  });
  it("puts only unanswered yours items in Needs your attention and the rest in ApplyNow is handling", () => {
    const list = [
      item("a", "yours"),
      item("b", "yours", true),
      item("c", "researchable"),
      item("d", "recognition"),
      item("e", "form execution"),
      item("f", "external"),
    ];
    expect(needsAttentionResolveItems(list).map((i) => i.ask)).toEqual(["a"]);
    expect(handlingResolveItems(list).map((i) => i.ask)).toEqual(["b", "c", "d", "e", "f"]);
  });
  it("maps handling status labels accurately", () => {
    expect(handlingStatusLabel(item("a", "yours", true))).toBe("Applying your answer");
    expect(handlingStatusLabel(item("b", "recognition", true))).toBe("Applying your answer");
    expect(handlingStatusLabel(item("c", "researchable"))).toBe("Researching");
    expect(handlingStatusLabel(item("d", "recognition"))).toBe("Reading the form again");
    expect(handlingStatusLabel(item("e", "form execution"))).toBe("Fixing the form step");
    expect(handlingStatusLabel(item("f", "external"))).toBe("Waiting on the employer's site");
  });
  it("treats ack standing items as consents needing explicit confirm", () => {
    expect(isStandingConsent("ai_screening", "ack")).toBe(true);
    expect(isStandingConsent("future_roles", "ack")).toBe(true);
    expect(isStandingConsent("accuracy_attestation", "ack")).toBe(true);
    expect(isStandingConsent("drug_screen", "yesno")).toBe(false);
  });
  it("formats availability summary compactly", () => {
    expect(formatAvailabilitySummary({ days: ["mon", "tue"], shifts: ["morning"], hours: { min: 20, max: 40 }, travel: "some" }))
      .toBe("Mon, Tue · morning · 20–40 hrs/wk · travel: some");
    expect(formatAvailabilitySummary({ days: ["mon"], shifts: ["morning"], times: { earliest: "07:30", latest: "20:00" } }))
      .toBe("Mon · morning · 7:30 AM to 8:00 PM");
  });
});