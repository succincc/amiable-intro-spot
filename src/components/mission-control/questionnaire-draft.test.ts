import { describe, expect, it } from "vitest";
import { emptyQuestionnaireDraft, questionnaireDraftReducer } from "./questionnaire-draft";

describe("questionnaire answers belong to the person", () => {
  it("starts with no pre-filled or suggested answer", () => {
    expect(emptyQuestionnaireDraft().answer).toBe("");
  });

  it("keeps the person's chosen option exactly as written", () => {
    const draft = questionnaireDraftReducer(emptyQuestionnaireDraft(), {
      type: "edit", answer: "No, I cannot",
    });
    expect(draft.answer).toBe("No, I cannot");
  });

  it("clears an answer only after a successful save", () => {
    expect(questionnaireDraftReducer({ answer: "Evening", saving: true }, { type: "saved" }))
      .toEqual({ answer: "", saving: false });
  });

  it("preserves the answer when saving fails", () => {
    expect(questionnaireDraftReducer({ answer: "Evening", saving: true }, { type: "failed" }))
      .toEqual({ answer: "Evening", saving: false });
  });
});