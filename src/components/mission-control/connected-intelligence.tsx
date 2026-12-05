import { useEffect, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { KeyRound, ShieldCheck } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Progress } from "@/components/ui/progress";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import {
  getConnectedIntelligence,
  revokeConnection,
  saveConnectedIntelligence,
} from "@/lib/connected.functions";
import { saveAiKey, saveBackupKey } from "@/lib/aikey.functions";
import { saveAnthropicKey, saveOpenAiKey } from "@/lib/resumemode.functions";
import type { ConnectedView, ProviderId } from "@/lib/connected";
import { autoPaidSettings } from "@/lib/connected";
import { ErrorLine } from "./async-state";

// Settings, "Connected Intelligence" (GENESIS, GEN-PANEL): the AI providers the
// member connected (never a key shown back), the paid model and its monthly
// limit, which workloads a paid key may write, the resume mode and this
// month's usage. Server functions: connected.functions.ts; keys are saved by
// the existing aikey / resumemode functions, each checked with its provider.

const WORKLOAD_LABEL: Record<"answers" | "letters" | "mail", { title: string; what: string }> = {
  answers: { title: "Answers", what: "Written answers on application forms" },
  letters: { title: "Letters", what: "Cover letters" },
  mail: { title: "Mail", what: "Reply drafts to employers" },
};
const MODES: Array<{ id: string; title: string; what: string }> = [
  { id: "original", title: "My resume as it is", what: "Sent exactly as you uploaded it." },
  {
    id: "smart",
    title: "Tailored, free",
    what: "Tailored to each posting by ApplyNow's own writer, from your resume only.",
  },
  {
    id: "premium",
    title: "Tailored with my paid model",
    what: "Your own model, within your monthly limit.",
  },
];

const money = (n: number) => `$${n.toFixed(2)}`;

export function ConnectedIntelligence() {
  const load = useServerFn(getConnectedIntelligence);
  const q = useQuery({ queryKey: ["connectedIntelligence"], queryFn: () => load() });
  if (q.isPending) {
    return (
      <div aria-busy="true" className="space-y-3">
        {[0, 1, 2].map((i) => (
          <div key={i} className="h-16 animate-pulse rounded-lg bg-muted" />
        ))}
      </div>
    );
  }
  if (q.error || !q.data) return <ErrorLine error={q.error} onRetry={() => void q.refetch()} />;
  if (!q.data.ok)
    return <ErrorLine error={new Error(q.data.message)} onRetry={() => void q.refetch()} />;
  return <ConnectedBody view={q.data.view} />;
}

function ConnectedBody({ view }: { view: ConnectedView }) {
  const qc = useQueryClient();
  const reload = () => qc.invalidateQueries({ queryKey: ["connectedIntelligence"] });
  const saveSettings = useServerFn(saveConnectedIntelligence);
  // Tim (5 Dec): the model is chosen for the member. A paid key saved with no model, prices or limit gets the
  // provider's defaults at once (connected.ts autoPaidSettings); all stay changeable under Advanced.
  const afterSave = async (provider: ProviderId) => {
    const auto = autoPaidSettings(provider, {
      model: view.model ?? null,
      inPerMillion: view.prices.inPerMillion,
      outPerMillion: view.prices.outPerMillion,
      monthlyUsd: view.limit.monthlyUsd,
    });
    if (auto) {
      try {
        const r = await saveSettings({ data: auto });
        const cap = auto.capUsd ?? view.limit.monthlyUsd;
        if (r.ok && auto.model) toast(`Ready: ${auto.model}, with a monthly limit of ${money(cap)}.`);
      } catch {
        /* the key is saved either way; the settings can be set under Advanced */
      }
    }
    void reload();
  };
  const paidSaved = view.providers.some((p) => p.paid && p.saved);
  return (
    <div className="space-y-8">
      <section className="space-y-3" aria-labelledby="ci-providers">
        <div className="space-y-1">
          <h3 id="ci-providers" className="text-base font-semibold text-foreground">
            Providers
          </h3>
          <p className="text-sm text-muted-foreground">
            ApplyNow works without any AI account: free models are used by default, at no cost to
            you. Adding a key is optional. A key is stored encrypted, never shown again, and can be
            removed at any time.
          </p>
        </div>
        <ul className="space-y-3">
          {view.providers.map((p) => (
            <ProviderRow key={p.id} provider={p} onChange={reload} onSaved={() => void afterSave(p.id)} />
          ))}
        </ul>
        {paidSaved ? (
          <RevokeButton
            provider="all_paid"
            label="Remove all paid keys"
            onDone={reload}
            variant="link"
          />
        ) : null}
      </section>
      <details className="group space-y-6 rounded-lg border bg-card p-4">
        <summary className="cursor-pointer text-sm font-medium text-foreground">
          More options: spending limit, what a paid key is used for, and usage
        </summary>
        <div className="mt-6 space-y-8">
          <SettingsForm view={view} paidSaved={paidSaved} onSaved={reload} />
          <section className="space-y-3" aria-labelledby="ci-usage">
            <h3 id="ci-usage" className="text-base font-semibold text-foreground">
              Usage this month
            </h3>
            <p className="text-sm text-muted-foreground">
              {view.usage.calls.toLocaleString()} paid{" "}
              {view.usage.calls === 1 ? "request" : "requests"},{" "}
              {view.usage.tokens.toLocaleString()} tokens. Free models are not counted here: they
              cost you nothing.
            </p>
            {Object.keys(view.usage.byWorkload).length ? (
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b text-left text-muted-foreground">
                    <th className="py-2 font-medium">For</th>
                    <th className="py-2 text-right font-medium">Requests</th>
                    <th className="py-2 text-right font-medium">Cost</th>
                  </tr>
                </thead>
                <tbody>
                  {Object.entries(view.usage.byWorkload).map(([w, u]) => (
                    <tr key={w} className="border-b last:border-0">
                      <td className="py-2 capitalize">{w}</td>
                      <td className="py-2 text-right tabular-nums">{u.calls}</td>
                      <td className="py-2 text-right tabular-nums">{money(u.usd)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            ) : null}
          </section>
        </div>
      </details>
      <p className="flex items-start gap-2 text-xs text-muted-foreground">
        <ShieldCheck className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
        Questions about work authorization, sponsorship, citizenship, prior employment,
        self-identification and similar are never given to any model, free or paid. You answer them
        once, and ApplyNow uses your answer.
      </p>
    </div>
  );
}

// Where a member gets each key, in one step, and what it costs (Bring Your Own AI, beta acceptance item 13). None of
// these providers lets an outside app turn a ChatGPT or Claude subscription into API access, so a key is the way in.
const SETUP: Record<ProviderId, { url: string; host: string; how: string; cost: string }> = {
  gemini: {
    url: "https://aistudio.google.com/app/apikey",
    host: "Google AI Studio",
    how: "Sign in with Google, choose Create API key, copy it.",
    cost: "Free, with daily limits.",
  },
  groq: {
    url: "https://console.groq.com/keys",
    host: "GroqCloud",
    how: "Sign in, choose Create API Key, copy it.",
    cost: "Free, with rate limits.",
  },
  openai: {
    url: "https://platform.openai.com/api-keys",
    host: "OpenAI Platform",
    how: "Sign in, add billing if asked, choose Create new secret key, copy it.",
    cost: "Charged by OpenAI per use. A ChatGPT subscription does not include this.",
  },
  anthropic: {
    url: "https://console.anthropic.com/settings/keys",
    host: "Anthropic Console",
    how: "Sign in, add billing if asked, choose Create Key, copy it.",
    cost: "Charged by Anthropic per use. A Claude subscription does not include this.",
  },
};

function ProviderRow({
  provider: p,
  onChange,
  onSaved,
}: {
  provider: ConnectedView["providers"][number];
  onChange: () => void;
  onSaved?: () => void;
}) {
  const saveGemini = useServerFn(saveAiKey);
  const saveGroq = useServerFn(saveBackupKey);
  const saveOpenAi = useServerFn(saveOpenAiKey);
  const saveAnthropic = useServerFn(saveAnthropicKey);
  const [open, setOpen] = useState(false);
  const [key, setKey] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const savers: Record<
    ProviderId,
    (a: { data: { key: string } }) => Promise<{ ok: boolean; message?: string }>
  > = {
    gemini: saveGemini,
    groq: saveGroq,
    openai: saveOpenAi,
    anthropic: saveAnthropic,
  };
  async function save() {
    setBusy(true);
    setError(null);
    try {
      const r = await savers[p.id]({ data: { key } });
      if (!r.ok) setError(r.message ?? "That key could not be saved.");
      else {
        toast(`${p.label}: connected.`);
        setOpen(false);
        if (onSaved) onSaved();
        else onChange();
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : "That key could not be saved.");
    } finally {
      setKey("");
      setBusy(false);
    }
  }
  const status = p.inUse ? "In use" : p.saved ? "Connected" : "Not connected";
  const inputId = `ci-key-${p.id}`;
  return (
    <li className="space-y-3 rounded-lg border bg-card p-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 flex-1 space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <KeyRound className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
            <span className="font-medium text-foreground">{p.label}</span>
            <span className="rounded-full border px-2 py-0.5 text-xs text-muted-foreground">
              {p.paid ? "Paid by you" : "Free"}
            </span>
          </div>
          <p className="text-sm text-muted-foreground">{p.what}</p>
        </div>
        <span
          className={`rounded-full px-2.5 py-1 text-xs font-medium ${p.saved ? "bg-primary/10 text-primary" : "bg-muted text-muted-foreground"}`}
        >
          {status}
        </span>
      </div>
      <div className="flex flex-wrap gap-2">
        <Button
          type="button"
          variant="outline"
          className="min-h-11"
          aria-expanded={open}
          onClick={() => setOpen((v) => !v)}
        >
          {p.saved ? "Replace key" : "Connect"}
        </Button>
        {p.saved ? <RevokeButton provider={p.id} label="Revoke" onDone={onChange} /> : null}
      </div>
      {open ? (
        <form
          className="space-y-2"
          onSubmit={(e) => {
            e.preventDefault();
            if (key.trim()) void save();
          }}
        >
          <ol className="list-decimal space-y-1 pl-5 text-sm text-muted-foreground">
            <li>
              Open{" "}
              <a
                href={SETUP[p.id].url}
                target="_blank"
                rel="noopener noreferrer"
                className="font-medium text-primary underline underline-offset-2"
              >
                {SETUP[p.id].host}
              </a>
              . {SETUP[p.id].how}
            </li>
            <li>Paste the key below and choose Save. It is checked with the provider at once.</li>
          </ol>
          <p className="text-xs text-muted-foreground">{SETUP[p.id].cost}</p>
          <Label htmlFor={inputId}>Your {p.label.replace(/ \(.*\)$/, "")} key</Label>
          <div className="flex flex-wrap gap-2">
            <Input
              id={inputId}
              type="password"
              autoComplete="off"
              spellCheck={false}
              value={key}
              onChange={(e) => setKey(e.target.value)}
              className="min-h-11 min-w-0 flex-1"
            />
            <Button type="submit" className="min-h-11" disabled={busy || !key.trim()}>
              {busy ? "Checking…" : "Save"}
            </Button>
          </div>
          {error ? (
            <p role="alert" className="text-sm text-destructive">
              {error}
            </p>
          ) : null}
        </form>
      ) : null}
    </li>
  );
}

function RevokeButton({
  provider,
  label,
  onDone,
  variant = "outline",
}: {
  provider: string;
  label: string;
  onDone: () => void;
  variant?: "outline" | "link";
}) {
  const revoke = useServerFn(revokeConnection);
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState(false);
  async function go() {
    setBusy(true);
    try {
      const r = await revoke({ data: { provider } });
      if (!r.ok) toast.error("message" in r ? r.message : "Could not remove it.");
      else {
        toast("Removed. The free models are used from now on.");
        onDone();
      }
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Could not remove it.");
    } finally {
      setBusy(false);
      setConfirm(false);
    }
  }
  return (
    <>
      <Button
        type="button"
        variant={variant}
        className="min-h-11"
        disabled={busy}
        onClick={() => setConfirm(true)}
      >
        {label}
      </Button>
      <AlertDialog open={confirm} onOpenChange={setConfirm}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{label}?</AlertDialogTitle>
            <AlertDialogDescription>
              The saved key is deleted. You can add it again at any time.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel className="min-h-11">Cancel</AlertDialogCancel>
            <AlertDialogAction className="min-h-11" onClick={() => void go()}>
              {label}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}

function SettingsForm({
  view,
  paidSaved,
  onSaved,
}: {
  view: ConnectedView;
  paidSaved: boolean;
  onSaved: () => void;
}) {
  const save = useServerFn(saveConnectedIntelligence);
  const initial = () => ({
    mode: view.resume.mode === "connected" ? "smart" : view.resume.mode,
    scope: view.resume.scope,
    model: view.model ?? "",
    priceIn: String(view.prices.inPerMillion || ""),
    priceOut: String(view.prices.outPerMillion || ""),
    capUsd: String(view.limit.monthlyUsd || ""),
    workloads: (["answers", "letters", "mail"] as const).filter(
      (w) => view.workloads[w].allowed,
    ) as string[],
  });
  const [f, setF] = useState(initial);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => setF(initial()), [view]); // eslint-disable-line react-hooks/exhaustive-deps
  const used =
    view.limit.monthlyUsd > 0
      ? Math.min(100, (view.limit.spentUsd / view.limit.monthlyUsd) * 100)
      : 0;

  async function submit() {
    setBusy(true);
    setError(null);
    try {
      const payload: Record<string, unknown> = { mode: f.mode, scope: f.scope };
      if (paidSaved)
        Object.assign(payload, {
          model: f.model.trim() || null,
          priceIn: Number(f.priceIn) || 0,
          priceOut: Number(f.priceOut) || 0,
          capUsd: Number(f.capUsd) || 0,
        });
      if (view.workloadsAvailable) payload["workloads"] = f.workloads;
      const r = await save({ data: payload });
      if (!r.ok) setError("message" in r ? r.message : "Could not save.");
      else {
        toast("Saved.");
        onSaved();
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not save.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <form
      className="space-y-8"
      onSubmit={(e) => {
        e.preventDefault();
        void submit();
      }}
    >
      {paidSaved ? (
        <section className="space-y-4" aria-labelledby="ci-paid">
          <div className="space-y-1">
            <h3 id="ci-paid" className="text-base font-semibold text-foreground">
              Your paid model and limit
            </h3>
            <p className="text-sm text-muted-foreground">
              Chosen for you:{" "}
              {view.model ? (
                <span className="font-medium text-foreground">{view.model}</span>
              ) : (
                "set when you connect a key"
              )}{" "}
              ({view.paidProvider === "anthropic" ? "your Anthropic key" : "your OpenAI key"}). You only set
              how much it may spend in a month; ApplyNow stops using it at that limit and goes back to the
              free models.
            </p>
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field
              id="ci-cap"
              label="Monthly limit in dollars (0 to 500)"
              value={f.capUsd}
              inputMode="decimal"
              onChange={(v) => setF({ ...f, capUsd: v })}
            />
          </div>
          <details className="rounded-md border p-3">
            <summary className="cursor-pointer text-sm text-muted-foreground">
              Advanced: a different model or its prices (most people never need this)
            </summary>
            <div className="mt-3 grid gap-4 sm:grid-cols-2">
              <Field
                id="ci-model"
                label="Model name"
                value={f.model}
                onChange={(v) => setF({ ...f, model: v })}
              />
              <Field
                id="ci-in"
                label="Input price (dollars per million tokens)"
                value={f.priceIn}
                inputMode="decimal"
                onChange={(v) => setF({ ...f, priceIn: v })}
              />
              <Field
                id="ci-out"
                label="Output price (dollars per million tokens)"
                value={f.priceOut}
                inputMode="decimal"
                onChange={(v) => setF({ ...f, priceOut: v })}
              />
            </div>
            <p className="mt-2 text-xs text-muted-foreground">
              A model whose name starts with claude- uses your Anthropic key; any other uses your OpenAI
              key. Prices only estimate spending against your limit; your provider bills you directly.
            </p>
          </details>
          <div className="space-y-2">
            <div className="flex flex-wrap justify-between gap-2 text-sm">
              <span className="text-foreground">
                Spent this month: {money(view.limit.spentUsd)} of {money(view.limit.monthlyUsd)}
              </span>
              <span className="text-muted-foreground">{money(view.limit.remainingUsd)} left</span>
            </div>
            <Progress value={used} aria-label="Share of the monthly limit spent" />
            {!view.limit.ledgerReadable ? (
              <p role="status" className="text-sm text-warning">
                Usage could not be read, so paid requests are paused until it can.
              </p>
            ) : null}
          </div>
        </section>
      ) : null}

      {view.workloadsAvailable ? (
        <section className="space-y-3" aria-labelledby="ci-workloads">
          <div className="space-y-1">
            <h3 id="ci-workloads" className="text-base font-semibold text-foreground">
              What your paid key may write
            </h3>
            <p className="text-sm text-muted-foreground">
              Off by default. Used only when every free model has failed or is spent, and only
              within your monthly limit.
            </p>
          </div>
          <ul className="space-y-2">
            {(["answers", "letters", "mail"] as const).map((w) => {
              const checked = f.workloads.includes(w);
              const state = view.workloads[w];
              return (
                <li
                  key={w}
                  className="flex min-h-11 items-start gap-3 rounded-lg border bg-card p-3"
                >
                  <Checkbox
                    id={`ci-w-${w}`}
                    checked={checked}
                    disabled={!paidSaved}
                    onCheckedChange={(v) =>
                      setF({
                        ...f,
                        workloads:
                          v === true ? [...f.workloads, w] : f.workloads.filter((x) => x !== w),
                      })
                    }
                    className="relative mt-0.5 before:absolute before:-inset-3.5 before:content-['']"
                  />
                  <div className="min-w-0 flex-1">
                    <Label htmlFor={`ci-w-${w}`} className="font-medium">
                      {WORKLOAD_LABEL[w].title}
                    </Label>
                    <p className="text-sm text-muted-foreground">{WORKLOAD_LABEL[w].what}</p>
                    {state.allowed && !state.ready && state.why ? (
                      <p className="text-xs text-muted-foreground">Not active yet: {state.why}.</p>
                    ) : null}
                  </div>
                </li>
              );
            })}
          </ul>
          {!paidSaved ? (
            <p className="text-xs text-muted-foreground">
              Connect an OpenAI or Anthropic key first.
            </p>
          ) : null}
        </section>
      ) : null}

      <section className="space-y-3" aria-labelledby="ci-resume">
        <h3 id="ci-resume" className="text-base font-semibold text-foreground">
          Resumes
        </h3>
        <div role="radiogroup" aria-labelledby="ci-resume" className="grid gap-2 sm:grid-cols-3">
          {MODES.map((m) => {
            const on = f.mode === m.id;
            const off = m.id === "premium" && !paidSaved;
            return (
              <button
                key={m.id}
                type="button"
                role="radio"
                aria-checked={on}
                disabled={off}
                onClick={() => setF({ ...f, mode: m.id })}
                className={`min-h-11 rounded-lg border p-3 text-left transition-colors motion-reduce:transition-none disabled:opacity-50 ${on ? "border-primary bg-primary/5" : "bg-card hover:bg-muted"}`}
              >
                <span className="block text-sm font-medium text-foreground">{m.title}</span>
                <span className="block text-xs text-muted-foreground">{m.what}</span>
              </button>
            );
          })}
        </div>
        {f.mode === "premium" ? (
          <label className="flex min-h-11 items-center gap-3 text-sm">
            <Checkbox
              checked={f.scope === "strongest"}
              onCheckedChange={(v) => setF({ ...f, scope: v === true ? "strongest" : "every" })}
              className="relative before:absolute before:-inset-3.5 before:content-['']"
            />
            Use the paid model only for my strongest matches
          </label>
        ) : null}
      </section>

      <div className="space-y-2">
        <Button type="submit" className="min-h-11" disabled={busy}>
          {busy ? "Saving…" : "Save"}
        </Button>
        {error ? (
          <p role="alert" className="text-sm text-destructive">
            {error}
          </p>
        ) : null}
      </div>
    </form>
  );
}

function Field({
  id,
  label,
  value,
  onChange,
  inputMode,
}: {
  id: string;
  label: string;
  value: string;
  onChange: (v: string) => void;
  inputMode?: "decimal";
}) {
  return (
    <div className="space-y-1.5">
      <Label htmlFor={id}>{label}</Label>
      <Input
        id={id}
        value={value}
        inputMode={inputMode}
        onChange={(e) => onChange(e.target.value)}
        className="min-h-11"
      />
    </div>
  );
}
