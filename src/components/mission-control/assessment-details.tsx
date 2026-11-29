import type { AssessmentRow } from "@/lib/assessments.functions";
const REASONS: Record<string, string> = {
  factual_form: "This is a factual questionnaire that can be filled from your verified answers.",
  measures_the_person: "This assessment measures you personally, so it is yours to take.",
  delegation_prohibited: "The employer says you must complete this yourself.",
  ai_prohibited: "The employer does not permit AI assistance.",
  no_link: "No assessment link is on file yet.",
  delegation_not_stated: "The employer has not given permission for someone else to take it.",
  ai_not_stated: "The employer has not given permission for AI assistance.",
  both_permitted_agent_not_live: "The employer permits assistance, but no test-taking service is available; this is yours to take.",
  both_permitted: "The employer expressly permits assistance and delegated completion.",
};
const COMPLETED: Record<string, string> = { employer_email: "confirmed by employer email", provider_email: "confirmed by provider email", provider_page: "confirmed on the provider's page", form_engine: "submitted from your verified answers" };
export function AssessmentDetails({ row }: { row: AssessmentRow }) {
  const brief = row.brief;
  return <div className="min-w-0 space-y-2 break-words text-xs">
    {row.test_kind ? <p>{row.test_kind.replace(/_/g, " ")}</p> : null}
    {row.executor && row.executor !== "agent" ? <p>Who does it: {row.executor === "form_engine" ? "Being filled from your verified answers" : "Yours to take"}</p> : null}
    {row.executor_reason ? <p className="text-muted-foreground">{REASONS[row.executor_reason] ?? row.executor_reason.replace(/_/g, " ")}</p> : null}
    {brief?.what ? <p>{brief.what}</p> : null}
    {brief?.format ? <p>Format: {brief.format}</p> : null}
    {brief?.time_limit ? <p>Time limit: {brief.time_limit}{brief.time_from === "invitation" ? " (from the invitation)" : brief.time_from === "provider" ? " (provider's usual)" : ""}</p> : null}
    {brief?.due ? <p>Due: {brief.due}</p> : null}
    {brief?.steps?.length ? <ol className="list-decimal space-y-1 pl-4">{brief.steps.map((step, i) => <li key={i}>{step}</li>)}</ol> : null}
    {brief?.employer_says?.length ? <div><h4 className="font-medium">The employer's words</h4>{brief.employer_says.map((entry, i) => <blockquote key={i} className="my-2 border-l-2 border-border pl-3">“{entry.quote}”</blockquote>)}</div> : null}
    <p className={row.status === "completed" ? "text-success" : "text-muted-foreground"}>{row.status === "completed" ? `Done${row.completed_by ? ` · ${COMPLETED[row.completed_by] ?? row.completed_by.replace(/_/g, " ")}` : ""}` : row.status}</p>
    {row.resumed_at ? <p className="text-success">Your application was resumed</p> : null}
  </div>;
}