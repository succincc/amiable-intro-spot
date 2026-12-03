import { useRef, useState } from "react";
import { Link } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { getFoundation } from "@/lib/foundation.functions";
import type { FoundationItem } from "@/lib/foundation.server";
import { setStanding } from "@/lib/resolveall.functions";
import { listReview, saveReview } from "@/lib/review.functions";
import type { ReviewItem } from "@/lib/review";
import { STANDING, type StandingKey } from "@/lib/standing";
import { AvailabilityCard } from "./availability-card";
import { FactItemEditor, ItemStatusLine, StandingItemEditor } from "./questions-editors";
import { RelativesCard } from "./relatives-card";
import type { ItemSaveStatus } from "./review-answer-state";

function releasesText(item: FoundationItem): string {
  const n = item.atLeast || !item.measured ? `at least ${item.releases.toLocaleString()}` : item.releases.toLocaleString();
  return `Answering this lets ${n} application${item.releases === 1 ? "" : "s"} go`;
}

function FallbackReviewConfirm({
  item,
  status,
  onSave,
  onRetry,
}: {
  item: FoundationItem;
  status: ItemSaveStatus;
  onSave: (answer: string) => void;
  onRetry: () => void;
}) {
  const isStatement = item.ask.startsWith("statement:");
  const [choice, setChoice] = useState<string>("");
  const busy = status === "saving";

  if (isStatement) {
    return (
      <div className="space-y-2">
        <div role="radiogroup" aria-label={item.label} className="space-y-2">
          {(["Yes", "No"] as const).map((opt) => (
            <label key={opt} className="flex min-h-11 cursor-pointer items-center gap-3 rounded-xl border border-border bg-white/[0.04] px-3 py-2 text-sm">
              <input
                type="radio"
                name={`foundation-${item.ask}`}
                value={opt}
                checked={choice === opt}
                disabled={busy}
                onChange={() => setChoice(opt)}
                className="h-4 w-4 shrink-0 accent-primary"
              />
              <span>{opt}</span>
            </label>
          ))}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button type="button" size="sm" variant="outline" className="min-h-11" disabled={busy || !choice} onClick={() => onSave(choice)}>
            Save answer
          </Button>
          <ItemStatusLine status={status} onRetry={onRetry} />
        </div>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
      <Input
        type="text"
        aria-label={item.label}
        autoComplete="off"
        value={choice}
        disabled={busy}
        className="min-h-11 sm:max-w-sm"
        onChange={(e) => setChoice(e.target.value)}
      />
      <div className="flex flex-wrap items-center gap-2">
        <Button type="button" size="sm" variant="outline" className="min-h-11" disabled={busy || !choice.trim()} onClick={() => onSave(choice.trim())}>
          Save answer
        </Button>
        <ItemStatusLine status={status} onRetry={onRetry} />
      </div>
    </div>
  );
}

export function FoundationCard() {
  const qc = useQueryClient();
  const loadFoundation = useServerFn(getFoundation);
  const loadReview = useServerFn(listReview);
  const saveOneReview = useServerFn(saveReview);
  const saveStandingFn = useServerFn(setStanding);

  const q = useQuery({
    queryKey: ["foundation"],
    queryFn: () => loadFoundation(),
    refetchOnWindowFocus: false,
  });
  const items = q.data?.items ?? [];
  const hasReviewItems = items.some(
    (i) => i.ask.startsWith("statement:") || i.ask.startsWith("fact:") || i.ask.startsWith("selfid:"),
  );
  const reviewQ = useQuery({
    queryKey: ["review"],
    queryFn: () => loadReview(),
    enabled: hasReviewItems,
    refetchOnWindowFocus: false,
  });

  const [statusByAsk, setStatusByAsk] = useState<Record<string, ItemSaveStatus>>({});
  const [savedLocally, setSavedLocally] = useState<Record<string, boolean>>({});
  const retryRef = useRef<Record<string, () => void>>({});

  if (items.length === 0) return null;

  const reviewByKey = new Map<string, ReviewItem>((reviewQ.data?.items ?? []).map((r) => [r.key, r]));

  async function invalidateAfterSave() {
    await Promise.all([
      qc.invalidateQueries({ queryKey: ["foundation"] }),
      qc.invalidateQueries({ queryKey: ["review"] }),
      qc.invalidateQueries({ queryKey: ["standing-answers"] }),
      qc.invalidateQueries({ queryKey: ["work-availability"] }),
      qc.invalidateQueries({ queryKey: ["work-auth-state"] }),
      qc.invalidateQueries({ queryKey: ["resolve-status"] }),
      qc.invalidateQueries({ queryKey: ["questions-page-counts"] }),
      qc.invalidateQueries({ queryKey: ["questions-page-b"] }),
      qc.invalidateQueries({ queryKey: ["journey"] }),
    ]);
  }

  async function handleStanding(ask: string, key: string, value: string | null) {
    const trimmed = value === null ? null : value.trim();
    if (statusByAsk[ask] === "saving" || (value !== null && !trimmed)) return;
    retryRef.current[ask] = () => void handleStanding(ask, key, trimmed);
    setStatusByAsk((c) => ({ ...c, [ask]: "saving" }));
    try {
      const res = await saveStandingFn({ data: { answers: { [key]: trimmed } } });
      if (!res.ok) {
        setStatusByAsk((c) => ({ ...c, [ask]: "failed" }));
        return;
      }
      setStatusByAsk((c) => ({ ...c, [ask]: "saved" }));
      setSavedLocally((c) => ({ ...c, [ask]: true }));
      await invalidateAfterSave();
    } catch {
      setStatusByAsk((c) => ({ ...c, [ask]: "failed" }));
    }
  }

  async function handleReview(ask: string, answer?: string, skip = false) {
    const trimmed = (answer ?? "").trim();
    if (statusByAsk[ask] === "saving" || (!skip && !trimmed)) return;
    retryRef.current[ask] = () => void handleReview(ask, trimmed, skip);
    setStatusByAsk((c) => ({ ...c, [ask]: "saving" }));
    try {
      const res = await saveOneReview({ data: skip ? { key: ask, skip: true } : { key: ask, answer: trimmed } });
      if (!res.ok) {
        setStatusByAsk((c) => ({ ...c, [ask]: "failed" }));
        return;
      }
      setStatusByAsk((c) => ({ ...c, [ask]: "saved" }));
      if (!skip) setSavedLocally((c) => ({ ...c, [ask]: true }));
      await invalidateAfterSave();
    } catch {
      setStatusByAsk((c) => ({ ...c, [ask]: "failed" }));
    }
  }

  return (
    <section id="confirm-these-once" className="glass space-y-4 rounded-3xl p-5" aria-labelledby="confirm-these-once-title">
      <div className="space-y-1">
        <h2 id="confirm-these-once-title" className="type-section">Confirm these once</h2>
        <p className="text-sm text-muted-foreground">Each is asked once. ApplyNow never guesses these for you.</p>
      </div>
      <div className="space-y-3">
        {items.map((item) => {
          const answered = item.answeredSincePass || Boolean(savedLocally[item.ask]);
          const status = statusByAsk[item.ask] ?? "idle";
          const onRetry = () => retryRef.current[item.ask]?.();

          return (
            <div key={item.ask} className="min-w-0 space-y-3 rounded-2xl border border-border bg-white/[0.04] p-4">
              <div className="space-y-0.5">
                <p className="break-words text-base font-medium leading-snug">{item.label}</p>
                <p className="text-sm text-primary">{releasesText(item)}</p>
              </div>

              {answered ? (
                <p role="status" className="text-xs text-success">Saved. ApplyNow will use this on its next check</p>
              ) : item.ask.startsWith("standing:") ? (
                (() => {
                  const key = item.ask.slice("standing:".length);
                  if (key === "relative_employers") {
                    return (
                      <RelativesCard
                        hideId
                        value={null}
                        ready
                        onSave={async (text) => {
                          const res = await saveStandingFn({ data: { answers: { relative_employers: text } } });
                          if (!res.ok) throw new Error(res.error ?? "Could not save answer.");
                          setSavedLocally((c) => ({ ...c, [item.ask]: true }));
                          await invalidateAfterSave();
                        }}
                      />
                    );
                  }
                  const spec = STANDING[key as StandingKey];
                  return (
                    <StandingItemEditor
                      hideId
                      hideLabel
                      item={{
                        key: key as StandingKey,
                        label: spec?.label ?? item.label,
                        kind: spec?.kind ?? "yesno",
                        value: null,
                        at: null,
                      }}
                      ready
                      status={status}
                      onSave={(val) => void handleStanding(item.ask, key, val)}
                      onRetry={onRetry}
                    />
                  );
                })()
              ) : item.ask.startsWith("statement:") || item.ask.startsWith("fact:") || item.ask.startsWith("selfid:") ? (
                (() => {
                  const reviewItem = reviewByKey.get(item.ask);
                  if (reviewItem) {
                    return (
                      <FactItemEditor
                        item={reviewItem}
                        hideLabel
                        initialValue=""
                        status={status}
                        ready={reviewQ.data?.ready ?? true}
                        onSave={(answer) => void handleReview(item.ask, answer)}
                        {...(reviewItem.skippable ? { onSkip: () => void handleReview(item.ask, undefined, true) } : {})}
                        onRetry={onRetry}
                      />
                    );
                  }
                  return (
                    <FallbackReviewConfirm
                      item={item}
                      status={status}
                      onSave={(answer) => void handleReview(item.ask, answer)}
                      onRetry={onRetry}
                    />
                  );
                })()
              ) : item.ask === "availability:profile" ? (
                <AvailabilityCard
                  hideId
                  onSaved={() => {
                    setSavedLocally((c) => ({ ...c, [item.ask]: true }));
                    void invalidateAfterSave();
                  }}
                />
              ) : item.ask.startsWith("profile:") ? (
                <Button asChild variant="outline" size="sm" className="min-h-11">
                  <Link to="/settings">Update in Settings</Link>
                </Button>
              ) : null}
            </div>
          );
        })}
      </div>
    </section>
  );
}