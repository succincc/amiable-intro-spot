import { useEffect, useRef, useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useInfiniteQuery, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";

import { AvailabilityCard } from "@/components/mission-control/availability-card";
import { EmployerAddressesCard } from "@/components/mission-control/employer-addresses-card";
import { Cursor } from "@/components/mission-control/async-state";
import { FoundationCard } from "@/components/mission-control/foundation-card";
import { foundationShown } from "@/lib/foundation";
import { getFoundation } from "@/lib/foundation.functions";
import { PageHeader } from "@/components/mission-control/page-header";
import { ConfirmedRow, FactItemEditor, StandingItemEditor } from "@/components/mission-control/questions-editors";
import { RelativesCard } from "@/components/mission-control/relatives-card";
import {
  formatAvailabilitySummary,
  formatSavedDate,
  handlingResolveItems,
  handlingStatusLabel,
  needsAttentionResolveItems,
  type ItemSaveStatus,
} from "@/components/mission-control/review-answer-state";
import { US_SPONSORSHIP_Q, US_WORK_AUTH_Q, WorkAuthQuestions } from "@/components/mission-control/work-auth-questions";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { clockTime } from "@/hooks/use-mission-control";
import { saveStructuredAnswer } from "@/lib/oneclick.functions";
import type { OneClickResult } from "@/lib/oneclick";
import { listQuestionsPage } from "@/lib/questionspage.functions";
import type { PageItem } from "@/lib/questionspage";
import { getResolveStatus, getStanding, resolveAll, setStanding } from "@/lib/resolveall.functions";
import type { ResolveItem } from "@/lib/resolveall.server";
import { listReview, saveReview } from "@/lib/review.functions";
import type { ReviewItem } from "@/lib/review";
import { getWorkAvailability } from "@/lib/workavailability.functions";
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

type SavedFactRecord = { item: ReviewItem; value: string; savedAt: string };

const QUERY_TIMEOUT_MS = 25_000;
const POLL_MS = 30_000;
const CONSENT_ORDER = ["ai_screening", "future_roles"];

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

function Review() {
  const qc = useQueryClient();
  const loadQuestionsPage = useServerFn(listQuestionsPage);
  const saveStructured = useServerFn(saveStructuredAnswer);
  const loadReview = useServerFn(listReview);
  const loadStanding = useServerFn(getStanding);
  const loadResolveStatus = useServerFn(getResolveStatus);
  const runResolveAll = useServerFn(resolveAll);
  const loadWorkAuth = useServerFn(workAuthState);
  const loadAvailability = useServerFn(getWorkAvailability);
  const saveOne = useServerFn(saveReview);
  const saveStanding = useServerFn(setStanding);
  const loadFoundation = useServerFn(getFoundation);

  const resolveQ = useQuery({
    queryKey: ["resolve-status"],
    queryFn: () => loadResolveStatus(),
    refetchOnMount: "always",
    refetchOnWindowFocus: true,
    refetchInterval: (query) => (query.state.data?.pending ? POLL_MS : false),
  });
  const reviewQ = useQuery({
    queryKey: ["review"],
    queryFn: () => withTimeout(loadReview()),
    retry: 1,
    refetchOnWindowFocus: false,
  });
  // "Confirm these once" (the card above, the same list): Linda's report (5 Dec 2026), each question it asks is asked
  // there only, never again under Needs you.
  const foundationQ = useQuery({
    queryKey: ["foundation"],
    queryFn: () => loadFoundation(),
    refetchOnWindowFocus: false,
  });
  const standingQ = useQuery({
    queryKey: ["standing-answers"],
    queryFn: () => withTimeout(loadStanding()),
    retry: 1,
    refetchOnWindowFocus: false,
  });
  const workAuthQ = useQuery({
    queryKey: ["work-auth-state"],
    queryFn: () => loadWorkAuth(),
    refetchOnWindowFocus: false,
  });
  const availQ = useQuery({
    queryKey: ["work-availability"],
    queryFn: () => loadAvailability(),
    refetchOnWindowFocus: false,
  });
  const countsQ = useQuery({
    queryKey: ["questions-page-counts"],
    queryFn: () => withTimeout(loadQuestionsPage({ data: { section: "A", limit: 1 } })),
    staleTime: 30_000,
    refetchOnWindowFocus: false,
  });

  const [confirmedOpen, setConfirmedOpen] = useState(false);
  const [handlingOpen, setHandlingOpen] = useState(false);
  const sectionBQ = useInfiniteQuery({
    queryKey: ["questions-page-b"],
    queryFn: ({ pageParam }) =>
      withTimeout(loadQuestionsPage({ data: { section: "B", offset: pageParam, limit: 50 } })),
    initialPageParam: 0,
    getNextPageParam: (lastPage) => lastPage.page.next,
    enabled: confirmedOpen,
    staleTime: 30_000,
    refetchOnWindowFocus: false,
  });
  const [editingKey, setEditingKey] = useState<string | null>(null);
  const [focusedId, setFocusedId] = useState<string | null>(null);
  const [savedFacts, setSavedFacts] = useState<Record<string, SavedFactRecord>>({});
  const [workAuthSavedAt, setWorkAuthSavedAt] = useState<{ authorized?: string; sponsorship?: string }>({});
  const [factStatus, setFactStatus] = useState<Record<string, ItemSaveStatus>>({});
  const [standingStatus, setStandingStatus] = useState<Record<string, ItemSaveStatus>>({});
  const [resolveBusy, setResolveBusy] = useState(false);
  const [resolveErr, setResolveErr] = useState<string | null>(null);
  const lastFactActionRef = useRef<Record<string, () => void>>({});
  const lastStandingActionRef = useRef<Record<string, () => void>>({});

  async function invalidateAll() {
    await Promise.all([
      qc.invalidateQueries({ queryKey: ["foundation"] }),
      qc.invalidateQueries({ queryKey: ["work-auth-state"] }),
      qc.invalidateQueries({ queryKey: ["resolve-status"] }),
      qc.invalidateQueries({ queryKey: ["standing-answers"] }),
      qc.invalidateQueries({ queryKey: ["review"] }),
      qc.invalidateQueries({ queryKey: ["work-availability"] }),
      qc.invalidateQueries({ queryKey: ["questions-page-counts"] }),
      qc.invalidateQueries({ queryKey: ["questions-page-b"] }),
    ]);
  }

  async function onStartResolveAll() {
    if (resolveBusy) return;
    setResolveBusy(true);
    setResolveErr(null);
    try {
      const res = await runResolveAll();
      qc.setQueryData(["resolve-status"], res);
    } catch (e) {
      setResolveErr(e instanceof Error ? e.message : "Could not start Resolve All.");
    } finally {
      setResolveBusy(false);
    }
  }

  async function handleSaveFact(item: ReviewItem, answer: string) {
    const trimmed = answer.trim();
    if (!trimmed || factStatus[item.key] === "saving") return;
    lastFactActionRef.current[item.key] = () => void handleSaveFact(item, trimmed);
    setFactStatus((c) => ({ ...c, [item.key]: "saving" }));
    try {
      const result = await saveOne({ data: { key: item.key, answer: trimmed } });
      if (!result.ok) {
        setFactStatus((c) => ({ ...c, [item.key]: "failed" }));
        return;
      }
      setFactStatus((c) => ({ ...c, [item.key]: "saved" }));
      setSavedFacts((c) => ({ ...c, [item.key]: { item, value: trimmed, savedAt: new Date().toISOString() } }));
      setEditingKey((cur) => (cur === `fact:${item.key}` ? null : cur));
      await invalidateAll();
    } catch {
      setFactStatus((c) => ({ ...c, [item.key]: "failed" }));
    }
  }

  async function handleSkipFact(item: ReviewItem) {
    if (factStatus[item.key] === "saving") return;
    lastFactActionRef.current[item.key] = () => void handleSkipFact(item);
    setFactStatus((c) => ({ ...c, [item.key]: "saving" }));
    try {
      const result = await saveOne({ data: { key: item.key, skip: true } });
      if (!result.ok) {
        setFactStatus((c) => ({ ...c, [item.key]: "failed" }));
        return;
      }
      setFactStatus((c) => ({ ...c, [item.key]: "saved" }));
      await invalidateAll();
    } catch {
      setFactStatus((c) => ({ ...c, [item.key]: "failed" }));
    }
  }

  async function handleSaveStanding(key: string, value: string | null) {
    const trimmed = value === null ? null : value.trim();
    if (standingStatus[key] === "saving" || (value !== null && !trimmed)) return;
    lastStandingActionRef.current[key] = () => void handleSaveStanding(key, trimmed);
    setStandingStatus((c) => ({ ...c, [key]: "saving" }));
    try {
      const result = await saveStanding({ data: { answers: { [key]: trimmed } } });
      if (!result.ok) {
        setStandingStatus((c) => ({ ...c, [key]: "failed" }));
        return;
      }
      setStandingStatus((c) => ({ ...c, [key]: "saved" }));
      setEditingKey((cur) => (cur === `standing:${key}` ? null : cur));
      await invalidateAll();
    } catch {
      setStandingStatus((c) => ({ ...c, [key]: "failed" }));
    }
  }

  // Owner's decisions of 5 Dec 2026: the employment history statements, the consents given at sign-up, how-heard and
  // (with a date of birth on file) the age are answered for the person and changed in Profile, never asked here.
  const unasked = new Set(
    (standingQ.data?.questions ?? []).filter((q) => q.askable === false).map((q) => `standing:${q.key}`),
  );
  const remaining = (resolveQ.data?.last?.remaining ?? []).filter((item) => !unasked.has(item.ask));
  const foundationShownItems = (foundationQ.data?.items ?? []).filter(foundationShown);
  const inFoundation = new Set(foundationShownItems.map((i) => i.ask));
  const needsResolve = needsAttentionResolveItems(remaining).filter((item) => !inFoundation.has(item.ask));
  const handlingResolve = handlingResolveItems(remaining);

  const unansweredFacts = reviewQ.data
    ? reviewQ.data.items
        .filter(
          (item) =>
            item.key !== "statement:relatives" &&
            !inFoundation.has(item.key) &&
            (item.source === "fact" || item.source === "statement") &&
            !(item.key in savedFacts),
        )
        .sort((a, b) => b.frees - a.frees || b.blocks - a.blocks)
    : [];

  const standingAll = (standingQ.data?.questions ?? []).filter((q) => q.askable !== false);
  const relatives = standingAll.find((q) => q.key === "relative_employers") ?? null;
  const standingOther = standingAll.filter((q) => q.key !== "relative_employers");
  const unansweredStanding = standingOther
    .filter((q) => q.value === null && !inFoundation.has(`standing:${q.key}`))
    .sort((a, b) => {
      const rank = (k: string) => {
        const i = CONSENT_ORDER.indexOf(k);
        return i === -1 ? CONSENT_ORDER.length : i;
      };
      return rank(a.key) - rank(b.key);
    });
  const confirmedStanding = standingOther.filter((q) => q.value !== null);

  const workAuthLoaded = Boolean(workAuthQ.data);
  const needsAuthorized = workAuthLoaded && workAuthQ.data?.authorized === null;
  const needsSponsorship = workAuthLoaded && workAuthQ.data?.sponsorship === null;
  const hasAuthorized = workAuthLoaded && workAuthQ.data?.authorized !== null;
  const hasSponsorship = workAuthLoaded && workAuthQ.data?.sponsorship !== null;

  const availLoaded = Boolean(availQ.data);
  const needsAvailability = availLoaded && !availQ.data?.confirmedAt;
  const hasAvailability = availLoaded && Boolean(availQ.data?.confirmedAt);

  const needsRelatives = Boolean(relatives && !relatives.value);
  const hasRelatives = Boolean(relatives && relatives.value);
  const savedFactList = Object.values(savedFacts);
  const sectionBItems: PageItem[] = (sectionBQ.data?.pages ?? []).flatMap((p) => p.page.items);
  const sectionBKeys = new Set(sectionBItems.map((i) => i.key));
  const localOnlySavedFacts = savedFactList.filter(({ item }) => !sectionBKeys.has(item.key));
  const pageCounts = countsQ.data?.counts ?? null;

  const pendingAsks = new Set<string>();
  if (needsAuthorized) pendingAsks.add("fact:work_authorized");
  if (needsSponsorship) pendingAsks.add("fact:needs_sponsorship");
  if (needsAvailability) pendingAsks.add("availability:profile");
  if (needsRelatives) pendingAsks.add("standing:relative_employers");
  for (const q of unansweredStanding) pendingAsks.add(`standing:${q.key}`);
  for (const f of unansweredFacts) pendingAsks.add(f.key);
  for (const r of needsResolve) pendingAsks.add(r.ask);
  for (const i of foundationShownItems) if (!i.answeredSincePass) pendingAsks.add(i.ask);

  const needsCount = pendingAsks.size;
  const waitingApps = resolveQ.data?.waitingPostings ?? reviewQ.data?.waitingPostings ?? 0;
  const confirmedCount =
    (hasAuthorized ? 1 : 0) +
    (hasSponsorship ? 1 : 0) +
    confirmedStanding.length +
    (hasAvailability ? 1 : 0) +
    (hasRelatives ? 1 : 0) +
    (sectionBItems.length > 0 ? sectionBItems.length : (pageCounts?.confirmed ?? localOnlySavedFacts.length));

  const loadingAny =
    reviewQ.isPending || standingQ.isPending || workAuthQ.isPending || availQ.isPending || resolveQ.isPending;

  function scrollToElement(targetId: string) {
    setFocusedId(targetId);
    const run = () => {
      const el = document.getElementById(targetId);
      if (!el) return;
      const details = el.closest("details");
      if (details && !details.open) {
        details.open = true;
        if (details.id === "confirmed-information-section") setConfirmedOpen(true);
        if (details.id === "applynow-handling-section") setHandlingOpen(true);
        window.setTimeout(() => el.scrollIntoView({ behavior: "smooth", block: "center" }), 60);
      } else {
        el.scrollIntoView({ behavior: "smooth", block: "center" });
      }
    };
    window.setTimeout(run, 30);
  }

  function openItem(item: ResolveItem) {
    if (item.ask.startsWith("standing:")) {
      const key = item.ask.slice("standing:".length);
      scrollToElement(`standing-q-${key}`);
    } else if (item.ask === "availability:profile") {
      scrollToElement("work-availability-card");
    } else if (item.ask === "fact:work_authorized" || item.ask === "fact:needs_sponsorship") {
      scrollToElement("work-auth-questions");
    } else {
      scrollToElement("review-card-questions");
    }
  }

  useEffect(() => {
    if (loadingAny || typeof window === "undefined") return;
    const hash = window.location.hash.replace(/^#/, "");
    if (!hash) return;
    if (
      hash.startsWith("standing-q-") ||
      hash === "work-auth-questions" ||
      hash === "work-availability-card" ||
      hash === "review-card-questions"
    ) {
      scrollToElement(hash);
    }
  }, [loadingAny]);

  const resolveStatusText = resolveQ.data?.pending
    ? `Requested ${clockTime(resolveQ.data.requestedAt)}: waiting for its turn`
    : resolveQ.data?.stalled
      ? "No result after 30 minutes: press again"
      : resolveQ.data?.last
        ? `Last check ${clockTime(resolveQ.data.last.at)}: ${resolveQ.data.last.resolved} settled, ${resolveQ.data.last.released} back in line to send`
        : null;

  return (
    <div className="page-stack">
      <PageHeader
        title="Questions"
        description="Answers only you can give. Each is asked once; ApplyNow reuses your answers and never guesses personal or legal ones."
      />
      <FoundationCard />

      {/* A. Needs your attention (always open) */}
      <section className="glass space-y-4 rounded-3xl p-5" aria-labelledby="needs-attention-title">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="space-y-1">
            <h2 id="needs-attention-title" className="type-section">Needs you</h2>
            {pageCounts ? (
              pageCounts.uniqueQuestions === 0 ? (
                <p className="text-sm text-muted-foreground">Nothing needs you right now. ApplyNow keeps applying.</p>
              ) : (
                <>
                  <p className="text-sm text-muted-foreground">
                    {`${plural(pageCounts.uniqueQuestions, "question")} need${pageCounts.uniqueQuestions === 1 ? "s" : ""} you: ${pageCounts.facts} about you and ${pageCounts.questions} about the jobs · ${plural(pageCounts.applications.waiting, "application")} wait on these answers`}
                  </p>
                  <p className="text-xs text-muted-foreground">
                    {`Answering everything shown lets ${pageCounts.applications.sentWhenShownAnswered} go. ${pageCounts.applications.waitingOnReadBack} wait on ApplyNow reading a form again; ${pageCounts.applications.waitingOnOther} wait on something else.`}
                  </p>
                </>
              )
            ) : (
              <p className="text-sm text-muted-foreground">
                {needsCount === 0 && !loadingAny
                  ? "Nothing needs you right now. ApplyNow keeps applying."
                  : `${plural(needsCount, "question")} need${needsCount === 1 ? "s" : ""} you · ${plural(waitingApps, "application")} wait on these answers`}
              </p>
            )}
            {resolveStatusText ? <p role="status" className="text-xs text-muted-foreground">{resolveStatusText}</p> : null}
            {resolveErr ? <p role="alert" className="text-xs text-destructive">{resolveErr}</p> : null}
          </div>
          {resolveQ.data?.ready ? (
            <Button
              type="button"
              className="min-h-11 shrink-0"
              disabled={resolveBusy || Boolean(resolveQ.data.pending)}
              onClick={() => void onStartResolveAll()}
            >
              {resolveBusy ? "Starting…" : "Resolve all"}
            </Button>
          ) : null}
        </div>

        {loadingAny ? <Cursor label="Loading questions…" /> : null}
        {reviewQ.error ? <PartError error={reviewQ.error} onRetry={() => void reviewQ.refetch()} /> : null}
        {countsQ.error ? <PartError error={countsQ.error} onRetry={() => void countsQ.refetch()} /> : null}
        {standingQ.error ? <PartError error={standingQ.error} onRetry={() => void standingQ.refetch()} /> : null}
        {workAuthQ.error ? <PartError error={workAuthQ.error} onRetry={() => void workAuthQ.refetch()} /> : null}
        {availQ.error ? <PartError error={availQ.error} onRetry={() => void availQ.refetch()} /> : null}
        {resolveQ.error ? <PartError error={resolveQ.error} onRetry={() => void resolveQ.refetch()} /> : null}

        {needsResolve.length > 0 ? (
          <ul className="divide-y divide-border overflow-hidden rounded-2xl border border-border">
            {needsResolve.map((item) => (
              <li key={item.ask} className="flex flex-col gap-2 p-3 sm:flex-row sm:items-center sm:justify-between">
                <div className="min-w-0 space-y-0.5">
                  <div className="break-words text-sm">{item.label}</div>
                  <div className="text-xs text-muted-foreground">
                    {typeof item.freedSoFar === "number"
                      ? `Frees ${item.freesInOrder} application${item.freesInOrder === 1 ? "" : "s"} (${item.freedSoFar} freed in order)`
                      : `On ${item.postings} application${item.postings === 1 ? "" : "s"}`}
                  </div>
                </div>
                <Button type="button" variant="outline" size="sm" className="min-h-11 shrink-0" onClick={() => openItem(item)}>
                  Answer
                </Button>
              </li>
            ))}
          </ul>
        ) : null}

        {needsAuthorized || needsSponsorship ? (
          <WorkAuthQuestions
            showAuthorized={needsAuthorized}
            showSponsorship={needsSponsorship}
            currentAuthorized={workAuthQ.data?.authorized ?? null}
            currentSponsorship={workAuthQ.data?.sponsorship ?? null}
            onSaved={(field) => setWorkAuthSavedAt((c) => ({ ...c, [field]: new Date().toISOString() }))}
          />
        ) : null}

        {unansweredFacts.length > 0 ? (
          <div id="review-card-questions" className="space-y-3">
            {unansweredFacts.map((item) => (
              <FactItemEditor
                key={item.key}
                item={item}
                status={factStatus[item.key] ?? "idle"}
                ready={reviewQ.data?.ready ?? true}
                onSave={(answer) => void handleSaveFact(item, answer)}
                onSkip={() => void handleSkipFact(item)}
                onRetry={() => lastFactActionRef.current[item.key]?.()}
              />
            ))}
          </div>
        ) : (
          <div id="review-card-questions" />
        )}

        {unansweredStanding.length > 0 ? (
          <div className="space-y-3">
            {unansweredStanding.map((item) => (
              <StandingItemEditor
                key={item.key}
                item={item}
                ready={standingQ.data?.ready ?? false}
                status={standingStatus[item.key] ?? "idle"}
                focused={focusedId === `standing-q-${item.key}`}
                onSave={(val) => void handleSaveStanding(item.key, val)}
                onRetry={() => lastStandingActionRef.current[item.key]?.()}
              />
            ))}
          </div>
        ) : null}

        {needsAvailability ? <AvailabilityCard /> : null}

        {needsRelatives && relatives ? (
          <RelativesCard
            value={relatives.value}
            ready={standingQ.data?.ready ?? false}
            onSave={async (text) => {
              const result = await saveStanding({ data: { answers: { relative_employers: text } } });
              if (!result.ok) throw new Error(result.error ?? "Could not save answer.");
              await invalidateAll();
            }}
          />
        ) : null}
      </section>

      {/* B. Confirmed information (collapsed by default) */}
      <details
        id="confirmed-information-section"
        open={confirmedOpen}
        onToggle={(e) => setConfirmedOpen(e.currentTarget.open)}
        className="glass overflow-hidden rounded-3xl"
      >
        <summary className="flex min-h-14 cursor-pointer items-center justify-between px-5 py-3 text-base font-semibold">
          <span>Confirmed ({confirmedCount})</span>
        </summary>
        <div className="divide-y divide-border border-t border-border">
          {confirmedCount === 0 ? (
            <p className="p-4 text-xs text-muted-foreground">No confirmed answers yet.</p>
          ) : null}

          {hasAuthorized ? (
            <ConfirmedRow
              {...(!needsAuthorized && !needsSponsorship ? { id: "work-auth-questions" } : {})}
              label={US_WORK_AUTH_Q}
              value={workAuthQ.data?.authorized ?? ""}
              date={formatSavedDate(workAuthSavedAt.authorized)}
              editing={editingKey === "work-auth:authorized"}
              focused={focusedId === "work-auth-questions"}
              onToggleEdit={() => setEditingKey((c) => (c === "work-auth:authorized" ? null : "work-auth:authorized"))}
            >
              <WorkAuthQuestions
                hideId
                showAuthorized
                showSponsorship={false}
                currentAuthorized={workAuthQ.data?.authorized ?? null}
                onSaved={(field) => {
                  setWorkAuthSavedAt((c) => ({ ...c, [field]: new Date().toISOString() }));
                  setEditingKey(null);
                }}
              />
            </ConfirmedRow>
          ) : null}

          {hasSponsorship ? (
            <ConfirmedRow
              {...(!needsAuthorized && !needsSponsorship && !hasAuthorized ? { id: "work-auth-questions" } : {})}
              label={US_SPONSORSHIP_Q}
              value={workAuthQ.data?.sponsorship ?? ""}
              date={formatSavedDate(workAuthSavedAt.sponsorship)}
              editing={editingKey === "work-auth:sponsorship"}
              focused={focusedId === "work-auth-questions"}
              onToggleEdit={() => setEditingKey((c) => (c === "work-auth:sponsorship" ? null : "work-auth:sponsorship"))}
            >
              <WorkAuthQuestions
                hideId
                showAuthorized={false}
                showSponsorship
                currentSponsorship={workAuthQ.data?.sponsorship ?? null}
                onSaved={(field) => {
                  setWorkAuthSavedAt((c) => ({ ...c, [field]: new Date().toISOString() }));
                  setEditingKey(null);
                }}
              />
            </ConfirmedRow>
          ) : null}

          {confirmedStanding.map((item) => (
            <ConfirmedRow
              key={item.key}
              id={`standing-q-${item.key}`}
              label={item.label}
              value={item.value ?? ""}
              date={formatSavedDate(item.at)}
              editing={editingKey === `standing:${item.key}`}
              focused={focusedId === `standing-q-${item.key}`}
              onToggleEdit={() => setEditingKey((c) => (c === `standing:${item.key}` ? null : `standing:${item.key}`))}
            >
              <StandingItemEditor
                hideId
                allowClear
                item={item}
                ready={standingQ.data?.ready ?? false}
                status={standingStatus[item.key] ?? "idle"}
                onSave={(val) => void handleSaveStanding(item.key, val)}
                onRetry={() => lastStandingActionRef.current[item.key]?.()}
              />
            </ConfirmedRow>
          ))}

          {hasAvailability && availQ.data ? (
            <ConfirmedRow
              id="work-availability-card"
              label="When can you work?"
              value={formatAvailabilitySummary(availQ.data.availability)}
              date={formatSavedDate(availQ.data.confirmedAt)}
              editing={editingKey === "availability"}
              focused={focusedId === "work-availability-card"}
              onToggleEdit={() => setEditingKey((c) => (c === "availability" ? null : "availability"))}
            >
              <AvailabilityCard hideId onSaved={() => setEditingKey(null)} />
            </ConfirmedRow>
          ) : null}

          {hasRelatives && relatives ? (
            <ConfirmedRow
              id="standing-q-relative_employers"
              label="Relatives and household members at employers"
              value={relatives.value ?? ""}
              date={formatSavedDate(relatives.at)}
              editing={editingKey === "standing:relative_employers"}
              focused={focusedId === "standing-q-relative_employers"}
              onToggleEdit={() => setEditingKey((c) => (c === "standing:relative_employers" ? null : "standing:relative_employers"))}
            >
              <RelativesCard
                hideId
                initialEditing
                value={relatives.value}
                ready={standingQ.data?.ready ?? false}
                onSave={async (text) => {
                  const result = await saveStanding({ data: { answers: { relative_employers: text } } });
                  if (!result.ok) throw new Error(result.error ?? "Could not save answer.");
                  setEditingKey(null);
                  await invalidateAll();
                }}
              />
            </ConfirmedRow>
          ) : null}

          {sectionBQ.isPending && confirmedOpen ? (
            <div className="p-3"><Cursor label="Loading confirmed answers…" /></div>
          ) : null}
          {sectionBQ.error ? (
            <div className="p-3"><PartError error={sectionBQ.error} onRetry={() => void sectionBQ.refetch()} /></div>
          ) : null}
          {sectionBItems.map((item) => (
            <StructuredConfirmedRow
              key={item.key}
              item={item}
              editing={editingKey === `structured:${item.key}`}
              onToggleEdit={() => setEditingKey((c) => (c === `structured:${item.key}` ? null : `structured:${item.key}`))}
              onSave={(payload) => saveStructured({ data: payload })}
              onSaved={async () => {
                await invalidateAll();
              }}
            />
          ))}
          {sectionBQ.hasNextPage ? (
            <div className="p-3">
              <Button
                type="button"
                size="sm"
                variant="outline"
                className="min-h-11"
                disabled={sectionBQ.isFetchingNextPage}
                onClick={() => void sectionBQ.fetchNextPage()}
              >
                {sectionBQ.isFetchingNextPage ? "Loading…" : "Show more"}
              </Button>
            </div>
          ) : null}

          {localOnlySavedFacts.map(({ item, value, savedAt }) => (
            <ConfirmedRow
              key={item.key}
              label={item.question}
              value={value}
              date={formatSavedDate(savedAt)}
              editing={editingKey === `fact:${item.key}`}
              onToggleEdit={() => setEditingKey((c) => (c === `fact:${item.key}` ? null : `fact:${item.key}`))}
            >
              <FactItemEditor
                item={item}
                initialValue={value}
                status={factStatus[item.key] ?? "idle"}
                ready={reviewQ.data?.ready ?? true}
                onSave={(answer) => void handleSaveFact(item, answer)}
                onRetry={() => lastFactActionRef.current[item.key]?.()}
              />
            </ConfirmedRow>
          ))}
        </div>
      </details>

      {/* C. ApplyNow is handling (collapsed by default) */}
      <details
        id="applynow-handling-section"
        open={handlingOpen}
        onToggle={(e) => setHandlingOpen(e.currentTarget.open)}
        className="glass overflow-hidden rounded-3xl"
      >
        <summary className="flex min-h-14 cursor-pointer items-center justify-between px-5 py-3 text-base font-semibold">
          <span>Handled by ApplyNow ({handlingResolve.length})</span>
        </summary>
        <div className="border-t border-border">
          {handlingResolve.length === 0 ? (
            <p className="p-4 text-xs text-muted-foreground">Nothing else in progress right now.</p>
          ) : (
            <ul className="divide-y divide-border">
              {handlingResolve.map((item) => (
                <li key={item.ask} className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1 p-3 text-sm">
                  <span className="min-w-0 flex-1 break-words">{item.label}</span>
                  <span className="shrink-0 text-xs text-muted-foreground">{handlingStatusLabel(item)}</span>
                </li>
              ))}
            </ul>
          )}
        </div>
      </details>

      <EmployerAddressesCard />
    </div>
  );
}

function StructuredConfirmedRow({
  item,
  editing,
  onToggleEdit,
  onSave,
  onSaved,
}: {
  item: PageItem;
  editing: boolean;
  onToggleEdit: () => void;
  onSave: (payload: { key: string; answer: string; seen?: string | null; confirm?: boolean }) => Promise<OneClickResult>;
  onSaved: () => Promise<void>;
}) {
  const [value, setValue] = useState(item.value ?? "");
  const [version, setVersion] = useState(item.version);
  const [draft, setDraft] = useState(item.value ?? "");
  const [saving, setSaving] = useState(false);
  const [result, setResult] = useState<OneClickResult | null>(null);
  const [pendingAnswer, setPendingAnswer] = useState<string | null>(null);

  useEffect(() => {
    if (!editing && !saving) {
      setValue(item.value ?? "");
      setVersion(item.version);
      setDraft(item.value ?? "");
    }
  }, [item.value, item.version, editing, saving]);

  async function submit(answer: string, confirm = false, seenOverride?: string) {
    const trimmed = answer.trim();
    if (!trimmed || saving) return;
    setSaving(true);
    setPendingAnswer(trimmed);
    try {
      const res = await onSave({
        key: item.key,
        answer: trimmed,
        seen: seenOverride ?? version,
        ...(confirm ? { confirm: true } : {}),
      });
      setResult(res);
      if (res.state === "saved") {
        setValue(res.value);
        setDraft(res.value);
        setVersion(res.version);
        await onSaved();
      } else if (res.state === "confirm") {
        setVersion(res.version);
      } else if (res.state === "conflict") {
        setVersion(res.version);
      }
    } catch (e) {
      setResult({
        state: "failed",
        message: e instanceof Error ? e.message : "Could not save answer.",
      });
    } finally {
      setSaving(false);
    }
  }

  const useOptions = item.options.length > 0 && item.moreOptions === 0;

  return (
    <ConfirmedRow
      label={item.question}
      value={value}
      date={null}
      editing={editing}
      onToggleEdit={onToggleEdit}
    >
      <div className="space-y-2.5 border border-border bg-background p-3">
        {useOptions ? (
          <div className="flex flex-wrap items-center gap-2">
            {item.options.map((opt, idx) => (
              <Button
                key={`${idx}-${opt}`}
                type="button"
                size="sm"
                variant={draft === opt ? "default" : "outline"}
                aria-pressed={draft === opt}
                disabled={saving}
                className="h-auto min-h-11 max-w-full whitespace-normal break-words text-left"
                onClick={() => {
                  setDraft(opt);
                  void submit(opt);
                }}
              >
                {opt}
              </Button>
            ))}
          </div>
        ) : (
          <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
            <Input
              type={item.kind === "number" ? "number" : "text"}
              value={draft}
              disabled={saving}
              aria-label={item.question}
              className="min-h-11 sm:max-w-sm"
              onChange={(e) => setDraft(e.target.value)}
            />
            <Button
              type="button"
              size="sm"
              variant="outline"
              className="min-h-11"
              disabled={saving || !draft.trim()}
              onClick={() => void submit(draft)}
            >
              {saving ? "Saving…" : "Save"}
            </Button>
          </div>
        )}

        <div className="flex flex-wrap items-center gap-2 text-xs">
          {saving ? <span role="status" className="text-muted-foreground">Saving…</span> : null}
          {!saving && result?.state === "saved" ? (
            <span role="status" className="text-success">Saved ✓ ({result.value})</span>
          ) : null}
          {!saving && result?.state === "confirm" ? (
            <Button
              type="button"
              size="sm"
              variant="default"
              className="min-h-11"
              disabled={saving}
              onClick={() => void submit(result.value, true, result.version)}
            >
              Confirm: {result.value}
            </Button>
          ) : null}
          {!saving && result?.state === "conflict" ? (
            <div role="status" className="flex flex-wrap items-center gap-2 text-warning">
              <span>Changed elsewhere: now {result.current ?? "blank"}. Press again to replace it.</span>
              {pendingAnswer ? (
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  className="min-h-11 md:min-h-9"
                  disabled={saving}
                  onClick={() => void submit(pendingAnswer, false, result.version)}
                >
                  Replace
                </Button>
              ) : null}
            </div>
          ) : null}
          {!saving && result?.state === "settled" ? (
            <span role="status" className="text-muted-foreground">Already settled</span>
          ) : null}
          {!saving && result?.state === "failed" ? (
            <div role="alert" className="flex flex-wrap items-center gap-2 text-destructive">
              <button
                type="button"
                onClick={() => { if (pendingAnswer) void submit(pendingAnswer); }}
                className="text-left underline"
              >
                Couldn't save — Retry
              </button>
              {result.message ? <span>{result.message}</span> : null}
            </div>
          ) : null}
        </div>
      </div>
    </ConfirmedRow>
  );
}

function plural(n: number, word: string): string {
  return `${n.toLocaleString()} ${word}${n === 1 ? "" : "s"}`;
}
