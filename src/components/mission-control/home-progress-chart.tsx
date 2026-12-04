import { useEffect, useState } from "react";
import { Area, AreaChart, CartesianGrid, XAxis, YAxis } from "recharts";
import {
  ChartContainer,
  ChartTooltip,
  ChartTooltipContent,
  type ChartConfig,
} from "@/components/ui/chart";

// The drawing inside Home's "Your progress" card (home-stats.tsx ProgressCard),
// apart so the charting library is fetched only when there is a period to
// draw: a member who has not sent anything yet never downloads it, and Home's
// first screen (START, the tiles) never waits for it.

const chartConfig = {
  total: { label: "Applications sent", color: "var(--chart-1)" },
} satisfies ChartConfig;

const shortDay = (d: string) =>
  new Date(`${d}T12:00:00Z`).toLocaleDateString(undefined, {
    month: "short",
    day: "numeric",
    timeZone: "UTC",
  });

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

/** The running total of applications sent, a point a day (home-stats.tsx runningTotal). */
export function HomeProgressChart({ data }: { data: Array<{ day: string; total: number }> }) {
  const reduced = useReducedMotion();
  return (
    <ChartContainer config={chartConfig} className="aspect-auto h-48 w-full sm:h-56">
      <AreaChart data={data} margin={{ left: 4, right: 4, top: 8, bottom: 0 }} accessibilityLayer>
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
  );
}
