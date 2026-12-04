import { useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { keepPreviousData, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";

import { Btn, Cursor, Empty, ErrorLine, inputCls } from "@/components/mission-control/async-state";
import { EmploymentTypeTags } from "@/components/mission-control/employment-types";
import { JobDetailMeta } from "@/components/mission-control/job-detail-meta";
import { SendOneControl } from "@/components/mission-control/send-one-control";
import { ReconsiderControl } from "@/components/mission-control/reconsider-control";
import { supabase } from "@/integrations/supabase/client";
import { getRejections } from "@/lib/rejections.functions";
import { distanceLabel, relTime, scoreClass, setJobStatus, useRealtimeInvalidate, type Job } from "@/hooks/use-mission-control";

type Search = { status?: string | undefined };

export const Route = createFileRoute("/_authenticated/jobs")({
  validateSearch: (s: Record<string, unknown>): Search => ({ status: typeof s["status"] === "string" ? s["status"] : undefined }),
  head: () => ({
    meta: [
      { title: "Jobs · ApplyNow" },
      { name: "description", content: "Every job ApplyNow found, scored and filterable." },
      { property: "og:title", content: "Jobs · ApplyNow" },
      { property: "og:description", content: "Every job ApplyNow found, scored and filterable." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: JobsPage,
});

const STATUSES = ["new", "review", "queued", "applying", "applied", "needs_help", "interview", "offer", "rejected", "skipped", "failed"];
const STATUS_LABELS: Record<string, string> = {
  new: "New",
  review: "Review",
  queued: "Queued",
  applying: "Applying",
  applied: "Applied",
  needs_help: "Needs you",
  interview: "Interview invited",
  offer: "Offer",
  rejected: "Rejected",
  skipped: "Skipped",
  failed: "Failed",
};
const HELP_REASON_LABELS: Record<string, string> = {
  no_form: "No application form on this page",
  captcha: "A human check stopped us; apply yourself",
  login: "This employer requires signing in; apply yourself",
  incomplete: "Waiting on an answer from you",
  unknown_question: "Waiting on an answer from you",
  private_detail: "Needs a personal detail only you can enter",
  email_verification: "Waiting on an email verification code",
  assessment: "Employer sent an assessment for you to complete",
  unconfirmed: "Submitted, but no confirmation was seen",
  interrupted: "Stopped before finishing; check whether it was sent",
  apply_yourself: "Apply on the job board yourself",
  error: "Could not submit automatically",
  dry_run: "Checked in test mode only",
  submitting: "Submitting application",
};
const PAGE = 50;

function JobsPage() {
  const search = Route.useSearch();
  const navigate = Route.useNavigate();
  const qc = useQueryClient();
  useRealtimeInvalidate("jobs", [["jobs"]]);
  const [text, setText] = useState("");
  const [minScore, setMinScore] = useState("");
  const [maxMiles, setMaxMiles] = useState("");
  const [sortDist, setSortDist] = useState(false);
  const [page, setPage] = useState(0);
  const [open, setOpen] = useState<string | null>(null);
  const status = search.status;
  const loadRejections = useServerFn(getRejections);
  const rejQ = useQuery({
    queryKey: ["rejections"],
    queryFn: () => loadRejections(),
    refetchOnWindowFocus: false,
  });
  const rejectionByJob = new Map((rejQ.data?.recent ?? []).map((r) => [r.job_id, r]));

  const q = useQuery({
    queryKey: ["jobs", "list", status ?? "all", text, minScore, maxMiles, sortDist, page],
    placeholderData: keepPreviousData,
    queryFn: async () => {
      let query = supabase.from("jobs").select("*, full_description", { count: "exact" });
      query = sortDist
        ? query.order("distance_miles", { ascending: true, nullsFirst: false }).order("found_at", { ascending: false })
        : query.order("found_at", { ascending: false });
      query = query.range(page * PAGE, page * PAGE + PAGE - 1);
      if (maxMiles) query = query.or(`distance_miles.lte.${Number(maxMiles)},remote.eq.true`);
      if (status) query = query.eq("status", status);
      if (minScore) query = query.gte("score", Number(minScore));
      const t = text.trim().replace(/[,()%]/g, " ");
      if (t) query = query.or(`title.ilike.%${t}%,company.ilike.%${t}%`);
      const { data, error, count } = await query;
      if (error) throw error;
      return { rows: (data ?? []) as unknown as Job[], count: count ?? 0 };
    },
  });

  async function act(job: Job, next: string) {
    try {
      await setJobStatus(job.id, next);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not update job.");
    } finally {
      void qc.invalidateQueries({ queryKey: ["jobs"] });
    }
  }

  async function block(job: Job) {
    try {
      const { data, error: loadErr } = await supabase.from("search_config").select("exclude_companies").eq("id", 1).single();
      if (loadErr) throw loadErr;
      const list = new Set(data?.exclude_companies ?? []);
      if (job.company) list.add(job.company);
      const { error: updateErr } = await supabase.from("search_config").update({ exclude_companies: [...list] }).eq("id", 1);
      if (updateErr) throw updateErr;
      const protectedJob =
        ["applied", "interview", "offer", "rejected"].includes(job.status) ||
        Boolean(job.send_hold) ||
        job.help_reason === "unconfirmed" ||
        job.help_reason === "interrupted";
      if (!protectedJob) await act(job, "skipped");
      else void qc.invalidateQueries({ queryKey: ["jobs"] });
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not block company.");
    }
  }

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap gap-2">
        <input className={`${inputCls} flex-1`} placeholder="filter title / company" value={text} onChange={(e) => { setText(e.target.value); setPage(0); }} />
        <input className={`${inputCls} w-24`} type="number" min={1} max={10} placeholder="min score" value={minScore} onChange={(e) => { setMinScore(e.target.value); setPage(0); }} />
        <input className={`${inputCls} w-24`} type="number" min={0} placeholder="max mi" aria-label="max distance in miles" value={maxMiles} onChange={(e) => { setMaxMiles(e.target.value); setPage(0); }} />
        <Btn onClick={() => { setSortDist(!sortDist); setPage(0); }}>{sortDist ? "sort: nearest" : "sort: newest"}</Btn>
      </div>
      <div className="flex gap-1 overflow-x-auto pb-1 text-xs">
        {[undefined, ...STATUSES].map((s) => (
          <button key={s ?? "all"} onClick={() => { setPage(0); void navigate({ search: { status: s } }); }}
            className={`inline-flex min-h-11 items-center whitespace-nowrap rounded-full border px-3 ${status === s ? "border-primary text-primary" : "border-border text-muted-foreground"}`}>
            {s ? (STATUS_LABELS[s] ?? s) : "All"}
          </button>
        ))}
      </div>

      {q.isLoading ? <Cursor /> : q.error ? <ErrorLine error={q.error} onRetry={() => q.refetch()} /> : !q.data?.rows.length ? (
        <Empty>No jobs match these filters. ApplyNow looks for new postings every round.</Empty>
      ) : (
        <div className="border border-border text-xs">
          {q.data.rows.map((j) => {
            const rej = j.status === "rejected" ? rejectionByJob.get(j.id) : undefined;
            const statusText =
              j.status === "rejected" && rej?.kind === "position_closed"
                ? "Position closed"
                : (STATUS_LABELS[j.status] ?? j.status);
            return (
            <div key={j.id} className="border-b border-border last:border-b-0">
              <button onClick={() => setOpen(open === j.id ? null : j.id)} className="flex min-h-11 w-full items-center gap-2 px-2 text-left hover:bg-accent">
                <span className={`w-16 shrink-0 ${scoreClass(j.score)}`}>{j.score != null ? `${j.score} match` : "--"}</span>
                <span className="min-w-0 flex-1 truncate">{j.title}</span>
                <EmploymentTypeTags types={j.employment_type} className="hidden lg:inline-flex" />
                <span className="hidden w-32 truncate text-muted-foreground sm:block">{j.company}</span>
                <span className="hidden w-32 truncate text-muted-foreground md:block">{j.location}</span>
                <span className="w-14 text-right text-muted-foreground">{distanceLabel(j)}</span>
                <span className="w-36 truncate text-cyan" title={rej ? new Date(rej.at).toLocaleString() : undefined}>
                  {statusText}{rej ? ` · ${relTime(rej.at)}` : ""}
                </span>
                <span className="w-8 text-right text-muted-foreground">{relTime(j.found_at)}</span>
              </button>
              {j.status === "needs_help" ? (
                <div className="px-2 pb-2 text-xs text-warning">
                  {HELP_REASON_LABELS[j.help_reason ?? ""] ?? j.help_reason ?? "Needs your attention"}
                </div>
              ) : null}
              {open === j.id ? (
                <div className="space-y-2 bg-card px-2 py-3">
                  <div className="text-muted-foreground">{j.company} · {j.location} · {j.salary_text ?? "salary not listed"} · {j.source}</div>
                  <JobDetailMeta jobId={j.id} />
                  <EmploymentTypeTags types={j.employment_type} />
                  {j.score_reason ? <div><span className="text-muted-foreground">score:</span> {j.score_reason}</div> : null}
                  {j.skip_reason ? <div className="text-warning">skipped: {j.skip_reason}</div> : null}
                  {j.help_reason ? <div className="text-warning">{HELP_REASON_LABELS[j.help_reason] ?? j.help_reason}</div> : null}
                  {j.last_error ? <div className={["applied", "interview", "offer", "rejected"].includes(j.status) ? "text-muted-foreground break-words" : "text-destructive"}>{j.last_error}</div> : null}
                  <pre className="max-h-64 overflow-auto whitespace-pre-wrap border border-border p-2">{j.full_description ?? j.description}</pre>
                  {j.tailored_resume ? (
                    <details><summary className="cursor-pointer text-primary">tailored resume</summary>
                      <pre className="max-h-64 overflow-auto whitespace-pre-wrap border border-border p-2">{j.tailored_resume}</pre>
                    </details>
                  ) : null}
                  <div className="flex flex-wrap gap-2">
                    <SendOneControl jobId={j.id} row={j} />
                    <ReconsiderControl jobId={j.id} />
                    {!(["applied", "interview", "offer", "rejected"].includes(j.status) || Boolean(j.send_hold) || j.help_reason === "unconfirmed" || j.help_reason === "interrupted") ? (
                      <Btn onClick={() => act(j, "skipped")}>skip</Btn>
                    ) : null}
                    <a href={j.apply_url ?? j.url} target="_blank" rel="noreferrer" className="flex min-h-11 items-center rounded-xl border border-border px-3">Open</a>
                    <Btn variant="danger" onClick={() => block(j)}>block</Btn>
                  </div>
                </div>
              ) : null}
            </div>
            );
          })}
        </div>
      )}
      {q.data && q.data.count > PAGE ? (
        <div className="flex items-center justify-between text-xs text-muted-foreground">
          <Btn disabled={page === 0} onClick={() => setPage(page - 1)}>prev</Btn>
          <span>{page * PAGE + 1}–{Math.min(q.data.count, (page + 1) * PAGE)} of {q.data.count}</span>
          <Btn disabled={(page + 1) * PAGE >= q.data.count} onClick={() => setPage(page + 1)}>next</Btn>
        </div>
      ) : null}
    </div>
  );
}
