import { useState, type ReactNode } from "react";
import { Btn } from "./async-state";
export function Block({ title, children, open }: { title: string; children: ReactNode; open?: boolean }) {
  return (
    <details open={open} className="border border-border bg-card">
      <summary className="cursor-pointer px-3 py-2 text-xs text-muted-foreground">[ {title} ]</summary>
      <div className="space-y-3 border-t border-border p-3">{children}</div>
    </details>
  );
}

export function Field({ label, children, note }: { label: string; children: ReactNode; note?: string }) {
  return (
    <label className="block space-y-1 text-xs">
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
        setState({ k: "busy", t: "saving…" });
        try { await onSave(); setState({ k: "ok", t: "saved" }); } catch (e) { setState({ k: "err", t: (e as Error).message }); }
      }}>save</Btn>
      {state ? <span className={`text-xs ${state.k === "ok" ? "text-success" : state.k === "err" ? "text-destructive" : "text-muted-foreground"}`}>{state.t}</span> : null}
    </div>
  );
}

