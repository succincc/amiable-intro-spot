import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";

import { Btn, ErrorLine, inputCls } from "@/components/mission-control/async-state";
import { supabase } from "@/integrations/supabase/client";
import { callingStatus, clearCallingKeys, saveCallingKeys } from "@/lib/calling.functions";

/**
 * Calling, as an optional extra. Each user connects their own voice and
 * phone accounts and is billed by those services directly; nothing is paid
 * to or through this site. Off until switched on, and it only ever calls
 * for the applications the rule below allows.
 */
export function CallingExtra({ initial }: { initial: Record<string, unknown> }) {
  const qc = useQueryClient();
  const status = useServerFn(callingStatus);
  const save = useServerFn(saveCallingKeys);
  const clear = useServerFn(clearCallingKeys);
  const q = useQuery({ queryKey: ["calling"], queryFn: () => status() });
  const [keys, setKeys] = useState({ voice_key: "", voice_id: "", phone_sid: "", phone_token: "", phone_number: "" });
  const [jurisdiction, setJurisdiction] = useState<string | null>(null);
  const [on, setOn] = useState(initial["calls_enabled"] === true);
  const [min, setMin] = useState(Number(initial["calls_min_score"] ?? 7));
  const [targets, setTargets] = useState(initial["calls_targets_only"] === true);
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);

  const connected = q.data?.ok === true && q.data.voice && q.data.voiceId && q.data.phone && Boolean(q.data.number);

  async function rule(patch: Record<string, boolean | number>) {
    setErr(null);
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const { error } = await (supabase.from("profile") as any).update(patch).eq("id", 1);
    if (error) setErr(error.message);
    else void qc.invalidateQueries({ queryKey: ["settings"] });
  }

  const box = (k: keyof typeof keys, label: string, set: boolean) => (
    <label className="block space-y-1 text-xs">
      <span className="text-muted-foreground">{label}{set ? " (set)" : ""}</span>
      <input className={inputCls} type={k === "phone_number" || k === "voice_id" ? "text" : "password"} autoComplete="off" placeholder={set ? "leave empty to keep" : ""} value={keys[k]} onChange={(e) => setKeys({ ...keys, [k]: e.target.value })} />
    </label>
  );

  return (
    <div className="space-y-3 text-xs">
      <p className="text-muted-foreground">
        Optional, and not part of the free service. An assistant phones a place you applied to, says it is an AI assistant calling about your application, asks for the hiring manager and makes your case in your own recorded voice. You connect your own accounts and those services bill you directly: a voice service (about $5 to $22 a month) and a phone number (about $1 to $2 a month, plus a few cents a minute). Rehearse it free on the <a className="underline" href="/practice">Practice page</a> first.
      </p>
      <ol className="list-decimal space-y-1 pl-4 text-muted-foreground">
        <li><b>Voice.</b> Open an account at <a className="underline" href="https://elevenlabs.io/app/sign-up" target="_blank" rel="noreferrer">elevenlabs.io</a> and choose a paid plan (the smallest one includes cloning your voice). Go to <a className="underline" href="https://elevenlabs.io/app/voice-lab" target="_blank" rel="noreferrer">Voices</a>, add a voice, choose Instant Voice Clone, and record or upload about a minute of yourself talking normally. Open the new voice and copy its Voice ID into "Your cloned voice's ID".</li>
        <li><b>Voice key.</b> Open <a className="underline" href="https://elevenlabs.io/app/settings/api-keys" target="_blank" rel="noreferrer">API Keys at elevenlabs.io</a> (under Developers, or your profile), and create a key. Paste it into "Voice service key".</li>
        <li><b>Phone.</b> Open an account at <a className="underline" href="https://www.twilio.com/try-twilio" target="_blank" rel="noreferrer">twilio.com</a> and upgrade it by adding credit ($20 is the usual minimum); a trial account can only ring your own phone. under <a className="underline" href="https://console.twilio.com/us1/develop/phone-numbers/manage/search" target="_blank" rel="noreferrer">Phone Numbers</a>, buy one local number with Voice.</li>
        <li><b>Phone keys.</b> On the <a className="underline" href="https://console.twilio.com/" target="_blank" rel="noreferrer">Twilio console</a>'s first page, copy Account SID into "Phone account ID" and Auth Token into "Phone account token". Put the number you bought into "Your number there", like +17325550100.</li>
        <li><b>Save, then switch calls on.</b> Nothing else to set up: the panel creates the assistant and attaches the number in your voice account on the first call. Calls go out on weekdays, 10 to 12 and 2 to 4, one per place, a dozen a day at most. Each conversation is filed beside its application and an agreed time is emailed to you with a calendar entry.</li>
        <li><b>To stop,</b> Switch calls off, or press disconnect to remove your keys. Both services bill you directly and can be cancelled there at any time.</li>
      </ol>
      <div className={connected ? "text-success" : "text-muted-foreground"}>{connected ? `● connected, calling from ${q.data?.ok ? q.data.number : ""}` : "○ not connected"}</div>
      <div className="grid gap-2 sm:grid-cols-2">
        {box("voice_key", "Voice service key", q.data?.ok === true && q.data.voice)}
        {box("voice_id", "Your cloned voice's ID", q.data?.ok === true && q.data.voiceId)}
        {box("phone_sid", "Phone account ID", q.data?.ok === true && q.data.phone)}
        {box("phone_token", "Phone account token", q.data?.ok === true && q.data.phone)}
        {box("phone_number", "Your number there", q.data?.ok === true && Boolean(q.data.number))}
      </div>
      <label className="block space-y-1">Where calls are placed
        <select aria-label="Where calls are placed" className={inputCls} value={jurisdiction ?? (q.data?.ok ? q.data.jurisdiction ?? "" : "")} onChange={(event) => setJurisdiction(event.target.value)}>
          <option value="">Unset</option>{"US AL AK AZ AR CA CO CT DE FL GA HI ID IL IN IA KS KY LA ME MD MA MI MN MS MO MT NE NV NH NJ NM NY NC ND OH OK OR PA RI SC SD TN TX UT VT VA WA WV WI WY DC".split(" ").map((code) => <option key={code}>{code}</option>)}
        </select>
      </label>
      <p className="text-muted-foreground">Current jurisdiction: {q.data?.ok ? q.data.jurisdiction ?? "unset" : "unset"}</p>
      <p className="text-muted-foreground">Every call says it is an automated assistant calling on your behalf and that it is recorded. Where every party must agree, when this is unset, or when it is set to US without a state, the employer is invited to say no.</p>
      <p className="text-muted-foreground">Phone calls cost money through your own accounts; free: rehearse calls in the browser, or use the call sheet to phone yourself.</p>
      <div className="flex flex-wrap gap-2">
        <Btn variant="primary" onClick={async () => {
          setErr(null); setMsg(null);
          const r = await save({ data: { ...keys, call_jurisdiction: jurisdiction ?? (q.data?.ok ? q.data.jurisdiction ?? "" : "") } });
          if (!r.ok) return setErr(r.message);
          setKeys({ voice_key: "", voice_id: "", phone_sid: "", phone_token: "", phone_number: "" });
          setMsg(r.saved ? "saved" : "nothing to save");
          void q.refetch();
        }}>Save keys</Btn>
        <Btn variant="danger" onClick={async () => { setErr(null); const r = await clear(); if (!r.ok) setErr(r.message); else { setMsg("disconnected"); setOn(false); void rule({ calls_enabled: false }); void q.refetch(); } }}>Disconnect</Btn>
        {msg ? <span className="self-center text-muted-foreground">{msg}</span> : null}
      </div>

      <label className="flex items-center gap-2">
        <input type="checkbox" checked={on} disabled={!connected} onChange={(e) => { setOn(e.target.checked); void rule({ calls_enabled: e.target.checked }); }} />
        Call after applying{!connected ? " (connect your accounts first)" : ""}
      </label>
      <label className="flex items-center gap-2">
        Only when the match is at least
        <select className="min-h-11 rounded-xl border border-input bg-muted px-3" value={min} onChange={(e) => { const v = Number(e.target.value); setMin(v); void rule({ calls_min_score: v }); }}>
          {[5, 6, 7, 8, 9].map((n) => <option key={n} value={n}>{n * 10}%</option>)}
        </select>
      </label>
      <label className="flex items-center gap-2">
        <input type="checkbox" checked={targets} onChange={(e) => { setTargets(e.target.checked); void rule({ calls_targets_only: e.target.checked }); }} />
        Only for my target titles
      </label>
      <p className="text-muted-foreground">Calls are made on weekdays between 10 and 12 or 2 and 4, to the location's own published number, once per application. Every call is kept as a transcript beside the job.</p>
      {err ? <ErrorLine error={err} /> : null}
    </div>
  );
}
