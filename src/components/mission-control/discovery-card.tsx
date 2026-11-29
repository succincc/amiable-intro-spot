import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { Cursor, ErrorLine, Section } from "./async-state";
import { DISCOVERY_COLUMNS, sumDiscovery } from "./discovery-state";
export function DiscoveryCard() {
  const q = useQuery({ queryKey: ["discovery-rounds"], queryFn: async () => {
    const rows = [];
    const since = new Date(Date.now() - 14 * 86400_000).toISOString();
    for (let offset = 0; ; offset += 1000) {
      const { data, error } = await supabase.from("discovery_rounds").select("mode,by_source,systems,unfamiliar").gte("started_at", since).order("started_at").range(offset, offset + 999);
      if (error) { if (/42P01|PGRST205/.test(error.code)) return null; throw error; }
      rows.push(...data); if (data.length < 1000) break;
    }
    return sumDiscovery(rows);
  } });
  return <Section title="Discovery (last 14 days)">
    {q.isPending ? <Cursor /> : q.error ? <ErrorLine error={q.error} onRetry={() => void q.refetch()} /> : !q.data ? <p className="text-xs text-muted-foreground">Not set up yet</p> : <>
      {q.data.reportOnly ? <span className="inline-block border border-warning px-2 py-1 text-xs text-warning">Report only: nothing saved yet</span> : null}
      <div className="overflow-x-auto"><table className="w-full text-left text-xs"><thead><tr><th className="p-2">Source kind</th>{DISCOVERY_COLUMNS.map((key) => <th key={key} className="p-2">{key === "listed_out" ? "Set aside before a page was fetched" : key === "held" ? "Already held" : key === "merged" ? "Merged (same job as another source)" : key}</th>)}</tr></thead><tbody>{Object.entries(q.data.sources).map(([key, values]) => <tr key={key} className="border-t border-border"><td className="p-2">{key.replace(/_/g, " ")}</td>{DISCOVERY_COLUMNS.map((column) => <td key={column} className="p-2">{values[column] ?? 0}</td>)}</tr>)}</tbody></table></div>
      <div className="grid gap-4 sm:grid-cols-2">{[["Hiring systems", q.data.systems], ["Unfamiliar systems", q.data.unfamiliar]].map(([title, rows]) => <div key={String(title)}><h3 className="text-sm font-medium">{String(title)}</h3>{(rows as [string, number][]).map(([name, count]) => <p key={name} className="flex justify-between gap-3 break-words text-xs"><span>{name}</span><span>{count}</span></p>)}</div>)}</div>
    </>}
  </Section>;
}