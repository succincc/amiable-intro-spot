import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";

import { Btn, ErrorLine } from "@/components/mission-control/async-state";
import { ERROR_WINDOW_HOURS, errorLogText } from "@/lib/errorlog";
import { errorLogReport } from "@/lib/errorlog.functions";

/**
 * The owner's rolling error log (owner, 5 Dec 2026): what stopped in the last 76 hours, the most frequent kinds first,
 * and the questions most often left without an answer. "Copy report" puts it on the clipboard as plain text.
 */
export function ErrorLogCard() {
  const load = useServerFn(errorLogReport);
  const q = useQuery({ queryKey: ["error-log"], queryFn: () => load(), refetchOnWindowFocus: false, staleTime: 60_000 });
  const [copied, setCopied] = useState(false);
  const log = q.data && q.data.ok ? q.data.log : null;
  return (
    <section className="space-y-3 border border-border bg-card p-3" aria-labelledby="error-log-title">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 id="error-log-title" className="text-sm font-semibold">Errors · last {ERROR_WINDOW_HOURS} hours</h2>
        <div className="flex gap-2">
          <Btn onClick={() => void q.refetch()} disabled={q.isFetching}>{q.isFetching ? "Reading…" : "Refresh"}</Btn>
          {log ? (
            <Btn
              onClick={() => {
                void navigator.clipboard?.writeText(errorLogText(log)).then(() => { setCopied(true); setTimeout(() => setCopied(false), 2000); }).catch(() => {});
              }}
            >
              {copied ? "Copied" : "Copy report"}
            </Btn>
          ) : null}
        </div>
      </div>
      {q.isPending ? (
        <p className="text-muted-foreground">reading the stops…</p>
      ) : q.error ? (
        <ErrorLine error={q.error} onRetry={() => void q.refetch()} />
      ) : q.data && !q.data.ok ? (
        <p role="alert" className="text-destructive">{q.data.message}</p>
      ) : log ? (
        <div className="space-y-3 text-sm">
          <p className="text-muted-foreground">
            {log.total} stopped application(s) across {log.members} member(s). Masked: no names, emails, numbers or links.
          </p>
          {log.total === 0 ? <p>Nothing stopped in this window.</p> : null}
          {log.byReason.length ? (
            <div className="flex flex-wrap gap-2">
              {log.byReason.map((r) => (
                <span key={r.reason} className="border border-border px-2 py-1 text-xs">{r.label}: {r.n}</span>
              ))}
            </div>
          ) : null}
          {log.bySystem.length ? (
            <p className="text-xs text-muted-foreground">By system: {log.bySystem.map((s) => `${s.system} ${s.n}`).join(" · ")}</p>
          ) : null}
          {log.top.length ? (
            <details open>
              <summary className="cursor-pointer text-xs font-medium">Most frequent stops ({log.top.length})</summary>
              <ol className="mt-2 space-y-1">
                {log.top.map((g) => (
                  <li key={`${g.reason}|${g.sig}`} className="break-words text-xs">
                    <span className="font-mono">{g.n}×</span> <span className="text-muted-foreground">[{g.reason} · {g.systems.join("/")} · {g.members} member(s)]</span> {g.sig}
                  </li>
                ))}
              </ol>
            </details>
          ) : null}
          {log.blanks.length ? (
            <details>
              <summary className="cursor-pointer text-xs font-medium">Questions most often left blank ({log.blanks.length})</summary>
              <ol className="mt-2 space-y-1">
                {log.blanks.map((b) => (
                  <li key={b.question} className="break-words text-xs"><span className="font-mono">{b.n}×</span> {b.question}</li>
                ))}
              </ol>
            </details>
          ) : null}
        </div>
      ) : null}
    </section>
  );
}
