import { lazy, Suspense, useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { getHomeStats } from "@/lib/homestats.functions";
import { dayOf, type DayPoint, type HomeStats, type Range } from "@/lib/homestats";
import { ErrorLine } from "./async-state";

// Home's numbers and its progress chart (GENESIS, GEN-PANEL), from
// getHomeStats: the member's own records only. "Applications" are sends
// ApplyNow made; an attempt or a send that was not seen to land is never one.

export const RANGE_LABEL: Record<Range, string> = {
  today: "Today",
  "7d": "Last 7 days",
  "30d": "Last 30 days",
  all: "All time",
};
const RANGES = ["today", "7d", "30d", "all"] as const;
const SHORT_LABEL: Record<Range, string> = { today: "Today", "7d": "7 days", "30d": "30 days", all: "All" };

// The chart itself (recharts) is fetched only when there is a period to draw.
const HomeProgressChart = lazy(() =>
  import("./home-progress-chart").then((m) => ({ default: m.HomeProgressChart })),
);

/** Every day of the range, with zero where nothing happened (a chart with gaps reads as missing data). */
export function filledSeries(s: HomeStats, tzOffsetMinutes: number): DayPoint[] {
  const byDay = new Map(s.series.map((p) => [p.day, p]));
  const dayOf = (t: number) => new Date(t - tzOffsetMinutes * 60_000).toISOString().slice(0, 10);
  const until = Date.parse(s.until);
  const first = s.since
    ? Date.parse(s.since)
    : s.series[0]
      ? Date.parse(`${s.series[0].day}T12:00:00Z`) + tzOffsetMinutes * 60_000
      : until;
  const out: DayPoint[] = [];
  const seen = new Set<string>();
  const zero = (day: string): DayPoint => ({
    day,
    submitted: 0,
    confirmed: 0,
    interviews: 0,
    offers: 0,
    rejections: 0,
  });
  for (let t = first; t <= until + 1; t += 86_400_000) {
    const d = dayOf(t);
    if (seen.has(d)) continue;
    seen.add(d);
    out.push(byDay.get(d) ?? zero(d));
  }
  const last = dayOf(until);
  if (!seen.has(last)) out.push(byDay.get(last) ?? zero(last));
  return out;
}

/** The running total of applications sent across the range, a point a day. */
export function runningTotal(days: DayPoint[]): Array<{ day: string; total: number }> {
  let n = 0;
  return days.map((d) => ({ day: d.day, total: (n += d.submitted) }));
}

export function useHomeStats(range: Range) {
  const load = useServerFn(getHomeStats);
  const tz = typeof window === "undefined" ? 0 : new Date().getTimezoneOffset();
  return useQuery({
    queryKey: ["homeStats", range],
    queryFn: () => load({ data: { range, tzOffsetMinutes: tz } }),
    refetchInterval: 120_000,
    refetchOnWindowFocus: true,
  });
}

/** A subtle segmented control: Today / Last 7 days / Last 30 days / All time. */
export function RangeFilter({ range, onChange }: { range: Range; onChange: (r: Range) => void }) {
  return (
    <div
      role="radiogroup"
      aria-label="Time range"
      className="grid w-full grid-cols-4 rounded-full border border-border bg-muted/40 p-0.5 sm:inline-grid sm:w-auto"
    >
      {RANGES.map((r) => (
        <button
          key={r}
          type="button"
          role="radio"
          aria-checked={range === r}
          aria-label={RANGE_LABEL[r]}
          onClick={() => onChange(r)}
          className={`min-h-11 rounded-full px-3 text-xs font-medium transition-colors motion-reduce:transition-none sm:text-sm ${
            range === r
              ? "bg-background/80 text-foreground shadow-sm"
              : "text-muted-foreground hover:text-foreground"
          }`}
        >
          <span className="sm:hidden">{SHORT_LABEL[r]}</span>
          <span className="hidden sm:inline">{RANGE_LABEL[r]}</span>
        </button>
      ))}
    </div>
  );
}

function Tile({
  label,
  value,
  caption,
}: {
  label: string;
  value: number | null;
  caption?: string | null;
}) {
  return (
    <div className="glass-card min-w-0 rounded-2xl border border-border p-3 sm:p-5">
      <p className="break-words text-xs text-muted-foreground sm:text-sm">{label}</p>
      <p className="mt-1 text-3xl font-semibold tabular-nums tracking-tight text-foreground sm:text-5xl">
        {value === null ? <span className="text-muted-foreground">…</span> : value.toLocaleString()}
      </p>
      {caption ? <p className="mt-1 break-words text-xs text-muted-foreground">{caption}</p> : null}
    </div>
  );
}

/** Applications sent today (the member's own day), from any period's figures: every period ends today. */
export function sentToday(s: HomeStats, tzOffsetMinutes: number): number {
  if (s.range === "today") return s.applications.submitted;
  const today = dayOf(s.until, tzOffsetMinutes);
  return s.series.find((p) => p.day === today)?.submitted ?? 0;
}

/** The period's confirmed rate in words: of the applications sent in it, how many the employer confirmed. */
export function confirmedRateText(s: HomeStats): string | null {
  const r = s.rates.confirmed;
  if (!r || r.of <= 0) return null;
  const share = `${r.count.toLocaleString()} of ${r.of.toLocaleString()}`;
  return r.tooFewToTell || r.rate === null
    ? `Confirmed: ${share} (too few for a rate yet)`
    : `Confirmed rate: ${Math.round(r.rate * 100)}% (${share})`;
}

/**
 * Applications / Interviews / Offers, large. Null while loading. With `range`, labelled as history: the
 * chosen period (the Progress card's filter), apart from what is happening now.
 */
export function HomeTiles({ stats, range }: { stats: HomeStats | null; range?: Range }) {
  const a = stats?.applications;
  const rate = stats ? confirmedRateText(stats) : null;
  return (
    <section aria-labelledby={range ? "home-history" : undefined} className="space-y-2">
      {range ? (
        <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5 px-1">
          <h2
            id="home-history"
            className="text-xs font-medium uppercase tracking-[0.08em] text-muted-foreground"
          >
            History · {RANGE_LABEL[range]}
          </h2>
          {rate ? <p className="text-xs text-muted-foreground">{rate}</p> : null}
        </div>
      ) : null}
      <div className="grid grid-cols-3 gap-2 sm:gap-4">
        <Tile
          label="Applications"
          value={a ? a.submitted : null}
          caption={a ? `${a.confirmed.toLocaleString()} confirmed` : null}
        />
        <Tile label="Interviews" value={stats ? stats.employer.interviews : null} />
        <Tile label="Offers" value={stats ? stats.employer.offers : null} />
      </div>
    </section>
  );
}

/** The few words under the chart: confirmed, awaiting, heard back; and what is never counted, apart. */
export function progressLines(s: HomeStats): string[] {
  const o = s.outcomes;
  const lines: string[] = [];
  if (o.submitted > 0) {
    const awaiting = Math.max(0, o.submitted - o.confirmed);
    const heard = o.interview + o.offer + o.rejected;
    lines.push(
      [
        `${o.confirmed.toLocaleString()} confirmed by the employer`,
        awaiting ? `${awaiting.toLocaleString()} sent, awaiting confirmation` : null,
        heard ? `heard back on ${heard.toLocaleString()}` : null,
      ]
        .filter(Boolean)
        .join(" · "),
    );
  }
  if (s.notApplications.uncertainNow > 0) {
    lines.push(
      `Not counted as applications: ${s.notApplications.uncertainNow.toLocaleString()} may already be sent but were not confirmed; they are never sent twice.`,
    );
  }
  return lines;
}

/** The "Your progress" card: the running total of applications sent, for the chosen period. */
export function ProgressCard({
  stats,
  range,
  onRange,
  pending,
  error,
  onRetry,
}: {
  stats: HomeStats | null;
  range: Range;
  onRange: (r: Range) => void;
  pending: boolean;
  error: unknown;
  onRetry: () => void;
}) {
  const tz = typeof window === "undefined" ? 0 : new Date().getTimezoneOffset();
  const data = useMemo(() => (stats ? runningTotal(filledSeries(stats, tz)) : []), [stats, tz]);
  const empty = stats !== null && stats.applications.submitted === 0;
  return (
    <section
      aria-labelledby="home-progress"
      className="glass-card rounded-2xl border border-border p-4 sm:p-6"
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 id="home-progress" className="text-lg font-semibold text-foreground">
          Your progress
        </h2>
        <RangeFilter range={range} onChange={onRange} />
      </div>
      <div className="mt-4">
        {pending ? (
          <div
            aria-busy="true"
            className="h-48 animate-pulse rounded-xl bg-muted motion-reduce:animate-none"
          />
        ) : error || !stats ? (
          <ErrorLine error={error} onRetry={onRetry} />
        ) : empty ? (
          <p className="flex h-32 items-center text-sm text-muted-foreground">
            {range === "all"
              ? "No applications yet: press Start and ApplyNow begins."
              : `No applications in ${RANGE_LABEL[range].toLowerCase()} yet.`}
          </p>
        ) : range === "today" || data.length < 2 ? (
          <p className="flex h-32 items-center text-base text-foreground">
            {stats.applications.submitted.toLocaleString()}{" "}
            {stats.applications.submitted === 1 ? "application" : "applications"} sent{" "}
            {range === "today" ? "today" : "so far"}.
          </p>
        ) : (
          <Suspense
            fallback={
              <div
                aria-busy="true"
                className="h-48 animate-pulse rounded-xl bg-muted motion-reduce:animate-none sm:h-56"
              />
            }
          >
            <HomeProgressChart data={data} />
          </Suspense>
        )}
      </div>
      {stats && !empty ? (
        <div className="mt-3 space-y-1 text-xs text-muted-foreground">
          {progressLines(stats).map((l) => (
            <p key={l}>{l}</p>
          ))}
        </div>
      ) : null}
    </section>
  );
}
