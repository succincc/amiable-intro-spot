import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import type { Json } from "@/integrations/supabase/types";
import { Switch } from "@/components/ui/switch";
import { Btn, Cursor, ErrorLine, Section, inputCls } from "./async-state";
import { discoveryFieldMap, validateDiscoverySource } from "./discovery-state";
const blank = { url: "", kind: "rss", source_kind: "feed", label: "", enabled: true, field_map: "{}" };
export function DiscoverySources() {
  const q = useQuery({ queryKey: ["discovery-sources"], queryFn: async () => {
    const rows = [];
    for (let offset = 0; ; offset += 1000) {
      const { data, error } = await supabase.from("discovery_sources").select("*").order("created_at").range(offset, offset + 999);
      if (error) throw error; rows.push(...data); if (data.length < 1000) break;
    }
    return rows;
  } });
  const [draft, setDraft] = useState(blank);
  const [id, setId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  async function save() {
    setError(null); setBusy(true);
    try {
      validateDiscoverySource(draft.url.trim(), draft.label);
      const row = { ...draft, url: draft.url.trim(), label: draft.label || null, field_map: discoveryFieldMap(draft.field_map) as Json };
      const result = id ? await supabase.from("discovery_sources").update(row).eq("id", id) : await supabase.from("discovery_sources").insert(row);
      if (result.error) throw result.error;
      setId(null); setDraft(blank); await q.refetch();
    } catch (cause) { setError(cause instanceof Error ? cause.message : String((cause as { message?: string }).message ?? cause)); }
    finally { setBusy(false); }
  }
  return <Section title="Discovery sources">
    <p className="text-xs text-muted-foreground">Read every six hours. Postings are saved only once the owner turns discovery saving on.</p>
    {q.isPending ? <Cursor /> : q.error ? <ErrorLine error={q.error} onRetry={() => void q.refetch()} /> : <div className="divide-y divide-border">{q.data.map((row) => <div key={row.id} className="flex flex-wrap items-start gap-2 py-3 text-sm">
      <div className="min-w-0 flex-1 break-words"><p>{row.label || row.url}</p><p className="text-xs text-muted-foreground">{row.kind} · {row.source_kind}</p></div>
      <Switch aria-label={`Enable ${row.label || row.url}`} checked={row.enabled} onCheckedChange={async (enabled) => { const result = await supabase.from("discovery_sources").update({ enabled }).eq("id", row.id); if (result.error) setError(result.error.message); await q.refetch(); }} />
      <Btn onClick={() => { setId(row.id); setDraft({ url: row.url, kind: row.kind, source_kind: row.source_kind, label: row.label ?? "", enabled: row.enabled, field_map: JSON.stringify(row.field_map, null, 2) }); }}>Edit</Btn>
      <Btn variant="danger" onClick={async () => { const result = await supabase.from("discovery_sources").delete().eq("id", row.id); if (result.error) setError(result.error.message); else await q.refetch(); }}>Delete</Btn>
    </div>)}</div>}
    <form className="space-y-3" onSubmit={(event) => { event.preventDefault(); void save(); }}>
      <label className="block text-xs">URL<input aria-label="Discovery URL" className={inputCls} value={draft.url} onChange={(e) => setDraft({ ...draft, url: e.target.value })} /></label>
      <div className="grid gap-3 sm:grid-cols-2">{(["kind", "source_kind"] as const).map((key) => <label key={key} className="text-xs">{key === "kind" ? "Format" : "Source kind"}<select aria-label={key === "kind" ? "Discovery format" : "Discovery source kind"} className={inputCls} value={draft[key]} onChange={(e) => setDraft({ ...draft, [key]: e.target.value })}>{(key === "kind" ? ["rss", "atom", "xml", "json"] : ["government", "association", "board", "feed"]).map((v) => <option key={v}>{v}</option>)}</select></label>)}</div>
      <label className="block text-xs">Label (optional)<input aria-label="Discovery label" maxLength={120} className={inputCls} value={draft.label} onChange={(e) => setDraft({ ...draft, label: e.target.value })} /></label>
      <label className="flex items-center gap-2 text-sm"><Switch checked={draft.enabled} onCheckedChange={(enabled) => setDraft({ ...draft, enabled })} />Enabled</label>
      <details><summary className="min-h-11 cursor-pointer py-3 text-sm">Advanced</summary><label className="block text-xs">Field map JSON<textarea aria-label="Field map JSON" className={`${inputCls} min-h-28`} value={draft.field_map} onChange={(e) => setDraft({ ...draft, field_map: e.target.value })} /></label></details>
      {error ? <ErrorLine error={error} /> : null}
      <div className="flex gap-2"><Btn variant="primary" type="submit" disabled={busy}>{id ? "Save source" : "Add source"}</Btn>{id ? <Btn onClick={() => { setId(null); setDraft(blank); }}>Cancel</Btn> : null}</div>
    </form>
  </Section>;
}