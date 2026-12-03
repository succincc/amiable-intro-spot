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
  Mail,
  MailCheck,
  Pause,
  Play,
  Send,
  TriangleAlert,
  X,
} from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { getActivity, recordHandledMyself, setAutopilotRunning } from "@/lib/journey.functions";
import { setNoticeHandled } from "@/lib/notices.functions";
import { listAssessments, setAssessmentDone } from "@/lib/assessments.functions";
import type { FeedItem } from "@/lib/journey";
import type { JourneyResult } from "@/lib/journey.server";
import type { Range } from "@/lib/homestats";
import { relTime } from "@/hooks/use-mission-control";
import { ErrorLine } from "./async-state";
import { ReconsiderControl } from "./reconsider-control";
import { ApplyYourselfCard } from "./apply-yourself-card";
import { RejectionsCard } from "./rejections-card";
import { HomeStatsSection } from "./home-stats";

// Home once ApplyNow has started (GENESIS, GEN-PANEL): START/STOP with the
// status in words, setup readiness, what needs the person (the top three, then
// the rest), the Applications / Interviews / Offers tiles and charts for a
// chosen period (getHomeStats), interviews booked, assessments, offers, recent
// activity in plain sentences, and the signature. Technical diagnostics are
// the owner's, in Admin (getOwnerDiagnostics), never here.

const ICONS = {
  sent: Send,
  confirmed: MailCheck,
  question: CircleHelp,
  handoff: ExternalLink,
  uncertain: TriangleAlert,
  message: Mail,
  assessment: ClipboardList,
  interview: Calendar,
  offer: Award,
};
const BOOKED_KIND: Record<string, string> = {
  in_person: "in person",
  phone: "phone",
  virtual: "video",
};
const TOP = 3;

/** An activity item as a sentence: "Applied to Data Analyst at Acme, confirmed by the employer". */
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
  const q = useQuery({
    queryKey: ["activity"],
    queryFn: () => load({ data: { days: 14, limit: 100 } }),
    refetchInterval: 60_000,
    refetchOnWindowFocus: true,
  });
  const assessmentsQ = useQuery({
    queryKey: ["assessments"],
    queryFn: () => loadAssessments(),
    refetchInterval: 60_000,
    refetchOnWindowFocus: true,
  });
  const [range, setRange] = useState<Range>("7d");
  const [limit, setLimit] = useState(10);
  const [showAllNeeds, setShowAllNeeds] = useState(false);
  const [confirmStop, setConfirmStop] = useState(false);
  const [busy, setBusy] = useState(false);
  const [refusal, setRefusal] = useState<string[] | null>(null);
  const [applyYourselfOpen, setApplyYourselfOpen] = useState(false);

  const refresh = (keys: string[]) =>
    Promise.all(keys.map((key) => qc.invalidateQueries({ queryKey: [key] })));
  async function setOn(on: boolean) {
    setBusy(true);
    setRefusal(null);
    try {
      const result = await switchRunning({ data: { on } });
      if (!result.ok) {
        if (result.unmet.length) setRefusal(result.unmet.map((p) => p.why));
        else toast.error(result.said);
        return;
      }
      toast(result.said);
      setConfirmStop(false);
      await refresh(["journey", "activity", "start", "autopilot", "homeStats"]);
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : on ? "Could not start." : "Could not stop.",
      );
    } finally {
      setBusy(false);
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
  const toAdd = loaded?.stillToAdd ?? [];
  const needsCount = needsItems.length + openAssessments.length;

  return (
    <div className="space-y-8">
      {/* 1. START / STOP with the status in words. */}
      <section
        aria-labelledby="home-status"
        className="rounded-2xl border bg-card p-5 text-card-foreground shadow-sm"
      >
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="min-w-0 space-y-1">
            <h2 id="home-status" className="text-sm font-medium text-muted-foreground">
              ApplyNow
            </h2>
            {journeyPending ? (
              <p className="text-xl font-semibold text-muted-foreground" aria-busy="true">
                …
              </p>
            ) : journeyError || !loaded ? (
              <button
                type="button"
                onClick={() => onRetryJourney?.()}
                className="min-h-11 text-left text-base font-medium text-warning underline"
              >
                Status unknown — Retry
              </button>
            ) : loaded.running ? (
              <p className="flex items-center gap-2 text-xl font-semibold text-foreground">
                <span
                  className="size-2.5 rounded-full bg-success motion-safe:animate-pulse"
                  aria-hidden="true"
                />
                Running: applying for you
              </p>
            ) : (
              <p className="flex items-center gap-2 text-xl font-semibold text-foreground">
                <span className="size-2.5 rounded-full bg-muted-foreground" aria-hidden="true" />
                Stopped: nothing is being sent
              </p>
            )}
          </div>
          {loaded ? (
            loaded.running ? (
              <Button
                type="button"
                variant="outline"
                size="lg"
                className="min-h-14 px-8 text-base"
                onClick={() => setConfirmStop(true)}
              >
                <Pause className="size-5" aria-hidden="true" /> STOP
              </Button>
            ) : (
              <Button
                type="button"
                size="lg"
                className="min-h-14 px-8 text-base"
                disabled={busy || !loaded.canStart}
                onClick={() => void setOn(true)}
              >
                <Play className="size-5" aria-hidden="true" /> {busy ? "Starting…" : "START"}
              </Button>
            )
          ) : null}
        </div>
        {loaded && !loaded.running && unmet.length > 0 ? (
          <ul className="mt-4 space-y-2 text-sm">
            {unmet.map((p) => (
              <li key={p.key} className="flex items-start gap-2">
                <X aria-label="not ready" className="mt-0.5 size-4 shrink-0 text-warning" />
                <span className="break-words">{p.why}</span>
              </li>
            ))}
          </ul>
        ) : null}
        {refusal ? (
          <ul role="alert" className="mt-3 list-disc space-y-1 pl-5 text-sm text-destructive">
            {refusal.map((why) => (
              <li key={why}>{why}</li>
            ))}
          </ul>
        ) : null}
      </section>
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
              disabled={busy}
              onClick={() => void setOn(false)}
            >
              STOP
            </Button>
          </div>
        </DialogContent>
      </Dialog>

      {/* 2. Setup readiness: one line and Continue. */}
      {loaded && (toAdd.length > 0 || (!loaded.running && unmet.length > 0)) ? (
        <section
          aria-label="Setup"
          className="flex flex-wrap items-center justify-between gap-3 rounded-xl border bg-muted/40 p-4"
        >
          <p className="min-w-0 flex-1 text-sm text-foreground">
            {toAdd.length > 0
              ? `Your setup is almost complete: add ${toAdd.slice(0, 2).join(" and ")}${toAdd.length > 2 ? ", and more" : ""}.`
              : "A few things are needed before ApplyNow can start."}
          </p>
          <Button asChild className="min-h-11">
            <Link to="/settings">Continue</Link>
          </Button>
        </section>
      ) : null}

      {/* 3. Needs your attention: the count and the top three. */}
      <section aria-labelledby="home-needs" className="space-y-3">
        <h2 id="home-needs" className="text-lg font-semibold text-foreground">
          Needs your attention{q.data ? ` (${needsCount})` : ""}
        </h2>
        {q.isPending ? (
          <div aria-busy="true" className="space-y-2">
            {[0, 1, 2].map((i) => (
              <div key={i} className="h-16 animate-pulse rounded-xl bg-muted" />
            ))}
          </div>
        ) : q.error ? (
          <ErrorLine error={q.error} onRetry={() => void q.refetch()} />
        ) : needsItems.length === 0 && openAssessments.length === 0 ? (
          <p className="rounded-xl border bg-card p-4 text-sm text-muted-foreground">
            Nothing needs you. You will be told at once about an interview request, a link to pick a
            time, a deadline, an assessment or an offer.
          </p>
        ) : (
          <div className="space-y-2">
            {(showAllNeeds ? needsItems : needsItems.slice(0, TOP)).map((item, index) => (
              <NeedsItemCard
                key={`${item.kind}-${item.assessmentId ?? item.noticeId ?? item.jobId ?? index}`}
                item={item}
                onDone={done}
                onNotice={actNotice}
              />
            ))}
            {needsItems.length > TOP ? (
              <Button
                type="button"
                variant="outline"
                className="min-h-11"
                aria-expanded={showAllNeeds}
                onClick={() => setShowAllNeeds((v) => !v)}
              >
                {showAllNeeds ? "Show fewer" : `Show all ${needsItems.length}`}
              </Button>
            ) : null}
            {assessmentsQ.error ? (
              <ErrorLine error={assessmentsQ.error} onRetry={() => void assessmentsQ.refetch()} />
            ) : null}
            {openAssessments.length > 0 ? (
              <div className="divide-y rounded-xl border bg-card">
                {openAssessments.map((row) => (
                  <div key={row.id} className="min-w-0 space-y-2 p-4 text-sm">
                    <div className="flex items-start gap-3">
                      <ClipboardList
                        className="mt-0.5 size-4 shrink-0 text-primary"
                        aria-hidden="true"
                      />
                      <div className="min-w-0 space-y-0.5">
                        <p className="break-words font-medium">
                          Assessment: {row.job?.title ?? "from an employer"}
                        </p>
                        {row.job?.company ? (
                          <p className="break-words text-xs text-muted-foreground">
                            {row.job.company}
                          </p>
                        ) : null}
                        <p className="break-words text-xs text-muted-foreground">
                          {row.due_text ? `Due ${row.due_text}` : "No deadline given"}. Yours to
                          take.
                        </p>
                      </div>
                    </div>
                    <div className="flex flex-wrap gap-2 pl-7">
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
                ))}
              </div>
            ) : null}
          </div>
        )}
      </section>

      {/* 4 and 5. Tiles and charts for the chosen period. */}
      <HomeStatsSection range={range} onRange={setRange} />

      {q.data && q.data.booked.length > 0 ? (
        <section aria-labelledby="home-booked" className="space-y-3">
          <div className="flex items-center justify-between gap-2">
            <h2 id="home-booked" className="text-lg font-semibold text-foreground">
              Interviews booked
            </h2>
            <Button asChild variant="outline" className="min-h-11">
              <Link to="/practice">Practise</Link>
            </Button>
          </div>
          <div className="divide-y rounded-xl border bg-card">
            {q.data.booked.map((b, i) => (
              <div key={`${b.jobId ?? i}-${b.start}`} className="space-y-1 p-4 text-sm">
                <p className="font-medium">
                  {new Date(b.start).toLocaleString()}
                  {b.kind ? ` · ${BOOKED_KIND[b.kind] ?? b.kind}` : ""}
                </p>
                {b.title ? <p className="break-words">{b.title}</p> : null}
                {b.employer ? (
                  <p className="break-words text-xs text-muted-foreground">{b.employer}</p>
                ) : null}
              </div>
            ))}
          </div>
        </section>
      ) : null}

      {q.data && q.data.applyYourself > 0 ? (
        <section className="space-y-3 rounded-xl border bg-card p-3">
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

      <RejectionsCard />

      {/* 6. Recent activity, in plain sentences. */}
      <section aria-labelledby="home-activity" className="space-y-3">
        <h2 id="home-activity" className="text-lg font-semibold text-foreground">
          Recent activity
        </h2>
        {q.isPending ? null : q.error ? null : activityItems.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            {loaded?.running === true
              ? "Nothing sent in the last 14 days yet. ApplyNow works every hour."
              : loaded?.running === false
                ? "Nothing sent in the last 14 days. ApplyNow is stopped."
                : "Nothing sent in the last 14 days."}
          </p>
        ) : (
          <>
            <ul className="divide-y rounded-xl border bg-card">
              {activityItems.slice(0, limit).map((item, index) => {
                const Icon = ICONS[item.kind];
                return (
                  <li
                    key={`${item.kind}-${item.jobId ?? index}`}
                    className="flex min-h-11 items-start gap-3 p-3"
                  >
                    <Icon
                      className="mt-0.5 size-4 shrink-0 text-muted-foreground"
                      aria-hidden="true"
                    />
                    <div className="min-w-0 flex-1">
                      <p className="break-words text-sm text-foreground">
                        {activitySentence(item)}
                      </p>
                      {item.at ? (
                        <p className="text-xs text-muted-foreground">{relTime(item.at)} ago</p>
                      ) : null}
                    </div>
                  </li>
                );
              })}
            </ul>
            {activityItems.length > limit ? (
              <Button
                type="button"
                variant="outline"
                className="min-h-11"
                onClick={() => setLimit(limit + 20)}
              >
                Show more
              </Button>
            ) : null}
          </>
        )}
      </section>

      {/* 7. The signature. */}
      <HomeFooter />
    </div>
  );
}

export function HomeFooter() {
  return (
    <footer className="flex flex-wrap items-center justify-between gap-2 border-t pt-4 text-xs text-muted-foreground">
      <span>Powered by Powerhouse-grade technology.</span>
      <a
        href="/about"
        className="inline-flex min-h-11 items-center underline-offset-4 hover:underline"
      >
        About ApplyNow
      </a>
    </footer>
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
      className={`flex min-h-14 items-start gap-3 rounded-xl border bg-card p-4 ${urgent ? "border-l-4 border-l-primary" : ""}`}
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
          <div className="flex flex-wrap gap-2">
            {urgent ? (
              external && item.link ? (
                outside(item.action, item.link)
              ) : (
                action(item.action, "/inbox")
              )
            ) : item.kind === "uncertain" && item.jobId ? (
              <ReconsiderControl jobId={item.jobId} label={item.action} />
            ) : item.kind === "question" ? (
              action(item.action, "/review")
            ) : item.kind === "message" || item.kind === "interview" || item.kind === "offer" ? (
              action(item.action, "/inbox")
            ) : item.kind === "assessment" ? (
              external && item.link ? (
                outside(item.action, item.link)
              ) : item.link === "/inbox" ? (
                action(item.action, "/inbox")
              ) : null
            ) : external && item.link ? (
              outside(item.action, item.link)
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
