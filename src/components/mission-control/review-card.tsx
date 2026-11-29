import { useId, useReducer, useState } from "react";
import { queryOptions, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";

import { Cursor, ErrorLine, Section } from "@/components/mission-control/async-state";
import { emptyQuestionnaireDraft, questionnaireDraftReducer } from "@/components/mission-control/questionnaire-draft";
import { reviewItemDisabled } from "@/components/mission-control/review-card-state";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { listReview, saveReview } from "@/lib/review.functions";
import type { ReviewItem } from "@/lib/review";
import { KnowledgeSummary } from "./knowledge-summary";

export const reviewQueryOptions = queryOptions({
  queryKey: ["review"],
  queryFn: () => listReview(),
  staleTime: 30_000,
});

const GROUPS: Array<{ source: ReviewItem["source"]; title: string }> = [
  { source: "fact", title: "Assumed on your behalf: please confirm" },
  { source: "statement", title: "One answer for every application: please answer" },
  { source: "question", title: "Applications waiting on you" },
  { source: "answer", title: "Saved answers we can't confirm you gave" },
];

export function ReviewCard() {
  const load = useServerFn(listReview);
  const q = useQuery({ ...reviewQueryOptions, queryFn: () => load() });
  const [feedback, setFeedback] = useState<string | null>(null);

  if (q.isPending) {
    return <Section title="Review what we send for you"><Cursor /></Section>;
  }
  if (q.error) {
    return <Section title="Review what we send for you"><ErrorLine error={q.error} onRetry={() => void q.refetch()} /></Section>;
  }

  return (
    <Section title="Review what we send for you">
      {feedback ? <p role="status" className="break-words text-sm text-success">{feedback}</p> : null}
      <div className="space-y-5">
        {GROUPS.map((group) => {
          const items = q.data.items.filter((item) => item.source === group.source);
          if (!items.length) return null;
          return (
            <div key={group.source} className="space-y-3">
              <h3 className="text-sm font-medium">{group.title}</h3>
              {items.map((item) => (
                <ReviewRow key={item.key} item={item} ready={q.data.ready} onSaved={setFeedback} />
              ))}
            </div>
          );
        })}
      </div>
      <KnowledgeSummary />
    </Section>
  );
}

function ReviewRow({ item, ready, onSaved }: { item: ReviewItem; ready: boolean; onSaved: (message: string) => void }) {
  const id = useId();
  const qc = useQueryClient();
  const save = useServerFn(saveReview);
  const [draft, dispatch] = useReducer(questionnaireDraftReducer, undefined, emptyQuestionnaireDraft);
  const [error, setError] = useState<string | null>(null);
  const choices = item.kind === "choice" || item.kind === "yesno";
  const disabled = reviewItemDisabled(item.source, ready);

  async function submit(answer: string, skip = false) {
    if (draft.saving || disabled || (!skip && !answer.trim())) return;
    dispatch({ type: "saving" });
    setError(null);
    try {
      const result = await save({ data: skip ? { key: item.key, skip: true } : { key: item.key, answer } });
      if (!result.ok) {
        dispatch({ type: "failed" });
        setError(result.message);
        return;
      }
      dispatch({ type: "saved" });
      onSaved(`${result.reconsidered} applications back in the queue`);
      await Promise.all([
        qc.refetchQueries({ queryKey: ["review"], type: "active" }),
        qc.refetchQueries({ queryKey: ["knowledge"], type: "active" }),
        qc.refetchQueries({ queryKey: ["questionnaire"], type: "active" }),
      ]);
      void qc.invalidateQueries({ queryKey: ["jobs"] });
      void qc.invalidateQueries({ queryKey: ["stats"] });
      void qc.invalidateQueries({ queryKey: ["onboarding-status"] });
      void qc.invalidateQueries({ queryKey: ["settings"] });
      void qc.invalidateQueries({ queryKey: ["journey"] });
    } catch (cause) {
      dispatch({ type: "failed" });
      setError(cause instanceof Error ? cause.message : "Could not save your answer. Please try again.");
    }
  }

  return (
    <form className="min-w-0 space-y-3 border border-border bg-card p-3" aria-labelledby={`${id}-question`}
      onSubmit={(event) => { event.preventDefault(); void submit(draft.answer); }}>
      <fieldset disabled={disabled || draft.saving} className="min-w-0 space-y-3">
        <div className="space-y-2">
          {item.employer ? <span className="inline-block max-w-full break-words border border-cyan/40 px-2 py-1 text-xs text-cyan">{item.employer}</span> : null}
          <h4 id={`${id}-question`} className="break-words text-sm font-medium">{item.question}</h4>
          {item.onFile !== null ? <p className="break-words text-sm text-muted-foreground">{item.source === "fact" ? "On file, not sent until you confirm" : "Currently sent"}: {item.onFile}</p> : null}
          {(item.source === "fact" || item.source === "statement") && item.blocks > 0 ? <p className="text-xs text-muted-foreground">Holding up {item.blocks} application(s); answering frees {item.frees}</p> : null}
          {item.source === "question" ? <p className="text-xs text-muted-foreground">frees {item.frees} of {item.blocks}</p> : null}
        </div>
        {choices ? (
          <div role="group" aria-labelledby={`${id}-question`} className="flex flex-wrap gap-2">
            {item.options.map((option, index) => (
              <Button key={`${index}-${option}`} type="button" variant={draft.answer === option ? "default" : "outline"}
                aria-pressed={draft.answer === option}
                className="h-auto min-h-11 max-w-full whitespace-normal break-words text-left normal-case tracking-normal"
                onClick={() => dispatch({ type: "edit", answer: option })}>
                {option}
              </Button>
            ))}
          </div>
        ) : (
          <Input type={item.kind === "number" ? "number" : "text"} inputMode={item.kind === "date" ? "numeric" : undefined}
            placeholder={item.kind === "date" ? "MM/DD/YYYY" : undefined} aria-labelledby={`${id}-question`}
            autoComplete="off" value={draft.answer} className="min-h-11"
            onChange={(event) => dispatch({ type: "edit", answer: event.target.value })} />
        )}
        <div className="flex flex-wrap gap-2">
          <Button type="submit" variant="outline" disabled={!draft.answer.trim()} className="min-h-11">
            {draft.saving ? "Saving…" : "Save answer"}
          </Button>
          {item.onFile !== null ? (
            <Button type="button" variant="outline" className="h-auto min-h-11 max-w-full whitespace-normal break-words text-left"
              onClick={() => void submit(item.onFile ?? "")}>
              Keep: {item.onFile}
            </Button>
          ) : null}
          {item.skippable && item.source !== "statement" ? (
            <Button type="button" variant="ghost" className="min-h-11" onClick={() => void submit("", true)}>
              Skip (I prefer not to say)
            </Button>
          ) : null}
        </div>
      </fieldset>
      {error ? <p role="alert" className="break-words text-sm text-destructive">{error}</p> : null}
    </form>
  );
}
