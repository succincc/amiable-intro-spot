import { useMemo, useState } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";

import { supabase } from "@/integrations/supabase/client";
import { cleanHolds, cleanSlots, clock, KINDS, KIND_LABEL, weekdaysOfMonth, type Hold, type Kind, type Slot } from "@/lib/availability";

// The month, with the days the owner is free for interviews marked on it.
//
// Tap a day, give it a from and a to, tick what it is good for — in person,
// phone, virtual, any mix — and add it. A day can carry several windows.
// Replies to interview requests offer times only from inside these windows,
// only for the kind of interview asked for, and never the same hour to two
// employers; anything already offered shows on its day.

const pad = (n: number) => String(n).padStart(2, "0");
const dayKey = (y: number, m: number, d: number) => `${y}-${pad(m)}-${pad(d)}`;
const toMinutes = (hhmm: string) => {
  const [h, m] = hhmm.split(":").map(Number);
  return (h ?? 0) * 60 + (m ?? 0);
};
const NAV_BTN = "inline-flex size-11 items-center justify-center rounded-xl border border-border bg-white/[0.04] hover:bg-accent";
const GHOST_BTN = "inline-flex min-h-11 items-center rounded-xl border border-border bg-white/[0.04] px-4 text-sm hover:bg-accent";

/** "Today, Dec 3", "Tomorrow, Dec 4" or "Friday, Dec 5", from YYYY-MM-DD. */
export function friendlyDay(key: string, todayKey: string): string {
  const [y, m, d] = key.split("-").map(Number);
  const date = new Date(Date.UTC(y ?? 1970, (m ?? 1) - 1, d ?? 1, 12));
  const md = date.toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });
  const [ty, tm, td] = todayKey.split("-").map(Number);
  const diff = Math.round((date.getTime() - Date.UTC(ty ?? 1970, (tm ?? 1) - 1, td ?? 1, 12)) / 86_400_000);
  if (diff === 0) return `Today, ${md}`;
  if (diff === 1) return `Tomorrow, ${md}`;
  return `${date.toLocaleDateString("en-US", { weekday: "long", timeZone: "UTC" })}, ${md}`;
}

/** "America/New_York" as people say it: "Eastern Time". */
export function zoneName(zone: string): string {
  try {
    const part = new Intl.DateTimeFormat("en-US", { timeZone: zone, timeZoneName: "longGeneric" })
      .formatToParts(new Date())
      .find((p) => p.type === "timeZoneName")?.value;
    return part ? part.replace(/^(\w+) Standard Time$/, "$1 Time") : zone;
  } catch {
    return zone;
  }
}

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

export function InterviewCalendar({ initialSlots, initialHolds, zone }: { initialSlots: unknown; initialHolds: unknown; zone: string }) {
  const today = new Date();
  const todayKey = dayKey(today.getFullYear(), today.getMonth() + 1, today.getDate());
  const [slots, setSlots] = useState<Slot[]>(() => cleanSlots(initialSlots));
  const holds = useMemo<Hold[]>(() => cleanHolds(initialHolds, new Date()), [initialHolds]);
  const [year, setYear] = useState(today.getFullYear());
  const [month, setMonth] = useState(today.getMonth() + 1);
  const [picked, setPicked] = useState<string>(todayKey);
  const [from, setFrom] = useState("09:00");
  const [to, setTo] = useState("17:00");
  const [kinds, setKinds] = useState<Kind[]>(["phone", "virtual"]);
  const [note, setNote] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);

  const byDay = useMemo(() => {
    const m = new Map<string, Slot[]>();
    for (const s of slots) m.set(s.day, [...(m.get(s.day) ?? []), s]);
    return m;
  }, [slots]);
  const holdsByDay = useMemo(() => {
    const m = new Map<string, Hold[]>();
    const fmt = new Intl.DateTimeFormat("en-CA", { timeZone: zone, year: "numeric", month: "2-digit", day: "2-digit" });
    for (const h of holds) {
      const k = fmt.format(new Date(h.start));
      m.set(k, [...(m.get(k) ?? []), h]);
    }
    return m;
  }, [holds, zone]);

  async function save(next: Slot[], said: string) {
    const clean = cleanSlots(next);
    const before = slots;
    setSlots(clean);
    setErr(null);
    setNote(null);
    const { error } = await supabase.from("profile").update({ availability_slots: clean }).eq("id", 1);
    if (error) {
      setSlots(before);
      setErr(error.message);
    } else setNote(said);
  }

  function windowFor(day: string): Slot | string {
    const f = toMinutes(from);
    const t = toMinutes(to);
    if (!kinds.length) return "tick at least one kind of interview.";
    if (t - f < 30) return "the end has to be at least half an hour after the start.";
    if (day < todayKey) return "that day has passed.";
    return { day, from: f, to: t, kinds };
  }

  function addTo(days: string[], said: string) {
    const made: Slot[] = [];
    for (const d of days) {
      const w = windowFor(d);
      if (typeof w === "string") {
        if (days.length === 1) { setErr(w); setNote(null); return; }
        continue;
      }
      made.push(w);
    }
    if (!made.length) { setErr("nothing to add: those days have passed."); return; }
    void save([...slots, ...made], said.replace("{n}", String(made.length)));
  }

  const first = new Date(year, month - 1, 1).getDay();
  const count = new Date(year, month, 0).getDate();
  const cells: Array<number | null> = [...Array(first).fill(null), ...Array.from({ length: count }, (_, i) => i + 1)];
  const step = (by: number) => {
    const d = new Date(year, month - 1 + by, 1);
    setYear(d.getFullYear());
    setMonth(d.getMonth() + 1);
  };
  const pickedSlots = byDay.get(picked) ?? [];
  const pickedHolds = holdsByDay.get(picked) ?? [];

  return (
    <div className="glass space-y-4 rounded-3xl p-4">
      <div className="flex items-center justify-between text-sm font-semibold">
        <button type="button" className={NAV_BTN} onClick={() => step(-1)} aria-label="Previous month"><ChevronLeft className="size-5" aria-hidden="true" /></button>
        <span>{MONTHS[month - 1]} {year}</span>
        <button type="button" className={NAV_BTN} onClick={() => step(1)} aria-label="Next month"><ChevronRight className="size-5" aria-hidden="true" /></button>
      </div>
      <div className="grid grid-cols-7 gap-1 text-center text-xs text-muted-foreground">
        {["S", "M", "T", "W", "T", "F", "S"].map((d, i) => <div key={i}>{d}</div>)}
      </div>
      <div className="grid grid-cols-7 gap-1">
        {cells.map((d, i) => {
          if (d === null) return <div key={`b${i}`} />;
          const k = dayKey(year, month, d);
          const has = (byDay.get(k) ?? []).length;
          const held = (holdsByDay.get(k) ?? []).length;
          const past = k < todayKey;
          return (
            <button
              key={k}
              type="button"
              onClick={() => { setPicked(k); setErr(null); setNote(null); }}
              aria-pressed={picked === k}
              aria-label={`${friendlyDay(k, todayKey)}${has ? `, ${has} open` : ""}${held ? `, ${held} held` : ""}`}
              className={`flex aspect-square min-h-11 flex-col items-center justify-center rounded-xl border text-sm transition-colors duration-200 ${picked === k ? "border-primary bg-primary text-primary-foreground" : has ? "border-primary/40 bg-primary/15" : "border-border bg-white/[0.03] hover:bg-accent"} ${past ? "opacity-40" : ""}`}
            >
              <div>{d}</div>
              <div aria-hidden="true" className="flex h-1.5 gap-0.5">{has ? <span className="size-1.5 rounded-full bg-success" /> : null}{held ? <span className="size-1.5 rounded-full bg-warning" /> : null}</div>
            </button>
          );
        })}
      </div>

      <div className="space-y-3 border-t border-border pt-3 text-sm">
        <div className="font-semibold">{friendlyDay(picked, todayKey)}</div>
        {pickedSlots.length ? (
          <ul className="space-y-1">
            {pickedSlots.map((s, i) => (
              <li key={`${s.from}-${s.to}-${i}`} className="flex items-center justify-between gap-2">
                <span>{clock(s.from)} – {clock(s.to)} · {s.kinds.map((k) => KIND_LABEL[k]).join(", ")}</span>
                <button type="button" className={GHOST_BTN} onClick={() => void save(slots.filter((x) => x !== s), "Removed.")}>Remove</button>
              </li>
            ))}
          </ul>
        ) : <div className="text-muted-foreground">Nothing marked on this day.</div>}
        {pickedHolds.length ? (
          <ul className="space-y-0.5 text-muted-foreground">
            {pickedHolds.map((h, i) => (
              <li key={i}>
                {h.state === "booked" ? "Booked" : "Offered to an employer"}: {new Intl.DateTimeFormat("en-US", { timeZone: zone, hour: "numeric", minute: "2-digit" }).format(new Date(h.start))}
                {h.kind ? ` · ${KIND_LABEL[h.kind]}` : ""}
              </li>
            ))}
          </ul>
        ) : null}

        <div className="flex flex-wrap items-center gap-3">
          <label className="flex items-center gap-2">From <input type="time" step={1800} value={from} onChange={(e) => setFrom(e.target.value)} /></label>
          <label className="flex items-center gap-2">To <input type="time" step={1800} value={to} onChange={(e) => setTo(e.target.value)} /></label>
        </div>
        <div className="flex flex-wrap gap-3">
          {KINDS.map((k) => (
            <label key={k} className="flex min-h-11 items-center gap-2 rounded-xl border border-border bg-white/[0.04] px-3">
              <input type="checkbox" checked={kinds.includes(k)} onChange={(e) => setKinds(e.target.checked ? [...kinds, k] : kinds.filter((x) => x !== k))} />
              {KIND_LABEL[k].charAt(0).toUpperCase() + KIND_LABEL[k].slice(1)}
            </label>
          ))}
        </div>
        <div className="flex flex-wrap gap-2">
          <button type="button" className="inline-flex min-h-11 items-center rounded-xl bg-cta px-4 font-medium" onClick={() => addTo([picked], "Added.")}>Add to this day</button>
          <button type="button" className={GHOST_BTN} onClick={() => addTo(weekdaysOfMonth(year, month).filter((d) => d >= todayKey), "Added to {n} weekday(s).")}>Add to every weekday left this month</button>
          {slots.some((s) => s.day.startsWith(`${year}-${pad(month)}-`)) ? (
            <button type="button" className={GHOST_BTN} onClick={() => { if (confirm(`Clear every window in ${MONTHS[month - 1]}?`)) void save(slots.filter((s) => !s.day.startsWith(`${year}-${pad(month)}-`)), "Month cleared."); }}>Clear this month</button>
          ) : null}
        </div>
        {err ? <div className="text-destructive">{err}</div> : null}
        {note ? <div className="text-success">{note}</div> : null}
        <p className="text-xs text-muted-foreground">Times are in {zoneName(zone)}. Replies to interview requests offer hour-long times from inside these windows only, for the kind of interview asked for, and never the same hour to two employers. A window can be good for several kinds at once. With nothing marked, the sentence below is used.</p>
      </div>
    </div>
  );
}
