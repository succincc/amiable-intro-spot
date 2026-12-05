import { useEffect, useState } from "react";

import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

/** Full-time hours in a year: 40 a week, 52 weeks. $25 an hour is $52,000 a year. */
export const HOURS_A_YEAR = 2080;
const digits = (v: string) => v.replace(/[^\d.]/g, "").replace(/(\..*)\./g, "$1");
const money = (n: number) => (Number.isFinite(n) && n > 0 ? String(Math.round(n)) : "");
const hourly = (yearly: number) =>
  Number.isFinite(yearly) && yearly > 0 ? String(Math.round((yearly / HOURS_A_YEAR) * 100) / 100) : "";

/**
 * The minimum pay as either an hourly rate or a yearly salary (Tim, 5 Dec): fill one and the other follows. Saved as
 * the yearly figure (salary_min), as before.
 */
export function PayFields({ yearly, onYearly }: { yearly: unknown; onYearly: (v: number | null) => void }) {
  const saved = Number(yearly);
  const [year, setYear] = useState(money(saved));
  const [hour, setHour] = useState(hourly(saved));
  // Kept in step with a value set from elsewhere (the saved profile arriving).
  useEffect(() => {
    if (Number(digits(year)) !== saved) {
      setYear(money(saved));
      setHour(hourly(saved));
    }
  }, [saved]); // eslint-disable-line react-hooks/exhaustive-deps
  const cls = "h-14 rounded-2xl border-foreground/15 bg-background/40 px-4 text-base backdrop-blur";
  return (
    <div className="grid grid-cols-2 gap-3">
      <div className="space-y-2">
        <Label htmlFor="pay_hourly" className="text-sm text-muted-foreground">
          Hourly ($ an hour)
        </Label>
        <Input
          id="pay_hourly"
          className={cls}
          inputMode="decimal"
          value={hour}
          onChange={(e) => {
            const v = digits(e.target.value);
            setHour(v);
            const y = Number(v) * HOURS_A_YEAR;
            setYear(money(y));
            onYearly(v === "" ? null : Math.round(y));
          }}
        />
      </div>
      <div className="space-y-2">
        <Label htmlFor="salary_min" className="text-sm text-muted-foreground">
          Yearly ($ a year)
        </Label>
        <Input
          id="salary_min"
          className={cls}
          inputMode="numeric"
          value={year}
          onChange={(e) => {
            const v = e.target.value.replace(/[^\d]/g, "");
            setYear(v);
            setHour(hourly(Number(v)));
            onYearly(v === "" ? null : Number(v));
          }}
        />
      </div>
    </div>
  );
}
