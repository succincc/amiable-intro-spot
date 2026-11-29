import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Button } from "@/components/ui/button";
import { getKnowledge } from "@/lib/knowledge.functions";
import { relTime } from "@/hooks/use-mission-control";
import { Cursor, ErrorLine } from "./async-state";
export function KnowledgeSummary() {
  const load = useServerFn(getKnowledge);
  const q = useQuery({ queryKey: ["knowledge"], queryFn: () => load(), staleTime: 30_000 });
  const [open, setOpen] = useState<Record<string, boolean>>({});
  return <div className="min-w-0 space-y-3 border-t border-border pt-4">
    <h3 className="text-sm font-medium">What we know about you</h3>
    {q.isPending ? <Cursor /> : q.error ? <ErrorLine error={q.error} onRetry={() => void q.refetch()} /> : !q.data.ready || !q.data.summary ? <p className="text-xs text-muted-foreground">Your summary appears after the next applying round.</p> : <>
      {q.data.askNow.length ? <p className="text-xs">{q.data.askNow.length} fact(s) below would let waiting applications go: answer them once in "Applications waiting on you".</p> : null}
      {([['verified', 'You told us'], ['derived', 'Worked out from what you told us'], ['unknown', 'Not known yet']] as const).map(([key, title]) => <div key={key}>
        <Button variant="ghost" className="h-auto min-h-11 w-full justify-start whitespace-normal text-left" aria-expanded={open[key] ?? false} onClick={() => setOpen({ ...open, [key]: !open[key] })}>{title} ({q.data.summary?.[key].length ?? 0})</Button>
        {open[key] ? <ul className="space-y-3 py-2">{q.data.summary?.[key].filter((entry) => !/date of birth|birth ?date|\bdob\b/i.test(`${entry.id} ${entry.label}`)).map((entry, i) => <li key={`${entry.id}-${i}`} className="min-w-0 break-words text-sm"><span className="font-medium">{entry.label}</span>{entry.value ? `: ${entry.value}` : ""}{entry.why ? <p className="text-xs text-muted-foreground">{entry.why}</p> : null}{entry.evidence?.length ? <ul className="list-disc pl-4 text-xs text-muted-foreground">{entry.evidence.map((line, n) => <li key={n}>{line}</li>)}</ul> : null}</li>)}</ul> : null}
      </div>)}
      {q.data.builtAt ? <p className="text-xs text-muted-foreground">Last read {relTime(q.data.builtAt)}</p> : null}
    </>}
  </div>;
}