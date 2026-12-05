import { useState } from "react";
import { Link } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import {
  Award,
  Calendar,
  CircleHelp,
  ClipboardList,
  ExternalLink,
  Loader2,
  Mail,
  ChevronRight,
  MailCheck,
  Play,
  Send,
  Square,
  TriangleAlert,
  X,
} from "lucide-react";
import { toast } from "sonner";
import { attentionCount } from "@/lib/journey";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { getActivity, recordHandledMyself, setAutopilotRunning } from "@/lib/journey.functions";
import { setNoticeHandled } from "@/lib/notices.functions";
import { listAssessments, setAssessmentDone } from "@/lib/assessments.functions";
import type { FeedItem } from "@/lib/journey";
import type { JourneyResult } from "@/lib/journey.server";
import { foundationWaiting } from "@/lib/foundation";
import type { FoundationItem, FoundationState } from "@/lib/foundation.server";
import type { Range } from "@/lib/homestats";
import { relTime } from "@/hooks/use-mission-control";
import { ErrorLine } from "./async-state";
import { ReconsiderControl } from "./reconsider-control";
import { ApplyYourselfCard } from "./apply-yourself-card";
import { HomeTiles, ProgressCard, sentToday, useHomeStats } from "./home-stats";
import { SetupFixes } from "./setup-fixes";
import { FLOW_KEY } from "@/components/onboarding/flow-keys";
import { getOnboardingFlow } from "@/lib/onboardflow.functions";
import { StartProgress } from "./start-progress";

// Home once ApplyNow has started (GENESIS, GEN-PANEL), after the owner's
// reference: the hero, one card with the status in words and a large
// START/STOP and "Right now" (sent today, waiting on you), then "History" for
// the chosen period: Applications / Interviews / Offers, the confirmed rate and
// "Your progress" (getHomeStats, Today / 7 days / 30 days / All), then what
// needs the person (the top three) and recent activity in plain sentences. The
// signature is the shell's footer. Technical diagnostics are the owner's, in
// Admin (getOwnerDiagnostics).

const ICONS = {
  sent: Send,
  confirmed: MailCheck,
  question: CircleHelp,
  more_info: CircleHelp,
  handoff: ExternalLink,
  uncertain: TriangleAlert,
  message: Mail,
  assessment: ClipboardList,
  interview: Calendar,
  offer: Award,
};
const TOP = 3;
const RECENT = 5;

/** An activity item as a sentence: "Applied to Data Analyst at Acme: confirmed by the employer". */
export function activitySentence(item: FeedItem): string {
  const role = item.title
    .replace(/^(Applied|Applied by you|Already with the employer|Confirmed by the employer): /, "")
    .replace(/ \(you applied\)$/, "");
  const at = item.employer ? ` at ${item.employer}` : "";
  if (item.kind === "confirmed")
    return item.by === "you"
      ? `You applied to ${role}${at}: confirmed by the employer`
      : `Applied to ${role}${at}: confirmed by the employer`;
  if (item.kind === "sent") {
    if (item.by === "you") return `You applied to ${role}${at}`;
    if (item.by === "already") return `${role}${at}: an application was already with the employer`;
    return `Applied to ${role}${at}: sent, awaiting confirmation`;
  }
  return item.employer ? `${item.title} (${item.employer})` : item.title;
}

/** The journey as it reads once START or STOP was accepted, before Home's lists catch up. */
export function withRunning(j: JourneyResult, running: boolean): JourneyResult {
  return {
    ...j,
    running,
    steps: j.steps.map((s) => (s.key === "start" ? { ...s, done: running } : s)),
  };
}

/**
 * Which "Needs your attention" shortcuts have something behind them, from what Home already holds: Resolve all
 * while questions wait on the person; Confirm these once while its list (when the Questions page has loaded it)
 * still has an unanswered item, else while questions wait. Nothing is asked of the server for this.
 */
export function attentionShortcuts(
  questions: number,
  foundation: FoundationItem[] | undefined,
): { resolveAll: boolean; confirmOnce: boolean } {
  return {
    resolveAll: questions > 0,
    confirmOnce: foundation ? foundationWaiting(foundation) : questions > 0,
  };
}

/** The status in words, from loaded data only. */
export function statusWords(j: Pick<JourneyResult, "running" | "canStart">): string {
  if (j.running) return "Running: applying for you";
  return j.canStart ? "Ready to start" : "Stopped: a few things are needed first";
}

export function HomeDashboard({
  journey,
  journeyPending = false,
  journeyError = false,
  onRetryJourney,
}: {
  journey: JourneyResult | undefined;
  journeyPending?: boolean;
  journeyError?: boolean;
  onRetryJourney?: () => void;
}) {
  const qc = useQueryClient();
  const load = useServerFn(getActivity);
  const switchRunning = useServerFn(setAutopilotRunning);
  const handled = useServerFn(recordHandledMyself);
  const handleNotice = useServerFn(setNoticeHandled);
  const loadAssessments = useServerFn(listAssessments);
  const markAssessment = useServerFn(setAssessmentDone);
  // The shell has just asked for both (app-shell.tsx): a fresh answer is reused, not asked again.
  const q = useQuery({
    queryKey: ["activity"],
    queryFn: () => load({ data: { days: 14, limit: 100 } }),
    refetchInterval: 60_000,
    refetchOnWindowFocus: true,
    staleTime: 15_000,
  });
  const assessmentsQ = useQuery({
    queryKey: ["assessments"],
    queryFn: () => loadAssessments(),
    refetchInterval: 60_000,
    refetchOnWindowFocus: true,
    staleTime: 15_000,
  });
  // "Confirm these once" as the Questions page last read it: from the cache only, never fetched here.
  const foundationQ = useQuery<FoundationState>({ queryKey: ["foundation"], enabled: false });
  const [range, setRange] = useState<Range>("7d");
  const stats = useHomeStats(range);
  const tz = typeof window === "undefined" ? 0 : new Date().getTimezoneOffset();
  const [recent, setRecent] = useState(RECENT);
  const [showAllNeeds, setShowAllNeeds] = useState(false);
  // "Waiting on you" opens the whole list and takes the person to it (focus for keyboards and screen readers).
  const showWaiting = () => {
    setShowAllNeeds(true);
    requestAnimationFrame(() => {
      const h = document.getElementById("home-needs");
      if (!h) return;
      const reduce = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
      h.scrollIntoView({ behavior: reduce ? "auto" : "smooth", block: "start" });
      h.focus({ preventScroll: true });
    });
  };
  const [confirmStop, setConfirmStop] = useState(false);
  const [busy, setBusy] = useState<"start" | "stop" | null>(null);
  const [refusal, setRefusal] = useState<string[] | null>(null);
  const [applyYourselfOpen, setApplyYourselfOpen] = useState(false);

  const refresh = (keys: string[]) =>
    Promise.all(keys.map((key) => qc.invalidateQueries({ queryKey: [key] })));
  async function setOn(on: boolean) {
    // Pressed: the button says so in the same frame ("Starting…", spinner, status line),
    // and nothing else on Home is held up while the server answers.
    setBusy(on ? "start" : "stop");
    setRefusal(null);
    try {
      const result = await switchRunning({ data: { on } });
      if (!result.ok) {
        if (result.unmet.length) setRefusal(result.unmet.map((p) => p.why));
        else toast.error(result.said);
        return;
      }
      // Accepted: Running (or Stopped) shows at once, from the server's own answer; the
      // feed, the numbers and the journey are read again behind it, not waited for.
      qc.setQueryData<JourneyResult>(["journey"], (old) =>
        old ? withRunning(old, result.running) : old,
      );
      toast(result.said);
      setConfirmStop(false);
      void refresh(["journey", "activity", "start", "autopilot", "homeStats"]);
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : on ? "Could not start." : "Could not stop.",
      );
    } finally {
      setBusy(null);
    }
  }
  async function done(jobId: string, outcome: "applied" | "not_applying") {
    try {
      const result = await handled({ data: { jobId, outcome } });
      toast(result.said);
      await q.refetch();
      void refresh(["jobs", "homeStats"]);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not record this.");
    }
  }
  async function actNotice(id: string, how: "done" | "dismiss") {
    try {
      const result = await handleNotice({ data: { id, how } });
      toast(result.said);
      await q.refetch();
      void refresh(["notices"]);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not update this notice.");
    }
  }
  async function finishAssessment(id: string, what: "done" | "not_needed") {
    try {
      const result = await markAssessment({ data: { id, what } });
      toast(result.said);
      await refresh(["assessments", "activity", "homeStats"]);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not update this assessment.");
    }
  }

  const openAssessments = (assessmentsQ.data?.rows ?? []).filter(
    (row) => row.status === "invited" || row.status === "reminded",
  );
  const needsItems = (q.data?.items ?? []).filter(
    (item) => item.needsYou && !(openAssessments.length > 0 && item.kind === "assessment"),
  );
  const activityItems = (q.data?.items ?? []).filter((item) => !item.needsYou);
  const loaded = !journeyPending && !journeyError ? journey : undefined;
  const unmet = (loaded?.preconditions ?? []).filter((p) => !p.met);
  // "Continue setup" only while the onboarding itself is unfinished (the layout's redirect has read it already);
  // once it is done, each item's own fix is the way, never the flow's last screen.
  const loadFlow = useServerFn(getOnboardingFlow);
  const flowQ = useQuery({ queryKey: FLOW_KEY, queryFn: () => loadFlow(), staleTime: 5 * 60_000, refetchOnWindowFocus: false, retry: false });
  const setupOpen = !!flowQ.data?.ready && !flowQ.data.completedAt;
  const toAdd = loaded?.stillToAdd ?? [];
  // One definition with the nav badge (journey.ts attentionCount): questions count as the Questions page's.
  const needsCount = attentionCount(q.data?.items ?? [], q.data?.counts.question ?? 0, openAssessments.length);
  const shortcuts = attentionShortcuts(q.data?.counts.question ?? 0, foundationQ.data?.items);
  const shownNeeds = showAllNeeds ? needsItems : needsItems.slice(0, TOP);
  const shownAssessments = showAllNeeds
    ? openAssessments
    : openAssessments.slice(0, Math.max(0, TOP - shownNeeds.length));

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <header className="space-y-2 pt-2">
        <h1 className="type-hero text-foreground">Let's work</h1>
        <p className="text-base text-muted-foreground sm:text-lg">
          {loaded?.running
            ? "We're working our magic and currently applying"
            : "Opportunities are waiting for you. Press start to begin"}
        </p>
      </header>

      <section
        aria-label="ApplyNow status"
        className="glass-card space-y-4 rounded-3xl border border-border p-5 sm:p-6"
      >
        {journeyPending ? (
          <p
            className="flex min-h-6 items-center gap-2.5 text-base text-muted-foreground"
            aria-busy="true"
          >
            <span className="size-2.5 rounded-full bg-muted-foreground" aria-hidden="true" />…
          </p>
        ) : journeyError || !loaded ? (
          <button
            type="button"
            onClick={() => onRetryJourney?.()}
            className="min-h-11 text-left text-base font-medium text-warning underline"
          >
            Status unknown — Retry
          </button>
        ) : (
          <p
            role="status"
            className="flex items-center gap-2.5 text-base text-foreground sm:text-lg"
          >
            <span
              className={`size-2.5 shrink-0 rounded-full ${busy ? "bg-primary motion-safe:animate-pulse" : loaded.running ? "bg-success motion-safe:animate-pulse" : loaded.canStart ? "bg-primary" : "bg-warning"}`}
              aria-hidden="true"
            />
            {busy === "start"
              ? "Starting ApplyNow…"
              : busy === "stop"
                ? "Stopping ApplyNow…"
                : statusWords(loaded)}
          </p>
        )}
        {loaded ? (
          loaded.running ? (
            <Button
              type="button"
              variant="outline"
              className="h-16 w-full rounded-2xl text-lg font-semibold"
              onClick={() => setConfirmStop(true)}
            >
              <Square className="size-5 fill-current" aria-hidden="true" /> Stop
            </Button>
          ) : (
            <Button
              type="button"
              className="start-glow h-16 w-full rounded-[20px] text-lg font-semibold hover:brightness-110 motion-reduce:transition-none"
              disabled={busy !== null}
              aria-busy={busy === "start"}
              aria-describedby={!loaded.canStart ? "home-setup" : undefined}
              onClick={() => {
                // Not ready yet: the button stays pressable and takes the person to what is missing.
                if (!loaded.canStart) {
                  document.getElementById("home-setup")?.scrollIntoView({ behavior: "smooth", block: "center" });
                  (document.getElementById("home-setup-first") ?? document.getElementById("home-setup-continue"))?.focus();
                  return;
                }
                void setOn(true);
              }}
            >
              {busy === "start" ? (
                <Loader2 className="size-6 animate-spin motion-reduce:animate-none" aria-hidden="true" />
              ) : (
                <Play className="size-6 fill-current" aria-hidden="true" />
              )}{" "}
              {busy === "start" ? "Starting…" : "Start"}
            </Button>
          )
        ) : (
          <div
            className="h-16 w-full animate-pulse rounded-2xl bg-muted motion-reduce:animate-none"
            aria-hidden="true"
          />
        )}
        <p className="text-center text-sm text-muted-foreground">
          We'll take care of the rest, wherever supported.
        </p>
        <NowRow
          sent={stats.data ? sentToday(stats.data, tz) : null}
          waiting={q.data ? needsCount : null}
          onShowWaiting={showWaiting}
        />
        {loaded && !loaded.running && unmet.length > 0 ? (
          <div id="home-setup" className="space-y-2 border-t border-border pt-3">
            <p className="text-sm font-medium">Before the first application:</p>
            {/* Each item with the one control that puts it right, on Home where it can be (setup-fixes.tsx). */}
            <SetupFixes unmet={unmet} />
            {setupOpen ? (
              <Button asChild variant="outline" className="min-h-11">
                <Link id="home-setup-continue" to="/onboarding">Continue setup</Link>
              </Button>
            ) : null}
          </div>
        ) : loaded && toAdd.length > 0 ? (
          <div className="space-y-2 border-t border-border pt-3 text-sm">
            <p className="text-muted-foreground">Almost there: you keep running while you add these.</p>
            {/* The exact fix for each, as before START (setup-fixes.tsx); never a generic Settings page. */}
            <SetupFixes unmet={unmet.filter((p) => p.key === "preferences" || p.key === "confirm")} />
          </div>
        ) : null}
        {refusal ? (
          <ul role="alert" className="list-disc space-y-1 pl-5 text-sm text-destructive">
            {refusal.map((why) => (
              <li key={why}>{why}</li>
            ))}
          </ul>
        ) : null}
      </section>
      {/* While running: the three stages of what ApplyNow is doing now (start-progress.tsx). */}
      {loaded?.running ? <StartProgress /> : null}
      <Dialog open={confirmStop} onOpenChange={setConfirmStop}>
        <DialogContent className="max-h-[90dvh] overflow-y-auto">
          <DialogTitle>Stop ApplyNow?</DialogTitle>
          <DialogDescription>{loaded?.stopSays ?? ""}</DialogDescription>
          <div className="flex flex-wrap gap-2">
            <Button
              type="button"
              variant="outline"
              className="min-h-11"
              onClick={() => setConfirmStop(false)}
            >
              Cancel
            </Button>
            <Button
              type="button"
              className="min-h-11"
              disabled={busy !== null}
              aria-busy={busy === "stop"}
              onClick={() => void setOn(false)}
            >
              {busy === "stop" ? (
                <Loader2 className="size-4 animate-spin motion-reduce:animate-none" aria-hidden="true" />
              ) : null}
              {busy === "stop" ? "Stopping…" : "Stop"}
            </Button>
          </div>
        </DialogContent>
      </Dialog>

      <HomeTiles stats={stats.data ?? null} range={range} />
      <ProgressCard
        stats={stats.data ?? null}
        range={range}
        onRange={setRange}
        pending={stats.isPending}
        error={stats.error}
        onRetry={() => void stats.refetch()}
      />

      <section aria-labelledby="home-needs" className="space-y-3">
        <div className="flex items-baseline justify-between gap-2">
          <h2 id="home-needs" tabIndex={-1} className="scroll-mt-24 text-lg font-semibold text-foreground outline-none">
            Needs your attention{q.data ? ` (${needsCount})` : ""}
          </h2>
          {needsCount > TOP ? (
            <Button
              type="button"
              variant="link"
              className="min-h-11 px-0"
              aria-expanded={showAllNeeds}
              onClick={() => setShowAllNeeds((v) => !v)}
            >
              {showAllNeeds ? "Show fewer" : "See all"}
            </Button>
          ) : null}
        </div>
        {shortcuts.resolveAll || shortcuts.confirmOnce ? (
          <div className="grid gap-2 sm:grid-cols-2">
            {shortcuts.resolveAll ? (
              <AttentionLink
                to="/applications"
                hash="resolve-all"
                title="Resolve all"
                note="Answer what your profile and resume support, then resume applying"
              />
            ) : null}
            {shortcuts.confirmOnce ? (
              <AttentionLink
                to="/review"
                hash="confirm-these-once"
                title="Confirm these once"
                note="A few facts only you can confirm; each lets applications go"
              />
            ) : null}
          </div>
        ) : null}
        {q.isPending ? (
          <div aria-busy="true" className="space-y-2">
            {[0, 1].map((i) => (
              <div
                key={i}
                className="h-16 animate-pulse rounded-2xl bg-muted motion-reduce:animate-none"
              />
            ))}
          </div>
        ) : q.error ? (
          <ErrorLine error={q.error} onRetry={() => void q.refetch()} />
        ) : needsCount === 0 ? (
          <p className="glass-card rounded-2xl border border-border p-4 text-sm text-muted-foreground">
            Nothing needs you right now. You'll be told at once about an interview, an assessment, a
            deadline or an offer.
          </p>
        ) : (
          <div className="space-y-2">
            {shownNeeds.map((item, index) => (
              <NeedsItemCard
                key={`${item.kind}-${item.assessmentId ?? item.noticeId ?? item.jobId ?? index}`}
                item={item}
                onDone={done}
                onNotice={actNotice}
              />
            ))}
            {shownAssessments.map((row) => (
              <article
                key={row.id}
                className="glass-card flex items-start gap-3 rounded-2xl border border-border p-4 text-sm"
              >
                <ClipboardList className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden="true" />
                <div className="min-w-0 flex-1 space-y-2">
                  <div>
                    <p className="break-words font-medium">
                      Assessment: {row.job?.title ?? "from an employer"}
                    </p>
                    <p className="break-words text-xs text-muted-foreground">
                      {[
                        row.job?.company,
                        row.due_text ? `due ${row.due_text}` : "no deadline given",
                      ]
                        .filter(Boolean)
                        .join(" · ")}
                    </p>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {row.link && row.link.startsWith("https://") ? (
                      <Button asChild className="min-h-11">
                        <a href={row.link} target="_blank" rel="noopener noreferrer">
                          Open
                        </a>
                      </Button>
                    ) : null}
                    <Button
                      type="button"
                      variant="outline"
                      className="min-h-11"
                      onClick={() => void finishAssessment(row.id, "done")}
                    >
                      I've done it
                    </Button>
                    <Button
                      type="button"
                      variant="outline"
                      className="min-h-11"
                      onClick={() => void finishAssessment(row.id, "not_needed")}
                    >
                      Not needed
                    </Button>
                  </div>
                </div>
              </article>
            ))}
            {assessmentsQ.error ? (
              <ErrorLine error={assessmentsQ.error} onRetry={() => void assessmentsQ.refetch()} />
            ) : null}
          </div>
        )}
      </section>

      <section aria-labelledby="home-activity" className="space-y-3">
        <h2 id="home-activity" className="text-lg font-semibold text-foreground">
          Recent activity
        </h2>
        {q.isPending || q.error ? null : activityItems.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            {loaded?.running
              ? "Nothing sent in the last 14 days yet. ApplyNow works every hour."
              : "Nothing sent in the last 14 days."}
          </p>
        ) : (
          <>
            <ul className="glass-card divide-y divide-border rounded-2xl border border-border">
              {activityItems.slice(0, recent).map((item, index) => {
                const Icon = ICONS[item.kind];
                return (
                  <li
                    key={`${item.kind}-${item.jobId ?? index}`}
                    className="flex min-h-11 items-start gap-3 px-4 py-3"
                  >
                    <Icon
                      className="mt-0.5 size-4 shrink-0 text-muted-foreground"
                      aria-hidden="true"
                    />
                    <p className="min-w-0 flex-1 break-words text-sm text-foreground">
                      {activitySentence(item)}
                    </p>
                    {item.at ? (
                      <span className="shrink-0 text-xs text-muted-foreground">
                        {relTime(item.at)} ago
                      </span>
                    ) : null}
                  </li>
                );
              })}
            </ul>
            {activityItems.length > recent ? (
              <Button
                type="button"
                variant="link"
                className="min-h-11 px-0"
                onClick={() => setRecent(recent + 20)}
              >
                Show more
              </Button>
            ) : null}
          </>
        )}
      </section>

      {q.data && q.data.applyYourself > 0 ? (
        <section className="glass-card space-y-3 rounded-2xl border border-border p-3">
          <Button
            type="button"
            variant="ghost"
            aria-expanded={applyYourselfOpen}
            className="h-auto min-h-11 w-full justify-between whitespace-normal px-2 text-left"
            onClick={() => setApplyYourselfOpen((v) => !v)}
          >
            <span className="break-words text-sm font-medium">
              Job boards: {q.data.applyYourself} to apply to yourself (optional)
            </span>
            <span className="text-xs text-muted-foreground">
              {applyYourselfOpen ? "Hide" : "Show"}
            </span>
          </Button>
          {applyYourselfOpen ? <ApplyYourselfCard /> : null}
        </section>
      ) : null}

    </div>
  );
}

function NeedsItemCard({
  item,
  onDone,
  onNotice,
}: {
  item: FeedItem;
  onDone: (jobId: string, outcome: "applied" | "not_applying") => Promise<void>;
  onNotice: (id: string, how: "done" | "dismiss") => Promise<void>;
}) {
  const Icon = ICONS[item.kind];
  // A short verb on the button; the explanation is the line above it.
  const verb =
    item.kind === "question" || item.kind === "more_info"
      ? "Answer"
      : item.kind === "message"
        ? "Reply"
        : item.kind === "interview"
          ? "Prepare"
          : "Open";
  const external = Boolean(item.link && /^https:\/\//i.test(item.link));
  const urgent = item.urgent === true;
  const action = (label: string, to: "/inbox" | "/review") => (
    <Button asChild className="h-auto min-h-11 max-w-full whitespace-normal">
      <Link to={to}>{label}</Link>
    </Button>
  );
  const outside = (label: string, href: string) => (
    <Button asChild className="h-auto min-h-11 max-w-full whitespace-normal">
      <a href={href} target="_blank" rel="noopener noreferrer">
        {label}
      </a>
    </Button>
  );
  return (
    <article
      className={`glass-card flex min-h-14 items-start gap-3 rounded-2xl border border-border p-4 ${urgent ? "border-l-4 border-l-primary" : ""}`}
    >
      <Icon className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden="true" />
      <div className="min-w-0 flex-1 space-y-2">
        <div className="flex flex-wrap items-center gap-2">
          {urgent ? (
            <span className="rounded-full border border-primary px-2 py-0.5 text-xs font-medium text-primary">
              Needs you now
            </span>
          ) : null}
          <h3 className="break-words text-sm font-medium">{item.title}</h3>
        </div>
        {urgent && item.dueText ? (
          <p className="break-words text-xs text-warning">By {item.dueText}</p>
        ) : null}
        {item.employer ? (
          <p className="break-words text-xs text-muted-foreground">{item.employer}</p>
        ) : null}
        {item.at ? <p className="text-xs text-muted-foreground">{relTime(item.at)} ago</p> : null}
        {item.action ? (
          <p className="break-words text-xs text-muted-foreground">{item.action}</p>
        ) : null}
        {item.action ? (
          <div className="flex flex-wrap gap-2">
            {urgent ? (
              external && item.link ? (
                outside(verb, item.link)
              ) : (
                action(verb, "/inbox")
              )
            ) : item.kind === "uncertain" && item.jobId ? (
              <ReconsiderControl jobId={item.jobId} label="Check" />
            ) : item.kind === "question" || item.kind === "more_info" ? (
              action(verb, "/review")
            ) : item.kind === "message" || item.kind === "interview" || item.kind === "offer" ? (
              action(verb, "/inbox")
            ) : item.kind === "assessment" ? (
              external && item.link ? (
                outside(verb, item.link)
              ) : item.link === "/inbox" ? (
                action(verb, "/inbox")
              ) : null
            ) : external && item.link ? (
              outside(verb, item.link)
            ) : null}
            {item.kind === "interview" ? (
              <Button asChild variant="outline" className="min-h-11">
                <Link to="/practice">Practise</Link>
              </Button>
            ) : null}
          </div>
        ) : null}
        {urgent && item.noticeId ? (
          <div className="flex flex-wrap gap-2">
            <Button
              type="button"
              variant="outline"
              className="min-h-11"
              onClick={() => void onNotice(item.noticeId ?? "", "done")}
            >
              Done
            </Button>
            <Button
              type="button"
              variant="outline"
              className="min-h-11"
              onClick={() => void onNotice(item.noticeId ?? "", "dismiss")}
            >
              Dismiss
            </Button>
          </div>
        ) : null}
        {item.kind === "handoff" && item.jobId ? (
          <>
            <div className="flex flex-wrap gap-2">
              <Button
                type="button"
                variant="outline"
                className="min-h-11"
                onClick={() => void onDone(item.jobId ?? "", "applied")}
              >
                I applied
              </Button>
              <Button
                type="button"
                variant="outline"
                className="min-h-11"
                onClick={() => void onDone(item.jobId ?? "", "not_applying")}
              >
                Not applying
              </Button>
            </div>
            <p className="text-xs text-muted-foreground">
              Pass the check yourself on the employer's site; ApplyNow never gets round it.
            </p>
          </>
        ) : null}
      </div>
    </article>
  );
}

/** "Right now" in the status card: today's sends and what waits on the person, apart from History. */
function NowRow({
  sent,
  waiting,
  onShowWaiting,
}: {
  sent: number | null;
  waiting: number | null;
  onShowWaiting?: () => void;
}) {
  return (
    <div className="border-t border-border pt-3">
      <h2
        id="home-now"
        className="text-xs font-medium uppercase tracking-[0.08em] text-muted-foreground"
      >
        Right now
      </h2>
      <dl className="mt-2 grid grid-cols-2 gap-3">
        <div className="min-w-0">
          <dt className="text-xs text-muted-foreground">Sent today</dt>
          <dd className="text-2xl font-semibold tabular-nums text-foreground">
            {sent === null ? <span className="text-muted-foreground">…</span> : sent.toLocaleString()}
          </dd>
        </div>
        <div className="min-w-0">
          <dt className="text-xs text-muted-foreground">Waiting on you</dt>
          <dd
            className={`text-2xl font-semibold tabular-nums ${waiting ? "text-warning" : "text-foreground"}`}
          >
            {waiting === null ? (
              <span className="text-muted-foreground">…</span>
            ) : waiting > 0 && onShowWaiting ? (
              // Tim (5 Dec): "8 needs you, but where?" The number takes the person to the list itself.
              <a
                href="#home-needs"
                onClick={(e) => {
                  e.preventDefault();
                  onShowWaiting();
                }}
                className="inline-flex min-h-11 items-baseline gap-2 rounded-md underline-offset-4 hover:underline focus-visible:underline"
                aria-label={`${waiting.toLocaleString()} waiting on you: show them`}
              >
                {waiting.toLocaleString()}
                <span className="text-sm font-medium">See them</span>
              </a>
            ) : (
              waiting.toLocaleString()
            )}
          </dd>
        </div>
      </dl>
    </div>
  );
}

/** One shortcut row in Needs your attention. */
function AttentionLink({ to, hash, title, note }: { to: "/applications" | "/review"; hash: string; title: string; note: string }) {
  return (
    <Link
      to={to}
      hash={hash}
      className="glass-card flex min-h-14 items-center gap-3 rounded-2xl px-4 py-3 transition-colors duration-200 hover:bg-accent"
    >
      <span className="min-w-0 flex-1">
        <span className="block text-sm font-semibold">{title}</span>
        <span className="block text-xs text-muted-foreground">{note}</span>
      </span>
      <ChevronRight className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
    </Link>
  );
}

