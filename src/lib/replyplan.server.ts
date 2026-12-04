/* eslint-disable @typescript-eslint/no-explicit-any */
// ============================================================================
// replyplan.server.ts — whether one employer message gets an automatic reply,
// and if so, the reply: replykind.ts read against the person's own record.
//
// An automatic reply is written only when every one of these holds; the
// first that does not is the reason recorded (emails.reply_plan.why), and the
// message is left to the person as a draft:
//   - the message is one of the six kinds (replykind.ts replyIntent);
//   - the person's switch for that kind is on, and their autopilot and their
//     auto-reply are on;
//   - it is about an application of theirs that is still open;
//   - no more than AUTO_PER_DAY automatic replies in the last day, no more
//     than AUTO_PER_THREAD in the conversation, and never a second offer of
//     times in one conversation;
//   - for facts: every fact asked is one the person said or confirmed
//     (review.ts factClass "verified"), and its answer does not count
//     against them;
//   - for times: the calendar's free/busy can be read, the person has stated
//     their availability (marked windows, or a from-and-to in words), and the
//     times are inside it, free, and not held for another employer; the
//     times are held for this one before the reply is written.
// What the reply rested on (facts and their standing, times) is recorded with
// it, so the sender and the reporter can check it. Nothing here sends.
// ============================================================================

import {
  composeReply,
  draftMark,
  factSentence,
  readSwitches,
  replyIntent,
  wall,
  windowSlots,
  statedWindow,
  type Composed,
  type ReplyKind,
  type Switches,
} from "@/lib/replykind";

export const AUTO_PER_DAY = 10;
export const AUTO_PER_THREAD = 3;
/** No time sooner than this is confirmed or offered. */
const NOTICE_HOURS = 18;

export type Plan = {
  kind: ReplyKind | null;
  auto: boolean;
  why: string;
  draft: string | null;
  mode?: "propose" | "confirm";
  times?: string[];
  minutes?: number;
  facts?: Array<{ field: string; cls: string }>;
  attachResume?: boolean;
  ref?: string;
};

export type PlanInput = {
  email: {
    message_id: string;
    thread_id?: string | null;
    from_addr?: string | null;
    subject?: string | null;
    body?: string | null;
    received_at?: string | null;
    category?: string | null;
    kind?: string | null;
    confidence?: string | null;
  };
  job: {
    id?: string | null;
    company?: string | null;
    title?: string | null;
    status?: string | null;
  } | null;
  profile: any;
  /** The person's switches, or null where they cannot be read (then nothing is automatic). */
  switches: Switches | null;
  now?: Date;
  /**
   * Written for the person to read and send, not sent by itself: the
   * switches, the day's and the conversation's limits are not asked, and the
   * plan is never automatic. Every other rule holds (times inside the
   * availability and free, facts confirmed).
   */
  forDraft?: boolean;
};

/** The person's switches: `ready` false before the migration (20261129160000); `switches` null where they could not be read. */
export async function loadSwitches(
  supabase: any,
): Promise<{ ready: boolean; switches: Switches | null }> {
  try {
    const { data, error } = await supabase
      .from("reply_switches")
      .select("*")
      .limit(1)
      .maybeSingle();
    if (error)
      return {
        ready: !/reply_switches|does not exist|schema cache/i.test(String(error.message ?? "")),
        switches: null,
      };
    return { ready: true, switches: readSwitches(data) };
  } catch {
    return { ready: false, switches: null };
  }
}

/** What is stored with a reply: the plan without its text. */
export function storedPlan(p: Plan, draft?: string | null): Record<string, unknown> {
  return {
    kind: p.kind,
    auto: p.auto,
    why: p.why.slice(0, 160),
    ...(p.mode ? { mode: p.mode } : {}),
    ...(p.times?.length ? { times: p.times } : {}),
    ...(p.minutes ? { minutes: p.minutes } : {}),
    ...(p.facts?.length ? { facts: p.facts } : {}),
    ...(p.attachResume ? { attach_resume: true } : {}),
    ...(p.ref ? { ref: p.ref } : {}),
    // So a later pass can tell a draft nobody has touched (upgradeDrafts).
    ...(draft ? { mark: draftMark(draft) } : {}),
  };
}

const no = (kind: ReplyKind | null, why: string, extra: Partial<Plan> = {}): Plan => ({
  kind,
  auto: false,
  why,
  draft: null,
  ...extra,
});

export async function planReply(supabase: any, input: PlanInput): Promise<Plan> {
  const now = input.now ?? new Date();
  const { email, job, profile } = input;
  // The person's scheduling preferences (schedprefs.ts), where they saved
  // any: they only narrow what follows, and with none nothing changes.
  const { loadSchedPrefs } = await import("@/lib/schedprefs.server");
  const prefs = await loadSchedPrefs(supabase);
  const zone = prefs?.timezone || String(profile?.timezone ?? "").trim() || "America/New_York";
  const intent = replyIntent(
    {
      category: email.category,
      mailKind: email.kind,
      confidence: email.confidence,
      subject: email.subject,
      body: email.body,
      from_addr: email.from_addr,
    },
    zone,
    now,
  );
  if (!intent.kind) return no(null, intent.why);
  const kind = intent.kind;
  const forDraft = input.forDraft === true;
  if (!forDraft) {
    if (!input.switches) return no(kind, "the reply switches could not be read");
    if (!input.switches[kind]) return no(kind, "this kind of reply is switched off");
    if (!(profile?.autopilot === true && profile?.auto_reply === true))
      return no(kind, "autopilot or auto-reply is off");
  }
  if (!job?.id) return no(kind, "not matched to an application");
  if (!["applied", "interview", "offer", "needs_help"].includes(String(job.status ?? "")))
    return no(kind, "the application is not open");
  if (
    kind === "follow_up" &&
    !["applied", "interview", "needs_help"].includes(String(job.status ?? ""))
  )
    return no(kind, "the application is past a check-in");

  // How many automatic replies have gone, or are about to.
  if (!forDraft) {
    const dayAgo = new Date(now.getTime() - 86_400_000).toISOString();
    const { count: sent, error: e1 } = await supabase
      .from("emails")
      .select("id", { count: "exact", head: true })
      .eq("reply_by", "auto")
      .eq("reply_state", "sent")
      .gte("replied_at", dayAgo);
    const { count: waiting, error: e2 } = await supabase
      .from("emails")
      .select("id", { count: "exact", head: true })
      .eq("reply_by", "auto")
      .in("reply_state", ["approved", "failed"])
      .gte("received_at", dayAgo);
    if (e1 || e2) return no(kind, "the day's automatic replies could not be counted");
    if ((sent ?? 0) + (waiting ?? 0) >= AUTO_PER_DAY)
      return no(kind, "the day's automatic replies are used up");
    if (email.thread_id) {
      const { data: thread, error } = await supabase
        .from("emails")
        .select("message_id, reply_by, reply_kind, reply_plan, reply_state")
        .eq("thread_id", email.thread_id)
        .limit(50);
      if (error) return no(kind, "the conversation could not be read");
      const autos = (thread ?? []).filter(
        (t: any) =>
          t.message_id !== email.message_id &&
          t.reply_by === "auto" &&
          t.reply_state !== "draft" &&
          t.reply_state !== "none",
      );
      if (autos.length >= AUTO_PER_THREAD)
        return no(kind, "enough automatic replies in this conversation");
      if (
        kind === "scheduling" &&
        intent.kind === "scheduling" &&
        intent.mode === "propose" &&
        autos.some((t: any) => t.reply_kind === "scheduling" && t.reply_plan?.mode === "propose")
      )
        return no(kind, "times were offered in this conversation already");
      if (autos.some((t: any) => t.reply_kind === kind && kind !== "scheduling"))
        return no(kind, "already answered this way in this conversation");
    }
  }

  const ref = String(job.id);
  let composed: Composed;
  let facts: Plan["facts"];
  let times: string[] | undefined;
  let mode: Plan["mode"];
  let minutes: number | undefined;
  let attachResume: boolean | undefined;

  if (intent.kind === "verified_facts") {
    if (intent.attachResume) {
      const { loadMemberResumeAttachment } = await import("@/lib/representative.server");
      const doc = await loadMemberResumeAttachment(supabase, ref, profile);
      if (!doc) return no(kind, "no resume is on file to attach");
      attachResume = true;
      composed = { kind: "verified_facts", answers: [], attachResume: true };
    } else {
      const { factClass } = await import("@/lib/review");
      const { data: marks, error } = await supabase
        .from("review_marks")
        .select("item, state, value")
        .limit(200);
      if (error) return no(kind, "the confirmed facts could not be read");
      // Consult verified candidate_knowledge facts (Question Zero contract) when available.
      const ckVerified: Record<string, string> = {};
      try {
        const { data: ck } = await supabase
          .from("candidate_knowledge")
          .select("summary")
          .limit(1)
          .maybeSingle();
        const entries = ck?.summary?.verified;
        if (entries && typeof entries === "object") {
          for (const [k, v] of Object.entries(entries)) {
            if (typeof v === "string" && v.trim()) ckVerified[k] = v.trim();
          }
        }
      } catch {
        /* optional table */
      }
      facts = intent.facts.map((field) => {
        const base = factClass(field, profile ?? null, marks ?? [], now).cls;
        if (base === "verified") return { field, cls: "verified" };
        if (ckVerified[field]) return { field, cls: "verified" };
        return { field, cls: base };
      });
      const unverified = facts.find((f) => f.cls !== "verified");
      if (unverified)
        return no(kind, `a fact asked is not one the person confirmed (${unverified.field})`, {
          facts,
        });
      const words = `${email.subject ?? ""}\n${email.body ?? ""}`;
      const answers: string[] = [];
      for (const f of intent.facts) {
        const val = profile?.[f] ?? ckVerified[f];
        const s = factSentence(f, val, words);
        if (!s) return no(kind, `an answer left for the person (${f})`, { facts });
        answers.push(s);
      }
      composed = { kind: "verified_facts", answers };
    }
  } else if (intent.kind === "scheduling") {
    mode = intent.mode;
    minutes = intent.minutes;
    const { cleanSlots, cleanHolds, offerable, withOffers } = await import("@/lib/availability");
    const { busyBetween } = await import("@/lib/calendar.server");
    const busy = await busyBetween(supabase, now, new Date(now.getTime() + 60 * 86_400_000));
    if (!busy) return no(kind, "the calendar's free/busy could not be read", { mode });
    const marked = cleanSlots(profile?.availability_slots);
    const stated = marked.length ? null : statedWindow(profile?.availability);
    if (!marked.length && !stated) return no(kind, "no availability stated", { mode });
    const { allows, narrowSlots, offerOptions } = await import("@/lib/schedprefs");
    const windows = narrowSlots(marked.length ? marked : windowSlots(stated!, zone, now, 21), prefs);
    if (!windows.length) return no(kind, "no availability inside the scheduling preferences", { mode });
    const { data: fresh, error } = await supabase
      .from("profile")
      .select("interview_holds")
      .limit(1)
      .maybeSingle();
    if (error) return no(kind, "the times held could not be read", { mode });
    const holds = cleanHolds(fresh?.interview_holds ?? profile?.interview_holds, now);
    const mine = new Set([ref, email.message_id].filter(Boolean));
    if (holds.some((h) => mine.has(h.ref) && h.state === "booked"))
      return no(kind, "an interview is booked with this employer already", { mode });
    const others = holds.filter((h) => !mine.has(h.ref));
    let chosen: Array<{ start: Date; end: Date; kind: any }> = [];
    if (intent.mode === "confirm") {
      const length = intent.minutes * 60_000;
      // Inside the availability (and the preferences), after the notice,
      // free, and on a day with room: schedprefs.ts allows().
      const fits = (at: Date) =>
        allows(at, intent.minutes, { windows, busy, others, prefs, now, zone, format: intent.format, noticeHours: NOTICE_HOURS }).ok;
      const pick = intent.proposed.find((p) => fits(p.at));
      if (!pick)
        return no(kind, "none of the proposed times is inside the availability and free", { mode });
      chosen = [
        {
          start: pick.at,
          end: new Date(pick.at.getTime() + length),
          kind: intent.format ?? "virtual",
        },
      ];
      composed = {
        kind: "scheduling",
        mode: "confirm",
        at: pick.at,
        zone: pick.zone,
        askFormat: intent.format === null,
      };
    } else {
      chosen = offerable(windows, busy, others, {
        now,
        zone,
        kind: intent.format,
        want: 4,
        noticeHours: NOTICE_HOURS,
        minutes: intent.minutes,
        ...offerOptions(prefs, others, zone),
      });
      if (chosen.length < 2)
        return no(kind, "fewer than two open times inside the availability", { mode });
      composed = { kind: "scheduling", mode: "propose", offers: chosen.map((c) => c.start), zone };
    }
    // Held before it is offered: a time that could be given out twice is worse than none.
    const { error: held } = await supabase
      .from("profile")
      .update({ interview_holds: withOffers(holds, ref, chosen, now) })
      .eq("id", 1);
    if (held) return no(kind, "the times could not be held", { mode });
    times = chosen.map((c) => c.start.toISOString());
  } else if (intent.kind === "interview_details") {
    composed = { kind: "interview_details", missing: intent.missing };
  } else {
    composed = { kind: intent.kind } as Composed;
  }

  const draft = composeReply(composed, job, profile ?? {});
  if (!draft) return no(kind, "the reply could not be written (no name on the profile)");
  // The same net every reply passes (classify.server.ts soundReply).
  const { soundReply } = await import("@/lib/classify.server");
  if (
    !soundReply(
      draft,
      [profile?.full_name, profile?.phone, job.company, job.title].filter(Boolean).join("\n"),
    )
  )
    return no(kind, "the reply did not pass the checks");
  return {
    kind,
    auto: !forDraft,
    why: forDraft ? "written for the person to send" : intent.why,
    draft,
    ref,
    ...(mode ? { mode } : {}),
    ...(times ? { times } : {}),
    ...(minutes ? { minutes } : {}),
    ...(facts ? { facts } : {}),
    ...(attachResume ? { attachResume } : {}),
  };
}

/**
 * Once a reply confirming a time has gone, the time is booked for that
 * employer (moments.ts afterBooking): the other times held for it let go.
 */
export async function bookConfirmed(
  supabase: any,
  row: { message_id?: string | null; reply_plan?: any },
  now = new Date(),
): Promise<boolean> {
  const plan = row?.reply_plan;
  if (
    plan?.kind !== "scheduling" ||
    plan?.mode !== "confirm" ||
    !Array.isArray(plan?.times) ||
    !plan.times[0]
  )
    return false;
  const when = new Date(String(plan.times[0]));
  if (Number.isNaN(when.getTime())) return false;
  const { afterBooking } = await import("@/lib/moments");
  const { data: fresh } = await supabase
    .from("profile")
    .select("interview_holds")
    .limit(1)
    .maybeSingle();
  const refs = [plan.ref, row.message_id].filter(Boolean).map(String);
  const held = (Array.isArray(fresh?.interview_holds) ? fresh.interview_holds : []).find(
    (h: any) => refs.includes(String(h?.ref)) && Date.parse(h?.start) === when.getTime(),
  );
  const booked = afterBooking(
    fresh?.interview_holds,
    refs,
    when,
    held?.kind ?? null,
    now,
    Number(plan.minutes) || 60,
  );
  const { error } = await supabase
    .from("profile")
    .update({ interview_holds: booked.holds })
    .eq("id", 1);
  return !error;
}

/**
 * Drafts written while a kind was switched off, that the person has not
 * touched, made automatic once it is switched on: the same plan, judged
 * again now, on the conversation as it stands. Only drafts this code wrote
 * (their mark matches), only recent ones, a few a reading.
 */
export async function upgradeDrafts(
  supabase: any,
  opts: { most?: number; now?: Date } = {},
): Promise<{ looked: number; upgraded: number }> {
  const now = opts.now ?? new Date();
  const out = { looked: 0, upgraded: 0 };
  const { ready, switches } = await loadSwitches(supabase);
  if (!ready || !switches || !Object.values(switches).some(Boolean)) return out;
  const { data: profile } = await supabase.from("profile").select("*").limit(1).maybeSingle();
  if (!(profile?.autopilot === true && profile?.auto_reply === true)) return out;
  const on = Object.entries(switches)
    .filter(([, v]) => v)
    .map(([k]) => k);
  const { data: rows, error } = await supabase
    .from("emails")
    .select(
      "id, message_id, thread_id, from_addr, subject, body, received_at, category, kind, confidence, job_id, reply_draft, reply_plan, reply_kind",
    )
    .eq("direction", "in")
    .eq("reply_state", "draft")
    .in("reply_kind", on)
    .is("reply_by", null)
    .gte("received_at", new Date(now.getTime() - 4 * 86_400_000).toISOString())
    .order("received_at", { ascending: true })
    .limit(opts.most ?? 4);
  if (error || !rows?.length) return out;
  const guard = await import("@/lib/replyguard.server");
  for (const r of rows) {
    out.looked++;
    if (r.reply_plan?.auto !== false || r.reply_plan?.mark !== draftMark(r.reply_draft)) continue;
    const thread = await guard.threadRows(supabase, r.thread_id);
    if (!thread || !guard.mayDraft(r, thread).ok) continue;
    const { data: job } = r.job_id
      ? await supabase
          .from("jobs")
          .select("id, company, title, status")
          .eq("id", r.job_id)
          .maybeSingle()
      : { data: null };
    const plan = await planReply(supabase, { email: r, job, profile, switches, now }).catch(
      () => null,
    );
    if (!plan?.auto || !plan.draft) continue;
    const { data: done } = await supabase
      .from("emails")
      .update({
        reply_draft: plan.draft,
        reply_state: "approved",
        reply_by: "auto",
        reply_kind: plan.kind,
        reply_plan: storedPlan(plan),
        reply_error: null,
      })
      .eq("id", r.id)
      .eq("reply_state", "draft")
      .is("reply_by", null)
      // Untouched since it was read: an edit the person made meanwhile wins.
      .eq("reply_draft", r.reply_draft)
      .select("id");
    if (done?.length) out.upgraded++;
  }
  return out;
}
