import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { getStanding, setStanding } from "@/lib/resolveall.functions";
import { ErrorLine } from "./async-state";

export function StandingAnswersCard({ focusKey = null }: { focusKey?: string | null }) {
  const qc = useQueryClient();
  const load = useServerFn(getStanding);
  const save = useServerFn(setStanding);
  const q = useQuery({
    queryKey: ["standing-answers"],
    queryFn: () => load(),
    refetchOnWindowFocus: false,
  });
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});

  async function submit(key: string, value: string | null) {
    setBusyKey(key);
    setErrors((prev) => {
      const { [key]: _old, ...rest } = prev;
      return rest;
    });
    try {
      const res = await save({ data: { answers: { [key]: value } } });
      if (!res.ok) {
        setErrors((prev) => ({ ...prev, [key]: res.error ?? "Could not save answer." }));
        return;
      }
      await Promise.all([
        qc.refetchQueries({ queryKey: ["standing-answers"], type: "active" }),
        qc.invalidateQueries({ queryKey: ["resolve-status"] }),
      ]);
    } catch (e) {
      setErrors((prev) => ({ ...prev, [key]: e instanceof Error ? e.message : "Could not save answer." }));
    } finally {
      setBusyKey(null);
    }
  }

  if (q.isPending) {
    return (
      <section id="standing-answers-card" aria-busy="true" className="space-y-3 border border-border bg-card p-4">
        <div className="h-5 w-48 animate-pulse bg-muted" />
        <div className="h-12 animate-pulse bg-muted" />
      </section>
    );
  }
  if (q.error || !q.data) {
    return (
      <section id="standing-answers-card" className="border border-border bg-card p-4">
        <ErrorLine error={q.error} onRetry={() => void q.refetch()} />
      </section>
    );
  }

  return (
    <section id="standing-answers-card" className="space-y-4 border border-border bg-card p-4">
      <h2 className="text-sm font-medium">Answer once, used everywhere</h2>
      <p className="text-xs text-muted-foreground">
        ApplyNow uses these only where a form asks exactly this. It never answers questions about criminal history, citizenship, disability, veteran status or other personal declarations for you, and never accepts an arbitration agreement, a waiver, a non-compete, a background-check or drug-test authorization form or a signature.
      </p>
      {!q.data.ready ? <p className="text-xs text-warning">Not switched on yet</p> : null}
      <div className="divide-y divide-border border border-border">
        {q.data.questions.filter((item) => item.key !== "relative_employers").map((item) => {
          const isFocused = focusKey === item.key;
          const isYesNo = item.kind === "yesno" || item.kind === "ack";
          const draft = drafts[item.key] ?? item.value ?? "";
          const busy = busyKey === item.key;
          const err = errors[item.key];
          return (
            <div
              key={item.key}
              id={`standing-q-${item.key}`}
              className={`space-y-2 p-3 ${isFocused ? "border-l-2 border-l-primary bg-primary/5" : ""}`}
            >
              <div className="break-words text-sm">{item.label}</div>
              {isYesNo ? (
                <div className="flex flex-wrap items-center gap-2">
                  <Button type="button" size="sm" variant={item.value === "Yes" ? "default" : "outline"} aria-pressed={item.value === "Yes"}
                    disabled={!q.data.ready || busy} onClick={() => void submit(item.key, "Yes")}>Yes</Button>
                  <Button type="button" size="sm" variant={item.value === "No" ? "default" : "outline"} aria-pressed={item.value === "No"}
                    disabled={!q.data.ready || busy} onClick={() => void submit(item.key, "No")}>No</Button>
                  {item.value !== null ? (
                    <Button type="button" size="sm" variant="ghost" disabled={!q.data.ready || busy} onClick={() => void submit(item.key, null)}>Clear</Button>
                  ) : null}
                </div>
              ) : (
                <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
                  <Input
                    type={item.kind === "number" ? "number" : "text"}
                    min={item.kind === "number" ? 0 : undefined}
                    aria-label={item.label}
                    placeholder={item.kind === "number" ? "pounds" : "Your answer"}
                    className="sm:max-w-xs"
                    value={draft}
                    onChange={(e) => setDrafts((prev) => ({ ...prev, [item.key]: e.target.value }))}
                  />
                  <div className="flex gap-2">
                    <Button type="button" size="sm" variant="outline" disabled={!q.data.ready || busy || !draft.trim()}
                      onClick={() => void submit(item.key, draft.trim())}>Save</Button>
                    {item.value !== null ? (
                      <Button type="button" size="sm" variant="ghost" disabled={!q.data.ready || busy}
                        onClick={() => { setDrafts((prev) => ({ ...prev, [item.key]: "" })); void submit(item.key, null); }}>Clear</Button>
                    ) : null}
                  </div>
                </div>
              )}
              {item.value === null ? (
                <p className="text-xs text-muted-foreground">Not answered: forms that ask it wait for you</p>
              ) : item.at ? (
                <p className="text-xs text-success">Authorized {new Date(item.at).toLocaleDateString()}</p>
              ) : null}
              {err ? <p role="alert" className="text-xs text-destructive">{err}</p> : null}
            </div>
          );
        })}
      </div>
    </section>
  );
}