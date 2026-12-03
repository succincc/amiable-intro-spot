import { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Award, Calendar, Send } from "lucide-react";
import { Bar, CartesianGrid, ComposedChart, Line, XAxis, YAxis } from "recharts";
import {
  ChartContainer,
  ChartLegend,
  ChartLegendContent,
  ChartTooltip,
  ChartTooltipContent,
  type ChartConfig,
} from "@/components/ui/chart";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { getHomeStats } from "@/lib/homestats.functions";
import type { DayPoint, HomeStats, Range, Rate } from "@/lib/homestats";
import { ErrorLine } from "./async-state";

// Home's numbers and charts (GENESIS, GEN-PANEL), from getHomeStats: the
// member's own records only. An attempt or a send that was not confirmed is
// never called an application; "sent, awaiting confirmation" is its own line.

export const RANGE_LABEL: Record<Range, string> = {
  today: "Today",
  "7d": "Last 7 days",
  "30d": "Last 30 days",
  all: "All time",
};

const chartConfig = {
  submitted: { label: "Applications sent", color: "var(--chart-1)" },
  confirmed: { label: "Confirmed by employer", color: "var(--chart-2)" },
  interviews: { label: "Interviews", color: "var(--chart-3)" },
  offers: { label: "Offers", color: "var(--chart-4)" },
} satisfies ChartConfig;

const outcomeConfig = {
  noResponse: { label: "No answer yet", color: "var(--chart-5)" },
  rejected: { label: "Not moving forward", color: "var(--chart-4)" },
  interview: { label: "Interview", color: "var(--chart-3)" },
  offer: { label: "Offer", color: "var(--chart-2)" },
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
  for (let t = first; t <= until + 1; t += 86_400_000) {
    const d = dayOf(t);
    if (seen.has(d)) continue;
    seen.add(d);
    out.push(
      byDay.get(d) ?? {
        day: d,
        submitted: 0,
        confirmed: 0,
        interviews: 0,
        offers: 0,
        rejections: 0,
      },
    );
  }
  const last = dayOf(until);
  if (!seen.has(last))
    out.push(
      byDay.get(last) ?? {
        day: last,
        submitted: 0,
        confirmed: 0,
        interviews: 0,
        offers: 0,
        rejections: 0,
      },
    );
  return out;
}

const shortDay = (d: string) =>
  new Date(`${d}T12:00:00Z`).toLocaleDateString(undefined, {
    month: "short",
    day: "numeric",
    timeZone: "UTC",
  });
const pct = (r: number | null) => (r === null ? "—" : `${Math.round(r * 100)}%`);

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

export function RangeFilter({ range, onChange }: { range: Range; onChange: (r: Range) => void }) {
  return (
    <ToggleGroup
      type="single"
      value={range}
      onValueChange={(v) => (v ? onChange(v as Range) : undefined)}
      aria-label="Time range"
      className="flex flex-wrap justify-start gap-1"
    >
      {(["today", "7d", "30d", "all"] as const).map((r) => (
        <ToggleGroupItem key={r} value={r} className="min-h-11 px-3 text-sm">
          {RANGE_LABEL[r]}
        </ToggleGroupItem>
      ))}
    </ToggleGroup>
  );
}

function Tile({
  icon: Icon,
  label,
  value,
  lines,
}: {
  icon: typeof Send;
  label: string;
  value: number;
  lines: string[];
}) {
  return (
    <div className="min-w-0 rounded-xl border bg-card p-4 text-card-foreground">
      <div className="flex items-center gap-2 text-sm text-muted-foreground">
        <Icon className="size-4 shrink-0" aria-hidden="true" />
        <span>{label}</span>
      </div>
      <div className="mt-2 text-3xl font-semibold tabular-nums text-foreground">
        {value.toLocaleString()}
      </div>
      {lines.map((l) => (
        <p key={l} className="mt-1 text-xs text-muted-foreground">
          {l}
        </p>
      ))}
    </div>
  );
}

/** The three summary tiles: Applications, Interviews, Offers. */
export function HomeTiles({ stats }: { stats: HomeStats }) {
  const a = stats.applications;
  const awaiting = Math.max(0, stats.outcomes.submitted - stats.outcomes.confirmed);
  const appLines = [`${a.confirmed.toLocaleString()} confirmed by the employer`];
  if (awaiting > 0) appLines.push(`${awaiting.toLocaleString()} sent, awaiting confirmation`);
  if (a.byYou > 0) appLines.push(`plus ${a.byYou} you applied to yourself`);
  if (a.alreadyThere > 0) appLines.push(`plus ${a.alreadyThere} already with the employer`);
  if (stats.trend)
    appLines.push(
      stats.trend.tooFewToTell || stats.trend.change === null
        ? "Trend: too few to tell yet"
        : `${stats.trend.change >= 0 ? "Up" : "Down"} ${Math.abs(stats.trend.change)} on the period before`,
    );
  return (
    <div className="grid gap-3 sm:grid-cols-3">
      <Tile icon={Send} label="Applications" value={a.submitted} lines={appLines} />
      <Tile
        icon={Calendar}
        label="Interviews"
        value={stats.employer.interviews}
        lines={["requested by employers"]}
      />
      <Tile
        icon={Award}
        label="Offers"
        value={stats.employer.offers}
        lines={stats.employer.rejections ? [`${stats.employer.rejections} not moving forward`] : []}
      />
    </div>
  );
}

function RateCard({ title, rate }: { title: string; rate: Rate }) {
  return (
    <div className="min-w-0 rounded-lg border bg-card p-3">
      <p className="text-xs text-muted-foreground">{title}</p>
      {rate.tooFewToTell ? (
        <p className="mt-1 text-sm font-medium text-foreground">Too few to tell yet</p>
      ) : (
        <>
          <p className="mt-1 text-xl font-semibold tabular-nums text-foreground">
            {pct(rate.rate)}
          </p>
          {rate.interval ? (
            <p className="text-xs text-muted-foreground">
              likely {pct(rate.interval.low)} to {pct(rate.interval.high)}
            </p>
          ) : null}
        </>
      )}
      <p className="text-xs text-muted-foreground">
        of {rate.of.toLocaleString()} {rate.of === 1 ? "application" : "applications"}
      </p>
    </div>
  );
}

/** The charts and the rates for the range. */
export function HomeCharts({ stats }: { stats: HomeStats }) {
  const tz = typeof window === "undefined" ? 0 : new Date().getTimezoneOffset();
  const data = useMemo(() => filledSeries(stats, tz), [stats, tz]);
  const o = stats.outcomes;
  const outcomeRow = [
    {
      name: "Applications",
      noResponse: o.noResponse,
      rejected: o.rejected,
      interview: o.interview,
      offer: o.offer,
    },
  ];
  const nothing =
    o.submitted === 0 &&
    stats.applications.confirmed === 0 &&
    stats.employer.interviews === 0 &&
    stats.employer.offers === 0;
  if (nothing) {
    return (
      <p className="rounded-xl border bg-card p-4 text-sm text-muted-foreground">
        Nothing sent in this period yet. The charts fill in as applications go out.
      </p>
    );
  }
  return (
    <div className="space-y-4">
      {stats.range !== "today" ? (
        <figure className="rounded-xl border bg-card p-4">
          <figcaption className="mb-2 text-sm font-medium text-foreground">
            Applications over time
          </figcaption>
          <ChartContainer config={chartConfig} className="aspect-auto h-64 w-full">
            <ComposedChart data={data} margin={{ left: 0, right: 8, top: 8 }} accessibilityLayer>
              <CartesianGrid vertical={false} />
              <XAxis
                dataKey="day"
                tickLine={false}
                axisLine={false}
                tickMargin={8}
                minTickGap={24}
                tickFormatter={shortDay}
              />
              <YAxis allowDecimals={false} tickLine={false} axisLine={false} width={32} />
              <ChartTooltip
                content={<ChartTooltipContent labelFormatter={(v) => shortDay(String(v))} />}
              />
              <ChartLegend content={<ChartLegendContent />} />
              <Bar
                dataKey="submitted"
                fill="var(--color-submitted)"
                radius={[4, 4, 0, 0]}
                isAnimationActive={false}
              />
              <Line
                dataKey="confirmed"
                type="monotone"
                stroke="var(--color-confirmed)"
                strokeWidth={2}
                dot={false}
                isAnimationActive={false}
              />
              <Line
                dataKey="interviews"
                type="monotone"
                stroke="var(--color-interviews)"
                strokeWidth={0}
                dot={{ r: 3 }}
                isAnimationActive={false}
              />
              <Line
                dataKey="offers"
                type="monotone"
                stroke="var(--color-offers)"
                strokeWidth={0}
                dot={{ r: 3 }}
                isAnimationActive={false}
              />
            </ComposedChart>
          </ChartContainer>
        </figure>
      ) : null}
      {o.submitted > 0 ? (
        <figure className="rounded-xl border bg-card p-4">
          <figcaption className="mb-2 flex flex-wrap justify-between gap-2 text-sm">
            <span className="font-medium text-foreground">Where your applications stand</span>
            <span className="text-muted-foreground">
              {o.confirmed} of {o.submitted} confirmed by the employer
            </span>
          </figcaption>
          <ChartContainer config={outcomeConfig} className="aspect-auto h-24 w-full">
            <ComposedChart
              data={outcomeRow}
              layout="vertical"
              margin={{ left: 0, right: 8 }}
              accessibilityLayer
            >
              <XAxis type="number" hide allowDecimals={false} />
              <YAxis type="category" dataKey="name" hide />
              <ChartTooltip content={<ChartTooltipContent hideLabel />} />
              <ChartLegend content={<ChartLegendContent />} />
              <Bar
                dataKey="noResponse"
                stackId="o"
                fill="var(--color-noResponse)"
                isAnimationActive={false}
              />
              <Bar
                dataKey="rejected"
                stackId="o"
                fill="var(--color-rejected)"
                isAnimationActive={false}
              />
              <Bar
                dataKey="interview"
                stackId="o"
                fill="var(--color-interview)"
                isAnimationActive={false}
              />
              <Bar
                dataKey="offer"
                stackId="o"
                fill="var(--color-offer)"
                isAnimationActive={false}
              />
            </ComposedChart>
          </ChartContainer>
        </figure>
      ) : null}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <RateCard title="Confirmed by the employer" rate={stats.rates.confirmed} />
        <RateCard title="Heard back" rate={stats.rates.response} />
        <RateCard title="Reached interview" rate={stats.rates.interview} />
        <RateCard title="Offers" rate={stats.rates.offer} />
      </div>
      {stats.notApplications.uncertainNow > 0 || (stats.notApplications.attempts ?? 0) > 0 ? (
        <div className="rounded-lg border border-dashed bg-muted/40 p-3 text-xs text-muted-foreground">
          <p className="font-medium text-foreground">Not counted as applications</p>
          {stats.notApplications.attempts !== null ? (
            <p>Attempts in this period: {stats.notApplications.attempts.toLocaleString()}</p>
          ) : null}
          <p>
            May already be sent, not confirmed:{" "}
            {stats.notApplications.uncertainNow.toLocaleString()}
          </p>
          <p>These are never counted as applications and are never sent twice.</p>
        </div>
      ) : null}
      {stats.notes.length ? (
        <p className="text-xs text-muted-foreground">{stats.notes.join(" · ")}</p>
      ) : null}
    </div>
  );
}

/** Tiles, filter and charts together, with loading, error and retry. */
export function HomeStatsSection({
  range,
  onRange,
}: {
  range: Range;
  onRange: (r: Range) => void;
}) {
  const q = useHomeStats(range);
  return (
    <section className="space-y-4" aria-labelledby="home-progress">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 id="home-progress" className="text-lg font-semibold text-foreground">
          Your progress
        </h2>
        <RangeFilter range={range} onChange={onRange} />
      </div>
      {q.isPending ? (
        <div aria-busy="true" className="space-y-3">
          <div className="grid gap-3 sm:grid-cols-3">
            {[0, 1, 2].map((i) => (
              <div key={i} className="h-28 animate-pulse rounded-xl bg-muted" />
            ))}
          </div>
          <div className="h-64 animate-pulse rounded-xl bg-muted" />
        </div>
      ) : q.error || !q.data ? (
        <ErrorLine error={q.error} onRetry={() => void q.refetch()} />
      ) : (
        <>
          <HomeTiles stats={q.data} />
          <HomeCharts stats={q.data} />
        </>
      )}
    </section>
  );
}
