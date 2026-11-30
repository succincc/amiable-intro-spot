import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { Cursor, ErrorLine, Section } from "./async-state";
import { DISCOVERY_COLUMNS, sumDiscovery } from "./discovery-state";
export function DiscoveryCard() {
  const q = useQuery({ queryKey: ["discovery-rounds"], queryFn: async () => {
    const rows = [];
    const since = new Date(Date.now() - 14 * 86400_000).toISOString();
    for (let offset = 0; ; offset += 1000) {
      const { data, error } = await supabase.from("discovery_rounds").select("started_at,mode,by_source,systems,unfamiliar").gte("started_at", since).order("started_at").range(offset, offset + 999);
      if (error) { if (/42P01|PGRST205/.test(error.code)) return null; throw error; }
      rows.push(...data); if (data.length < 1000) break;
    }
    return sumDiscovery(rows);
  } });
  return <Section title="Discovery (last 14 days)">
    {q.isPending ? <Cursor /> : q.error ? <ErrorLine error={q.error} onRetry={() => void q.refetch()} /> : !q.data ? <p className="text-xs text-muted-foreground">Not set up yet</p> : (() => {
      const summary = q.data;
      return <>
        {summary.stoppedEarly ? <p className="inline-block border border-warning px-2 py-1 text-xs text-warning">A discovery run stopped early</p> : null}
        <div className="overflow-x-auto"><table className="w-full text-left text-xs"><thead><tr><th className="p-2">Source kind</th>{DISCOVERY_COLUMNS.map((col) => <th key={col.key} className="p-2">{col.label}</th>)}<th className="p-2">Age when found</th></tr></thead><tbody>{Object.entries(summary.sources).map(([key, values]) => { const age = summary.ageMedianH[key]; return <tr key={key} className="border-t border-border"><td className="p-2"><div>{key.replace(/_/g, " ")}</div><div className="text-muted-foreground">{summary.modes[key] === "save" ? "Saving" : "Reporting only"}</div></td>{DISCOVERY_COLUMNS.map((col) => <td key={col.key} className="p-2">{values[col.key] ?? 0}</td>)}<td className="p-2">{age !== null && age !== undefined ? `${age} h` : "—"}</td></tr>; })}</tbody></table></div>
        <div className="grid gap-4 sm:grid-cols-2">{[["Hiring systems", summary.systems], ["Unfamiliar systems", summary.unfamiliar]].map(([title, rows]) => <div key={String(title)}><h3 className="text-sm font-medium">{String(title)}</h3>{(rows as [string, number][]).map(([name, count]) => <p key={name} className="flex justify-between gap-3 break-words text-xs"><span>{name}</span><span>{count}</span></p>)}</div>)}</div>
      </>;
    })()}
  </Section>;
}