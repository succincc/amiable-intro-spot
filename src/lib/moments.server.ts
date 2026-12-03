/* eslint-disable @typescript-eslint/no-explicit-any */
// ============================================================================
// moments.server.ts — telling the owner, and only when it matters.
//
// Called once an hour, after the mailbox has been read and filed:
//
//   tellOwner    looks at mail filed in the last day and a half that the
//                owner has not been told about. An interview with a settled
//                time is marked booked on the owner's calendar of windows,
//                the other times held for that employer are let go, and the
//                owner is sent the brief with a calendar file. A link to
//                pick a time, an assessment and an offer are each sent on,
//                once. A rejection frees whatever was held and says nothing.
//
//   healthCheck  asks whether the system is still doing its job, and emails
//                the owner when the answer changes.
//
// Everything is sent to the connected mailbox's own address and nowhere
// else. What comes back to the caller is counts: the caller's log is public.
// The reading rules are moments.ts, each with a test.
// ============================================================================

import { afterBooking, afterRejection, healthProblems, icsFor, momentOf, noticeFor } from "@/lib/moments";

const HOUR = 60 * 60_000;
/** No more than this many emails to the owner in one pass. */
const MOST = 6;

export async function tellOwner(supabase: any, now = new Date()): Promise<{ told: number; booked: number; released: number; looked: number }> {
  const out = { told: 0, booked: 0, released: 0, looked: 0 };
  const { data: profile } = await supabase.from("profile").select("*").eq("id", 1).maybeSingle();
  if (!profile) return out;
  // The person's own zone where their scheduling preferences name one (schedprefs.server.ts); Eastern as before otherwise.
  const { personZone } = await import("@/lib/schedprefs.server");
  const zone = await personZone(supabase, profile);
  const own = String(profile.email ?? "").trim().toLowerCase();
  const speak = profile.notify_moments !== false;

  const { data: rows, error } = await supabase
    .from("emails")
    .select("message_id, thread_id, from_addr, to_addr, subject, body, category, job_id, received_at")
    .eq("direction", "in")
    .is("notified_at", null)
    .in("category", ["interview", "offer", "action_needed", "rejection"])
    .gte("received_at", new Date(now.getTime() - 36 * HOUR).toISOString())
    .order("received_at", { ascending: true })
    .limit(40);
  // The column is newer than the panel on a database not yet migrated.
  if (error || !rows?.length) return out;

  const { kindOf, cleanSlots, cleanHolds, offerable } = await import("@/lib/availability");
  const { sendToSelf, sendWithAttachment, ownAddress } = await import("@/lib/gmail.server");
  let to: string | null | undefined;

  for (const e of rows) {
    out.looked++;
    const done = (moment: string | null) =>
      supabase.from("emails").update({ notified_at: new Date().toISOString(), moment }).eq("message_id", e.message_id);

    // What this system sent the owner is not news to the owner.
    const sender = String(e.from_addr ?? "").toLowerCase();
    if ((own && sender.includes(own)) || /^\s*(?:applypilot|applynow):/i.test(String(e.subject ?? ""))) {
      await done(null);
      continue;
    }
    const moment = momentOf(e, zone, now);
    if (!moment) {
      await done(null);
      continue;
    }

    // Every assessment is kept on its own record, told or not this hour:
    // from invitation to done (assessmentsMoveOn). Once per message.
    if (moment.kind === "assessment") await recordAssessment(supabase, e, moment, now);

    // Everything this employer's holds may be filed under: the job, this
    // message, and the rest of its conversation.
    const refs: string[] = [e.job_id, e.message_id].filter(Boolean).map(String);
    if (e.thread_id) {
      const { data: thread } = await supabase.from("emails").select("message_id").eq("thread_id", e.thread_id).limit(30);
      for (const t of thread ?? []) if (t.message_id && !refs.includes(t.message_id)) refs.push(t.message_id);
    }

    if (moment.kind === "rejection") {
      const { data: fresh } = await supabase.from("profile").select("interview_holds").eq("id", 1).maybeSingle();
      const freed = afterRejection(fresh?.interview_holds, refs, now);
      if (freed.released) {
        await supabase.from("profile").update({ interview_holds: freed.holds }).eq("id", 1);
        out.released += freed.released;
      }
      await done("rejection");
      continue;
    }

    // The rest are emails to the owner, a few at a time. What is not sent
    // this hour is left unmarked and sent the next.
    if (speak && out.told >= MOST) continue;

    const { data: job } = e.job_id
      ? await supabase.from("jobs").select("id, title, company, location, url, apply_url, description:full_description, salary_text, applied_at").eq("id", e.job_id).maybeSingle()
      : { data: null };
    const text = `${e.subject ?? ""}\n${e.body ?? ""}`;
    const kind = kindOf(text);

    let clash = null;
    if (moment.kind === "interview_time") {
      const { data: fresh } = await supabase.from("profile").select("interview_holds").eq("id", 1).maybeSingle();
      const booked = afterBooking(fresh?.interview_holds, refs, moment.when, kind, now);
      clash = booked.clash;
      const { error: held } = await supabase.from("profile").update({ interview_holds: booked.holds }).eq("id", 1);
      if (!held) out.booked++;
    }

    let openTimes: string | null = null;
    if (moment.kind === "pick_a_time") {
      try {
        const { sayTimes } = await import("@/lib/calendar.server");
        const { data: fresh } = await supabase.from("profile").select("interview_holds, availability_slots").eq("id", 1).maybeSingle();
        const open = offerable(cleanSlots(fresh?.availability_slots), [], cleanHolds(fresh?.interview_holds, now), { now, zone, kind });
        openTimes = open.length ? sayTimes(open.map((o) => o.start), zone) : null;
      } catch {
        openTimes = null;
      }
    }

    if (!speak) {
      await done(moment.kind);
      continue;
    }

    // Written questions are drafted only where the invitation itself says
    // AI tools may be used, and only from the owner's own resume. They go to
    // the owner to check and send; nothing is submitted to anyone.
    let drafts: Array<{ question: string; answer: string }> | null = null;
    // A questionnaire of facts is a form like the application was: it is
    // handed to the applier, which fills it from the profile and saved
    // answers and stops at anything nothing on file answers.
    let queued = false;
    // Who does it is the assessment agent's rule (assessagent.ts): the form
    // engine only for a factual questionnaire that nothing in writing keeps to
    // the person, and never one on a testing provider's site, however the
    // invitation words it.
    let formEngine = false;
    if (moment.kind === "assessment") {
      const { executorFor, providerOf, testKindOf, aiPermission } = await import("@/lib/assessagent");
      const { delegationPolicy } = await import("@/lib/assessment");
      const provider = providerOf({ link: moment.link, from: e.from_addr, text });
      const kind = testKindOf(text, provider, moment.type);
      formEngine = executorFor({ test_kind: kind, link: moment.link, ai: aiPermission(text).stance, delegation: delegationPolicy(text).stance }).executor === "form_engine";
      // The notice says what it is: a test on a provider's site is not "a form of facts".
      if (moment.type === "screening_questionnaire" && kind !== "screening_questionnaire") {
        moment.type = kind === "video_interview" ? "recorded_interview" : kind === "personality" ? "personality" : kind === "written_questions" ? "written_questions" : "skills_exam";
      }
    }
    if (moment.kind === "assessment" && formEngine && moment.type === "screening_questionnaire" && moment.link) {
      const { error: notQueued } = await supabase.from("jobs").upsert(
        {
          url: moment.link,
          apply_url: moment.link,
          title: `Follow-up questionnaire: ${job?.title ?? String(e.subject ?? "from an employer")}`.slice(0, 200),
          company: job?.company ?? String(e.from_addr ?? "").split("@")[1]?.split(".")[0] ?? "an employer",
          description: String(e.body ?? "").slice(0, 4000),
          source: "questionnaire",
          remote: true,
          posted_at: new Date().toISOString(),
          score: 10,
          status: "queued",
        },
        { onConflict: "url", ignoreDuplicates: true },
      );
      queued = !notQueued;
    }
    // cert/assess, "Never show me assessments" (profile.assess_never_show): an invitation to a test the member takes
    // personally is set aside on its record (reopenable from Applications, "Set aside") and never told; a factual form
    // queued above for the form engine is not told either. Anything else is told as before.
    if (moment.kind === "assessment" && profile.assess_never_show === true) {
      const { personalKindsFor, SET_ASIDE_WHY } = await import("@/lib/assesspolicy");
      const { data: aside } = await supabase
        .from("assessments")
        .update({ status: "expired", closed_reason: "not_needed", executor: "person", executor_reason: SET_ASIDE_WHY, updated_at: new Date().toISOString() })
        .eq("message_id", e.message_id)
        .in("status", ["invited", "reminded"])
        .is("submission", null)
        .in("test_kind", personalKindsFor(profile))
        .select("id");
      if (aside?.length || queued) {
        await done(moment.kind);
        continue;
      }
    }
    const mayDraft =
      moment.kind === "assessment" && Boolean(moment.questions?.length) &&
      (moment.ai?.stance === "permitted" || (moment.type === "written_questions" && moment.ai?.stance !== "prohibited"));
    // The shared key only while this person's autopilot is on (allowance.ts).
    const { keyFor } = await import("@/lib/allowance");
    const draftKey = keyFor(profile, "", process.env["GEMINI_API_KEY"] ?? "");
    if (moment.kind === "assessment" && mayDraft && moment.questions?.length && draftKey) {
      try {
        const { callGemini } = await import("@/lib/gemini.server");
        const { fenced, FENCE_RULE } = await import("@/lib/untrusted");
        // GENESIS (GEN-PANEL, airouter.ts): a guarded question (work
        // authorization, sponsorship, prior employment, self-identification,
        // ...) is never put to a model; it is listed for the person to answer.
        const { guardOf } = await import("@/lib/airouter");
        const company = String(job?.company ?? "");
        const keep: string[] = moment.questions.filter((q: string) => !guardOf(q, company));
        const theirs: string[] = moment.questions.filter((q: string) => guardOf(q, company));
        const raw = !keep.length ? "[]" : await callGemini({
          workload: "answer",
          questions: keep,
          ...(company ? { company } : {}),
          apiKey: draftKey,
          temperature: 0.3,
          maxTokens: 1400,
          // Inside the mailbox reading: never held past 25 s, nor waiting out
          // a quota (gemini.server.ts). Undrafted, the notice still goes.
          deadline: Date.now() + 25_000,
          prompt:
            `An employer has asked a candidate written questions as part of an application. ` +
            `Draft an answer to each, in the first person, 60 to 120 words, plain and specific. Use ONLY what the resume below shows: ` +
            `never invent an employer, a title, a date, a number, a degree or a skill. Where the resume shows nothing for a question, ` +
            `write exactly "[yours to write: the resume shows nothing for this]".\n\n` +
            `${FENCE_RULE}\n\n` +
            `Answer as JSON: [{"question": "...", "answer": "..."}].\n\n` +
            `ROLE: ${job?.title ?? "not known"} at ${job?.company ?? "the employer"}\n\n` +
            `QUESTIONS:\n${fenced("QUESTIONS", keep.map((q, i) => `${i + 1}. ${q}`).join("\n"), 4000)}\n\n` +
            `RESUME:\n${String(profile.resume_text ?? "").slice(0, 6000)}`,
        });
        const parsed = JSON.parse(raw.replace(/^[^\[]*/, "").replace(/[^\]]*$/, ""));
        if (Array.isArray(parsed)) {
          drafts = parsed
            .filter((d: any) => typeof d?.question === "string" && typeof d?.answer === "string")
            .slice(0, 5)
            .map((d: any) => ({ question: d.question.slice(0, 300), answer: d.answer.slice(0, 1200) }));
        }
        if (theirs.length) {
          drafts = [
            ...(drafts ?? []),
            ...theirs.slice(0, 5).map((q) => ({ question: q.slice(0, 300), answer: "[yours to answer: this question is about a protected matter, and no model drafts it]" })),
          ];
        }
      } catch {
        drafts = null;
      }
    }

    const note = noticeFor({ moment, job, from: e.from_addr, subject: e.subject, body: e.body, zone, resume: profile.resume_text, kind, clash, openTimes, drafts, queued });
    let sent: { ok: boolean; error?: string };
    if (note.event) {
      if (to === undefined) to = await ownAddress(supabase);
      sent = to
        ? await sendWithAttachment(supabase, {
            to,
            subject: note.subject,
            body: note.body,
            attachment: {
              filename: "interview.ics",
              mime: "text/calendar; charset=UTF-8; method=PUBLISH",
              base64: Buffer.from(icsFor({ uid: `${e.message_id}@applypilot`, ...note.event, now }), "utf8").toString("base64"),
            },
          })
        : { ok: false, error: "Gmail is not connected" };
    } else {
      sent = await sendToSelf(supabase, note.subject, note.body);
    }
    // Not sent is not told: it is tried again next hour, for as long as the
    // message is recent.
    if (!sent.ok) continue;
    out.told++;
    await done(moment.kind);
  }
  return out;
}

/** One assessment invitation kept on its own record; once per message, never overwritten. */
async function recordAssessment(supabase: any, e: any, moment: any, now: Date) {
  try {
    const { dueAt, practiceFor, delegationPolicy } = await import("@/lib/assessment");
    // The older reader's words first; then the ways invitations put it that it does not hear (deadline.ts).
    const { deadlineOf } = await import("@/lib/deadline");
    const said = moment.due ? null : deadlineOf(`${e.subject ?? ""}\n${e.body ?? ""}`, new Date(e.received_at ?? now));
    if (said) moment.due = said.text;
    const due = dueAt(moment.due, new Date(e.received_at ?? now)) ?? said?.at ?? null;
    const row: Record<string, unknown> = {
      job_id: e.job_id ?? null,
      message_id: e.message_id,
      provider: moment.provider?.name ?? null,
      kind: moment.type ?? "unknown",
      ai_stance: moment.ai?.stance ?? "not stated",
      link: moment.link ?? null,
      due_text: moment.due ?? null,
      due_at: due ? due.toISOString() : null,
      practice: practiceFor(moment.type ?? "unknown", moment.provider?.name),
      ready: moment.provider?.ready ?? [],
      invited_at: e.received_at ?? now.toISOString(),
      // Leave to hand it over, apart from leave to use AI (ai_stance).
      delegation: delegationPolicy(`${e.subject ?? ""}\n${e.body ?? ""}`).stance,
    };
    const opts = { onConflict: "user_id,message_id", ignoreDuplicates: true };
    const { error } = await supabase.from("assessments").upsert(row, opts);
    // Before the delegation column's migration is applied, the record still goes in.
    if (error && /delegation/.test(String(error.message ?? ""))) {
      delete row["delegation"];
      await supabase.from("assessments").upsert(row, opts);
    }
  } catch {
    /* the record is a help, never a reason to stop the notice */
  }
}

/**
 * Assessment invitations of the last 30 days that have no record yet: the
 * ones told before records were kept, or whose record did not go in. The
 * notice step marks each email's moment, so they are found exactly.
 */
async function recordMissedAssessments(supabase: any, now: Date) {
  const { data: mail } = await supabase
    .from("emails")
    .select("message_id, subject, body, category, job_id, received_at")
    .eq("direction", "in")
    .eq("moment", "assessment")
    .gte("received_at", new Date(now.getTime() - 30 * 24 * HOUR).toISOString())
    .limit(50);
  let n = 0;
  for (const e of mail ?? []) {
    const moment = momentOf(
      { ...e, category: e.category ?? "action_needed" },
      "America/New_York",
      now,
    );
    if (moment?.kind !== "assessment") continue;
    await recordAssessment(supabase, e, moment, now);
    // A record kept before its provider was known to this reader gets the
    // provider and how to be ready for it, and nothing else of it changes.
    if (moment.provider?.name) {
      await supabase
        .from("assessments")
        .update({ provider: moment.provider.name, ready: moment.provider.ready ?? [] })
        .eq("message_id", e.message_id)
        .is("provider", null);
    }
    n++;
  }
  return n;
}

/**
 * Each open assessment moved on: completed when a later message from that
 * application says so, reminded once when it is due within a day (where the
 * person has notices on), expired once its time has passed. Counts only.
 */
/**
 * When an assessment was completed, by the first message about its posting,
 * after the invitation, that says so: that message's time, never later than
 * now. Null when none says so.
 */
export function completionOf(
  a: { job_id?: string | null; invited_at?: string | null },
  mail: Array<{ job_id?: string | null; subject?: string | null; body?: string | null; received_at?: string | null }>,
  isDone: (subject: string | null | undefined, body: string | null | undefined) => boolean,
  now: Date,
): Date | null {
  const from = Date.parse(a.invited_at ?? "");
  const times = mail
    .filter((m) => a.job_id && m.job_id === a.job_id && Date.parse(m.received_at ?? "") >= from && isDone(m.subject, m.body))
    .map((m) => Date.parse(m.received_at ?? ""))
    .filter(Number.isFinite)
    .sort((x, y) => x - y);
  return times.length ? new Date(Math.min(times[0]!, now.getTime())) : null;
}

export async function assessmentsMoveOn(
  supabase: any,
  now = new Date(),
): Promise<{ completed: number; reminded: number; expired: number }> {
  const out = { completed: 0, reminded: 0, expired: 0 };
  await recordMissedAssessments(supabase, now).catch(() => 0);
  const { data: open, error } = await supabase
    .from("assessments")
    .select("id, job_id, provider, kind, link, due_text, due_at, status, reminded_at, invited_at")
    // Expired ones too, for their completion only: a completion that came
    // in before the deadline, read after it, was done on time.
    .in("status", ["invited", "reminded", "expired"])
    .limit(200);
  // No table yet (not migrated) or nothing open.
  if (error || !open?.length) return out;
  const { assessmentDone, reminderWanted } = await import("@/lib/assessment");
  const jobIds = [...new Set(open.map((a: any) => a.job_id).filter(Boolean))];
  const { data: mail } = jobIds.length
    ? await supabase
        .from("emails")
        .select("job_id, subject, body, received_at")
        .in("job_id", jobIds)
        .eq("direction", "in")
        .gte("received_at", new Date(now.getTime() - 30 * 24 * HOUR).toISOString())
        .limit(500)
    : { data: [] };
  const { data: profile } = await supabase
    .from("profile")
    .select("notify_moments")
    .eq("id", 1)
    .maybeSingle();
  const speak = profile?.notify_moments !== false;
  const { sendToSelf } = await import("@/lib/gmail.server");
  for (const a of open) {
    const done = completionOf(a, mail ?? [], assessmentDone, now);
    if (done) {
      await supabase
        .from("assessments")
        .update({
          status: "completed",
          // When the employer said it was done, not when this looked: the
          // record answers "was it done by its due date?".
          completed_at: done.toISOString(),
          updated_at: now.toISOString(),
        })
        .eq("id", a.id);
      out.completed++;
      continue;
    }
    if (a.status === "expired") continue;
    if (a.due_at && Date.parse(a.due_at) < now.getTime()) {
      await supabase
        .from("assessments")
        .update({ status: "expired", updated_at: now.toISOString() })
        .eq("id", a.id);
      out.expired++;
      continue;
    }
    if (speak && reminderWanted(a, now)) {
      const sent = await sendToSelf(
        supabase,
        `ApplyNow: an assessment is due within a day${a.provider ? ` (${a.provider})` : ""}`,
        [
          `An assessment you were invited to is due ${a.due_text ? `(${a.due_text})` : "within a day"}.`,
          a.link ? `Open it here: ${a.link}` : "The link is in the invitation email.",
          "Nothing has been done for you. This is the only reminder.",
        ].join("\n\n"),
      ).catch(() => ({ ok: false }));
      if (sent.ok) {
        await supabase
          .from("assessments")
          .update({
            status: "reminded",
            reminded_at: now.toISOString(),
            updated_at: now.toISOString(),
          })
          .eq("id", a.id);
        out.reminded++;
      }
    }
  }
  return out;
}

/**
 * Is the system still doing its job? The answer is kept on the profile for
 * the dashboard, and emailed when it changes: once when something breaks,
 * once a day while it stays broken, once when it is right again.
 */
export async function healthCheck(supabase: any, now = new Date()): Promise<{ problems: number; emailed: boolean }> {
  const since = new Date(now.getTime() - 72 * HOUR).toISOString();
  const [profile, token, sync, agent, run, sent, ready, byHand, found] = await Promise.all([
    supabase.from("profile").select("autopilot, health_state, health_notified_at").eq("id", 1).maybeSingle(),
    supabase.from("google_tokens").select("refresh_token, last_error").limit(1).maybeSingle(),
    supabase.from("email_sync").select("last_run_at, last_error").eq("id", 1).maybeSingle(),
    supabase.from("agent").select("last_seen").eq("id", 1).maybeSingle(),
    supabase.from("runs").select("started_at").eq("kind", "apply").order("started_at", { ascending: false }).limit(1).maybeSingle(),
    supabase.from("jobs").select("id", { count: "exact", head: true }).gte("applied_at", since),
    supabase.from("jobs").select("id", { count: "exact", head: true }).eq("status", "queued"),
    // Not the engine's sends (jobs.apply_mode, journey.ts): an application the
    // person made themselves, or one found already with the employer, must
    // not hide that the engine itself has sent nothing.
    supabase.from("jobs").select("id", { count: "exact", head: true }).gte("applied_at", since).eq("apply_mode", "by_hand"),
    supabase.from("jobs").select("id", { count: "exact", head: true }).gte("applied_at", since).eq("apply_mode", "found_applied"),
  ]);
  // Without the columns this is kept in, there is nothing to compare with.
  if (profile.error || !profile.data) return { problems: 0, emailed: false };

  const seen = [agent.data?.last_seen, run.data?.started_at].filter(Boolean).sort().pop() ?? null;
  const problems = healthProblems({
    now,
    autopilot: profile.data.autopilot === true,
    agentLastSeen: seen,
    mailLastRun: sync.data?.last_run_at ?? null,
    mailError: sync.data?.last_error ?? null,
    gmailConnected: Boolean(token.data?.refresh_token),
    gmailError: token.data?.last_error ?? null,
    sent72h: Math.max(0, (sent.count ?? 0) - (byHand.count ?? 0) - (found.count ?? 0)),
    ready: ready.count ?? 0,
  });

  const state = problems.length ? problems.join("\n") : null;
  const was: string | null = profile.data.health_state ?? null;
  const last = profile.data.health_notified_at ? new Date(profile.data.health_notified_at).getTime() : 0;
  const due = state ? state !== was || now.getTime() - last > 24 * HOUR : Boolean(was);

  let emailed = false;
  if (due) {
    const { sendToSelf } = await import("@/lib/gmail.server");
    const r = state
      ? await sendToSelf(supabase, `ApplyNow: needs a look (${problems.length})`, `${problems.map((p) => `- ${p}`).join("\n")}\n\nEverything else is running. This is sent when something changes, and once a day while it stays this way.`)
      : await sendToSelf(supabase, "ApplyNow: running normally again", "What was wrong has cleared. Nothing is needed from you.");
    emailed = r.ok;
  }
  if (state !== was || emailed) {
    await supabase.from("profile").update({ health_state: state, ...(emailed ? { health_notified_at: now.toISOString() } : {}) }).eq("id", 1);
  }
  return { problems: problems.length, emailed };
}
