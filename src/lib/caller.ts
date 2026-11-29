// ============================================================================
// caller.ts — an assistant that phones a place the owner applied to.
//
// It asks for the hiring manager, says why the owner fits the job, answers
// what the profile answers (verified facts only), offers the owner's open
// times and agrees to one of those and nothing else, and takes down what was
// said. It says it is an automated assistant calling on behalf of the owner
// in its first sentence, once: `opening()` is the only way a call starts,
// and a test holds it to that. It never claims to be the owner and never
// introduces itself again, except one short line to a new person after a
// transfer, who did not hear the first.
//
// This is the conversation only, and the deterministic model of the live
// call's brief (dial.ts BRIEF): the rehearsal on the dashboard speaks it
// through the browser's own voice, and the tests run the live call's
// transcripts through it. No phone service is attached, and nothing here can
// place a call.
// ============================================================================

import { pitchFor, type CallJob } from "@/lib/calls";
import { statedTime } from "@/lib/moments";

export type Me = { full_name?: string | null; resume_text?: string | null; earliest_start?: string | null; availability?: string | null; work_authorized?: string | null; phone?: string | null; email?: string | null };
export type Stage = "front" | "manager" | "close" | "done";
export type Line = { who: "assistant" | "them"; said: string };
export type Outcome = "spoke" | "message" | "callback" | "declined" | "no_manager" | "no_consent" | null;
/** An open time the owner may be booked into: inside their stated windows and clear of their calendar (calendar.freebusy). */
export type OpenSlot = { start: string; end: string };
export type Setup = {
  /** Where the call is placed, as the call setup states it: a US state code, or "US". Unset is read as the strictest. */
  jurisdiction?: string | null;
  /** Whether the call is recorded or transcribed. It always is on the live line (the transcript is filed). */
  recorded?: boolean;
  /** Which of the openings to use; the live call picks one per application. */
  variant?: number;
  /** The owner's open times, the only ones that may be agreed to. */
  slots?: OpenSlot[];
  zone?: string;
  now?: string;
};
export type Call = {
  stage: Stage;
  lines: Line[];
  outcome: Outcome;
  pitched: boolean;
  openTimes: string | null;
  /** On hold for someone else: the next voice is a new person. */
  holding?: boolean;
  /** The agreed time, once one of the open times was agreed. */
  agreed?: string | null;
  setup?: Setup;
};

const first = (me: Me) => String(me.full_name ?? "").trim().split(/\s+/)[0] || "the applicant";
const fullName = (me: Me) => String(me.full_name ?? "").trim() || first(me);

/**
 * Where every party must agree to a call being recorded (all-party consent),
 * by state code. Not legal advice: the list most often cited, and the reason
 * the notice is always given everywhere, with the strictest wording where
 * the place is not stated.
 */
export const ALL_PARTY_CONSENT = new Set(["CA", "CT", "DE", "FL", "IL", "MD", "MA", "MI", "MT", "NV", "NH", "OR", "PA", "WA"]);

/** The recording notice for the call's jurisdiction: always given; an opt-out where all parties must agree or the place is unknown. */
export function recordingNotice(setup: Setup = {}): { say: string; consentNeeded: boolean } {
  if (setup.recorded === false) return { say: "", consentNeeded: false };
  const j = String(setup.jurisdiction ?? "").trim().toUpperCase().replace(/^US-/, "");
  const strict = !j || ALL_PARTY_CONSENT.has(j) || !/^[A-Z]{2}$/.test(j);
  return strict
    ? { say: "The call is recorded and transcribed; just say if you'd rather it wasn't.", consentNeeded: true }
    : { say: "The call is recorded and transcribed.", consentNeeded: false };
}

/** The one disclosure: what is calling, and for whom. */
export const disclosure = (me: Me) => `this is an automated assistant calling on behalf of ${fullName(me)}`;

/** How every call begins. The first sentence says what is calling and for whom; then the recording notice; then one question. */
export function opening(job: CallJob, me: Me, setup: Setup = {}): string {
  const role = job.title ? `the ${job.title} position` : "an open position";
  const notice = recordingNotice(setup).say;
  const v = Math.abs(Math.trunc(setup.variant ?? 0)) % 3;
  const lead = [
    `Hi, ${disclosure(me)}, about the application for ${role}.`,
    `Hi, ${disclosure(me)}. It's about the application for ${role}.`,
    `Hi, ${disclosure(me)}, following up on the application for ${role}.`,
  ][v]!;
  const ask = ["Could I speak with the hiring manager?", "Is the hiring manager around?", "May I speak with whoever does the hiring?"][v]!;
  return [lead, notice, ask].filter(Boolean).join(" ");
}

/**
 * A recorded menu, and which key gets to a person: the operator or customer
 * service where one is offered, never billing or a department. Null when
 * what was heard is not a menu, or offers no such key.
 */
export function menuKey(heard: string): string | null {
  const t = String(heard ?? "").toLowerCase().replace(/\s+/g, " ");
  const options = [...t.matchAll(/(?:press|dial|say) (\d|zero|one|two|three|four|five|six|seven|eight|nine)(?: for| to)? ([^.,;]{2,60})|(?:for|to) ([^.,;]{2,60}?),? (?:press|dial) (\d|zero|one|two|three|four|five|six|seven|eight|nine)/g)].map((m) => ({
    key: m[1] ?? m[4] ?? "",
    what: (m[2] ?? m[3] ?? "").trim(),
  }));
  if (!options.length) return null;
  const digit = (k: string) => ({ zero: "0", one: "1", two: "2", three: "3", four: "4", five: "5", six: "6", seven: "7", eight: "8", nine: "9" } as Record<string, string>)[k] ?? k;
  // A language menu comes first on many lines: English, then the real menu.
  const wants = [/operator|representative|speak (to|with) (a|an|someone)|front desk|store (associate|manager)|a person|team member/, /customer service|customer care|general (inquir|question)|all other|anything else/, /english/];
  for (const re of wants) {
    const hit = options.find((o) => re.test(o.what));
    if (hit) return digit(hit.key);
  }
  return null;
}

export function start(job: CallJob, me: Me, openTimes: string | null = null, setup: Setup = {}): Call {
  return { stage: "front", lines: [{ who: "assistant", said: opening(job, me, setup) }], outcome: null, pitched: false, openTimes, holding: false, agreed: null, setup };
}

const has = (t: string, re: RegExp) => re.test(t);

/**
 * A day and a time as people say them on the phone ("Thursday at 2 pm",
 * "tomorrow at 10:30 am"), or written as mail writes them: the next such day
 * still to come, in the owner's zone. Null unless there is both a day and a
 * clock time.
 */
export function spokenTime(text: string | null | undefined, zone: string, now: Date): Date | null {
  const t = String(text ?? "").replace(/\s+/g, " ");
  const written = statedTime(t, zone, now);
  if (written) return written;
  const m = t.match(/\b(today|tomorrow|(?:this |next )?(sun|mon|tues|wednes|thurs|fri|satur)day)\b[^.?!]{0,40}?\b(\d{1,2})(?::(\d{2}))?\s*(a\.?m\.?|p\.?m\.?)/i);
  if (!m) return null;
  const parts: Record<string, string> = {};
  for (const p of new Intl.DateTimeFormat("en-US", { timeZone: zone, weekday: "short", year: "numeric", month: "numeric", day: "numeric" }).formatToParts(now)) parts[p.type] = p.value;
  const today = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].indexOf(parts["weekday"] ?? "");
  const word = m[1]!.toLowerCase();
  let ahead = 0;
  if (word === "tomorrow") ahead = 1;
  else if (word !== "today") {
    const want = ["sun", "mon", "tues", "wednes", "thurs", "fri", "satur"].indexOf(m[2]!.toLowerCase());
    ahead = (want - today + 7) % 7;
  }
  const clock = `${m[3]}${m[4] ? `:${m[4]}` : ""} ${m[5]}`;
  // The calendar does the carrying: noon UTC on the zone's own date, moved on.
  for (const extra of [0, 7]) {
    const day = new Date(Date.UTC(Number(parts["year"]), Number(parts["month"]) - 1, Number(parts["day"]) + ahead + extra, 12));
    const when = statedTime(`${day.getUTCMonth() + 1}/${day.getUTCDate()}/${day.getUTCFullYear()} at ${clock}`, zone, now);
    if (when) return when;
    if (word === "today" || word === "tomorrow") break;
  }
  return null;
}

/** The open slot a time falls at the start of (within 15 minutes), or null: only these may be agreed. */
export function slotFor(when: Date | null, slots: OpenSlot[] | null | undefined): OpenSlot | null {
  if (!when) return null;
  const t = when.getTime();
  return (slots ?? []).find((s) => Math.abs(Date.parse(s.start) - t) <= 15 * 60_000) ?? null;
}

/** What the assistant says next, given what it just heard. */
export function reply(call: Call, heard: string, job: CallJob, me: Me): Call {
  const t = String(heard ?? "").toLowerCase().trim();
  const name = first(me);
  const full = String(me.full_name ?? "").trim();
  const p = pitchFor(job, me);
  const setup = call.setup ?? {};
  const next: Call = { ...call, lines: [...call.lines, { who: "them", said: heard }] };
  const say = (said: string, patch: Partial<Call> = {}): Call => ({ ...next, ...patch, lines: [...next.lines, { who: "assistant", said }] });
  // Turns said so far: the same thing is not said the same way twice.
  const turn = call.lines.filter((l) => l.who === "assistant").length;
  const pick = (options: string[]) => options[turn % options.length]!;
  const role = job.title ? `the ${job.title} position` : "the open position";
  const proof = (p.pitch.match(/The short version of why I fit: (.+?)\. I can start soon/) ?? [])[1] ?? null;
  // The case, said once, plainly, without introducing anything again: whose
  // application it is, and the reason it fits. No "I" that would claim to be
  // the applicant, and no narrator either.
  const pitch = (lead = "") =>
    `${lead}${pick(["Thanks for taking the call. ", "Great, thank you. ", "Thanks for your time. "])}${full || name}'s application for ${role}${job.company ? ` at ${job.company}` : ""} is in. ` +
    (proof ? `${name} looks like a strong fit: ${proof.replace(/^./, (c) => c.toLowerCase())}. ` : "From the posting it looks like a strong fit for what you need. ") +
    pick(["Would you have time for a short interview?", "Could we find a time for an interview?", "Is there a time that works to meet?"]);
  const offer = () => (call.openTimes ? `${name} is free ${call.openTimes}. Would one of those work?` : `${name} will confirm a time with you directly. What's the best way to reach you?`);
  const callback = me.phone ? ` ${name} can be reached at ${me.phone}.` : "";

  if (call.stage === "done") return next;

  // A recorded menu: the key that reaches a person.
  const key = menuKey(heard);
  if (key) return say(`[presses ${key}]`);

  // No recording, please: the call ends there.
  if (has(t, /\b(don'?t|do not|didn'?t) (want|consent|agree)[^.?!]{0,30}\brecord|\bstop recording|\bno recording|\b(i )?(don'?t|do not) consent\b|\brather (it )?(wasn'?t|not be) recorded/)) {
    return say(`Of course. I'll end the call now.${callback} Thank you.`, { stage: "done", outcome: "no_consent" });
  }
  // Asked what it is, at any point: it says so again, plainly.
  if (has(t, /\b(are you (a |an )?(robot|ai|bot|machine|real|recording|human|person|automated)|is this (a |an )?(robot|ai|bot|recording|real person|automated)|who (is|am i) (this|speaking|talking))\b/)) {
    return say(`I'm an automated assistant calling on behalf of ${name}; I'm not ${name}. I can pass anything on, or ${name} can call you directly.`);
  }
  // Whose application it is: the name as it stands on the application.
  if (has(t, /\b(what'?s|what is|what was|can i (get|have)|give me) (the|his|her|their|your) (full )?name|who applied|whose application|name on the application|under what name|what name (is it|should i look)\b/)) {
    return say(full ? `The name on the application is ${full}.` : "The name is on the application; it can be confirmed with a call back.");
  }
  // No, or not interested.
  if (has(t, /\b(not interested|no thank|don'?t call|do not call|stop calling|remove (us|this number)|we'?re not hiring|position (is|has been) filled|no longer (open|hiring))\b/)) {
    return say(pick(["Understood. Thank you for your time.", "Okay, thanks for letting me know. Have a good day."]), { stage: "done", outcome: "declined" });
  }
  // Apply-online-only brush-off.
  if (has(t, /\b(apply|applications?) (are |is )?(only )?(online|on the website|through the (site|website|portal))|just apply online|we don'?t take calls\b/)) {
    return say("Thanks. The online application is already in; this was just to make sure it reached the right person. Have a good day.", { stage: "done", outcome: "no_manager" });
  }
  // A time is offered: agreed only where it is one of the owner's open times.
  const timeTalk = has(t, /\b(come (in|by)|stop (in|by)|interview|meet|see (him|her|them)|works? for|how about|what about)\b/) && has(t, /\b(mon|tues|wednes|thurs|fri|satur|sun)day|tomorrow|today|\d{1,2}(:\d{2})? ?(am|pm|a\.m|p\.m)|morning|afternoon\b/);
  if (timeTalk) {
    const zone = setup.zone ?? "America/New_York";
    const now = setup.now ? new Date(setup.now) : new Date();
    const when = spokenTime(heard, zone, now);
    const slot = slotFor(when, setup.slots);
    if (slot) return say(`That works. ${name} will confirm it with you directly. Who should ${name} ask for?`, { stage: "close", outcome: "spoke", agreed: slot.start, holding: false });
    if (when) return say(`That time isn't one ${name} has open, I'm afraid. ${offer()}`, { stage: "manager", holding: false });
    return say(`Which day and time would suit? ${offer()}`, { stage: "manager", holding: false });
  }

  // On hold: the next voice is a new person, who did not hear the opening.
  // One short line says what is calling, then the case.
  if (call.holding) {
    if (has(t, /\b(not (in|here|available)|out (today|right now|of the office)|gone for the day|off today|on (break|lunch)|in a meeting)\b/)) {
      return say(`No problem. When would be a good time to reach the hiring manager?${callback}`, { stage: "close", outcome: "callback", holding: false });
    }
    return say(pitch(`Hi, ${disclosure(me).replace(/^this is/, "I'm")}. `), { stage: "manager", pitched: true, holding: false });
  }

  if (call.stage === "front") {
    if (has(t, /\b(speaking|this is (he|she|him|her|the manager)|i'?m the (hiring |store |general )?manager|that'?s me|you'?ve got (him|her)|how can i help)\b/)) return say(pitch(), { stage: "manager", pitched: true });
    if (has(t, /\b(hold on|one (moment|second|sec)|let me (get|grab|transfer|check)|transferring|i'?ll (get|grab|transfer)|just a (moment|minute|sec))\b/)) return say("Thank you, I'll hold.", { holding: true });
    if (has(t, /\b(not (in|here|available)|out (today|right now|of the office)|busy|with a customer|in a meeting|gone for the day|off today|on (break|lunch))\b/)) {
      return say(`No problem. When's a good time to reach the hiring manager? Or I can leave a message: the application is in${full ? ` under ${full}` : ""}.${callback}`, { stage: "close", outcome: "callback" });
    }
    if (has(t, /\b(take a message|leave a message|what'?s (it|this) (about|regarding)|can i (ask|tell them) what)\b/)) {
      return say(`Sure. It's about the online application for ${role}${full ? `, under ${full}` : ""}.${callback || " The number is on the application."} Thank you.`, { stage: "close", outcome: "message" });
    }
    // Anyone who keeps talking after the opening is treated as the person to talk to.
    return say(pitch(), { stage: "manager", pitched: true });
  }

  if (call.stage === "manager") {
    if (has(t, /\b(when|how soon) (can|could|would) (he|she|they|you) start|start date|available to start\b/)) return say(me.earliest_start ? `Available to start ${/^(two|2) weeks?$/i.test(me.earliest_start.trim()) ? "with two weeks' notice" : me.earliest_start.trim()}.` : `${name} can confirm the start date directly.`);
    if (has(t, /\b(availab|what (days|hours|shifts)|weekends?|nights?|evenings?|open availability)\b/)) return say(me.availability ? `${me.availability.trim().replace(/^./, (c) => c.toUpperCase())}.` : `${name} can go through the schedule directly.`);
    // Only a fact the person confirmed (dial.server.ts leaves the rest empty).
    if (has(t, /\b(authori[sz]ed to work|work authori[sz]ation|eligible to work|legally (work|able))\b/)) return say(/^(yes|true)$/i.test(String(me.work_authorized ?? "").trim()) ? "Yes, authorized to work in the US." : `${name} can answer that directly.`);
    if (has(t, /\b(when|what time|what day).{0,30}\b(come in|interview|meet|free|available)\b|when (is|are) (he|she|they) free\b/)) return say(offer());
    if (has(t, /\b(send|email|drop off|bring).{0,20}\b(resume|cv)\b|have (him|her|them) (call|come|email)\b/)) return say(`I'll pass that on to ${name} today. Thanks for your time.`, { stage: "done", outcome: "spoke" });
    if (has(t, /\b(we'?ll (be in touch|call|review|look)|i'?ll (take a look|look (it|for it) up|pull (it|the application))|thanks for calling|okay,? thank)\b/)) return say(`Thank you, that's much appreciated.${callback} Have a good day.`, { stage: "done", outcome: "spoke" });
    // A question about the person that only the person should answer.
    if (has(t, /\?|\b(tell me|why|what|how|describe|experience|salary|pay|wage)\b/)) return say(pick([`That one deserves a proper answer in person from ${name}. Is there a time this week for an interview?`, `That deserves a proper answer in person, from ${name}. Could we set up an interview?`]));
    return say("Thanks. Is there a good time to come in, or someone to follow up with?", { stage: "close", outcome: "spoke" });
  }

  // close
  return say(`Thanks so much.${callback} Have a good day.`, { stage: "done", outcome: next.outcome ?? "spoke" });
}

/** The call as a record: what it was for, how it ended, and every line of it. */
export function transcript(call: Call, job: CallJob): string {
  return [`${job.company ?? "An employer"} - ${job.title ?? "a job"}${job.location ? ` (${job.location})` : ""}`, `Outcome: ${call.outcome ?? "unfinished"}`, "", ...call.lines.map((l) => `${l.who === "assistant" ? "ASSISTANT" : "THEM"}: ${l.said}`)].join("\n");
}
