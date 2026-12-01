import { describe, expect, it } from "vitest";

import { bulkConfirmable } from "./bulkconfirm";
import { FACTS } from "./review";

describe("bulk confirmation never includes a sensitive fact", () => {
  it("leaves veteran status, disability, gender and race for the person; confirms the rest", () => {
    const items = [
      { key: "fact:work_authorized", answer: "Yes" },
      { key: "fact:veteran_status", answer: "I am not a protected veteran" },
      { key: "fact:disability_status", answer: "I do not wish to answer" },
      { key: "fact:gender", answer: "Decline to self-identify" },
      { key: "fact:race_ethnicity", answer: "Decline to self-identify" },
      { key: "fact:over_18", answer: "Yes" },
      { key: "statement:not_debarred", answer: "No" },
    ];
    const { confirm, leftForPerson } = bulkConfirmable(items);
    expect(confirm.map((i) => i.key)).toEqual(["fact:work_authorized", "fact:over_18", "statement:not_debarred"]);
    expect(leftForPerson).toEqual(["fact:veteran_status", "fact:disability_status", "fact:gender", "fact:race_ethnicity"]);
  });

  it("every fact marked sensitive is left out, whatever its name", () => {
    const sensitive = Object.entries(FACTS).filter(([, s]) => s.sensitive).map(([k]) => `fact:${k}`);
    expect(sensitive.length).toBeGreaterThanOrEqual(4);
    const { confirm } = bulkConfirmable(sensitive.map((key) => ({ key })));
    expect(confirm).toEqual([]);
  });

  it("an unknown fact key is not treated as sensitive (the server's own save still validates it)", () => {
    expect(bulkConfirmable([{ key: "fact:not_a_fact" }]).confirm).toHaveLength(1);
  });
});
