import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Button } from "@/components/ui/button";
import { confirmWorkAuthorization } from "@/lib/workauth.functions";
import type { ItemSaveStatus } from "./review-answer-state";

export const US_WORK_AUTH_Q = "Are you currently authorized to work in the United States?";
export const US_SPONSORSHIP_Q = "Will you now or in the future require employer sponsorship for employment authorization?";

export function WorkAuthQuestions({
  showAuthorized = true,
  showSponsorship = true,
  currentAuthorized = null,
  currentSponsorship = null,
  hideId = false,
  onSaved,
}: {
  showAuthorized?: boolean;
  showSponsorship?: boolean;
  currentAuthorized?: string | null;
  currentSponsorship?: string | null;
  hideId?: boolean;
  onSaved?: (field: "authorized" | "sponsorship", value: "Yes" | "No") => void;
}) {
  const qc = useQueryClient();
  const confirmFn = useServerFn(confirmWorkAuthorization);
  const [busy, setBusy] = useState<"authorized" | "sponsorship" | null>(null);
  const [pending, setPending] = useState<{ authorized?: "Yes" | "No"; sponsorship?: "Yes" | "No" }>({});
  const [status, setStatus] = useState<{ authorized?: ItemSaveStatus; sponsorship?: ItemSaveStatus }>({});
  const [lastAttempt, setLastAttempt] = useState<{ authorized?: "Yes" | "No"; sponsorship?: "Yes" | "No" }>({});

  async function answer(field: "authorized" | "sponsorship", value: "Yes" | "No") {
    if (busy !== null) return;
    setBusy(field);
    setPending((c) => ({ ...c, [field]: value }));
    setLastAttempt((c) => ({ ...c, [field]: value }));
    setStatus((c) => ({ ...c, [field]: "saving" }));
    try {
      const res = await confirmFn({ data: field === "authorized" ? { authorized: value } : { sponsorship: value } });
      if (!res.ok) {
        setPending((c) => {
          const next = { ...c };
          delete next[field];
          return next;
        });
        setStatus((c) => ({ ...c, [field]: "failed" }));
        return;
      }
      setStatus((c) => ({ ...c, [field]: "saved" }));
      await Promise.all([
        qc.refetchQueries({ queryKey: ["journey"], type: "active" }),
        qc.invalidateQueries({ queryKey: ["work-auth-state"] }),
        qc.invalidateQueries({ queryKey: ["settings"] }),
        qc.invalidateQueries({ queryKey: ["sensitive-provenance"] }),
        qc.invalidateQueries({ queryKey: ["standing-answers"] }),
        qc.invalidateQueries({ queryKey: ["review"] }),
        qc.invalidateQueries({ queryKey: ["resolve-status"] }),
      ]);
      onSaved?.(field, value);
    } catch {
      setPending((c) => {
        const next = { ...c };
        delete next[field];
        return next;
      });
      setStatus((c) => ({ ...c, [field]: "failed" }));
    } finally {
      setPending((c) => {
        const next = { ...c };
        delete next[field];
        return next;
      });
      setBusy(null);
    }
  }

  if (!showAuthorized && !showSponsorship) return null;

  const displayedAuthorized = pending.authorized ?? currentAuthorized;
  const displayedSponsorship = pending.sponsorship ?? currentSponsorship;
  const renderStatus = (field: "authorized" | "sponsorship") => {
    const st = status[field];
    if (st === "saving") return <span role="status" className="text-xs text-muted-foreground">Saving…</span>;
    if (st === "saved") return <span role="status" className="text-xs text-success">Saved ✓</span>;
    if (st === "failed") {
      return (
        <button type="button" onClick={() => { const v = lastAttempt[field]; if (v) void answer(field, v); }}
          className="text-xs text-destructive underline">
          Couldn't save — Retry
        </button>
      );
    }
    return null;
  };

  return (
    <div id={hideId ? undefined : "work-auth-questions"} className="space-y-3 border border-border bg-card p-3">
      {showAuthorized ? (
        <div className="space-y-1.5">
          <p className="text-sm">{US_WORK_AUTH_Q}</p>
          <div className="flex flex-wrap items-center gap-2">
            <Button type="button" size="sm" variant={displayedAuthorized === "Yes" ? "default" : "outline"}
              aria-pressed={displayedAuthorized === "Yes"} disabled={busy !== null}
              onClick={() => void answer("authorized", "Yes")}>Yes</Button>
            <Button type="button" size="sm" variant={displayedAuthorized === "No" ? "default" : "outline"}
              aria-pressed={displayedAuthorized === "No"} disabled={busy !== null}
              onClick={() => void answer("authorized", "No")}>No</Button>
            {renderStatus("authorized")}
          </div>
        </div>
      ) : null}
      {showSponsorship ? (
        <div className="space-y-1.5">
          <p className="text-sm">{US_SPONSORSHIP_Q}</p>
          <div className="flex flex-wrap items-center gap-2">
            <Button type="button" size="sm" variant={displayedSponsorship === "Yes" ? "default" : "outline"}
              aria-pressed={displayedSponsorship === "Yes"} disabled={busy !== null}
              onClick={() => void answer("sponsorship", "Yes")}>Yes</Button>
            <Button type="button" size="sm" variant={displayedSponsorship === "No" ? "default" : "outline"}
              aria-pressed={displayedSponsorship === "No"} disabled={busy !== null}
              onClick={() => void answer("sponsorship", "No")}>No</Button>
            {renderStatus("sponsorship")}
          </div>
        </div>
      ) : null}
      <p className="text-xs text-muted-foreground">
        Asked only about the United States. A question about another country is always asked separately.
      </p>
    </div>
  );
}