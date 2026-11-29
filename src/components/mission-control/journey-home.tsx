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
import type { JourneyResult } from "@/lib/journey.server";
import { relTime, useRealtimeInvalidate } from "@/hooks/use-mission-control";
import { Cursor, ErrorLine } from "./async-state";
import { ResumeUpload } from "./resume-upload";
import { SearchEssentials } from "./search-essentials";
import { ProfileBlock } from "./settings-controls";
import { ReviewCard } from "./review-card";
import { GmailSettings } from "./gmail-settings";
import { ReconsiderControl } from "./reconsider-control";
import { DiscoveryCard } from "./discovery-card";
import { ApplyYourselfCard } from "./apply-yourself-card";

export function JourneyHome() {
  const load = useServerFn(getJourney);
  const q = useQuery({ queryKey: ["journey"], queryFn: () => load(), refetchInterval: 60_000, refetchOnWindowFocus: true });
  useRealtimeInvalidate("jobs", [["jobs"], ["activity"], ["journey"]]);
  useRealtimeInvalidate("emails", [["emails"], ["activity"]]);
  if (q.isPending) return <Cursor />;
  if (q.error) return <ErrorLine error={q.error} onRetry={() => void q.refetch()} />;
  return <div className="space-y-6">
    <h1 className="text-xl font-medium">ApplyNow</h1>
    {q.data.running ? <ActivityHome journey={q.data} /> : <Onboarding journey={q.data} retry={() => void q.refetch()} />}
    <ApplyYourselfCard />
    <DiscoveryCard />
  </div>;
}
function Onboarding({ journey, retry }: { journey: JourneyResult; retry: () => void }) {
  const qc = useQueryClient(); const switchRunning = useServerFn(setAutopilotRunning);
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});
  const [busy, setBusy] = useState(false);
  const [refusal, setRefusal] = useState<{ said: string; unmet: string[] } | null>(null);
  const settings = useQuery({ queryKey: ["settings"], queryFn: async () => {
    const [p, s] = await Promise.all([supabase.from("profile").select("*").eq("id", 1).single(), supabase.from("search_config").select("*").eq("id", 1).single()]);
    if (p.error) throw p.error; if (s.error) throw s.error;
    return { profile: p.data, search: s.data };
  } });
  const current = journey.steps.find((step) => step.current);
  async function start() {
    setBusy(true); setRefusal(null);
    try {
      const result = await switchRunning({ data: { on: true } });
      if (!result.ok) setRefusal({ said: result.said, unmet: result.unmet.map((p) => p.why) });
      else await Promise.all(["journey", "activity", "start", "autopilot"].map((key) => qc.invalidateQueries({ queryKey: [key] })));
    } catch (error) { setRefusal({ said: error instanceof Error ? error.message : "Could not start.", unmet: [] }); }
    finally { setBusy(false); }
  }
  return <div className="mx-auto max-w-md space-y-3 px-4">
    <p className="text-sm">Step {current?.n ?? 6} of 6</p>
    <div className="grid h-1.5 grid-cols-6 gap-1" aria-label="Onboarding progress">{journey.steps.map((step) => <span key={step.key} className={step.done ? "bg-success" : "bg-border"} />)}</div>
    {journey.steps.map((step) => {
      const open = expanded[step.key] ?? step.current;
      return <section key={step.key} className="min-w-0 border border-border bg-card">
        <Button variant="ghost" className="h-auto min-h-14 w-full justify-between whitespace-normal px-3 text-left" aria-expanded={open} onClick={() => setExpanded({ ...expanded, [step.key]: !open })}>
          <span className="font-medium">{step.label}</span>{step.done ? <Check aria-label="done" className="size-4 shrink-0 text-success" /> : null}
        </Button>
        {open ? <div className="min-w-0 space-y-3 border-t border-border p-3">
          <p className="break-words text-sm text-muted-foreground">{step.detail}</p>
          {step.missing.length ? <ul className="list-disc pl-4 text-xs">{step.missing.map((missing) => <li key={missing}>{missing}</li>)}</ul> : null}
          {step.key === "account" && !step.done ? <Button variant="outline" onClick={retry}>Check again</Button> : null}
          {step.key === "email" ? <GmailSettings /> : null}
          {["resume", "preferences", "confirm"].includes(step.key) ? settings.isPending ? <Cursor /> : settings.error ? <ErrorLine error={settings.error} onRetry={() => void settings.refetch()} /> : <>
            {step.key === "resume" ? <ResumeUpload open initial={settings.data.profile} /> : null}
            {step.key === "preferences" ? <SearchEssentials open initial={settings.data.search} profile={settings.data.profile} /> : null}
            {step.key === "confirm" ? <><ProfileBlock contactOnly initial={settings.data.profile} /><ReviewCard /></> : null}
          </> : null}
          {step.key === "start" ? <>
            <ul className="space-y-2 text-sm">{journey.preconditions.map((p) => <li key={p.key} className="flex items-start gap-2">{p.met ? <Check className="mt-0.5 size-4 shrink-0 text-success" /> : <X className="mt-0.5 size-4 shrink-0 text-warning" />}<span className="break-words">{p.why}</span></li>)}</ul>
            <Button className="min-h-14 w-full" disabled={!journey.canStart || busy} onClick={() => void start()}>START</Button>
            {refusal ? <div role="alert" className="space-y-2 text-sm text-destructive"><p>{refusal.said}</p><ul className="list-disc pl-4">{refusal.unmet.map((why) => <li key={why}>{why}</li>)}</ul></div> : null}
            <p className="text-xs text-muted-foreground">{journey.startSays}</p>
          </> : null}
          {step.key !== "start" && step.key !== "account" ? <Link to={step.to} className="inline-block min-h-11 py-3 text-xs text-primary underline">Do this on the full page</Link> : null}
        </div> : null}
      </section>;
    })}
  </div>;
}
const ICONS = { sent: Send, confirmed: MailCheck, question: CircleHelp, handoff: ExternalLink, uncertain: TriangleAlert, message: Mail, assessment: ClipboardList, interview: Calendar, offer: Award };
function ActivityHome({ journey }: { journey: JourneyResult }) {
  const qc = useQueryClient(); const load = useServerFn(getActivity); const stop = useServerFn(setAutopilotRunning); const handled = useServerFn(recordHandledMyself);
  const q = useQuery({ queryKey: ["activity"], queryFn: () => load({ data: { days: 14, limit: 100 } }), refetchInterval: 60_000, refetchOnWindowFocus: true });
  const [limit, setLimit] = useState(20); const [confirmStop, setConfirmStop] = useState(false); const [busy, setBusy] = useState(false);
  async function stopNow() {
    setBusy(true);
    try { const result = await stop({ data: { on: false } }); toast(result.said); setConfirmStop(false); await Promise.all(["journey", "activity", "autopilot"].map((key) => qc.invalidateQueries({ queryKey: [key] }))); }
    catch (error) { toast.error(error instanceof Error ? error.message : "Could not stop."); }
    finally { setBusy(false); }
  }
  async function done(jobId: string, outcome: "applied" | "not_applying") {
    try { const result = await handled({ data: { jobId, outcome } }); toast(result.said); await q.refetch(); void qc.invalidateQueries({ queryKey: ["jobs"] }); }
    catch (error) { toast.error(error instanceof Error ? error.message : "Could not record this."); }
  }
  return <div className="space-y-4">
    <div className="flex items-center justify-between border-y border-border py-3"><span className="text-sm text-success">● Running</span><Button variant="outline" onClick={() => setConfirmStop(true)}>STOP</Button></div>
    <Dialog open={confirmStop} onOpenChange={setConfirmStop}><DialogContent><DialogTitle>Stop Autopilot?</DialogTitle><DialogDescription>{journey.stopSays}</DialogDescription><div className="flex gap-2"><Button variant="outline" onClick={() => setConfirmStop(false)}>Cancel</Button><Button disabled={busy} onClick={() => void stopNow()}>STOP</Button></div></DialogContent></Dialog>
    {q.isPending ? <div aria-busy="true" className="space-y-3">{[0, 1, 2].map((i) => <div key={i} className="h-14 animate-pulse bg-muted" />)}</div> : q.error ? <ErrorLine error={q.error} onRetry={() => void q.refetch()} /> : <>
      <div className="grid grid-cols-3 gap-3">{[["Sent", q.data.counts.sent], ["Confirmed", q.data.counts.confirmed], ["Needs you", q.data.needsYou]].map(([label, count]) => <div key={String(label)}><div className="text-3xl font-medium">{count}</div><div className="text-sm">{label}</div><div className="text-xs text-muted-foreground">last 14 days</div></div>)}</div>
      {q.data.needsYou === 0 ? <p className="text-sm text-muted-foreground">Nothing needs you. You will get an email for an interview, an assessment or an offer.</p> : null}
      <div className="divide-y divide-border">{q.data.items.slice(0, limit).map((item, index) => {
        const Icon = ICONS[item.kind]; const external = item.link && /^https:\/\//i.test(item.link);
        return <article key={`${item.kind}-${item.jobId ?? index}`} className="flex min-h-14 items-start gap-3 py-4">
          <Icon className="mt-1 size-4 shrink-0 text-primary" />
          <div className="min-w-0 flex-1 space-y-2"><h2 className="break-words text-sm font-medium">{item.title}</h2>{item.employer ? <p className="break-words text-xs text-muted-foreground">{item.employer}</p> : null}{item.at ? <p className="text-xs text-muted-foreground">{relTime(item.at)}</p> : null}
            {item.needsYou && item.action ? <>
              {item.kind === "uncertain" && item.jobId ? <ReconsiderControl jobId={item.jobId} label={item.action} /> : item.kind === "question" ? <Button asChild className="h-auto min-h-11 max-w-full whitespace-normal"><Link to="/review">{item.action}</Link></Button> : ["message", "interview", "offer"].includes(item.kind) ? <Button asChild className="h-auto min-h-11 max-w-full whitespace-normal"><Link to="/inbox">{item.action}</Link></Button> : external && item.link ? <Button asChild className="h-auto min-h-11 max-w-full whitespace-normal"><a href={item.link} target="_blank" rel="noopener noreferrer">{item.action}</a></Button> : null}
              {item.kind === "handoff" && item.jobId ? <><div className="flex flex-wrap gap-2"><Button variant="outline" onClick={() => void done(item.jobId ?? "", "applied")}>I applied</Button><Button variant="outline" onClick={() => void done(item.jobId ?? "", "not_applying")}>Not applying</Button></div><p className="text-xs text-muted-foreground">Pass the check yourself on the employer's site; we never get round it.</p></> : null}
            </> : null}
          </div>
        </article>;
      })}</div>
      {q.data.items.length > limit ? <Button variant="outline" onClick={() => setLimit(limit + 20)}>Show more</Button> : null}
    </>}
  </div>;
}