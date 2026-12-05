import { useEffect, useId, useRef, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { MapPin } from "lucide-react";

import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { placeForZip, searchAddresses } from "@/lib/places.functions";
import { stateCode, type Address } from "@/lib/places";

const FIELD = "h-14 rounded-2xl border-foreground/15 bg-background/40 px-4 text-base backdrop-blur";
const str = (v: unknown) => (v === null || v === undefined ? "" : String(v));

/**
 * "Where you live" (Tim, 5 Dec: "automatically search the location and fill the rest"). Typing the street offers
 * matching addresses (the open map's search, asked from the server); choosing one fills the town, the state, the
 * postal code and the country. A five-digit postal code alone fills an empty town and state. The state is kept as
 * its two-letter code. Everything stays editable by hand.
 */
export function AddressFields({
  values,
  set,
}: {
  values: Record<string, unknown>;
  set: (key: string, value: string) => void;
}) {
  const search = useServerFn(searchAddresses);
  const zipPlace = useServerFn(placeForZip);
  const listId = useId();
  const [found, setFound] = useState<Address[]>([]);
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const typed = useRef("");
  const timer = useRef<number | undefined>(undefined);
  const askedZip = useRef("");

  // Suggestions for the street as typed, after a short pause; a newer letter supersedes an older answer.
  const onStreet = (v: string) => {
    set("address", v);
    typed.current = v;
    window.clearTimeout(timer.current);
    const q = [v, str(values["city"]), str(values["state"]), str(values["postal_code"])].filter(Boolean).join(", ");
    if (v.trim().length < 6 || !/\d/.test(v)) {
      setFound([]);
      setOpen(false);
      return;
    }
    timer.current = window.setTimeout(() => {
      void search({ data: { q } })
        .then((r) => {
          if (typed.current !== v) return;
          setFound(r.addresses);
          setOpen(r.addresses.length > 0);
          setActive(-1);
        })
        .catch(() => undefined);
    }, 350);
  };
  useEffect(() => () => window.clearTimeout(timer.current), []);

  const choose = (a: Address) => {
    set("address", a.street);
    set("city", a.city);
    set("state", a.state);
    if (a.zip) set("postal_code", a.zip);
    set("country", a.country);
    typed.current = a.street;
    setOpen(false);
    setFound([]);
  };

  // A five-digit postal code fills an empty town and state.
  const zip = str(values["postal_code"]).trim();
  useEffect(() => {
    if (!/^\d{5}$/.test(zip) || askedZip.current === zip) return;
    if (str(values["city"]).trim() && str(values["state"]).trim()) return;
    askedZip.current = zip;
    void zipPlace({ data: { zip } })
      .then((r) => {
        if (!r.place) return;
        if (!str(values["city"]).trim()) set("city", r.place.city);
        if (!str(values["state"]).trim()) set("state", r.place.state);
        if (!str(values["country"]).trim()) set("country", "United States");
      })
      .catch(() => undefined);
  }, [zip]); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <div className="space-y-4">
      <div className="relative space-y-2">
        <Label htmlFor="address" className="text-sm text-muted-foreground">
          Street address
        </Label>
        <Input
          id="address"
          className={FIELD}
          autoComplete="street-address"
          role="combobox"
          aria-expanded={open}
          aria-controls={listId}
          aria-autocomplete="list"
          aria-activedescendant={active >= 0 ? `${listId}-${active}` : undefined}
          value={str(values["address"])}
          onChange={(e) => onStreet(e.target.value)}
          onBlur={() => window.setTimeout(() => setOpen(false), 150)}
          onKeyDown={(e) => {
            if (!open || !found.length) return;
            if (e.key === "ArrowDown") {
              e.preventDefault();
              setActive((i) => Math.min(found.length - 1, i + 1));
            } else if (e.key === "ArrowUp") {
              e.preventDefault();
              setActive((i) => Math.max(0, i - 1));
            } else if (e.key === "Enter" && active >= 0) {
              e.preventDefault();
              choose(found[active]!);
            } else if (e.key === "Escape") setOpen(false);
          }}
        />
        {open ? (
          <ul
            id={listId}
            role="listbox"
            className="absolute z-20 mt-1 w-full overflow-hidden rounded-2xl border border-foreground/15 bg-popover/95 shadow-lg backdrop-blur"
          >
            {found.map((a, i) => (
              <li
                key={a.label}
                id={`${listId}-${i}`}
                role="option"
                aria-selected={i === active}
                className={`flex min-h-11 cursor-pointer items-center gap-2 px-4 py-2 text-sm ${i === active ? "bg-accent" : "hover:bg-accent"}`}
                onMouseDown={(e) => {
                  e.preventDefault();
                  choose(a);
                }}
              >
                <MapPin className="size-4 shrink-0 text-muted-foreground" aria-hidden />
                <span className="min-w-0 truncate">{a.label}</span>
              </li>
            ))}
          </ul>
        ) : null}
        <p className="text-xs text-muted-foreground">Start typing and choose your address; the rest fills in.</p>
      </div>
      <Plain id="city" label="City" autoComplete="address-level2" value={values["city"]} onChange={(v) => set("city", v)} />
      <div className="grid grid-cols-2 gap-3">
        <Plain
          id="state"
          label="State"
          autoComplete="address-level1"
          value={values["state"]}
          onChange={(v) => set("state", v)}
          onBlur={(v) => {
            const code = stateCode(v);
            if (code !== v) set("state", code);
          }}
        />
        <Plain
          id="postal_code"
          label="ZIP code"
          inputMode="numeric"
          autoComplete="postal-code"
          value={values["postal_code"]}
          onChange={(v) => set("postal_code", v)}
        />
      </div>
      <Plain id="country" label="Country" autoComplete="country-name" value={values["country"]} onChange={(v) => set("country", v)} />
    </div>
  );
}

function Plain({
  id,
  label,
  value,
  onChange,
  onBlur,
  autoComplete,
  inputMode,
}: {
  id: string;
  label: string;
  value: unknown;
  onChange: (v: string) => void;
  onBlur?: (v: string) => void;
  autoComplete?: string;
  inputMode?: "text" | "numeric";
}) {
  return (
    <div className="space-y-2">
      <Label htmlFor={id} className="text-sm text-muted-foreground">
        {label}
      </Label>
      <Input
        id={id}
        className={FIELD}
        autoComplete={autoComplete}
        inputMode={inputMode}
        value={str(value)}
        onChange={(e) => onChange(e.target.value)}
        onBlur={(e) => onBlur?.(e.target.value)}
      />
    </div>
  );
}
