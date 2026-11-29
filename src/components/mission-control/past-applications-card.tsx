import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { Btn, Cursor, ErrorLine, Section } from "./async-state";
import { listPastApplications, markPastApplicationReviewed } from "@/lib/pastaudit.functions";

export function PastApplicationsCard() {
  const load = useServerFn(listPastApplications);
  const mark = useServerFn(markPastApplicationReviewed);
  const q = useQuery({ queryKey: ["past-applications"], queryFn: () => load() });
  return <Section title="Review past applications">
    {q.isPending ? <Cursor /> : q.error ? <ErrorLine error={q.error} onRetry={() => void q.refetch()} /> : !q.data.ready ? <p className="text-xs text-muted-foreground">This list is not available yet.</p> : <>
      <p className="text-sm">{q.data.counts.rows} of {q.data.counts.sent} applications already sent may have used something you never confirmed</p>
      <div className="divide-y divide-border">{q.data.items.map((item) => <article key={item.job_id} className="min-w-0 space-y-2 py-3 text-sm">
        <h3 className="break-words font-medium">{item.title} · {item.company}</h3>
        <div className="flex flex-wrap gap-2 text-xs"><span>{item.sent_at ? new Date(item.sent_at).toLocaleDateString() : ""}</span><span className="border border-border px-2">{item.evidence === "linked" ? "Likely" : "Possibly"}</span>{item.sent_state === "uncertain" ? <span className="text-warning">Not confirmed as received</span> : null}</div>
        <ul className="list-disc pl-4">{item.reasons.map((reason) => <li key={reason}>{reason}</li>)}</ul>
        <details><summary className="min-h-11 cursor-pointer py-3 text-primary">Show answers</summary><ul className="space-y-2">{item.answers.map((answer, index) => <li key={index} className="break-words">{answer.question}: {answer.answer}</li>)}</ul></details>
        <Btn onClick={async () => { try { const result = await mark({ data: { jobId: item.job_id, reviewed: !item.reviewed_at } }); if (!result.ok) toast.error(result.message); await q.refetch(); } catch (error) { toast.error(error instanceof Error ? error.message : "Could not mark this application."); } }}>{item.reviewed_at ? "Mark as not looked at" : "Mark as looked at"}</Btn>
      </article>)}</div>
    </>}
    <p className="text-xs text-muted-foreground">Nothing here was resent or changed. If something was wrong, contact the employer yourself.</p>
  </Section>;
}