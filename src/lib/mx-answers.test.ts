// mx/answers (30 Nov 2026): a posting parked on a question its note kept
// only the start of counts as answered in the review only where every whole
// writing on record that start can be is answered, as the engine reads it
// (answerpath.mjs everyWholeAnswered): one answered of two that start alike
// leaves the posting waiting, and the question shown.
import { describe, expect, it } from "vitest";
import { buildQuestionnaire } from "./questionnaire";

const stem = "Are you willing to work a flexible schedule including weekends, nights and some holi";
const job = { id: "j1", company: "Zeta Foods", status: "needs_help", help_reason: "incomplete", applied_at: null, confirm_state: null, last_error: `stopped on: ${stem.slice(0, 70)}` };
const row = (id: string, tail: string, answer: string | null) => ({ id, q_key: "", question: `${stem}${tail}`, answer, confirmed: answer !== null, options: ["Yes", "No"], field_type: "select", generated: false, provenance: answer !== null ? "person" : null });

describe("a cut stop in the review", () => {
  it("is answered when every whole writing its start can be is answered", () => {
    const q = buildQuestionnaire({ jobs: [job], answers: [row("a", "days as required?", "Yes"), row("b", "days when the store is busy?", "Yes")], profile: {} } as never);
    expect(q.answeredStillWaiting).toBe(1);
  });
  it("waits, shown, when another whole writing it may be is unanswered", () => {
    const q = buildQuestionnaire({ jobs: [job], answers: [row("a", "days as required?", "Yes"), row("b", "days when the store is busy?", null)], profile: {} } as never);
    expect(q.answeredStillWaiting).toBe(0);
    expect(q.blocking.length).toBe(1);
  });
});
