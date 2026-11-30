import { useState } from "react";
import { Link, useRouteContext } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";

import { Btn, Cursor, ErrorLine, Section } from "@/components/mission-control/async-state";
import { EmploymentTypesField, normalizeEmploymentTypes, type EmploymentTypeCode } from "@/components/mission-control/employment-types";
import { supabase } from "@/integrations/supabase/client";
import { aiKeyStatus } from "@/lib/aikey.functions";
import { setAutopilotRunning } from "@/lib/journey.functions";
import { isStarted, readyToStart, setupSteps } from "@/lib/start";

/**
 * The first thing on the dashboard: what is left to set up, one button that
 * switches the whole thing on, and — once it is on — whether anything is
 * wrong. After "start" the only mail that needs the owner is an interview,
 * an assessment or an offer.
 */
export function StartCard() {
  const qc = useQueryClient();
  const switchRunning = useServerFn(setAutopilotRunning);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [refusal, setRefusal] = useState<{ said: string; unmet: string[] } | null>(null);
  const keyStatus = useServerFn(aiKeyStatus);
  const { access } = useRouteContext({ from: "/_authenticated" });
  const q = useQuery({
    queryKey: ["start"],
    refetchInterval: 60_000,
    queryFn: async () => {
      const [p, c, m, a, r, g] = await Promise.all([
        supabase.from("profile").select("*").eq("id", 1).maybeSingle(),
        supabase.from("search_config").select("titles,employment_types,employment_unknown").eq("id", 1).maybeSingle(),
        supabase.from("email_sync").select("last_run_at").eq("id", 1).maybeSingle(),
        supabase.from("answers").select("id", { count: "exact", head: true }).eq("confirmed", false).eq("answer", ""),
        supabase.from("jobs").select("id", { count: "exact", head: true }).eq("status", "review"),
        supabase.from("google_tokens").select("connected_at,refresh_token").eq("id", 1).maybeSingle(),
      ]);
      if (p.error) throw p.error;
      // Whether a key of their own is saved; the key itself never comes here.
      const key = await keyStatus().catch(() => null);
      return {
        ownKey: key && key.ok ? key.set : undefined,
        profile: (p.data ?? null) as Record<string, unknown> | null,
        titles: c.data?.titles ?? [],
        employmentTypes: c.data?.employment_types ?? null,
        employmentUnknown: c.data?.employment_unknown ?? true,
        mailLastRun: m.data?.last_run_at ?? null,
        mailConnectedAt: g.data?.refresh_token ? (g.data.connected_at ?? null) : null,
        waiting: a.count ?? 0,
        reviewing: r.count ?? 0,
      };
    },
  });

  async function toggleRunning(on: boolean) {
    setBusy(true);
    setErr(null);
    setRefusal(null);
    try {
      const res = await switchRunning({ data: { on } });
      if (!res.ok) {
        setRefusal({ said: res.said, unmet: res.unmet.map((u) => u.why) });
      } else {
        for (const key of ["journey", "activity", "start", "autopilot", "settings"]) {
          void qc.invalidateQueries({ queryKey: [key] });
        }
      }
    } catch (error) {
      setErr(error instanceof Error ? error.message : "Could not update Autopilot.");
    } finally {
      setBusy(false);
    }
  }

  async function updateEmployment(patch: { employment_types?: EmploymentTypeCode[] | null; employment_unknown?: boolean }) {
    setBusy(true);
    setErr(null);
    const payload = {
      ...(patch.employment_types !== undefined ? { employment_types: normalizeEmploymentTypes(patch.employment_types) } : {}),
      ...(patch.employment_unknown !== undefined ? { employment_unknown: patch.employment_unknown } : {}),
    };
    const { error } = await supabase.from("search_config").update(payload).eq("id", 1);
    setBusy(false);
    if (error) return setErr(error.message);
    for (const key of ["start", "settings"]) void qc.invalidateQueries({ queryKey: [key] });
  }

  if (q.isLoading) return <Section title="start"><Cursor /></Section>;
  if (q.error || !q.data) return <Section title="start"><ErrorLine error={q.error ?? "could not read the profile"} onRetry={() => q.refetch()} /></Section>;

  const steps = setupSteps({ ...q.data, mustHaveOwnKey: access !== "owner", now: new Date() });
  const ready = readyToStart(steps);
  const on = isStarted(q.data.profile);
  const wrong = String(q.data.profile?.["health_state"] ?? "").split("\n").filter(Boolean);
  const undone = steps.filter((s) => !s.done);

  return (
    <Section title={on ? "running" : "start"}>
      <div className={`space-y-3 border p-4 ${wrong.length ? "border-destructive/60" : on ? "border-success/50 bg-success/5" : "border-primary/60 bg-card"}`}>
        {wrong.length ? (
          <div className="space-y-1 text-xs text-destructive">
            <div className="font-medium">needs a look</div>
            {wrong.map((w) => <div key={w}>- {w}</div>)}
          </div>
        ) : null}

        {on ? (
          <>
            <p className="text-sm text-success">● on. finding, applying and answering every hour.</p>
            <p className="text-xs text-muted-foreground">
              you are emailed for three things only: an interview (with the time, a brief and a calendar file), an assessment to take, and an offer. everything else is in the morning summary.
            </p>
            {undone.length ? (
              <div className="space-y-1 text-xs">
                <div className="text-muted-foreground">would make it ask you less:</div>
                {undone.map((s) => (
                  <Link key={s.key} to={s.to} className="block text-warning hover:underline">○ {s.label} <span className="text-muted-foreground">- {s.hint}</span></Link>
                ))}
              </div>
            ) : null}
            <Btn disabled={busy} onClick={() => void toggleRunning(false)}>pause</Btn>
          </>
        ) : (
          <>
            <div className="space-y-1 text-xs">
              {steps.map((s) => (
                <Link key={s.key} to={s.to} className="flex items-baseline gap-2 hover:underline">
                  <span className={s.done ? "text-success" : s.required ? "text-destructive" : "text-warning"}>{s.done ? "●" : "○"}</span>
                  <span className={s.done ? "text-muted-foreground" : ""}>{s.label}</span>
                  {!s.done ? <span className="text-muted-foreground">- {s.hint}{s.required ? "" : " (optional)"}</span> : null}
                </Link>
              ))}
            </div>
            <div className="border-t border-border pt-3">
              <EmploymentTypesField
                value={q.data.employmentTypes}
                includeUnknown={q.data.employmentUnknown}
                disabled={busy}
                onChange={(next) => void updateEmployment({ employment_types: next })}
                onIncludeUnknownChange={(next) => void updateEmployment({ employment_unknown: next })}
              />
            </div>
            <Btn variant="primary" className="w-full py-3 text-base" disabled={busy || !ready} onClick={() => void toggleRunning(true)}>
              {busy ? <>starting<span className="ap-cursor">_</span></> : "START"}
            </Btn>
            <p className="text-xs text-muted-foreground">
              {ready
                ? "switches on: applying every hour, replies to interview requests with your open times, a summary each morning, and an email to you for an interview, an assessment or an offer. follow-up notes to employers stay off unless you switch them on in settings."
                : "the red ones first; the rest can wait."}
            </p>
          </>
        )}
        {refusal ? (
          <div role="alert" className="space-y-1 text-xs text-destructive">
            <p>{refusal.said}</p>
            {refusal.unmet.length ? <ul className="list-disc pl-4">{refusal.unmet.map((why) => <li key={why}>{why}</li>)}</ul> : null}
          </div>
        ) : null}
        {err ? <ErrorLine error={err} /> : null}
      </div>
    </Section>
  );
}
