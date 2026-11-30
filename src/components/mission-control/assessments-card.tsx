import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";

import { Cursor, Empty, ErrorLine, Section } from "@/components/mission-control/async-state";
import { Button } from "@/components/ui/button";
import { listAssessments, setAssessmentDone, type AssessmentRow } from "@/lib/assessments.functions";
import { AssessmentDetails } from "./assessment-details";

const isOpen = (r: AssessmentRow) => r.status === "invited" || r.status === "reminded";

function formatKind(kind: string) {
  return kind.replace(/_/g, " ");
}

function formatDate(iso: string | null) {
  if (!iso) return null;
  const ms = Date.parse(iso);
  if (Number.isNaN(ms)) return null;
  return new Date(ms).toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" });
}

function safeHref(url: string | null) {
  if (!url) return null;
  return /^https?:\/\//i.test(url.trim()) ? url.trim() : null;
}

function delegationLabel(delegation: AssessmentRow["delegation"]) {
  if (!delegation) return null;
  return delegation === "permitted"
    ? "The employer allows someone else to complete this"
    : "To be completed by you";
}

export function AssessmentsCard() {
  const qc = useQueryClient();
  const fetchAssessments = useServerFn(listAssessments);
  const markDone = useServerFn(setAssessmentDone);
  const [revealed, setRevealed] = useState<Record<string, boolean>>({});
  const [busyId, setBusyId] = useState<string | null>(null);
  const q = useQuery({
    queryKey: ["assessments"],
    refetchInterval: 120_000,
    queryFn: () => fetchAssessments(),
  });

  async function handleMark(id: string, what: "done" | "not_needed") {
    if (what === "not_needed" && !window.confirm("Set this assessment aside? You will not be reminded about it.")) return;
    setBusyId(id);
    try {
      const res = await markDone({ data: { id, what } });
      toast(res.said);
      await q.refetch();
      void qc.invalidateQueries({ queryKey: ["activity"] });
      void qc.invalidateQueries({ queryKey: ["notices"] });
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not update assessment.");
    } finally {
      setBusyId(null);
    }
  }

  function toggleAnswer(key: string) {
    setRevealed((prev) => ({ ...prev, [key]: !prev[key] }));
  }

  const rows = q.data?.rows ?? [];
  const open = rows.filter(isOpen);
  const closed = rows.filter((r) => !isOpen(r));

  return (
    <Section title={open.length ? `assessments (${open.length})` : "assessments"}>
      {q.isLoading ? (
        <Cursor />
      ) : q.error ? (
        <ErrorLine error={q.error} onRetry={() => q.refetch()} />
      ) : !rows.length ? (
        <Empty>no assessments yet.</Empty>
      ) : (
        <div className="space-y-3">
          {open.length ? (
            <div className="divide-y divide-border border border-border bg-card">
              {open.map((r) => {
                const href = safeHref(r.link);
                const due = r.due_text || formatDate(r.due_at);
                const ready = Array.isArray(r.ready) ? r.ready : [];
                const practice = Array.isArray(r.practice) ? r.practice : [];
                const delegation = delegationLabel(r.delegation);
                return (
                  <div key={r.id} className="space-y-2 px-3 py-3 text-xs">
                    <div className="flex flex-wrap items-center gap-2">
                      <div className="min-w-0 flex-1">
                        <div className="truncate text-sm font-medium">
                          {r.provider || "assessment"}
                          {r.job?.company ? <span className="font-normal text-muted-foreground"> — {r.job.company}</span> : null}
                        </div>
                        <div className="flex flex-wrap gap-x-3 gap-y-0.5 text-muted-foreground">
                          <span>{formatKind(r.kind)}</span>
                          {r.job?.title ? <span>{r.job.title}</span> : null}
                          {due ? <span className="text-warning">due {due}</span> : null}
                        </div>
                        {delegation ? (
                          <div className="mt-0.5 text-muted-foreground">{delegation}</div>
                        ) : null}
                      </div>
                      {href ? (
                        <a href={href} target="_blank" rel="noreferrer" className="border border-primary px-2 py-1 uppercase text-primary hover:bg-primary/10">
                          open
                        </a>
                      ) : null}
                    </div>

                    <AssessmentDetails row={r} />
                    <div className="flex flex-wrap gap-2">
                      <Button type="button" variant="outline" className="min-h-11" disabled={busyId === r.id} onClick={() => void handleMark(r.id, "done")}>I've done it</Button>
                      <Button type="button" variant="outline" className="min-h-11" disabled={busyId === r.id} onClick={() => void handleMark(r.id, "not_needed")}>Not needed</Button>
                    </div>
                    {ready.length ? (
                      <div className="space-y-1 border-l-2 border-border pl-2">
                        <div className="text-muted-foreground">ready</div>
                        {ready.map((tip, i) => (
                          <div key={i}>- {tip}</div>
                        ))}
                      </div>
                    ) : null}

                    {practice.length ? (
                      <div className="space-y-1.5 border-l-2 border-border pl-2">
                        <div className="text-muted-foreground">practice (tap to reveal answer)</div>
                        {practice.map((item, i) => {
                          const key = `${r.id}:${i}`;
                          const shown = !!revealed[key];
                          return (
                            <div key={key} className="space-y-1">
                              <button
                                type="button"
                                aria-expanded={shown}
                                onClick={() => toggleAnswer(key)}
                                className="block w-full text-left hover:text-primary"
                              >
                                <span className="text-muted-foreground">{shown ? "▾ " : "▸ "}</span>
                                {item.q}
                              </button>
                              {shown ? (
                                <div className="pl-3 text-muted-foreground">{item.a}</div>
                              ) : null}
                            </div>
                          );
                        })}
                      </div>
                    ) : null}
                  </div>
                );
              })}
            </div>
          ) : null}

          {closed.length ? (
            <div className="space-y-1 border border-border p-2 text-xs">
              <div className="text-muted-foreground">completed &amp; expired</div>
              {closed.map((r) => {
                const href = safeHref(r.link);
                const when = r.status === "completed" ? formatDate(r.completed_at) : r.due_text || formatDate(r.due_at);
                const delegation = delegationLabel(r.delegation);
                return (
                  <div key={r.id} className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                    <div className="w-full"><AssessmentDetails row={r} /></div>
                    {r.status === "expired" ? (
                      <div className="w-full py-1">
                        <Button type="button" variant="outline" className="min-h-11" disabled={busyId === r.id} onClick={() => void handleMark(r.id, "done")}>I've done it</Button>
                      </div>
                    ) : null}
                    <span className={r.status === "completed" ? "text-success" : "text-muted-foreground"}>{r.status}</span>
                    <span>{r.provider || "assessment"}</span>
                    <span className="text-muted-foreground">· {formatKind(r.kind)}</span>
                    {r.job?.company ? <span className="text-muted-foreground">· {r.job.company}</span> : null}
                    {when ? <span className="text-muted-foreground">· {when}</span> : null}
                    {delegation ? <span className="text-muted-foreground">· {delegation}</span> : null}
                    {href ? (
                      <a href={href} target="_blank" rel="noreferrer" className="ml-auto text-muted-foreground underline hover:text-foreground">
                        open
                      </a>
                    ) : null}
                  </div>
                );
              })}
            </div>
          ) : null}
        </div>
      )}
    </Section>
  );
}