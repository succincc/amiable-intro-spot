import { useId, useState } from "react";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { relativeAnswer, relativeDraft } from "./review-answer-state";

import type { ItemSaveStatus } from "./review-answer-state";

export function RelativesCard({
  value,
  ready,
  onSave,
  hideId = false,
  initialEditing = false,
  heading = "Relatives and household members at employers",
  listLabel = "Employers where a relative or a member of your household works, one per line",
  note = "Asked once. An employer on your list is answered Yes. Another employer is answered No only if you chose None that I know of. Not sure means each employer's own question comes to you.",
}: {
  heading?: string | null;
  listLabel?: string;
  note?: string;
  value: string | null;
  ready: boolean;
  onSave: (text: string) => Promise<void>;
  hideId?: boolean;
  initialEditing?: boolean;
}) {
  const id = useId();
  const initial = initialEditing && value ? relativeDraft(value) : { choice: null, employers: "" };
  const [editing, setEditing] = useState(initialEditing);
  const [employers, setEmployers] = useState(initial.employers);
  const [choice, setChoice] = useState<"none" | "unsure" | null>(initial.choice);
  const [busy, setBusy] = useState(false);
  const [saveStatus, setSaveStatus] = useState<ItemSaveStatus>("idle");
  const [error, setError] = useState<string | null>(null);
  async function save() {
    if (busy) return;
    const result = relativeAnswer(employers, choice);
    if (!result.text) { setError(result.error ?? "Could not save answer."); return; }
    setBusy(true);
    setSaveStatus("saving");
    setError(null);
    try { await onSave(result.text); setSaveStatus("saved"); setEditing(false); }
    catch (e) { setSaveStatus("failed"); setError(e instanceof Error ? e.message : "Could not save answer."); }
    finally { setBusy(false); }
  }
  return (
    <div id={hideId ? undefined : "standing-q-relative_employers"} className={`min-w-0 space-y-3 ${hideId ? "" : "rounded-2xl border border-border bg-white/[0.04] p-4"}`}>
      {heading ? <h3 className="text-sm font-medium">{heading}</h3> : null}
      {value && !editing ? (
        <div className="space-y-2">
          <p className="break-words text-sm">{value}</p>
          <Button variant="link" className="h-auto p-0" onClick={() => { const draft = relativeDraft(value); setEmployers(draft.employers); setChoice(draft.choice); setError(null); setEditing(true); }}>Edit</Button>
        </div>
      ) : (
        <div className="space-y-3">
          <label htmlFor={`${id}-employers`} className="block text-sm">{listLabel}</label>
          <Textarea id={`${id}-employers`} value={employers} disabled={busy || !ready} onChange={(event) => setEmployers(event.target.value)} />
          <div role="radiogroup" aria-label="What you know about other employers" aria-required="true" className="space-y-2">
            {(["none", "unsure"] as const).map((option) => (
              <label key={option} className="flex min-h-11 items-start gap-3 text-sm">
                <input type="radio" name={`${id}-choice`} checked={choice === option} disabled={busy || !ready} onChange={() => setChoice(option)} />
                {option === "none" ? "None that I know of (apart from any I listed)" : "Not sure"}
              </label>
            ))}
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <Button variant="outline" disabled={busy || !ready || choice === null} onClick={() => void save()}>{busy ? "Saving…" : "Save answer"}</Button>
            {saveStatus === "saving" ? <span role="status" className="text-xs text-muted-foreground">Saving…</span> : null}
            {saveStatus === "saved" ? <span role="status" className="text-xs text-success">Saved ✓</span> : null}
            {saveStatus === "failed" ? (
              <button type="button" onClick={() => void save()} className="text-xs text-destructive underline">
                Couldn't save — Retry
              </button>
            ) : null}
          </div>
        </div>
      )}
      {error ? <p role="alert" className="text-sm text-destructive">{error}</p> : null}
      <p className="text-xs text-muted-foreground">{note}</p>
    </div>
  );
}