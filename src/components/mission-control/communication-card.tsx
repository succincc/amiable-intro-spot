import { useState } from "react";
import { Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { Check } from "lucide-react";
import { Cursor, ErrorLine, Section } from "./async-state";
import { Switch } from "@/components/ui/switch";
import { getCommunication, setCommunication } from "@/lib/communication.functions";

const FACT_LABELS: Record<string, string> = {
  work_authorized: "Authorized to work in the US", needs_sponsorship: "Visa sponsorship",
  over_18: "Over 18", earliest_start: "Start date", willing_to_relocate: "Relocation", can_background_check: "Background check",
};
export function CommunicationCard() {
  const load = useServerFn(getCommunication);
  const save = useServerFn(setCommunication);
  const q = useQuery({ queryKey: ["communication"], queryFn: () => load() });
  const [pending, setPending] = useState<Record<string, boolean>>({});
  const [busy, setBusy] = useState<Record<string, boolean>>({});
  return <Section title="Communication">
    {q.isPending ? <Cursor /> : q.error ? <ErrorLine error={q.error} onRetry={() => void q.refetch()} /> : !q.data.ready ?
      <p className="text-xs text-muted-foreground">Automatic replies are coming soon.</p> : <>
      <p className="text-sm">ApplyNow can answer a few routine kinds of employer email for you, in your name, without you reading them first. Each kind is off until you turn it on. Anything else stays a draft for you to read and send.</p>
      {!q.data.autopilot || !q.data.autoReply ? <p className="text-sm text-warning">These only work while Autopilot and Auto-reply are both on. <a href="#email-switches" className="underline">Go to switches</a></p> : null}
      <div className="space-y-3">{q.data.kinds.map((kind) => <article key={kind.kind} className="min-w-0 space-y-3 border border-border p-3">
        <div className="flex items-start justify-between gap-3"><label htmlFor={`reply-${kind.kind}`} className="text-sm font-medium">{kind.title}</label>
          <Switch id={`reply-${kind.kind}`} checked={pending[kind.kind] ?? kind.on} disabled={busy[kind.kind] ?? false} onCheckedChange={async (on) => {
            setPending((p) => ({ ...p, [kind.kind]: on })); setBusy((p) => ({ ...p, [kind.kind]: true }));
            try { const result = await save({ data: { kind: kind.kind, on } }); if (!result.ok) { setPending((p) => ({ ...p, [kind.kind]: kind.on })); toast.error(result.error ?? "Could not save."); } }
            catch (error) { setPending((p) => ({ ...p, [kind.kind]: kind.on })); toast.error(error instanceof Error ? error.message : "Could not save."); }
            finally { await q.refetch(); setPending((p) => { const next = { ...p }; delete next[kind.kind]; return next; }); setBusy((p) => ({ ...p, [kind.kind]: false })); }
          }} />
        </div>
        <p className="break-words text-sm">{kind.summary}</p>
        <div className="grid gap-3 text-xs sm:grid-cols-2">{[["It will", kind.will], ["It will never", kind.never]].map(([title, lines]) => <div key={String(title)}><h4 className="font-medium">{String(title)}</h4><ul className="list-disc space-y-1 pl-4">{(lines as string[]).map((line) => <li key={line}>{line}</li>)}</ul></div>)}</div>
        {kind.needs.length ? <div className="text-xs text-warning">Needs first:<ul className="list-disc pl-4">{kind.needs.map((need) => <li key={need}>{need}</li>)}</ul></div> : null}
        {kind.kind === "verified_facts" ? <div className="space-y-1 text-xs">{q.data.facts.map((fact) => <div key={fact.field} className="flex items-center gap-2">{fact.verified ? <Check className="size-4 text-success" aria-label="confirmed" /> : null}{FACT_LABELS[fact.field] ?? fact.field}{!fact.verified ? " — not confirmed yet" : ""}</div>)}<Link to="/dashboard" className="inline-block min-h-11 py-3 text-primary underline">Onboarding review</Link></div> : null}
        {kind.kind === "scheduling" ? <div className="space-y-1 text-xs"><p>Google Calendar availability: {q.data.calendarReadable ? "readable" : "not readable — reconnect Gmail and allow calendar availability"}</p><p>Your interview availability: {q.data.availabilityStated ? "set" : "not set — mark times on the calendar or write hours like weekdays 9am to 5pm"}</p></div> : null}
        <p className="text-xs text-muted-foreground">Sent automatically in the last 30 days: {kind.sent30}{kind.wouldHave30 > 0 ? ` · ${kind.wouldHave30} would have been answered if this was on` : ""}</p>
      </article>)}</div>
    </>}
  </Section>;
}