import { describe, expect, it } from "vitest";
import {
  buildPublished,
  chosenFields,
  introAllowed,
  publicView,
  searchKeywords,
  slugFrom,
  talentCommunityOk,
} from "./visibility";

// Made-up person only.
const facts = {
  full_name: "Robin Example",
  email: "robin@example.test",
  phone: "555-010-0000",
  city: "Springfield",
  state: "NJ",
  target_role: "Warehouse Lead",
  years_experience: 6,
  education_level: "High school",
  willing_to_relocate: false,
  linkedin_url: "https://www.linkedin.com/in/robin-example",
  github_url: "https://evil.example.test/robin",
  work_authorized: true,
  needs_sponsorship: false,
  citizenship: "United States",
  date_of_birth: "1990-01-01",
  gender: "x",
  race_ethnicity: "x",
  salary_expectation: "60000",
  address: "1 Main St",
};
const all = Object.fromEntries(
  [
    "display_name",
    "headline",
    "roles",
    "location",
    "years_experience",
    "relocation",
    "linkedin_url",
    "github_url",
    "email",
    "phone",
    "work_authorized",
    "citizenship",
  ].map((k) => [k, true]),
);

describe("inbound recruiter visibility: opt-in, chosen fields, verified facts only", () => {
  it("shows only the chosen fields from the person's own facts, never a sensitive one, contact only with the opt-in", () => {
    const p = buildPublished(
      facts,
      ["Warehouse Lead", "warehouse lead", "Shift Supervisor"],
      all,
      false,
    );
    expect(p).toEqual({
      display_name: "Robin",
      headline: "Warehouse Lead",
      roles: ["Warehouse Lead", "warehouse lead", "Shift Supervisor"],
      location: "Springfield, NJ",
      years_experience: 6,
      relocation: false,
      linkedin_url: "https://www.linkedin.com/in/robin-example",
    });
    expect(Object.keys(buildPublished(facts, [], all, true))).toEqual(
      expect.arrayContaining(["email", "phone"]),
    );
    expect(buildPublished(facts, [], {}, true)).toEqual({});
    expect(chosenFields({ headline: true, citizenship: true, gender: "yes" })).toEqual({
      headline: true,
    });
  });
  it("words recruiter search from the person's own titles, de-duplicated", () => {
    expect(
      searchKeywords({ headline: "Warehouse Lead", roles: ["warehouse lead", "Shift Supervisor"] }),
    ).toEqual(["Warehouse Lead", "Shift Supervisor"]);
  });
  it("answers the public page only for an enabled, unrevoked page with the panel's switch on, and only its chosen fields", () => {
    const row = {
      enabled: true,
      public_page: true,
      revoked_at: null,
      fields: { headline: true, email: true },
      contact_opt_in: false,
      published: { headline: "Warehouse Lead", email: "robin@example.test", citizenship: "x" },
    };
    expect(publicView(row, true)).toEqual({ headline: "Warehouse Lead" });
    expect(publicView({ ...row, contact_opt_in: true }, true)).toEqual({
      headline: "Warehouse Lead",
      email: "robin@example.test",
    });
    expect(publicView(row, false)).toBeNull();
    expect(publicView({ ...row, revoked_at: "2026-12-01T00:00:00Z" }, true)).toBeNull();
    expect(publicView({ ...row, enabled: false }, true)).toBeNull();
    expect(publicView({ ...row, public_page: false }, true)).toBeNull();
  });
  it("gives a page an address that says nothing about the person", () => {
    const s = slugFrom(new Uint8Array(Array.from({ length: 24 }, (_, i) => i * 11)));
    expect(s).toMatch(/^[a-z0-9]{24}$/);
  });
  it("lets an introduction go only for the exact message authorised, to its domain, once, unrevoked", () => {
    const h = "a".repeat(64);
    const auths = [
      { draft_hash: h, recipient_domain: "acme.example", used_at: null, revoked_at: null },
    ];
    expect(introAllowed(auths, h, "ACME.example")).toBe(true);
    expect(introAllowed(auths, "b".repeat(64), "acme.example")).toBe(false);
    expect(introAllowed(auths, h, "other.example")).toBe(false);
    expect(introAllowed([{ ...auths[0]!, used_at: "2026-12-01" }], h, "acme.example")).toBe(false);
    expect(introAllowed([{ ...auths[0]!, revoked_at: "2026-12-01" }], h, "acme.example")).toBe(
      false,
    );
  });
  it("joins a talent community only through the employer's own or its hiring system's official form, never a job board's", () => {
    expect(
      talentCommunityOk("https://careers.acme.example/talent-community", "acme.example").ok,
    ).toBe(true);
    expect(
      talentCommunityOk("https://acme.wd5.myworkdayjobs.com/en-US/Careers/introduceYourself").ok,
    ).toBe(true);
    expect(talentCommunityOk("https://www.linkedin.com/company/acme/jobs").ok).toBe(false);
    expect(talentCommunityOk("http://careers.acme.example/join", "acme.example").ok).toBe(false);
    expect(talentCommunityOk("https://acme-careers.example.net/join", "acme.example").ok).toBe(
      false,
    );
  });
});
