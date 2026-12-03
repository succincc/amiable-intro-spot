import { Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { getRejections } from "@/lib/rejections.functions";
import { relTime } from "@/hooks/use-mission-control";
import { ErrorLine } from "./async-state";

export function RejectionsCard() {
  const load = useServerFn(getRejections);
  const q = useQuery({
    queryKey: ["rejections"],
    queryFn: () => load(),
    refetchOnWindowFocus: false,
  });

  if (q.isPending) {
    return (
      <section aria-busy="true" className="space-y-3 border border-border bg-card p-4">
        <div className="h-5 w-32 animate-pulse bg-muted" />
        <div className="h-12 animate-pulse bg-muted" />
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

  const d = q.data;
  const maxWeek = Math.max(1, ...d.byWeek.map((w) => w.n));

  return (
    <section className="space-y-3 border border-border bg-card p-4">
      <h2 className="text-sm font-medium">Rejections</h2>
      {d.total === 0 && d.unplaced === 0 ? (
        <p className="text-xs text-muted-foreground">No rejections recorded.</p>
      ) : (
        <>
          <div className="grid grid-cols-2 gap-3 text-xs sm:grid-cols-5">
            <div>
              <div className="text-xl font-medium">{d.total}</div>
              <div className="text-muted-foreground">Total</div>
            </div>
            <div>
              <div className="text-xl font-medium">{d.afterInterview}</div>
              <div className="text-muted-foreground">After an interview</div>
            </div>
            <div>
              <div className="text-xl font-medium">{d.positionsClosed}</div>
              <div className="text-muted-foreground">Position withdrawn by the employer</div>
            </div>
            <div>
              <div className="text-xl font-medium">{d.last7}</div>
              <div className="text-muted-foreground">Last 7 days</div>
            </div>
            <div>
              <div className="text-xl font-medium">{d.last30}</div>
              <div className="text-muted-foreground">Last 30 days</div>
            </div>
          </div>

          <div className="space-y-1">
            <div className="flex h-12 items-end gap-1.5" aria-label="Rejections by week">
              {d.byWeek.map((w) => {
                const pct = w.n === 0 ? 6 : Math.max(14, Math.round((w.n / maxWeek) * 100));
                return (
                  <div
                    key={w.week}
                    title={`Week of ${w.week}: ${w.n}`}
                    className="flex h-full flex-1 flex-col justify-end"
                  >
                    <div
                      className={w.n > 0 ? "w-full bg-primary/70" : "w-full bg-muted"}
                      style={{ height: `${pct}%` }}
                    />
                  </div>
                );
              })}
            </div>
            {d.medianDaysAfterApplying != null ? (
              <p className="text-xs text-muted-foreground">
                typically {d.medianDaysAfterApplying} days after applying
              </p>
            ) : null}
          </div>

          {d.unplaced > 0 ? (
            <p className="text-xs text-muted-foreground">
              {d.unplaced} rejection emails could not be tied to one application (you applied to more than one role at that employer). See{" "}
              <Link to="/inbox" className="underline">Inbox, Not selected</Link>.
            </p>
          ) : null}

          {d.recent.length > 0 ? (
            <ul className="divide-y divide-border border border-border text-xs">
              {d.recent.slice(0, 5).map((item) => (
                <li key={`${item.job_id}-${item.at}`} className="flex flex-col gap-1 p-2.5 sm:flex-row sm:items-center sm:justify-between">
                  <div className="min-w-0 space-y-0.5">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="break-words font-medium">{item.company ?? "Employer"}</span>
                      {item.kind === "position_closed" ? (
                        <span className="border border-border px-1.5 py-0.5 text-[11px] text-muted-foreground">Position closed</span>
                      ) : null}
                      {item.afterInterview ? (
                        <span className="border border-border px-1.5 py-0.5 text-[11px] text-warning">After interview</span>
                      ) : null}
                    </div>
                    {item.title ? <div className="break-words text-muted-foreground">{item.title}</div> : null}
                  </div>
                  <span className="shrink-0 text-muted-foreground" title={new Date(item.at).toLocaleString()}>
                    {relTime(item.at)}
                  </span>
                </li>
              ))}
            </ul>
          ) : null}
        </>
      )}
    </section>
  );
}