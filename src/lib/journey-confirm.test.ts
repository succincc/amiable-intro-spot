import { describe, expect, it } from "vitest";
import { toConfirmOf } from "./journey.server";
import { withLimit } from "./review.server";

describe("Linda's report (5 Dec 2026)", () => {
  it("Home counts only what the Questions page asks: never the relatives statement the owner's default answers", () => {
    const entries = [
      { key: "statement:relatives", source: "statement" },
      { key: "statement:resume_complete", source: "statement" },
      { key: "fact:city", source: "fact", profileField: "city" },
      { key: "fact:work_authorized", source: "fact", profileField: "work_authorized" },
      { key: "fact:gender", source: "fact", reason: "selfid_preference" },
      { key: "answer:x", source: "answer", conflicting: true },
      { key: "answer:y", source: "answer", conflicting: false },
    ];
    expect(toConfirmOf(entries).map((e) => e.key)).toEqual(["statement:resume_complete", "fact:city", "answer:x"]);
    expect(toConfirmOf([{ key: "statement:relatives", source: "statement" }])).toEqual([]);
  });
  it("a slow review is given up on in time, never waited on for ever", async () => {
    const never = new Promise<string>(() => {});
    await expect(withLimit(never, 20, "too long")).rejects.toThrow("too long");
    await expect(withLimit(Promise.resolve("ok"), 1000, "too long")).resolves.toBe("ok");
  });
});
