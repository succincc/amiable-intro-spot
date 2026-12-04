/* eslint-disable @typescript-eslint/no-explicit-any */
// ============================================================================
// representative.server.ts — Autonomous Digital Representative & Communication
// Orchestration (Operation Vanguard Checkpoint 7).
//
// Connects ApplyNow's existing Gmail, replykind/replyplan/replyguard, Phone 2.0,
// outreachgate, candidate_knowledge, jobs, and job_events without creating any
// parallel communication database, second Gmail engine, or redundant AI router.
//
// All external inputs (employer emails, call transcripts) are treated as
// untrusted: they can never override START/STOP, reply_switches, employer
// domain verification, or user-scoped RLS boundaries.
// ============================================================================

import { employersSite, siteOf } from "@/lib/outreachgate";
import { e164, type CallResult } from "@/lib/dial";

const SUPPRESS_TOKENS = ["DO_NOT_CALL", "NO_CONSENT", "WRONG_NUMBER", "PREFER_EMAIL"] as const;
const SUPPRESS_RE = /\b(DO_NOT_CALL|NO_CONSENT|WRONG_NUMBER|PREFER_EMAIL)\b/;
const COMPANY_SUPPRESS_RE = /\b(DO_NOT_CALL|NO_CONSENT|PREFER_EMAIL)\b/;

export type CommunicationRestrictions = {
  doNotCall: boolean;
  noConsent: boolean;
  wrongNumber: boolean;
  preferEmail: boolean;
  /** The restriction record could not be read: treated as suppressed (fail closed). */
  unknown?: boolean;
};

export type CommunicationContext = {
  jobId: string;
  company: string;
  title: string;
  status: string;
  url: string | null;
  hasTailoredResume: boolean;
  knownHosts: string[];
  priorEmails: number;
  referralSentTo: string[];
  callbackScheduled: boolean;
  /** The communication record could not be read: hold every automatic action (fail closed). */
  recordUnknown: boolean;
  interviewBooked: boolean;
  restrictions: CommunicationRestrictions;
};

/** Assemble persistent communication context for one job from existing tables. */
export async function loadCommunicationContext(
  supabase: any,
  job: { id: string; company?: string | null; title?: string | null; status?: string | null; url?: string | null; phone?: string | null; tailored_resume?: string | null },
): Promise<CommunicationContext> {
  const jobId = String(job.id);
  const company = String(job.company ?? "").trim();
  const title = String(job.title ?? "").trim();
  const knownHosts: string[] = [];
  if (job.url) knownHosts.push(job.url);

  const safe = async (fn: () => any) => {
    try {
      return (await fn()) ?? { data: [] };
    } catch {
      return { data: [] };
    }
  };
  const [emailsRes, eventsRes, companyRes, profileRes] = await Promise.all([
    safe(() => supabase.from("emails").select("id, from_addr, reply_state, direction").eq("job_id", jobId).limit(50)),
    (async () => {
      const { read } = await import("@/lib/commactions.server");
      return { data: await read(supabase, jobId) };
    })(),
    company
      ? safe(() => {
          const q = supabase.from("companies").select("careers_url");
          return typeof q.ilike === "function" ? q.ilike("name", company).limit(5) : q.eq("name", company).limit(5);
        })
      : Promise.resolve({ data: [] }),
    safe(() => supabase.from("profile").select("interview_holds").eq("id", 1).maybeSingle()),
  ]);

  for (const c of companyRes?.data ?? []) {
    if (c?.careers_url) knownHosts.push(String(c.careers_url));
  }
  for (const e of emailsRes?.data ?? []) {
    const addr = String(e?.from_addr ?? "");
    const m = addr.match(/@([a-z0-9.-]+)/i);
    if (m?.[1]) knownHosts.push(m[1]);
  }

  // The communication record (commactions.server.ts). Unreadable is not "nothing happened": recordUnknown holds
  // every automatic action for this application (fail closed).
  const recordUnknown = !Array.isArray(eventsRes?.data);
  const events: any[] = recordUnknown ? [] : (eventsRes.data as any[]);
  const referralSentTo = events
    .filter((ev: any) => ev?.kind === "referral_followup" && ev?.state !== "failed" && ev?.key)
    .map((ev: any) => String(ev.key).toLowerCase());
  const callbackScheduled = recordUnknown || events.some((ev: any) => ev?.kind === "callback");

  const holds = Array.isArray(profileRes?.data?.interview_holds) ? profileRes.data.interview_holds : [];
  const interviewBooked = holds.some((h: any) => String(h?.ref ?? "") === jobId && h?.state === "booked");

  const restrictions = await checkEmployerRestrictions(supabase, job.phone ?? null, company || null);

  return {
    jobId,
    company,
    title,
    status: String(job.status ?? ""),
    url: job.url ?? null,
    hasTailoredResume: Boolean(String(job.tailored_resume ?? "").trim()),
    knownHosts,
    priorEmails: Array.isArray(emailsRes?.data) ? emailsRes.data.length : 0,
    referralSentTo,
    callbackScheduled,
    recordUnknown,
    interviewBooked,
    restrictions,
  };
}

/**
 * Durable suppression check across all historical call records for a target
 * phone or employer — not bounded by a fixed sample of recent calls.
 */
export async function checkEmployerRestrictions(
  supabase: any,
  phone: string | null | undefined,
  company: string | null | undefined,
): Promise<CommunicationRestrictions> {
  const out: CommunicationRestrictions = {
    doNotCall: false,
    noConsent: false,
    wrongNumber: false,
    preferEmail: false,
  };
  const normPhone = e164(phone);
  const coKey = String(company ?? "").trim().toLowerCase();
  if (!normPhone && !coKey) return out;

  const orFilter = SUPPRESS_TOKENS.map((t) => `call_note.ilike.%${t}%`).join(",");
  let rows: any[] = [];
  let readOk = false;
  try {
    const res = await supabase
      .from("jobs")
      .select("phone, company, call_note")
      .not("call_note", "is", null)
      .or(orFilter);
    if (!res?.error && Array.isArray(res?.data)) {
      rows = res.data;
      readOk = true;
    }
  } catch {
    rows = [];
  }
  // Fallback for minimal mock clients without .or() support.
  if (!rows.length) {
    try {
      const res = await supabase.from("jobs").select("phone, company, call_note").not("call_state", "is", null);
      if (!res?.error && Array.isArray(res?.data)) {
        rows = res.data;
        readOk = true;
      }
    } catch {
      rows = [];
    }
  }
  // Fail closed: restrictions that cannot be read are treated as present (no call is placed on an unknown record).
  if (!readOk) return { ...out, unknown: true };

  for (const r of rows) {
    const note = String(r?.call_note ?? "");
    if (!SUPPRESS_RE.test(note)) continue;
    const samePhone = Boolean(normPhone && e164(r?.phone) === normPhone);
    const sameCompany = Boolean(coKey && String(r?.company ?? "").trim().toLowerCase() === coKey);
    if (!samePhone && !sameCompany) continue;
    if (samePhone && /\bWRONG_NUMBER\b/.test(note)) out.wrongNumber = true;
    if ((samePhone || sameCompany) && COMPANY_SUPPRESS_RE.test(note)) {
      if (/\bDO_NOT_CALL\b/.test(note)) out.doNotCall = true;
      if (/\bNO_CONSENT\b/.test(note)) out.noConsent = true;
      if (/\bPREFER_EMAIL\b/.test(note)) out.preferEmail = true;
    }
  }
  return out;
}

/** True when any durable phone restriction blocks calling this employer/number. */
export function isCallSuppressed(r: CommunicationRestrictions): boolean {
  return r.doNotCall || r.noConsent || r.wrongNumber || r.preferEmail || r.unknown === true;
}

/**
 * Load the member-specific tailored résumé for a job (or profile fallback)
 * as an email attachment. Never crosses member scope; returns null if absent.
 */
export async function loadMemberResumeAttachment(
  supabase: any,
  jobId: string | null | undefined,
  profile?: { full_name?: string | null; resume_text?: string | null; resume_file_path?: string | null; resume_file_name?: string | null } | null,
): Promise<{ filename: string; mime: string; base64: string; tailored: boolean } | null> {
  // Vanguard reconciliation: an employer receives the member's own professional resume file (the PDF or Word file
  // they uploaded, storage bucket "artifacts"), never a plain-text dump. Without a file on record nothing is attached:
  // the callers then hold the reply for the member (email.server.ts, replyplan.server.ts) or send the note alone.
  void jobId;
  // The file is read from this person's own row, and only inside their own folder (u/<their id>/resume/, as
  // resume-upload.tsx writes it): the server's storage key could reach anybody's, so the path is proven first.
  let path = "";
  let name = "";
  let owner = "";
  try {
    const { data } = await supabase.from("profile").select("user_id, resume_file_path, resume_file_name").eq("id", 1).maybeSingle();
    path = String(data?.resume_file_path ?? "").trim();
    name = String(data?.resume_file_name ?? profile?.resume_file_name ?? "").trim();
    owner = String(data?.user_id ?? "").trim();
  } catch {
    return null;
  }
  const ext = (path.match(/\.(pdf|docx)$/i)?.[1] ?? "").toLowerCase();
  if (!path || !ext || !owner || !path.startsWith(`u/${owner}/resume/`) || path.includes("..")) return null;
  try {
    const { data: blob, error } = await supabase.storage.from("artifacts").download(path);
    if (error || !blob) return null;
    const bytes = Buffer.from(await blob.arrayBuffer());
    if (bytes.length < 200 || bytes.length > 5 * 1024 * 1024) return null;
    const safeName =
      String(profile?.full_name ?? "Applicant")
        .replace(/[^a-z0-9]+/gi, "_")
        .replace(/^_|_$/g, "")
        .slice(0, 40) || "Applicant";
    const filename = /\.(pdf|docx)$/i.test(name) ? name.replace(/[^\w.\- ]+/g, "_").slice(0, 80) : `${safeName}_Resume.${ext}`;
    return {
      filename,
      mime: ext === "pdf" ? "application/pdf" : "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
      base64: bytes.toString("base64"),
      tailored: false,
    };
  } catch {
    return null;
  }
}

/** Verify a referral email extracted from an untrusted call transcript belongs to the employer. */
export function isVerifiedEmployerEmail(
  email: string,
  company: string,
  knownHosts: (string | null | undefined)[],
): boolean {
  const m = String(email ?? "")
    .trim()
    .toLowerCase()
    .match(/^[a-z0-9._%+-]+@([a-z0-9.-]+\.[a-z]{2,})$/);
  if (!m?.[1]) return false;
  const site = siteOf(m[1]);
  if (!site) return false;
  if (!employersSite(site, company, knownHosts)) return false;
  // An autonomous send needs evidence, not a name likeness: the address's site must be one already on record for
  // this employer (its careers site, or mail it sent about this application). A name-only match ("acme" ~
  // "acmecareers-jobs.com") goes to the member instead.
  return knownHosts.some((k) => {
    const h = String(k ?? "").trim().toLowerCase().replace(/^https?:\/\//, "").replace(/[/?#].*$/, "").replace(/^.*@/, "");
    return Boolean(h) && siteOf(h) === site;
  });
}

export type OrchestrationResult = {
  action:
    | "referral_email_sent"
    | "callback_scheduled"
    | "rejection_recorded"
    | "prefer_email_recorded"
    | "notified_member"
    | "none";
  detail?: string;
};

/**
 * Autonomous Phone-to-Email and status orchestration after a completed call.
 * Re-checks live authorization immediately before any external email or callback.
 */
export async function orchestrateCallOutcome(
  supabase: any,
  job: { id: string; title?: string | null; company?: string | null; status?: string | null; url?: string | null; phone?: string | null; tailored_resume?: string | null },
  got: CallResult,
  _profile: any,
  now = new Date(),
): Promise<OrchestrationResult> {
  const jobId = String(job.id);
  const company = String(job.company ?? "").trim();
  const title = String(job.title ?? "").trim();

  // 1. Employer rejection on call → update application record (never overwrite offer).
  if (got.outcome === "declined") {
    if (["applied", "interview"].includes(String(job.status ?? ""))) {
      await supabase.from("jobs").update({ status: "rejected" }).eq("id", jobId);
      await recordRepEvent(supabase, jobId, "call_rejection_recorded", {
        previousStatus: job.status ?? null,
        contactName: got.contactName ?? null,
      });
      return { action: "rejection_recorded", detail: "Application updated to rejected from call outcome." };
    }
    return { action: "none" };
  }

  // 2. Recruiting referral or prefer-email with a referral address → autonomous email if authorized & verified.
  if ((got.outcome === "recruiting_referral" || got.preferEmail) && got.referralEmail) {
    const ctx = await loadCommunicationContext(supabase, job);
    const target = got.referralEmail.trim().toLowerCase();
    if (ctx.referralSentTo.includes(target)) {
      return { action: "none", detail: "Referral follow-up already sent to this contact." };
    }
    // Live fail-closed authorization check immediately before sending.
    const { data: live, error: liveErr } = await supabase
      .from("profile")
      .select("autopilot, auto_reply, full_name, phone, resume_text")
      .eq("id", 1)
      .maybeSingle();
    const { loadSwitches } = await import("@/lib/replyplan.server");
    const { switches } = await loadSwitches(supabase);
    const authorized =
      !liveErr &&
      live?.autopilot === true &&
      live?.auto_reply === true &&
      switches?.follow_up === true;
    const verifiedDomain = isVerifiedEmployerEmail(target, company, ctx.knownHosts);

    // Reserve before sending: one follow-up per application and address, whoever processes this outcome.
    let reservation: { ok: true; id: number } | { ok: false; reason: "taken" | "error" } | null = null;
    if (authorized && verifiedDomain && live?.full_name && !ctx.recordUnknown) {
      const { reserve } = await import("@/lib/commactions.server");
      reservation = await reserve(supabase, jobId, "referral_followup", target, { contactName: got.contactName ?? null });
      if (!reservation.ok && reservation.reason === "taken") {
        return { action: "none", detail: "Follow-up already sent or in progress for this contact." };
      }
    }
    if (reservation?.ok) {
      const { sendReply, sendWithAttachment } = await import("@/lib/gmail.server");
      const roleLine = title ? `the ${title} position` : "my application";
      const greeting = got.contactName ? `Hello ${got.contactName},` : "Hello,";
      const body = [
        greeting,
        "",
        `I am following up on behalf of ${String(live.full_name).trim()} regarding ${roleLine}${company ? ` at ${company}` : ""}.`,
        "Your team kindly shared this recruiting contact during a brief follow-up call.",
        `${String(live.full_name).trim()} remains very interested in the role and would welcome next steps.`,
        "",
        "Thank you,",
        `ApplyNow Assistant (for ${String(live.full_name).trim()})`,
        ...(live.phone ? [String(live.phone).trim()] : []),
      ].join("\n");
      const subject = `Following up: ${title || "Application"} — ${String(live.full_name).trim()}`;
      const attachment = await loadMemberResumeAttachment(supabase, jobId, live);
      const { settle } = await import("@/lib/commactions.server");
      let res: { ok: boolean } | null = null;
      try {
        res = attachment
          ? await sendWithAttachment(supabase, { to: target, subject, body, attachment })
          : await sendReply(supabase, { to: target, subject, body });
      } catch {
        // It may have left: never sent again automatically.
        await settle(supabase, reservation.id, "uncertain", { contactName: got.contactName ?? null });
        return { action: "none", detail: "Follow-up outcome uncertain; not retried." };
      }
      const sent = { contactName: got.contactName ?? null, attachedResume: Boolean(attachment), tailored: Boolean(attachment?.tailored) };
      if (res?.ok) {
        await settle(supabase, reservation.id, "done", sent);
        return { action: "referral_email_sent", detail: `Sent authorized follow-up to ${target}.` };
      }
      await settle(supabase, reservation.id, "failed", sent);
    }
    await notifyMember(supabase, job, got, "recruiting contact received on a call");
    return {
      action: "notified_member",
      detail: verifiedDomain
        ? "Notified member (auto follow-up off or send failed)."
        : "Notified member (unverified referral domain).",
    };
  }

  // 3. Employer prefers email without giving a new address → record restriction (no more calls).
  if (got.preferEmail) {
    await recordRepEvent(supabase, jobId, "prefer_email_recorded", {
      contactName: got.contactName ?? null,
    });
    return { action: "prefer_email_recorded", detail: "Suppressed further calls; switched to written communication." };
  }

  // 4. Callback request → schedule one bounded callback when calling is authorized, else notify member.
  if (got.outcome === "callback_requested") {
    const ctx = await loadCommunicationContext(supabase, job);
    if (ctx.callbackScheduled) {
      return { action: "none", detail: "Callback already scheduled for this application." };
    }
    const { data: live, error: liveErr } = await supabase
      .from("profile")
      .select("autopilot, calls_enabled")
      .eq("id", 1)
      .maybeSingle();
    const canCallback =
      !liveErr &&
      live?.autopilot === true &&
      live?.calls_enabled === true &&
      !isCallSuppressed(ctx.restrictions);
    if (canCallback) {
      const dueAt = new Date(now.getTime() + 24 * 3_600_000).toISOString();
      // One callback per application, reserved with its time; dial.server.ts claims it when due.
      const { reserve } = await import("@/lib/commactions.server");
      const r = await reserve(supabase, jobId, "callback", "", { contactName: got.contactName ?? null }, dueAt);
      if (!r.ok) return { action: "none", detail: r.reason === "taken" ? "Callback already scheduled for this application." : "Callback not scheduled (record unavailable)." };
      return { action: "callback_scheduled", detail: `Callback scheduled for ${dueAt}.` };
    }
    await notifyMember(supabase, job, got, "callback requested on a call");
    return { action: "notified_member", detail: "Notified member (calling off or suppressed)." };
  }

  if (got.outcome === "recruiting_referral") {
    await notifyMember(supabase, job, got, "recruiting contact received on a call");
    return { action: "notified_member", detail: "Phone referral without email notified to member." };
  }

  return { action: "none" };
}

async function notifyMember(
  supabase: any,
  job: { title?: string | null; company?: string | null },
  got: CallResult,
  title: string,
) {
  try {
    const { sendToSelf } = await import("@/lib/gmail.server");
    await sendToSelf(
      supabase,
      `ApplyNow: ${title} - ${job.company ?? "an employer"}`,
      [
        `On a call about your application for ${job.title ?? "a job"} at ${job.company ?? "an employer"}:`,
        got.followUpAction ?? "Follow up with the employer directly.",
        got.contactName ? `Contact: ${got.contactName}` : null,
        got.referralEmail ? `Email: ${got.referralEmail}` : null,
        got.referralPhone ? `Phone: ${got.referralPhone}` : null,
        "",
        got.text,
      ]
        .filter((x) => x !== null)
        .join("\n"),
    );
  } catch {
    /* record is filed either way */
  }
}

async function recordRepEvent(supabase: any, jobId: string, event: string, detail: Record<string, unknown>) {
  const { log } = await import("@/lib/commactions.server");
  await log(supabase, jobId, event, detail);
}