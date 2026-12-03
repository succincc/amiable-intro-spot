import { useEffect, useId, useRef, useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";

import { AvailabilityCard } from "@/components/mission-control/availability-card";
import { EmployerAddressesCard } from "@/components/mission-control/employer-addresses-card";
import { Cursor } from "@/components/mission-control/async-state";
import { ResolveAllCard } from "@/components/mission-control/resolve-all-card";
import { RelativesCard } from "@/components/mission-control/relatives-card";
import { groupRemaining } from "@/components/mission-control/review-answer-state";
import { ReviewCard } from "@/components/mission-control/review-card";
import { StandingAnswersCard } from "@/components/mission-control/standing-answers-card";
import { WorkAuthQuestions } from "@/components/mission-control/work-auth-questions";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { getResolveStatus, getStanding, setStanding } from "@/lib/resolveall.functions";
import type { ResolveItem, StandingState } from "@/lib/resolveall.server";
import { confirmShownFacts, listReview, saveReview, type ReviewResult } from "@/lib/review.functions";
import type { ReviewItem } from "@/lib/review";
import { workAuthState } from "@/lib/workauth.functions";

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
type ItemStatus = "idle" | "saving" | "saved" | "failed";

const QUERY_TIMEOUT_MS = 25_000;
const SAVED_BADGE_MS = 3_000;
const REVIEW_REFETCH_DEBOUNCE_MS = 2_000;

function withTimeout<T>(promise: Promise<T>, ms = QUERY_TIMEOUT_MS): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const id = window.setTimeout(() => reject(new Error("This took too long. Retry.")), ms);
    promise.then(
      (value) => {
        window.clearTimeout(id);
        resolve(value);
      },
      (err) => {
        window.clearTimeout(id);
        reject(err);
      },
    );
  });
}

function PartError({ error, onRetry }: { error: unknown; onRetry: () => void }) {
  const msg = error instanceof Error ? error.message : String((error as { message?: string })?.message ?? error);
  return (
    <div role="alert" className="border border-destructive/50 px-3 py-2 text-sm text-destructive">
      {msg}
      <button type="button" onClick={onRetry} className="ml-3 underline">Retry</button>
    </div>
  );
}

function ItemStatusLine({ status, onRetry }: { status: ItemStatus; onRetry: () => void }) {
  if (status === "saving") return <p role="status" className="text-xs text-muted-foreground">Saving…</p>;
  if (status === "saved") return <p role="status" className="text-xs text-success">Saved</p>;
  if (status === "failed") {
    return (
      <button type="button" onClick={onRetry} className="block text-left text-xs text-destructive underline">
        Couldn't save — retry
      </button>
    );
  }
  return null;
}

function AnswerOnceFactRow({
  item,
  answer,
  status,
  onAnswer,
  onSave,
  onSkip,
  onRetry,
}: {
  item: ReviewItem;
  answer: string;
  status: ItemStatus;
  onAnswer: (answer: string) => void;
  onSave: () => void;
  onSkip: () => void;
  onRetry: () => void;
}) {
  const id = useId();
  const busy = status === "saving";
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
      <ItemStatusLine status={status} onRetry={onRetry} />
    </div>
  );
}

function AnswerOnceStandingRow({
  item,
  draft,
  selected,
  status,
  onDraft,
  onSave,
  onRetry,
}: {
  item: StandingQuestion;
  draft: string;
  selected: string | null;
  status: ItemStatus;
  onDraft: (answer: string) => void;
  onSave: (answer: string) => void;
  onRetry: () => void;
}) {
  const consent = item.key === "ai_screening" || item.key === "future_roles";
  const busy = status === "saving";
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
          <Button type="button" variant={selected === "Yes" ? "default" : "outline"} aria-pressed={selected === "Yes"} className="min-h-11" disabled={busy} onClick={() => onSave("Yes")}>Yes</Button>
          <Button type="button" variant={selected === "No" ? "default" : "outline"} aria-pressed={selected === "No"} className="min-h-11" disabled={busy} onClick={() => onSave("No")}>No</Button>
        </div>
      )}
      <ItemStatusLine status={status} onRetry={onRetry} />
    </div>
  );
}

function AnswerOnceSection() {
  const qc = useQueryClient();
  const loadReview = useServerFn(listReview);
  const loadStanding = useServerFn(getStanding);
  const saveOne = useServerFn(saveReview);
  const confirmFacts = useServerFn(confirmShownFacts);
  const saveStanding = useServerFn(setStanding);
  const loadResolveStatus = useServerFn(getResolveStatus);
  const resolveQ = useQuery({ queryKey: ["resolve-status"], queryFn: () => loadResolveStatus(), refetchOnWindowFocus: false });
  const reviewQ = useQuery({
    queryKey: ["review"],
    queryFn: () => withTimeout(loadReview()),
    retry: 1,
    refetchOnWindowFocus: false,
  });
  const standingQ = useQuery({
    queryKey: ["standing-answers"],
    queryFn: () => withTimeout(loadStanding()),
    retry: 1,
    refetchOnWindowFocus: false,
  });
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [savedFactAnswers, setSavedFactAnswers] = useState<Record<string, string>>({});
  const [standingDrafts, setStandingDrafts] = useState<Record<string, string>>({});
  const [standingSelected, setStandingSelected] = useState<Record<string, string>>({});
  const [factStatus, setFactStatus] = useState<Record<string, ItemStatus>>({});
  const [standingStatus, setStandingStatus] = useState<Record<string, ItemStatus>>({});
  const savedTimersRef = useRef<Record<string, number>>({});
  const refetchTimerRef = useRef<number | null>(null);
  const lastFactActionRef = useRef<Record<string, () => void>>({});
  const lastStandingActionRef = useRef<Record<string, () => void>>({});

  useEffect(() => {
    return () => {
      for (const id of Object.values(savedTimersRef.current)) window.clearTimeout(id);
      if (refetchTimerRef.current !== null) window.clearTimeout(refetchTimerRef.current);
    };
  }, []);

  function scheduleReviewRefetch() {
    if (refetchTimerRef.current !== null) window.clearTimeout(refetchTimerRef.current);
    refetchTimerRef.current = window.setTimeout(() => {
      refetchTimerRef.current = null;
      void reviewQ.refetch();
    }, REVIEW_REFETCH_DEBOUNCE_MS);
  }

  function setFactSaved(key: string) {
    const timerKey = `fact:${key}`;
    if (savedTimersRef.current[timerKey] !== undefined) window.clearTimeout(savedTimersRef.current[timerKey]);
    setFactStatus((c) => ({ ...c, [key]: "saved" }));
    savedTimersRef.current[timerKey] = window.setTimeout(() => {
      delete savedTimersRef.current[timerKey];
      setFactStatus((c) => (c[key] === "saved" ? { ...c, [key]: "idle" } : c));
    }, SAVED_BADGE_MS);
  }

  function setStandingSaved(key: string) {
    const timerKey = `standing:${key}`;
    if (savedTimersRef.current[timerKey] !== undefined) window.clearTimeout(savedTimersRef.current[timerKey]);
    setStandingStatus((c) => ({ ...c, [key]: "saved" }));
    savedTimersRef.current[timerKey] = window.setTimeout(() => {
      delete savedTimersRef.current[timerKey];
      setStandingStatus((c) => (c[key] === "saved" ? { ...c, [key]: "idle" } : c));
      setStandingSelected((c) => {
        const next = { ...c };
        delete next[key];
        return next;
      });
    }, SAVED_BADGE_MS);
  }

  function patchReviewCache(updates: Record<string, string | null>, reconsidered: number) {
    qc.setQueryData<ReviewResult>(["review"], (prev) => {
      if (!prev) return prev;
      return {
        ...prev,
        waitingPostings: Math.max(0, prev.waitingPostings - reconsidered),
        items: prev.items.map((it) => (it.key in updates ? { ...it, onFile: updates[it.key] ?? it.onFile } : it)),
      };
    });
  }

  async function saveSensitive(item: ReviewItem, overrideAnswer?: string) {
    const answer = (overrideAnswer ?? answers[item.key] ?? "").trim();
    if (!answer || factStatus[item.key] === "saving") return;
    lastFactActionRef.current[item.key] = () => void saveSensitive(item, answer);
    setAnswers((c) => ({ ...c, [item.key]: answer }));
    setFactStatus((c) => ({ ...c, [item.key]: "saving" }));
    try {
      const result = await saveOne({ data: { key: item.key, answer } });
      if (!result.ok) {
        setAnswers((c) => {
          const next = { ...c };
          delete next[item.key];
          return next;
        });
        setFactStatus((c) => ({ ...c, [item.key]: "failed" }));
        return;
      }
      setSavedFactAnswers((c) => ({ ...c, [item.key]: answer }));
      setAnswers((current) => {
        const next = { ...current };
        delete next[item.key];
        return next;
      });
      patchReviewCache({ [item.key]: answer }, result.reconsidered);
      setFactSaved(item.key);
      scheduleReviewRefetch();
    } catch {
      setAnswers((c) => {
        const next = { ...c };
        delete next[item.key];
        return next;
      });
      setFactStatus((c) => ({ ...c, [item.key]: "failed" }));
    }
  }

  async function skipItem(item: ReviewItem) {
    if (factStatus[item.key] === "saving") return;
    lastFactActionRef.current[item.key] = () => void skipItem(item);
    setFactStatus((c) => ({ ...c, [item.key]: "saving" }));
    try {
      const result = await saveOne({ data: { key: item.key, skip: true } });
      if (!result.ok) {
        setFactStatus((c) => ({ ...c, [item.key]: "failed" }));
        return;
      }
      setAnswers((current) => {
        const next = { ...current };
        delete next[item.key];
        return next;
      });
      patchReviewCache({ [item.key]: null }, result.reconsidered);
      setFactSaved(item.key);
      scheduleReviewRefetch();
    } catch {
      setFactStatus((c) => ({ ...c, [item.key]: "failed" }));
    }
  }

  async function confirmAnswered(items: ReviewItem[]) {
    const payload = items
      .filter((item) => !item.sensitive && factStatus[item.key] !== "saving" && (answers[item.key] ?? "").trim())
      .map((item) => ({ key: item.key, answer: (answers[item.key] ?? "").trim() }));
    if (!payload.length) return;
    for (const entry of payload) {
      const found = items.find((i) => i.key === entry.key);
      if (found) lastFactActionRef.current[entry.key] = () => void saveSensitive(found, entry.answer);
    }
    setFactStatus((c) => {
      const next = { ...c };
      for (const entry of payload) next[entry.key] = "saving";
      return next;
    });
    try {
      const result = await confirmFacts({ data: { items: payload } });
      if (!result.ok) {
        setAnswers((c) => {
          const next = { ...c };
          for (const entry of payload) delete next[entry.key];
          return next;
        });
        setFactStatus((c) => {
          const next = { ...c };
          for (const entry of payload) next[entry.key] = "failed";
          return next;
        });
        return;
      }
      const updates: Record<string, string> = {};
      for (const entry of payload) updates[entry.key] = entry.answer;
      setSavedFactAnswers((c) => ({ ...c, ...updates }));
      setAnswers((current) => {
        const next = { ...current };
        for (const item of payload) delete next[item.key];
        return next;
      });
      patchReviewCache(updates, result.reconsidered);
      for (const entry of payload) setFactSaved(entry.key);
      scheduleReviewRefetch();
    } catch {
      setAnswers((c) => {
        const next = { ...c };
        for (const entry of payload) delete next[entry.key];
        return next;
      });
      setFactStatus((c) => {
        const next = { ...c };
        for (const entry of payload) next[entry.key] = "failed";
        return next;
      });
    }
  }

  async function answerStanding(key: string, value: string) {
    const trimmed = value.trim();
    if (standingStatus[key] === "saving" || !trimmed) return;
    lastStandingActionRef.current[key] = () => void answerStanding(key, trimmed);
    setStandingSelected((c) => ({ ...c, [key]: trimmed }));
    setStandingStatus((c) => ({ ...c, [key]: "saving" }));
    try {
      const result = await saveStanding({ data: { answers: { [key]: trimmed } } });
      if (!result.ok) {
        setStandingSelected((c) => {
          const next = { ...c };
          delete next[key];
          return next;
        });
        setStandingStatus((c) => ({ ...c, [key]: "failed" }));
        return;
      }
      setStandingDrafts((current) => {
        const next = { ...current };
        delete next[key];
        return next;
      });
      const at = new Date().toISOString();
      qc.setQueryData<StandingState>(["standing-answers"], (prev) => {
        if (!prev) return prev;
        return {
          ...prev,
          questions: prev.questions.map((q) => (q.key === key ? { ...q, value: trimmed, at } : q)),
        };
      });
      setStandingSaved(key);
    } catch {
      setStandingSelected((c) => {
        const next = { ...c };
        delete next[key];
        return next;
      });
      setStandingStatus((c) => ({ ...c, [key]: "failed" }));
    }
  }

  const items = reviewQ.data
    ? reviewQ.data.items
        .filter((item) => item.key !== "statement:relatives" && (item.source === "fact" || item.source === "statement"))
        .sort((a, b) => b.frees - a.frees || b.blocks - a.blocks)
    : [];
  const standingItems = standingQ.data
    ? standingQ.data.questions
        .filter((item) => {
          if (item.key === "relative_employers") return false;
          const st = standingStatus[item.key] ?? "idle";
          return item.value === null || st === "saving" || st === "saved" || st === "failed";
        })
        .sort((a, b) => {
          const order = ["ai_screening", "future_roles"];
          const rank = (key: string) => {
            const index = order.indexOf(key);
            return index === -1 ? order.length : index;
          };
          return rank(a.key) - rank(b.key);
        })
    : [];

  const bothLoaded = Boolean(reviewQ.data) && Boolean(standingQ.data);
  const yoursCount = resolveQ.data?.last
    ? groupRemaining(resolveQ.data.last.remaining).find((group) => group.layer === "yours")?.items.length ?? 0
    : reviewQ.data?.requiredToUnblock ?? 0;
  const relatives = standingQ.data?.questions.find((item) => item.key === "relative_employers");
  if (bothLoaded && !items.length && !standingItems.length && !relatives) return null;

  const hasNonSensitiveAnswers = items.some(
    (item) => !item.sensitive && factStatus[item.key] !== "saving" && (answers[item.key] ?? "").trim(),
  );
  const bulkSaving = items.some((item) => !item.sensitive && factStatus[item.key] === "saving");

  return (
    <section className="space-y-4 border border-border bg-card p-4" aria-labelledby="answer-once-title">
      <h2 id="answer-once-title" className="text-sm font-medium">Answer once</h2>
      {reviewQ.isPending ? (
        <Cursor label="Loading questions…" />
      ) : reviewQ.error ? (
        <PartError error={reviewQ.error} onRetry={() => void reviewQ.refetch()} />
      ) : reviewQ.data && items.length ? (
        <div className="space-y-4">
          <p className="break-words text-sm text-muted-foreground">
            {reviewQ.data.waitingPostings} applications are waiting on your answers; {yoursCount} answers would release them.
          </p>
          <div className="space-y-3">
            {items.map((item) => (
              <AnswerOnceFactRow
                key={item.key}
                item={item}
                answer={answers[item.key] ?? savedFactAnswers[item.key] ?? ""}
                status={factStatus[item.key] ?? "idle"}
                onAnswer={(answer) => setAnswers((current) => ({ ...current, [item.key]: answer }))}
                onSave={() => void saveSensitive(item)}
                onSkip={() => void skipItem(item)}
                onRetry={() => lastFactActionRef.current[item.key]?.()}
              />
            ))}
          </div>
          {items.some((item) => !item.sensitive) ? (
            <Button type="button" variant="outline" className="min-h-11" disabled={bulkSaving || !hasNonSensitiveAnswers} onClick={() => void confirmAnswered(items)}>
              {bulkSaving ? "Saving…" : "Confirm these"}
            </Button>
          ) : null}
        </div>
      ) : null}
      {standingQ.isPending ? (
        <Cursor label="Loading standing answers…" />
      ) : standingQ.error ? (
        <PartError error={standingQ.error} onRetry={() => void standingQ.refetch()} />
      ) : standingItems.length ? (
        <div className="space-y-3">
          {standingItems.map((item) => (
            <AnswerOnceStandingRow
              key={item.key}
              item={item}
              draft={standingDrafts[item.key] ?? ""}
              selected={standingSelected[item.key] ?? null}
              status={standingStatus[item.key] ?? "idle"}
              onDraft={(answer) => setStandingDrafts((current) => ({ ...current, [item.key]: answer }))}
              onSave={(answer) => void answerStanding(item.key, answer)}
              onRetry={() => lastStandingActionRef.current[item.key]?.()}
            />
          ))}
        </div>
      ) : null}
      {relatives ? (
        <RelativesCard value={relatives.value} ready={standingQ.data?.ready ?? false} onSave={async (text) => {
          const result = await saveStanding({ data: { answers: { relative_employers: text } } });
          if (!result.ok) throw new Error(result.error ?? "Could not save answer.");
          const [standingResult, reviewResult] = await Promise.all([standingQ.refetch(), reviewQ.refetch()]);
          if (standingResult.error || reviewResult.error) throw new Error("Saved, but could not reload. Retry to read your answer back.");
          await qc.invalidateQueries({ queryKey: ["resolve-status"] });
        }} />
      ) : null}
    </section>
  );
}

function Review() {
  const loadWorkAuth = useServerFn(workAuthState);
  const [standingFocus, setStandingFocus] = useState<string | null>(null);
  const [workAuthOpen, setWorkAuthOpen] = useState(false);
  const workAuthQ = useQuery({
    queryKey: ["work-auth-state"],
    queryFn: () => loadWorkAuth(),
    refetchOnWindowFocus: false,
  });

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
      {workAuthOpen ? (
        <WorkAuthQuestions
          currentAuthorized={workAuthQ.data?.authorized ?? null}
          currentSponsorship={workAuthQ.data?.sponsorship ?? null}
        />
      ) : null}
      <AvailabilityCard />
      <div id="review-card-questions">
        <ReviewCard mode="questions" excludedKeys={["statement:relatives"]} />
      </div>
      <EmployerAddressesCard />
    </div>
  );
}
