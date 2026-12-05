import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Check, Loader2 } from "lucide-react";

import { GLASS, TILE, TILE_OFF, TILE_ON } from "./look";

import { US_SPONSORSHIP_Q, US_WORK_AUTH_Q } from "@/components/mission-control/work-auth-questions";
import { confirmWorkAuthorization, workAuthState } from "@/lib/workauth.functions";

// ============================================================================
// Onboarding's work authorization step (the first beta tester, 5 Dec 2026:
// these two were asked only after onboarding, on Home, so START was not ready).
// The same two U.S. questions START asks, each on its own with an explicit
// Yes or No: nothing is pre-selected, inferred or carried from a default. Only
// the person's own confirmed answer shows as chosen (workAuthState), and each
// press is saved as theirs (confirmWorkAuthorization), which also sends back
// any application that waited on it.
// ============================================================================

/** The query the step and the flow's Continue share (the same key the Questions page uses). */
export const WORK_AUTH_KEY = ["work-auth-state"] as const;

type Field = "authorized" | "sponsorship";
type Answer = "Yes" | "No";
export type WorkAuth = { authorized: Answer | null; sponsorship: Answer | null };

/** Both questions answered as the person's own. */
export const workAuthAnswered = (w: WorkAuth | undefined | null) =>
  !!w?.authorized && !!w?.sponsorship;

export function useWorkAuth(enabled = true) {
  const load = useServerFn(workAuthState);
  return useQuery({
    queryKey: WORK_AUTH_KEY,
    queryFn: () => load() as Promise<WorkAuth>,
    enabled,
    refetchOnWindowFocus: false,
  });
}

const QUESTIONS: Array<{ field: Field; ask: string }> = [
  { field: "authorized", ask: US_WORK_AUTH_Q },
  { field: "sponsorship", ask: US_SPONSORSHIP_Q },
];

export function WorkAuthStep() {
  const qc = useQueryClient();
  const confirm = useServerFn(confirmWorkAuthorization);
  const q = useWorkAuth();
  const [busy, setBusy] = useState<Field | null>(null);
  const [saved, setSaved] = useState<Partial<Record<Field, boolean>>>({});
  const [failed, setFailed] = useState<Partial<Record<Field, string>>>({});

  async function answer(field: Field, value: Answer) {
    if (busy) return;
    setBusy(field);
    setFailed((f) => ({ ...f, [field]: undefined }));
    setSaved((s) => ({ ...s, [field]: false }));
    try {
      const r = await confirm({
        data: field === "authorized" ? { authorized: value } : { sponsorship: value },
      });
      if (!r.ok) {
        setFailed((f) => ({ ...f, [field]: r.message }));
        return;
      }
      qc.setQueryData<WorkAuth>(WORK_AUTH_KEY, (w) => ({
        authorized: w?.authorized ?? null,
        sponsorship: w?.sponsorship ?? null,
        [field]: value,
      }));
      setSaved((s) => ({ ...s, [field]: true }));
      void Promise.all([
        qc.invalidateQueries({ queryKey: WORK_AUTH_KEY }),
        qc.invalidateQueries({ queryKey: ["journey"] }),
        qc.invalidateQueries({ queryKey: ["settings"] }),
        qc.invalidateQueries({ queryKey: ["sensitive-provenance"] }),
        qc.invalidateQueries({ queryKey: ["review"] }),
      ]);
    } catch (e) {
      setFailed((f) => ({
        ...f,
        [field]: e instanceof Error ? e.message : "That did not save. Try again.",
      }));
    } finally {
      setBusy(null);
    }
  }

  if (q.isPending) {
    return (
      <div
        className="flex min-h-24 items-center gap-2 text-sm text-muted-foreground"
        aria-busy="true"
      >
        <Loader2 className="size-4 animate-spin motion-reduce:animate-none" aria-hidden /> Loading…
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {QUESTIONS.map(({ field, ask }) => {
        const chosen = q.data?.[field] ?? null;
        return (
          <fieldset key={field} className={`space-y-3 p-4 sm:p-5 ${GLASS}`}>
            <legend className="float-left mb-1 w-full text-base font-medium leading-snug text-foreground">
              {ask}
            </legend>
            <div className="clear-both grid grid-cols-2 gap-2">
              {(["Yes", "No"] as const).map((v) => (
                <button
                  key={v}
                  type="button"
                  aria-pressed={chosen === v}
                  disabled={busy !== null}
                  onClick={() => void answer(field, v)}
                  className={`${TILE.replace("text-left", "text-center")} font-semibold ${chosen === v ? TILE_ON : TILE_OFF} disabled:opacity-60`}
                >
                  {v}
                </button>
              ))}
            </div>
            <div className="min-h-5 text-sm" role="status">
              {busy === field ? (
                <span className="text-muted-foreground">Saving…</span>
              ) : failed[field] ? (
                <span className="text-destructive">{failed[field]}</span>
              ) : saved[field] ? (
                <span className="inline-flex items-center gap-1 text-success">
                  <Check className="size-4" aria-hidden /> Saved as your answer
                </span>
              ) : null}
            </div>
          </fieldset>
        );
      })}
      {q.isError ? (
        <p role="alert" className="text-sm text-destructive">
          Your saved answers could not be read. Answer both to continue.
        </p>
      ) : null}
      <p className="text-sm text-muted-foreground">
        Asked only about the United States. A question about another country is always asked
        separately. You can change either answer later on the Questions page.
      </p>
    </div>
  );
}
