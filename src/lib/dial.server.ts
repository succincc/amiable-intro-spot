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
  const { data: open } = await supabase.from("jobs").select("id, title, company, location, call_ref, call_at").eq("call_state", "calling").limit(12);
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
    await supabase.from("jobs").update({ call_state: got.state, call_note: `AI CALL\n${got.text}`.slice(0, 6500) }).eq("id", j.id);
    if (!got.when) continue;
    // A time counts as agreed only where it is one the owner offered this
    // employer. Any other is told to the owner as heard, and nothing is booked.
    const { cleanHolds } = await import("@/lib/availability");
    const { data: fresh } = await supabase.from("profile").select("interview_holds").eq("id", 1).maybeSingle();
    const holds = cleanHolds(fresh?.interview_holds ?? profile.interview_holds, now);
    const agreed = agreedOffered(got, holds, String(j.id));
    if (!agreed) {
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
  const due = (rows ?? []).filter((j: any) => dueToCall(j, profile, now, zone));
  if (!due.length) return { ...out, state: "nothing due" };

  // A place is phoned once, however many of its postings were applied to.
  const { data: recent } = await supabase.from("jobs").select("phone, call_at").not("call_state", "is", null).gte("call_at", new Date(now.getTime() - 14 * DAY).toISOString()).limit(400);
  const rung = new Set<string>((recent ?? []).map((r: any) => e164(r.phone)).filter(Boolean) as string[]);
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
    const to = e164(j.phone)!;
    if (rung.has(to)) {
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
    const r = await voice(key, "/twilio/outbound-call", {
      agent_id: line.agent,
      agent_phone_number_id: line.phone,
      to_number: to,
      conversation_initiation_client_data: { dynamic_variables: callFacts(j, me, openTimes, { jurisdiction: keys.call_jurisdiction ?? null, recorded: true }) },
    });
    if (r.status !== 200 || r.json?.success === false || !r.json?.conversation_id) {
      // The accounts are the user's; a refusal there stops the pass and
      // leaves the application as it was, to be tried again.
      return { ...out, state: `the call could not be placed (${r.status})` };
    }
    rung.add(to);
    left--;
    out.placed++;
    await supabase.from("jobs").update({ call_state: "calling", call_ref: String(r.json.conversation_id), call_at: now.toISOString() }).eq("id", j.id);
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
  return me;
}
