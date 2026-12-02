import { useId, useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";

import { AvailabilityCard } from "@/components/mission-control/availability-card";
import { EmployerAddressesCard } from "@/components/mission-control/employer-addresses-card";
import { Cursor, ErrorLine } from "@/components/mission-control/async-state";
import { ResolveAllCard } from "@/components/mission-control/resolve-all-card";
import { ReviewCard } from "@/components/mission-control/review-card";
import { StandingAnswersCard } from "@/components/mission-control/standing-answers-card";
import { WorkAuthQuestions } from "@/components/mission-control/work-auth-questions";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { getStanding, setStanding } from "@/lib/resolveall.functions";
import type { ResolveItem, StandingState } from "@/lib/resolveall.server";
import { confirmShownFacts, listReview, saveReview } from "@/lib/review.functions";
import type { ReviewItem } from "@/lib/review";

export const Route = createFileRoute("/_authenticated/review")({
  head: () => ({
    meta: [
      { title: "Questions · ApplyNow" },
      { name: "description", content: "Questions waiting on your answer and what ApplyNow knows about you." },
      { property: "og:title", content: "Questions · ApplyNow" },
      { property: "og:description", content: "Questions waiting on your answer and what ApplyNow knows about you." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: Review,
});

type StandingQuestion = StandingState["questions"][number];

function AnswerOnceFactRow({
  item,
  answer,
  busy,
  onAnswer,
  onSave,
  onSkip,
}: {
  item: ReviewItem;
  answer: string;
  busy: boolean;
  onAnswer: (answer: string) => void;
  onSave: () => void;
  onSkip: () => void;
}) {
  const id = useId();
  return (
    <div className="min-w-0 space-y-3 border border-border bg-background p-3" aria-labelledby={`${id}-question`}>
      <div className="space-y-2">
        <h3 id={`${id}-question`} className="break-words text-sm font-medium">{item.question}</h3>
        {item.onFile !== null && !item.sensitive ? (
          <p className="break-words text-sm text-muted-foreground">On file: {item.onFile}</p>
        ) : null}
        <p className="break-words text-xs text-muted-foreground">
          Holds {item.blocks} applications; answering this alone sends {item.frees} back.
        </p>
      </div>
      {item.options.length ? (
        <div role="radiogroup" aria-labelledby={`${id}-question`} className="space-y-2">
          {item.options.map((option, index) => {
            const optionId = `${id}-option-${index}`;
            return (
              <label key={`${index}-${option}`} htmlFor={optionId} className="flex min-h-11 max-w-full cursor-pointer items-start gap-3 break-words border border-border px-3 py-2 text-sm">
                <input
                  id={optionId}
                  type="radio"
                  name={`${id}-answer`}
                  value={option}
                  checked={answer === option}
                  disabled={busy}
                  onChange={() => onAnswer(option)}
                  className="mt-1 h-4 w-4 shrink-0 accent-primary"
                />
                <span>{option}</span>
              </label>
            );
          })}
        </div>
      ) : (
        <Input
          type="text"
          aria-labelledby={`${id}-question`}
          autoComplete="off"
          value={answer}
          disabled={busy}
          className="min-h-11 sm:max-w-sm"
          onChange={(event) => onAnswer(event.target.value)}
        />
      )}
      {item.sensitive ? (
        <Button type="button" variant="outline" className="min-h-11" disabled={busy || !answer.trim()} onClick={onSave}>
          Save answer
        </Button>
      ) : null}
      {item.skippable ? (
        <button type="button" className="block min-h-11 text-left text-xs text-muted-foreground underline disabled:opacity-40" disabled={busy} onClick={onSkip}>
          Leave unanswered
        </button>
      ) : null}
    </div>
  );
}

function AnswerOnceStandingRow({
  item,
  draft,
  busy,
  onDraft,
  onSave,
}: {
  item: StandingQuestion;
  draft: string;
  busy: boolean;
  onDraft: (answer: string) => void;
  onSave: (answer: string) => void;
}) {
  const consent = item.key === "ai_screening" || item.key === "future_roles";
  return (
    <div className="space-y-3 border border-border bg-background p-3">
      <div className="space-y-2">
        <p className="break-words text-sm font-medium">{item.label}</p>
        {consent ? (
          <p className="break-words text-xs text-muted-foreground">
            Asked once. Until you answer, applications whose form requires this box wait for you.
          </p>
        ) : null}
      </div>
      {item.kind === "number" || item.kind === "text" ? (
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
          <Input
            type={item.kind === "number" ? "number" : "text"}
            min={item.kind === "number" ? 0 : undefined}
            max={item.kind === "number" ? 500 : undefined}
            maxLength={item.kind === "text" ? 80 : undefined}
            aria-label={item.label}
            autoComplete="off"
            value={draft}
            disabled={busy}
            className="min-h-11 sm:max-w-sm"
            onChange={(event) => onDraft(event.target.value)}
          />
          <Button type="button" variant="outline" className="min-h-11" disabled={busy || !draft.trim()} onClick={() => onSave(draft.trim())}>
            Save answer
          </Button>
        </div>
      ) : (
        <div className="flex flex-wrap gap-2" role="group" aria-label={item.label}>
          <Button type="button" variant="outline" className="min-h-11" disabled={busy} onClick={() => onSave("Yes")}>Yes</Button>
          <Button type="button" variant="outline" className="min-h-11" disabled={busy} onClick={() => onSave("No")}>No</Button>
        </div>
      )}
    </div>
  );
}

function AnswerOnceSection() {
  const loadReview = useServerFn(listReview);
  const loadStanding = useServerFn(getStanding);
  const saveOne = useServerFn(saveReview);
  const confirmFacts = useServerFn(confirmShownFacts);
  const saveStanding = useServerFn(setStanding);
  const reviewQ = useQuery({
    queryKey: ["review"],
    queryFn: () => loadReview(),
    refetchOnWindowFocus: false,
  });
  const standingQ = useQuery({
    queryKey: ["standing-answers"],
    queryFn: () => loadStanding(),
    refetchOnWindowFocus: false,
  });
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [standingDrafts, setStandingDrafts] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  function messageFrom(cause: unknown) {
    return cause instanceof Error ? cause.message : "Could not save your answer. Please try again.";
  }

  async function saveSensitive(item: ReviewItem) {
    const answer = (answers[item.key] ?? "").trim();
    if (!answer || busy) return;
    setBusy(`review:${item.key}`);
    setFeedback(null);
    setError(null);
    try {
      const result = await saveOne({ data: { key: item.key, answer } });
      if (!result.ok) {
        setError(result.message);
        return;
      }
      setAnswers((current) => {
        const next = { ...current };
        delete next[item.key];
        return next;
      });
      setFeedback(`${result.reconsidered} applications sent back to the queue`);
      await reviewQ.refetch();
    } catch (cause) {
      setError(messageFrom(cause));
    } finally {
      setBusy(null);
    }
  }

  async function skipItem(item: ReviewItem) {
    if (busy) return;
    setBusy(`review:${item.key}`);
    setFeedback(null);
    setError(null);
    try {
      const result = await saveOne({ data: { key: item.key, skip: true } });
      if (!result.ok) {
        setError(result.message);
        return;
      }
      setAnswers((current) => {
        const next = { ...current };
        delete next[item.key];
        return next;
      });
      setFeedback(`${result.reconsidered} applications sent back to the queue`);
      await reviewQ.refetch();
    } catch (cause) {
      setError(messageFrom(cause));
    } finally {
      setBusy(null);
    }
  }

  async function confirmAnswered(items: ReviewItem[]) {
    const payload = items
      .filter((item) => !item.sensitive && (answers[item.key] ?? "").trim())
      .map((item) => ({ key: item.key, answer: (answers[item.key] ?? "").trim() }));
    if (!payload.length || busy) return;
    setBusy("bulk");
    setFeedback(null);
    setError(null);
    try {
      const result = await confirmFacts({ data: { items: payload } });
      if (!result.ok) {
        setError(result.message);
        return;
      }
      setAnswers((current) => {
        const next = { ...current };
        for (const item of payload) delete next[item.key];
        return next;
      });
      setFeedback(`${result.reconsidered} applications sent back to the queue`);
      await reviewQ.refetch();
    } catch (cause) {
      setError(messageFrom(cause));
    } finally {
      setBusy(null);
    }
  }

  async function answerStanding(key: string, value: string) {
    if (busy || !value.trim()) return;
    setBusy(`standing:${key}`);
    setFeedback(null);
    setError(null);
    try {
      const result = await saveStanding({ data: { answers: { [key]: value } } });
      if (!result.ok) {
        setError(result.error ?? "Could not save your answer. Please try again.");
        return;
      }
      setStandingDrafts((current) => {
        const next = { ...current };
        delete next[key];
        return next;
      });
      await standingQ.refetch();
    } catch (cause) {
      setError(messageFrom(cause));
    } finally {
      setBusy(null);
    }
  }

  if (reviewQ.isPending || standingQ.isPending) {
    return <section className="border border-border bg-card p-4"><h2 className="text-sm font-medium">Answer once</h2><Cursor /></section>;
  }
  if (reviewQ.error) {
    return <section className="space-y-3 border border-border bg-card p-4"><h2 className="text-sm font-medium">Answer once</h2><ErrorLine error={reviewQ.error} onRetry={() => void reviewQ.refetch()} /></section>;
  }
  if (standingQ.error) {
    return <section className="space-y-3 border border-border bg-card p-4"><h2 className="text-sm font-medium">Answer once</h2><ErrorLine error={standingQ.error} onRetry={() => void standingQ.refetch()} /></section>;
  }
  if (!reviewQ.data || !standingQ.data) return null;

  const items = reviewQ.data.items
    .filter((item) => item.source === "fact" || item.source === "statement")
    .sort((a, b) => b.frees - a.frees || b.blocks - a.blocks);
  const standingItems = standingQ.data.questions
    .filter((item) => item.value === null)
    .sort((a, b) => {
      const order = ["ai_screening", "future_roles"];
      const rank = (key: string) => {
        const index = order.indexOf(key);
        return index === -1 ? order.length : index;
      };
      return rank(a.key) - rank(b.key);
    });
  if (!items.length && !standingItems.length) return null;

  const isBusy = busy !== null;
  const hasNonSensitiveAnswers = items.some((item) => !item.sensitive && (answers[item.key] ?? "").trim());

  return (
    <section className="space-y-4 border border-border bg-card p-4" aria-labelledby="answer-once-title">
      <h2 id="answer-once-title" className="text-sm font-medium">Answer once</h2>
      <p className="break-words text-sm text-muted-foreground">
        {reviewQ.data.waitingPostings} applications are waiting on your answers; {reviewQ.data.requiredToUnblock} answers would release them.
      </p>
      {feedback ? <p role="status" className="break-words text-sm text-success">{feedback}</p> : null}
      {error ? <p role="alert" className="break-words text-sm text-destructive">{error}</p> : null}
      <div className="space-y-3">
        {items.map((item) => (
          <AnswerOnceFactRow
            key={item.key}
            item={item}
            answer={answers[item.key] ?? ""}
            busy={isBusy}
            onAnswer={(answer) => setAnswers((current) => ({ ...current, [item.key]: answer }))}
            onSave={() => void saveSensitive(item)}
            onSkip={() => void skipItem(item)}
          />
        ))}
      </div>
      {items.some((item) => !item.sensitive) ? (
        <Button type="button" variant="outline" className="min-h-11" disabled={isBusy || !hasNonSensitiveAnswers} onClick={() => void confirmAnswered(items)}>
          {busy === "bulk" ? "Confirming…" : "Confirm these"}
        </Button>
      ) : null}
      {standingItems.length ? (
        <div className="space-y-3">
          {standingItems.map((item) => (
            <AnswerOnceStandingRow
              key={item.key}
              item={item}
              draft={standingDrafts[item.key] ?? ""}
              busy={isBusy}
              onDraft={(answer) => setStandingDrafts((current) => ({ ...current, [item.key]: answer }))}
              onSave={(answer) => void answerStanding(item.key, answer)}
            />
          ))}
        </div>
      ) : null}
    </section>
  );
}

function Review() {
  const [standingFocus, setStandingFocus] = useState<string | null>(null);
  const [workAuthOpen, setWorkAuthOpen] = useState(false);

  function openItem(item: ResolveItem) {
    if (item.ask.startsWith("standing:")) {
      const key = item.ask.slice("standing:".length);
      setStandingFocus(key);
      document.getElementById(`standing-q-${key}`)?.scrollIntoView({ behavior: "smooth", block: "center" });
    } else if (item.ask === "availability:profile") {
      document.getElementById("work-availability-card")?.scrollIntoView({ behavior: "smooth", block: "start" });
    } else if (item.ask === "fact:work_authorized" || item.ask === "fact:needs_sponsorship") {
      setWorkAuthOpen(true);
      window.setTimeout(() => document.getElementById("work-auth-questions")?.scrollIntoView({ behavior: "smooth", block: "center" }), 50);
    } else {
      document.getElementById("review-card-questions")?.scrollIntoView({ behavior: "smooth", block: "start" });
    }
  }

  return (
    <div className="space-y-6">
      <AnswerOnceSection />
      <ResolveAllCard onOpenItem={openItem} />
      <StandingAnswersCard focusKey={standingFocus} />
      {workAuthOpen ? <WorkAuthQuestions /> : null}
      <AvailabilityCard />
      <div id="review-card-questions">
        <ReviewCard mode="questions" />
      </div>
      <EmployerAddressesCard />
    </div>
  );
}
