import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";

import { Btn, inputCls } from "@/components/mission-control/async-state";
import { addMyKey, aiKeyStatus, clearAiKey, clearBackupKey, listMyKeys, moveMyKey, removeMyKey, saveAiKey, saveBackupKey } from "@/lib/aikey.functions";
import { KEY_PROVIDER_IDS, KEY_PROVIDERS, type KeyProvider } from "@/lib/keylist";

/**
 * A person's own free key to the model that writes their resumes and
 * answers. Optional, no card. The page is told only whether one is
 * saved.
 */
export function AiKey({ primaryOnly = false }: { primaryOnly?: boolean }) {
  const qc = useQueryClient();
  const status = useServerFn(aiKeyStatus);
  const save = useServerFn(saveAiKey);
  const clear = useServerFn(clearAiKey);
  const q = useQuery({ queryKey: ["ai-key"], queryFn: () => status() });
  const [key, setKey] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const set = q.data?.ok === true && q.data.set;
  const saveBackup = useServerFn(saveBackupKey);
  const clearBackup = useServerFn(clearBackupKey);
  const [backupKey, setBackupKey] = useState("");
  const [backupBusy, setBackupBusy] = useState(false);
  const [backupMsg, setBackupMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const backupSet = q.data?.ok === true && q.data.backup;

  return (
    <div className="space-y-3 text-xs">
      {q.isPending ? <div aria-busy="true" className="h-14 animate-pulse bg-muted" /> : null}
      {q.data?.ok === false ? <p role="alert" className="text-warning">{q.data.message}</p> : null}
      <p className="text-muted-foreground">
        The AI that writes a resume for each posting and answers the open questions on forms is free, but its daily allowance belongs to a Google account. With your own key, your applications are written on your own allowance. Free, no card needed.
      </p>
      <ol className="list-decimal space-y-1 pl-4 text-muted-foreground">
        <li>Open <a className="underline" href="https://aistudio.google.com/apikey" target="_blank" rel="noreferrer">aistudio.google.com/apikey</a> and sign in with any Google account.</li>
        <li>Press <b>Create API key</b>. If it asks for a project, let it create a new one.</li>
        <li>Press copy beside the new key, paste it below, and save.</li>
        <li>Do not turn on billing in Google: the free allowance is all this uses, and it resets every day.</li>
      </ol>
      <p className="text-muted-foreground">
        On a free key, Google may use what is sent to improve its products, and people at Google may read it. ApplyNow replaces your name, e-mail, phone, address and links before anything is sent.
      </p>
      <div className={set ? "text-success" : "text-muted-foreground"}>{set ? "Your own key is saved and in use." : "No key of your own yet: ApplyNow's shared key is used while its daily allowance lasts."}</div>
      <label className="block space-y-1">
        <span className="text-muted-foreground">Your key{set ? " (saved; paste a new one to replace it)" : ""}</span>
        <input className={inputCls} type="password" autoComplete="off" value={key} onChange={(e) => setKey(e.target.value)} />
      </label>
      <div className="flex flex-wrap gap-2">
        <Btn variant="primary" disabled={busy || !key.trim()} onClick={async () => {
          setBusy(true); setMsg(null);
          const r = await save({ data: { key } });
          setBusy(false);
          setMsg(r.ok ? { ok: true, text: "Saved. Your next round is written on your own allowance." } : { ok: false, text: r.message });
          if (r.ok) setKey("");
          void qc.invalidateQueries({ queryKey: ["ai-key"] });
          void qc.invalidateQueries({ queryKey: ["journey"] });
        }}>{busy ? "Checking…" : "Save key"}</Btn>
        {set ? <Btn disabled={busy} onClick={async () => { setMsg(null); const r = await clear(); setMsg(r.ok ? { ok: true, text: "removed." } : { ok: false, text: r.message }); void qc.invalidateQueries({ queryKey: ["ai-key"] }); void qc.invalidateQueries({ queryKey: ["journey"] }); }}>Remove my key</Btn> : null}
      </div>
      {msg ? <div className={msg.ok ? "text-success" : "text-destructive"}>{msg.text}</div> : null}

      {!primaryOnly ? <div className="space-y-3 border-t border-border pt-3">
        <p className="text-muted-foreground">
          optional: a backup key. on a busy day the first key's free allowance runs out before midnight, and forms that need the model wait until it resets. a second free key from Groq is used only then. free, no card.
        </p>
        <ol className="list-decimal space-y-1 pl-4 text-muted-foreground">
          <li>Open <a className="underline" href="https://console.groq.com/keys" target="_blank" rel="noreferrer">console.groq.com/keys</a> And sign up with an email address.</li>
          <li>Press <b>Create API Key</b>, name it anything, and copy it (it starts with gsk_).</li>
          <li>Paste it below and save. Do not add a payment method there: the free allowance is all this uses.</li>
        </ol>
        <div className={backupSet ? "text-success" : "text-muted-foreground"}>{backupSet ? "● a backup key is saved" : "○ no backup key"}</div>
        <label className="block space-y-1">
          <span className="text-muted-foreground">Backup key{backupSet ? " (saved; paste a new one to replace it)" : ""}</span>
          <input className="w-full border border-border bg-background px-2 py-1" type="password" autoComplete="off" value={backupKey} onChange={(e) => setBackupKey(e.target.value)} />
        </label>
        <div className="flex flex-wrap gap-2">
          <Btn variant="primary" disabled={backupBusy || !backupKey.trim()} onClick={async () => {
            setBackupBusy(true); setBackupMsg(null);
            const r = await saveBackup({ data: { key: backupKey } });
            setBackupBusy(false);
            setBackupMsg(r.ok ? { ok: true, text: "saved. it is used only when the first key has nothing left." } : { ok: false, text: r.message });
            if (r.ok) setBackupKey("");
            void qc.invalidateQueries({ queryKey: ["ai-key"] });
          }}>{backupBusy ? "checking…" : "save backup"}</Btn>
          {backupSet ? <Btn disabled={backupBusy} onClick={async () => { setBackupMsg(null); const r = await clearBackup(); setBackupMsg(r.ok ? { ok: true, text: "removed." } : { ok: false, text: r.message }); void qc.invalidateQueries({ queryKey: ["ai-key"] }); }}>Remove backup key</Btn> : null}
        </div>
        {backupMsg ? <div className={backupMsg.ok ? "text-success" : "text-destructive"}>{backupMsg.text}</div> : null}
      </div> : null}
    </div>
  );
}

/**
 * The member's own keys, any number per provider (owner, 6 Dec 2026): asked before ApplyNow's shared keys, top to
 * bottom, each until its allowance is spent. The page is told a key's provider, its label and its last four
 * characters; the key itself never comes back.
 */
export function MyKeys() {
  const qc = useQueryClient();
  const list = useServerFn(listMyKeys);
  const add = useServerFn(addMyKey);
  const remove = useServerFn(removeMyKey);
  const move = useServerFn(moveMyKey);
  const q = useQuery({ queryKey: ["my-keys"], queryFn: () => list() });
  const [provider, setProvider] = useState<KeyProvider>("gemini");
  const [key, setKey] = useState("");
  const [account, setAccount] = useState("");
  const [label, setLabel] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const keys = q.data?.ok === true ? q.data.keys : [];
  const refresh = () => { void qc.invalidateQueries({ queryKey: ["my-keys"] }); void qc.invalidateQueries({ queryKey: ["journey"] }); };
  const act = async (f: () => Promise<{ ok: boolean; message?: string }>) => {
    setBusy(true); setMsg(null);
    const r = await f();
    setBusy(false);
    if (!r.ok) setMsg({ ok: false, text: r.message ?? "That did not work. Try again." });
    refresh();
    return r.ok;
  };
  const p = KEY_PROVIDERS[provider];

  return (
    <div className="space-y-3 text-xs">
      <p className="text-muted-foreground">
        Your keys are used first, top to bottom, each until its allowance runs out; then ApplyNow's shared keys. Add as many as you like, of any of these providers, more than one of the same if you have them (a free key and a paid one, say).
      </p>
      {q.isPending ? <div aria-busy="true" className="h-10 animate-pulse bg-muted" /> : null}
      {q.data?.ok === false ? <p role="alert" className="text-warning">{q.data.message}</p> : null}
      {keys.length ? (
        <ol className="space-y-1">
          {keys.map((k, i) => (
            <li key={k.id} className="flex flex-wrap items-center gap-2 rounded-lg border border-border px-2 py-1">
              <span className="font-medium">{i + 1}. {KEY_PROVIDERS[k.provider].label}</span>
              <span className="text-muted-foreground">{k.label ? `${k.label} · ` : ""}…{k.tail}</span>
              <span className="ml-auto flex gap-1">
                <Btn variant="ghost" disabled={busy || i === 0} onClick={() => void act(() => move({ data: { id: k.id, dir: -1 } }))}>Up</Btn>
                <Btn variant="ghost" disabled={busy || i === keys.length - 1} onClick={() => void act(() => move({ data: { id: k.id, dir: 1 } }))}>Down</Btn>
                <Btn variant="danger" disabled={busy} onClick={() => void act(() => remove({ data: { id: k.id } }))}>Remove</Btn>
              </span>
            </li>
          ))}
        </ol>
      ) : q.data?.ok === true ? <p className="text-muted-foreground">No keys of your own in this list yet.</p> : null}
      <div className="space-y-2 border-t border-border pt-3">
        <label className="block space-y-1">
          <span className="text-muted-foreground">Provider</span>
          <select className={inputCls} value={provider} onChange={(e) => setProvider(e.target.value as KeyProvider)}>
            {KEY_PROVIDER_IDS.map((id) => <option key={id} value={id}>{KEY_PROVIDERS[id].label}</option>)}
          </select>
        </label>
        <p className="text-muted-foreground">Make a key at {p.where}, copy it whole, and paste it here.</p>
        <label className="block space-y-1">
          <span className="text-muted-foreground">Key</span>
          <input className={inputCls} type="password" autoComplete="off" value={key} onChange={(e) => setKey(e.target.value)} />
        </label>
        {p.needsAccount ? (
          <label className="block space-y-1">
            <span className="text-muted-foreground">Account ID (32 characters, on the Workers AI page)</span>
            <input className={inputCls} autoComplete="off" value={account} onChange={(e) => setAccount(e.target.value)} />
          </label>
        ) : null}
        <label className="block space-y-1">
          <span className="text-muted-foreground">Name (optional, e.g. "free" or "paid")</span>
          <input className={inputCls} autoComplete="off" maxLength={40} value={label} onChange={(e) => setLabel(e.target.value)} />
        </label>
        <Btn variant="primary" disabled={busy || !key.trim() || (p.needsAccount && !account.trim())} onClick={async () => {
          const ok = await act(() => add({ data: { provider, key, ...(p.needsAccount ? { account } : {}), ...(label.trim() ? { label } : {}) } }));
          if (ok) { setKey(""); setAccount(""); setLabel(""); setMsg({ ok: true, text: "Saved. It is used from your next round, before the shared keys." }); }
        }}>{busy ? "Checking…" : "Add key"}</Btn>
        {msg ? <div className={msg.ok ? "text-success" : "text-destructive"}>{msg.text}</div> : null}
      </div>
    </div>
  );
}
