import { describe, expect, it } from "vitest";
import {
  EMPLOYMENT_TYPES,
  employmentTypeLabels,
  normalizeEmploymentTypes,
  toggleEmploymentType,
} from "@/components/mission-control/employment-types";

describe("employment type UI helpers", () => {
  it("exposes all 8 required employment types with exact codes and labels", () => {
    expect(EMPLOYMENT_TYPES).toEqual([
      { code: "full_time", label: "Full-time" },
      { code: "part_time", label: "Part-time" },
      { code: "contract", label: "Contract" },
      { code: "temporary", label: "Temporary" },
      { code: "seasonal", label: "Seasonal" },
      { code: "internship", label: "Internship" },
      { code: "contract_to_hire", label: "Contract-to-hire" },
      { code: "per_diem", label: "Per diem" },
    ]);
  });

  it("returns null when nothing is selected", () => {
    expect(normalizeEmploymentTypes(null)).toBeNull();
    expect(normalizeEmploymentTypes([])).toBeNull();
    expect(toggleEmploymentType(["full_time"], "full_time")).toBeNull();
  });

  it("toggles multiple selections and preserves canonical order", () => {
    const first = toggleEmploymentType(null, "per_diem");
    expect(first).toEqual(["per_diem"]);
    const second = toggleEmploymentType(first, "full_time");
    expect(second).toEqual(["full_time", "per_diem"]);
    const third = toggleEmploymentType(second, "contract_to_hire");
    expect(third).toEqual(["full_time", "contract_to_hire", "per_diem"]);
  });

  it("formats stored employment_type codes into human labels", () => {
    expect(employmentTypeLabels(["full_time", "contract_to_hire", "per_diem"])).toEqual([
      "Full-time",
      "Contract-to-hire",
      "Per diem",
    ]);
    expect(employmentTypeLabels(null)).toEqual([]);
    expect(employmentTypeLabels([])).toEqual([]);
  });
});