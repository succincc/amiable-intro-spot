// ============================================================================
// assesscat.ts — gen/assess: every outstanding assessment, invitation and
// portal "Take Assessment" stop, put in exactly one of six categories the
// person can act on, with what it really is and where it really is.
//
//   auto_completed      ApplyNow completed it (a factual questionnaire from
//                       the verified record, or a delegated exercise under
//                       both written employer permissions and the member's
//                       own authorization)
//   auto_processing     ApplyNow is on it: a factual form queued for the
//                       form engine, or sent and awaiting confirmation
//   waiting_employer    nothing for the person: done (by them or confirmed
//                       by the employer), or an optional feedback survey
//   personal            the person's own participation is required (a
//                       cognitive, personality or skills test, a video
//                       interview, a test inside their portal account, a
//                       sensitive question): a brief and the direct link
//   technical_failure   it could not be read or reached, or the record is an
//                       application stop mislabelled as an assessment
//   expired_duplicate   past its date, closed (rejected, not needed), or the
//                       same request recorded twice
//
// Pure: no imports, no network, nothing printed (the engine reads it from
// Node 22.18 as the panel's own TypeScript; assessrecon.mjs). Employer page
// and mail text is matched, never obeyed.
// ============================================================================

export type Category =
  | "auto_completed"
  | "auto_processing"
  | "waiting_employer"
  | "personal"
  | "technical_failure"
  | "expired_duplicate";
export type Nature =
  "assessment" | "factual_questionnaire" | "administrative_form" | "survey" | "application_stop";
export type DestinationFrom = "invitation" | "portal_task" | "posting" | null;

export const CATEGORIES: Category[] = [
  "auto_completed",
  "auto_processing",
  "waiting_employer",
  "personal",
  "technical_failure",
  "expired_duplicate",
];

/** The words the panel and the summary show, in plain consumer language. */
export const CATEGORY_LABEL: Record<Category, string> = {
  auto_completed: "Automatically completed",
  auto_processing: "Automatically processing",
  waiting_employer: "Waiting on employer",
  personal: "Personal participation required",
  technical_failure: "Technical failure",
  expired_duplicate: "Expired or duplicate",
};

export type AssessRecord = {
  id: string;
  job_id?: string | null;
  message_id?: string | null;
  source?: "email" | "portal" | null;
  provider?: string | null;
  provider_key?: string | null;
  kind?: string | null;
  test_kind?: string | null;
  status?: string | null;
  closed_reason?: string | null;
  executor?: string | null;
  executor_reason?: string | null;
  link?: string | null;
  due_at?: string | null;
  due_text?: string | null;
  invited_at?: string | null;
  completed_at?: string | null;
  completed_by?: string | null;
  submission?: {
    by?: string | null;
    submitted_at?: string | null;
    pressed_at?: string | null;
    confirmed_at?: string | null;
  } | null;
  page_status?: string | null;
  queued_job_id?: string | null;
  brief?: {
    what?: string;
    format?: string;
    time_limit?: string | null;
    prepare?: string[];
    tips?: string[];
  } | null;
};
export type ParkedJob = {
  id: string;
  title?: string | null;
  company?: string | null;
  apply_url?: string | null;
  url?: string | null;
  ats?: string | null;
  status?: string | null;
  help_reason?: string | null;
};
export type AssessMail = {
  id?: string | null;
  message_id?: string | null;
  subject?: string | null;
  body?: string | null;
  snippet?: string | null;
  from_addr?: string | null;
  job_id?: string | null;
  received_at?: string | null;
  due_text?: string | null;
};
export type TaskJob = {
  id: string;
  status?: string | null;
  help_reason?: string | null;
  submitted_at?: string | null;
};

export type Item = {
  /** Which record: an assessment row id, "job:<id>" or "mail:<id>". */
  ref: string;
  source: "record" | "portal_stop" | "email";
  nature: Nature;
  category: Category;
  /** Why it is in its category, as a short code (assessrecon.mjs prints these). */
  why: string;
  provider: string | null;
  kind: string;
  job_id: string | null;
  due_at: string | null;
  /** The deadline in the invitation's own words, where no date is on record. */
  due_text?: string | null;
  /** Where the person actually goes: the invitation's own link, the portal's task page, or (last) the posting. */
  destination: { url: string | null; from: DestinationFrom };
  duplicate_of: string | null;
  /** For a personal one: how to get ready, in a few lines (the stored brief, else the provider's usual). */
  prep: string[];
};

// ----------------------------------------------------------------------------
// Providers
// ----------------------------------------------------------------------------

/** Provider by the link's host first, then the sender, then the words (case-insensitive). */
const PROVIDERS: Array<[string, RegExp, RegExp]> = [
  ["workday", /(^|\.)myworkday(jobs|site)?\.com$/, /\bworkday\b/],
  ["qualtrics", /(^|\.)qualtrics\.com$/, /\bqualtrics\b/],
  ["traitify", /(^|\.)traitify\.com$/, /\btraitify\b/],
  ["shl", /(^|\.)(shl\.com|shldirect\.com|talentcentral\.\w+)$/, /\bshl\b|talent ?central/],
  ["harver", /(^|\.)harver\.com$/, /\bharver\b/],
  [
    "criteria",
    /(^|\.)criteriacorp\.com$/,
    /\bcriteria corp|\bcriteriacorp\b|\bccat\b|\bepp\b assessment/,
  ],
  ["hirevue", /(^|\.)hirevue\.com$/, /\bhirevue\b/],
  ["predictive_index", /(^|\.)predictiveindex\.com$/, /\bpredictive index\b/],
  ["wonderlic", /(^|\.)wonderlic\.com$/, /\bwonderlic\b/],
  ["surveymonkey", /(^|\.)surveymonkey\.com$/, /\bsurveymonkey\b/],
  ["google_forms", /^docs\.google\.com$|^forms\.gle$/, /\bgoogle forms?\b/],
];

const hostOf = (u: string | null | undefined): string => {
  try {
    return new URL(String(u ?? "")).hostname.toLowerCase();
  } catch {
    return "";
  }
};

export function providerFor(
  link: string | null | undefined,
  from: string | null | undefined,
  text: string | null | undefined,
  recorded?: string | null,
): string | null {
  if (recorded && recorded !== "none") return String(recorded).toLowerCase();
  const h = hostOf(link);
  const f = String(from ?? "").toLowerCase();
  const t = String(text ?? "").toLowerCase();
  for (const [key, host] of PROVIDERS) if (h && host.test(h)) return key;
  for (const [key, host] of PROVIDERS) {
    const dom = f.split("@")[1] ?? "";
    if (dom && host.test(dom)) return key;
  }
  for (const [key, , words] of PROVIDERS) if (words.test(f) || words.test(t)) return key;
  return null;
}

/** What each provider is and how the engine treats it (the docs table, and the default kind where the record has none). */
export const PROVIDER_TREATMENT: Record<string, { kind: string; nature: Nature }> = {
  workday: { kind: "unknown", nature: "assessment" },
  qualtrics: { kind: "unknown", nature: "survey" },
  traitify: { kind: "personality", nature: "assessment" },
  shl: { kind: "cognitive", nature: "assessment" },
  harver: { kind: "skills_test", nature: "assessment" },
  criteria: { kind: "cognitive", nature: "assessment" },
  hirevue: { kind: "video_interview", nature: "assessment" },
  predictive_index: { kind: "personality", nature: "assessment" },
  wonderlic: { kind: "cognitive", nature: "assessment" },
  surveymonkey: { kind: "unknown", nature: "survey" },
  google_forms: { kind: "screening_questionnaire", nature: "factual_questionnaire" },
};

// ----------------------------------------------------------------------------
// What it is
// ----------------------------------------------------------------------------

const PERSONAL_KINDS = new Set([
  "cognitive",
  "personality",
  "skills_test",
  "coding",
  "video_interview",
  "work_sample",
  "written_questions",
]);
const ADMIN =
  /\b(i-9|w-4|direct deposit|onboarding (?:form|paperwork|documents?)|background (?:check )?(?:authori[sz]ation|consent|disclosure)|consent form|e-?sign(?:ature)?|availability form|tax form|emergency contact)\b/i;
const SURVEY =
  /\b(survey|feedback|candidate experience|how did we do|rate (?:your|our) (?:experience|process)|tell us about your experience)\b/i;
const NOT_JUST_SURVEY =
  /\b(assessment|questionnaire (?:is )?required|pre-?screen\w*|screening|required to (?:proceed|continue|move forward)|next step in (?:the|your) (?:application|hiring))\b/i;
const APP_STOP =
  /\b(complete|finish|continue|resume) (?:your|the) application\b|\bapplication (?:is )?incomplete\b/i;
const ASSESS_WORDS = /\b(assessment|test|questionnaire|exercise|evaluation|challenge|interview)\b/i;

export function natureOf(x: {
  kind?: string | null;
  test_kind?: string | null;
  provider?: string | null;
  source?: string | null;
  text?: string | null;
  parked?: boolean;
}): Nature {
  const kind = String(x.test_kind ?? x.kind ?? "unknown");
  // Addresses are not words: "example.test/apply" says nothing about a test.
  const text = String(x.text ?? "").replace(/https?:\/\/\S+/g, " ");
  if (x.parked || x.source === "portal") return "assessment";
  if (kind === "screening_questionnaire")
    return SURVEY.test(text) && !NOT_JUST_SURVEY.test(text) ? "survey" : "factual_questionnaire";
  if (kind === "background_check" || kind === "reference_check") return "administrative_form";
  if (PERSONAL_KINDS.has(kind)) return "assessment";
  if (ADMIN.test(text)) return "administrative_form";
  const p = x.provider ? PROVIDER_TREATMENT[x.provider] : undefined;
  if (p?.nature === "survey" || (SURVEY.test(text) && !NOT_JUST_SURVEY.test(text)))
    return NOT_JUST_SURVEY.test(text) ? "factual_questionnaire" : "survey";
  if (APP_STOP.test(text) && !ASSESS_WORDS.test(text.replace(APP_STOP, " ")))
    return "application_stop";
  if (p) return p.nature;
  return "assessment";
}

// ----------------------------------------------------------------------------
// Where it really is
// ----------------------------------------------------------------------------

/**
 * Workday keeps an applicant's open tasks (an assessment step included) on
 * the site's candidate home: https://<tenant>.wdN.myworkdayjobs.com/[locale/]<site>/userHome.
 * Derived from the posting's own address; null for anything else.
 */
export function workdayTaskUrl(url: string | null | undefined): string | null {
  try {
    const u = new URL(String(url ?? ""));
    if (!/(^|\.)myworkdayjobs\.com$/i.test(u.hostname)) return null;
    const parts = u.pathname.split("/").filter(Boolean);
    const i = /^[a-z]{2}-[A-Z]{2}$/.test(parts[0] ?? "") ? 1 : 0;
    const site = parts[i];
    if (!site || /^(job|details|apply)$/i.test(site)) return null;
    return `${u.origin}/${parts.slice(0, i + 1).join("/")}/userHome`;
  } catch {
    return null;
  }
}

const LINKS_MARK = "[Links in this message]";
/** The invitation's own link from a stored message: the provider's address first, else the first link that is not an unsubscribe or a logo. */
export function invitationLink(body: string | null | undefined): string | null {
  const text = String(body ?? "");
  const all = [...text.matchAll(/https?:\/\/[^\s<>"')\]]+/g)].map((m) =>
    m[0].replace(/[.,;:]+$/, ""),
  );
  if (!all.length) return null;
  const useful = all.filter(
    (u) =>
      !/unsubscribe|optout|opt-out|preferences|privacy|\.(png|jpe?g|gif|svg)(\?|$)|facebook\.com|twitter\.com|x\.com\/|linkedin\.com|instagram\.com|youtube\.com/i.test(
        u,
      ),
  );
  const byProvider = useful.find((u) => PROVIDERS.some(([, host]) => host.test(hostOf(u))));
  // A link section kept after the body (mail ingest) lists the buttons' addresses: prefer those.
  const after = text.includes(LINKS_MARK)
    ? useful.find((u) => text.indexOf(u) > text.indexOf(LINKS_MARK))
    : undefined;
  return byProvider ?? after ?? useful[0] ?? null;
}

// ----------------------------------------------------------------------------
// The preparation brief for one the person takes
// ----------------------------------------------------------------------------

const USUAL_PREP: Record<string, string[]> = {
  personality: [
    "Answer as you are at work, not as you think they want: consistency matters more than any one answer.",
    "It is untimed or loosely timed; a quiet 15 to 20 minutes is enough.",
    "There are no right answers; do not overthink a single statement.",
  ],
  cognitive: [
    "Timed: find a quiet place, a calculator only if the instructions allow it, and scratch paper.",
    "Skip a question you are stuck on; speed across all questions counts more than one answer.",
    "Do a free practice set of numerical and verbal reasoning first.",
  ],
  skills_test: [
    "Read what the role uses day to day (the posting's duties) and refresh those skills.",
    "Check the time limit and the tools allowed before you start.",
  ],
  coding: [
    "Practice two or three timed problems in the language you will use.",
    "Read the instructions on tests, language and time before starting.",
  ],
  video_interview: [
    "Good light in front of you, the camera at eye level, a quiet room.",
    "Most allow a practice question: use it.",
    "Have two or three short stories from your experience ready (situation, action, result).",
  ],
  unknown: [
    "Open the link on a computer with a stable connection and set aside 30 to 45 minutes.",
    "Read the instructions for timing, tools allowed and whether you can pause.",
  ],
};

export function prepFor(kind: string, brief?: AssessRecord["brief"] | null): string[] {
  const own = [
    brief?.what,
    brief?.format,
    brief?.time_limit ? `Time limit: ${brief.time_limit}` : null,
    ...(brief?.prepare ?? []),
    ...(brief?.tips ?? []),
  ].filter((s): s is string => Boolean(s && String(s).trim()));
  return (own.length ? own : (USUAL_PREP[kind] ?? USUAL_PREP["unknown"]!))
    .slice(0, 5)
    .map((s) => String(s).slice(0, 200));
}

/** The reference of a stored invitation, the same everywhere it is built. */
export const mailRef = (m: AssessMail, i: number): string =>
  `mail:${m.id ?? m.message_id ?? `n${i}`}`;

const DELEGABLE_KINDS = new Set(["work_sample", "written_questions"]);

// ----------------------------------------------------------------------------
// The categories
// ----------------------------------------------------------------------------

const CLOSED = new Set(["past_due", "page_expired", "rejected", "not_needed"]);
const TECH = new Set([
  "would_not_open",
  "unreadable",
  "could_not_fill",
  "no_submit",
  "outbound_held",
  "readback_held",
  "no_link",
  "model_gave_no_answer",
]);
const NEEDS_THEM = new Set([
  "sensitive_question",
  "needs_their_answer",
  "form_stopped",
  "several_steps",
  "sign_in_wall",
  "proctored",
  "captcha",
  "identity_check",
  "webcam",
  "video_interview",
  "measures_the_person",
  "inside_their_account",
  "delegation_prohibited",
  "ai_prohibited",
  "delegation_not_stated",
  "ai_not_stated",
  "member_not_authorized",
  "consent_and_identity",
  "their_referees",
]);
const BY_APPLYNOW = new Set(["form_engine", "agent", "applynow_form", "applynow_agent"]);
const DAY = 86_400_000;
const at = (s: string | null | undefined): number | null => {
  const t = Date.parse(String(s ?? ""));
  return Number.isFinite(t) ? t : null;
};
const sameLink = (u: string | null | undefined): string => {
  try {
    const x = new URL(String(u ?? ""));
    return `${x.hostname.toLowerCase()}${x.pathname.replace(/\/+$/, "")}`;
  } catch {
    return "";
  }
};

function categoryOf(
  a: AssessRecord,
  nature: Nature,
  kind: string,
  task: TaskJob | null,
  now: number,
): { category: Category; why: string } {
  const status = String(a.status ?? "invited");
  if (status === "expired" || CLOSED.has(String(a.closed_reason ?? "")))
    return { category: "expired_duplicate", why: String(a.closed_reason ?? "expired") };
  if (status === "completed") {
    const by = String(a.completed_by ?? a.submission?.by ?? "employer_email");
    return BY_APPLYNOW.has(by)
      ? { category: "auto_completed", why: `done_by_${by}` }
      : { category: "waiting_employer", why: `done_by_${by}` };
  }
  const due = at(a.due_at);
  if (due !== null && due < now - DAY) return { category: "expired_duplicate", why: "past_due" };
  // Pressed once and not yet confirmed: never pressed again; the mail pass confirms it.
  if (a.submission && (a.submission.submitted_at || a.submission.pressed_at))
    return { category: "auto_processing", why: "sent_awaiting_confirmation" };
  if (nature === "survey") return { category: "waiting_employer", why: "optional_survey" };
  if (nature === "application_stop")
    return { category: "technical_failure", why: "misclassified_application_stop" };
  const reason = String(a.executor_reason ?? "");
  if (
    TECH.has(reason) ||
    (a.page_status === "unreadable" &&
      (nature === "factual_questionnaire" || nature === "administrative_form"))
  )
    return { category: "technical_failure", why: reason || "unreadable" };
  if (!a.link && a.source !== "portal") return { category: "technical_failure", why: "no_link" };
  if (nature === "factual_questionnaire" || nature === "administrative_form") {
    if (a.executor === "person" || NEEDS_THEM.has(reason))
      return { category: "personal", why: reason || "handed_to_you" };
    if (task?.status === "needs_help")
      return {
        category:
          task.help_reason && /error|no_form|incomplete/.test(task.help_reason)
            ? "technical_failure"
            : "personal",
        why: `task_${task.help_reason ?? "needs_help"}`,
      };
    if (task?.status === "applied") return { category: "auto_completed", why: "task_applied" };
    if (nature === "administrative_form")
      return { category: "personal", why: "consent_and_identity" };
    return {
      category: "auto_processing",
      why: task ? `task_${task.status ?? "queued"}` : "factual_form",
    };
  }
  if (a.executor === "agent" && DELEGABLE_KINDS.has(kind) && !NEEDS_THEM.has(reason))
    return { category: "auto_processing", why: "delegated_authorized" };
  return {
    category: "personal",
    why:
      reason ||
      (PERSONAL_KINDS.has(kind)
        ? "measures_the_person"
        : a.source === "portal"
          ? "inside_their_account"
          : "measures_the_person"),
  };
}

/**
 * Every record, each in one category, duplicates marked. `assessments` are
 * the table's rows; `parked` the jobs stopped at a portal's assessment step;
 * `mails` the stored invitations (moment = assessment); `tasks` the
 * questionnaires' own job rows by id.
 */
export function categorize({
  assessments = [],
  parked = [],
  mails = [],
  tasks = [],
  now = Date.now(),
}: {
  assessments?: AssessRecord[];
  parked?: ParkedJob[];
  mails?: AssessMail[];
  tasks?: TaskJob[];
  now?: number;
}): { items: Item[]; counts: Record<Category, number> } {
  const items: Item[] = [];
  const taskOf = new Map((tasks ?? []).map((t) => [t.id, t]));
  const byJob = new Map<string, string>();
  const byLink = new Map<string, string>();
  const byMessage = new Set<string>();
  const parkedById = new Map((parked ?? []).map((j) => [j.id, j]));
  // Open first, newest first: the live record is the one kept, the older copy is the duplicate.
  const rows = [...(assessments ?? [])].sort((x, y) => {
    const ox = x.status === "invited" || x.status === "reminded" ? 0 : 1;
    const oy = y.status === "invited" || y.status === "reminded" ? 0 : 1;
    return ox - oy || (at(y.invited_at) ?? 0) - (at(x.invited_at) ?? 0);
  });
  for (const a of rows) {
    const provider = providerFor(a.link, null, a.provider, a.provider_key ?? null);
    const kind = String(
      a.test_kind && a.test_kind !== "unknown"
        ? a.test_kind
        : provider && PROVIDER_TREATMENT[provider]?.kind !== "unknown"
          ? PROVIDER_TREATMENT[provider]!.kind
          : a.kind && a.kind !== "unknown"
            ? a.kind
            : "unknown",
    );
    const nature = natureOf({
      kind,
      provider,
      source: a.source ?? null,
      text: `${a.provider ?? ""} ${a.kind ?? ""}`,
    });
    let { category, why } = categoryOf(
      a,
      nature,
      kind,
      a.queued_job_id ? (taskOf.get(a.queued_job_id) ?? null) : null,
      now,
    );
    const linkKey = a.source === "portal" ? "" : sameLink(a.link);
    const open = a.status === "invited" || a.status === "reminded";
    const dupOf = open
      ? (a.job_id && byJob.get(`${a.job_id}:${a.source ?? "email"}:${kind}`)) ||
        (linkKey && byLink.get(linkKey)) ||
        null
      : null;
    if (dupOf) {
      category = "expired_duplicate";
      why = "duplicate";
    } else if (open) {
      if (a.job_id) byJob.set(`${a.job_id}:${a.source ?? "email"}:${kind}`, a.id);
      if (linkKey) byLink.set(linkKey, a.id);
    }
    if (a.message_id) byMessage.add(String(a.message_id));
    const job = a.job_id ? parkedById.get(a.job_id) : undefined;
    const portalTask =
      a.source === "portal" ? workdayTaskUrl(a.link ?? job?.apply_url ?? job?.url) : null;
    const destination =
      a.source === "portal"
        ? {
            url: portalTask ?? a.link ?? job?.apply_url ?? job?.url ?? null,
            from: (portalTask ? "portal_task" : "posting") as DestinationFrom,
          }
        : { url: a.link ?? null, from: (a.link ? "invitation" : null) as DestinationFrom };
    items.push({
      ref: a.id,
      source: a.source === "portal" ? "portal_stop" : "record",
      nature,
      category,
      why,
      provider,
      kind,
      job_id: a.job_id ?? null,
      due_at: a.due_at ?? null,
      due_text: a.due_text ?? null,
      destination,
      duplicate_of: dupOf,
      prep: category === "personal" ? prepFor(kind, a.brief) : [],
    });
  }
  // A portal stop with no record of its own (the hourly pass records most): the portal's task page.
  const isOpen = (a: AssessRecord) =>
    a.status === "invited" || a.status === "reminded" || !a.status;
  const recordedJobs = new Set(
    (assessments ?? [])
      .filter(isOpen)
      .map((a) => a.job_id)
      .filter(Boolean) as string[],
  );
  for (const j of parked ?? []) {
    if (recordedJobs.has(j.id) || j.help_reason !== "assessment") continue;
    const task = workdayTaskUrl(j.apply_url ?? j.url);
    items.push({
      ref: `job:${j.id}`,
      source: "portal_stop",
      nature: "assessment",
      category: "personal",
      why: "inside_their_account",
      provider: providerFor(j.apply_url ?? j.url, null, j.ats ?? null),
      kind: "unknown",
      job_id: j.id,
      due_at: null,
      destination: {
        url: task ?? j.apply_url ?? j.url ?? null,
        from: task ? "portal_task" : "posting",
      },
      duplicate_of: null,
      prep: prepFor("unknown"),
    });
  }
  // A stored invitation with no record of its own (recorded before the assessment table, or not recognised).
  for (const [mi, m] of (mails ?? []).entries()) {
    if (m.message_id && byMessage.has(String(m.message_id))) continue;
    const text = `${m.subject ?? ""}\n${m.snippet ?? ""}\n${m.body ?? ""}`;
    const link = invitationLink(m.body ?? m.snippet);
    const provider = providerFor(link, m.from_addr, text);
    const kind = provider ? (PROVIDER_TREATMENT[provider]?.kind ?? "unknown") : "unknown";
    const nature = natureOf({ kind, provider, text });
    const ref = mailRef(m, mi);
    const linkKey = sameLink(link);
    // A copy only of an OPEN record of the same kind (byJob holds open ones only), or of the same link.
    const jobKey = m.job_id ? `${m.job_id}:email:${kind}` : "";
    const dupOf = (linkKey && byLink.get(linkKey)) || (jobKey && byJob.get(jobKey)) || null;
    let category: Category;
    let why: string;
    if (dupOf) [category, why] = ["expired_duplicate", "duplicate"];
    else if (nature === "survey") [category, why] = ["waiting_employer", "optional_survey"];
    else if (nature === "application_stop")
      [category, why] = ["technical_failure", "misclassified_application_stop"];
    else if (!link) [category, why] = ["technical_failure", "no_link"];
    else if (at(m.received_at) !== null && now - (at(m.received_at) ?? now) > 21 * DAY)
      [category, why] = ["expired_duplicate", "older_than_21_days"];
    else if (nature === "factual_questionnaire")
      [category, why] = ["auto_processing", "factual_form"];
    else [category, why] = ["personal", "measures_the_person"];
    if (!dupOf && linkKey) byLink.set(linkKey, ref);
    items.push({
      ref,
      source: "email",
      nature,
      category,
      why,
      provider,
      kind,
      job_id: m.job_id ?? null,
      due_at: null,
      due_text: m.due_text ?? null,
      destination: { url: link, from: link ? "invitation" : null },
      duplicate_of: dupOf,
      prep: category === "personal" ? prepFor(kind) : [],
    });
  }
  const counts = Object.fromEntries(CATEGORIES.map((c) => [c, 0])) as Record<Category, number>;
  for (const i of items) counts[i.category]++;
  return { items, counts };
}

/** The summary's lines: one per category with a count, each listing what it holds (at most `per`). */
export function categoryLines(items: Array<Item & { what?: string }>, per = 6): string[] {
  const out: string[] = [];
  for (const c of CATEGORIES) {
    const these = items.filter((i) => i.category === c);
    if (!these.length) continue;
    out.push(`  ${CATEGORY_LABEL[c]}: ${these.length}`);
    if (c === "expired_duplicate" || c === "waiting_employer" || c === "auto_completed") continue;
    for (const i of these.slice(0, per)) {
      const due = i.due_at
        ? i.due_at.slice(0, 10)
        : i.due_text
          ? String(i.due_text).slice(0, 40)
          : "";
      const link =
        (c === "personal" || c === "technical_failure") && i.destination.url
          ? `\n      ${i.destination.url}`
          : "";
      out.push(`    ${String(i.what ?? i.kind).slice(0, 70)}${due ? ` - due ${due}` : ""}${link}`);
    }
  }
  return out;
}
