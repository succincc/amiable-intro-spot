import { useMemo, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { getScheduling, setScheduling } from "@/lib/scheduling.functions";
import { Cursor, ErrorLine, Section, inputCls } from "./async-state";
import { zoneName } from "./interview-calendar";

type DayKey = "sun" | "mon" | "tue" | "wed" | "thu" | "fri" | "sat";
const DAYS: Array<{ key: DayKey; label: string }> = [
  { key: "sun", label: "Sun" },
  { key: "mon", label: "Mon" },
  { key: "tue", label: "Tue" },
  { key: "wed", label: "Wed" },
  { key: "thu", label: "Thu" },
  { key: "fri", label: "Fri" },
  { key: "sat", label: "Sat" },
];

const NOTICE_OPTIONS: Array<{ value: number; label: string }> = [
  { value: 2, label: "2 hours" },
  { value: 4, label: "4 hours" },
  { value: 12, label: "12 hours" },
  { value: 18, label: "18 hours" },
  { value: 24, label: "1 day" },
  { value: 48, label: "2 days" },
  { value: 72, label: "3 days" },
  { value: 168, label: "1 week" },
];

const BUFFER_OPTIONS: Array<{ value: number; label: string }> = [
  { value: 0, label: "none" },
  { value: 15, label: "15 minutes" },
  { value: 30, label: "30 minutes" },
  { value: 45, label: "45 minutes" },
  { value: 60, label: "60 minutes" },
  { value: 90, label: "90 minutes" },
];

const PRIORITY_ZONES = [
  "America/New_York",
  "America/Chicago",
  "America/Denver",
  "America/Phoenix",
  "America/Los_Angeles",
  "America/Anchorage",
  "Pacific/Honolulu",
];

function minsToTime(mins: number): string {
  const clamped = Math.max(0, Math.min(1440, Math.round(mins)));
  if (clamped >= 1440) return "23:45";
  const h = String(Math.floor(clamped / 60)).padStart(2, "0");
  const m = String(clamped % 60).padStart(2, "0");
  return `${h}:${m}`;
}

function timeToMins(value: string): number | null {
  const match = /^(\d{1,2}):(\d{2})$/.exec(value.trim());
  if (!match) return null;
  const h = Number(match[1]);
  const m = Number(match[2]);
  if (h < 0 || h > 23 || m < 0 || m > 59) return null;
  return h * 60 + m;
}

export function SchedulingCard() {
  const qc = useQueryClient();
  const load = useServerFn(getScheduling);
  const save = useServerFn(setScheduling);
  const q = useQuery({ queryKey: ["scheduling"], queryFn: () => load() });
  const [busy, setBusy] = useState(false);
  const [windowErr, setWindowErr] = useState<string | null>(null);

  const zones = useMemo(() => {
    let all: string[] = [];
    try {
      const supported = (Intl as unknown as { supportedValuesOf?: (key: string) => string[] }).supportedValuesOf;
      if (typeof supported === "function") all = supported("timeZone");
    } catch {
      all = [];
    }
    const rest = all.filter((z) => !PRIORITY_ZONES.includes(z));
    return [...PRIORITY_ZONES, ...rest];
  }, []);

  async function updateField(patch: {
    earliest_min?: number;
    latest_min?: number;
    days?: string[];
    min_notice_hours?: number;
    buffer_min?: number;
    max_per_day?: number;
    timezone?: string | null;
  }) {
    setBusy(true);
    setWindowErr(null);
    try {
      const res = await save({ data: patch });
      if (!res.ok) toast.error(res.error ?? "The preferences could not be saved.");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "The preferences could not be saved.");
    } finally {
      await q.refetch();
      void qc.invalidateQueries({ queryKey: ["communication"] });
      setBusy(false);
    }
  }

  return (
    <Section title="Scheduling preferences">
      {q.isPending ? (
        <Cursor />
      ) : q.error ? (
        <ErrorLine error={q.error} onRetry={() => void q.refetch()} />
      ) : !q.data.ready ? (
        <p className="text-xs text-muted-foreground">Scheduling preferences are not set up on this account yet.</p>
      ) : (
        <div className="space-y-4">
          <p className="break-words text-sm">{q.data.copy.summary}</p>
          <div className="grid gap-3 text-xs sm:grid-cols-2">
            <div>
              <h4 className="font-medium">It will</h4>
              <ul className="list-disc space-y-1 pl-4">
                {q.data.copy.will.map((line) => <li key={line} className="break-words">{line}</li>)}
              </ul>
            </div>
            <div>
              <h4 className="font-medium">It will never</h4>
              <ul className="list-disc space-y-1 pl-4">
                {q.data.copy.never.map((line) => <li key={line} className="break-words">{line}</li>)}
              </ul>
            </div>
          </div>
          {!q.data.saved ? (
            <p className="text-xs text-muted-foreground">
              Nothing is narrowed until you save a preference. These are the starting values.
            </p>
          ) : null}

          <div className="space-y-4">
            <label className="block space-y-1 text-xs">
              <span className="text-sm font-medium">Earliest interview start</span>
              <input type="time" step={900} aria-label="Earliest interview start" className={`${inputCls} min-h-11`} disabled={busy}
                value={minsToTime(q.data.prefs.earliest_min)}
                onChange={(e) => {
                  const v = timeToMins(e.target.value);
                  if (v === null) return;
                  if (q.data.prefs.latest_min - v < 60) {
                    setWindowErr("Leave at least an hour between the earliest and the latest time.");
                    return;
                  }
                  void updateField({ earliest_min: v });
                }} />
            </label>

            <label className="block space-y-1 text-xs">
              <span className="text-sm font-medium">Latest interview end</span>
              <input type="time" step={900} aria-label="Latest interview end" className={`${inputCls} min-h-11`} disabled={busy}
                value={minsToTime(q.data.prefs.latest_min)}
                onChange={(e) => {
                  const v = timeToMins(e.target.value);
                  if (v === null) return;
                  if (v - q.data.prefs.earliest_min < 60) {
                    setWindowErr("Leave at least an hour between the earliest and the latest time.");
                    return;
                  }
                  void updateField({ latest_min: v });
                }} />
            </label>
            {windowErr ? <p role="alert" className="text-xs text-destructive">{windowErr}</p> : null}

            <div className="space-y-2">
              <div className="text-sm font-medium">Days</div>
              <div role="group" aria-label="Days" className="flex flex-wrap gap-2">
                {DAYS.map((day) => {
                  const active = q.data.prefs.days.includes(day.key);
                  return (
                    <Button key={day.key} type="button" variant={active ? "default" : "outline"}
                      aria-pressed={active} disabled={busy || (active && q.data.prefs.days.length <= 1)}
                      className="min-h-11 min-w-11"
                      onClick={() => {
                        const next = active ? q.data.prefs.days.filter((d) => d !== day.key) : [...q.data.prefs.days, day.key];
                        if (next.length > 0) void updateField({ days: next });
                      }}>
                      {day.label}
                    </Button>
                  );
                })}
              </div>
            </div>

            <label className="block space-y-1 text-xs">
              <span className="text-sm font-medium">Minimum notice</span>
              <select aria-label="Minimum notice" className={`${inputCls} min-h-11`} disabled={busy}
                value={q.data.prefs.min_notice_hours}
                onChange={(e) => void updateField({ min_notice_hours: Number(e.target.value) })}>
                {NOTICE_OPTIONS.map((opt) => <option key={opt.value} value={opt.value}>{opt.label}</option>)}
              </select>
            </label>

            <label className="block space-y-1 text-xs">
              <span className="text-sm font-medium">Gap around other things on my calendar</span>
              <select aria-label="Gap around other things on my calendar" className={`${inputCls} min-h-11`} disabled={busy}
                value={q.data.prefs.buffer_min}
                onChange={(e) => void updateField({ buffer_min: Number(e.target.value) })}>
                {BUFFER_OPTIONS.map((opt) => <option key={opt.value} value={opt.value}>{opt.label}</option>)}
              </select>
            </label>

            <div className="space-y-1">
              <div className="text-sm font-medium">Most interviews in one day</div>
              <div className="flex items-center gap-3">
                <Button type="button" variant="outline" className="min-h-11 min-w-11" aria-label="Decrease most interviews in one day"
                  disabled={busy || q.data.prefs.max_per_day <= 1}
                  onClick={() => void updateField({ max_per_day: Math.max(1, q.data.prefs.max_per_day - 1) })}>
                  −
                </Button>
                <span className="min-w-8 text-center text-sm font-medium">{q.data.prefs.max_per_day}</span>
                <Button type="button" variant="outline" className="min-h-11 min-w-11" aria-label="Increase most interviews in one day"
                  disabled={busy || q.data.prefs.max_per_day >= 8}
                  onClick={() => void updateField({ max_per_day: Math.min(8, q.data.prefs.max_per_day + 1) })}>
                  +
                </Button>
              </div>
            </div>

            <div className="space-y-1">
              <label className="block space-y-1 text-xs">
                <span className="text-sm font-medium">Time zone</span>
                <select aria-label="Time zone" className={`${inputCls} min-h-11`} disabled={busy}
                  value={q.data.prefs.timezone ?? ""}
                  onChange={(e) => void updateField({ timezone: e.target.value ? e.target.value : null })}>
                  <option value="">Same as my profile ({zoneName(q.data.zone)})</option>
                  {zones.map((z) => <option key={z} value={z}>{zoneName(z)} ({z.split("/").pop()?.replace(/_/g, " ")})</option>)}
                </select>
              </label>
              <p className="text-xs text-muted-foreground">Times offered to employers and shown to you are read in this zone.</p>
            </div>
          </div>

          <p className="text-xs text-muted-foreground">Times are read in {zoneName(q.data.zone)}.</p>
        </div>
      )}
    </Section>
  );
}