import { useEffect, useRef } from "react";
import { Link } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { ChevronRight, CircleCheck, Clock, Loader2 } from "lucide-react";
import { getStartProgress } from "@/lib/startprogress.functions";
import {
  deriveStages,
  rememberSample,
  type ProgressCounts,
  type ReadSample,
  type Stage,
} from "@/lib/startprogress";
import { useRealtimeInvalidate } from "@/hooks/use-mission-control";
import { ErrorLine } from "./async-state";

// Home, while ApplyNow runs: what it is doing right now, as three stages
// (Finding jobs, Checking fit, Applying), each done, at work or next, with an
// estimate worded "about" (startprogress.ts). Counts only, from
// getStartProgress. Live from the realtime feeds of `runs` and `jobs` (one
// channel each for the whole panel), asked again at most once in 15 seconds
// however often they change.

const KEY = ["startProgress"] as const;
/** At most one request in this long, however many changes arrive. */
export const MIN_GAP_MS = 15_000;

const STATE_WORDS: Record<Stage["state"], string> = {
  done: "Done",
  active: "Working now",
  waiting: "Up next",
};

export function StartProgress() {
  const load = useServerFn(getStartProgress);
  const qc = useQueryClient();
  const lastAsked = useRef(0);
  const trailing = useRef<ReturnType<typeof setTimeout> | null>(null);
  const samples = useRef<ReadSample[]>([]);
  useRealtimeInvalidate("runs", [[...KEY]]);
  useRealtimeInvalidate("jobs", [[...KEY]]);
  useEffect(
    () => () => {
      if (trailing.current) clearTimeout(trailing.current);
    },
    [],
  );
  const q = useQuery({
    queryKey: KEY,
    queryFn: async (): Promise<ProgressCounts> => {
      // A change inside the gap answers with what is on screen and asks once when the gap is over.
      const cached = qc.getQueryData<ProgressCounts>(KEY);
      const wait = lastAsked.current + MIN_GAP_MS - Date.now();
      if (cached && wait > 0) {
        trailing.current ??= setTimeout(() => {
          trailing.current = null;
          void qc.invalidateQueries({ queryKey: KEY });
        }, wait);
        return cached;
      }
      lastAsked.current = Date.now();
      return load({ data: { tzOffsetMinutes: new Date().getTimezoneOffset() } });
    },
    refetchInterval: 60_000,
    refetchOnWindowFocus: true,
    staleTime: MIN_GAP_MS,
  });
  // The reading pace is observed between refreshes: an earlier sample of the same catch-up.
  const prev = q.data?.catchUp
    ? (samples.current.find((s) => s.startedAt === q.data?.catchUp?.startedAt) ?? null)
    : null;
  useEffect(() => {
    if (q.data) samples.current = rememberSample(samples.current, q.data);
  }, [q.data]);

  return (
    <section
      aria-labelledby="home-doing"
      className="glass-card space-y-3 rounded-3xl border border-border p-5 sm:p-6"
    >
      {q.isPending ? (
        <div aria-busy="true" className="space-y-3">
          <h2
            id="home-doing"
            className="text-xs font-medium uppercase tracking-[0.08em] text-muted-foreground"
          >
            What ApplyNow is doing
          </h2>
          {[0, 1, 2].map((i) => (
            <div
              key={i}
              className="h-10 animate-pulse rounded-xl bg-muted motion-reduce:animate-none"
            />
          ))}
        </div>
      ) : q.error || !q.data ? (
        <>
          <h2
            id="home-doing"
            className="text-xs font-medium uppercase tracking-[0.08em] text-muted-foreground"
          >
            What ApplyNow is doing
          </h2>
          <ErrorLine error={q.error ?? new Error("No answer")} onRetry={() => void q.refetch()} />
        </>
      ) : (
        <StageList data={q.data} prev={prev} />
      )}
    </section>
  );
}

function StageList({ data, prev }: { data: ProgressCounts; prev: ReadSample | null }) {
  const { sinceText, stages } = deriveStages(data, { prev });
  return (
    <>
      <div className="flex items-baseline justify-between gap-2">
        <h2
          id="home-doing"
          className="text-xs font-medium uppercase tracking-[0.08em] text-muted-foreground"
        >
          What ApplyNow is doing
        </h2>
        <span className="shrink-0 text-xs text-muted-foreground">{sinceText}</span>
      </div>
      <ol className="space-y-3">
        {stages.map((s, i) => (
          <li key={s.key} className="flex items-start gap-3">
            <StageIcon state={s.state} />
            <div className="min-w-0 flex-1 space-y-0.5">
              <p
                className={`text-sm font-semibold ${s.state === "waiting" ? "text-muted-foreground" : "text-foreground"}`}
              >
                {i + 1}. {s.title}
                <span className="sr-only">: {STATE_WORDS[s.state]}</span>
              </p>
              <p className="break-words text-sm text-foreground">{s.line}</p>
              {s.estimate ? (
                <p className="break-words text-xs text-muted-foreground">{s.estimate}</p>
              ) : null}
              {s.link ? (
                <Link
                  to={s.link.to}
                  className="inline-flex min-h-11 items-center gap-1 text-xs font-medium text-primary underline-offset-4 hover:underline"
                >
                  {s.link.label}
                  <ChevronRight className="size-3.5" aria-hidden="true" />
                </Link>
              ) : null}
            </div>
          </li>
        ))}
      </ol>
    </>
  );
}

function StageIcon({ state }: { state: Stage["state"] }) {
  const cls = "mt-0.5 size-5 shrink-0";
  if (state === "done") return <CircleCheck className={`${cls} text-success`} aria-hidden="true" />;
  if (state === "active")
    return (
      <Loader2
        className={`${cls} animate-spin text-primary motion-reduce:animate-none`}
        aria-hidden="true"
      />
    );
  return <Clock className={`${cls} text-muted-foreground`} aria-hidden="true" />;
}
