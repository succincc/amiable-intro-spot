import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { Cursor, ErrorLine, Section } from "./async-state";

export function ArchiveCard() {
  const q = useQuery({ queryKey: ["my-archive"], queryFn: async () => {
    const rows = [];
    for (let offset = 0; ; offset += 1000) {
      const { data, error } = await supabase.from("archive_ledger").select("id,period,kind,part,bytes,created_at,sha256").order("created_at", { ascending: false }).range(offset, offset + 999);
      if (error) throw error;
      rows.push(...data); if (data.length < 1000) break;
    }
    return rows;
  } });
  return <Section title="My archive">
    <p className="text-xs text-muted-foreground">Older records are kept here, compressed, so nothing is lost.</p>
    {q.isPending ? <Cursor /> : q.error ? <ErrorLine error={q.error} onRetry={() => void q.refetch()} /> : <div className="divide-y divide-border">{q.data.map((row) => <div key={row.id} className="flex flex-wrap gap-3 py-3 text-xs"><span>{row.period}</span><span>{row.kind}</span><span>Part {row.part}</span><span>{row.bytes} bytes</span><span>{new Date(row.created_at).toLocaleDateString()}</span><span className="text-muted-foreground">{row.sha256?.slice(0, 10)}</span></div>)}</div>}
  </Section>;
}