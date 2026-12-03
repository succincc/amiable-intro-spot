import { useId, useState } from "react";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { relativeAnswer, relativeDraft } from "./review-answer-state";

export function RelativesCard({ value, ready, onSave }: { value: string | null; ready: boolean; onSave: (text: string) => Promise<void> }) {
  const id = useId();
  const [editing, setEditing] = useState(false);
  const [employers, setEmployers] = useState("");
  const [choice, setChoice] = useState<"none" | "unsure" | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  async function save() {
    const result = relativeAnswer(employers, choice);
    if (!result.text) { setError(result.error ?? "Could not save answer."); return; }
    setBusy(true);
    setError(null);
    try { await onSave(result.text); setEditing(false); }
    catch (e) { setError(e instanceof Error ? e.message : "Could not save answer."); }
    finally { setBusy(false); }
  }
  return (
    <div id="standing-q-relative_employers" className="min-w-0 space-y-3 border border-border bg-background p-3">
      <h3 className="text-sm font-medium">Relatives and household members at employers</h3>
      {value && !editing ? (
        <div className="space-y-2">
          <p className="break-words text-sm">{value}</p>
          <Button variant="link" className="h-auto p-0" onClick={() => { const draft = relativeDraft(value); setEmployers(draft.employers); setChoice(draft.choice); setError(null); setEditing(true); }}>Edit</Button>
        </div>
      ) : (
        <div className="space-y-3">
          <label htmlFor={`${id}-employers`} className="block text-sm">Employers where a relative or a member of your household works, one per line</label>
          <Textarea id={`${id}-employers`} value={employers} disabled={busy || !ready} onChange={(event) => setEmployers(event.target.value)} />
          <div role="radiogroup" aria-label="What you know about other employers" aria-required="true" className="space-y-2">
            {(["none", "unsure"] as const).map((option) => (
              <label key={option} className="flex min-h-11 items-start gap-3 text-sm">
                <input type="radio" name={`${id}-choice`} checked={choice === option} disabled={busy || !ready} onChange={() => setChoice(option)} />
                {option === "none" ? "None that I know of (apart from any I listed)" : "Not sure"}
              </label>
            ))}
          </div>
          <Button variant="outline" disabled={busy || !ready || choice === null} onClick={() => void save()}>{busy ? "Saving…" : "Save answer"}</Button>
        </div>
      )}
      {error ? <p role="alert" className="text-sm text-destructive">{error}</p> : null}
      <p className="text-xs text-muted-foreground">Asked once. An employer on your list is answered Yes. Another employer is answered No only if you chose None that I know of. Not sure means each employer's own question comes to you.</p>
    </div>
  );
}