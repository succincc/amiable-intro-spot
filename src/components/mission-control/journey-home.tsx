import { useState } from "react";
import { Link } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Check, X, Send, MailCheck, CircleHelp, ExternalLink, TriangleAlert, Mail, ClipboardList, Calendar, Award } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { supabase } from "@/integrations/supabase/client";
import { getJourney, getActivity, setAutopilotRunning, recordHandledMyself } from "@/lib/journey.functions";
import { setNoticeHandled } from "@/lib/notices.functions";
import { listAssessments, setAssessmentDone } from "@/lib/assessments.functions";
import type { JourneyResult } from "@/lib/journey.server";
import { relTime, useRealtimeInvalidate, useStats } from "@/hooks/use-mission-control";
import { Cursor, ErrorLine } from "./async-state";
import { ResumeUpload } from "./resume-upload";
import { SearchEssentials } from "./search-essentials";
import { ProfileBlock } from "./settings-controls";
import { ReviewCard } from "./review-card";
import { GmailSettings } from "./gmail-settings";
import { ReconsiderControl } from "./reconsider-control";
import { ApplyYourselfCard } from "./apply-yourself-card";
import { RejectionsCard } from "./rejections-card";
import { QueueWatchCard } from "./queue-watch-card";
import { FoundationCard } from "./foundation-card";
import { US_SPONSORSHIP_Q, US_WORK_AUTH_Q, WorkAuthQuestions } from "./work-auth-questions";

export function JourneyHome({ gmailBanner = null }: { gmailBanner?: { ok: boolean; text: string } | null }) {
  const load = useServerFn(getJourney);
  const q = useQuery({ queryKey: ["journey"], queryFn: () => load(), refetchInterval: 60_000, refetchOnWindowFocus: true });
  const stats = useStats();
  useRealtimeInvalidate("jobs", [["jobs"], ["activity"], ["journey"], ["stats"]]);
  useRealtimeInvalidate("emails", [["emails"], ["activity"]]);
  if (q.isPending) return <div aria-busy="true" className="mx-auto max-w-[28rem] space-y-3 px-4">{[0, 1, 2, 3].map((i) => <div key={i} className="h-16 animate-pulse bg-muted" />)}</div>;
  if (q.isError || !q.data) {
    return (
      <div role="alert" className="border border-destructive/50 px-3 py-2 text-sm text-destructive">
        <button type="button" onClick={() => void q.refetch()} className="text-left underline">
          Status unknown — Retry
        </button>
      </div>
    );
  }
  const hasSent = stats.data ? stats.data.applied + stats.data.interviews + stats.data.offers + stats.data.rejected > 0 : false;
  return <div className="space-y-6">
    {q.data.running || hasSent ? (
      <ActivityHome journey={q.data} journeyPending={q.isPending} journeyError={q.isError} onRetryJourney={() => void q.refetch()} />
    ) : (
      <Onboarding journey={q.data} gmailBanner={gmailBanner} retry={() => void q.refetch()} />
    )}
  </div>;
}

const SETUP_STEPS = [
  { key: "resume" as const, num: 1, title: "1. Upload your resume" },
  { key: "email" as const, num: 2, title: "2. Connect your email" },
  { key: "preferences" as const, num: 3, title: "3. Choose your preferences" },
  { key: "confirm" as const, num: 4, title: "4. Confirm your information" },
] as const;

function Onboarding({ journey, gmailBanner, retry }: { journey: JourneyResult; gmailBanner: { ok: boolean; text: string } | null; retry: () => void }) {
  const qc = useQueryClient(); const switchRunning = useServerFn(setAutopilotRunning);
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});
  const [resumeHold, setResumeHold] = useState(false);
  const [busy, setBusy] = useState(false);
  const [refusal, setRefusal] = useState<{ said: string; unmet: string[] } | null>(null);
  const settings = useQuery({ queryKey: ["settings"], queryFn: async () => {
    const [p, s] = await Promise.all([supabase.from("profile").select("*").eq("id", 1).single(), supabase.from("search_config").select("*").eq("id", 1).single()]);
    if (p.error) throw p.error; if (s.error) throw s.error;
    return { profile: p.data, search: s.data };
  } });
  const byKey = new Map(journey.steps.map((s) => [s.key, s]));
  const accountStep = byKey.get("account");

  if (accountStep && !accountStep.done) {
    return (
      <div className="mx-auto max-w-[28rem] space-y-3 px-4">
        <section className="space-y-3 border border-border bg-card p-4">
          <p className="break-words text-sm">{accountStep.detail}</p>
          <Button type="button" variant="outline" className="min-h-11" onClick={retry}>Check again</Button>
        </section>
      </div>
    );
  }

  const stepStates = SETUP_STEPS.map((def) => {
    const s = byKey.get(def.key);
    const done = Boolean(s?.done);
    return { ...def, step: s, done };
  });
  const firstUndone = stepStates.find((s) => !s.done);
  const confirmMissing = byKey.get("confirm")?.missing ?? [];
  const missingAuth = confirmMissing.includes(US_WORK_AUTH_Q) || journey.preconditions.some((p) => !p.met && p.why.includes(US_WORK_AUTH_Q));
  const missingSponsor = confirmMissing.includes(US_SPONSORSHIP_Q) || journey.preconditions.some((p) => !p.met && p.why.includes(US_SPONSORSHIP_Q));

  async function start() {
    setBusy(true); setRefusal(null);
    try {
      const result = await switchRunning({ data: { on: true } });
      if (!result.ok) setRefusal({ said: result.said, unmet: result.unmet.map((p) => p.why) });
      else await Promise.all(["journey", "activity", "start", "autopilot"].map((key) => qc.invalidateQueries({ queryKey: [key] })));
    } catch (error) { setRefusal({ said: error instanceof Error ? error.message : "Could not start.", unmet: [] }); }
    finally { setBusy(false); }
  }
  return (
    <div className="mx-auto max-w-[28rem] space-y-3 px-4">
      <p className="text-sm font-medium">{firstUndone ? `Step ${firstUndone.num} of 4` : "Ready to start"}</p>
      <div className="grid h-1.5 grid-cols-4 gap-1" aria-label="Setup progress">
        {stepStates.map((s) => <span key={s.key} className={s.done ? "bg-success" : "bg-border"} />)}
      </div>
      {stepStates.map(({ key, title, step, done }) => {
        const open = expanded[key] ?? (firstUndone?.key === key);
        const missing = step?.missing ?? [];
        return (
          <section key={key} className="min-w-0 border border-border bg-card">
            <Button type="button" variant="ghost" className="h-auto min-h-14 w-full justify-between whitespace-normal px-3 py-3 text-left" aria-expanded={open}
              onClick={() => setExpanded({ ...expanded, [key]: !open })}>
              <span className="min-w-0 flex-1 space-y-0.5">
                <span className="block font-medium">{title}</span>
                {step?.detail ? <span className="block break-words text-xs font-normal text-muted-foreground">{step.detail}</span> : null}
              </span>
              {done ? <Check aria-label="done" className="size-4 shrink-0 text-success" /> : null}
            </Button>
            {open ? (
              <div className="min-w-0 space-y-3 border-t border-border p-3">
                {missing.length ? (
                  <ul className="list-disc pl-4 text-xs text-muted-foreground">
                    {missing.map((m) => <li key={m} className="break-words">{m}</li>)}
                  </ul>
                ) : null}
                {key === "email" ? (
                  <>
                    {gmailBanner ? <p role="status" className={`break-words text-xs ${gmailBanner.ok ? "text-success" : "text-warning"}`}>{gmailBanner.text}</p> : null}
                    <GmailSettings />
                    <p className="break-words text-xs text-muted-foreground">
                      ApplyNow reads this mailbox for receipts, verification codes and employers' replies, sends replies you approve, and checks when you are free. It asks Google for: read, send, your address, and calendar free/busy.
                    </p>
                  </>
                ) : null}
                {["resume", "preferences", "confirm"].includes(key) ? (
                  settings.isPending ? <Cursor /> : settings.error ? <ErrorLine error={settings.error} onRetry={() => void settings.refetch()} /> : (
                    <>
                      {key === "resume" ? (
                        <div className="space-y-3">
                          <ResumeUpload
                            open
                            initial={settings.data.profile}
                            onUploaded={() => {
                              setResumeHold(true);
                              setExpanded((prev) => ({ ...prev, resume: true }));
                            }}
                          />
                          {resumeHold ? (
                            <Button
                              type="button"
                              className="min-h-11"
                              onClick={() => {
                                setResumeHold(false);
                                const nextKey = firstUndone && firstUndone.key !== "resume" ? firstUndone.key : "email";
                                setExpanded((prev) => ({ ...prev, resume: false, [nextKey]: true }));
                              }}
                            >
                              Continue
                            </Button>
                          ) : null}
                        </div>
                      ) : null}
                      {key === "preferences" ? (
                        <SearchEssentials
                          key={`titles-${settings.data.search.titles?.length ?? 0}`}
                          open
                          onboarding
                          initial={settings.data.search}
                          profile={settings.data.profile}
                        />
                      ) : null}
                      {key === "confirm" ? (
                        <div className="space-y-4">
                          <ProfileBlock contactOnly initial={settings.data.profile} />
                          <ReviewCard mode="setup" />
                        </div>
                      ) : null}
                    </>
                  )
                ) : null}
              </div>
            ) : null}
          </section>
        );
      })}

      <FoundationCard />

      <section className="min-w-0 space-y-3 border border-border bg-card p-4">
        <h2 className="text-sm font-medium">START</h2>
        <ul className="space-y-2 text-sm">
          {journey.preconditions.map((p) => (
            <li key={p.key} className="flex items-start gap-2">
              {p.met ? <Check aria-label="ready" className="mt-0.5 size-4 shrink-0 text-success" /> : <X aria-label="not ready" className="mt-0.5 size-4 shrink-0 text-warning" />}
              <span className="break-words">{p.why}</span>
            </li>
          ))}
        </ul>
        {missingAuth || missingSponsor ? (
          <WorkAuthQuestions showAuthorized={missingAuth} showSponsorship={missingSponsor} />
        ) : null}
        <Button type="button" className="min-h-14 w-full" disabled={!journey.canStart || busy} onClick={() => void start()}>
          {busy ? "starting…" : "START"}
        </Button>
        {refusal ? (
          <div role="alert" className="space-y-2 text-sm text-destructive">
            <p>{refusal.said}</p>
            {refusal.unmet.length ? <ul className="list-disc pl-4">{refusal.unmet.map((why) => <li key={why}>{why}</li>)}</ul> : null}
          </div>
        ) : null}
        <p className="break-words text-xs text-muted-foreground">{journey.startSays}</p>
      </section>
    </div>
  );
}
const ICONS = { sent: Send, confirmed: MailCheck, question: CircleHelp, handoff: ExternalLink, uncertain: TriangleAlert, message: Mail, assessment: ClipboardList, interview: Calendar, offer: Award };
const BOOKED_KIND: Record<string, string> = { in_person: "in person", phone: "phone", virtual: "video" };

function ActivityHome({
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
  const qc = useQueryClient(); const load = useServerFn(getActivity); const stop = useServerFn(setAutopilotRunning); const handled = useServerFn(recordHandledMyself); const handleNotice = useServerFn(setNoticeHandled); const loadAssessments = useServerFn(listAssessments); const markAssessment = useServerFn(setAssessmentDone);
  const q = useQuery({ queryKey: ["activity"], queryFn: () => load({ data: { days: 14, limit: 100 } }), refetchInterval: 60_000, refetchOnWindowFocus: true });
  const assessmentsQ = useQuery({ queryKey: ["assessments"], queryFn: () => loadAssessments(), refetchInterval: 60_000, refetchOnWindowFocus: true });
  const [limit, setLimit] = useState(20); const [confirmStop, setConfirmStop] = useState(false); const [busy, setBusy] = useState(false); const [applyYourselfOpen, setApplyYourselfOpen] = useState(false);
  async function stopNow() {
    setBusy(true);
    try {
      const result = await stop({ data: { on: false } });
      if (!result.ok) {
        toast.error(result.said);
        return;
      }
      toast(result.said);
      setConfirmStop(false);
      await Promise.all(["journey", "activity", "autopilot"].map((key) => qc.invalidateQueries({ queryKey: [key] })));
    }
    catch (error) { toast.error(error instanceof Error ? error.message : "Could not stop."); }
    finally { setBusy(false); }
  }
  async function startAgain() {
    setBusy(true);
    try {
      const result = await stop({ data: { on: true } });
      if (!result.ok) toast.error(result.said);
      else {
        toast(result.said);
        await Promise.all(["journey", "activity", "start", "autopilot"].map((key) => qc.invalidateQueries({ queryKey: [key] })));
      }
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not start.");
    } finally {
      setBusy(false);
    }
  }
  async function done(jobId: string, outcome: "applied" | "not_applying") {
    try { const result = await handled({ data: { jobId, outcome } }); toast(result.said); await q.refetch(); void qc.invalidateQueries({ queryKey: ["jobs"] }); }
    catch (error) { toast.error(error instanceof Error ? error.message : "Could not record this."); }
  }
  async function actNotice(id: string, how: "done" | "dismiss") {
    try { const result = await handleNotice({ data: { id, how } }); toast(result.said); await q.refetch(); void qc.invalidateQueries({ queryKey: ["notices"] }); }
    catch (error) { toast.error(error instanceof Error ? error.message : "Could not update notice."); }
  }
  async function finishAssessment(id: string, what: "done" | "not_needed") {
    try {
      const result = await markAssessment({ data: { id, what } });
      toast(result.said);
      await Promise.all([qc.invalidateQueries({ queryKey: ["assessments"] }), qc.invalidateQueries({ queryKey: ["activity"] })]);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not update assessment.");
    }
  }

  const openAssessments = (assessmentsQ.data?.rows ?? []).filter((row) => row.status === "invited" || row.status === "reminded");
  const showAssessments = openAssessments.length > 0;
  const needsItems = (q.data?.items ?? []).filter((item) => item.needsYou && !(showAssessments && item.kind === "assessment"));
  const activityItems = (q.data?.items ?? []).filter((item) => !item.needsYou);
  const offerItems = needsItems.filter((item) => item.kind === "offer");
  const loadedJourney = !journeyPending && !journeyError ? journey : undefined;
  const unmetPreconditions = (loadedJourney?.preconditions ?? []).filter((p) => !p.met);

  return (
    <div className="space-y-6">
      <div className="space-y-3 border-y border-border py-3">
        <div className="flex items-center justify-between">
          {journeyPending ? (
            <span className="text-sm font-medium text-muted-foreground">…</span>
          ) : journeyError || !loadedJourney ? (
            <button
              type="button"
              onClick={() => onRetryJourney?.()}
              className="text-left text-sm font-medium text-warning underline"
            >
              Status unknown — Retry
            </button>
          ) : loadedJourney.running ? (
            <>
              <span className="text-sm font-medium text-success">● Running</span>
              <Button type="button" variant="outline" className="min-h-14 px-6" onClick={() => setConfirmStop(true)}>STOP</Button>
            </>
          ) : (
            <>
              <span className="text-sm font-medium text-muted-foreground">Stopped</span>
              <Button type="button" className="min-h-14 px-6" disabled={busy || !loadedJourney.canStart} onClick={() => void startAgain()}>
                {busy ? "starting…" : "START"}
              </Button>
            </>
          )}
        </div>
        {loadedJourney && !loadedJourney.running && !loadedJourney.canStart && unmetPreconditions.length > 0 ? (
          <div className="space-y-2">
            <ul className="space-y-2 text-sm">
              {unmetPreconditions.map((p) => (
                <li key={p.key} className="flex items-start gap-2">
                  <X aria-label="not ready" className="mt-0.5 size-4 shrink-0 text-warning" />
                  <span className="break-words">{p.why}</span>
                </li>
              ))}
            </ul>
            <Link to="/settings" className="inline-block text-sm text-primary underline">
              Open Settings
            </Link>
          </div>
        ) : null}
      </div>
      <Dialog open={confirmStop} onOpenChange={setConfirmStop}>
        <DialogContent className="max-h-[90dvh] overflow-y-auto">
          <DialogTitle>Stop Autopilot?</DialogTitle>
          <DialogDescription>{loadedJourney?.stopSays ?? ""}</DialogDescription>
          <div className="flex flex-wrap gap-2">
            <Button type="button" variant="outline" className="min-h-11" onClick={() => setConfirmStop(false)}>Cancel</Button>
            <Button type="button" className="min-h-11" disabled={busy} onClick={() => void stopNow()}>STOP</Button>
          </div>
        </DialogContent>
      </Dialog>

      {q.isPending ? (
        <div aria-busy="true" className="space-y-3">{[0, 1, 2].map((i) => <div key={i} className="h-14 animate-pulse bg-muted" />)}</div>
      ) : q.error ? (
        <ErrorLine error={q.error} onRetry={() => void q.refetch()} />
      ) : (
        <>
          {needsItems.length > 0 ? (
            <section className="space-y-3">
              <h2 className="text-sm font-medium">Needs you ({needsItems.length})</h2>
              <div className="space-y-2">
                {needsItems.map((item, index) => {
                  const Icon = ICONS[item.kind];
                  const external = Boolean(item.link && /^https:\/\//i.test(item.link));
                  const urgent = item.urgent === true;
                  return (
                    <article key={`${item.kind}-${item.assessmentId ?? item.noticeId ?? item.jobId ?? index}`}
                      className={`flex min-h-14 items-start gap-3 border border-border bg-card p-3 ${urgent ? "border-l-4 border-l-primary bg-primary/5" : ""}`}>
                      <Icon className="mt-1 size-4 shrink-0 text-primary" aria-hidden="true" />
                      <div className="min-w-0 flex-1 space-y-2">
                        <div className="flex flex-wrap items-center gap-2">
                          {urgent ? <span className="border border-primary px-1.5 py-0.5 text-xs font-medium text-primary">Needs you now</span> : null}
                          <h3 className="break-words text-sm font-medium">{item.title}</h3>
                        </div>
                        {urgent && item.dueText ? <p className="break-words text-xs text-warning">By {item.dueText}</p> : null}
                        {item.employer ? <p className="break-words text-xs text-muted-foreground">{item.employer}</p> : null}
                        {item.at ? <p className="text-xs text-muted-foreground">{relTime(item.at)}</p> : null}
                        {item.kind === "assessment" ? <p className="text-xs text-muted-foreground">Yours to take.</p> : null}
                        {item.action ? (
                          <div className="flex flex-wrap gap-2">
                            {urgent ? (
                              external && item.link
                                ? <Button asChild className="h-auto min-h-11 max-w-full whitespace-normal"><a href={item.link} target="_blank" rel="noopener noreferrer">{item.action}</a></Button>
                                : <Button asChild className="h-auto min-h-11 max-w-full whitespace-normal"><Link to="/inbox">{item.action}</Link></Button>
                            ) : item.kind === "uncertain" && item.jobId ? (
                              <ReconsiderControl jobId={item.jobId} label={item.action} />
                            ) : item.kind === "question" ? (
                              <Button asChild className="h-auto min-h-11 max-w-full whitespace-normal"><Link to="/review">{item.action}</Link></Button>
                            ) : item.kind === "message" || item.kind === "interview" || item.kind === "offer" ? (
                              <Button asChild className="h-auto min-h-11 max-w-full whitespace-normal"><Link to="/inbox">{item.action}</Link></Button>
                            ) : item.kind === "assessment" ? (
                              external && item.link
                                ? <Button asChild className="h-auto min-h-11 max-w-full whitespace-normal"><a href={item.link} target="_blank" rel="noopener noreferrer">{item.action}</a></Button>
                                : item.link === "/inbox"
                                  ? <Button asChild className="h-auto min-h-11 max-w-full whitespace-normal"><Link to="/inbox">{item.action}</Link></Button>
                                  : null
                            ) : external && item.link ? (
                              <Button asChild className="h-auto min-h-11 max-w-full whitespace-normal"><a href={item.link} target="_blank" rel="noopener noreferrer">{item.action}</a></Button>
                            ) : null}
                            {item.kind === "interview" ? (
                              <Button asChild variant="outline" className="min-h-11"><Link to="/practice">Practise</Link></Button>
                            ) : null}
                          </div>
                        ) : null}
                        {urgent && item.noticeId ? (
                          <div className="flex flex-wrap gap-2">
                            <Button type="button" variant="outline" className="min-h-11" onClick={() => void actNotice(item.noticeId ?? "", "done")}>Done</Button>
                            <Button type="button" variant="outline" className="min-h-11" onClick={() => void actNotice(item.noticeId ?? "", "dismiss")}>Dismiss</Button>
                          </div>
                        ) : null}
                        {item.kind === "handoff" && item.jobId ? (
                          <>
                            <div className="flex flex-wrap gap-2">
                              <Button type="button" variant="outline" className="min-h-11" onClick={() => void done(item.jobId ?? "", "applied")}>I applied</Button>
                              <Button type="button" variant="outline" className="min-h-11" onClick={() => void done(item.jobId ?? "", "not_applying")}>Not applying</Button>
                            </div>
                            <p className="text-xs text-muted-foreground">Pass the check yourself on the employer's site; we never get round it.</p>
                          </>
                        ) : null}
                      </div>
                    </article>
                  );
                })}
              </div>
            </section>
          ) : (
            <p className="text-sm text-muted-foreground">
              Nothing needs you. You will be told at once about an interview request, a link to pick a time, a deadline, an assessment or an offer.
            </p>
          )}

          <section className="space-y-2">
            <div className="grid grid-cols-3 gap-3">
              <div>
                <div className="text-3xl font-medium">{q.data.counts.sent}</div>
                <div className="text-sm">Sent</div>
                <div className="text-xs text-muted-foreground">by ApplyNow, last 14 days</div>
              </div>
              <div>
                <div className="text-3xl font-medium">{q.data.counts.confirmed}</div>
                <div className="text-sm">Confirmed</div>
                <div className="text-xs text-muted-foreground">by the employer</div>
              </div>
              <div>
                <div className="text-3xl font-medium">{q.data.needsYou}</div>
                <div className="text-sm">Needs you</div>
              </div>
            </div>
            {q.data.byYou.sent > 0 ? (
              <p className="text-xs text-muted-foreground">
                You applied yourself: {q.data.byYou.sent} ({q.data.byYou.confirmed} confirmed)
              </p>
            ) : null}
            {q.data.alreadyThere > 0 ? (
              <p className="text-xs text-muted-foreground">
                Already with the employer when we looked: {q.data.alreadyThere}
              </p>
            ) : null}
          </section>

          {q.data.booked.length > 0 || q.data.counts.interview > 0 ? (
            <section className="space-y-3">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-sm font-medium">Interviews</h2>
                <Button asChild variant="outline" className="min-h-11"><Link to="/practice">Practise</Link></Button>
              </div>
              {q.data.booked.length > 0 ? (
                <div className="divide-y divide-border border border-border bg-card">
                  {q.data.booked.map((b, i) => (
                    <div key={`${b.jobId ?? i}-${b.start}`} className="space-y-1 p-3 text-sm">
                      <p className="font-medium">
                        {new Date(b.start).toLocaleString()}
                        {b.kind ? ` · ${BOOKED_KIND[b.kind] ?? b.kind}` : ""}
                      </p>
                      {b.title ? <p className="break-words">{b.title}</p> : null}
                      {b.employer ? <p className="break-words text-xs text-muted-foreground">{b.employer}</p> : null}
                    </div>
                  ))}
                </div>
              ) : null}
            </section>
          ) : null}

          {assessmentsQ.isPending ? (
            <div aria-busy="true" className="h-14 animate-pulse bg-muted" />
          ) : assessmentsQ.error ? (
            <ErrorLine error={assessmentsQ.error} onRetry={() => void assessmentsQ.refetch()} />
          ) : showAssessments ? (
            <section className="space-y-3">
              <h2 className="text-sm font-medium">Assessments ({openAssessments.length})</h2>
              <div className="divide-y divide-border border border-border bg-card">
                {openAssessments.map((row) => (
                  <div key={row.id} className="min-w-0 space-y-2 p-3 text-sm">
                    <p className="break-words font-medium">{row.job?.title ?? "Assessment"}</p>
                    {row.job?.company ? <p className="break-words text-xs text-muted-foreground">{row.job.company}</p> : null}
                    <p className="break-words text-xs text-muted-foreground">{row.due_text ? `Due ${row.due_text}` : "No deadline given"}</p>
                    <div className="flex flex-wrap gap-2">
                      {row.link && row.link.startsWith("https://") ? (
                        <Button asChild className="h-auto min-h-11 max-w-full whitespace-normal">
                          <a href={row.link} target="_blank" rel="noopener noreferrer">Open</a>
                        </Button>
                      ) : null}
                      <Button type="button" variant="outline" className="min-h-11" onClick={() => void finishAssessment(row.id, "done")}>I've done it</Button>
                      <Button type="button" variant="outline" className="min-h-11" onClick={() => void finishAssessment(row.id, "not_needed")}>Not needed</Button>
                    </div>
                  </div>
                ))}
              </div>
            </section>
          ) : null}

          {q.data.counts.offer > 0 && offerItems.length > 0 ? (
            <section className="space-y-2">
              <h2 className="text-sm font-medium">Offers</h2>
              <div className="divide-y divide-border border border-border bg-card">
                {offerItems.map((item, i) => (
                  <div key={`${item.jobId ?? i}`} className="flex flex-wrap items-center justify-between gap-2 p-3 text-sm">
                    <div className="min-w-0 flex-1">
                      <p className="break-words font-medium">{item.title}</p>
                      {item.employer ? <p className="break-words text-xs text-muted-foreground">{item.employer}</p> : null}
                    </div>
                    <Button asChild variant="outline" className="min-h-11"><Link to="/inbox">Open in Inbox</Link></Button>
                  </div>
                ))}
              </div>
            </section>
          ) : null}

          {q.data.applyYourself > 0 ? (
            <section className="space-y-3 border border-border bg-card p-3">
              <Button type="button" variant="ghost" aria-expanded={applyYourselfOpen}
                className="h-auto min-h-11 w-full justify-between whitespace-normal px-2 text-left"
                onClick={() => setApplyYourselfOpen((v) => !v)}>
                <span className="break-words text-sm font-medium">
                  Job boards: {q.data.applyYourself} to apply to yourself (optional)
                </span>
                <span className="text-xs text-muted-foreground">{applyYourselfOpen ? "Hide" : "Show"}</span>
              </Button>
              {applyYourselfOpen ? <ApplyYourselfCard /> : null}
            </section>
          ) : null}

          <RejectionsCard />

          <QueueWatchCard />

          <section className="space-y-3">
            <h2 className="text-sm font-medium">Activity</h2>
            {activityItems.length === 0 ? (
              <p className="text-sm text-muted-foreground">
                {loadedJourney?.running === true
                  ? "Nothing sent in the last 14 days yet. Rounds run every hour."
                  : loadedJourney?.running === false
                    ? "Nothing sent in the last 14 days. Autopilot is stopped."
                    : "Nothing sent in the last 14 days."}
              </p>
            ) : (
              <>
                <div className="divide-y divide-border">
                  {activityItems.slice(0, limit).map((item, index) => {
                    const Icon = ICONS[item.kind];
                    return (
                      <article key={`${item.kind}-${item.assessmentId ?? item.noticeId ?? item.jobId ?? index}`} className="flex min-h-11 items-start gap-3 py-3">
                        <Icon className="mt-1 size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
                        <div className="min-w-0 flex-1 space-y-0.5">
                          <h3 className="break-words text-sm font-medium">{item.title}</h3>
                          {item.employer ? <p className="break-words text-xs text-muted-foreground">{item.employer}</p> : null}
                          {item.at ? <p className="text-xs text-muted-foreground">{relTime(item.at)}</p> : null}
                        </div>
                      </article>
                    );
                  })}
                </div>
                {activityItems.length > limit ? (
                  <Button type="button" variant="outline" className="min-h-11" onClick={() => setLimit(limit + 20)}>Show more</Button>
                ) : null}
              </>
            )}
          </section>
        </>
      )}
    </div>
  );
}