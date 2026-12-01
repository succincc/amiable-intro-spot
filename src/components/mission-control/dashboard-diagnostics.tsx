import { useEffect, useState, type ReactNode } from "react";
import { Link } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";

import { Btn, Cursor, Empty, ErrorLine, Section, inputCls } from "@/components/mission-control/async-state";
import { EmploymentTypeTags } from "@/components/mission-control/employment-types";
import { StartCard } from "@/components/mission-control/start-card";
import { RecordCard } from "@/components/mission-control/record-card";
import { CallSheet } from "@/components/mission-control/call-sheet";
import { AssessmentsCard } from "@/components/mission-control/assessments-card";
import { QuestionnaireCard } from "@/components/mission-control/questionnaire-card";
import { JobReview } from "@/components/mission-control/job-review";
import { ReconsiderControl } from "@/components/mission-control/reconsider-control";
import { PastApplicationsCard } from "@/components/mission-control/past-applications-card";
import { DiscoveryCard } from "@/components/mission-control/discovery-card";
import { DiscoverySources } from "@/components/mission-control/discovery-sources";
import { supabase } from "@/integrations/supabase/client";
import {
  relTime, clockTime,
  confirmationGap, parseDailyCap, useAutopilot, useEmailStats, useAgent, useJobsByStatus, useRealtimeInvalidate, useRuns, useStats,
} from "@/hooks/use-mission-control";
import { runApplier, runDiscovery, runScoring, runSweep } from "@/lib/engine.functions";
import { recordHandledMyself, setAutopilotRunning } from "@/lib/journey.functions";

const SYSTEM_HANDOFF_RE = /^(Ashby|BambooHR|JazzHR): handed to you unopened\./;
function systemHandoffReason(lastError: string | null | undefined): string | null {
  if (!lastError || !SYSTEM_HANDOFF_RE.test(lastError)) return null;
  const dot = lastError.indexOf(".");
  return dot >= 0 ? lastError.slice(0, dot + 1) : lastError;
}

function DiagnosticsSection({ title, children }: { title: string; children: ReactNode }) {
 return <details className="border-b border-border"><summary className="min-h-11 cursor-pointer py-3 text-sm">{title}</summary><div className="pb-4">{children}</div></details>;
}
const PIPE = [
  ["new", "new"], ["review", "review"], ["queued", "queued"], ["applied", "applied"],
  ["needs_help", "need_you"], ["interviews", "interview"], ["offers", "offer"], ["rejected", "rejected"],
] as const;
const PIPE_STATUS: Record<string, string> = { interviews: "interview", offers: "offer" };

type Log = { kind: "ok" | "err"; text: string } | null;

export function DashboardDiagnostics() {
  const qc = useQueryClient();
  const { data: agent } = useAgent();
  const stats = useStats();
  const emailStats = useEmailStats();
  const byHand = useQuery({
    queryKey: ["jobs", "by-hand-counts"],
    refetchInterval: 60_000,
    queryFn: async () => {
      const startOfToday = new Date();
      startOfToday.setHours(0, 0, 0, 0);
      const [allRes, todayRes] = await Promise.all([
        supabase.from("jobs").select("id", { count: "exact", head: true }).eq("apply_mode", "by_hand"),
        supabase.from("jobs").select("id", { count: "exact", head: true }).eq("apply_mode", "by_hand").gte("applied_at", startOfToday.toISOString()),
      ]);
      if (allRes.error) throw allRes.error;
      if (todayRes.error) throw todayRes.error;
      return { total: allRes.count ?? 0, today: todayRes.count ?? 0 };
    },
  });
  // Sixty, not ten: one sweep is eleven discovery rounds, and with ten the
  // last application run fell off the end and the page said the agent had
  // never run on a day it had sent twenty-one.
  const runs = useRuns(60);
  useRealtimeInvalidate("jobs", [["jobs"]]);
  const help = useJobsByStatus("needs_help", 50);

  const discover = useServerFn(runDiscovery);
  const score = useServerFn(runScoring);
  const apply = useServerFn(runApplier);
  const sweep = useServerFn(runSweep);
  const handled = useServerFn(recordHandledMyself);
  const [busy, setBusy] = useState<"discover" | "score" | "apply" | null>(null);
  const [log, setLog] = useState<Log>(null);
  const [dryRun, setDryRun] = useState(false);

  async function markHandled(jobId: string, outcome: "applied" | "not_applying") {
    try {
      const res = await handled({ data: { jobId, outcome } });
      toast(res.said);
      await Promise.all([
        qc.invalidateQueries({ queryKey: ["jobs"] }),
        qc.invalidateQueries({ queryKey: ["activity"] }),
        qc.invalidateQueries({ queryKey: ["stats"] }),
      ]);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Could not record this.");
    }
  }
  const lastApply = runs.data?.find((r) => r.kind === "apply");
  const lastApplyAt = lastApply?.ended_at ?? lastApply?.started_at ?? null;
  const recentApply = !!lastApplyAt && Date.now() - new Date(lastApplyAt).getTime() < 6 * 3600_000;
  const lastApplyLabel = lastApplyAt
    ? `${relTime(lastApplyAt)} ago${lastApply?.message ? `: ${lastApply.message}` : ""}`
    : "none recorded";
  const extensionLabel = agent?.online && agent.version !== "cloud-agent" ? "● online" : "○ not in use";

  async function run(kind: "discover" | "score" | "apply") {
    setBusy(kind);
    setLog(null);
    try {
      let res;
      if (kind === "apply") {
        res = await apply({ data: { max_jobs: 25, dry_run: dryRun } });
      } else {
        // Hand it to the cloud runner, so closing the app does not kill it.
        res = await sweep({ data: { only: kind === "discover" ? "discover" : "score" } });
        // If the runner is not connected, fall back to running it here. That
        // still dies if the browser navigates away, so say so rather than
        // letting it look like it simply failed.
        if (!res.ok && /not connected|workflow is not/i.test(res.message)) {
          setLog({ kind: "ok", text: `${res.message} Running here instead — keep this screen open.` });
          res = kind === "discover" ? await discover() : await score();
        }
      }
      setLog({ kind: res.ok ? "ok" : "err", text: res.message });
    } catch (e) {
      setLog({ kind: "err", text: (e as Error).message });
    } finally {
      setBusy(null);
      void qc.invalidateQueries({ queryKey: ["jobs"] });
      void qc.invalidateQueries({ queryKey: ["stats"] });
      void qc.invalidateQueries({ queryKey: ["runs"] });
    }
  }

  const s = stats.data;

  return (
    <div className="space-y-3">
      <DiagnosticsSection title="Status">
        <div className="space-y-2 text-sm">
          <div>
            <span className="text-muted-foreground">Last applying round:</span>{" "}
            <span className={recentApply ? "text-success" : "text-muted-foreground"}>{lastApplyLabel}</span>
            <span className="ml-4">queue <span className="text-cyan">{s?.queued ?? "…"}</span></span>
          </div>
          <div className="text-xs text-muted-foreground">
            Optional extension: <span className={agent?.online && agent.version !== "cloud-agent" ? "text-success" : "text-muted-foreground"}>{extensionLabel}</span>
          </div>
          <p className="text-xs text-muted-foreground">
            Optional. Applying runs on ApplyNow's servers; the extension only helps you with postings you apply to yourself (a human check or a sign-in only you can pass).
          </p>
          {!agent?.online && !recentApply && !(Number(s?.applied_today ?? 0) > 0) ? (
            <p className="border-l-2 border-warning pl-2 text-xs text-warning">
              No applications submitted yet. Press RUN APPLY, or wait for the scheduled run.
            </p>
          ) : null}
        </div>
      </DiagnosticsSection>

      <DiagnosticsSection title="Start, in detail"><StartCard /></DiagnosticsSection>
      <DiagnosticsSection title="Autopilot and daily cap"><AutopilotCard /></DiagnosticsSection>
      <DiagnosticsSection title="Your record"><RecordCard /></DiagnosticsSection>
      <DiagnosticsSection title="Questions holding up applications"><QuestionnaireCard /></DiagnosticsSection>
      <DiagnosticsSection title="Postings held for your yes"><JobReview /></DiagnosticsSection>
      <DiagnosticsSection title="Assessments"><AssessmentsCard /></DiagnosticsSection>
      <DiagnosticsSection title="Review past applications"><PastApplicationsCard /></DiagnosticsSection>

      <DiagnosticsSection title="Pipeline">
        {stats.isLoading ? <Cursor /> : stats.error ? <ErrorLine error={stats.error} onRetry={() => void stats.refetch()} /> : (
          <div className="space-y-2">
          <div className="grid grid-cols-4 gap-px border border-border bg-border sm:grid-cols-8">
            {PIPE.map(([k, label]) => (
              <Link key={k} to="/jobs" search={{ status: PIPE_STATUS[k] ?? k }} className="bg-card px-2 py-2 hover:bg-accent">
                <div className="text-xl">{s?.[k] ?? 0}</div>
                <div className="text-xs text-muted-foreground">{k === "applied" ? "applications on record" : label}</div>
              </Link>
            ))}
          </div>
          {byHand.data ? <p className="text-xs text-muted-foreground">of which applied by you: {byHand.data.total}</p> : null}
          </div>
        )}
      </DiagnosticsSection>

      <ConfirmationCard q={emailStats} byHandTotal={byHand.data?.total} />

      <DiagnosticsSection title="Today">
        <div className="space-y-2">
          <div className="grid grid-cols-3 gap-4">
            <Big n={s?.applied_today} label="applications on record" />
            <Big n={Math.max(s?.interviews ?? 0, emailStats.data?.interviews ?? 0)} label="interviews" />
            <Big n={Math.max(s?.offers ?? 0, emailStats.data?.offers ?? 0)} label="offers" />
          </div>
          {byHand.data ? <p className="text-xs text-muted-foreground">of which applied by you: {byHand.data.today}</p> : null}
        </div>
      </DiagnosticsSection>

      <DiagnosticsSection title="Run now">
        <div className="grid grid-cols-2 gap-2">
          <Btn variant="primary" disabled={!!busy} onClick={() => run("discover")}>
            {busy === "discover" ? <>running<span className="ap-cursor">_</span></> : "RUN DISCOVERY"}
          </Btn>
          <Btn variant="primary" disabled={!!busy} onClick={() => run("score")}>
            {busy === "score" ? <>running<span className="ap-cursor">_</span></> : "RUN SCORING"}
          </Btn>
          <Btn variant="primary" className="col-span-2" disabled={!!busy} onClick={() => run("apply")}>
            {busy === "apply" ? <>starting<span className="ap-cursor">_</span></> : "RUN APPLY"}
          </Btn>
          <label className="col-span-2 flex items-center gap-2 text-xs">
            <input type="checkbox" checked={dryRun} onChange={(e) => setDryRun(e.target.checked)} /> dry run
          </label>
          {dryRun ? <p className="col-span-2 text-xs text-muted-foreground">fills real forms and stops before submitting.</p> : null}
        </div>
        {log ? (
          <div className={`flex justify-between gap-2 border px-2 py-1 text-xs ${log.kind === "ok" ? "border-success/40 text-success" : "border-destructive/50 text-destructive"}`}>
            <span>{log.text}</span>
            <button onClick={() => setLog(null)} aria-label="dismiss">x</button>
          </div>
        ) : null}
        <p className="text-xs text-muted-foreground">
          Optional. Applying runs on ApplyNow's servers; the extension only helps you with postings you apply to yourself (a human check or a sign-in only you can pass). Press RUN APPLY to apply automatically on employers' own application sites (also runs hourly on autopilot).
        </p>
      </DiagnosticsSection>

      <DiagnosticsSection title={`Needs you (every reason) (${help.data?.length ?? 0})`}>
        {help.isLoading ? <Cursor /> : help.error ? <ErrorLine error={help.error} /> : !help.data?.length ? (
          <Empty>nothing needs you.</Empty>
        ) : (
          <div className="divide-y divide-border border border-border">
            {help.data.map((j) => {
              const handoffReason = systemHandoffReason(j.last_error);
              return (
                <div key={j.id} className="flex flex-wrap items-center gap-2 px-2 py-2 text-xs">
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-sm">{j.title}</div>
                    <div className="text-muted-foreground">{j.company}</div>
                    <EmploymentTypeTags types={j.employment_type} className="mt-1" />
                    {handoffReason ? (
                      <div className="break-words text-muted-foreground">{handoffReason}</div>
                    ) : j.last_error ? (
                      <div className="text-destructive">{j.last_error}</div>
                    ) : null}
                  </div>
                  <span className={`border px-1 ${tagColor(j.help_reason)}`}>
                    {handoffReason ?? (j.help_reason === "apply_yourself" ? "Apply on the job board yourself" : j.help_reason ?? "error")}
                  </span>
                  <a href={j.apply_url ?? j.url} target="_blank" rel="noreferrer" className="border border-border px-2 py-1 uppercase">open</a>
                  {handoffReason ? (
                    <>
                      <Btn onClick={() => void markHandled(j.id, "applied")}>I applied</Btn>
                      <Btn onClick={() => void markHandled(j.id, "not_applying")}>Not applying</Btn>
                    </>
                  ) : (
                    <ReconsiderControl jobId={j.id} label="done" />
                  )}
                </div>
              );
            })}
          </div>
        )}
      </DiagnosticsSection>

      <DiagnosticsSection title="Log">
        {runs.isLoading ? <Cursor /> : runs.error ? <ErrorLine error={runs.error} /> : !runs.data?.length ? (
          <Empty>no runs yet. press RUN DISCOVERY.</Empty>
        ) : (
          <div className="overflow-x-auto border border-border bg-card p-2 text-xs leading-6">
            {runs.data.slice(0, 10).map((r) => (
              <div key={r.id} className="whitespace-nowrap">
                <span className="text-muted-foreground">{clockTime(r.started_at)}</span>{"  "}
                <span className="inline-block w-16">{r.kind}</span>
                <span className={`inline-block w-14 ${r.status === "done" ? "text-success" : r.status === "error" ? "text-destructive" : "text-warning"}`}>{r.status}</span>
                <span>{r.message}</span>
              </div>
            ))}
          </div>
        )}
      </DiagnosticsSection>

      <DiagnosticsSection title="Discovery (last 14 days)"><DiscoveryCard /></DiagnosticsSection>
      <DiagnosticsSection title="Discovery sources"><DiscoverySources /></DiagnosticsSection>
      <DiagnosticsSection title="Call sheet, call rehearsal"><CallSheet /></DiagnosticsSection>
    </div>
  );
}

function Big({ n, label }: { n: number | undefined; label: string }) {
  return (
    <div>
      <div className="text-3xl">{n ?? 0}</div>
      <div className="text-[10px] text-muted-foreground">{label}</div>
    </div>
  );
}

function tagColor(r: string | null) {
  if (r === "captcha") return "border-warning/60 text-warning";
  if (r === "login") return "border-cyan/60 text-cyan";
  if (r === "unknown_question") return "border-primary/60 text-primary";
  // Not reaching the form, and reaching it without finishing it, are both
  // ordinary outcomes rather than breakages — red for everything taught the
  // eye to ignore the colour.
  if (r === "no_form" || r === "incomplete") return "border-warning/60 text-warning";
  if (r === "unconfirmed") return "border-cyan/60 text-cyan";
  // Registering is a step completed, not a failure.
  if (r === "registered") return "border-success/60 text-success";
  if (r === "email_verification") return "border-cyan/60 text-cyan";
  if (r === "dry_run") return "border-muted-foreground/60 text-muted-foreground";
  return "border-destructive/60 text-destructive";
}

function ConfirmationCard({ q, byHandTotal }: { q: ReturnType<typeof useEmailStats>; byHandTotal?: number | undefined }) {
  const sent = q.data?.applications_sent ?? 0;
  const confirmed = q.data?.applications_confirmed ?? 0;
  const gap = confirmationGap(sent, confirmed);
  return (
    <DiagnosticsSection title="Confirmation gap">
      {q.isLoading ? <Cursor /> : q.error ? <ErrorLine error={q.error} onRetry={() => q.refetch()} /> : (
        <div className={`space-y-2 border p-3 ${gap.warn ? "border-warning" : "border-border"}`}>
          <div className="grid grid-cols-2 gap-4">
            <Big n={sent} label="applications on record" />
            <div>
              <div className={`text-3xl ${gap.warn ? "text-warning" : "text-success"}`}>{confirmed}</div>
              <div className="text-xs text-muted-foreground">confirmed by employer</div>
            </div>
          </div>
          {byHandTotal !== undefined ? <p className="text-xs text-muted-foreground">of which applied by you: {byHandTotal}</p> : null}
          {gap.warn ? (
            <p className="text-xs text-warning">
              {gap.missing} applications have no confirmation email. The applier may be reporting submissions that did not land.
            </p>
          ) : null}
        </div>
      )}
    </DiagnosticsSection>
  );
}

function AutopilotCard() {
  const qc = useQueryClient();
  const switchRunning = useServerFn(setAutopilotRunning);
  const q = useAutopilot();
  const [capMode, setCapMode] = useState<"unlimited" | "limited">("unlimited");
  const [capInput, setCapInput] = useState("");
  const [savingAuto, setSavingAuto] = useState(false);
  const [capState, setCapState] = useState<{ k: "ok" | "err"; t: string } | null>(null);
  const [autoErr, setAutoErr] = useState<string | null>(null);
  const [refusal, setRefusal] = useState<{ said: string; unmet: string[] } | null>(null);

  useEffect(() => {
    if (!q.data) return;
    if (q.data.daily_cap == null) {
      setCapMode("unlimited");
      setCapInput("");
    } else {
      setCapMode("limited");
      setCapInput(String(q.data.daily_cap));
    }
  }, [q.data?.daily_cap]);

  async function toggleAutopilot(next: boolean) {
    setSavingAuto(true);
    setAutoErr(null);
    setRefusal(null);
    try {
      const res = await switchRunning({ data: { on: next } });
      if (!res.ok) {
        setRefusal({ said: res.said, unmet: res.unmet.map((u) => u.why) });
      } else {
        for (const key of ["journey", "activity", "start", "autopilot", "settings"]) {
          void qc.invalidateQueries({ queryKey: [key] });
        }
      }
    } catch (error) {
      setAutoErr(error instanceof Error ? error.message : "Could not update Autopilot.");
    } finally {
      setSavingAuto(false);
    }
  }

  async function saveCap(nextCap: number | null) {
    if (!q.data) return;
    if (nextCap === q.data.daily_cap) {
      setCapState(null);
      return;
    }
    setCapState(null);
    const { error } = await supabase.from("search_config").update({ daily_cap: nextCap }).eq("id", 1);
    if (error) {
      setCapState({ k: "err", t: error.message });
      return;
    }
    setCapState({ k: "ok", t: "saved" });
    void qc.invalidateQueries({ queryKey: ["autopilot"] });
    void qc.invalidateQueries({ queryKey: ["settings"] });
  }

  async function commitCap() {
    if (!q.data) return;
    if (capMode === "unlimited") {
      await saveCap(null);
      return;
    }
    const parsed = parseDailyCap(capInput);
    if (parsed == null) {
      setCapState({ k: "err", t: "must be a whole number from 1 to 1000" });
      return;
    }
    await saveCap(parsed);
  }

  const on = q.data?.autopilot ?? false;
  const cap = q.data?.daily_cap ?? null;
  const capLabel = cap == null ? "Unlimited" : String(cap);
  const sentToday = q.data?.applications_today ?? 0;

  return (
    <div>
      {q.isLoading ? <Cursor /> : q.error ? <ErrorLine error={q.error} onRetry={() => q.refetch()} /> : (
        <div className={`grid gap-4 border p-4 sm:grid-cols-[1fr_220px] ${on ? "border-warning bg-warning/5" : "border-border bg-card"}`}>
          <div className="space-y-2">
            <label className="flex min-h-11 cursor-pointer items-center gap-2.5 text-sm font-medium">
              <input
                type="checkbox"
                checked={on}
                disabled={savingAuto}
                onChange={(e) => void toggleAutopilot(e.target.checked)}
                className="h-4 w-4 accent-primary"
              />
              <span className={on ? "text-warning" : "text-foreground"}>apply automatically every hour</span>
            </label>
            {on ? (
              <p className="text-xs text-warning">
                Applications are being submitted without review. {sentToday} of {capLabel} sent by ApplyNow today.
              </p>
            ) : (
              <p className="text-xs text-muted-foreground">
                Nothing is submitted unless you press RUN APPLY. {sentToday} of {capLabel} sent by ApplyNow today.
              </p>
            )}
            {refusal ? (
              <div role="alert" className="space-y-1 text-xs text-destructive">
                <p>{refusal.said}</p>
                {refusal.unmet.length ? <ul className="list-disc pl-4">{refusal.unmet.map((why) => <li key={why}>{why}</li>)}</ul> : null}
              </div>
            ) : null}
            {autoErr ? <ErrorLine error={autoErr} /> : null}
          </div>

          <div className="block space-y-1.5 text-xs">
            <span className="text-muted-foreground">daily cap</span>
            <div className="space-y-1">
              <label className="flex items-center gap-2">
                <input
                  type="radio"
                  name="diag-daily-cap-mode"
                  checked={capMode === "unlimited"}
                  onChange={() => {
                    setCapMode("unlimited");
                    setCapState(null);
                    void saveCap(null);
                  }}
                />
                <span>Unlimited (recommended)</span>
              </label>
              <label className="flex items-center gap-2">
                <input
                  type="radio"
                  name="diag-daily-cap-mode"
                  checked={capMode === "limited"}
                  onChange={() => {
                    setCapMode("limited");
                    setCapState(null);
                  }}
                />
                <span>Set a daily limit</span>
              </label>
            </div>
            {capMode === "limited" ? (
              <input
                type="number"
                min={1}
                max={1000}
                step={1}
                placeholder="1–1000"
                className={inputCls}
                value={capInput}
                onChange={(e) => { setCapInput(e.target.value); setCapState(null); }}
                onBlur={() => void commitCap()}
                onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); void commitCap(); } }}
              />
            ) : null}
            <span className="block text-muted-foreground">
              Unlimited means no personal limit. How many applications go out each day still depends on how many relevant openings there are, the accuracy checks every application passes, and a fair share of the engine among everyone.
            </span>
            {capState ? (
              <span className={`block ${capState.k === "ok" ? "text-success" : "text-destructive"}`}>{capState.t}</span>
            ) : null}
          </div>
        </div>
      )}
    </div>
  );
}
