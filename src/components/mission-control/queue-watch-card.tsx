import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { getQueueWatch } from "@/lib/opswatch.functions";
import { getOwnerDiagnostics } from "@/lib/ownerdiag.functions";
import type { Json } from "@/lib/opswatch";
import { ErrorLine } from "./async-state";

function asRecord(v: Json | undefined): Record<string, Json> | null {
  return v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, Json>) : null;
}

function fmtVal(v: Json | undefined): string {
  if (v === null || v === undefined) return "—";
  if (typeof v === "boolean") return v ? "on" : "off";
  if (typeof v === "number") return v.toLocaleString("en-US");
  if (typeof v === "string") return v;
  return JSON.stringify(v);
}

// GENESIS (GEN-PANEL): the technical diagnostics are the owner's, in Admin
// (source "owner": getOwnerDiagnostics, refused on the server to anyone else).
export function QueueWatchCard({ source = "member" }: { source?: "member" | "owner" }) {
  const load = useServerFn(getQueueWatch);
  const loadOwner = useServerFn(getOwnerDiagnostics);
  const q = useQuery({
    queryKey: ["queueWatch", source],
    queryFn: async () => {
      if (source !== "owner") return load();
      const r = await loadOwner();
      return r.ok ? r.diagnostics : null;
    },
    refetchInterval: 600_000,
    refetchOnWindowFocus: false,
  });

  if (q.isPending) {
    return (
      <section aria-busy="true" className="space-y-3 border border-border bg-card p-4">
        <div className="h-5 w-52 animate-pulse bg-muted" />
        <div className="h-12 animate-pulse bg-muted" />
      </section>
    );
  }
  if (source === "owner" && !q.error && q.data === null) return null;
  if (q.error || !q.data) {
    return (
      <section className="border border-border bg-card p-4">
        <ErrorLine error={q.error} onRetry={() => void q.refetch()} />
      </section>
    );
  }

  const d = q.data;
  const wd = d.watchdog;
  const byClass = asRecord(wd?.["by_class"]);
  const classRows = byClass
    ? Object.entries(byClass)
        .map(([k, v]) => [k, typeof v === "number" ? v : Number(v) || 0] as const)
        .sort((a, b) => b[1] - a[1])
    : [];
  const switches = asRecord(wd?.["switches"]);
  const loops = asRecord(wd?.["answer_loops"]);
  const loopsByKind = asRecord(loops?.["byKind"]);
  const maintEntries = Array.isArray(d.maintenance?.["entries"])
    ? (d.maintenance?.["entries"] as Json[]).map(asRecord).filter((x): x is Record<string, Json> => Boolean(x))
    : [];

  return (
    <section className="space-y-3 border border-border bg-card p-4">
      <h2 className="text-sm font-medium">Why postings are not moving</h2>
      {!d.ready || !wd ? (
        <p className="text-xs text-muted-foreground">{d.note}</p>
      ) : (
        <div className="space-y-3 text-xs">
          {typeof wd["headline"] === "string" && wd["headline"] ? (
            <p className="text-sm">{wd["headline"]}</p>
          ) : null}

          {classRows.length > 0 ? (
            <div className="overflow-x-auto border border-border">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-border text-muted-foreground">
                  <tr>
                    <th className="px-2 py-1.5 font-medium">Class</th>
                    <th className="px-2 py-1.5 text-right font-medium">Count</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {classRows.map(([cls, count]) => (
                    <tr key={cls}>
                      <td className="px-2 py-1.5">{cls}</td>
                      <td className="px-2 py-1.5 text-right">{count.toLocaleString("en-US")}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : null}

          {switches && Object.keys(switches).length > 0 ? (
            <div className="flex flex-wrap gap-2">
              {Object.entries(switches).map(([k, v]) => (
                <span key={k} className="border border-border px-2 py-0.5 text-muted-foreground">
                  {k}: <span className="text-foreground">{fmtVal(v)}</span>
                </span>
              ))}
            </div>
          ) : null}

          {loops ? (
            <div className="space-y-1">
              <div>
                Answer loops: <span className="font-medium">{fmtVal(loops["questions"])}</span>
              </div>
              {loopsByKind && Object.keys(loopsByKind).length > 0 ? (
                <div className="flex flex-wrap gap-2 text-muted-foreground">
                  {Object.entries(loopsByKind).map(([k, v]) => (
                    <span key={k}>{k}: {fmtVal(v)}</span>
                  ))}
                </div>
              ) : null}
            </div>
          ) : null}

          {typeof wd["as_of"] === "string" && wd["as_of"] ? (
            <p className="text-muted-foreground">as of {wd["as_of"]} (production measurement)</p>
          ) : null}

          {d.owner && maintEntries.length > 0 ? (
            <div className="space-y-2 border-t border-border pt-3">
              <h3 className="text-xs font-medium">Maintenance</h3>
              <ul className="divide-y divide-border border border-border">
                {maintEntries.map((entry, idx) => (
                  <li key={`${String(entry["area"] ?? idx)}-${idx}`} className="space-y-1 p-2.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="border border-border px-1.5 py-0.5 text-[11px] uppercase">
                        {fmtVal(entry["severity"])}
                      </span>
                      <span className="font-medium">{fmtVal(entry["area"])}</span>
                      <span className="text-muted-foreground">
                        affected: {fmtVal(entry["affected_people"])} · {fmtVal(entry["recoverability"])}
                      </span>
                    </div>
                    {entry["cause"] ? <p className="break-words text-muted-foreground">{fmtVal(entry["cause"])}</p> : null}
                    {entry["recommendation"] ? (
                      <details>
                        <summary className="cursor-pointer text-primary">Recommendation</summary>
                        <p className="mt-1 break-words text-muted-foreground">{fmtVal(entry["recommendation"])}</p>
                      </details>
                    ) : null}
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
        </div>
      )}
    </section>
  );
}