import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Check } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { answerEmployerAddress, getEmployerAddresses } from "@/lib/employer-addresses.functions";
import type { EmployerAddressItem } from "@/lib/employeraddresses.server";
import { ErrorLine, inputCls } from "./async-state";

const US_STATES = [
  "AL", "AK", "AZ", "AR", "CA", "CO", "CT", "DE", "DC", "FL", "GA", "HI", "ID", "IL", "IN", "IA",
  "KS", "KY", "LA", "ME", "MD", "MA", "MI", "MN", "MS", "MO", "MT", "NE", "NV", "NH", "NJ", "NM",
  "NY", "NC", "ND", "OH", "OK", "OR", "PA", "RI", "SC", "SD", "TN", "TX", "UT", "VT", "VA", "WA",
  "WV", "WI", "WY", "PR",
] as const;

function formatAddress(a: { street: string; street2?: string | null; city: string; state: string; zip?: string | null }) {
  return [a.street, a.street2, `${a.city}, ${a.state}${a.zip ? ` ${a.zip}` : ""}`].filter(Boolean).join(", ");
}

function EmployerAddressRow({ item, onSaved }: { item: EmployerAddressItem; onSaved: () => Promise<void> }) {
  const answer = useServerFn(answerEmployerAddress);
  const [choice, setChoice] = useState<string>("");
  const [editing, setEditing] = useState(false);
  const [street, setStreet] = useState(item.current?.street ?? "");
  const [street2, setStreet2] = useState(item.current?.street2 ?? "");
  const [city, setCity] = useState(item.current?.city ?? "");
  const [state, setState] = useState(item.current?.state ?? "");
  const [zip, setZip] = useState(item.current?.zip ?? "");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  const showOwnForm = editing || (item.status === "asked" && choice === "__own__");
  const ownValid = Boolean(street.trim() && city.trim() && state.trim() && /^\d{5}$/.test(zip.trim()));
  const hasOverture = item.status === "asked" && item.options.some((o) => o.source === "business_record");

  async function submit(payload: { id: string; choose: string } | { id: string; own: { street: string; street2: string | null; city: string; state: string; zip: string } } | { id: string; decline: true }) {
    setBusy(true);
    setErr(null);
    try {
      const res = await answer({ data: payload });
      if (!res.ok) {
        setErr(res.error ?? "Could not save address.");
        return;
      }
      setEditing(false);
      await onSaved();
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Could not save address.");
    } finally {
      setBusy(false);
    }
  }

  const roleSub = [item.role_title, [item.role_city, item.role_state].filter(Boolean).join(", ")].filter(Boolean).join(" · ");

  return (
    <div className="space-y-2 p-3">
      <div className="space-y-0.5">
        <div className="break-words text-sm font-medium">{item.employer}</div>
        {roleSub ? <div className="break-words text-xs text-muted-foreground">{roleSub}</div> : null}
      </div>

      {item.status === "asked" && !editing ? (
        <div className="space-y-2">
          {item.reason ? <p className="text-xs text-muted-foreground">{item.reason}</p> : null}
          <div className="space-y-1.5" role="radiogroup" aria-label={`Address options for ${item.employer}`}>
            {item.options.map((opt) => (
              <label key={opt.id} className="flex cursor-pointer items-start gap-2 border border-border p-2 text-xs">
                <input type="radio" name={`addr-${item.id}`} value={opt.id} checked={choice === opt.id} onChange={() => setChoice(opt.id)} className="mt-0.5" />
                <span className="min-w-0 flex-1 space-y-0.5">
                  <span className="block break-words">{`${opt.street}, ${opt.city}, ${opt.state} ${opt.zip}`}</span>
                  <span className="block text-muted-foreground">
                    {opt.source === "employer_site" ? "from the employer's website" : opt.source === "business_record" ? "public map record" : opt.source}
                  </span>
                </span>
              </label>
            ))}
            <label className="flex cursor-pointer items-center gap-2 border border-border p-2 text-xs">
              <input type="radio" name={`addr-${item.id}`} value="__own__" checked={choice === "__own__"} onChange={() => setChoice("__own__")} />
              <span>Enter it myself</span>
            </label>
          </div>
          {hasOverture ? (
            <p className="text-xs text-muted-foreground">Map records: © Overture Maps Foundation, CDLA-Permissive-2.0 (overturemaps.org).</p>
          ) : null}
        </div>
      ) : null}

      {item.status === "resolved" && item.current && !editing ? (
        <div className="space-y-2 text-xs">
          <div>{formatAddress(item.current)}</div>
          <p className="text-muted-foreground">Established from your work history and the employer's published addresses.</p>
          <div className="flex flex-wrap gap-2">
            <Button type="button" size="sm" disabled={busy} onClick={() => void submit({
              id: item.id,
              own: {
                street: item.current!.street,
                street2: item.current!.street2,
                city: item.current!.city,
                state: item.current!.state,
                zip: item.current!.zip ?? "",
              },
            })}>Looks right</Button>
            <Button type="button" size="sm" variant="outline" disabled={busy} onClick={() => setEditing(true)}>Change</Button>
          </div>
        </div>
      ) : null}

      {item.status === "confirmed" && item.current && !editing ? (
        <div className="space-y-2 text-xs">
          <div className="flex flex-wrap items-center gap-1.5">
            <Check className="size-3.5 text-success" aria-hidden="true" />
            <span className="text-success">Confirmed</span>
            <span>· {formatAddress(item.current)}</span>
          </div>
          <Button type="button" size="sm" variant="outline" disabled={busy} onClick={() => setEditing(true)}>Change</Button>
        </div>
      ) : null}

      {item.status === "declined" && !editing ? (
        <div className="space-y-2 text-xs">
          <p className="text-muted-foreground">You chose not to give one; applications that require it wait for you.</p>
          <Button type="button" size="sm" variant="outline" disabled={busy} onClick={() => setEditing(true)}>Give an address</Button>
        </div>
      ) : null}

      {showOwnForm ? (
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
          <label className="space-y-1 text-xs sm:col-span-2">
            <span>Street</span>
            <Input value={street} onChange={(e) => setStreet(e.target.value)} placeholder="200 Main St" />
          </label>
          <label className="space-y-1 text-xs sm:col-span-2">
            <span>Suite / unit (optional)</span>
            <Input value={street2} onChange={(e) => setStreet2(e.target.value)} />
          </label>
          <label className="space-y-1 text-xs">
            <span>City</span>
            <Input value={city} onChange={(e) => setCity(e.target.value)} />
          </label>
          <div className="grid grid-cols-2 gap-2">
            <label className="space-y-1 text-xs">
              <span>State</span>
              <select className={inputCls} value={state} onChange={(e) => setState(e.target.value)}>
                <option value="">Select</option>
                {US_STATES.map((st) => <option key={st} value={st}>{st}</option>)}
              </select>
            </label>
            <label className="space-y-1 text-xs">
              <span>ZIP</span>
              <Input value={zip} maxLength={5} inputMode="numeric" onChange={(e) => setZip(e.target.value.replace(/\D/g, "").slice(0, 5))} placeholder="5 digits" />
            </label>
          </div>
        </div>
      ) : null}

      {item.status === "asked" || editing ? (
        <div className="flex flex-wrap gap-2">
          <Button
            type="button"
            size="sm"
            disabled={busy || (showOwnForm ? !ownValid : !choice)}
            onClick={() => {
              if (showOwnForm) {
                void submit({ id: item.id, own: { street: street.trim(), street2: street2.trim() || null, city: city.trim(), state: state.trim(), zip: zip.trim() } });
              } else if (choice) {
                void submit({ id: item.id, choose: choice });
              }
            }}
          >
            Confirm
          </Button>
          {item.status === "asked" ? (
            <Button type="button" size="sm" variant="ghost" disabled={busy} onClick={() => void submit({ id: item.id, decline: true })}>
              Don't give an address
            </Button>
          ) : (
            <Button type="button" size="sm" variant="ghost" disabled={busy} onClick={() => setEditing(false)}>Cancel</Button>
          )}
        </div>
      ) : null}

      {err ? <p role="alert" className="text-xs text-destructive">{err}</p> : null}
    </div>
  );
}

export function EmployerAddressesCard() {
  const qc = useQueryClient();
  const load = useServerFn(getEmployerAddresses);
  const q = useQuery({
    queryKey: ["employer-addresses"],
    queryFn: () => load(),
    refetchOnWindowFocus: false,
  });

  if (q.isPending) {
    return (
      <section aria-busy="true" className="space-y-3 border border-border bg-card p-4">
        <div className="h-5 w-40 animate-pulse bg-muted" />
        <div className="h-12 animate-pulse bg-muted" />
      </section>
    );
  }
  if (q.error || !q.data) {
    return (
      <section className="border border-border bg-card p-4">
        <ErrorLine error={q.error} onRetry={() => void q.refetch()} />
      </section>
    );
  }

  const data = q.data;
  const onSaved = async () => {
    await qc.invalidateQueries({ queryKey: ["employer-addresses"] });
  };

  return (
    <section className="space-y-3 border border-border bg-card p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-sm font-medium">Employer addresses</h2>
        {data.available && data.waiting > 0 ? (
          <span className="border border-primary px-2 py-0.5 text-xs text-primary">{data.waiting} waiting</span>
        ) : null}
      </div>
      <p className="text-xs text-muted-foreground">
        Some applications ask for each previous employer's street address. ApplyNow types only an address you confirm here, or one your own work history establishes: an address you gave for the role, a branch you named, the employer's only location in your town, or the employer's only location. Nothing is guessed.
      </p>
      {!data.available ? (
        <p className="text-xs text-muted-foreground">This turns on once the owner enables employer addresses.</p>
      ) : data.items.length === 0 ? (
        <p className="text-xs text-muted-foreground">
          Nothing to confirm yet. Employers from your work history appear here when an application asks for their address.
        </p>
      ) : (
        <div className="divide-y divide-border border border-border">
          {data.items.map((item) => (
            <EmployerAddressRow key={item.id} item={item} onSaved={onSaved} />
          ))}
        </div>
      )}
    </section>
  );
}