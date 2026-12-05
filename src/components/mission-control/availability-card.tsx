import { useCallback, useEffect, useId, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { getWorkAvailability, setWorkAvailability } from "@/lib/workavailability.functions";
import {
  checkTimes,
  checkWeeklyHours,
  clockLabel,
  defaultWeeklyHours,
  parseClockTime,
} from "@/lib/availability-input";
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
type Flags = Record<BoolKey, boolean | null>;
type TextField = "hoursMin" | "hoursMax" | "earliest" | "latest";

/** How long after a tap the card saves by itself (typed boxes save when you leave them). */
const AUTOSAVE_MS = 600;

type Draft = {
  days: string[];
  shifts: string[];
  hoursMin: string;
  hoursMax: string;
  earliest: string;
  latest: string;
  flags: Flags;
  travel: TravelVal | null;
};

/** What is sent: only parts that read cleanly; null while something typed does not read (nothing is saved). */
function payloadOf(d: Draft): Record<string, unknown> | null {
  const hours = checkWeeklyHours(d.hoursMin, d.hoursMax);
  const times = checkTimes(d.earliest, d.latest);
  if (!hours.valid || !times.valid) return null;
  return {
    days: d.days,
    shifts: d.shifts,
    ...(hours.hours ? { hours: hours.hours } : {}),
    ...(times.times ? { times: times.times } : {}),
    ...(d.flags.full_time !== null ? { full_time: d.flags.full_time } : {}),
    ...(d.flags.part_time !== null ? { part_time: d.flags.part_time } : {}),
    ...(d.flags.overtime !== null ? { overtime: d.flags.overtime } : {}),
    ...(d.flags.rotating !== null ? { rotating: d.flags.rotating } : {}),
    ...(d.travel !== null ? { travel: d.travel } : {}),
  };
}

export function AvailabilityCard({
  hideId = false,
  onSaved,
}: {
  hideId?: boolean;
  onSaved?: () => void;
}) {
  const qc = useQueryClient();
  const load = useServerFn(getWorkAvailability);
  const save = useServerFn(setWorkAvailability);
  const q = useQuery({
    queryKey: ["work-availability"],
    queryFn: () => load(),
    refetchOnWindowFocus: false,
  });
  const ids = useId();

  const [hydrated, setHydrated] = useState(false);
  const [days, setDays] = useState<string[]>([]);
  const [shifts, setShifts] = useState<string[]>([]);
  const [hoursMin, setHoursMin] = useState("");
  const [hoursMax, setHoursMax] = useState("");
  // Set while the hours a week are the card's own fill-in from Full-time / Part-time (never over the person's).
  const [hoursAuto, setHoursAuto] = useState<"full" | "part" | null>(null);
  // What the card changed in a box when the person left it ("90" brought to 80), said until they type there again.
  const [hoursSaid, setHoursSaid] = useState<{
    min?: string | undefined;
    max?: string | undefined;
  }>({});
  const [earliest, setEarliest] = useState("");
  const [latest, setLatest] = useState("");
  // A typed box's hint shows once the person leaves it, not while they type.
  const [left, setLeft] = useState<Partial<Record<TextField, boolean>>>({});
  const [flags, setFlags] = useState<Flags>({
    full_time: null,
    part_time: null,
    overtime: null,
    rotating: null,
  });
  const [travel, setTravel] = useState<TravelVal | null>(null);
  const [confirmedAt, setConfirmedAt] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [saveStatus, setSaveStatus] = useState<ItemSaveStatus>("idle");
  const [err, setErr] = useState<string | null>(null);
  // Bumped by every change the person makes; the card saves a moment after the last one.
  const [edits, setEdits] = useState(0);

  useEffect(() => {
    if (!q.data || hydrated) return;
    const a = q.data.availability;
    if (a) {
      setDays(a.days ?? []);
      setShifts(a.shifts ?? []);
      setHoursMin(a.hours?.min != null ? String(a.hours.min) : "");
      setHoursMax(a.hours?.max != null ? String(a.hours.max) : "");
      setEarliest(clockLabel(a.times?.earliest));
      setLatest(clockLabel(a.times?.latest));
      setFlags({
        full_time: a.full_time ?? null,
        part_time: a.part_time ?? null,
        overtime: a.overtime ?? null,
        rotating: a.rotating ?? null,
      });
      setTravel((a.travel as TravelVal | undefined) ?? null);
    }
    setConfirmedAt(q.data.confirmedAt ?? null);
    setHydrated(true);
  }, [q.data, hydrated]);

  const latestDraft = useRef<Draft>({
    days,
    shifts,
    hoursMin,
    hoursMax,
    earliest,
    latest,
    flags,
    travel,
  });
  latestDraft.current = { days, shifts, hoursMin, hoursMax, earliest, latest, flags, travel };
  const confirmedRef = useRef(confirmedAt);
  confirmedRef.current = confirmedAt;
  const ready = Boolean(q.data?.ready);
  const inFlight = useRef(false);
  const again = useRef(false);
  const pending = useRef(false);
  const typed = useRef(false);
  const lastConfirm = useRef(false);

  const invalidate = useCallback(
    () =>
      Promise.all([
        qc.invalidateQueries({ queryKey: ["work-availability"] }),
        qc.invalidateQueries({ queryKey: ["work-auth-state"] }),
        qc.invalidateQueries({ queryKey: ["resolve-status"] }),
        qc.invalidateQueries({ queryKey: ["standing-answers"] }),
        qc.invalidateQueries({ queryKey: ["review"] }),
      ]),
    [qc],
  );

  /**
   * Saves what is on the card now. Before the first Confirm it is kept as a
   * draft the applier never reads; `confirm` (the button), or any change
   * once confirmed, saves it as confirmed. Nothing is sent while something
   * typed does not read, or, once confirmed, without a day and a time of day.
   */
  const persist = useCallback(
    async (confirm: boolean) => {
      const d = latestDraft.current;
      const body = payloadOf(d);
      const complete = d.days.length > 0 && d.shifts.length > 0;
      const wasConfirmed = Boolean(confirmedRef.current);
      const confirming = confirm || wasConfirmed;
      if (!body || (confirming && !complete)) return;
      if (inFlight.current) {
        again.current = true;
        return;
      }
      inFlight.current = true;
      pending.current = false;
      lastConfirm.current = confirm;
      setBusy(true);
      setSaveStatus("saving");
      setErr(null);
      try {
        const res = await save({ data: confirming ? body : { ...body, draft: true } });
        if (!res.ok) {
          setErr(res.error ?? "Could not save availability.");
          setSaveStatus("failed");
          return;
        }
        setSaveStatus("saved");
        if (confirming || res.confirmed) {
          setConfirmedAt(new Date().toISOString());
          await invalidate();
          if (!wasConfirmed) onSaved?.();
        }
      } catch (e) {
        setErr(e instanceof Error ? e.message : "Could not save availability.");
        setSaveStatus("failed");
      } finally {
        inFlight.current = false;
        setBusy(false);
        if (again.current) {
          again.current = false;
          void persistRef.current(false);
        }
      }
    },
    [save, invalidate, onSaved],
  );
  const persistRef = useRef(persist);
  persistRef.current = persist;

  // Autosave: a moment after the last change.
  useEffect(() => {
    if (!edits || !ready) return;
    pending.current = true;
    const t = window.setTimeout(() => void persistRef.current(false), AUTOSAVE_MS);
    return () => window.clearTimeout(t);
  }, [edits, ready]);
  // Leaving the page with a change not yet sent: send it.
  useEffect(
    () => () => {
      if (pending.current) void persistRef.current(false);
    },
    [],
  );

  const changed = () => setEdits((n) => n + 1);
  const toggle = (list: string[], item: string, setter: (next: string[]) => void) => {
    setter(list.includes(item) ? list.filter((x) => x !== item) : [...list, item]);
    changed();
  };
  const setFlag = (key: BoolKey, value: boolean) => {
    const next = { ...flags, [key]: flags[key] === value ? null : value };
    setFlags(next);
    // Hours a week filled in from full- or part-time: only over empty boxes, or over the card's own earlier fill-in.
    if (key === "full_time" || key === "part_time") {
      const empty = !hoursMin.trim() && !hoursMax.trim();
      if (empty || hoursAuto) {
        const def = defaultWeeklyHours(next);
        setHoursSaid({});
        if (def) {
          setHoursMin(String(def.min));
          setHoursMax(String(def.max));
          setHoursAuto(next.full_time === true ? "full" : "part");
        } else if (hoursAuto) {
          setHoursMin("");
          setHoursMax("");
          setHoursAuto(null);
        }
      }
    }
    changed();
  };
  const type = (field: TextField, value: string) => {
    if (field === "hoursMin") setHoursMin(value);
    else if (field === "hoursMax") setHoursMax(value);
    else if (field === "earliest") setEarliest(value);
    else setLatest(value);
    if (field === "hoursMin" || field === "hoursMax") {
      setHoursAuto(null);
      setHoursSaid((n) => ({ ...n, [field === "hoursMin" ? "min" : "max"]: undefined }));
    }
    setLeft((t) => ({ ...t, [field]: false }));
    typed.current = true;
  };
  const leave = (field: TextField) => {
    setLeft((t) => ({ ...t, [field]: true }));
    if (field === "hoursMin" || field === "hoursMax") {
      // "40 hrs" reads as 40; a number outside 1-80 is brought inside (and the card says so).
      const c = checkWeeklyHours(hoursMin, hoursMax);
      setHoursMin(c.minText);
      setHoursMax(c.maxText);
      setHoursSaid({ min: c.minNote, max: c.maxNote });
    } else {
      const p = parseClockTime(field === "earliest" ? earliest : latest);
      if (p.kind === "ok") (field === "earliest" ? setEarliest : setLatest)(p.label);
    }
    if (typed.current) {
      typed.current = false;
      changed();
    }
  };
  const pickTime = (field: "earliest" | "latest", label: string) => {
    (field === "earliest" ? setEarliest : setLatest)(label);
    setLeft((t) => ({ ...t, [field]: true }));
    changed();
  };

  if (q.isPending) {
    return (
      <section
        id={hideId ? undefined : "work-availability-card"}
        aria-busy="true"
        className="space-y-3 border border-border bg-card p-4"
      >
        <div className="h-5 w-48 animate-pulse bg-muted" />
        <div className="h-10 animate-pulse bg-muted" />
        <div className="h-10 animate-pulse bg-muted" />
      </section>
    );
  }
  if (q.error || !q.data) {
    return (
      <section
        id={hideId ? undefined : "work-availability-card"}
        className="border border-border bg-card p-4"
      >
        <ErrorLine error={q.error} onRetry={() => void q.refetch()} />
      </section>
    );
  }

  const data = q.data;
  const confirmed = Boolean(confirmedAt);
  const confirmedLabel = confirmedAt
    ? new Date(confirmedAt).toLocaleDateString(undefined, {
        month: "short",
        day: "numeric",
        year: "numeric",
      })
    : null;
  const complete = days.length > 0 && shifts.length > 0;
  const hours = checkWeeklyHours(hoursMin, hoursMax);
  const times = checkTimes(earliest, latest);
  const hoursLeft = Boolean(left.hoursMin || left.hoursMax);
  const minNote = hours.minNote ?? hoursSaid.min;
  const maxNote = hours.maxNote ?? hoursSaid.max;
  const timesLeft = Boolean(left.earliest || left.latest);
  const blocked = !hours.valid || !times.valid;
  const showBlocked = blocked && (hoursLeft || timesLeft);
  const canConfirm = data.ready && complete && !blocked && !busy;

  const textBox = (
    field: TextField,
    label: string,
    placeholder: string,
    value: string,
    numeric: boolean,
    invalid: boolean,
    describedBy: string,
  ) => (
    <>
      <label htmlFor={`${ids}-${field}`} className="text-muted-foreground">
        {label}
      </label>
      <Input
        id={`${ids}-${field}`}
        type="text"
        inputMode={numeric ? "numeric" : "text"}
        autoComplete="off"
        spellCheck={false}
        value={value}
        placeholder={placeholder}
        aria-invalid={invalid ? true : undefined}
        aria-describedby={describedBy}
        className={invalid ? "border-warning" : undefined}
        onChange={(e) => type(field, e.target.value)}
        onBlur={() => leave(field)}
        onKeyDown={(e) => {
          if (e.key === "Enter") (e.target as HTMLInputElement).blur();
        }}
      />
    </>
  );

  const timeBox = (
    field: "earliest" | "latest",
    label: string,
    placeholder: string,
    value: string,
  ) => {
    const p = parseClockTime(value);
    const show = Boolean(left[field]);
    const noteId = `${ids}-${field}-note`;
    return (
      <div className="min-w-0 space-y-1 text-xs">
        {textBox(
          field,
          label,
          placeholder,
          value,
          false,
          show && (p.kind === "bad" || p.kind === "ambiguous"),
          noteId,
        )}
        <div id={noteId} aria-live="polite">
          {p.kind === "ok" && p.label !== value.trim() ? (
            <p className="text-muted-foreground">Reads as {p.label}</p>
          ) : null}
          {show && p.kind === "bad" ? <p className="text-warning">{p.hint}</p> : null}
          {show && p.kind === "ambiguous" ? (
            <div className="space-y-1">
              <p className="text-warning">{p.hint}</p>
              <div className="flex flex-wrap gap-1.5">
                {p.options.map((o) => (
                  <Button
                    key={o.value}
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => pickTime(field, o.label)}
                  >
                    {o.label}
                  </Button>
                ))}
              </div>
            </div>
          ) : null}
        </div>
      </div>
    );
  };

  return (
    <section
      id={hideId ? undefined : "work-availability-card"}
      className="space-y-4 border border-border bg-card p-4"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-sm font-medium">When can you work?</h2>
        {data.waitingPostings > 0 ? (
          <span className="border border-primary px-2 py-0.5 text-xs text-primary">
            {data.waitingPostings} applications waiting on this
          </span>
        ) : null}
      </div>
      <p className="text-xs text-muted-foreground">
        Applications ask when you can work. ApplyNow answers only from what you tick here, and asks
        you when a form needs something you have not said.
      </p>
      {!data.ready ? (
        <p className="text-xs text-warning">This turns on once the owner publishes it.</p>
      ) : null}

      <div className="space-y-4">
        <div className="space-y-1.5">
          <div className="text-xs font-medium">Days</div>
          <div className="flex flex-wrap gap-1.5">
            {DAYS.map(([key, label]) => {
              const active = days.includes(key);
              return (
                <Button
                  key={key}
                  type="button"
                  size="sm"
                  variant={active ? "default" : "outline"}
                  aria-pressed={active}
                  onClick={() => toggle(days, key, setDays)}
                >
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
                <Button
                  key={key}
                  type="button"
                  size="sm"
                  variant={active ? "default" : "outline"}
                  aria-pressed={active}
                  onClick={() => toggle(shifts, key, setShifts)}
                >
                  {label}
                </Button>
              );
            })}
          </div>
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          {BOOL_FIELDS.map(([key, label]) => (
            <div key={key} className="space-y-1">
              <div className="text-xs font-medium">{label}</div>
              <div className="flex gap-1.5">
                <Button
                  type="button"
                  size="sm"
                  variant={flags[key] === true ? "default" : "outline"}
                  aria-pressed={flags[key] === true}
                  onClick={() => setFlag(key, true)}
                >
                  Yes
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant={flags[key] === false ? "default" : "outline"}
                  aria-pressed={flags[key] === false}
                  onClick={() => setFlag(key, false)}
                >
                  No
                </Button>
              </div>
            </div>
          ))}
        </div>

        <fieldset className="min-w-0 space-y-1.5">
          <legend className="text-xs font-medium">
            How many hours a week do you want to work?
          </legend>
          <p className="text-xs text-muted-foreground">
            Hours in a whole week, like 40. Leave both empty if you would rather not say.
          </p>
          <div className="grid max-w-xs grid-cols-2 gap-2">
            <div className="min-w-0 space-y-1 text-xs">
              {textBox(
                "hoursMin",
                "At least",
                "e.g. 30",
                hoursMin,
                true,
                Boolean(
                  left.hoursMin &&
                  !hours.valid &&
                  (hours.minNote || !hoursMin.trim() || hours.hint),
                ),
                `${ids}-hours-note`,
              )}
            </div>
            <div className="min-w-0 space-y-1 text-xs">
              {textBox(
                "hoursMax",
                "At most",
                "e.g. 40",
                hoursMax,
                true,
                Boolean(
                  left.hoursMax &&
                  !hours.valid &&
                  (hours.maxNote || !hoursMax.trim() || hours.hint),
                ),
                `${ids}-hours-note`,
              )}
            </div>
          </div>
          <div id={`${ids}-hours-note`} aria-live="polite" className="space-y-0.5 text-xs">
            {hoursAuto ? (
              <p className="text-muted-foreground">
                Filled in from {hoursAuto === "full" ? "Full-time" : "Part-time"}. Change it if that
                is not right.
              </p>
            ) : null}
            {hoursLeft && minNote ? (
              <p className="text-warning">
                {minNote === maxNote ? "" : "At least: "}
                {minNote}
              </p>
            ) : null}
            {hoursLeft && maxNote && maxNote !== minNote ? (
              <p className="text-warning">At most: {maxNote}</p>
            ) : null}
            {hoursLeft && hours.hint ? <p className="text-warning">{hours.hint}</p> : null}
          </div>
        </fieldset>

        <fieldset className="min-w-0 space-y-1.5">
          <legend className="text-xs font-medium">
            On a work day, when can you start and finish? (optional)
          </legend>
          <p className="text-xs text-muted-foreground">
            Type it any way: 730a, 7:30 am, 19:30, 8p, noon.
          </p>
          <div className="grid max-w-xs grid-cols-2 gap-2">
            {timeBox("earliest", "Earliest start", "e.g. 7:30 AM", earliest)}
            {timeBox("latest", "Latest end", "e.g. 8:00 PM", latest)}
          </div>
          {timesLeft && times.hint ? <p className="text-xs text-warning">{times.hint}</p> : null}
        </fieldset>

        <div className="space-y-1.5">
          <div className="text-xs font-medium">Travel</div>
          <div className="flex flex-wrap gap-1.5">
            {TRAVEL_OPTS.map(([key, label]) => (
              <Button
                key={key}
                type="button"
                size="sm"
                variant={travel === key ? "default" : "outline"}
                aria-pressed={travel === key}
                onClick={() => {
                  setTravel((prev) => (prev === key ? null : key));
                  changed();
                }}
              >
                {label}
              </Button>
            ))}
          </div>
        </div>
      </div>

      {confirmed ? (
        <div className="space-y-1 border border-success/50 bg-success/10 p-3 text-xs">
          <p className="font-medium text-success">
            ✓ Confirmed{confirmedLabel ? ` ${confirmedLabel}` : ""}. ApplyNow answers from this.
          </p>
          <p className="text-muted-foreground">Changes save by themselves.</p>
          {!complete ? (
            <p className="text-warning">
              Pick at least one day and one time of day. Until then, applications use what you
              confirmed before.
            </p>
          ) : null}
        </div>
      ) : (
        <div className="space-y-2 border border-primary/50 bg-primary/5 p-3">
          <Button
            type="button"
            className="min-h-11 w-full sm:w-auto"
            disabled={!canConfirm}
            onClick={() => void persist(true)}
          >
            {busy ? "Saving…" : "Confirm my availability"}
          </Button>
          <p className="text-xs text-muted-foreground">
            {!complete
              ? "Pick at least one day and one time of day, then confirm."
              : blocked
                ? "Fix the box marked in orange above, then confirm."
                : "Your choices are kept as you go, but ApplyNow uses them only once you confirm. Until then, an application that asks waits for you."}
          </p>
        </div>
      )}

      <div className="flex flex-wrap items-center gap-3 text-xs">
        {saveStatus === "saving" ? (
          <span role="status" className="text-muted-foreground">
            Saving…
          </span>
        ) : null}
        {saveStatus === "saved" && !busy && !showBlocked ? (
          <span role="status" className="text-success">
            {confirmed ? "Saved ✓" : "Draft saved ✓ (not used until you confirm)"}
          </span>
        ) : null}
        {saveStatus === "failed" ? (
          <button
            type="button"
            onClick={() => void persist(lastConfirm.current)}
            className="text-destructive underline"
          >
            Couldn't save — Retry
          </button>
        ) : null}
        {showBlocked ? (
          <span className="text-warning">Not saved yet: fix the box marked in orange above.</span>
        ) : null}
      </div>
      {err ? (
        <p role="alert" className="text-xs text-destructive">
          {err}
        </p>
      ) : null}

      <div className="grid grid-cols-1 gap-3 border-t border-border pt-3 text-xs text-muted-foreground sm:grid-cols-2">
        <ul className="list-disc space-y-1 pl-4">
          {data.does.map((line) => (
            <li key={line}>{line}</li>
          ))}
        </ul>
        <ul className="list-disc space-y-1 pl-4">
          {data.never.map((line) => (
            <li key={line}>{line}</li>
          ))}
        </ul>
      </div>
    </section>
  );
}
