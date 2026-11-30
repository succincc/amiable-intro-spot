import { useState } from "react";
import { Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { Check } from "lucide-react";
import { Cursor, ErrorLine, Section } from "./async-state";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { Switch } from "@/components/ui/switch";
import { getCommunication, setCommunication } from "@/lib/communication.functions";
import { getScheduling, setScheduling } from "@/lib/scheduling.functions";

const FACT_LABELS: Record<string, string> = {
  work_authorized: "Authorized to work in the US", needs_sponsorship: "Visa sponsorship",
  over_18: "Over 18", earliest_start: "Start date", willing_to_relocate: "Relocation", can_background_check: "Background check",
};
export function CommunicationCard() {
  const load = useServerFn(getCommunication);
  const save = useServerFn(setCommunication);
  const loadScheduling = useServerFn(getScheduling);
  const saveScheduling = useServerFn(setScheduling);
  const q = useQuery({ queryKey: ["communication"], queryFn: () => load() });
  const sched = useQuery({ queryKey: ["scheduling"], queryFn: () => loadScheduling() });
  const [pending, setPending] = useState<Record<string, boolean>>({});
  const [busy, setBusy] = useState<Record<string, boolean>>({});
  const [bookPending, setBookPending] = useState<boolean | null>(null);
  const [bookBusy, setBookBusy] = useState(false);
  const [confirmBookOn, setConfirmBookOn] = useState(false);
  const [providersOpen, setProvidersOpen] = useState(false);

  async function toggleBookFromLinks(on: boolean) {
    const prev = sched.data?.bookFromLinks.on ?? false;
    setBookPending(on);
    setBookBusy(true);
    try {
      const res = await saveScheduling({ data: { book_from_links: on } });
      if (!res.ok) {
        setBookPending(prev);
        toast.error(res.error ?? "Could not save.");
      }
    } catch (error) {
      setBookPending(prev);
      toast.error(error instanceof Error ? error.message : "Could not save.");
    } finally {
      await sched.refetch();
      setBookPending(null);
      setBookBusy(false);
    }
  }
  return <Section title="Communication">
    {q.isPending ? <Cursor /> : q.error ? <ErrorLine error={q.error} onRetry={() => void q.refetch()} /> : !q.data.ready ?
      <p className="text-xs text-muted-foreground">Automatic replies are not set up on this account yet.</p> : <>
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
        {kind.kind === "scheduling" && sched.data?.ready ? (() => {
          const b = sched.data.bookFromLinks;
          const checked = bookPending ?? b.on;
          return <div className="mt-3 space-y-3 border-t border-border pt-3">
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0 space-y-1">
                <label htmlFor="book-from-links" className="text-sm font-medium">{b.copy.title}</label>
                {!b.schedulingOn ? <p className="text-xs text-muted-foreground">Turn on "Arrange interview times" first.</p> : null}
              </div>
              <Switch id="book-from-links" checked={checked} disabled={!b.schedulingOn || bookBusy}
                onCheckedChange={(on) => {
                  if (on) setConfirmBookOn(true);
                  else void toggleBookFromLinks(false);
                }} />
            </div>
            <p className="border border-border p-2 text-xs text-muted-foreground break-words">{b.status}</p>
            <p className="break-words text-sm">{b.copy.summary}</p>
            <div className="grid gap-3 text-xs sm:grid-cols-2">
              {[["It will", b.copy.will], ["It will never", b.copy.never]].map(([title, lines]) => (
                <div key={String(title)}>
                  <h4 className="font-medium">{String(title)}</h4>
                  <ul className="list-disc space-y-1 pl-4">{(lines as string[]).map((line) => <li key={line}>{line}</li>)}</ul>
                </div>
              ))}
            </div>
            <div>
              <Button type="button" variant="outline" aria-expanded={providersOpen}
                className="h-auto min-h-11 max-w-full whitespace-normal text-left normal-case tracking-normal"
                onClick={() => setProvidersOpen((v) => !v)}>
                What happens with each scheduling system's links
              </Button>
              {providersOpen ? (
                <div className="mt-2 divide-y divide-border border border-border">
                  {b.providers.map((p) => (
                    <div key={p.key} className="space-y-1 p-2 text-xs">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-medium">{p.name}</span>
                        <span className="border border-border px-1.5 py-0.5 text-muted-foreground">
                          {p.design === "notice_only" ? "You pick" : "Could be booked for you (not switched on)"}
                        </span>
                      </div>
                      <p className="break-words text-muted-foreground">{p.note}</p>
                    </div>
                  ))}
                </div>
              ) : null}
            </div>
            <Dialog open={confirmBookOn} onOpenChange={setConfirmBookOn}>
              <DialogContent>
                <DialogTitle>Book from scheduling links?</DialogTitle>
                <DialogDescription asChild>
                  <div className="space-y-2 text-sm">
                    <p>{b.copy.summary}</p>
                    <ul className="list-disc space-y-1 pl-4 text-xs">
                      {b.copy.never.map((line) => <li key={line}>{line}</li>)}
                    </ul>
                  </div>
                </DialogDescription>
                <div className="flex flex-wrap gap-2">
                  <Button type="button" variant="outline" className="min-h-11" onClick={() => setConfirmBookOn(false)}>Cancel</Button>
                  <Button type="button" className="min-h-11" disabled={bookBusy} onClick={() => { setConfirmBookOn(false); void toggleBookFromLinks(true); }}>Turn on</Button>
                </div>
              </DialogContent>
            </Dialog>
          </div>;
        })() : null}
      </article>)}</div>
    </>}
  </Section>;
}