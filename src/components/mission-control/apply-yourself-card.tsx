import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { recordHandledMyself } from "@/lib/journey.functions";
import { Btn, Cursor, ErrorLine, Section } from "./async-state";
type Handoff = { label?: string; open_url?: string; resume?: string; ready?: Array<{ question: string; answer: string; from: string }>; to_answer?: string[] };
const BOARD_LABELS: Record<string, string> = { linkedin: "LinkedIn", indeed: "Indeed", ziprecruiter: "ZipRecruiter", monster: "Monster", glassdoor: "Glassdoor" };
export function ApplyYourselfCard() {
  const handled = useServerFn(recordHandledMyself); const qc = useQueryClient();
  const q = useQuery({ queryKey: ["apply-yourself"], queryFn: async () => {
    const rows = [];
    for (let offset = 0; ; offset += 1000) {
      const { data, error } = await supabase.from("jobs").select("id,title,company,tailored_resume,last_error,board_routes!board_routes_job_id_fkey(board,handoff,opened_at)").eq("status", "needs_help").eq("help_reason", "apply_yourself").order("found_at", { ascending: false }).range(offset, offset + 999);
      if (error) throw error; rows.push(...data); if (data.length < 1000) break;
    }
    return rows;
  } });
  async function done(jobId: string, outcome: "applied" | "not_applying") {
    try { const result = await handled({ data: { jobId, outcome } }); toast(result.said); await q.refetch(); void qc.invalidateQueries({ queryKey: ["activity"] }); void qc.invalidateQueries({ queryKey: ["jobs"] }); }
    catch (error) { toast.error(error instanceof Error ? error.message : "Could not record this."); }
  }
  return <Section title="Apply yourself (job boards)">
    {q.isPending ? <Cursor /> : q.error ? <ErrorLine error={q.error} onRetry={() => void q.refetch()} /> : !q.data.length ? <p className="text-sm text-muted-foreground">Nothing to apply to yourself.</p> : <div className="divide-y divide-border">{q.data.map((job) => {
      const route = job.board_routes[0]; const handoff = route?.handoff as Handoff | null; const url = handoff?.open_url;
      return <article key={job.id} className="min-w-0 space-y-3 py-4 text-sm">
        <h3 className="break-words font-medium">{job.title} · {job.company}</h3><p className="text-xs text-muted-foreground">{handoff?.label ?? BOARD_LABELS[route?.board ?? ""] ?? route?.board}</p>
        {job.last_error ? <p className="break-words text-xs">{job.last_error}</p> : null}
        {url && /^https:\/\//i.test(url) ? <div className="flex flex-wrap items-center gap-2"><Btn variant="primary" onClick={() => { window.open(url, "_blank", "noopener,noreferrer"); void supabase.from("board_routes").update({ opened_at: new Date().toISOString() }).eq("job_id", job.id).then(({ error }) => { if (error) toast.error(error.message); else void q.refetch(); }); }}>Open posting</Btn>{route?.opened_at ? <span className="text-xs text-muted-foreground">Opened</span> : null}</div> : null}
        {handoff?.resume === "tailored" && job.tailored_resume ? <Btn onClick={() => { const href = URL.createObjectURL(new Blob([job.tailored_resume ?? ""], { type: "text/plain" })); const a = document.createElement("a"); a.href = href; a.download = "tailored-resume.txt"; a.click(); URL.revokeObjectURL(href); }}>Download tailored resume</Btn> : <p className="text-xs text-muted-foreground">Resume on file</p>}
        {handoff?.ready?.map((answer, i) => <div key={i} className="flex flex-wrap items-start gap-2"><p className="min-w-0 flex-1 break-words">{answer.question}: {answer.answer}<span className="block text-xs text-muted-foreground">{answer.from}</span></p><Btn onClick={() => void navigator.clipboard.writeText(answer.answer).catch(() => toast.error("Could not copy."))}>Copy</Btn></div>)}
        {handoff?.to_answer?.length ? <div><h4 className="font-medium">You answer these on the board</h4><ul className="list-disc pl-4">{handoff.to_answer.map((question) => <li key={question} className="break-words">{question}</li>)}</ul></div> : null}
        <div className="flex flex-wrap gap-2"><Btn onClick={() => void done(job.id, "applied")}>I applied</Btn><Btn onClick={() => void done(job.id, "not_applying")}>Not applying</Btn></div>
      </article>;
    })}</div>}
  </Section>;
}