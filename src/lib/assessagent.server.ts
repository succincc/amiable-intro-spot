/* eslint-disable @typescript-eslint/no-explicit-any */
// ============================================================================
// assessagent.server.ts — the assessment agent's pass, once an hour after
// the mailbox is read (cron/tick.ts), for one person at a time (forUser).
//
// For each open assessment:
//
//   1. what it is: the provider and the kind (assessagent.ts)
//   2. what the employer says in writing about AI assistance and about
//      anyone else completing it, from the invitation and from the provider's
//      candidate page the link opens (assesspage.server.ts): each statement
//      kept as evidence (where, a hash of the words, the words for the
//      person alone)
//   3. who does it: the person by default; a factual screening
//      questionnaire goes to the existing form engine as a queued job, where
//      STOP, the daily cap, the fact gate, the submit gate and receipt
//      matching all apply as to any application
//   4. a preparation brief for the person, kept on the record
//   5. whether it is done: the form engine's job sent, the candidate page
//      saying so, or a message in its conversation or from its provider
//   6. once done, the application that stopped at the employer's assessment
//      step is put back in the queue (never one pressed or held)
//   7. a reminder three days before it is due (the last day's is
//      moments.server.ts assessmentsMoveOn, as before)
//
// Also: an application that stopped at "Take Assessment" in a portal gets a
// record of its own, so it is briefed, reminded and resumed like the rest.
//
// Nothing here costs anything: no model, no paid service; mail goes through
// the person's own Gmail as every notice does. Counts come back, nothing
// else: the caller's log is public.
// ============================================================================

import {
  briefFor,
  earlyReminderWanted,
  evidenceFrom,
  executorFor,
  formSent,
  mergeEvidence,
  pageStatus,
  providerOf,
  PROVIDERS,
  resumable,
  stanceOf,
  testKindOf,
  type Evidence,
  type TestKind,
} from "@/lib/assessagent";

const HOUR = 3_600_000;
/** Candidate pages read in one pass, at most; and each open one at most once a day. */
const PAGES_PER_PASS = 2;
const PAGE_EVERY = 24 * HOUR;

export type AgentCounts = {
  state: "done" | "not migrated" | "nothing open";
  portal: number;
  classified: number;
  pages: number;
  queued: number;
  completed: number;
  resumed: number;
  reminded: number;
  person: number;
};

const COLS =
  "id, job_id, message_id, provider, provider_key, kind, test_kind, ai_stance, delegation, link, due_text, due_at, status, invited_at, reminded_at, early_reminded_at, executor, executor_reason, permission_evidence, brief, queued_job_id, page_checked_at, page_status, source";

type Deps = { readPage?: (link: string) => Promise<{ ok: true; host: string; text: string } | { ok: false; why: string }>; send?: (subject: string, body: string) => Promise<{ ok: boolean }> };

/** Applications stopped at the employer's own assessment step, each kept as a record. */
async function recordPortalAssessments(supabase: any, now: Date): Promise<number> {
  const { data: jobs } = await supabase
    .from("jobs")
    .select("id, url, apply_url, updated_at")
    .eq("status", "needs_help")
    .eq("help_reason", "assessment")
    .limit(50);
  let n = 0;
  for (const j of jobs ?? []) {
    const { error } = await supabase.from("assessments").upsert(
      {
        job_id: j.id,
        message_id: `portal:${j.id}`,
        source: "portal",
        link: j.apply_url ?? j.url ?? null,
        kind: "unknown",
        invited_at: j.updated_at ?? now.toISOString(),
      },
      { onConflict: "user_id,message_id", ignoreDuplicates: true },
    );
    if (!error) n++;
  }
  return n;
}

/** The form engine's job for a factual questionnaire: queued once, by its link, like any posting. */
async function queueQuestionnaire(supabase: any, a: any, job: any, invite: any): Promise<string | null> {
  const { error } = await supabase.from("jobs").upsert(
    {
      url: a.link,
      apply_url: a.link,
      title: `Follow-up questionnaire: ${job?.title ?? String(invite?.subject ?? "from an employer")}`.slice(0, 200),
      company: job?.company ?? String(invite?.from_addr ?? "").split("@")[1]?.split(".")[0] ?? "an employer",
      description: String(invite?.body ?? "").slice(0, 4000),
      source: "questionnaire",
      remote: true,
      posted_at: new Date().toISOString(),
      score: 10,
      status: "queued",
    },
    { onConflict: "url", ignoreDuplicates: true },
  );
  if (error) return null;
  const { data } = await supabase.from("jobs").select("id").eq("url", a.link).limit(1).maybeSingle();
  return data?.id ?? null;
}

export async function runAssessmentAgent(supabase: any, now = new Date(), deps: Deps = {}): Promise<AgentCounts> {
  const out: AgentCounts = { state: "done", portal: 0, classified: 0, pages: 0, queued: 0, completed: 0, resumed: 0, reminded: 0, person: 0 };
  // Before the agent's migration the new columns are not there: nothing is done.
  const probe = await supabase.from("assessments").select("id, test_kind, executor").limit(1);
  if (probe.error) return { ...out, state: "not migrated" };

  out.portal = await recordPortalAssessments(supabase, now).catch(() => 0);

  const { data: open, error } = await supabase.from("assessments").select(COLS).in("status", ["invited", "reminded"]).limit(100);
  if (error) return { ...out, state: "not migrated" };
  if (!open?.length) return { ...out, state: "nothing open" };

  const readPage = deps.readPage ?? (async (link: string) => (await import("@/lib/assesspage.server")).readCandidatePage(link));
  const send =
    deps.send ??
    (async (subject: string, body: string) => {
      const { sendToSelf } = await import("@/lib/gmail.server");
      return sendToSelf(supabase, subject, body).catch(() => ({ ok: false }));
    });

  // The invitations, their conversations, and the postings, read once.
  const mids = open.map((a: any) => a.message_id).filter((m: string) => m && !m.startsWith("portal:"));
  const { data: invites } = mids.length
    ? await supabase.from("emails").select("message_id, thread_id, from_addr, subject, body, received_at").in("message_id", mids).limit(200)
    : { data: [] };
  const inviteOf = new Map<string, any>((invites ?? []).map((e: any) => [e.message_id, e]));
  const jobIds = [...new Set(open.flatMap((a: any) => [a.job_id, a.queued_job_id]).filter(Boolean))];
  const { data: jobs } = jobIds.length
    ? await supabase.from("jobs").select("id, title, company, status, help_reason, submitted_at, send_hold, applied_at, confirmed_at").in("id", jobIds).limit(200)
    : { data: [] };
  const jobOf = new Map<string, any>((jobs ?? []).map((j: any) => [j.id, j]));

  const { data: profile } = await supabase.from("profile").select("notify_moments").eq("id", 1).maybeSingle();
  const speak = profile?.notify_moments !== false;
  const { assessmentDone } = await import("@/lib/assessment");

  // Later mail in an invitation's own conversation, or from its provider.
  const threads = [...new Set((invites ?? []).map((e: any) => e.thread_id).filter(Boolean))];
  const since = new Date(Math.min(...open.map((a: any) => Date.parse(a.invited_at) || now.getTime()))).toISOString();
  const { data: threadMail } = threads.length
    ? await supabase.from("emails").select("message_id, thread_id, from_addr, subject, body, received_at").in("thread_id", threads).eq("direction", "in").gte("received_at", since).limit(300)
    : { data: [] };
  let providerMail: any[] = [];
  const hosts = [...new Set(open.flatMap((a: any) => PROVIDERS.find((p) => p.key === a.provider_key)?.hosts ?? []))];
  if (hosts.length) {
    const { data } = await supabase
      .from("emails")
      .select("message_id, thread_id, from_addr, subject, body, received_at")
      .eq("direction", "in")
      .gte("received_at", since)
      .or(hosts.map((h) => `from_addr.ilike.*${h}*`).join(","))
      .limit(200);
    providerMail = data ?? [];
  }

  let pagesLeft = PAGES_PER_PASS;
  for (const a of open) {
    const invite = inviteOf.get(a.message_id) ?? null;
    const text = invite ? `${invite.subject ?? ""}\n${invite.body ?? ""}` : "";
    const job = a.job_id ? jobOf.get(a.job_id) ?? null : null;

    // 1. What it is.
    const provider = providerOf({ link: a.link, from: invite?.from_addr, text }) ?? PROVIDERS.find((p) => p.key === a.provider_key) ?? null;
    const kind: TestKind = a.test_kind && a.test_kind !== "unknown" ? a.test_kind : testKindOf(text, provider, a.kind);
    if (a.test_kind !== kind || a.provider_key !== (provider?.key ?? null)) out.classified++;

    // 2. What the employer says, and where.
    let evidence: Evidence[] = mergeEvidence(a.permission_evidence, await evidenceFrom(text, "invitation", null, now));
    let page = a.page_status ?? null;
    let pageAt = a.page_checked_at ?? null;
    const pageDue = !pageAt || now.getTime() - Date.parse(pageAt) > PAGE_EVERY;
    if (a.link && pageDue && pagesLeft > 0) {
      const { mayRead } = await import("@/lib/assesspage.server");
      if (mayRead(a.link)) {
        pagesLeft--;
        const r = await readPage(a.link).catch(() => ({ ok: false as const, why: "failed" }));
        pageAt = now.toISOString();
        if (r.ok) {
          out.pages++;
          page = pageStatus(r.text);
          evidence = mergeEvidence(evidence, await evidenceFrom(r.text, "provider_page", r.host, now));
        } else page = "unreadable";
      }
    }
    // The older reading of the invitation counts too: a prohibition there stands.
    const fold = (s: string, old: string | null | undefined) => (old === "prohibited" ? "prohibited" : s);
    const ai = fold(stanceOf(evidence, "ai"), a.ai_stance) as "permitted" | "prohibited" | "not stated";
    const delegation = fold(stanceOf(evidence, "delegation"), a.delegation) as "permitted" | "prohibited" | "not stated";

    // 3. Who does it.
    let decision = executorFor({ test_kind: kind, link: a.link, ai, delegation });
    const formJob = a.queued_job_id ? jobOf.get(a.queued_job_id) ?? null : null;
    const sentState = a.queued_job_id ? formSent(formJob) : null;
    if (sentState === "stopped") decision = { executor: "person", reason: "form_stopped" };
    let queuedJob = a.queued_job_id ?? null;
    if (decision.executor === "form_engine" && !queuedJob) {
      queuedJob = await queueQuestionnaire(supabase, a, job, invite).catch(() => null);
      if (queuedJob) out.queued++;
    }
    if (decision.executor === "person") out.person++;

    // 4. The brief.
    const brief = briefFor({ provider, test_kind: kind, text, due_text: a.due_text, due_at: a.due_at, decision, evidence });

    // 5. Done?
    let done: { by: string; at: string; submission?: Record<string, unknown> } | null = null;
    if (sentState === "sent") done = { by: "form_engine", at: formJob?.applied_at ?? now.toISOString(), submission: { submitted_at: formJob?.submitted_at ?? null, applied_at: formJob?.applied_at ?? null, confirmed_at: formJob?.confirmed_at ?? null } };
    if (!done && page === "completed") done = { by: "provider_page", at: now.toISOString() };
    if (!done) {
      const from = Date.parse(a.invited_at ?? "") || 0;
      const later = (m: any) => Date.parse(m.received_at ?? "") > from && m.message_id !== a.message_id && assessmentDone(m.subject, m.body);
      const inThread = invite?.thread_id ? (threadMail ?? []).filter((m: any) => m.thread_id === invite.thread_id && later(m)) : [];
      // From the provider only where this is the one open assessment with it.
      const sameProvider = provider ? open.filter((o: any) => (o.provider_key ?? null) === provider.key).length === 1 : false;
      const fromProvider = sameProvider && provider ? providerMail.filter((m: any) => provider.hosts.some((h) => String(m.from_addr ?? "").toLowerCase().includes(h)) && later(m)) : [];
      const first = [...inThread, ...fromProvider].sort((x, y) => Date.parse(x.received_at) - Date.parse(y.received_at))[0];
      if (first) done = { by: fromProvider.includes(first) ? "provider_email" : "employer_email", at: new Date(Math.min(Date.parse(first.received_at), now.getTime())).toISOString() };
    }

    const patch: Record<string, unknown> = {
      provider_key: provider?.key ?? null,
      test_kind: kind,
      permission_evidence: evidence,
      ai_stance: ai,
      delegation,
      executor: decision.executor,
      executor_reason: decision.reason,
      brief,
      queued_job_id: queuedJob,
      page_checked_at: pageAt,
      page_status: page,
      updated_at: now.toISOString(),
    };
    if (!a.provider && provider) patch["provider"] = provider.name;

    if (done) {
      Object.assign(patch, { status: "completed", completed_at: done.at, completed_by: done.by });
      if (done.submission) patch["submission"] = done.submission;
      out.completed++;
      // 6. The application waiting on it goes back in the queue, if it may.
      if (job && resumable(job)) {
        const { data: moved, error: notMoved } = await supabase
          .from("jobs")
          .update({ status: "queued", help_reason: null, attempts: 0 })
          .eq("id", job.id)
          .eq("status", "needs_help")
          .eq("help_reason", "assessment")
          .is("submitted_at", null)
          .is("send_hold", null)
          .select("id");
        if (!notMoved && moved?.length) {
          patch["resumed_at"] = now.toISOString();
          out.resumed++;
        }
      }
    } else if (speak && earlyReminderWanted({ ...a, executor: decision.executor }, now)) {
      // 7. Three days ahead, with the brief.
      const lines = [
        `An assessment is due ${a.due_text ? `(${a.due_text})` : "in about three days"}: ${brief.what}.`,
        brief.time_limit ? `It takes ${brief.time_limit}${brief.time_from === "provider" ? " (the provider's usual; the invitation does not say)" : ""}.` : null,
        brief.why_yours ? `It is yours to take: ${brief.why_yours}.` : null,
        a.link ? `Open it here: ${a.link}` : "The link is in the invitation email.",
        ...brief.steps.map((s) => `- ${s}`),
        "One more reminder comes on the last day.",
      ].filter(Boolean);
      const sent = await send(`ApplyNow: an assessment is due in three days${provider ? ` (${provider.name})` : ""}`, lines.join("\n\n"));
      if (sent.ok) {
        patch["early_reminded_at"] = now.toISOString();
        out.reminded++;
      }
    }

    const { error: notKept } = await supabase.from("assessments").update(patch).eq("id", a.id);
    // A refusal by the database (its checks on who may do it) leaves the
    // record as it was and the person as the one to do it.
    if (notKept) await supabase.from("assessments").update({ executor: "person", executor_reason: "refused_by_database", updated_at: now.toISOString() }).eq("id", a.id);
  }
  return out;
}
