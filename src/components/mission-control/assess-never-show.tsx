import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Building2, RotateCcw } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { NEVER_SHOW_COPY } from "@/lib/assesspolicy";
import {
  getAssessNeverShow,
  listSetAside,
  reopenSetAside,
  setAssessNeverShow,
} from "@/lib/assesspolicy.functions";

// ============================================================================
// assess-never-show.tsx — cert/assess: the member's "Never show me
// assessments" row for Settings, and the "Set aside" list for Applications
// (each item reopenable). Semantic tokens only; wired in at merge.
// ============================================================================

/** One Settings row: the switch and its plain explanation. */
export function NeverShowAssessmentsRow() {
  const qc = useQueryClient();
  const read = useServerFn(getAssessNeverShow);
  const save = useServerFn(setAssessNeverShow);
  const [busy, setBusy] = useState(false);
  const q = useQuery({ queryKey: ["assess-never-show"], queryFn: () => read() });
  if (q.isLoading)
    return (
      <div className="min-h-11 text-sm text-muted-foreground" aria-busy="true">
        Loading…
      </div>
    );
  if (q.isError || !q.data?.ready) return null; // not in this database yet: no row
  const on = q.data.on;
  async function toggle(next: boolean) {
    setBusy(true);
    try {
      const res = await save({ data: { on: next } });
      if (!res.ok) toast.error(res.message);
      else if (next && res.setAside && res.setAside.applications + res.setAside.invitations > 0)
        toast(
          `${res.setAside.applications + res.setAside.invitations} set aside. You can reopen them from Applications.`,
        );
      await Promise.all([
        q.refetch(),
        qc.invalidateQueries({ queryKey: ["assessment-categories"] }),
        qc.invalidateQueries({ queryKey: ["set-aside"] }),
      ]);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not save this setting.");
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="flex items-start justify-between gap-4 py-2">
      <div className="min-w-0 space-y-1">
        <label htmlFor="assess-never-show" className="text-sm font-medium text-foreground">
          {NEVER_SHOW_COPY.label}
        </label>
        <p className="text-sm text-muted-foreground">{NEVER_SHOW_COPY.body}</p>
      </div>
      <div className="flex min-h-11 items-center">
        <Switch
          id="assess-never-show"
          checked={on}
          disabled={busy}
          onCheckedChange={(v) => void toggle(v === true)}
        />
      </div>
    </div>
  );
}

/** Applications' "Set aside" filter: each application set aside at a personal assessment, with Reopen. */
export function SetAsideApplications() {
  const qc = useQueryClient();
  const list = useServerFn(listSetAside);
  const reopen = useServerFn(reopenSetAside);
  const [busy, setBusy] = useState<string | null>(null);
  const q = useQuery({ queryKey: ["set-aside"], queryFn: () => list() });
  if (q.isLoading)
    return (
      <div className="py-6 text-sm text-muted-foreground" aria-busy="true">
        Loading…
      </div>
    );
  if (q.isError)
    return (
      <div
        role="alert"
        className="flex flex-wrap items-center gap-3 rounded-2xl border border-border/60 bg-card/60 p-4 text-sm text-foreground backdrop-blur-md"
      >
        <span className="flex-1">We couldn't load these.</span>
        <Button
          variant="outline"
          className="min-h-11 rounded-full"
          onClick={() => void q.refetch()}
        >
          Try again
        </Button>
      </div>
    );
  const items = q.data?.items ?? [];
  if (!items.length)
    return (
      <div className="rounded-2xl border border-border/60 bg-card/60 p-4 text-sm text-muted-foreground backdrop-blur-md">
        Nothing set aside.
      </div>
    );
  async function doReopen(key: string, target: { jobId?: string; assessmentId?: string }) {
    setBusy(key);
    try {
      const res = await reopen({ data: target });
      toast(
        res.ok
          ? "Reopened. It is waiting for you in your assessments."
          : "This one could not be reopened.",
      );
      await Promise.all([
        q.refetch(),
        qc.invalidateQueries({ queryKey: ["assessment-categories"] }),
      ]);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "This one could not be reopened.");
    } finally {
      setBusy(null);
    }
  }
  return (
    <ul className="divide-y divide-border/60 rounded-2xl border border-border/60 bg-card/60 px-4 text-card-foreground backdrop-blur-md">
      {items.map((it) => {
        const key = it.assessmentId ?? it.jobId ?? "";
        return (
          <li key={key} className="flex flex-wrap items-center gap-3 py-3">
            <div className="min-w-0 flex-1 space-y-1">
              <p className="break-words text-sm font-medium text-foreground">
                {it.title ?? "Application"}
              </p>
              <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
                <Building2 className="size-3.5 shrink-0" aria-hidden="true" />
                {it.company ?? "Employer not named"}
              </p>
              <p className="text-xs text-muted-foreground">
                Set aside: this employer requires an assessment you would take personally.
              </p>
            </div>
            <Button
              variant="outline"
              className="min-h-11 rounded-full"
              disabled={busy === key}
              onClick={() =>
                void doReopen(
                  key,
                  it.assessmentId
                    ? { assessmentId: it.assessmentId }
                    : it.jobId
                      ? { jobId: it.jobId }
                      : {},
                )
              }
            >
              <RotateCcw className="mr-2 size-4" aria-hidden="true" />
              Reopen
            </Button>
          </li>
        );
      })}
    </ul>
  );
}
