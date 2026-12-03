import { useEffect, useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Area, AreaChart, CartesianGrid, XAxis, YAxis } from "recharts";
import {
  ChartContainer,
  ChartTooltip,
  ChartTooltipContent,
  type ChartConfig,
} from "@/components/ui/chart";
import { getHomeStats } from "@/lib/homestats.functions";
import type { DayPoint, HomeStats, Range } from "@/lib/homestats";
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

const chartConfig = {
  total: { label: "Applications sent", color: "var(--chart-1)" },
} satisfies ChartConfig;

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

const shortDay = (d: string) =>
  new Date(`${d}T12:00:00Z`).toLocaleDateString(undefined, {
    month: "short",
    day: "numeric",
    timeZone: "UTC",
  });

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

function useReducedMotion(): boolean {
  const [reduced, setReduced] = useState(true);
  useEffect(() => {
    const m = window.matchMedia?.("(prefers-reduced-motion: reduce)");
    if (!m) return setReduced(false);
    setReduced(m.matches);
    const on = () => setReduced(m.matches);
    m.addEventListener?.("change", on);
    return () => m.removeEventListener?.("change", on);
  }, []);
  return reduced;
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

/** Applications / Interviews / Offers, large. Null while loading. */
export function HomeTiles({ stats }: { stats: HomeStats | null }) {
  const a = stats?.applications;
  return (
    <div className="grid grid-cols-3 gap-2 sm:gap-4">
      <Tile
        label="Applications"
        value={a ? a.submitted : null}
        caption={a ? `${a.confirmed.toLocaleString()} confirmed` : null}
      />
      <Tile label="Interviews" value={stats ? stats.employer.interviews : null} />
      <Tile label="Offers" value={stats ? stats.employer.offers : null} />
    </div>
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
  const reduced = useReducedMotion();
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
          <ChartContainer config={chartConfig} className="aspect-auto h-48 w-full sm:h-56">
            <AreaChart
              data={data}
              margin={{ left: 4, right: 4, top: 8, bottom: 0 }}
              accessibilityLayer
            >
              <defs>
                <linearGradient id="home-progress-fill" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="var(--color-total)" stopOpacity={0.35} />
                  <stop offset="100%" stopColor="var(--color-total)" stopOpacity={0.02} />
                </linearGradient>
              </defs>
              <CartesianGrid vertical={false} strokeOpacity={0.25} />
              <XAxis dataKey="day" hide />
              <YAxis hide allowDecimals={false} domain={[0, "dataMax"]} />
              <ChartTooltip
                cursor={false}
                content={<ChartTooltipContent labelFormatter={(v) => shortDay(String(v))} />}
              />
              <Area
                dataKey="total"
                type="monotone"
                stroke="var(--color-total)"
                strokeWidth={3}
                fill="url(#home-progress-fill)"
                dot={false}
                isAnimationActive={!reduced}
                animationDuration={1200}
              />
            </AreaChart>
          </ChartContainer>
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
