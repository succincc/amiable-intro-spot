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
  finalReminderWanted,
  formSent,
  mergeEvidence,
  nudgeWanted,
  pageStatus,
  pausedNote,
  pausedReason,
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
  /** A link or a due date read from an invitation that had none on its record. */
  filled?: number;
  /** Closed without being done: its page expired, or the application was turned down. */
  closed?: number;
  /** Paused for the member and told once (the paused note). */
  paused?: number;
  /** Invitations stored before links were kept, read again from Gmail once (assessfill.server.ts). */
  relinked?: number;
};

const COLS =
  "id, job_id, message_id, provider, provider_key, kind, test_kind, ai_stance, delegation, link, due_text, due_at, status, invited_at, reminded_at, early_reminded_at, executor, executor_reason, permission_evidence, brief, queued_job_id, page_checked_at, page_status, source";

type Deps = { /** Gmail's text of one stored message, read again (given in tests). */ readMail?: (id: string) => Promise<string | null>; readPage?: (link: string) => Promise<{ ok: true; host: string; text: string } | { ok: false; why: string }>; send?: (subject: string, body: string) => Promise<{ ok: boolean }>; /** Whether notices are live; asked of the database where not given. */ live?: boolean };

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

  // The deadline columns are newer still (20261130222000): without them the
  // pass does what it did before, and nothing here asks for them.
  const deadlines = !(await supabase.from("assessments").select("id, final_reminded_at, nudges, closed_reason").limit(1)).error;
  const { data: open, error } = await supabase.from("assessments").select(deadlines ? `${COLS}, final_reminded_at, nudges, nudged_at, closed_reason` : COLS).in("status", ["invited", "reminded"]).limit(100);
  if (error) return { ...out, state: "not migrated" };
  if (deadlines) {
    // One that ran past its date says so (moments.server.ts marks it expired).
    try {
      await supabase.from("assessments").update({ closed_reason: "past_due" }).eq("status", "expired").is("closed_reason", null).lt("due_at", now.toISOString());
    } catch {
      /* a label for the reporter, never a reason to stop the pass */
    }
  }
  // With none open there may still be an application waiting on one the person says they did.
  if (!open?.length) return { ...out, resumed: await resumeReported(supabase, now, deps).catch(() => 0), state: "nothing open" };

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

  const { data: profile } = await supabase.from("profile").select("notify_moments, email").eq("id", 1).maybeSingle();
  const speak = profile?.notify_moments !== false;
  // The zone a deadline's end of day is read in: the person's scheduling preferences', where they set one.
  const { personZone } = await import("@/lib/schedprefs.server");
  const zone = await personZone(supabase, null);
  const { assessmentDone } = await import("@/lib/assessment");
  const { assessmentLink } = await import("@/lib/moments");
  const { deadlineOf } = await import("@/lib/deadline");
  // The newer reminders (three hours ahead; a note where no date is stated)
  // go only once notices are live (urgent.server.ts) and the person has not
  // switched assessment reminders off.
  let newReminders = false;
  // The paused note goes wherever the person hears from ApplyNow and has not switched assessment notices off.
  let pausedOk = speak;
  if (deadlines && speak) {
    try {
      const { noticesLive } = await import("@/lib/urgent.server");
      const { cleanNoticePrefs } = await import("@/lib/urgent");
      const { data: np } = await supabase.from("notice_prefs").select("*").limit(1).maybeSingle();
      pausedOk = cleanNoticePrefs(np).assessment_reminders;
      newReminders = pausedOk && (deps.live ?? (await noticesLive(supabase)));
    } catch {
      newReminders = false;
    }
  }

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

  // What each open record lacks and the person's own stored mail says: an
  // invitation stored before links were kept is read again once; the gaps
  // (link, due date, provider, kind) are filled from the invitation and
  // later mail about the same application (assessfill.server.ts).
  let fillMail: any[] = [];
  try {
    const { backfillAssessments } = await import("@/lib/assessfill.server");
    const fill = await backfillAssessments(supabase, open, inviteOf, [...(threadMail ?? []), ...providerMail], { zone, now, own: String(profile?.email ?? ""), read: deps.readMail });
    fillMail = fill.mail;
    if (fill.filled) out.filled = (out.filled ?? 0) + fill.filled;
    if (fill.relinked) out.relinked = fill.relinked;
  } catch {
    /* the pass goes on as before */
  }

  let pagesLeft = PAGES_PER_PASS;
  // Notes on undated assessments: two a pass at most, so that switching
  // notices on never sends a heap of them at once.
  let notesLeft = 2;
  for (const a of open) {
    const invite = inviteOf.get(a.message_id) ?? null;
    const text = invite ? `${invite.subject ?? ""}\n${invite.body ?? ""}` : "";
    const job = a.job_id ? jobOf.get(a.job_id) ?? null : null;

    // 0. What the record lacks and the invitation says: a link kept beneath
    //    an HTML message, a deadline in words the older reader did not hear.
    const filled: Record<string, unknown> = {};
    if (!a.link && invite) {
      const link = assessmentLink(text);
      if (link && /^https:\/\//i.test(link)) {
        a.link = link;
        filled["link"] = link;
      }
    }
    if (!a.due_at && invite) {
      const due = deadlineOf(text, new Date(a.invited_at ?? invite.received_at ?? now), zone);
      if (due?.at && due.at.getTime() > Date.parse(a.invited_at ?? "") ) {
        a.due_at = due.at.toISOString();
        a.due_text = a.due_text ?? due.text;
        filled["due_at"] = a.due_at;
        filled["due_text"] = a.due_text;
        if (deadlines) filled["due_from"] = "stated";
      }
    }
    if (Object.keys(filled).length) out.filled = (out.filled ?? 0) + 1;

    // 1. What it is.
    const provider = providerOf({ link: a.link, from: invite?.from_addr, text }) ?? PROVIDERS.find((p) => p.key === a.provider_key) ?? null;
    const read = testKindOf(text, provider, a.kind);
    // A background or reference check is that whatever the record said before.
    const kind: TestKind = read === "background_check" || read === "reference_check" ? read : a.test_kind && a.test_kind !== "unknown" ? a.test_kind : read;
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
      // From the provider where this is the one open assessment with it; or,
      // of several, where its mail names this application's employer.
      const withProvider = provider ? open.filter((o: any) => (o.provider_key ?? null) === provider.key).length : 0;
      const names = String(job?.company ?? "").toLowerCase().replace(/\b(?:inc|llc|ltd|corp|corporation|company|group|the)\b/g, " ").split(/[^a-z0-9]+/).filter((w: string) => w.length >= 4);
      const namesIt = (m: any) => names.length > 0 && names.every((w: string) => `${m.subject ?? ""} ${m.body ?? ""}`.toLowerCase().includes(w));
      const fromProvider = provider && withProvider >= 1 ? providerMail.filter((m: any) => provider.hosts.some((h) => String(m.from_addr ?? "").toLowerCase().includes(h)) && later(m) && (withProvider === 1 || namesIt(m))) : [];
      const first = [...inThread, ...fromProvider].sort((x, y) => Date.parse(x.received_at) - Date.parse(y.received_at))[0];
      if (first) done = { by: fromProvider.includes(first) ? "provider_email" : "employer_email", at: new Date(Math.min(Date.parse(first.received_at), now.getTime())).toISOString() };
    }
    // Or later mail about the same application, itself about an assessment, that says it was done.
    if (!done && fillMail.length) {
      const { doneInMail } = await import("@/lib/assessfill.server");
      const said = doneInMail(a, invite, fillMail, { zone, now, own: String(profile?.email ?? "") });
      if (said) done = said;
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
      ...filled,
    };
    if (!a.provider && provider) patch["provider"] = provider.name;

    // The paused note (owner, 5 Dec 2026): once ApplyNow will not complete it, whether decided from the invitation
    // (no AI, a test of the person) or by the lane after it opened and read it (brief.lane_handoff), the member is told
    // once, at once, with the link, the deadline and how to prepare. Kept in the brief across passes.
    const prevBrief = a.brief && typeof a.brief === "object" ? (a.brief as Record<string, any>) : {};
    const laneHandoff = prevBrief["lane_handoff"] ?? null;
    let pausedTold: string | null = prevBrief["paused_told_at"] ?? null;
    let toldNow = false;
    const closing = deadlines && (page === "expired" || job?.status === "rejected");
    const why = pausedReason(decision.reason, laneHandoff);
    if (!done && !closing && pausedOk && why && !pausedTold) {
      const note = pausedNote({ what: brief.what, reason: why, company: job?.company ?? null, title: job?.title ?? null, provider: provider?.name ?? null, due_text: a.due_text ?? null, time_limit: brief.time_limit ?? null, link: a.link ?? null, steps: brief.steps ?? [] });
      const sent = await send(note.subject, note.body);
      if (sent.ok) {
        pausedTold = now.toISOString();
        toldNow = true;
        out.paused = (out.paused ?? 0) + 1;
      }
    }
    patch["brief"] = { ...brief, ...(laneHandoff ? { lane_handoff: laneHandoff } : {}), ...(pausedTold ? { paused_told_at: pausedTold } : {}) };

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
    } else if (deadlines && (page === "expired" || job?.status === "rejected")) {
      // Not done, and no longer open: its page says it expired, or the
      // application was turned down. Nothing more is asked of the person.
      Object.assign(patch, { status: "expired", closed_reason: page === "expired" ? "page_expired" : "rejected" });
      out.closed = (out.closed ?? 0) + 1;
    } else if (toldNow) {
      // The paused note went in this pass: no second message about the same assessment today.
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
    } else if (newReminders && finalReminderWanted({ ...a, executor: decision.executor }, now)) {
      // The last three hours.
      const sent = await send(
        `ApplyNow: an assessment is due within three hours${provider ? ` (${provider.name})` : ""}`,
        [`An assessment is due ${a.due_text ? `(${a.due_text})` : "within three hours"}: ${brief.what}.`, brief.time_limit ? `It takes ${brief.time_limit}.` : null, a.link ? `Open it here: ${a.link}` : "The link is in the invitation email.", "Nothing has been done for you. This is the last reminder."].filter(Boolean).join("\n\n"),
      );
      if (sent.ok) {
        patch["final_reminded_at"] = now.toISOString();
        out.reminded++;
      }
    } else if (newReminders) {
      // No deadline stated: a note that it is still open, twice at most.
      const which = notesLeft > 0 ? nudgeWanted({ ...a, executor: decision.executor }, now) : 0;
      if (which) {
        notesLeft--;
        const days = Math.round((now.getTime() - Date.parse(a.invited_at)) / 86_400_000);
        const sent = await send(
          `ApplyNow: an assessment is still open, invited ${days} days ago${provider ? ` (${provider.name})` : ""}`,
          [`You were invited ${days} days ago to ${brief.what}${job?.company ? ` for ${job.company}` : ""}. The invitation gives no deadline; employers usually close these within a week or two.`, brief.time_limit ? `It takes ${brief.time_limit}.` : null, brief.why_yours ? `It is yours to take: ${brief.why_yours}.` : null, a.link ? `Open it here: ${a.link}` : "The link is in the invitation email.", which === 1 ? "One more note comes in three days if it is still open. If you have done it, mark it done in the panel." : "This is the last note about it. If you have done it, mark it done in the panel."].filter(Boolean).join("\n\n"),
        );
        if (sent.ok) {
          Object.assign(patch, { nudges: which, nudged_at: now.toISOString() });
          out.reminded++;
        }
      }
    }

    let { error: notKept } = await supabase.from("assessments").update(patch).eq("id", a.id);
    // A kind the database does not know yet (before 20261130222000) is kept as unknown, the person's.
    if (notKept && /assessments_test_kind_check/.test(String(notKept.message ?? ""))) {
      ({ error: notKept } = await supabase.from("assessments").update({ ...patch, test_kind: "unknown" }).eq("id", a.id));
    }
    // A refusal by the database (its checks on who may do it) leaves the
    // record as it was and the person as the one to do it.
    if (notKept) await supabase.from("assessments").update({ executor: "person", executor_reason: "refused_by_database", updated_at: now.toISOString() }).eq("id", a.id);
  }
  // Applications waiting on an assessment the person says they did: resumed on this program's own evidence only.
  out.resumed += await resumeReported(supabase, now, deps).catch(() => 0);
  return out;
}

/**
 * What the person says of one of their own assessments, from the panel:
 * done (they completed it themselves), or not needed (set aside). Done puts
 * the application that was waiting on it back in the queue, under the same
 * guard as any other completion: never one pressed or held. Their own row
 * only; nothing is sent anywhere.
 */
export async function markAssessment(supabase: any, id: string, what: "done" | "not_needed", now = new Date()): Promise<{ ok: boolean; said: string; resumed?: boolean }> {
  const { data: a, error } = await supabase.from("assessments").select("id, job_id, status").eq("id", id).maybeSingle();
  if (error || !a) return { ok: false, said: "Not one of your assessments." };
  if (a.status === "completed") return { ok: false, said: "It is already marked done; nothing was changed." };
  const at = now.toISOString();
  if (what === "not_needed") {
    let r = await supabase.from("assessments").update({ status: "expired", closed_reason: "not_needed", updated_at: at }).eq("id", id).in("status", ["invited", "reminded"]).select("id");
    // Before the reason has a column (20261130222000) it is still set aside.
    if (r.error) r = await supabase.from("assessments").update({ status: "expired", updated_at: at }).eq("id", id).in("status", ["invited", "reminded"]).select("id");
    return r.error || !r.data?.length ? { ok: false, said: "It is not open any more; nothing was changed." } : { ok: true, said: "Set aside. You will not be reminded about it." };
  }
  let r = await supabase.from("assessments").update({ status: "completed", completed_at: at, completed_by: "person", updated_at: at }).eq("id", id).in("status", ["invited", "reminded", "expired"]).select("id");
  // Before "person" is a way of being done (20261130222000) it is still done.
  if (r.error) r = await supabase.from("assessments").update({ status: "completed", completed_at: at, updated_at: at }).eq("id", id).in("status", ["invited", "reminded", "expired"]).select("id");
  if (r.error || !r.data?.length) return { ok: false, said: "That could not be saved." };
  // The person's word marks the person's step done, and nothing else (asr/life, deep scan of
  // 0949b97): it never puts an application back in the queue by itself. The application that
  // waited on the assessment is resumed by resumeReported below, on the server, once the
  // provider's page or the employer's mail shows it complete: this program's own evidence. Until
  // then it waits; the person can still send it back themselves from the application ("try again"),
  // which is their decision about the application, not a report about the test.
  let waiting = false;
  if (a.job_id) {
    const { data: job } = await supabase.from("jobs").select("id, status, help_reason, submitted_at, send_hold").eq("id", a.job_id).maybeSingle();
    waiting = resumable(job);
  }
  return {
    ok: true,
    said: waiting
      ? "Marked done. The application that was waiting on it goes back in the queue once the employer's page or their mail shows the assessment complete."
      : "Marked done. You will not be reminded about it.",
    resumed: false,
  };
}

/** How long after the person's word the engine keeps looking for the employer's. */
const REPORTED_FOR_DAYS = 45;

/**
 * Applications waiting on an assessment the person says they did: resumed here, and only here,
 * when this program's own evidence shows the assessment complete: the provider's own page says
 * so, or mail in the invitation's own conversation, received after the invitation, says so.
 * Never on the person's word alone, never one whose Submit was pressed or that is held
 * (resumable), and the Submit guards stay in front of whatever follows. Run by the scheduled
 * agent with the server's client; a person's own session cannot do it (the database refuses a
 * member's write of resumed_at and of who completed it: migration 20261211110000).
 * Returns how many were resumed.
 */
export async function resumeReported(supabase: any, now = new Date(), deps: Deps = {}): Promise<number> {
  const since = new Date(now.getTime() - REPORTED_FOR_DAYS * 86_400_000).toISOString();
  const { data: rows, error } = await supabase
    .from("assessments")
    .select("id, job_id, message_id, link, invited_at, completed_at, completed_by, resumed_at, status")
    .eq("status", "completed")
    .eq("completed_by", "person")
    .is("resumed_at", null)
    .gte("completed_at", since)
    .limit(20);
  if (error || !rows?.length) return 0;
  const readPage = deps.readPage ?? (async (link: string) => (await import("@/lib/assesspage.server")).readCandidatePage(link));
  const { assessmentDone } = await import("@/lib/assessment");
  let resumed = 0;
  for (const a of rows as any[]) {
    if (!a.job_id) continue;
    const { data: job } = await supabase.from("jobs").select("id, status, help_reason, submitted_at, send_hold").eq("id", a.job_id).maybeSingle();
    if (!resumable(job)) continue;
    let by: "provider_page" | "employer_email" | null = null;
    if (a.link) {
      const { mayRead } = await import("@/lib/assesspage.server");
      if (mayRead(a.link)) {
        const r = await readPage(a.link).catch(() => ({ ok: false as const, why: "failed" }));
        if (r.ok && pageStatus(r.text) === "completed") by = "provider_page";
      }
    }
    if (!by && a.message_id && !String(a.message_id).startsWith("portal:")) {
      const { data: invite } = await supabase.from("emails").select("message_id, thread_id, received_at").eq("message_id", a.message_id).maybeSingle();
      if (invite?.thread_id) {
        const from = Date.parse(a.invited_at ?? invite.received_at ?? "") || 0;
        const { data: thread } = await supabase.from("emails").select("message_id, thread_id, direction, subject, body, received_at").eq("thread_id", invite.thread_id).eq("direction", "in").limit(50);
        const said = (thread ?? []).some((m: any) => m.message_id !== a.message_id && Date.parse(m.received_at ?? "") > from && assessmentDone(m.subject, m.body));
        if (said) by = "employer_email";
      }
    }
    if (!by) continue;
    const { data: moved, error: notMoved } = await supabase
      .from("jobs")
      .update({ status: "queued", help_reason: null, attempts: 0 })
      .eq("id", a.job_id)
      .eq("status", "needs_help")
      .eq("help_reason", "assessment")
      .is("submitted_at", null)
      .is("send_hold", null)
      .select("id");
    if (notMoved || !moved?.length) continue;
    await supabase.from("assessments").update({ resumed_at: now.toISOString(), completed_by: by, updated_at: now.toISOString() }).eq("id", a.id);
    resumed++;
  }
  return resumed;
}
