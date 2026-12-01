import { describe, expect, it } from "vitest";

import { rolesFrom } from "./roles";
import { suggestTitles } from "./titles.server";
import { familiesOf, heldTitles, plainRoles, rankTitles, significantWords } from "./titlerank";

// Two of the mock journey's fictional people (loadtest/e2e/candidates.mjs), as their resumes read.
const BANKER = [
  "Bram Ledgerwood",
  "Hackensack, NJ 07601 | 555-010-0103 | person3@example.test",
  "",
  "SUMMARY",
  "6 years in banking and finance.",
  "",
  "EXPERIENCE",
  "Personal Banker, Example Community Bank (Paramus, NJ), 2020 - present",
  "- Opened and serviced consumer accounts; met referral goals 10 of 12 quarters.",
  "Bank Teller, Sample Trust (Teaneck, NJ), 2018 - 2020",
  "- Balanced a cash drawer daily with no variances.",
  "",
  "EDUCATION",
  "B.S. Finance, Example College of New Jersey, 2018",
  "",
  "SKILLS",
  "Account opening, KYC/AML procedures, cash handling, Excel, customer service",
  "",
  "AVAILABILITY",
  "Full-time, weekdays; can start in three weeks",
].join("\n");
const MEDICAL = [
  "Cora Wellbrook",
  "Cherry Hill, NJ 08002 | 555-010-0104 | person4@example.test",
  "",
  "SUMMARY",
  "7 years in healthcare administration.",
  "",
  "EXPERIENCE",
  "Medical Office Administrator, Example Family Practice (Voorhees, NJ), 2019 - present",
  "- Managed scheduling for six providers and insurance verification.",
  "Patient Access Representative, Sample Regional Hospital (Camden, NJ), 2017 - 2019",
  "- Registered patients and collected copays.",
  "",
  "EDUCATION",
  "A.A.S. Health Information Technology, Example County College, 2017",
  "",
  "SKILLS",
  "EHR scheduling, insurance verification, HIPAA, medical terminology, billing basics",
  "",
  "AVAILABILITY",
  "Full-time, day shift; can start in two weeks",
].join("\n");

const rank = (resume: string, typed: string[] = []) =>
  rankTitles({
    resume,
    candidates: suggestTitles({ resume, limit: 75 }),
    held: heldTitles(rolesFrom(resume).map((r) => r.title)),
    typed,
  });

/** The readers' own title rule (wdfresh.mjs wantedTitle): half the words of one title. */
const matches = (posting: string, titles: string[]) =>
  titles.some((want) => {
    const words = want
      .toLowerCase()
      .split(/[^a-z0-9]+/)
      .filter((w) => w.length > 2);
    return (
      words.length > 0 &&
      words.filter((w) => posting.toLowerCase().includes(w)).length / words.length >= 0.5
    );
  });

describe("generated titles, ranked against the person's own", () => {
  it("their own titles come first and are always kept", () => {
    const r = rank(BANKER, ["Universal Banker"]);
    expect(r.kept.slice(0, 3)).toEqual(["Universal Banker", "Personal Banker", "Bank Teller"]);
  });

  it("another line of work is never saved: no help desk for a banker, no warehouse for a medical office administrator", () => {
    const banker = rank(BANKER);
    expect(banker.off).toContain("Help Desk Technician");
    expect([...banker.kept, ...banker.offered]).not.toContain("Help Desk Technician");
    const medical = rank(MEDICAL);
    expect(medical.off).toContain("Warehouse Supervisor");
    expect(medical.kept).toEqual(
      expect.arrayContaining(["Administrative Assistant", "Office Manager", "Records Clerk"]),
    );
  });

  it("far fewer titles are saved than were generated, and the rest of their family is offered, not dropped", () => {
    const resume = BANKER;
    const generated = suggestTitles({ resume, limit: 75 });
    const r = rank(resume);
    expect(r.kept.length).toBeLessThan(generated.length / 2);
    expect(r.kept.length + r.offered.length + r.off.length).toBe(generated.length + 2); // + the two held titles
    expect(r.offered.length).toBeGreaterThan(0);
  });

  it("the volume floor: every posting their own titles match, the kept titles match", () => {
    const postings = [
      "Personal Banker",
      "Universal Banker",
      "Bank Teller - Part Time",
      "Senior Personal Banker",
      "Medical Office Administrator",
      "Patient Access Representative II",
      "Front Office Administrator",
    ];
    for (const resume of [BANKER, MEDICAL]) {
      const own = heldTitles(rolesFrom(resume).map((r) => r.title));
      const kept = rank(resume).kept;
      for (const p of postings) if (matches(p, own)) expect(matches(p, kept)).toBe(true);
    }
  });

  it("a title that only shares a word with theirs is offered, never saved", () => {
    const r = rankTitles({
      resume: "Customer Service Representative, Example Telecom, 2022 - present",
      candidates: ["Service Desk Analyst"],
      held: ["Customer Service Representative"],
    });
    expect(r.kept).not.toContain("Service Desk Analyst");
    expect(r.offered).toContain("Service Desk Analyst");
  });

  it("with nothing of their own to rank against, every generated title is kept, as before", () => {
    const r = rankTitles({
      resume: "Skills: Excel, customer service, scheduling",
      candidates: ["Data Analyst", "Scheduling Coordinator"],
    });
    expect(r.kept).toEqual(["Data Analyst", "Scheduling Coordinator"]);
  });

  it("words and families: generic words name no work; a title may be of two families", () => {
    expect(significantWords("Senior Staff Accountant II")).toEqual(["accountant"]);
    expect(familiesOf("Medical Office Administrator")).toEqual(["healthcare", "office"]);
    expect(familiesOf("Branch Manager")).toEqual(["banking", "operations"]);
    expect(plainRoles(BANKER)).toEqual(["Personal Banker", "Bank Teller"]);
  });
});
