export type QuestionnaireDraft = { answer: string; saving: boolean };
export type QuestionnaireDraftAction =
  | { type: "edit"; answer: string }
  | { type: "saving" }
  | { type: "saved" }
  | { type: "failed" };

export function emptyQuestionnaireDraft(): QuestionnaireDraft {
  return { answer: "", saving: false };
}

export function questionnaireDraftReducer(
  state: QuestionnaireDraft,
  action: QuestionnaireDraftAction,
): QuestionnaireDraft {
  switch (action.type) {
    case "edit":
      return state.saving ? state : { answer: action.answer, saving: false };
    case "saving":
      return { ...state, saving: true };
    case "saved":
      return emptyQuestionnaireDraft();
    case "failed":
      return { ...state, saving: false };
  }
}