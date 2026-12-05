import { describe, expect, it } from "vitest";

import { aboutFromSummary, titleFromOpenSearch } from "@/lib/employerlookup";
import { composeResume, skillsFor, summaryFor } from "@/lib/resumebuild";
import { detailsWith, expandRole, familyOf } from "@/lib/rolelibrary";

describe("Expand this job (the owner's brother: 'arcade member, iPlay America, Freehold NJ')", () => {
  it("reads an arcade job from the title, suggests the standard title, and writes its duties with the employer", () => {
    const e = expandRole({ title: "arcade member", company: "I Play America", details: "worked in an arcade, helped members, got paid" });
    expect(e.family).toBe("amusement");
    expect(e.suggestedTitle).toBe("Arcade Attendant");
    expect(e.duties.length).toBeGreaterThanOrEqual(6);
    expect(e.duties[0]).toContain("I Play America");
    expect(e.duties.every((d) => !d.includes("{employer}"))).toBe(true);
    expect(e.skills).toContain("Cash handling");
  });

  it("knows the kind of job from the employer when the title says nothing ('team member' at McDonald's, 'associate' at Target)", () => {
    expect(familyOf({ title: "team member", company: "McDonald's" }).family.id).toBe("fastfood");
    expect(familyOf({ title: "associate", company: "Target" }).family.id).toBe("retail");
    expect(familyOf({ title: "Guest Services Associate", company: "iPlay America" }).family.id).toBe("amusement");
  });

  it("falls back to what research says the employer is, then to the person's own words, then to general duties", () => {
    expect(familyOf({ title: "member", company: "Funtown Plaza", about: "Funtown Plaza is an indoor amusement park and arcade in Ohio." }).basis).toBe("what the employer is");
    expect(familyOf({ title: "helper", company: "Smith Family", details: "I babysat two kids after school" }).family.id).toBe("childcare");
    const g = expandRole({ title: "worker", company: "Acme Widgets" });
    expect(g.family).toBe("general");
    expect(g.suggestedTitle).toBeNull();
  });

  it("does not suggest a title in place of a standard one, and drops the employer phrase where none is given", () => {
    expect(expandRole({ title: "Cashier", company: "ShopRite" }).suggestedTitle).toBeNull();
    const e = expandRole({ title: "arcade attendant", company: "" });
    expect(e.duties.some((d) => /the business|\{employer\}/.test(d))).toBe(false);
  });

  it("keeps the person's own words where a resume can use them, then the duties they kept, one to a line", () => {
    expect(detailsWith("worked in an arcade, helped members, got paid", ["Ran the prize counter."])).toBe("- Ran the prize counter");
    expect(detailsWith("Trained four new hires on the register system", ["Ran the prize counter"])).toBe("Trained four new hires on the register system\n- Ran the prize counter");
  });
});

describe("employer research (Wikipedia, free)", () => {
  it("chooses the page named as the employer and reads its first sentences", () => {
    expect(titleFromOpenSearch(["I Play America", ["IPlay America", "IPlay (company)"], [], []], "I Play America")).toBe("IPlay America");
    expect(titleFromOpenSearch(["Zzz", [], [], []], "Zzz")).toBeNull();
    expect(aboutFromSummary({ type: "standard", extract: "iPlay America is an indoor amusement park in Freehold Township, New Jersey. It opened in 2011. It has rides." })).toBe(
      "iPlay America is an indoor amusement park in Freehold Township, New Jersey. It opened in 2011.",
    );
    expect(aboutFromSummary({ type: "disambiguation", extract: "May refer to" })).toBeNull();
  });
});

describe("I don't have a resume — build one for me", () => {
  const roles = [
    { title: "Arcade Attendant", company: "iPlay America", location: "Freehold, NJ", start_date: "Jun 2024", end_date: null, details: "- Welcomed guests and sold game cards\n- Ran the prize redemption counter" },
    { title: "Crew Member", company: "McDonald's", location: "Freehold, NJ", start_date: "Jan 2024", end_date: "May 2024", details: "- Took orders at the drive-thru" },
  ];
  it("writes a plain resume from the jobs, school and skills the person entered, long enough for onboarding", () => {
    const text = composeResume({ profile: { full_name: "Sam Example", email: "sam@example.com", phone: "555-010-0100", city: "Freehold", state: "NJ" }, roles, school: "Freehold High School, Class of 2025", skills: "Spanish" });
    expect(text.startsWith("Sam Example\nFreehold, NJ | 555-010-0100 | sam@example.com")).toBe(true);
    expect(text).toContain("SUMMARY\nDependable, hard-working team member with experience as an Arcade Attendant at iPlay America and a Crew Member at McDonald's.");
    expect(text).toContain("Arcade Attendant — iPlay America, Freehold, NJ\nJun 2024 – Present\n- Welcomed guests and sold game cards");
    expect(text).toContain("EDUCATION\nFreehold High School, Class of 2025");
    expect(text).toMatch(/SKILLS\nSpanish, /);
    expect(text.length).toBeGreaterThan(200);
  });
  it("names only the person's own jobs and the skills those jobs show; nothing where nothing was entered", () => {
    expect(skillsFor(roles)[0]).toBe("Customer service");
    expect(summaryFor([], [])).toBe("Dependable, hard-working team member ready to learn and contribute.");
    expect(composeResume({ profile: {}, roles: [] })).toBe("");
  });
});
