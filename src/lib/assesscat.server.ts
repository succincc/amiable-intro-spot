// ============================================================================
// assesscat.server.ts — gen/assess: read one person's assessment records,
// portal assessment stops and stored invitations (own rows: the caller's
// client is the person's session, or the summary's forUser scope), and put
// each in one of the six categories (assesscat.ts). Columns a migration not
// yet applied adds are left out, newest first; a missing table is an empty
// list, never an error the summary cannot get past.
// ============================================================================
import {
  categorize,
  CATEGORY_LABEL,
  mailRef,
  type AssessMail,
  type AssessRecord,
  type Category,
  type Item,
  type ParkedJob,
  type TaskJob,
} from "./assesscat";

const BASE =
  "id,job_id,message_id,provider,kind,link,due_text,due_at,status,invited_at,completed_at,brief";
const SELECTS = [
  `${BASE},provider_key,test_kind,executor,executor_reason,page_status,completed_by,submission,queued_job_id,source,closed_reason`,
  `${BASE},provider_key,test_kind,executor,executor_reason,page_status,completed_by,submission,queued_job_id,source`,
  "id,job_id,message_id,provider,kind,link,due_text,due_at,status,invited_at,completed_at",
];
const DAY = 86_400_000;

/** `employer` and `role` from the posting where one is on record (null otherwise); `what` is the one-line fallback. */
export type CategorizedItem = Item & { what: string; employer: string | null; role: string | null };
export type AssessmentCategories = {
  ready: boolean;
  counts: Record<Category, number>;
  labels: Record<Category, string>;
  items: CategorizedItem[];
};

/** Everything read and categorized. `db` is a supabase client already scoped to the one person. */
export async function readAssessmentCategories(
  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- a supabase client or forUser's scoped proxy
  db: any,
  now = Date.now(),
): Promise<AssessmentCategories> {
  let assessments: AssessRecord[] = [];
  let ready = false;
  for (const select of SELECTS) {
    const { data, error } = await db
      .from("assessments")
      .select(select)
      .order("invited_at", { ascending: false })
      .limit(200);
    if (!error) {
      assessments = (data ?? []) as AssessRecord[];
      ready = true;
      break;
    }
    if (!/column|PGRST204|42703/i.test(`${error.code ?? ""} ${error.message ?? ""}`)) break;
  }
  const [parkedR, mailR] = await Promise.all([
    db
      .from("jobs")
      .select("id,title,company,apply_url,url,ats,status,help_reason")
      .eq("status", "needs_help")
      .eq("help_reason", "assessment")
      .limit(100),
    db
      .from("emails")
      .select("id,message_id,subject,snippet,body,from_addr,job_id,received_at")
      .eq("moment", "assessment")
      .gte("received_at", new Date(now - 21 * DAY).toISOString())
      .order("received_at", { ascending: false })
      .limit(50),
  ]);
  const parked = (parkedR?.data ?? []) as ParkedJob[];
  const mails = (mailR?.data ?? []) as AssessMail[];
  // The deadline in the invitation's own words (moments.ts), as the summary printed it before the categories.
  try {
    const { deadlineIn } = await import("./moments");
    for (const m of mails) m.due_text = deadlineIn(m.body ?? "") ?? null;
  } catch {
    /* no deadline words read: the items go out without them */
  }
  const taskIds = [...new Set(assessments.map((a) => a.queued_job_id).filter(Boolean) as string[])];
  const jobIds = [
    ...new Set(
      [...assessments.map((a) => a.job_id), ...mails.map((m) => m.job_id)].filter(
        Boolean,
      ) as string[],
    ),
  ];
  const [taskR, namedR] = await Promise.all([
    taskIds.length
      ? db.from("jobs").select("id,status,help_reason,submitted_at").in("id", taskIds.slice(0, 200))
      : Promise.resolve({ data: [] }),
    jobIds.length
      ? db.from("jobs").select("id,title,company").in("id", jobIds.slice(0, 200))
      : Promise.resolve({ data: [] }),
  ]);
  const tasks = (taskR?.data ?? []) as TaskJob[];
  const named = new Map<string, { title?: string | null; company?: string | null }>(
    [
      ...((namedR?.data ?? []) as Array<{
        id: string;
        title?: string | null;
        company?: string | null;
      }>),
      ...parked,
    ].map((j) => [j.id, j] as const),
  );
  const { items, counts } = categorize({ assessments, parked, mails, tasks, now });
  const subjectOf = new Map(mails.map((m, i) => [mailRef(m, i), m.subject ?? null]));
  const out = items.map((i) => {
    const j = i.job_id ? named.get(i.job_id) : undefined;
    const what = j?.title
      ? `${j.title}${j.company ? ` at ${j.company}` : ""}`
      : String(
          subjectOf.get(i.ref) ??
            (i.provider
              ? `${i.provider.replace(/_/g, " ")} ${i.nature.replace(/_/g, " ")}`
              : i.nature.replace(/_/g, " ")),
        );
    return {
      ...i,
      what: what.slice(0, 120),
      employer: j?.company ? String(j.company).slice(0, 80) : null,
      role: j?.title ? String(j.title).slice(0, 100) : null,
    };
  });
  return {
    ready: ready || parked.length > 0 || mails.length > 0,
    counts,
    labels: CATEGORY_LABEL,
    items: out,
  };
}
