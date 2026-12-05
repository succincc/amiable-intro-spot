import { describe, expect, it } from "vitest";
import { blankQuestions, buildErrorLog, errorLogText, masked, stopSignature } from "./errorlog";

const now = new Date("2026-12-06T00:00:00Z");
const at = (h: number) => new Date(now.getTime() - h * 3_600_000).toISOString();

describe("error log (owner, 5 Dec 2026: errors of the last 76 hours, to observe and improve)", () => {
  it("masks anything personal or variable", () => {
    expect(masked("Call 201-555-0123 or mail lin.test@example.com, see https://x.example/a?b=1, item 42 question_123")).toBe(
      "Call [number] or mail [email], see [link] item #",
    );
  });

  it("groups stops by their first sentence, without the engine's marks", () => {
    expect(stopSignature("[waiting on the free model allowance] Filled 13 fields, but 2 required items are still empty — submitting would be rejected. Stopped before clicking: linkedin")).toBe(
      "Filled # fields, but # required items are still empty",
    );
    expect(stopSignature("")).toBe("(no note)");
  });

  it("reads the questions a stop names as left blank", () => {
    expect(blankQuestions("Filled 9 fields. Stopped before clicking: LinkedIn Profile question_77; Are you willing to travel? Select One")).toEqual([
      "linkedin profile",
      "are you willing to travel?",
    ]);
    expect(blankQuestions("Could not get past the sign-in wall")).toEqual([]);
  });

  it("keeps only the window, counts members without naming them, largest groups first", () => {
    const rows = [
      { user_id: "a", ats: "workday", status: "needs_help", help_reason: "incomplete", last_error: "Filled 3 fields, but 1 required item is still empty. Stopped before clicking: phone number", updated_at: at(1) },
      { user_id: "b", ats: "greenhouse", status: "needs_help", help_reason: "incomplete", last_error: "Filled 9 fields, but 1 required item is still empty. Stopped before clicking: phone number", updated_at: at(5) },
      { user_id: "a", ats: "successfactors", status: "needs_help", help_reason: "login", last_error: "Could not get past the sign-in wall: the registration form did not go through.", updated_at: at(2) },
      { user_id: "c", ats: "workday", status: "needs_help", help_reason: "login", last_error: "old", updated_at: at(80) },
    ];
    const log = buildErrorLog(rows, now);
    expect([log.total, log.members]).toEqual([3, 2]);
    expect(log.top[0]).toMatchObject({ reason: "incomplete", n: 2, members: 2, systems: ["greenhouse", "workday"] });
    expect(log.blanks).toEqual([{ question: "phone number", n: 2 }]);
    expect(log.byReason.map((r) => [r.reason, r.n])).toEqual([["incomplete", 2], ["login", 1]]);
    const text = errorLogText(log);
    expect(text).toContain("3 stopped application(s), 2 member(s)");
    expect(text).not.toMatch(/\b[abc]\b.*member/);
  });
});
