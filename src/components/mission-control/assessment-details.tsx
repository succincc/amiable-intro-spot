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
  consent_and_identity: "It asks for your own consent and identity details, which are never entered for you",
  their_referees: "It asks for your referees, who are yours to name",
};
const KIND_LABELS: Record<string, string> = {
  background_check: "Background check (yours to authorize)",
  reference_check: "Reference check (your referees to enter)",
};
const COMPLETED: Record<string, string> = {
  employer_email: "confirmed by employer email",
  provider_email: "confirmed by provider email",
  provider_page: "confirmed on the provider's page",
  form_engine: "submitted from your verified answers",
};
const CLOSED_REASONS: Record<string, string> = {
  past_due: "The deadline passed",
  page_expired: "Its page says it has expired",
  rejected: "The application was turned down",
  not_needed: "You set it aside",
};
function formatDateTime(iso: string | null | undefined) {
  if (!iso) return null;
  const ms = Date.parse(iso);
  if (Number.isNaN(ms)) return null;
  return new Date(ms).toLocaleString();
}
export function AssessmentDetails({ row }: { row: AssessmentRow }) {
  const brief = row.brief;
  const open = row.status === "invited" || row.status === "reminded";
  const alwaysPerson = row.test_kind === "background_check" || row.test_kind === "reference_check";
  const dueFormatted = formatDateTime(row.due_at);
  const reminderParts = [
    row.early_reminded_at ? "3 days before" : null,
    row.reminded_at ? "the day before" : null,
    row.final_reminded_at ? "3 hours before" : null,
    (row.nudges ?? 0) > 0 ? `${row.nudges} note(s) that it is still open` : null,
  ].filter((x): x is string => Boolean(x));
  const closedLabel = row.status === "expired" && row.closed_reason ? CLOSED_REASONS[row.closed_reason] ?? null : null;
  return <div className="min-w-0 space-y-2 break-words text-xs">
    {row.test_kind ? <p>{KIND_LABELS[row.test_kind] ?? row.test_kind.replace(/_/g, " ")}</p> : null}
    {alwaysPerson ? <p>Who does it: Yours</p> : row.executor && row.executor !== "agent" ? <p>Who does it: {row.executor === "form_engine" ? "Being filled from your verified answers" : "Yours to take"}</p> : null}
    {row.executor_reason ? <p className="text-muted-foreground">{REASONS[row.executor_reason] ?? row.executor_reason.replace(/_/g, " ")}</p> : null}
    {dueFormatted ? <p>Due: {dueFormatted}{row.due_from === "stated" ? " (from the invitation)" : ""}</p> : open ? <p className="text-muted-foreground">No deadline given: do it soon; employers usually close these within a week or two.</p> : null}
    {reminderParts.length ? <p className="text-muted-foreground">Reminded: {reminderParts.join(", ")}</p> : null}
    {brief?.what ? <p>{brief.what}</p> : null}
    {brief?.format ? <p>Format: {brief.format}</p> : null}
    {brief?.time_limit ? <p>Time limit: {brief.time_limit}{brief.time_from === "invitation" ? " (from the invitation)" : brief.time_from === "provider" ? " (provider's usual)" : ""}</p> : null}
    {brief?.due ? <p>Due: {brief.due}</p> : null}
    {brief?.steps?.length ? <ol className="list-decimal space-y-1 pl-4">{brief.steps.map((step, i) => <li key={i}>{step}</li>)}</ol> : null}
    {brief?.employer_says?.length ? <div><h4 className="font-medium">The employer's words</h4>{brief.employer_says.map((entry, i) => <blockquote key={i} className="my-2 border-l-2 border-border pl-3">“{entry.quote}”</blockquote>)}</div> : null}
    {closedLabel ? <p className="text-muted-foreground">{closedLabel}</p> : null}
    <p className={row.status === "completed" ? "text-success" : "text-muted-foreground"}>
      {row.status === "completed"
        ? row.completed_by === "person"
          ? "Done: you marked it done"
          : `Done${row.completed_by ? ` · ${COMPLETED[row.completed_by] ?? row.completed_by.replace(/_/g, " ")}` : ""}`
        : row.status}
    </p>
    {row.resumed_at ? <p className="text-success">Your application was resumed</p> : null}
  </div>;
}