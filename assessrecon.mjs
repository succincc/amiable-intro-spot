// gen/assess: every outstanding assessment record reconciled one by one, in
// the six categories (src/lib/assesscat.ts, the panel's own code): what it
// really is (an assessment, a factual questionnaire, an administrative form,
// a survey, or an application stop mislabelled as one), where it really is
// (the invitation's own link, the portal's task page, or only the posting),
// and whether it is done, expired or a duplicate.
//
//   node forusers.mjs assessrecon.mjs        (Node 22.18 or later: it reads the panel's TypeScript)
//
// Reads only. Masked: each record is a number in this run; never a link, an
// employer, a subject or a name. Only the categories, kinds, providers and
// reasons below are printed.
import "./quiet.mjs";
import { signedIn } from "./reporting.mjs";

// The words this report prints, written here so the public log prints them whole.
export const WORDS = {
  categories: "auto_completed auto_processing waiting_employer personal technical_failure expired_duplicate",
  natures: "assessment factual_questionnaire administrative_form survey application_stop",
  sources: "record portal_stop email invitation portal_task posting",
  providers: "workday qualtrics traitify shl harver criteria hirevue predictive_index wonderlic surveymonkey google_forms",
  kinds: "screening_questionnaire skills_test cognitive personality video_interview coding work_sample written_questions background_check reference_check unknown",
  labels: "Automatically completed Automatically processing Waiting on employer Personal participation required Technical failure Expired or duplicate",
  reasons: "rejected past_due page_expired not_needed expired duplicate older_than_21_days optional_survey misclassified_application_stop sent_awaiting_confirmation factual_form inside_their_account measures_the_person handed_to_you consent_and_identity delegated_authorized would_not_open unreadable could_not_fill no_submit outbound_held readback_held no_link model_gave_no_answer task_queued task_applying task_applied sensitive_question needs_their_answer form_stopped several_steps member_not_authorized delegation_not_stated ai_not_stated done_by_form_engine done_by_agent done_by_person done_by_employer_email done_by_provider_email done_by_provider_page",
};

/** The report's lines from categorize()'s items. Pure, so it is tested. */
export function reconLines(items, labels) {
  const num = new Map(items.map((it, i) => [it.ref, i + 1]));
  const lines = [`assessment reconciliation: ${items.length} record(s)`];
  const counts = {};
  for (const it of items) counts[it.category] = (counts[it.category] ?? 0) + 1;
  lines.push(`  by category ${JSON.stringify(counts)}`);
  const by = (f) => { const o = {}; for (const it of items) { const k = f(it); o[k] = (o[k] ?? 0) + 1; } return o; };
  lines.push(`  by nature ${JSON.stringify(by((i) => i.nature))}; by source ${JSON.stringify(by((i) => i.source))}; destination from ${JSON.stringify(by((i) => i.destination.from ?? "none"))}`);
  for (const it of items) {
    const dup = it.duplicate_of ? ` duplicate of #${num.get(it.duplicate_of) ?? "?"}` : "";
    lines.push(`  #${num.get(it.ref)} ${it.source} ${it.nature} ${it.provider ?? "none"}/${it.kind} -> ${it.category} (${it.why})${dup}; go to: ${it.destination.from ?? "none"}; a posting on record ${it.job_id ? "yes" : "no"}${it.due_at ? "; dated" : ""}`);
  }
  if (labels) lines.push(`  as the panel says them: ${Object.entries(labels).map(([k, v]) => `${k}=${counts[k] ?? 0} ${v}`).join("; ")}`);
  return lines;
}

async function main() {
  const { first, rows } = await signedIn();
  const base = "id,job_id,message_id,provider,kind,link,due_at,status,invited_at,completed_at";
  const assessments = (await first(
    `assessments?select=${base},provider_key,test_kind,executor,executor_reason,page_status,completed_by,submission,queued_job_id,source,closed_reason&order=id.asc`,
    `assessments?select=${base},provider_key,test_kind,executor,executor_reason,page_status,completed_by,submission,queued_job_id,source&order=id.asc`,
    `assessments?select=${base}&order=id.asc`,
  )) ?? [];
  const parked = (await rows("jobs?select=id,apply_url,url,ats,status,help_reason&status=eq.needs_help&help_reason=eq.assessment&limit=200")) ?? [];
  const since = new Date(Date.now() - 21 * 86_400_000).toISOString();
  const mails = (await rows(`emails?select=id,message_id,subject,snippet,body,from_addr,job_id,received_at&moment=eq.assessment&received_at=gte.${since}&order=received_at.desc&limit=50`)) ?? [];
  const taskIds = [...new Set(assessments.map((a) => a.queued_job_id).filter(Boolean))];
  const tasks = taskIds.length ? ((await rows(`jobs?select=id,status,help_reason,submitted_at&id=in.(${taskIds.slice(0, 100).join(",")})`)) ?? []) : [];
  const { categorize, CATEGORY_LABEL } = await import("./src/lib/assesscat.ts");
  const { items } = categorize({ assessments, parked, mails, tasks });
  for (const line of reconLines(items, CATEGORY_LABEL)) console.log(line);
}

if (process.argv[1]?.endsWith("assessrecon.mjs")) main().catch((e) => { console.error(`assessrecon: ${String(e?.message ?? e).slice(0, 120)}`); process.exit(1); });
