import { useEffect, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Button } from "@/components/ui/button";
import { getResolveStatus, resolveAll } from "@/lib/resolveall.functions";
import type { ResolveItem } from "@/lib/resolveall.server";
import { relTime } from "@/hooks/use-mission-control";
import { ErrorLine } from "./async-state";

const POLL_MS = 10_000;
const POLL_LIMIT_MS = 5 * 60 * 1000;

export function ResolveAllCard({ onOpenItem }: { onOpenItem: (item: ResolveItem) => void }) {
  const qc = useQueryClient();
  const load = useServerFn(getResolveStatus);
  const run = useServerFn(resolveAll);
  const [pollUntil, setPollUntil] = useState<number>(0);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [notStarted, setNotStarted] = useState(false);
  const startedPolling = useRef(false);

  const q = useQuery({
    queryKey: ["resolve-status"],
    queryFn: () => load(),
    refetchOnWindowFocus: false,
  });

  const isPendingPass = Boolean(q.data?.pending) && Date.now() < pollUntil;

  useEffect(() => {
    if (q.data?.pending && !startedPolling.current) {
      startedPolling.current = true;
      setPollUntil(Date.now() + POLL_LIMIT_MS);
    }
    if (q.data && !q.data.pending) {
      startedPolling.current = false;
    }
  }, [q.data]);

  useEffect(() => {
    if (!isPendingPass) return;
    const id = window.setInterval(() => {
      if (Date.now() >= pollUntil) {
        window.clearInterval(id);
        return;
      }
      void q.refetch();
    }, POLL_MS);
    return () => window.clearInterval(id);
  }, [isPendingPass, pollUntil, q]);

  async function onResolve() {
    setBusy(true);
    setErr(null);
    setNotStarted(false);
    try {
      const res = await run();
      qc.setQueryData(["resolve-status"], res);
      if (res.pending) {
        startedPolling.current = true;
        setPollUntil(Date.now() + POLL_LIMIT_MS);
      } else if (res.started === false) {
        setNotStarted(true);
      }
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Could not start Resolve All.");
    } finally {
      setBusy(false);
    }
  }

  if (q.isPending) {
    return (
      <section aria-busy="true" className="space-y-3 border border-border bg-card p-4">
        <div className="h-6 w-56 animate-pulse bg-muted" />
        <div className="h-14 animate-pulse bg-muted" />
      </section>
    );
  }
  if (q.error || !q.data) {
    return (
      <section className="border border-border bg-card p-4">
        <ErrorLine error={q.error} onRetry={() => void q.refetch()} />
      </section>
    );
  }

  const data = q.data;
  const last = data.last;

  return (
    <section className="space-y-4 border border-border bg-card p-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="space-y-0.5">
          <h2 className="text-sm font-medium">Resolve All &amp; Resume Applying</h2>
          <p className="text-xs text-muted-foreground">
            {data.waitingPostings} applications are waiting on your answers
          </p>
        </div>
        <Button type="button" className="min-h-11" disabled={!data.ready || busy || Boolean(data.pending)} onClick={() => void onResolve()}>
          {busy ? "Starting…" : "Resolve All & Resume Applying"}
        </Button>
      </div>

      {!data.ready ? <p className="text-xs text-warning">Not switched on yet</p> : null}
      {data.pending ? <p role="status" className="text-xs text-primary">Working through your questions...</p> : null}
      {notStarted && !data.pending ? (
        <p role="status" className="text-xs text-muted-foreground">
          Could not start a pass just now. The same pass runs at the start of every round; your saved answers are used there.
        </p>
      ) : null}
      {data.stalled === true ? (
        <p className="text-xs text-warning">The last pass you asked for did not finish. You can ask again.</p>
      ) : null}
      {err ? <p role="alert" className="text-xs text-destructive">{err}</p> : null}

      {last ? (
        <div className="space-y-3">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div className="border border-border p-3">
              <div className="text-2xl font-medium">{last.resolved}</div>
              <div className="text-xs font-medium">Resolved</div>
              <p className="text-xs text-muted-foreground">questions answered from your record, your confirmed preferences and calculations</p>
            </div>
            <div className="border border-border p-3">
              <div className="text-2xl font-medium">{last.released}</div>
              <div className="text-xs font-medium">Released</div>
              <p className="text-xs text-muted-foreground">applications back in the queue; they are sent in the next rounds, within your daily cap</p>
            </div>
            <div className="border border-border p-3">
              <div className="text-2xl font-medium">{last.remainingCount}</div>
              <div className="text-xs font-medium">Remaining</div>
              <p className="text-xs text-muted-foreground">questions only you can answer</p>
            </div>
          </div>
          {last.at ? (
            <p className="text-xs text-muted-foreground">Last run: {relTime(last.at)} ({new Date(last.at).toLocaleString()})</p>
          ) : null}
          {last.remaining.length > 0 ? (
            <ul className="divide-y divide-border border border-border">
              {last.remaining.map((item) => (
                <li key={item.ask} className="flex flex-col gap-2 p-3 sm:flex-row sm:items-center sm:justify-between">
                  <div className="min-w-0 space-y-0.5">
                    <div className="break-words text-sm">{item.label}</div>
                    {item.cut ? (
                      <p className="text-xs text-muted-foreground">
                        Only the start of this question was recorded; it will be read in full on the next visit.
                      </p>
                    ) : null}
                    <div className="text-xs text-muted-foreground">
                      {typeof item.freedSoFar === "number"
                        ? `Answer in this order: this frees ${item.freesInOrder} application${item.freesInOrder === 1 ? "" : "s"}; ${item.freedSoFar} freed once this and the ones above are answered`
                        : `Answering this frees ${item.freesAlone} application${item.freesAlone === 1 ? "" : "s"} (on ${item.postings})`}
                    </div>
                  </div>
                  <Button type="button" variant="outline" size="sm" className="min-h-10 shrink-0" onClick={() => onOpenItem(item)}>
                    Answer
                  </Button>
                </li>
              ))}
            </ul>
          ) : null}
        </div>
      ) : null}
    </section>
  );
}