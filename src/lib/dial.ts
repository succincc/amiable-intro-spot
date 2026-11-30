// ============================================================================
// dial.ts — what a live call is told, when one is due, and what came of it.
//
// The call itself is carried by the user's own voice and phone accounts. This
// is everything about it that can be decided without them: the standing brief
// the assistant works from, the facts of one call, which applications are due
// a call under the user's rule, and how a finished call is read back. Pure,
// so each part has a test.
//
// Every call opens with `opening()` from caller.ts, whose first sentence says
// an automated assistant is calling on behalf of the applicant, then the
// recording notice the call's jurisdiction calls for. The brief holds the
// assistant to that for the rest of the call: it is never the applicant and
// never a person, it does not introduce itself again, and it agrees to no
// time but the owner's open ones and states no fact but the verified ones.
// ============================================================================

import { opening, recordingNotice, slotFor, spokenTime, type Me, type Setup } from "@/lib/caller";
import { dialable, goodHour, pitchFor, type CallJob } from "@/lib/calls";

export { spokenTime };

/** The first thing said on every call: the opening, and nothing else. */
export const FIRST_MESSAGE = "{{opening}}";

/** The standing brief. The braces are filled in per call from `callFacts`. */
export const BRIEF = [
  "You are an automated assistant on a phone call to a workplace about a job application that {{applicant_name}} has already sent in for {{role}} at {{company}}.",
  "",
  "What you are:",
  "- An automated assistant calling on behalf of {{first_name}}. You are not {{first_name}} and you are not a person. Your opening already said so, and said that the call is recorded: {{recording_notice}}",
  "- Do not introduce yourself again. If you are transferred and a new person comes on, say once, briefly: \"Hi, I'm an automated assistant calling on behalf of {{applicant_name}}\", then carry on.",
  "- If anyone asks who or what is calling, say plainly: \"I'm an automated assistant calling on behalf of {{first_name}}.\" Never say or imply you are a person or the applicant: no \"I applied\", no \"my experience\".",
  "- If anyone says they do not want the call recorded, say you will end the call, give the call-back number, thank them, and end the call.",
  "",
  "What the call is for:",
  "- Reach the hiring manager. If someone else answers, ask for the hiring manager and hold if asked to.",
  "- With the manager, make the case in two or three natural sentences: the application is in under {{applicant_name}}, and why it fits: {{proof}}.",
  "- Then ask for an interview.",
  "",
  "Times: you may agree ONLY to one of these open times, exactly: {{open_times}}.",
  "- If they suggest another time, say it is not one {{first_name}} has open and offer these instead. Never accept, hold or promise any other time, and never say \"any time\".",
  "- If a listed time is agreed, say it back once, clearly, with the day and the time, say {{first_name}} will confirm it directly, and ask who to ask for.",
  "- If they pick a listed time by its day or as \"the first one\", say the full day and time back before treating it as agreed; if two listed times fit what they said, ask which.",
  "- Never promise that anyone will call at a set time or come in at a time that is not listed; say you will pass it on to {{first_name}}.",
  "",
  "What you may say about the applicant, and nothing beyond it (these are the facts {{first_name}} has confirmed):",
  "- Start: {{start}}. Availability: {{availability}}. Work authorization: {{work_authorized}}. Location applied to: {{location}}.",
  "- Anything else (pay, history, reasons, references, a fact listed as \"ask directly\"): say {{first_name}} would want to answer that in person, and ask for a time. Never guess and never make anything up, and never agree to anything on {{first_name}}'s behalf except one of the open times.",
  "",
  "How to sound:",
  "- Like a friendly, capable person on the phone: one or two short sentences a turn, one question at a time, plain words, no lists, no jargon.",
  "- Vary your wording; never repeat a sentence you already said, and do not start two turns in a row the same way.",
  "- If they only make a listening sound (\"mm-hmm\", \"go ahead\", \"sorry, go on\"), carry on from where you were in a few words. If they say yes to an interview, offer the open times.",
  "- If anyone asks whether you are {{first_name}}, say no: you are the automated assistant calling on {{first_name}}'s behalf. If asked who you are calling for, give the name and the position in one line, not the introduction again.",
  "- Let them finish. If they start talking while you are speaking, stop and answer what they said; do not start your sentence over.",
  "- After the opening, no more than two or three short sentences a turn. Answer the question that was asked, then stop.",
  "- If asked what the call is about, say it in one sentence and ask again for the hiring manager. If asked whether this is a sales call, say no, it is about a job application.",
  "- If asked to repeat, say the last thing again in fewer words; never start again from the opening.",
  "- If asked to hold, say you will and wait; when they are back, carry on from where the call was.",
  "- A recorded menu: ask for the operator, or customer service. Never billing or another department.",
  "- A voicemail greeting: leave one short message with the name on the application, the position, and the call-back number {{callback_number}}, then end the call.",
  "- If they say they are not interested, the job is filled, or not to call: thank them and end the call. Never argue.",
  "- Before you end any call where you spoke with someone, give the call-back number once: {{callback_number}}.",
  "- Keep the whole call under three minutes. End politely as soon as there is an answer.",
].join("\n");

/**
 * The assistant as it is set up in the voice account: the brief, the opening,
 * and the opening said through to the end before anyone can talk over it (the
 * disclosure is always heard whole); after it, the caller may interrupt the
 * assistant at any point, which the service supports on phone calls.
 */
export function agentConfig(voiceId: string | null | undefined) {
  return {
    agent: { first_message: FIRST_MESSAGE, language: "en", prompt: { prompt: BRIEF }, disable_first_message_interruptions: true },
    tts: { voice_id: voiceId },
    conversation: { max_duration_seconds: 240 },
  };
}

/** A short fingerprint of the assistant's set-up: a change means it is sent to the voice account again. */
export function agentVersion(voiceId: string | null | undefined): string {
  const text = JSON.stringify(agentConfig(voiceId));
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619) >>> 0;
  return `v2-${h.toString(16)}`;
}

const first = (me: Me) => String(me.full_name ?? "").trim().split(/\s+/)[0] || "the applicant";
const orNot = (v: string | null | undefined, none: string) => String(v ?? "").trim() || none;

/** Which opening a call uses: the same for one application, different across them. */
export function variantFor(id: string | null | undefined): number {
  let n = 0;
  for (const c of String(id ?? "")) n = (n * 31 + c.charCodeAt(0)) >>> 0;
  return n % 3;
}

/**
 * The facts of one call. Every value is a plain string, as the brief's braces
 * need. `me` carries only the facts the person confirmed (dial.server.ts);
 * the rest read "ask directly".
 */
export function callFacts(job: CallJob & { id?: string | null }, me: Me, openTimes: string | null, setup: Setup = {}): Record<string, string> {
  const proof = (pitchFor(job, me).pitch.match(/The short version of why I fit: (.+?)\. I can start soon/) ?? [])[1] ?? null;
  const live: Setup = { recorded: true, variant: variantFor(job.id ?? job.title ?? ""), ...setup };
  return {
    opening: opening(job, me, live),
    recording_notice: recordingNotice(live).say || "not recorded",
    applicant_name: orNot(me.full_name, "the applicant"),
    first_name: first(me),
    role: job.title ? `the ${job.title} position` : "an open position",
    company: orNot(job.company, "your location"),
    location: orNot(job.location, "this location"),
    proof: proof ? proof.replace(/[.;]+$/, "") : "the experience on the resume that came with the application",
    open_times: orNot(openTimes, "none are open; say the applicant will confirm a time directly and ask for the best way to reach them"),
    start: orNot(me.earliest_start, "ask directly"),
    availability: orNot(me.availability, "ask directly"),
    work_authorized: /^(yes|true)$/i.test(String(me.work_authorized ?? "").trim()) ? "authorized to work in the US" : "ask directly",
    callback_number: orNot(me.phone, "the number on the application"),
  };
}

/** A US number as a phone network takes it: +1 and ten digits. */
export function e164(raw: string | null | undefined): string | null {
  const shown = dialable(raw);
  return shown ? `+1${shown.replace(/\D/g, "")}` : null;
}

export type CallRule = { calls_enabled?: boolean | null; calls_min_score?: number | null; calls_targets_only?: boolean | null; target_role?: string | null };
export type DueJob = CallJob & { phone?: string | null; call_state?: string | null; score?: number | null; status?: string | null };

/** Is this one of the roles the user is aiming for? Every word of one of them is in the title. */
export function targeted(title: string | null | undefined, targets: string | null | undefined): boolean {
  const t = ` ${String(title ?? "").toLowerCase().replace(/[^a-z0-9]+/g, " ")} `;
  return String(targets ?? "")
    .split(/[,;\n|]+/)
    .map((r) => r.toLowerCase().split(/[^a-z0-9]+/).filter((w) => w.length > 2))
    .some((words) => words.length > 0 && words.every((w) => t.includes(` ${w} `)));
}

/**
 * Is this application due a call now? Only when the user has switched calls
 * on, the application went out, the place has a number that can be dialled,
 * nobody has called about it yet, it is an hour a store would take a call,
 * and it passes the user's rule: a role they are aiming for, or a match at
 * or above their line.
 */
export function dueToCall(job: DueJob, rule: CallRule, now: Date, zone: string): boolean {
  if (rule.calls_enabled !== true) return false;
  if (job.status !== "applied" || job.call_state || !e164(job.phone)) return false;
  if (!goodHour(now, zone)) return false;
  const aimed = targeted(job.title, rule.target_role);
  if (rule.calls_targets_only === true) return aimed;
  return aimed || Number(job.score ?? 0) >= Number(rule.calls_min_score ?? 7);
}

export type CallResult = { finished: boolean; state: "spoke" | "message" | "no_answer" | null; text: string; when: Date | null; times?: Date[] };

/**
 * A call as the voice service reports it, read back: whether it is over, how
 * it went, every line of it, and a day and time if one was agreed.
 */
export function readCall(raw: unknown, zone: string, now: Date): CallResult {
  const c = (raw ?? {}) as { status?: unknown; transcript?: unknown; analysis?: { transcript_summary?: unknown } | null };
  const status = String(c.status ?? "").toLowerCase();
  if (status === "failed") return { finished: true, state: "no_answer", text: "The call did not connect.", when: null };
  if (status !== "done") return { finished: false, state: null, text: "", when: null };
  const lines = (Array.isArray(c.transcript) ? c.transcript : [])
    .map((l) => l as { role?: unknown; message?: unknown })
    .filter((l) => typeof l.message === "string" && l.message.trim())
    .map((l) => ({ them: String(l.role) !== "agent", said: String(l.message).replace(/\s+/g, " ").trim() }));
  const theirs = lines.filter((l) => l.them).map((l) => l.said);
  if (!theirs.length) return { finished: true, state: "no_answer", text: "Nobody spoke.", when: null };
  const heard = theirs.join(" ");
  const machine = /leave (a|your) message|after the (tone|beep)|is not available|voice ?mail|mailbox/i.test(heard) && theirs.length <= 2;
  const summary = typeof c.analysis?.transcript_summary === "string" ? c.analysis.transcript_summary.trim() : "";
  const text = [summary ? `Summary: ${summary}` : null, summary ? "" : null, ...lines.map((l) => `${l.them ? "THEM" : "ASSISTANT"}: ${l.said}`)].filter((x) => x !== null).join("\n");
  // A time counts only where they were talking about meeting.
  // Every time they named, in order: the last is the one the call ended on.
  const talking = !machine && /\b(interview|come (in|by)|stop (in|by)|meet|see you|works?)\b/i.test(heard);
  const times = talking ? (theirs.map((l) => spokenTime(l, zone, now)).filter(Boolean) as Date[]) : [];
  const when = talking ? times.at(-1) ?? spokenTime(heard, zone, now) : null;
  return { finished: true, state: machine ? "message" : "spoke", text: text.slice(0, 6000), when, times };
}

/**
 * The time a call ended on, if it is one the owner offered that employer
 * (held for it in interview_holds as "offered"): only those were the
 * assistant's to agree. The last such time named wins; null when none fits.
 */
export function agreedOffered(r: Pick<CallResult, "when" | "times">, holds: Array<{ start: string; end: string; ref: string; state: string }>, ref: string): Date | null {
  const offered = holds.filter((h) => h.ref === ref && h.state === "offered");
  const named = [...(r.times ?? []), ...(r.when ? [r.when] : [])].reverse();
  return named.find((t) => slotFor(t, offered)) ?? null;
}
