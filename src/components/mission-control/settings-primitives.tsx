import { useState, type ReactNode } from "react";
import { ChevronDown } from "lucide-react";
import { Btn } from "./async-state";
export function Block({ title, children, open }: { title: string; children: ReactNode; open?: boolean }) {
  return (
    <details open={open} className="group glass rounded-2xl">
      <summary className="flex min-h-12 cursor-pointer items-center justify-between gap-3 rounded-2xl px-4 py-3 text-sm font-semibold text-foreground first-letter:uppercase">
        <span className="first-letter:uppercase">{title}</span>
        <ChevronDown className="size-4 shrink-0 text-muted-foreground transition-transform duration-200 group-open:rotate-180" aria-hidden="true" />
      </summary>
      <div className="space-y-4 border-t border-border p-4">{children}</div>
    </details>
  );
}

export function Field({ label, children, note }: { label: string; children: ReactNode; note?: string }) {
  return (
    <label className="block space-y-1 text-sm">
      <span className="text-muted-foreground">{label}</span>
      {children}
      {note ? <span className="block text-muted-foreground">{note}</span> : null}
    </label>
  );
}

export function SaveLine({ onSave }: { onSave: () => Promise<void> }) {
  const [state, setState] = useState<{ k: "ok" | "err" | "busy"; t: string } | null>(null);
  return (
    <div className="flex items-center gap-3">
      <Btn variant="primary" disabled={state?.k === "busy"} onClick={async () => {
        setState({ k: "busy", t: "Saving…" });
        try { await onSave(); setState({ k: "ok", t: "Saved" }); } catch (e) { setState({ k: "err", t: (e as Error).message }); }
      }}>Save</Btn>
      {state ? <span className={`text-xs ${state.k === "ok" ? "text-success" : state.k === "err" ? "text-destructive" : "text-muted-foreground"}`}>{state.t}</span> : null}
    </div>
  );
}

