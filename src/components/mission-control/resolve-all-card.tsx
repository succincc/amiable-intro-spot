import { useState } from "react";
import { ChevronDown } from "lucide-react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Button } from "@/components/ui/button";
import { getActivity } from "@/lib/journey.functions";
import { getResolveStatus, resolveAll } from "@/lib/resolveall.functions";
import type { ResolveItem } from "@/lib/resolveall.server";
import { clockTime, relTime } from "@/hooks/use-mission-control";
import { ErrorLine } from "./async-state";
import { groupRemaining } from "./review-answer-state";

const POLL_MS = 30_000;
const LAYER_COPY = {
  yours: ["Yours to answer", "Only you can say these. Each is asked once."],
  researchable: ["We are looking these up", "For example a previous employer's address. Nothing to do unless we ask you to choose."],
  recognition: ["We could not read these", "The form's wording was not understood. We are working on it; you may answer one if you wish."],
  "form execution": ["Answered, but the form did not take it", "Your answer is on file. The next attempt tries again."],
  external: ["Waiting on something else", "For example the daily allowance of the writing model."],
};

export function ResolveAllCard({ onOpenItem }: { onOpenItem: (item: ResolveItem) => void }) {
  const qc = useQueryClient();
  const load = useServerFn(getResolveStatus);
  const run = useServerFn(resolveAll);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [notStarted, setNotStarted] = useState(false);

  // The question count is the Questions page's and the Home badge's (getActivity counts.question).
  const loadActivity = useServerFn(getActivity);
  const activity = useQuery({ queryKey: ["activity"], queryFn: () => loadActivity({ data: { days: 14, limit: 100 } }), refetchInterval: 60_000 });
  const questions = activity.data ? activity.data.counts.question : null;
  const q = useQuery({
    queryKey: ["resolve-status"],
    queryFn: () => load(),
    refetchOnMount: "always",
    refetchOnWindowFocus: true,
    refetchInterval: (query) => (query.state.data?.pending ? POLL_MS : false),
  });

  async function onResolve() {
    setBusy(true);
    setErr(null);
    setNotStarted(false);
    try {
      const res = await run();
      qc.setQueryData(["resolve-status"], res);
      if (!res.pending && res.started === false) {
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
      <section aria-busy="true" className="glass space-y-3 rounded-3xl p-5">
        <div className="h-6 w-56 animate-pulse rounded-lg bg-muted" />
        <div className="h-14 animate-pulse rounded-2xl bg-muted" />
      </section>
    );
  }
  if (q.error || !q.data) {
    return (
      <section className="glass rounded-3xl p-5">
        <ErrorLine error={q.error} onRetry={() => void q.refetch()} />
      </section>
    );
  }

  const data = q.data;
  const last = data.last;
  const groups = groupRemaining(last?.remaining ?? []);
  const yours = groups.find((group) => group.layer === "yours")?.items.length ?? 0;
  const ours = (last?.remaining.length ?? 0) - yours;
  const finishedAfterRequest = Boolean(
    last && (!data.requestedAt || Date.parse(last.at) >= Date.parse(data.requestedAt)),
  );
  const statusLine = data.pending
    ? {
        text: `Requested ${clockTime(data.requestedAt)}: waiting for its turn (application rounds go first)`,
        tone: "text-primary",
      }
    : data.stalled === true
      ? {
          text: "No result after 30 minutes: press again",
          tone: "text-warning",
        }
      : finishedAfterRequest && last
        ? {
            text: `Finished ${clockTime(last.at)}: ${last.resolved} settled, ${last.released} back in line to send`,
            tone: "text-muted-foreground",
          }
        : null;

  return (
    <section id="resolve-all" className="glass space-y-4 rounded-3xl p-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0 flex-1 space-y-1">
          <h2 className="type-section">Resolve all</h2>
          <p className="text-xs text-muted-foreground">
            {questions === null ? "…" : `${questions.toLocaleString()} question${questions === 1 ? "" : "s"} waiting on you`}
            {data.waitingPostings > 0 ? `, holding ${data.waitingPostings.toLocaleString()} jobs` : ""}. Resolve all answers what your profile and resume
            support, and never guesses citizenship, work authorization, sponsorship, clearance, disability, veteran, criminal,
            prior employment, termination, conflict, non-compete, SSN or date of birth.
          </p>
        </div>
        <Button type="button" className="min-h-11 w-full sm:w-auto" disabled={!data.ready || busy || Boolean(data.pending)} onClick={() => void onResolve()}>
          {busy ? "Starting…" : "Resolve all and resume applying"}
        </Button>
      </div>

      {!data.ready ? <p className="text-xs text-warning">Not switched on yet</p> : null}
      {statusLine ? <p role="status" className={`text-xs ${statusLine.tone}`}>{statusLine.text}</p> : null}
      {notStarted && !data.pending ? (
        <p role="status" className="text-xs text-muted-foreground">
          Could not start a pass just now. The same pass runs at the start of every round; your saved answers are used there.
        </p>
      ) : null}
      {err ? <p role="alert" className="text-xs text-destructive">{err}</p> : null}

      {last ? (
        <details className="group space-y-3" open={finishedAfterRequest && Boolean(data.requestedAt)}>
          <summary className="flex min-h-11 cursor-pointer items-center justify-between gap-2 rounded-xl text-sm font-medium text-primary">
            What was settled, and what is left ({last.remainingCount} left)
            <ChevronDown aria-hidden="true" className="size-4 transition-transform duration-200 group-open:rotate-180" />
          </summary>
          <div className="space-y-3 pt-3">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div className="rounded-2xl border border-border bg-muted p-3">
              <div className="text-2xl font-medium">{last.resolved}</div>
              <div className="text-xs font-medium">Settled</div>
              <p className="text-xs text-muted-foreground">Questions answered from your record, your confirmed preferences and calculations</p>
            </div>
            <div className="rounded-2xl border border-border bg-muted p-3">
              <div className="text-2xl font-medium">{last.released}</div>
              <div className="text-xs font-medium">Back in line</div>
              <p className="text-xs text-muted-foreground">applications back in the queue; they are sent in the next rounds, within your daily cap</p>
            </div>
            <div className="rounded-2xl border border-border bg-muted p-3">
              <div className="text-2xl font-medium">{last.remainingCount}</div>
              <div className="text-xs font-medium">Left</div>
              <p className="text-xs text-muted-foreground">{yours} for you to answer, {ours} we are working on</p>
            </div>
          </div>
          {last.at ? (
            <p className="text-xs text-muted-foreground">Last run: {relTime(last.at)} ({new Date(last.at).toLocaleString()})</p>
          ) : null}
          {last.remaining.length > 0 ? (
            <div className="space-y-4">
              {groups.filter((group) => group.items.length > 0).map((group) => (
                <div key={group.layer} className="space-y-2">
                  <h3 className="text-sm font-medium">{LAYER_COPY[group.layer][0]} ({group.items.length})</h3>
                  <p className="text-xs text-muted-foreground">{LAYER_COPY[group.layer][1]}</p>
                  <ul className="divide-y divide-border overflow-hidden rounded-2xl border border-border">
              {group.items.map((item) => (
                <li key={item.ask} className="flex flex-col gap-2 p-3 sm:flex-row sm:items-center sm:justify-between">
                  <div className="min-w-0 space-y-0.5">
                    <div className="break-words text-sm">{item.label}</div>
                    {item.cut ? (
                      <p className="text-xs text-muted-foreground">
                        Only the start of this question was recorded; it will be read in full on the next visit.
                      </p>
                    ) : null}
                    <div className="text-xs text-muted-foreground">
                      {group.layer !== "yours" ? `on ${item.postings} applications` : typeof item.freedSoFar === "number"
                        ? `Answer in this order: this frees ${item.freesInOrder} application${item.freesInOrder === 1 ? "" : "s"}; ${item.freedSoFar} freed once this and the ones above are answered`
                        : `Answering this frees ${item.freesAlone} application${item.freesAlone === 1 ? "" : "s"} (on ${item.postings})`}
                    </div>
                  </div>
                  {group.layer === "yours" || group.layer === "recognition" ? (
                    <Button type="button" variant={group.layer === "recognition" ? "link" : "outline"} size="sm" className="min-h-11 shrink-0" onClick={() => onOpenItem(item)}>
                      {group.layer === "recognition" ? "Answer it anyway" : "Answer"}
                    </Button>
                  ) : null}
                </li>
              ))}
                  </ul>
                </div>
              ))}
            </div>
          ) : null}
          </div>
        </details>
      ) : null}
    </section>
  );
}