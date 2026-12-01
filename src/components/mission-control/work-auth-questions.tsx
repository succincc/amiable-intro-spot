import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Button } from "@/components/ui/button";
import { confirmWorkAuthorization } from "@/lib/workauth.functions";

export const US_WORK_AUTH_Q = "Are you currently authorized to work in the United States?";
export const US_SPONSORSHIP_Q = "Will you now or in the future require employer sponsorship for employment authorization?";

export function WorkAuthQuestions({
  showAuthorized = true,
  showSponsorship = true,
  currentAuthorized = null,
  currentSponsorship = null,
}: {
  showAuthorized?: boolean;
  showSponsorship?: boolean;
  currentAuthorized?: string | null;
  currentSponsorship?: string | null;
}) {
  const qc = useQueryClient();
  const confirmFn = useServerFn(confirmWorkAuthorization);
  const [busy, setBusy] = useState<"authorized" | "sponsorship" | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function answer(field: "authorized" | "sponsorship", value: "Yes" | "No") {
    setBusy(field);
    setError(null);
    try {
      const res = await confirmFn({ data: field === "authorized" ? { authorized: value } : { sponsorship: value } });
      if (!res.ok) {
        setError(res.message);
        return;
      }
      await Promise.all([
        qc.refetchQueries({ queryKey: ["journey"], type: "active" }),
        qc.invalidateQueries({ queryKey: ["settings"] }),
        qc.invalidateQueries({ queryKey: ["sensitive-provenance"] }),
        qc.invalidateQueries({ queryKey: ["review"] }),
        qc.invalidateQueries({ queryKey: ["resolve-status"] }),
      ]);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not save your answer.");
    } finally {
      setBusy(null);
    }
  }

  if (!showAuthorized && !showSponsorship) return null;

  return (
    <div id="work-auth-questions" className="space-y-3 border border-border bg-card p-3">
      {showAuthorized ? (
        <div className="space-y-1.5">
          <p className="text-sm">{US_WORK_AUTH_Q}</p>
          <div className="flex gap-2">
            <Button type="button" size="sm" variant={currentAuthorized === "Yes" ? "default" : "outline"}
              aria-pressed={currentAuthorized === "Yes"} disabled={busy !== null}
              onClick={() => void answer("authorized", "Yes")}>Yes</Button>
            <Button type="button" size="sm" variant={currentAuthorized === "No" ? "default" : "outline"}
              aria-pressed={currentAuthorized === "No"} disabled={busy !== null}
              onClick={() => void answer("authorized", "No")}>No</Button>
          </div>
        </div>
      ) : null}
      {showSponsorship ? (
        <div className="space-y-1.5">
          <p className="text-sm">{US_SPONSORSHIP_Q}</p>
          <div className="flex gap-2">
            <Button type="button" size="sm" variant={currentSponsorship === "Yes" ? "default" : "outline"}
              aria-pressed={currentSponsorship === "Yes"} disabled={busy !== null}
              onClick={() => void answer("sponsorship", "Yes")}>Yes</Button>
            <Button type="button" size="sm" variant={currentSponsorship === "No" ? "default" : "outline"}
              aria-pressed={currentSponsorship === "No"} disabled={busy !== null}
              onClick={() => void answer("sponsorship", "No")}>No</Button>
          </div>
        </div>
      ) : null}
      {error ? <p role="alert" className="text-xs text-destructive">{error}</p> : null}
      <p className="text-xs text-muted-foreground">
        Asked only about the United States. A question about another country is always asked separately.
      </p>
    </div>
  );
}