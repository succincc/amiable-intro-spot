import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Check, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { supabase } from "@/integrations/supabase/client";
import { getJourney, setAutopilotRunning } from "@/lib/journey.functions";
import type { JourneyResult } from "@/lib/journey.server";
import { useRealtimeInvalidate, useStats } from "@/hooks/use-mission-control";
import { Cursor, ErrorLine } from "./async-state";
import { ResumeUpload } from "./resume-upload";
import { SearchEssentials } from "./search-essentials";
import { ProfileBlock } from "./settings-controls";
import { ReviewCard } from "./review-card";
import { GmailSettings } from "./gmail-settings";
import { HomeDashboard } from "./home-dashboard";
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
  // Home is always the redesigned Home (certification, 3 Dec): before the first START the setup steps are the
  // "Before the first application" list inside the Start card, each linking to where it is done. The older
  // step-by-step page (Onboarding below) is no longer shown; /onboarding and Settings hold every step.
  void hasSent;
  return <div className="space-y-6">
    {gmailBanner ? <p role="status" className={`glass rounded-2xl px-4 py-3 text-sm ${gmailBanner.ok ? "text-success" : "text-warning"}`}>{gmailBanner.text}</p> : null}
    <HomeDashboard journey={q.data} journeyPending={q.isPending} journeyError={q.isError} onRetryJourney={() => void q.refetch()} />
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
              {done ? <Check aria-label="Done" className="size-4 shrink-0 text-success" /> : null}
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
              {p.met ? <Check aria-label="Ready" className="mt-0.5 size-4 shrink-0 text-success" /> : <X aria-label="Not ready" className="mt-0.5 size-4 shrink-0 text-warning" />}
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
