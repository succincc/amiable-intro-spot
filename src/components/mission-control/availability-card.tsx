import { useEffect, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { getWorkAvailability, setWorkAvailability } from "@/lib/workavailability.functions";
import { ErrorLine } from "./async-state";
import type { ItemSaveStatus } from "./review-answer-state";

const DAYS = [
  ["mon", "Mon"],
  ["tue", "Tue"],
  ["wed", "Wed"],
  ["thu", "Thu"],
  ["fri", "Fri"],
  ["sat", "Sat"],
  ["sun", "Sun"],
] as const;

const SHIFTS = [
  ["morning", "Morning"],
  ["afternoon", "Afternoon"],
  ["evening", "Evening"],
  ["overnight", "Overnight"],
] as const;

const BOOL_FIELDS = [
  ["full_time", "Full-time"],
  ["part_time", "Part-time"],
  ["overtime", "Overtime"],
  ["rotating", "Rotating shifts"],
] as const;

const TRAVEL_OPTS = [
  ["none", "None"],
  ["some", "Some"],
  ["frequent", "Frequent"],
] as const;

type BoolKey = (typeof BOOL_FIELDS)[number][0];
type TravelVal = (typeof TRAVEL_OPTS)[number][0];

export function AvailabilityCard({ hideId = false, onSaved }: { hideId?: boolean; onSaved?: () => void }) {
  const qc = useQueryClient();
  const load = useServerFn(getWorkAvailability);
  const save = useServerFn(setWorkAvailability);
  const q = useQuery({
    queryKey: ["work-availability"],
    queryFn: () => load(),
    refetchOnWindowFocus: false,
  });

  const [hydrated, setHydrated] = useState(false);
  const [days, setDays] = useState<string[]>([]);
  const [shifts, setShifts] = useState<string[]>([]);
  const [hoursMin, setHoursMin] = useState("");
  const [hoursMax, setHoursMax] = useState("");
  const [flags, setFlags] = useState<Record<BoolKey, boolean | null>>({
    full_time: null,
    part_time: null,
    overtime: null,
    rotating: null,
  });
  const [travel, setTravel] = useState<TravelVal | null>(null);
  const [busy, setBusy] = useState(false);
  const [saveStatus, setSaveStatus] = useState<ItemSaveStatus>("idle");
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    if (!q.data || hydrated) return;
    const a = q.data.availability;
    if (a) {
      setDays(a.days ?? []);
      setShifts(a.shifts ?? []);
      setHoursMin(a.hours?.min != null ? String(a.hours.min) : "");
      setHoursMax(a.hours?.max != null ? String(a.hours.max) : "");
      setFlags({
        full_time: a.full_time ?? null,
        part_time: a.part_time ?? null,
        overtime: a.overtime ?? null,
        rotating: a.rotating ?? null,
      });
      setTravel((a.travel as TravelVal | undefined) ?? null);
    }
    setHydrated(true);
  }, [q.data, hydrated]);

  const toggle = (list: string[], item: string, setter: (next: string[]) => void) => {
    setter(list.includes(item) ? list.filter((x) => x !== item) : [...list, item]);
  };

  async function onConfirm() {
    if (busy) return;
    setBusy(true);
    setSaveStatus("saving");
    setErr(null);
    try {
      const minN = hoursMin.trim() ? Number(hoursMin) : undefined;
      const maxN = hoursMax.trim() ? Number(hoursMax) : undefined;
      const payload: Record<string, unknown> = {
        days,
        shifts,
        ...(minN != null || maxN != null ? { hours: { ...(minN != null ? { min: minN } : {}), ...(maxN != null ? { max: maxN } : {}) } } : {}),
        ...(flags.full_time !== null ? { full_time: flags.full_time } : {}),
        ...(flags.part_time !== null ? { part_time: flags.part_time } : {}),
        ...(flags.overtime !== null ? { overtime: flags.overtime } : {}),
        ...(flags.rotating !== null ? { rotating: flags.rotating } : {}),
        ...(travel !== null ? { travel } : {}),
      };
      const res = await save({ data: payload });
      if (!res.ok) {
        setErr(res.error ?? "Could not save availability.");
        setSaveStatus("failed");
        return;
      }
      setSaveStatus("saved");
      await Promise.all([
        qc.invalidateQueries({ queryKey: ["work-availability"] }),
        qc.invalidateQueries({ queryKey: ["work-auth-state"] }),
        qc.invalidateQueries({ queryKey: ["resolve-status"] }),
        qc.invalidateQueries({ queryKey: ["standing-answers"] }),
        qc.invalidateQueries({ queryKey: ["review"] }),
      ]);
      onSaved?.();
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Could not save availability.");
      setSaveStatus("failed");
    } finally {
      setBusy(false);
    }
  }

  if (q.isPending) {
    return (
      <section id={hideId ? undefined : "work-availability-card"} aria-busy="true" className="space-y-3 border border-border bg-card p-4">
        <div className="h-5 w-48 animate-pulse bg-muted" />
        <div className="h-10 animate-pulse bg-muted" />
        <div className="h-10 animate-pulse bg-muted" />
      </section>
    );
  }
  if (q.error || !q.data) {
    return (
      <section id={hideId ? undefined : "work-availability-card"} className="border border-border bg-card p-4">
        <ErrorLine error={q.error} onRetry={() => void q.refetch()} />
      </section>
    );
  }

  const data = q.data;
  const confirmedLabel = data.confirmedAt ? new Date(data.confirmedAt).toLocaleDateString() : null;

  return (
    <section id={hideId ? undefined : "work-availability-card"} className="space-y-4 border border-border bg-card p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-sm font-medium">When can you work?</h2>
        {data.waitingPostings > 0 ? (
          <span className="border border-primary px-2 py-0.5 text-xs text-primary">
            {data.waitingPostings} applications waiting on this
          </span>
        ) : null}
      </div>
      <p className="text-xs text-muted-foreground">
        Applications ask when you can work. ApplyNow answers only from what you tick here, and asks you when a form needs something you have not said.
      </p>
      {!data.ready ? <p className="text-xs text-warning">This turns on once the owner publishes it.</p> : null}

      <div className="space-y-4">
        <div className="space-y-1.5">
          <div className="text-xs font-medium">Days</div>
          <div className="flex flex-wrap gap-1.5">
            {DAYS.map(([key, label]) => {
              const active = days.includes(key);
              return (
                <Button key={key} type="button" size="sm" variant={active ? "default" : "outline"} aria-pressed={active} onClick={() => toggle(days, key, setDays)}>
                  {label}
                </Button>
              );
            })}
          </div>
        </div>

        <div className="space-y-1.5">
          <div className="text-xs font-medium">Times of day</div>
          <div className="flex flex-wrap gap-1.5">
            {SHIFTS.map(([key, label]) => {
              const active = shifts.includes(key);
              return (
                <Button key={key} type="button" size="sm" variant={active ? "default" : "outline"} aria-pressed={active} onClick={() => toggle(shifts, key, setShifts)}>
                  {label}
                </Button>
              );
            })}
          </div>
        </div>

        <div className="space-y-1.5">
          <div className="text-xs font-medium">Hours a week</div>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 sm:max-w-xs">
            <label className="space-y-1 text-xs">
              <span className="text-muted-foreground">From</span>
              <Input type="number" min={1} max={80} value={hoursMin} onChange={(e) => setHoursMin(e.target.value)} placeholder="1–80" />
            </label>
            <label className="space-y-1 text-xs">
              <span className="text-muted-foreground">To</span>
              <Input type="number" min={1} max={80} value={hoursMax} onChange={(e) => setHoursMax(e.target.value)} placeholder="1–80" />
            </label>
          </div>
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          {BOOL_FIELDS.map(([key, label]) => (
            <div key={key} className="space-y-1">
              <div className="text-xs font-medium">{label}</div>
              <div className="flex gap-1.5">
                <Button type="button" size="sm" variant={flags[key] === true ? "default" : "outline"} aria-pressed={flags[key] === true}
                  onClick={() => setFlags((prev) => ({ ...prev, [key]: prev[key] === true ? null : true }))}>Yes</Button>
                <Button type="button" size="sm" variant={flags[key] === false ? "default" : "outline"} aria-pressed={flags[key] === false}
                  onClick={() => setFlags((prev) => ({ ...prev, [key]: prev[key] === false ? null : false }))}>No</Button>
              </div>
            </div>
          ))}
        </div>

        <div className="space-y-1.5">
          <div className="text-xs font-medium">Travel</div>
          <div className="flex flex-wrap gap-1.5">
            {TRAVEL_OPTS.map(([key, label]) => (
              <Button key={key} type="button" size="sm" variant={travel === key ? "default" : "outline"} aria-pressed={travel === key}
                onClick={() => setTravel((prev) => (prev === key ? null : key))}>
                {label}
              </Button>
            ))}
          </div>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <Button type="button" className="min-h-11" disabled={!data.ready || busy} onClick={() => void onConfirm()}>
          {busy ? "Saving…" : "Confirm"}
        </Button>
        {saveStatus === "saving" ? <span role="status" className="text-xs text-muted-foreground">Saving…</span> : null}
        {saveStatus === "saved" ? <span role="status" className="text-xs text-success">Saved ✓</span> : null}
        {saveStatus === "failed" ? (
          <button type="button" onClick={() => void onConfirm()} className="text-xs text-destructive underline">
            Couldn't save — Retry
          </button>
        ) : null}
        {confirmedLabel ? <span className="text-xs text-success">Confirmed {confirmedLabel}</span> : null}
      </div>
      {err ? <p role="alert" className="text-xs text-destructive">{err}</p> : null}

      <div className="grid grid-cols-1 gap-3 border-t border-border pt-3 text-xs text-muted-foreground sm:grid-cols-2">
        <ul className="list-disc space-y-1 pl-4">
          {data.does.map((line) => <li key={line}>{line}</li>)}
        </ul>
        <ul className="list-disc space-y-1 pl-4">
          {data.never.map((line) => <li key={line}>{line}</li>)}
        </ul>
      </div>
    </section>
  );
}