import { useEffect, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { premiumProvider, type ResumeMode } from "@/lib/resumemode";
import {
  clearAnthropicKey,
  clearOpenAiKey,
  resumeModeStatus,
  saveAiWorkloads,
  saveAnthropicKey,
  saveOpenAiKey,
  saveResumeMode,
} from "@/lib/resumemode.functions";
import { Block, Field } from "./settings-primitives";

const CHOICES: Array<{ value: ResumeMode; label: string }> = [
  { value: "original", label: "A — My own resume, unchanged" },
  { value: "smart", label: "B — Smart tailoring (free, recommended)" },
  { value: "connected", label: "C — Advanced AI with a connected subscription" },
  { value: "premium", label: "D — Maximum performance with Connected Intelligence (your own AI)" },
];

const AI_WORKLOAD_CHOICES: Array<{ value: "answers" | "letters" | "mail"; label: string }> = [
  { value: "answers", label: "Answers to open questions on applications" },
  { value: "letters", label: "Cover letters" },
  { value: "mail", label: "Recruiter e-mail drafts" },
];

export const ResumesCard = () => {
  const qc = useQueryClient();
  const loadStatus = useServerFn(resumeModeStatus);
  const saveMode = useServerFn(saveResumeMode);
  const saveKey = useServerFn(saveOpenAiKey);
  const clearKey = useServerFn(clearOpenAiKey);
  const saveAnthropic = useServerFn(saveAnthropicKey);
  const clearAnthropic = useServerFn(clearAnthropicKey);
  const saveWorkloads = useServerFn(saveAiWorkloads);

  const q = useQuery({
    queryKey: ["resume-mode"],
    queryFn: () => loadStatus(),
    refetchOnWindowFocus: false,
  });

  const [mode, setMode] = useState<ResumeMode>("smart");
  const [scope, setScope] = useState<"every" | "strongest">("every");
  const [model, setModel] = useState("");
  const [priceIn, setPriceIn] = useState("0");
  const [priceOut, setPriceOut] = useState("0");
  const [capUsd, setCapUsd] = useState("0");
  const [apiKey, setApiKey] = useState("");
  const [anthropicKey, setAnthropicKey] = useState("");
  const [workloads, setWorkloads] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [keyBusy, setKeyBusy] = useState(false);
  const [anthropicBusy, setAnthropicBusy] = useState(false);
  const [workloadsBusy, setWorkloadsBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [keyMsg, setKeyMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [anthropicMsg, setAnthropicMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [workloadsMsg, setWorkloadsMsg] = useState<{ ok: boolean; text: string } | null>(null);

  const data = q.data?.ok ? q.data : null;

  useEffect(() => {
    if (!data) return;
    setMode(data.mode);
    setScope(data.scope);
    setModel(data.model ?? "");
    setPriceIn(String(data.priceIn));
    setPriceOut(String(data.priceOut));
    setCapUsd(String(data.capUsd));
    setWorkloads(Array.isArray(data.aiWorkloads) ? data.aiWorkloads : []);
  }, [data]);

  async function onSaveSettings() {
    setBusy(true);
    setMsg(null);
    try {
      const res = await saveMode({
        data: {
          mode,
          scope,
          model: model.trim() || null,
          priceIn: Number(priceIn),
          priceOut: Number(priceOut),
          capUsd: Number(capUsd),
        },
      });
      if (!res.ok) {
        setMsg({ ok: false, text: res.message });
        return;
      }
      setMsg({ ok: true, text: "Saved." });
      await qc.refetchQueries({ queryKey: ["resume-mode"], type: "active" });
      void qc.invalidateQueries({ queryKey: ["settings"] });
    } catch (e) {
      setMsg({ ok: false, text: e instanceof Error ? e.message : "Could not save." });
    } finally {
      setBusy(false);
    }
  }

  async function onSaveKey() {
    setKeyBusy(true);
    setKeyMsg(null);
    try {
      const res = await saveKey({ data: { key: apiKey } });
      if (!res.ok) {
        setKeyMsg({ ok: false, text: res.message });
        return;
      }
      setApiKey("");
      setKeyMsg({ ok: true, text: "Key saved." });
      await qc.refetchQueries({ queryKey: ["resume-mode"], type: "active" });
    } catch (e) {
      setKeyMsg({ ok: false, text: e instanceof Error ? e.message : "Could not save key." });
    } finally {
      setKeyBusy(false);
    }
  }

  async function onRemoveKey() {
    setKeyBusy(true);
    setKeyMsg(null);
    try {
      const res = await clearKey();
      if (!res.ok) {
        setKeyMsg({ ok: false, text: res.message });
        return;
      }
      setKeyMsg({ ok: true, text: "Key removed." });
      await qc.refetchQueries({ queryKey: ["resume-mode"], type: "active" });
    } catch (e) {
      setKeyMsg({ ok: false, text: e instanceof Error ? e.message : "Could not remove key." });
    } finally {
      setKeyBusy(false);
    }
  }

  async function onSaveAnthropicKey() {
    setAnthropicBusy(true);
    setAnthropicMsg(null);
    try {
      const res = await saveAnthropic({ data: { key: anthropicKey } });
      if (!res.ok) {
        setAnthropicMsg({ ok: false, text: res.message });
        return;
      }
      setAnthropicKey("");
      setAnthropicMsg({ ok: true, text: "Key saved." });
      await qc.refetchQueries({ queryKey: ["resume-mode"], type: "active" });
    } catch (e) {
      setAnthropicMsg({ ok: false, text: e instanceof Error ? e.message : "Could not save key." });
    } finally {
      setAnthropicBusy(false);
    }
  }

  async function onRemoveAnthropicKey() {
    setAnthropicBusy(true);
    setAnthropicMsg(null);
    try {
      const res = await clearAnthropic();
      if (!res.ok) {
        setAnthropicMsg({ ok: false, text: res.message });
        return;
      }
      setAnthropicMsg({ ok: true, text: "Key removed." });
      await qc.refetchQueries({ queryKey: ["resume-mode"], type: "active" });
    } catch (e) {
      setAnthropicMsg({ ok: false, text: e instanceof Error ? e.message : "Could not remove key." });
    } finally {
      setAnthropicBusy(false);
    }
  }

  function toggleWorkload(value: string) {
    setWorkloads((prev) =>
      prev.includes(value) ? prev.filter((item) => item !== value) : [...prev, value],
    );
  }

  async function onSaveWorkloads() {
    setWorkloadsBusy(true);
    setWorkloadsMsg(null);
    try {
      const res = await saveWorkloads({ data: { workloads } });
      if (!res.ok) {
        setWorkloadsMsg({ ok: false, text: res.message });
        return;
      }
      setWorkloadsMsg({ ok: true, text: "Saved." });
      await qc.refetchQueries({ queryKey: ["resume-mode"], type: "active" });
    } catch (e) {
      setWorkloadsMsg({ ok: false, text: e instanceof Error ? e.message : "Could not save." });
    } finally {
      setWorkloadsBusy(false);
    }
  }

  const activeProvider = model.trim() ? premiumProvider(model) : (data?.provider ?? "openai");

  return (
    <Block title="Resumes" open>
      {q.isPending ? (
        <div aria-busy="true" className="space-y-2">
          {[0, 1, 2, 3].map((i) => (
            <div key={i} className="h-9 animate-pulse bg-muted" />
          ))}
        </div>
      ) : q.error || (q.data && !q.data.ok) ? (
        <div role="alert" className="flex flex-wrap items-center justify-between gap-2 border border-destructive/50 px-3 py-2 text-sm text-destructive">
          <span>{q.error instanceof Error ? q.error.message : (q.data && !q.data.ok ? q.data.message : "Could not load resume settings.")}</span>
          <Button type="button" variant="outline" size="sm" onClick={() => void q.refetch()}>Try again</Button>
        </div>
      ) : data ? (
        <div className="space-y-4">
          <div role="radiogroup" aria-label="Resume mode" className="space-y-2">
            {CHOICES.map((c) => {
              const disabled = c.value === "connected" && !data.connectedAvailable;
              return (
                <label key={c.value} className={`flex items-start gap-2.5 text-sm ${disabled ? "opacity-60" : "cursor-pointer"}`}>
                  <input
                    type="radio"
                    name="resume-mode"
                    value={c.value}
                    checked={mode === c.value}
                    disabled={disabled}
                    onChange={() => setMode(c.value)}
                    className="mt-1"
                  />
                  <span>
                    {c.label}
                    {disabled ? <span className="block text-xs text-muted-foreground">Not available yet</span> : null}
                  </span>
                </label>
              );
            })}
          </div>

          {mode === "premium" ? (
            <div className="space-y-3 rounded-2xl border border-border bg-white/[0.04] p-4">
              <p className="text-xs text-muted-foreground">Connected Intelligence: your own AI account, used only for your resumes, within the limit you set.</p>
              <Field label="Your OpenAI key (Connected Intelligence)">
                {data.keySaved ? <p className="mb-1 text-xs text-success">Key saved</p> : null}
                <div className="flex flex-wrap gap-2">
                  <Input
                    type="password"
                    autoComplete="off"
                    placeholder={data.keySaved ? "Paste a new key to replace" : "sk-..."}
                    value={apiKey}
                    onChange={(e) => setApiKey(e.target.value)}
                    className="min-h-11 flex-1"
                  />
                  <Button type="button" variant="outline" className="min-h-11" disabled={keyBusy || !apiKey.trim()} onClick={() => void onSaveKey()}>
                    Save
                  </Button>
                  {data.keySaved ? (
                    <Button type="button" variant="outline" className="min-h-11" disabled={keyBusy} onClick={() => void onRemoveKey()}>
                      Remove
                    </Button>
                  ) : null}
                </div>
                {keyMsg ? <p role={keyMsg.ok ? "status" : "alert"} className={`mt-1 text-xs ${keyMsg.ok ? "text-success" : "text-destructive"}`}>{keyMsg.text}</p> : null}
              </Field>

              <Field label="Anthropic (Claude) API key">
                <p className={`mb-1 text-xs ${data.anthropicKeySaved ? "text-success" : "text-muted-foreground"}`}>
                  {data.anthropicKeySaved ? "Saved" : "Not saved"}
                </p>
                <div className="flex flex-wrap gap-2">
                  <Input
                    type="password"
                    autoComplete="off"
                    placeholder={data.anthropicKeySaved ? "Paste a new key to replace" : "sk-ant-..."}
                    value={anthropicKey}
                    onChange={(e) => setAnthropicKey(e.target.value)}
                    className="min-h-11 flex-1"
                  />
                  <Button type="button" variant="outline" className="min-h-11" disabled={anthropicBusy || !anthropicKey.trim()} onClick={() => void onSaveAnthropicKey()}>
                    Save
                  </Button>
                  {data.anthropicKeySaved ? (
                    <Button type="button" variant="outline" className="min-h-11" disabled={anthropicBusy} onClick={() => void onRemoveAnthropicKey()}>
                      Remove
                    </Button>
                  ) : null}
                </div>
                {anthropicMsg ? <p role={anthropicMsg.ok ? "status" : "alert"} className={`mt-1 text-xs ${anthropicMsg.ok ? "text-success" : "text-destructive"}`}>{anthropicMsg.text}</p> : null}
                <p className="mt-1 text-xs text-muted-foreground">
                  Optional, and billed to your own Anthropic account. Create a key on the API keys page of the Claude Console (platform.claude.com). Used only when your premium model name starts with claude-, within the monthly limit above. A Claude.ai subscription cannot be used.
                </p>
              </Field>

              <Field label="Model">
                <Input type="text" value={model} onChange={(e) => setModel(e.target.value)} placeholder="e.g. gpt-4o-mini" className="min-h-11" />
                {activeProvider === "anthropic" && !data.anthropicKeySaved ? (
                  <p className="mt-1 text-xs text-warning">
                    This is a Claude model: save an Anthropic key, or the free method is used.
                  </p>
                ) : activeProvider === "openai" && !data.keySaved ? (
                  <p className="mt-1 text-xs text-warning">
                    This is an OpenAI model: save an OpenAI key, or the free method is used.
                  </p>
                ) : null}
              </Field>

              <div className="grid gap-3 sm:grid-cols-2">
                <Field label="Price per million input tokens ($)">
                  <Input type="number" min={0} max={1000} step="any" value={priceIn} onChange={(e) => setPriceIn(e.target.value)} className="min-h-11" />
                </Field>
                <Field label="Price per million output tokens ($)">
                  <Input type="number" min={0} max={1000} step="any" value={priceOut} onChange={(e) => setPriceOut(e.target.value)} className="min-h-11" />
                </Field>
              </div>

              <Field label="Monthly limit ($, 0–500)">
                <Input type="number" min={0} max={500} step="any" value={capUsd} onChange={(e) => setCapUsd(e.target.value)} className="min-h-11" />
              </Field>

              <div role="radiogroup" aria-label="Which jobs use your OpenAI key" className="space-y-1.5">
                <label className="flex cursor-pointer items-center gap-2 text-sm">
                  <input type="radio" name="resume-scope" value="every" checked={scope === "every"} onChange={() => setScope("every")} />
                  <span>Every job</span>
                </label>
                <label className="flex cursor-pointer items-center gap-2 text-sm">
                  <input type="radio" name="resume-scope" value="strongest" checked={scope === "strongest"} onChange={() => setScope("strongest")} />
                  <span>Only my strongest opportunities</span>
                </label>
              </div>

              <p className="text-xs text-muted-foreground">
                This month: ${data.spentThisMonthUsd.toFixed(2)} over {data.callsThisMonth} calls
              </p>
              <p className="text-xs text-muted-foreground">
                You pay OpenAI directly. Nothing is spent until a key, prices and a limit above $0 are saved; when the limit is reached Smart Tailoring is used.
              </p>

              {data.aiWorkloadsAvailable ? (
                <div className="space-y-2 border-t border-border pt-3">
                  <p className="text-sm font-medium">
                    Also let my own key write, only when the free models cannot
                  </p>
                  <div className="space-y-1.5">
                    {AI_WORKLOAD_CHOICES.map((choice) => (
                      <label key={choice.value} className="flex cursor-pointer items-center gap-2 text-sm">
                        <input
                          type="checkbox"
                          checked={workloads.includes(choice.value)}
                          onChange={() => toggleWorkload(choice.value)}
                        />
                        <span>{choice.label}</span>
                      </label>
                    ))}
                  </div>
                  <p className="text-xs text-muted-foreground">
                    Uses the key, model, prices and monthly limit above, and only when the free models have failed or are used up. Nothing is spent without all four. Questions about citizenship, work authorization, sponsorship, clearance, disability, veteran status, criminal history, past employment with the employer, termination, conflicts or non-competes never go to any model.
                  </p>
                  <div className="flex flex-wrap items-center gap-3">
                    <Button type="button" variant="outline" className="min-h-11" disabled={workloadsBusy} onClick={() => void onSaveWorkloads()}>
                      {workloadsBusy ? "Saving…" : "Save"}
                    </Button>
                    {workloadsMsg ? (
                      <span role={workloadsMsg.ok ? "status" : "alert"} className={`text-xs ${workloadsMsg.ok ? "text-success" : "text-destructive"}`}>
                        {workloadsMsg.text}
                      </span>
                    ) : null}
                  </div>
                </div>
              ) : null}
            </div>
          ) : null}

          <div className="flex flex-wrap items-center gap-3">
            <Button type="button" className="min-h-11" disabled={busy} onClick={() => void onSaveSettings()}>
              {busy ? "Saving…" : "Save"}
            </Button>
            {msg ? <span role={msg.ok ? "status" : "alert"} className={`text-xs ${msg.ok ? "text-success" : "text-destructive"}`}>{msg.text}</span> : null}
          </div>
        </div>
      ) : null}
    </Block>
  );
};