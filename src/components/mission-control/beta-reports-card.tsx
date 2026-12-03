import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { listReports, setReportStatus } from "@/lib/support.functions";
import { ErrorLine } from "./async-state";

// Admin, owner only (GENESIS, GEN-PANEL): the Beta problem reports members
// sent (support.functions.ts listReports / setReportStatus; refused on the
// server to anyone but the owner). Screenshot links last ten minutes.

type Status = "open" | "seen" | "closed" | "all";
type Report = {
  id: string;
  created_at: string;
  page: string | null;
  app_version: string | null;
  description: string;
  status: string;
  screenshotUrl: string | null;
  diag: unknown;
};

export function BetaReportsCard() {
  const load = useServerFn(listReports);
  const setStatus = useServerFn(setReportStatus);
  const qc = useQueryClient();
  const [status, setFilter] = useState<Status>("open");
  const q = useQuery({
    queryKey: ["betaReports", status],
    queryFn: () => load({ data: status === "all" ? { limit: 50 } : { status, limit: 50 } }),
  });
  async function mark(id: string, to: "open" | "seen" | "closed") {
    try {
      const r = await setStatus({ data: { id, status: to } });
      if (!r.ok) toast.error(r.message ?? "Could not change it.");
      await qc.invalidateQueries({ queryKey: ["betaReports"] });
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Could not change it.");
    }
  }
  if (q.data && !q.data.ok && q.data.message === "For the owner only.") return null;
  const reports = (q.data && q.data.ok ? q.data.reports : []) as Report[];
  return (
    <section className="space-y-3 rounded-xl border bg-card p-4 text-sm">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-sm font-semibold">Beta reports</h2>
        <ToggleGroup
          type="single"
          value={status}
          onValueChange={(v) => (v ? setFilter(v as Status) : undefined)}
          aria-label="Report status"
        >
          {(["open", "seen", "closed", "all"] as const).map((s) => (
            <ToggleGroupItem key={s} value={s} className="min-h-11 px-3 capitalize">
              {s}
            </ToggleGroupItem>
          ))}
        </ToggleGroup>
      </div>
      {q.isPending ? (
        <div aria-busy="true" className="h-16 animate-pulse rounded-lg bg-muted" />
      ) : q.error || !q.data ? (
        <ErrorLine error={q.error} onRetry={() => void q.refetch()} />
      ) : !q.data.ok ? (
        <ErrorLine error={new Error(q.data.message)} onRetry={() => void q.refetch()} />
      ) : reports.length === 0 ? (
        <p className="text-muted-foreground">No reports here.</p>
      ) : (
        <ul className="divide-y rounded-lg border">
          {reports.map((r) => (
            <li key={r.id} className="space-y-2 p-3">
              <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                <span>{new Date(r.created_at).toLocaleString()}</span>
                {r.page ? <span>· {r.page}</span> : null}
                {r.app_version ? <span>· {r.app_version}</span> : null}
                <span className="rounded-full border px-2 py-0.5 capitalize">{r.status}</span>
              </div>
              <p className="whitespace-pre-wrap break-words text-foreground">{r.description}</p>
              {r.screenshotUrl ? (
                <a
                  href={r.screenshotUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-block"
                >
                  <img
                    src={r.screenshotUrl}
                    alt="Screenshot attached to the report"
                    className="max-h-40 rounded border"
                    loading="lazy"
                  />
                </a>
              ) : null}
              <details>
                <summary className="min-h-11 cursor-pointer py-2 text-xs text-muted-foreground">
                  Diagnostics
                </summary>
                <pre className="max-h-48 overflow-auto rounded bg-muted p-2 text-xs">
                  {JSON.stringify(r.diag, null, 2)}
                </pre>
              </details>
              <div className="flex flex-wrap gap-2">
                {(["seen", "closed", "open"] as const)
                  .filter((s) => s !== r.status)
                  .map((s) => (
                    <Button
                      key={s}
                      type="button"
                      variant="outline"
                      className="min-h-11"
                      onClick={() => void mark(r.id, s)}
                    >
                      Mark {s}
                    </Button>
                  ))}
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
