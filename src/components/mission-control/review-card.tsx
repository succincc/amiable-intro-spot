import { useEffect, useId, useRef, useState } from "react";
import { queryOptions, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";

import { Cursor, ErrorLine, Section } from "@/components/mission-control/async-state";
import {
  correctable,
  formatReviewHeadline,
  keepAnsweredItems,
  partitionReviewItems,
  reviewItemDisabled,
  shouldAutosave,
} from "@/components/mission-control/review-card-state";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { confirmShownFacts, listReview, saveReview } from "@/lib/review.functions";
import type { ReviewItem } from "@/lib/review";
import { KnowledgeSummary } from "./knowledge-summary";

export const reviewQueryOptions = queryOptions({
  queryKey: ["review"],
  queryFn: () => listReview(),
  staleTime: 30_000,
});

const GROUPS: Array<{ key: string; title: string; subtitle?: string; match: (item: ReviewItem) => boolean }> = [
  { key: "fact", title: "Assumed on your behalf: please confirm", match: (item) => item.source === "fact" && item.reason !== "selfid_preference" },
  {
    key: "selfid",
    title: "Voluntary self-identification: your standing choice",
    subtitle: "Optional. Choose once for each, or skip. If you skip, we leave these questions empty where a form allows it, and an application whose form insists on an answer waits for you. We never choose for you.",
    match: (item) => item.reason === "selfid_preference",
  },
  { key: "statement", title: "One answer for every application: please answer", match: (item) => item.source === "statement" && item.reason !== "selfid_preference" },
  { key: "question", title: "Applications waiting on you", match: (item) => item.source === "question" && item.reason !== "selfid_preference" },
  { key: "answer", title: "Saved answers we can't confirm you gave", match: (item) => item.source === "answer" && item.reason !== "selfid_preference" },
];

export function ReviewCard({ mode = "all", excludedKeys = [] }: { mode?: "all" | "setup" | "questions"; excludedKeys?: string[] }) {
  const qc = useQueryClient();
  const load = useServerFn(listReview);
  const confirmAll = useServerFn(confirmShownFacts);
  const q = useQuery({ ...reviewQueryOptions, queryFn: () => load() });
  const [feedback, setFeedback] = useState<string | null>(null);
  const [bulkBusy, setBulkBusy] = useState(false);
  const [bulkError, setBulkError] = useState<string | null>(null);
  // Owner's decision of 5 Dec 2026: an item answered here stays on the card, its answer chosen, so a mis-click can be
  // corrected by choosing the other; `answered` holds each one and what was saved for it, `order` where it was shown.
  const [answered, setAnswered] = useState<Record<string, { item: ReviewItem; answer: string }>>({});
  const order = useRef<string[]>([]);
  const remember = (item: ReviewItem, answer: string) =>
    setAnswered((c) => ({ ...c, [item.key]: { item, answer } }));
  const title = mode === "setup" ? "What we will say for you" : mode === "questions" ? "Questions" : "Review what we send for you";

  async function confirmAssumedFacts(groupItems: ReviewItem[]) {
    const payload = groupItems
      .filter((i) => i.sensitive !== true && (i.onFile ?? "").trim())
      .map((i) => ({ key: i.key, answer: i.onFile ?? "" }));
    if (!payload.length || bulkBusy) return;
    setBulkBusy(true);
    setBulkError(null);
    try {
      const result = await confirmAll({ data: { items: payload } });
      if (!result.ok) {
        setBulkError(result.message);
        return;
      }
      setFeedback(`Confirmed ${result.saved}; ${result.reconsidered} applications back in the queue`);
      // Each one confirmed stays on the card with the answer confirmed.
      setAnswered((c) => ({ ...c, ...Object.fromEntries(groupItems.filter((i) => payload.some((x) => x.key === i.key)).map((i) => [i.key, { item: i, answer: i.onFile ?? "" }])) }));
      await Promise.all([
        qc.refetchQueries({ queryKey: ["review"], type: "active" }),
        qc.refetchQueries({ queryKey: ["knowledge"], type: "active" }),
      ]);
      void qc.invalidateQueries({ queryKey: ["jobs"] });
      void qc.invalidateQueries({ queryKey: ["stats"] });
      void qc.invalidateQueries({ queryKey: ["onboarding-status"] });
      void qc.invalidateQueries({ queryKey: ["settings"] });
      void qc.invalidateQueries({ queryKey: ["journey"] });
    } catch (cause) {
      setBulkError(cause instanceof Error ? cause.message : "Could not confirm facts. Please try again.");
    } finally {
      setBulkBusy(false);
    }
  }

  if (q.isPending) {
    return <Section title={title}><Cursor /></Section>;
  }
  if (q.error) {
    return <Section title={title}><ErrorLine error={q.error} onRetry={() => void q.refetch()} /></Section>;
  }

  const orderedGroups = mode === "setup"
    ? GROUPS.filter((g) => g.key !== "question")
    : mode === "questions"
      ? [...GROUPS.filter((g) => g.key === "question"), ...GROUPS.filter((g) => g.key !== "question")]
      : GROUPS;
  const waitingItems = q.data.items.filter((item) => !excludedKeys.includes(item.key) && orderedGroups.some((g) => g.match(item)));
  const shown = keepAnsweredItems(order.current, waitingItems, Object.fromEntries(Object.entries(answered).map(([k, v]) => [k, v.item])));
  order.current = shown.order;
  const visibleItems = shown.items;
  const { main, inUseAnswers, cutItems } = partitionReviewItems(visibleItems);
  const totalVisible = visibleItems.length;
  // The headline counts what still waits, not what was answered on this page.
  const waitingMain = partitionReviewItems(waitingItems.filter((i) => !answered[i.key])).main;
  const { headline, detail } = formatReviewHeadline({
    shownCount: waitingMain.length,
    unlockedByShown: q.data.unlockedByShown,
    partlyResolvedByShown: q.data.partlyResolvedByShown,
    waitingOnCut: q.data.waitingOnCut,
    otherBlockers: q.data.otherBlockers,
  });

  return (
    <Section title={title}>
      {feedback ? <p role="status" className="break-words text-sm text-success">{feedback}</p> : null}
      {!q.data.ready ? <p className="text-xs text-muted-foreground">This list opens after the next update.</p> : null}
      {totalVisible > 0 ? (
        <div className="space-y-1">
          <p className="text-sm font-medium">{headline}</p>
          {detail ? <p className="break-words text-xs text-muted-foreground">{detail}</p> : null}
        </div>
      ) : null}
      {totalVisible === 0 ? (
        <p className="text-sm text-muted-foreground">
          {mode === "questions" ? "No questions. Nothing is waiting on you." : "Nothing to confirm. Nothing is assumed for you."}
        </p>
      ) : null}
      <div className="space-y-5">
        {orderedGroups.map((group) => {
          const items = main.filter(group.match);
          const showInUse = group.key === "answer" && inUseAnswers.length > 0;
          if (!items.length && !showInUse) return null;
          const open = items.filter((i) => !answered[i.key]);
          const showConfirmAll = group.key === "fact" && open.length >= 2;
          const confirmableCount = showConfirmAll
            ? open.filter((i) => i.sensitive !== true && (i.onFile ?? "").trim()).length
            : 0;
          return (
            <div key={group.key} className="space-y-3">
              <h3 className="text-sm font-medium">{group.title}</h3>
              {group.subtitle ? <p className="break-words text-xs text-muted-foreground">{group.subtitle}</p> : null}
              {showConfirmAll ? (
                <div className="space-y-2">
                  <Button type="button" variant="outline" className="min-h-11"
                    disabled={!q.data.ready || bulkBusy || confirmableCount === 0}
                    onClick={() => void confirmAssumedFacts(open)}>
                    {bulkBusy ? "Confirming…" : "These are all correct — confirm all"}
                  </Button>
                  {bulkError ? <p role="alert" className="break-words text-sm text-destructive">{bulkError}</p> : null}
                </div>
              ) : null}
              {items.map((item) => (
                <ReviewRow key={item.key} item={item} ready={q.data.ready} onSaved={setFeedback}
                  answered={answered[item.key]?.answer ?? null} onAnswered={remember} />
              ))}
              {showInUse ? (
                <details className="border border-border bg-card p-3">
                  <summary className="min-h-11 cursor-pointer py-2 text-sm font-medium">
                    {inUseAnswers.length} answers already in use — look over when convenient
                  </summary>
                  <div className="mt-3 space-y-3">
                    {inUseAnswers.map((item) => (
                      <ReviewRow key={item.key} item={item} ready={q.data.ready} onSaved={setFeedback}
                        answered={answered[item.key]?.answer ?? null} onAnswered={remember} />
                    ))}
                  </div>
                </details>
              ) : null}
            </div>
          );
        })}
        {cutItems.length > 0 ? (
          <details className="border border-border bg-card p-3">
            <summary className="min-h-11 cursor-pointer py-2 text-sm font-medium">
              Questions we will read in full on the next attempt
            </summary>
            <div className="mt-3 space-y-3">
              <p className="break-words text-xs text-muted-foreground">
                The employer's form cut these short; ApplyNow re-reads each one whole on its next try. You can still answer one you recognise.
              </p>
              {cutItems.map((item) => (
                <ReviewRow key={item.key} item={item} ready={q.data.ready} onSaved={setFeedback}
                  answered={answered[item.key]?.answer ?? null} onAnswered={remember} />
              ))}
            </div>
          </details>
        ) : null}
      </div>
      {mode !== "setup" ? <KnowledgeSummary /> : null}
    </Section>
  );
}

/**
 * One item. A choice saves on the click; a typed answer saves on leaving the box or pressing Enter, with a small
 * "Saved" tick (owner's decision of 5 Dec 2026: no separate save or keep buttons). Once answered it stays, its
 * answer chosen, and choosing another saves that one instead.
 */
function ReviewRow({ item, ready, onSaved, answered, onAnswered }: {
  item: ReviewItem;
  ready: boolean;
  onSaved: (message: string) => void;
  answered: string | null;
  onAnswered: (item: ReviewItem, answer: string) => void;
}) {
  const id = useId();
  const qc = useQueryClient();
  const save = useServerFn(saveReview);
  const [draft, setDraft] = useState(answered ?? "");
  const [lastSaved, setLastSaved] = useState<string | null>(answered);
  const [status, setStatus] = useState<"idle" | "saving" | "saved" | "failed">(answered !== null ? "saved" : "idle");
  const [error, setError] = useState<string | null>(null);
  // Confirmed from outside the row ("These are all correct — confirm all"): shown as chosen too.
  useEffect(() => {
    if (answered !== null && answered !== lastSaved) {
      setDraft(answered);
      setLastSaved(answered);
      setStatus("saved");
    }
  }, [answered, lastSaved]);
  const choices = item.kind === "choice" || item.kind === "yesno";
  // An item answered here that the server cannot take a second answer for keeps the one given.
  const locked = lastSaved !== null && !correctable(item);
  const disabled = reviewItemDisabled(item.source, ready) || locked;
  const isSelfId = item.reason === "selfid_preference";
  const showOnFile = item.onFile !== null && item.sensitive !== true;

  async function submit(answer: string, skip = false) {
    const value = answer.trim();
    if (status === "saving" || disabled || (!skip && !value)) return;
    setStatus("saving");
    setError(null);
    try {
      const result = await save({ data: skip ? { key: item.key, skip: true } : { key: item.key, answer: value } });
      if (!result.ok) {
        setStatus("failed");
        setError(result.message);
        return;
      }
      setStatus("saved");
      if (!skip) {
        setLastSaved(value);
        onAnswered(item, value);
      }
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
      setStatus("failed");
      setError(cause instanceof Error ? cause.message : "Could not save your answer. Please try again.");
    }
  }

  return (
    <form className="min-w-0 space-y-3 border border-border bg-card p-3" aria-labelledby={`${id}-question`}
      onSubmit={(event) => { event.preventDefault(); if (shouldAutosave(draft, lastSaved)) void submit(draft); }}>
      <fieldset disabled={disabled} className="min-w-0 space-y-3">
        <div className="space-y-2">
          {(item.employer || item.frees > 0) ? (
            <div className="flex flex-wrap items-center gap-2">
              {item.employer ? <span className="inline-block max-w-full break-words border border-cyan/40 px-2 py-1 text-xs text-cyan">{item.employer}</span> : null}
              {item.frees > 0 ? <span className="inline-block border border-border px-2 py-0.5 text-xs text-muted-foreground">Frees {item.frees}</span> : null}
            </div>
          ) : null}
          <h4 id={`${id}-question`} className="break-words text-sm font-medium">{item.question}</h4>
          {item.source === "statement" ? <p className="break-words text-xs text-muted-foreground">One answer for every application that asks this, at any employer.</p> : null}
          {item.sensitive === true ? <p className="break-words text-xs text-muted-foreground">Only you can answer this; ApplyNow never guesses it.</p> : null}
          {showOnFile && lastSaved === null ? <p className="break-words text-sm text-muted-foreground">{item.source === "fact" ? "On file, not sent until you confirm" : "Currently sent"}: {item.onFile}</p> : null}
          {(item.source === "fact" || item.source === "statement" || isSelfId) && item.blocks > 0 && lastSaved === null ? <p className="text-xs text-muted-foreground">Holding up {item.blocks} application(s); answering frees {item.frees}</p> : null}
          {item.source === "question" && lastSaved === null ? <p className="text-xs text-muted-foreground">Frees {item.frees} of {item.blocks}</p> : null}
        </div>
        {choices ? (
          <div role="group" aria-labelledby={`${id}-question`} className="flex flex-wrap gap-2">
            {item.options.map((option, index) => (
              <Button key={`${index}-${option}`} type="button" variant={draft === option ? "default" : "outline"}
                aria-pressed={draft === option}
                disabled={status === "saving"}
                className="h-auto min-h-11 max-w-full whitespace-normal break-words text-left normal-case tracking-normal"
                onClick={() => { if (option === lastSaved && status === "saved") return; setDraft(option); void submit(option); }}>
                {option}
              </Button>
            ))}
          </div>
        ) : (
          <Input type={item.kind === "number" ? "number" : "text"} inputMode={item.kind === "date" ? "numeric" : undefined}
            placeholder={item.kind === "date" ? "MM/DD/YYYY" : undefined} aria-labelledby={`${id}-question`}
            autoComplete="off" value={draft} className="min-h-11" enterKeyHint="done"
            onChange={(event) => { setDraft(event.target.value); if (status === "saved" || status === "failed") setStatus("idle"); }}
            onBlur={() => { if (shouldAutosave(draft, lastSaved)) void submit(draft); }} />
        )}
        <div className="flex min-h-6 flex-wrap items-center gap-2">
          {status === "saving" ? <span role="status" className="text-xs text-muted-foreground">Saving…</span> : null}
          {status === "saved" ? <span role="status" className="text-xs text-success">Saved ✓</span> : null}
          {!choices && status === "idle" && lastSaved === null ? <span className="text-xs text-muted-foreground">Saved when you leave the box or press Enter</span> : null}
          {(item.skippable || item.sensitive === true) && item.source !== "statement" && lastSaved === null ? (
            <Button type="button" variant="ghost" className="min-h-11" disabled={status === "saving"} onClick={() => void submit("", true)}>
              {item.sensitive === true ? "Skip (I prefer not to say)" : isSelfId ? "Skip for now" : "Skip (I prefer not to say)"}
            </Button>
          ) : null}
        </div>
        {locked ? <p className="text-xs text-muted-foreground">To change this answer, use All saved answers.</p> : null}
      </fieldset>
      {error ? <p role="alert" className="break-words text-sm text-destructive">{error}</p> : null}
    </form>
  );
}
