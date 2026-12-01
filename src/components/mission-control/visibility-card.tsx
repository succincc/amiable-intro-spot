import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import {
  getVisibility,
  publishVisibility,
  revokeVisibility,
  setVisibility,
} from "@/lib/visibility.functions";
import type { PageValue } from "@/lib/visibility";
import { ErrorLine } from "./async-state";

function formatValue(v: PageValue): string {
  if (Array.isArray(v)) return v.join(", ");
  if (typeof v === "boolean") return v ? "Yes" : "No";
  return String(v);
}

export function VisibilityCard() {
  const qc = useQueryClient();
  const load = useServerFn(getVisibility);
  const save = useServerFn(setVisibility);
  const publish = useServerFn(publishVisibility);
  const revoke = useServerFn(revokeVisibility);

  const q = useQuery({
    queryKey: ["recruiter-visibility"],
    queryFn: () => load(),
    refetchOnWindowFocus: false,
  });

  const [portfolioDraft, setPortfolioDraft] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [confirmRevoke, setConfirmRevoke] = useState(false);

  async function update(patch: {
    enabled?: boolean;
    fields?: Record<string, boolean>;
    public_page?: boolean;
    contact_opt_in?: boolean;
    portfolio_url?: string | null;
  }) {
    setBusy(true);
    setErr(null);
    try {
      const res = await save({ data: patch });
      if (!res.ok) {
        setErr(res.error ?? "Could not save visibility settings.");
        return;
      }
      await qc.refetchQueries({ queryKey: ["recruiter-visibility"], type: "active" });
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Could not save visibility settings.");
    } finally {
      setBusy(false);
    }
  }

  async function onPublish() {
    setBusy(true);
    setErr(null);
    try {
      const res = await publish();
      if (!res.ok) {
        setErr(res.error ?? "Could not publish.");
        return;
      }
      await qc.refetchQueries({ queryKey: ["recruiter-visibility"], type: "active" });
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Could not publish.");
    } finally {
      setBusy(false);
    }
  }

  async function onRevoke() {
    setBusy(true);
    setErr(null);
    try {
      const res = await revoke();
      if (!res.ok) {
        setErr(res.error ?? "Could not revoke.");
        return;
      }
      setConfirmRevoke(false);
      await qc.refetchQueries({ queryKey: ["recruiter-visibility"], type: "active" });
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Could not revoke.");
    } finally {
      setBusy(false);
    }
  }

  if (q.isPending) {
    return (
      <section aria-busy="true" className="space-y-3 border border-border bg-card p-4">
        <div className="h-5 w-40 animate-pulse bg-muted" />
        <div className="h-10 animate-pulse bg-muted" />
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

  const d = q.data;
  if (!d.ready) {
    return (
      <section className="space-y-2 border border-border bg-card p-4">
        <h3 className="text-sm font-medium">Recruiter visibility</h3>
        <p className="text-xs text-muted-foreground">Recruiter visibility is not set up on this account yet.</p>
      </section>
    );
  }

  const urlValue = portfolioDraft ?? d.portfolioUrl ?? "";
  const entries = Object.entries(d.choices);

  return (
    <section className="space-y-4 border border-border bg-card p-4">
      <h3 className="text-sm font-medium">Recruiter visibility</h3>

      <div className="flex items-center gap-2">
        <Switch id="vis-enabled" checked={d.enabled} disabled={busy} onCheckedChange={(checked) => void update({ enabled: checked })} />
        <label htmlFor="vis-enabled" className="text-xs font-medium">Let recruiters find me</label>
      </div>

      <div className="space-y-1.5">
        <div className="text-xs font-medium">Fields that may be shown</div>
        <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
          {entries.map(([key, label]) => {
            const checked = d.fields[key] === true;
            return (
              <label key={key} className="flex items-start gap-2 text-xs">
                <input
                  type="checkbox"
                  checked={checked}
                  disabled={busy}
                  className="mt-0.5"
                  onChange={(e) => {
                    const nextFields: Record<string, boolean> = {};
                    for (const [k] of entries) nextFields[k] = k === key ? e.target.checked : d.fields[k] === true;
                    void update({ fields: nextFields });
                  }}
                />
                <span className="break-words">{label}</span>
              </label>
            );
          })}
        </div>
      </div>

      <div className="space-y-2">
        <div className="flex items-center gap-2">
          <Switch id="vis-public-page" checked={d.publicPage} disabled={busy} onCheckedChange={(checked) => void update({ public_page: checked })} />
          <label htmlFor="vis-public-page" className="text-xs">Public page</label>
        </div>
        {d.pagesOn && d.slug ? (
          <p className="break-all text-xs text-muted-foreground">
            Page address: <a href={`/p/${d.slug}`} target="_blank" rel="noopener noreferrer" className="text-primary underline">/p/{d.slug}</a>
          </p>
        ) : null}
        <div className="flex items-center gap-2">
          <Switch id="vis-contact-opt-in" checked={d.contactOptIn} disabled={busy} onCheckedChange={(checked) => void update({ contact_opt_in: checked })} />
          <label htmlFor="vis-contact-opt-in" className="text-xs">Show my email and phone on the page</label>
        </div>
      </div>

      <div className="space-y-1.5">
        <label htmlFor="vis-portfolio-url" className="block text-xs font-medium">Portfolio link</label>
        <div className="flex flex-col gap-2 sm:flex-row">
          <Input
            id="vis-portfolio-url"
            type="url"
            placeholder="https://example.com"
            value={urlValue}
            onChange={(e) => setPortfolioDraft(e.target.value)}
            className="sm:max-w-md"
          />
          <Button
            type="button"
            size="sm"
            variant="outline"
            disabled={busy}
            onClick={() => void update({ portfolio_url: urlValue.trim() ? urlValue.trim() : null }).then(() => setPortfolioDraft(null))}
          >
            Save link
          </Button>
        </div>
      </div>

      <div className="flex flex-wrap gap-2">
        <Button type="button" size="sm" disabled={busy || !d.enabled} onClick={() => void onPublish()}>Publish</Button>
        <Button type="button" size="sm" variant="destructive" disabled={busy} onClick={() => setConfirmRevoke(true)}>Revoke</Button>
      </div>

      {err ? <p role="alert" className="text-xs text-destructive">{err}</p> : null}

      {d.published && Object.keys(d.published).length > 0 ? (
        <div className="space-y-1.5 border border-border p-3 text-xs">
          <div className="font-medium">Published preview</div>
          <dl className="space-y-1">
            {Object.entries(d.published).map(([k, v]) => (
              <div key={k} className="flex flex-col gap-0.5 sm:flex-row sm:gap-2">
                <dt className="text-muted-foreground">{k}:</dt>
                <dd className="break-words">{formatValue(v)}</dd>
              </div>
            ))}
          </dl>
        </div>
      ) : null}

      {d.keywords.length > 0 ? (
        <div className="space-y-1 text-xs">
          <div className="font-medium">How recruiters may search for you</div>
          <p className="break-words text-muted-foreground">{d.keywords.join(" · ")}</p>
        </div>
      ) : null}

      <p className="text-xs text-muted-foreground">{d.never}</p>

      <Dialog open={confirmRevoke} onOpenChange={setConfirmRevoke}>
        <DialogContent className="max-h-[90dvh] overflow-y-auto">
          <DialogTitle>Revoke recruiter visibility?</DialogTitle>
          <DialogDescription>This turns it off and removes your page.</DialogDescription>
          <div className="flex flex-wrap gap-2">
            <Button type="button" variant="outline" className="min-h-11" onClick={() => setConfirmRevoke(false)}>Cancel</Button>
            <Button type="button" variant="destructive" className="min-h-11" disabled={busy} onClick={() => void onRevoke()}>Revoke</Button>
          </div>
        </DialogContent>
      </Dialog>
    </section>
  );
}