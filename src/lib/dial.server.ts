/* eslint-disable @typescript-eslint/no-explicit-any */
// ============================================================================
// dial.server.ts — places the calls and reads them back.
//
// Through the user's own voice and phone accounts, with the keys they saved
// in Settings; those services bill the user directly. Nothing here runs
// unless the user has connected both and switched calls on.
//
// Each pass does two things: reads back the calls already made (the whole
// conversation is filed beside the application, and an agreed time is sent
// to the owner as a calendar entry), then places the few that are due.
// One call per application, one per phone number in a fortnight, a handful
// a day, and only in the hours a store would take a call.
//
// What a call may say is held to the person's own word: the times it offers
// are inside the windows they marked and clear of their calendar (read under
// calendar.freebusy, which sees only busy and free), held for that employer
// so nobody else is offered them; the facts it may state are the ones the
// person confirmed (review.ts factClass); and a time the call ended on is
// put on the calendar only where it is one of those offered.
// ============================================================================

import { agentConfig, agentVersion, agreedOffered, callFacts, dueToCall, e164, readCall } from "@/lib/dial";
import { afterBooking, icsFor, googleCalendarLink, sayWhen } from "@/lib/moments";

const API = "https://api.elevenlabs.io/v1/convai";
/** No more than this many calls placed in one pass, or in one day. */
const PER_PASS = 3;
const PER_DAY = 12;
const DAY = 86_400_000;
const SUPPRESS_RE = /\b(DO_NOT_CALL|NO_CONSENT|WRONG_NUMBER)\b/;

async function recordCallEvent(supabase: any, jobId: string, kind: string, detail: Record<string, unknown>): Promise<void> {
  // public.communication_actions (job_events admits only the eight application stages and has no detail column).
  const { log } = await import("@/lib/commactions.server");
  await log(supabase, jobId, kind, detail);
}

async function loadEmployerContext(supabase: any, job: any): Promise<string | null> {
  const parts: string[] = [];
  if (job?.applied_at) {
    const day = String(job.applied_at).slice(0, 10);
    if (day) parts.push(`applied ${day}`);
  }
  if (job?.ats) parts.push(`via ${String(job.ats)} portal`);
  if (job?.company) {
    try {
      const { data: co } = await supabase.from("companies").select("name, ats, careers_url").eq("name", job.company).limit(1).maybeSingle();
      if (co?.ats && !job?.ats) parts.push(`uses ${String(co.ats)} hiring portal`);
    } catch {
      /* optional table in minimal stubs */
    }
    try {
      const { data: outRow } = await supabase.from("outreach").select("state, sent_at").eq("company", job.company).limit(1).maybeSingle();
      if (outRow?.sent_at) parts.push("prior written follow-up sent");
    } catch {
      /* optional table in minimal stubs */
    }
  }
  return parts.length ? parts.join("; ") : null;
}

type Keys = { voice_key?: string | null; voice_id?: string | null; phone_sid?: string | null; phone_token?: string | null; phone_number?: string | null; agent_id?: string | null; phone_id?: string | null; agent_version?: string | null; call_jurisdiction?: string | null };

async function voice(key: string, path: string, body?: unknown, method?: "PATCH"): Promise<{ status: number; json: any }> {
  const res = await fetch(`${API}${path}`, {
    method: method ?? (body === undefined ? "GET" : "POST"),
    headers: { "xi-api-key": key, "Content-Type": "application/json" },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    signal: AbortSignal.timeout(20_000),
  });
  let json: any = null;
  try {
    json = await res.json();
  } catch {
    /* an answer with no body is still an answer */
  }
  return { status: res.status, json };
}

/**
 * The assistant and the number, set up once in the user's voice account and
 * remembered. The assistant is made with the standing brief and the fixed
 * opening; a call can fill in its facts and change nothing else.
 */
async function ensureLine(supabase: any, keys: Keys): Promise<{ agent: string; phone: string } | { error: string }> {
  const key = String(keys.voice_key);
  let agent = keys.agent_id ?? null;
  let phone = keys.phone_id ?? null;
  const version = agentVersion(keys.voice_id);
  if (!agent) {
    const r = await voice(key, "/agents/create", { name: "ApplyNow caller", conversation_config: agentConfig(keys.voice_id) });
    agent = typeof r.json?.agent_id === "string" ? r.json.agent_id : null;
    if (!agent) return { error: `the voice service would not set up the assistant (${r.status})` };
    await supabase.from("call_keys").update({ agent_id: agent }).eq("id", 1);
    await supabase.from("call_keys").update({ agent_version: version }).eq("id", 1);
  } else if (keys.agent_version !== version) {
    // An assistant set up from an older brief is brought up to this one
    // before it makes another call; one that cannot be is not used.
    const r = await voice(key, `/agents/${encodeURIComponent(agent)}`, { conversation_config: agentConfig(keys.voice_id) }, "PATCH");
    if (r.status < 200 || r.status >= 300) return { error: `the voice service would not take the new instructions (${r.status})` };
    await supabase.from("call_keys").update({ agent_version: version }).eq("id", 1);
  }
  if (!phone) {
    const r = await voice(key, "/phone-numbers", {
      provider: "twilio",
      label: "ApplyNow",
      phone_number: e164(keys.phone_number) ?? String(keys.phone_number ?? "").trim(),
      sid: keys.phone_sid,
      token: keys.phone_token,
      agent_id: agent,
      enable_sms: false,
    });
    phone = typeof r.json?.phone_number_id === "string" ? r.json.phone_number_id : null;
    if (!phone) return { error: `the voice service would not take the phone number (${r.status})` };
    await supabase.from("call_keys").update({ phone_id: phone }).eq("id", 1);
  }
  return { agent, phone };
}

export async function runCalls(supabase: any, now = new Date()): Promise<{ state: string; placed: number; read: number; booked: number }> {
  const out = { state: "off", placed: 0, read: 0, booked: 0 };
  // A test account places no call, whatever is set (testfence.ts).
  {
    const { isTestAccount } = await import("@/lib/testfence.server");
    if (await isTestAccount(supabase)) return { ...out, state: "test account" };
  }
  const { data: profile } = await supabase.from("profile").select("*").eq("id", 1).maybeSingle();
  const { data: stored } = await supabase.from("call_keys").select("*").eq("id", 1).maybeSingle();
  // Sealed where a key is set (sealed.ts); a key that cannot be opened is no key.
  const { openOrNull } = await import("@/lib/sealed");
  const keys = stored
    ? {
        ...stored,
        voice_key: await openOrNull(stored.voice_key, "call_keys.voice_key"),
        phone_token: await openOrNull(stored.phone_token, "call_keys.phone_token"),
      }
    : stored;
  if (!profile || !keys?.voice_key) return out;
  // The person's own zone where their scheduling preferences name one; Eastern as before otherwise.
  const { personZone } = await import("@/lib/schedprefs.server");
  const zone = await personZone(supabase, profile);
  const key = String(keys.voice_key);

  // 1. What came of the calls already made. Read whether or not calls are
  //    still switched on: a call that was placed is always filed.
  const { data: open } = await supabase.from("jobs").select("id, title, company, location, status, url, phone, tailored_resume, call_ref, call_at").eq("call_state", "calling").limit(12);
  for (const j of open ?? []) {
    const age = now.getTime() - new Date(j.call_at ?? 0).getTime();
    const r = j.call_ref ? await voice(key, `/conversations/${encodeURIComponent(j.call_ref)}`) : { status: 0, json: null };
    const got = readCall(r.json, zone, now);
    if (!got.finished) {
      // A call is minutes long. One with no ending after two hours has none.
      if (age > 2 * 3_600_000) await supabase.from("jobs").update({ call_state: "no_answer", call_note: "AI CALL\nNo record of the call came back." }).eq("id", j.id);
      continue;
    }
    out.read++;
    const flags = [
      got.doNotCall ? "DO_NOT_CALL" : null,
      got.noConsent ? "NO_CONSENT" : null,
      got.outcome === "wrong_number" ? "WRONG_NUMBER" : null,
      got.preferEmail ? "PREFER_EMAIL" : null,
    ].filter(Boolean);
    const header = flags.length ? `AI CALL [${flags.join(",")}]\n` : "AI CALL\n";
    await supabase.from("jobs").update({ call_state: got.state, call_note: `${header}${got.text}`.slice(0, 6500) }).eq("id", j.id);

    if (!got.when) {
      await recordCallEvent(supabase, String(j.id), "call_completed", {
        state: got.state,
        outcome: got.outcome ?? null,
        contactName: got.contactName ?? null,
        referralEmail: got.referralEmail ?? null,
        referralPhone: got.referralPhone ?? null,
        doNotCall: Boolean(got.doNotCall),
        noConsent: Boolean(got.noConsent),
        preferEmail: Boolean(got.preferEmail),
        transferred: Boolean(got.transferred),
        interruptedTurns: got.interruptedTurns ?? 0,
      });
      // Phone-to-Email & status orchestration (autonomous when authorized & verified, else member notification).
      const { orchestrateCallOutcome } = await import("@/lib/representative.server");
      await orchestrateCallOutcome(supabase, j, got, profile, now);
      continue;
    }
    // A time counts as agreed only where it is one the owner offered this
    // employer. Any other is told to the owner as heard, and nothing is booked.
    const { cleanHolds } = await import("@/lib/availability");
    const { data: fresh } = await supabase.from("profile").select("interview_holds").eq("id", 1).maybeSingle();
    const holds = cleanHolds(fresh?.interview_holds ?? profile.interview_holds, now);
    const agreed = agreedOffered(got, holds, String(j.id));
    if (!agreed) {
      await recordCallEvent(supabase, String(j.id), "call_completed", {
        state: got.state,
        outcome: "time_suggested_unoffered",
        contactName: got.contactName ?? null,
        mentionedAt: got.when.toISOString(),
        transferred: Boolean(got.transferred),
        interruptedTurns: got.interruptedTurns ?? 0,
      });
      try {
        const { sendToSelf } = await import("@/lib/gmail.server");
        await sendToSelf(
          supabase,
          `ApplyNow: a time was mentioned on a call that you did not offer - ${j.company ?? "an employer"}`,
          [`On a call about your application for ${j.title ?? "a job"} at ${j.company ?? "an employer"}, the employer mentioned ${sayWhen(got.when, zone)}.`, "", "It is not one of the times you have open, so nothing was agreed or booked for you. If it suits you, confirm it with the employer yourself.", "", got.text].join("\n"),
        );
      } catch {
        /* the record is filed either way */
      }
      continue;
    }
    got.when = agreed;
    const booked = afterBooking(holds, [String(j.id)], agreed, "in_person", now);
    await supabase.from("profile").update({ interview_holds: booked.holds }).eq("id", 1);
    await recordCallEvent(supabase, String(j.id), "call_completed", {
      state: got.state,
      outcome: "interview_agreed",
      contactName: got.contactName ?? null,
      agreedAt: agreed.toISOString(),
      transferred: Boolean(got.transferred),
      interruptedTurns: got.interruptedTurns ?? 0,
    });
    // A time was agreed: the owner is told at once, with the calendar entry.
    try {
      const { sendWithAttachment, ownAddress } = await import("@/lib/gmail.server");
      const to = await ownAddress(supabase);
      if (!to) continue;
      const event = { start: got.when, end: new Date(got.when.getTime() + 3_600_000), title: `Interview: ${j.company ?? "employer"} - ${j.title ?? "job"}`, where: j.location ?? null, notes: "Agreed on a phone call made for you. Confirm it with the employer." };
      const sent = await sendWithAttachment(supabase, {
        to,
        subject: `ApplyNow: a time was agreed on the phone - ${j.company ?? "an employer"}, ${sayWhen(got.when, zone)}`,
        body: [`On a call about your application for ${j.title ?? "a job"} at ${j.company ?? "an employer"}, this time was agreed: ${sayWhen(got.when, zone)}.`, "", "The assistant heard it on a phone line, so check it against the conversation below and confirm with the employer.", "", `Add to Google Calendar: ${googleCalendarLink(event)}`, "", got.text].join("\n"),
        attachment: { filename: "interview.ics", mime: "text/calendar; charset=UTF-8; method=PUBLISH", base64: Buffer.from(icsFor({ uid: `call-${j.id}@applypilot`, ...event, now }), "utf8").toString("base64") },
      });
      if (sent.ok) out.booked++;
    } catch {
      /* the record is filed either way */
    }
  }

  // 2. The calls that are due.
  // Only for somebody who switched calls on themselves, and whose autopilot
  // is on: with it off, nobody is called in their name.
  if (profile.calls_enabled !== true || profile.autopilot !== true) return { ...out, state: "off" };
  if (!keys.voice_id || !keys.phone_sid || !keys.phone_token || !keys.phone_number) return { ...out, state: "not connected" };
  const { data: rows } = await supabase
    .from("jobs")
    .select("id, title, company, location, description:full_description, phone, call_state, score, status, applied_at")
    .eq("status", "applied")
    .is("call_state", null)
    .not("phone", "is", null)
    .gte("applied_at", new Date(now.getTime() - 14 * DAY).toISOString())
    .order("score", { ascending: false })
    .limit(40);
  // Callbacks the employer asked for (representative.server.ts reserved them with a time): each is claimed once
  // (reserved → done), and only then is its application made callable again. A crash between the two loses the
  // callback rather than calling twice. A callback is to the same place, so it is not held back by "phoned once".
  const callbackJobs = new Set<string>();
  {
    const { dueCallbacks, claimReserved } = await import("@/lib/commactions.server");
    for (const cb of await dueCallbacks(supabase, now)) {
      const jobId = String((cb as any).job_id ?? "");
      if (!jobId || !(await claimReserved(supabase, cb.id))) continue;
      const { data: reopened } = await supabase
        .from("jobs")
        .update({ call_state: null, call_ref: null })
        .eq("id", jobId)
        .eq("status", "applied")
        .not("call_state", "in", "(calling,uncertain)")
        .select("id, title, company, location, description:full_description, phone, call_state, score, status, applied_at");
      for (const j of reopened ?? []) {
        callbackJobs.add(String(j.id));
        if (!(rows ?? []).some((r: any) => String(r.id) === String(j.id))) (rows as any[] | null)?.push(j);
      }
    }
  }
  const due = (rows ?? []).filter((j: any) => callbackJobs.has(String(j.id)) || dueToCall(j, profile, now, zone));
  if (!due.length) return { ...out, state: "nothing due" };

  // A place is phoned once, however many of its postings were applied to.
  const { data: recent } = await supabase.from("jobs").select("phone, call_at").not("call_state", "is", null).gte("call_at", new Date(now.getTime() - 14 * DAY).toISOString()).limit(400);
  const rung = new Set<string>((recent ?? []).map((r: any) => e164(r.phone)).filter(Boolean) as string[]);
  const { checkEmployerRestrictions, isCallSuppressed } = await import("@/lib/representative.server");
  const today = (recent ?? []).filter((r: any) => now.getTime() - new Date(r.call_at ?? 0).getTime() < DAY).length;
  let left = Math.min(PER_PASS, PER_DAY - today);
  if (left <= 0) return { ...out, state: "today's calls are made" };

  const line = await ensureLine(supabase, keys);
  if ("error" in line) return { ...out, state: line.error };

  // The facts a call may state: only those the person confirmed.
  const me = await verifiedMe(supabase, profile, now);
  // When the calendar is busy, under calendar.freebusy; unreadable is no busy
  // times, and the marked windows are the person's word either way.
  let busy: Array<{ start: string; end: string }> = [];
  try {
    const { busyBetween } = await import("@/lib/calendar.server");
    busy = (await busyBetween(supabase, now, new Date(now.getTime() + 14 * DAY))) ?? [];
  } catch {
    busy = [];
  }

  for (const j of due) {
    if (left <= 0) break;
    // Real-time fail-closed START/STOP re-check before every individual placement.
    const { data: liveProfile, error: liveErr } = await supabase.from("profile").select("autopilot, calls_enabled").eq("id", 1).maybeSingle();
    if (liveErr || !liveProfile || liveProfile.autopilot !== true || liveProfile.calls_enabled !== true) {
      return { ...out, state: "stopped" };
    }
    const to = e164(j.phone)!;
    // Durable suppression check across all historical records (not sample-limited).
    const restrictions = await checkEmployerRestrictions(supabase, to, j.company);
    if (isCallSuppressed(restrictions)) {
      if (restrictions.unknown) continue; // unreadable: no call now, nothing recorded, tried again next pass
      const why = restrictions.preferEmail
        ? "Suppressed: employer requested written communication instead of phone calls."
        : "Suppressed: employer or number previously declined calls or recording.";
      await supabase.from("jobs").update({ call_state: "skip", call_note: why, call_at: now.toISOString() }).eq("id", j.id);
      continue;
    }
    if (rung.has(to) && !callbackJobs.has(String(j.id))) {
      await supabase.from("jobs").update({ call_state: "skip", call_note: "This place was already phoned about another application.", call_at: now.toISOString() }).eq("id", j.id);
      continue;
    }
    // This employer's own open times, held for it before the call so that
    // nobody else is offered them. Not held is not offered.
    let openTimes: string | null = null;
    try {
      const { cleanSlots, cleanHolds, offerable, withOffers } = await import("@/lib/availability");
      const { data: fresh } = await supabase.from("profile").select("interview_holds").eq("id", 1).maybeSingle();
      const holds = cleanHolds(fresh?.interview_holds ?? profile.interview_holds, now).filter((h) => h.ref !== String(j.id) || h.state === "booked");
      // The person's scheduling preferences, where they saved any (schedprefs.ts): they only narrow.
      const { loadSchedPrefs } = await import("@/lib/schedprefs.server");
      const { narrowSlots, offerOptions } = await import("@/lib/schedprefs");
      const prefs = await loadSchedPrefs(supabase);
      const times = offerable(narrowSlots(cleanSlots(profile.availability_slots), prefs), busy, holds, { now, zone, kind: "in_person", want: 3, ...offerOptions(prefs, holds, zone) });
      if (times.length) {
        const { error: notHeld } = await supabase.from("profile").update({ interview_holds: withOffers(holds, String(j.id), times, now) }).eq("id", 1);
        openTimes = notHeld ? null : times.map((t) => sayWhen(t.start, zone)).join("; ");
      }
    } catch {
      openTimes = null;
    }
    const employerContext = await loadEmployerContext(supabase, j);
    const memberHighlights = typeof me["_highlights"] === "string" ? me["_highlights"] : null;
    // Atomic conditional reservation: only one worker may claim call_state IS NULL.
    const { data: claimed, error: claimErr } = await supabase
      .from("jobs")
      .update({ call_state: "calling", call_at: now.toISOString() })
      .eq("id", j.id)
      .is("call_state", null)
      .select("id");
    if (claimErr || !Array.isArray(claimed) || !claimed.length) continue;
    const r = await voice(key, "/twilio/outbound-call", {
      agent_id: line.agent,
      agent_phone_number_id: line.phone,
      to_number: to,
      conversation_initiation_client_data: {
        dynamic_variables: callFacts(j, me, openTimes, { jurisdiction: keys.call_jurisdiction ?? null, recorded: true }, { employerContext, memberHighlights }),
      },
    });
    if (r.status !== 200 || r.json?.success === false || !r.json?.conversation_id) {
      // Only roll back to retryable null on deterministic pre-dial 4xx refusals.
      // On 5xx / timeout (status 0) or ambiguous 200 without conversation_id, placement is uncertain: never auto-retry.
      const deterministicRefusal = r.status >= 400 && r.status < 500;
      if (deterministicRefusal) {
        await supabase.from("jobs").update({ call_state: null, call_at: null }).eq("id", j.id);
      } else {
        await supabase
          .from("jobs")
          .update({
            call_state: "uncertain",
            call_note: `AI CALL [PLACEMENT_UNCERTAIN]\nProvider returned status ${r.status}; call placement is uncertain and will not be automatically retried.`,
          })
          .eq("id", j.id);
      }
      return { ...out, state: `the call could not be placed (${r.status})` };
    }
    rung.add(to);
    left--;
    out.placed++;
    await supabase.from("jobs").update({ call_state: "calling", call_ref: String(r.json.conversation_id), call_at: now.toISOString() }).eq("id", j.id);
    await recordCallEvent(supabase, String(j.id), "call_placed", { to, conversation_id: String(r.json.conversation_id), employerContext });
  }
  return { ...out, state: "done" };
}

/**
 * The person as a call may speak of them: each fact the profile holds that
 * the person confirmed or that what they said implies (review.ts factClass),
 * and nothing at its default unconfirmed. The rest are left empty, which
 * the brief says as "ask directly".
 */
export async function verifiedMe(supabase: any, profile: any, now: Date): Promise<Record<string, any>> {
  const me = { ...(profile ?? {}) };
  try {
    const { factClass } = await import("@/lib/review");
    const { data: marks } = await supabase.from("review_marks").select("item, state, value").limit(200);
    for (const f of ["work_authorized", "earliest_start", "availability"]) {
      const cls = factClass(f, profile ?? null, marks ?? [], now).cls;
      if (cls !== "verified" && cls !== "derived") me[f] = null;
    }
  } catch {
    for (const f of ["work_authorized", "earliest_start"]) me[f] = null;
  }
  // Consult verified non-sensitive member knowledge when present (never guessing or exposing sensitive fields).
  try {
    const { data: ck } = await supabase.from("candidate_knowledge").select("summary").limit(1).maybeSingle();
    const verified = Array.isArray(ck?.summary?.verified) ? ck.summary.verified : [];
    const highlights: string[] = [];
    for (const item of verified) {
      const id = String(item?.id ?? "").toLowerCase();
      const val = String(item?.value ?? "").trim();
      const label = String(item?.label ?? "").trim();
      if (!val || /ssn|social|dob|birth|gender|race|ethnic|veteran|disab|salary|pay|wage|password|bank/i.test(`${id} ${label}`)) continue;
      if (id === "work_authorized" && !me["work_authorized"]) me["work_authorized"] = val;
      else if (id === "earliest_start" && !me["earliest_start"]) me["earliest_start"] = val;
      else if (id === "availability" && !me["availability"]) me["availability"] = val;
      else if (label && highlights.length < 2) highlights.push(`${label}: ${val}`);
    }
    if (highlights.length) me["_highlights"] = highlights.join("; ");
  } catch {
    /* candidate_knowledge is optional */
  }
  return me;
}
