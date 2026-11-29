import { useId, useReducer, useState } from "react";
import { queryOptions, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";

import { Cursor, Empty, ErrorLine, Section } from "@/components/mission-control/async-state";
import { emptyQuestionnaireDraft, questionnaireDraftReducer } from "@/components/mission-control/questionnaire-draft";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { listQuestionnaire, saveQuestionnaireAnswer, type QuestionnaireItem } from "@/lib/questionnaire.functions";

export const questionnaireQueryOptions = queryOptions({
  queryKey: ["questionnaire"],
  queryFn: () => listQuestionnaire(),
  staleTime: 30_000,
});

type Feedback = { ok: boolean; message: string };

export function QuestionnaireCard() {
  const load = useServerFn(listQuestionnaire);
  const q = useQuery({ ...questionnaireQueryOptions, queryFn: () => load() });
  const [feedback, setFeedback] = useState<Feedback | null>(null);

  return (
    <Section title="Questions holding up applications">
      {q.isPending ? <Cursor /> : q.error ? <ErrorLine error={q.error} onRetry={() => void q.refetch()} /> : (
        <>
          <div className="text-sm text-warning">
            {q.data.waitingPostings} postings waiting on an answer
          </div>
          {feedback ? (
            <p role={feedback.ok ? "status" : "alert"} className={`break-words text-sm ${feedback.ok ? "text-success" : "text-destructive"}`}>
              {feedback.message}
            </p>
          ) : null}
          {q.data.items.length ? (
            <div className="space-y-3">
              {q.data.items.map((item) => (
                <QuestionnaireRow key={item.key} item={item} onFeedback={setFeedback} />
              ))}
            </div>
          ) : <Empty>No questions waiting on an answer.</Empty>}
        </>
      )}
    </Section>
  );
}

function QuestionnaireRow({ item, onFeedback }: { item: QuestionnaireItem; onFeedback: (feedback: Feedback | null) => void }) {
  const id = useId();
  const qc = useQueryClient();
  const save = useServerFn(saveQuestionnaireAnswer);
  const [draft, dispatch] = useReducer(questionnaireDraftReducer, undefined, emptyQuestionnaireDraft);
  const choices = item.kind === "choice" || item.kind === "yesno";

  async function submit() {
    if (draft.saving || !draft.answer.trim()) return;
    dispatch({ type: "saving" });
    onFeedback(null);
    try {
      const result = await save({ data: { key: item.key, answer: draft.answer } });
      if (!result.ok) {
        dispatch({ type: "failed" });
        onFeedback({ ok: false, message: result.message });
        return;
      }
      dispatch({ type: "saved" });
      onFeedback({ ok: true, message: `Saved, ${result.reconsidered} postings back in the queue` });
      await Promise.all([
        qc.invalidateQueries({ queryKey: ["questionnaire"] }),
        qc.invalidateQueries({ queryKey: ["jobs"] }),
        qc.invalidateQueries({ queryKey: ["stats"] }),
        qc.invalidateQueries({ queryKey: ["onboarding-status"] }),
        qc.invalidateQueries({ queryKey: ["settings"] }),
      ]);
    } catch (error) {
      dispatch({ type: "failed" });
      onFeedback({ ok: false, message: error instanceof Error ? error.message : "Could not save your answer. Please try again." });
    }
  }

  return (
    <form className="min-w-0 space-y-3 border border-border bg-card p-3" aria-labelledby={`${id}-question`} onSubmit={(event) => { event.preventDefault(); void submit(); }}>
      <div className="space-y-1">
        {item.employer ? <p className="break-words text-xs text-cyan">{item.employer}</p> : null}
        <h3 id={`${id}-question`} className="break-words text-sm font-medium">{item.question}</h3>
        <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
          <span>Blocks {item.blocks} postings</span>
          <span>Frees {item.frees} postings</span>
        </div>
        {item.sensitive ? <p className="text-xs text-warning">Only you can answer this. Leaving it blank is fine.</p> : null}
        {item.onFile ? <p className="text-xs text-muted-foreground">Already on your profile; a form still stopped on it.</p> : null}
      </div>
      {choices ? (
        <div role="group" aria-labelledby={`${id}-question`} className="flex flex-wrap gap-2">
          {item.options.map((option, index) => (
            <Button key={`${index}-${option}`} type="button" variant={draft.answer === option ? "default" : "outline"}
              aria-pressed={draft.answer === option} disabled={draft.saving}
              className="h-auto min-h-11 max-w-full whitespace-normal break-words text-left normal-case tracking-normal"
              onClick={() => dispatch({ type: "edit", answer: option })}>
              {option}
            </Button>
          ))}
        </div>
      ) : (
        <Input type="text" aria-labelledby={`${id}-question`} autoComplete="off" value={draft.answer} disabled={draft.saving}
          className="min-h-11" onChange={(event) => dispatch({ type: "edit", answer: event.target.value })} />
      )}
      <Button type="submit" variant="outline" disabled={draft.saving || !draft.answer.trim()} className="min-h-11">
        {draft.saving ? "Saving…" : "Save answer"}
      </Button>
    </form>
  );
}