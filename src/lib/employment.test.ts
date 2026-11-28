// Employment type: the portals' many words for it, titles that only look
// like one, a description's explicit line against a passing mention, and
// the panel's copy held to the engine's.
import { describe, expect, it } from "vitest";
import * as panel from "./employment";
process.env["EMPLOYMENT_IMPORT_ONLY"] = "1";
// @ts-expect-error -- the engine's plain-JS copy
const engine = await import("../../employment.mjs");

const structured: Array<[unknown, string[]]> = [
  ["FULL_TIME", ["full_time"]], // JobPosting employmentType
  ["PART_TIME", ["part_time"]],
  ["CONTRACTOR", ["contract"]],
  ["TEMPORARY", ["temporary"]],
  ["INTERN", ["internship"]],
  ["PER_DIEM", ["per_diem"]],
  ["FullTime", ["full_time"]], // Ashby
  ["Intern", ["internship"]],
  ["Full-time", ["full_time"]], // SmartRecruiters, Lever, Workable
  ["Part time", ["part_time"]], // Workday timeType
  ["Contract-to-hire", ["contract_to_hire"]],
  ["Temp to Perm", ["contract_to_hire"]],
  ["Seasonal", ["seasonal"]],
  ["PRN", ["per_diem"]],
  [["FULL_TIME", "PART_TIME"], ["full_time", "part_time"]],
  ["Full-Time/Part-Time", ["full_time", "part_time"]],
  ["", []],
  [null, []],
];

const postings: Array<[{ employment_raw?: unknown; title?: string; description?: string }, string[]]> = [
  [{ title: "Part-Time Cashier" }, ["part_time"]],
  [{ title: "Seasonal Sales Associate" }, ["seasonal"]],
  [{ title: "Summer Intern - Finance" }, ["internship"]],
  [{ title: "Registered Nurse - Per Diem" }, ["per_diem"]],
  [{ title: "Temporary Warehouse Associate" }, ["temporary"]],
  // Titles that name the work, not the terms.
  [{ title: "Contracts Administrator" }, []],
  [{ title: "Contract Manager" }, []],
  [{ title: "Internal Auditor" }, []],
  [{ title: "International Sales Representative" }, []],
  [{ title: "On-Call Field Technician" }, []],
  [{ title: "Temperature Control Technician" }, []],
  // The structured field wins over the title.
  [{ employment_raw: "Full-time", title: "Part-Time Cashier" }, ["full_time"]],
  // A description's explicit line counts; a passing mention does not.
  [{ title: "Store Associate", description: "About us.\nEmployment Type: Full time\nWhat you will do" }, ["full_time"]],
  [{ title: "Store Associate", description: "Job Type: Part-time | Pay: $15" }, ["part_time"]],
  [{ title: "Store Associate", description: "We offer full-time and part-time positions across many stores." }, []],
];

describe("employment type", () => {
  it.each(structured)("the wording %j reads as %j", (raw, want) => {
    expect(panel.normalizeEmployment(raw)).toEqual(want);
    expect(engine.normalizeEmployment(raw)).toEqual(want);
  });

  it.each(postings)("the posting %j is %j", (p, want) => {
    expect(panel.employmentOf(p)).toEqual(want);
    expect(engine.employmentOf(p)).toEqual(want);
  });

  it("filters only for a person who chose types; unknown follows their choice", () => {
    for (const m of [panel, engine]) {
      expect(m.employmentVerdict(["part_time"], null).keep).toBe(true); // nothing chosen: nothing filtered
      expect(m.employmentVerdict(["part_time"], []).keep).toBe(true);
      expect(m.employmentVerdict(["part_time"], ["full_time"])).toEqual({ keep: false, why: "employment type: part-time (not among the chosen)" });
      expect(m.employmentVerdict(["full_time", "part_time"], ["full_time"]).keep).toBe(true);
      expect(m.employmentVerdict([], ["full_time"]).keep).toBe(true); // unknown kept by default
      expect(m.employmentVerdict([], ["full_time"], false).keep).toBe(false);
      expect(m.employmentVerdict(["contract"], ["contract_to_hire"]).keep).toBe(false);
    }
  });

  it("the panel's copy and the engine's are the same rules", () => {
    expect(panel.TYPES).toEqual(engine.TYPES);
  });
});
