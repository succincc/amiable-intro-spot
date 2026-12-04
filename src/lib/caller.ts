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
import { sayWhen, statedTime } from "@/lib/moments";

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
  /** Context retained during the call (Phone 2.0). */
  contactName?: string | null;
  department?: string | null;
  transferCount?: number;
  interruptedCount?: number;
  referralEmail?: string | null;
  referralPhone?: string | null;
  doNotCall?: boolean;
  wrongNumber?: boolean;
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

/** The states (and the District) a call setup may name. Anything else is a place this does not know. */
const US_STATES = new Set("AL AK AZ AR CA CO CT DE FL GA HI ID IL IN IA KS KY LA ME MD MA MI MN MS MO MT NE NV NH NJ NM NY NC ND OH OK OR PA RI SC SD TN TX UT VT VA WA WV WI WY DC".split(" "));

/**
 * The recording notice for the call's jurisdiction: always given; an opt-out
 * where all parties must agree or the place is not known. "US" with no state
 * is not known: the other end may be anywhere, so it is read as the strictest,
 * as is any code that is not a state's.
 */
export function recordingNotice(setup: Setup = {}): { say: string; consentNeeded: boolean } {
  if (setup.recorded === false) return { say: "", consentNeeded: false };
  const j = String(setup.jurisdiction ?? "").trim().toUpperCase().replace(/^US-/, "");
  const strict = !US_STATES.has(j) || ALL_PARTY_CONSENT.has(j);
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
 * A recorded menu, and which key gets to a person: recruiting/HR/hiring first
 * when offered, then the operator or customer service, never billing or
 * unrelated departments. Null when what was heard is not a menu, or offers no
 * such key.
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
  const wants = [
    /recruit(?:ing|er|ment)|human resources|\bhr\b|hiring|careers?|talent|staffing|employment/,
    /operator|representative|speak (to|with) (a|an|someone)|front desk|store (associate|manager)|a person|team member/,
    /customer service|customer care|general (inquir|question)|all other|anything else/,
    /english/,
  ];
  for (const re of wants) {
    const hit = options.find((o) => re.test(o.what));
    if (hit) return digit(hit.key);
  }
  return null;
}

/** Extract a person's name when they introduce themselves or say who to ask for. */
export function extractContactName(heard: string): string | null {
  const s = String(heard ?? "").trim();
  const m = s.match(/(?:^|[\s,.;!?])(?:[Tt]his is|[Mm]y name is|[Ii]'?m|[Aa]sk for|[Ss]peaking with|[Ss]peak (?:to|with)|[Cc]ontact)\s+([A-Z][a-z]+(?:\s+[A-Z][a-z]+)?)\b/);
  if (!m?.[1]) return null;
  const candidate = m[1].trim();
  if (/^(The|Hiring|Store|General|Manager|Recruiting|Human|Resources|Someone|Anyone|Nobody|Sorry|Thanks|Yes|No|Sure|Okay|Hi|Hello)$/i.test(candidate.split(/\s+/)[0] ?? "")) return null;
  return candidate;
}

/** Extract a recruiting/contact email address spoken or transcribed during a call. */
export function extractReferralEmail(heard: string): string | null {
  const m = String(heard ?? "").match(/\b([a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,})\b/i);
  return m?.[1]?.toLowerCase() ?? null;
}

/** Extract a referral phone number spoken during a call (10-digit US). */
export function extractReferralPhone(heard: string): string | null {
  const m = String(heard ?? "").match(/(?:\+?1[-.\s]?)?\(?(\d{3})\)?[-.\s]?(\d{3})[-.\s]?(\d{4})\b/);
  return m ? `(${m[1]}) ${m[2]}-${m[3]}` : null;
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

/**
 * One of the open times picked without its clock: "the first one", "the
 * later one", or by its day alone ("Thursday works") where only one open
 * time falls on that day. `one` is that time; `several` are the open times
 * that fit what was said when more than one does, to be asked about. Null
 * where nothing was picked this way.
 */
export function pickedSlot(heard: string, slots: OpenSlot[] | null | undefined, zone: string): { one: OpenSlot } | { several: OpenSlot[] } | null {
  const open = [...(slots ?? [])].filter((s) => Number.isFinite(Date.parse(s.start))).sort((a, b) => Date.parse(a.start) - Date.parse(b.start));
  if (!open.length) return null;
  const t = String(heard ?? "").toLowerCase();
  // A clock time is heard exactly, elsewhere: this is only for a pick without one.
  if (/\b\d{1,2}(:\d{2})? ?(a\.?m\.?|p\.?m\.?)/.test(t)) return null;
  if (!/\b(works?|is (good|fine|great|ok|okay|better|best)|let'?s (do|say|go with)|sounds good|perfect|that one|we can do|i can do|go with|take)\b/.test(t)) return null;
  const ord = t.match(/\b(?:the )?(first|second|third|earlier|earliest|later|latest|last) (?:one|time|slot|option)?\b/);
  if (ord) {
    const i = { first: 0, earlier: 0, earliest: 0, second: 1, third: 2, later: open.length - 1, latest: open.length - 1, last: open.length - 1 }[ord[1]!];
    const hit = i === undefined ? undefined : open[i];
    if (hit && !(ord[1] === "later" && open.length === 1)) return { one: hit };
  }
  const day = t.match(/\b(sun|mon|tues|wednes|thurs|fri|satur)day\b/);
  if (!day) return null;
  const on = open.filter((s) => new Intl.DateTimeFormat("en-US", { timeZone: zone, weekday: "long" }).format(new Date(s.start)).toLowerCase().startsWith(day[1]!));
  if (on.length === 1) return { one: on[0]! };
  return on.length > 1 ? { several: on } : null;
}

/** What the assistant says next, given what it just heard. */
export function reply(call: Call, heard: string, job: CallJob, me: Me, opts?: { interrupted?: boolean }): Call {
  const t = String(heard ?? "").toLowerCase().trim();
  const name = first(me);
  const full = String(me.full_name ?? "").trim();
  const p = pitchFor(job, me);
  const setup = call.setup ?? {};
  const heardContact = extractContactName(heard);
  const heardEmail = extractReferralEmail(heard);
  const heardPhone = extractReferralPhone(heard);
  const next: Call = {
    ...call,
    lines: [...call.lines, { who: "them", said: heard }],
    contactName: heardContact ?? call.contactName ?? null,
    referralEmail: heardEmail ?? call.referralEmail ?? null,
    referralPhone: heardPhone ?? call.referralPhone ?? null,
    interruptedCount: (call.interruptedCount ?? 0) + (opts?.interrupted ? 1 : 0),
  };
  const say = (said: string, patch: Partial<Call> = {}): Call => ({ ...next, ...patch, lines: [...next.lines, { who: "assistant", said }] });
  // Turns said so far: the same thing is not said the same way twice.
  const turn = call.lines.filter((l) => l.who === "assistant").length;
  const pick = (options: string[]) => options[turn % options.length]!;
  // Spoken like a person: never the same line twice, and not two turns in a
  // row opened with the same word ("Sam can ...", "Sam can ...").
  const spokenAlready = new Set(call.lines.filter((l) => l.who === "assistant").map((l) => l.said));
  const firstWord = (x: string) => (x.split(/[\s,.:;!?]+/)[0] ?? "").toLowerCase();
  const prevFirst = firstWord(call.lines.filter((l) => l.who === "assistant").at(-1)?.said ?? "");
  /** The first of these not said yet and not opened like the turn before; else the first not said yet; else the first. */
  const vary = (options: string[]) => options.find((o) => !spokenAlready.has(o) && firstWord(o) !== prevFirst) ?? options.find((o) => !spokenAlready.has(o)) ?? options[0]!;
  const role = job.title ? `the ${job.title} position` : "the open position";
  const proof = (p.pitch.match(/The short version of why I fit: (.+?)\. I can start soon/) ?? [])[1] ?? null;
  // The case, said once, plainly, without introducing anything again: whose
  // application it is, and the reason it fits. No "I" that would claim to be
  // the applicant, and no narrator either.
  const pitch = (lead = "") =>
    `${lead}${pick(["Thanks for taking the call. ", "Great, thank you. ", "Thanks for your time. "])}${full || name}'s application for ${role}${job.company ? ` at ${job.company}` : ""} is in. ` +
    (proof ? `${name} looks like a strong fit: ${proof.replace(/^./, (c) => c.toLowerCase())}. ` : "From the posting it looks like a strong fit for what you need. ") +
    pick(["Would you have time for a short interview?", "Could we find a time for an interview?", "Is there a time that works to meet?"]);
  const offer = () => {
    if (!call.openTimes) return vary([`${name} will confirm a time with you directly. What's the best way to reach you?`, `The best is for ${name} to confirm a time with you directly. What's a good way to reach you?`]);
    const q = setup.slots?.length === 1 ? "Would that work?" : "Would one of those work?";
    return vary([`${name} is free ${call.openTimes}. ${q}`, `The open times are ${call.openTimes}. ${q}`]);
  };
  const callback = me.phone ? ` ${name} can be reached at ${me.phone}.` : "";

  if (call.stage === "done") return next;

  // A recorded menu: the key that reaches a person.
  const key = menuKey(heard);
  if (key) return say(`[presses ${key}]`);

  // A voicemail greeting: one short message, then the call ends.
  if (has(t, /\bafter the (tone|beep)\b|\bat the (tone|beep)\b|\bvoice ?mail\b|\bmailbox\b|\brecord your message\b|\bleave (a|your) (name|message|number)\b|\b(can'?t|cannot|unable to|not available to) (take|come to|answer) (your call|the phone)\b/)) {
    return say(`Hello, this is an automated assistant with a message on behalf of ${full || name}, about the application for ${role}.${callback || " The number is on the application."} Thank you.`, { stage: "done", outcome: "message" });
  }
  // No recording, please: the call ends there.
  if (has(t, /\b(don'?t|do not|didn'?t) (want|consent|agree)[^.?!]{0,30}\brecord|\bstop recording|\bno recording|\b(i )?(don'?t|do not) consent\b|\brather (it )?(wasn'?t|not be) recorded/)) {
    return say(`Of course. I'll end the call now.${callback} Thank you.`, { stage: "done", outcome: "no_consent" });
  }
  // Wrong number: apologize briefly and end immediately.
  if (has(t, /\b(wrong number|you have the wrong|no one by that name|not a business|this is a private|personal (line|number))\b/)) {
    return say("Apologies for the mix-up. Have a good day.", { stage: "done", outcome: "declined", wrongNumber: true });
  }
  // Asked what it is, at any point: it says so again, plainly.
  if (has(t, /\b(are you (a |an )?(robot|ai|bot|machine|real|recording|human|person|automated)|is this (a |an )?(robot|ai|bot|recording|real person|automated)|who (is|am i) (this|speaking|talking))\b/)) {
    return say(`I'm an automated assistant calling on behalf of ${name}; I'm not ${name}. I can pass anything on, or ${name} can call you directly.`);
  }
  // Taken for the applicant: never. Said plainly.
  if (name !== "the applicant" && has(t, new RegExp(`\\b(?:is this|are you|is that|am i (?:speaking|talking) (?:to|with)|speaking (?:to|with)) ${name.toLowerCase().replace(/[^a-z0-9' -]/g, "")}\\b`))) {
    return say(`No, I'm not ${name}. I'm the automated assistant calling on ${name}'s behalf.`);
  }
  // Who it is for: the name and the job, in one line; not the whole introduction again.
  if (has(t, /\bwho (?:are you|is this|did you say you'?re|you'?re) calling (?:for|about)|calling (?:for|about|on behalf of) who(?:m)?\b|on behalf of who(?:m)?|who did you say\b/)) {
    return say(`For ${full || name}, about the application for ${role}.${call.stage === "front" ? " Is the hiring manager available?" : ""}`);
  }
  // Asked to say it again: the last thing, shorter, never the whole opening over.
  if (has(t, /\b(say (that|it) again|repeat (that|it)|come again|didn'?t (catch|hear) (that|you)|what was that|pardon( me)?\??$|sorry\?+$|can you repeat|one more time)\b/)) {
    if (call.stage === "front") return say(`Sure. I'm an automated assistant calling for ${name} about the application for ${role}. Is the hiring manager available?`);
    const last = [...call.lines].reverse().find((l) => l.who === "assistant")?.said ?? "";
    const short = last.split(/(?<=[.?!])\s+/).filter((x) => !/^(Thanks for taking the call|Great, thank you|Thanks for your time|Thanks so much|Hi, I'm an automated assistant)/.test(x));
    return say(short.length && short.length <= 2 ? `Sure. ${short.join(" ")}` : `Sure. ${full || name}'s application for ${role} is in, and ${name} would welcome an interview. Is there a time that works?`);
  }
  // Is this a sales call? No: one plain sentence, and back to the point.
  if (has(t, /\b(sales|selling|solicit\w*|telemarket\w*|vendor|trying to sell)\b/)) {
    return say(call.stage === "front" ? `No, nothing to sell. It's about a job application for ${role}. Is the hiring manager available?` : `No, nothing to sell. It's about ${full || name}'s application for ${role}.`);
  }
  // Which job is it about, or did the application come in.
  if (has(t, /\b(which|what) (position|job|role|opening|posting)\b/)) {
    return say(`${job.title ? `The ${job.title} position` : "The open position"}${job.company ? ` at ${job.company}` : ""}${job.location ? `, ${String(job.location).split(",")[0]}` : ""}.`);
  }
  if (has(t, /\b(did|has) (he|she|they|your (client|person)) (apply|applied|already applied)|is the application (in|submitted|complete)|have (you|they) applied\b/)) {
    return say(`Yes, the online application is in${full ? `, under ${full}` : ""}.`);
  }
  // Whose application it is: the name as it stands on the application.
  if (has(t, /\b(what'?s|what is|what was|can i (get|have)|give me) (the|his|her|their|your) (full )?name|who applied|whose application|name on the application|under what name|what name (is it|should i look)\b/)) {
    return say(full ? `The name on the application is ${full}.` : "The name is on the application; it can be confirmed with a call back.");
  }
  // No, or not interested.
  if (has(t, /\b(not interested|no thank|don'?t call|do not call|stop calling|remove (us|this number)|we'?re not hiring|position (is|has been) filled|no longer (open|hiring))\b/)) {
    const dnc = has(t, /\b(don'?t call|do not call|stop calling|remove (us|this number)|take us off)\b/);
    return say(pick(["Understood. Thank you for your time.", "Okay, thanks for letting me know. Have a good day."]), { stage: "done", outcome: "declined", doNotCall: dnc || Boolean(call.doNotCall) });
  }
  // Referred to recruiting/HR email or separate recruiting line.
  if ((heardEmail || heardPhone) && has(t, /\b(email|send|reach out|contact|call|recruiting|hr|human resources|hiring)\b/)) {
    const target = heardEmail ?? heardPhone;
    return say(`Thank you, I'll pass ${target} along to ${name} right away. Have a good day.`, { stage: "done", outcome: "callback", department: "recruiting" });
  }
  // Apply-online-only brush-off.
  if (has(t, /\b(apply|applications?) (are |is )?(only )?(online|on the website|through the (site|website|portal))|just apply online|we don'?t take calls\b/)) {
    return say("Thanks. The online application is already in; this was just to make sure it reached the right person. Have a good day.", { stage: "done", outcome: "no_manager" });
  }
  // One of the open times picked by its day or its place in the list: said
  // back in full before it counts; where two fit, asked which.
  {
    const zone = setup.zone ?? "America/New_York";
    const pick = pickedSlot(heard, setup.slots, zone);
    if (pick && "one" in pick) {
      return say(`Great: ${sayWhen(new Date(pick.one.start), zone)}. ${name} will confirm it with you directly. Who should ${name} ask for?`, { stage: "close", outcome: "spoke", agreed: pick.one.start, holding: false });
    }
    if (pick && "several" in pick) {
      const clock = new Intl.DateTimeFormat("en-US", { timeZone: zone, hour: "numeric", minute: "2-digit" });
      return say(`Which time that day: ${pick.several.map((x) => clock.format(new Date(x.start))).join(" or ")}?`, { stage: "manager", holding: false });
    }
  }
  // A time is offered: agreed only where it is one of the owner's open times.
  const timeTalk = has(t, /\b(come (in|by)|stop (in|by)|interview|meet|see (him|her|them)|works? for|how about|what about)\b/) && has(t, /\b(mon|tues|wednes|thurs|fri|satur|sun)day|tomorrow|today|\d{1,2}(:\d{2})? ?(am|pm|a\.m|p\.m)|morning|afternoon\b/);
  if (timeTalk) {
    const zone = setup.zone ?? "America/New_York";
    const now = setup.now ? new Date(setup.now) : new Date();
    const when = spokenTime(heard, zone, now);
    const slot = slotFor(when, setup.slots);
    if (slot) return say(vary([`That works. ${name} will confirm it with you directly. Who should ${name} ask for?`, `Great, that works. ${name} will confirm it with you directly. Who should ${name} ask for?`]), { stage: "close", outcome: "spoke", agreed: slot.start, holding: false });
    if (when) return say(vary([`That time isn't one ${name} has open, I'm afraid. ${offer()}`, `Sorry, that time isn't open for ${name}. ${offer()}`]), { stage: "manager", holding: false });
    // One question a turn: the open times, or (with none) how to settle one.
    return say(call.openTimes ? offer() : `${name} will confirm a day and time with you directly. What's the best way to reach you?`, { stage: "manager", holding: false });
  }

  // On hold: the next voice is a new person, who did not hear the opening.
  // One short line says what is calling, then the case.
  if (call.holding) {
    if (has(t, /\b(not (in|here|available)|out (today|right now|of the office)|gone for the day|off today|on (break|lunch)|in a meeting)\b/)) {
      return say(`No problem. When would be a good time to reach the hiring manager?${callback}`, { stage: "close", outcome: "callback", holding: false });
    }
    if (call.pitched) {
      return say(`Hi, ${disclosure(me).replace(/^this is/, "I'm")}, following up on ${full || name}'s application for ${role}. Would there be a time for an interview?`, { stage: "manager", holding: false, transferCount: (call.transferCount ?? 0) + 1 });
    }
    return say(pitch(`Hi, ${disclosure(me).replace(/^this is/, "I'm")}. `), { stage: "manager", pitched: true, holding: false, transferCount: (call.transferCount ?? 0) + 1 });
  }

  // The last thing the assistant asked, for picking the thread back up.
  const lastAsked = [...call.lines].reverse().find((l) => l.who === "assistant")?.said.split(/(?<=[.?!])\s+/).filter((x) => x.endsWith("?")).at(-1) ?? null;
  /** The first of these not said yet in this call. */
  const fresh = (options: string[]) => options.find((o) => !spokenAlready.has(o)) ?? null;

  if (call.stage === "front") {
    // "Hello?" after the opening: they did not catch it. The point again in one line, not the introduction.
    if (has(t, /^(?:hello|hi|yes|yeah|hello\?? hello)[?.!]*$/)) {
      const back = fresh([`Hi. It's about ${full || name}'s application for ${role}. Is the hiring manager available?`, `Yes, hi. Could I speak with the hiring manager, about ${full || name}'s application?`]);
      if (back) return say(back);
    }
    if (has(t, /\b(speaking|this is (he|she|him|her|the manager)|i'?m the (hiring |store |general )?manager|that'?s me|you'?ve got (him|her)|how can i help)\b/)) return say(pitch(), { stage: "manager", pitched: true });
    if (has(t, /\b(hold on|one (moment|second|sec)|let me (get|grab|transfer|check)|transferring|i'?ll (get|grab|transfer)|just a (moment|minute|sec))\b/)) {
      const dept = /\b(hr|human resources|recruit)/i.test(t) ? "recruiting" : call.department ?? null;
      return say("Thank you, I'll hold.", { holding: true, department: dept });
    }
    if (has(t, /\b(not (in|here|available)|out (today|right now|of the office)|busy|with a customer|in a meeting|gone for the day|off today|on (break|lunch))\b/)) {
      return say(`No problem. When's a good time to reach the hiring manager?${callback}`, { stage: "close", outcome: "callback" });
    }
    // What is it about: said in one sentence, and the manager asked for again.
    if (has(t, /\b(what'?s|what is) (it|this|the call) (about|regarding|in regards? to|concerning)|regarding what|what'?s this for|can i (ask|tell (them|him|her)) what (it|this)|may i ask what\b/)) {
      return say(`It's about the online application for ${role}${full ? `, under ${full}` : ""}. Is the hiring manager available?`);
    }
    if (has(t, /\b(take a message|leave a message)\b/)) {
      return say(`Sure. It's about the online application for ${role}${full ? `, under ${full}` : ""}.${callback || " The number is on the application."} Thank you.`, { stage: "close", outcome: "message" });
    }
    // Anyone who keeps talking after the opening is treated as the person to talk to.
    return say(pitch(), { stage: "manager", pitched: true });
  }

  if (call.stage === "manager") {
    // Mid-call transfer to another person (e.g., HR -> hiring manager): hold cleanly without dropping to close.
    if (has(t, /\b(let me (get|grab|transfer)|transferring|i'?ll (get|grab|transfer))\b/)) {
      const dept = /\b(hr|human resources|recruit)/i.test(t) ? "recruiting" : call.department ?? null;
      return say("Thank you, I'll hold.", { holding: true, department: dept });
    }
    // Asked to wait: it waits, and does not start over when they are back.
    if (has(t, /^(hold on|hang on|one (moment|second|sec|minute)|just a (moment|minute|sec|second)|give me a (moment|minute|second|sec)|bear with me)\b/)) return say(fresh(["Of course, take your time.", "Sure, no rush.", "Of course."]) ?? "Sure.");
    // A yes to the interview: the open times, once; asked which, after that.
    const affirm = /^(?:yes|yeah|yep|sure|okay|ok|of course|absolutely|definitely|certainly)\b[ ,.!]*(?:(?:we|i) (?:could|can) do that|that (?:would|could|should) work|sounds good|why not|let'?s do (?:it|that)|happy to)?[.!]*$/;
    if (has(t, affirm) && lastAsked && /\binterview|\bmeet\b|a time\b|time that works|time this week/i.test(lastAsked)) {
      const next = fresh([offer(), call.openTimes ? "Which of those suits you best?" : "What's the best way to reach you?"]);
      if (next) return say(next);
    }
    // A sound that keeps the floor with the assistant ("mm-hmm", "go ahead"),
    // or both talking at once ("sorry, go ahead"): the thread picked up where
    // it was, in a few words, never started over.
    if (has(t, /^(?:uh[- ]?huh|mm[- ]?hm+|mhm|right|okay,? go on|go on|go ahead|i'?m listening|sorry,? (?:go ahead|you go|you go ahead|you were saying\??)|you go ahead|no,? (?:please,? )?go ahead)[.!?]*$/) && lastAsked) {
      const back = fresh([`Sure. ${lastAsked}`, `Thanks. ${lastAsked}`, `So, ${lastAsked.replace(/^./, (c) => c.toLowerCase())}`]);
      if (back) return say(back);
    }
    // Still looking at applications: thanked, and left there.
    if (has(t, /\b(still (reviewing|going through|looking at|sorting)|haven'?t (looked|reviewed|gotten to|got to)|in (the )?process of reviewing|early in the process)\b/)) return say(`Understood, thank you.${callback} Have a good day.`, { stage: "done", outcome: "spoke" });
    // Call back another time: passed on, never promised.
    if (has(t, /\b(call (back|again)|try (back|again)|ring back) (later|tomorrow|next week|this afternoon|in the morning|on \w+day|after \d)/)) return say(`Thanks, I'll let ${name} know.${callback} Have a good day.`, { stage: "done", outcome: "callback" });
    // The best way to reach the applicant: the number on the profile, where there is one.
    if (has(t, /\b(best|good) (number|way) to (reach|call|contact)|(his|her|their) (phone )?number|how (can|do) (i|we) (reach|contact|get hold of)\b/)) return say(me.phone ? `${name} can be reached at ${me.phone}.` : "The number is on the application.");
    if (has(t, /\b(when|how soon) (can|could|would) (he|she|they|you) start|\b(can|could|would) (he|she|they) start\b|start date|available to start\b/)) return say(me.earliest_start ? `Available to start ${/^(two|2) weeks?$/i.test(me.earliest_start.trim()) ? "with two weeks' notice" : me.earliest_start.trim()}.` : vary([`${name} can confirm the start date directly.`, `The start date is best confirmed with ${name} directly.`]));
    if (has(t, /\b(availab|what (days|hours|shifts)|weekends?|nights?|evenings?|open availability)\b/)) return say(me.availability ? `${me.availability.trim().replace(/^./, (c) => c.toUpperCase())}.` : vary([`${name} can go through the schedule directly.`, `Best to go through the schedule with ${name} directly.`]));
    // Only a fact the person confirmed (dial.server.ts leaves the rest empty).
    if (has(t, /\b(authori[sz]ed to work|work authori[sz]ation|eligible to work|legally (work|able))\b/)) return say(/^(yes|true)$/i.test(String(me.work_authorized ?? "").trim()) ? "Yes, authorized to work in the US." : vary([`${name} can answer that directly.`, `That's one for ${name} to answer directly.`]));
    if (has(t, /\b(when|what time|what day).{0,30}\b(come in|interview|meet|free|available)\b|when (is|are) (he|she|they) free\b/)) return say(offer());
    if (has(t, /\b(send|email|drop off|bring).{0,20}\b(resume|cv)\b|have (him|her|them) (call|come|email)\b/)) return say(`I'll pass that on to ${name} today. Thanks for your time.`, { stage: "done", outcome: "spoke" });
    if (has(t, /\b(we'?ll (be in touch|call|review|look)|i'?ll (take a look|look (it|for it) up|pull (it|the application))|thanks for calling|okay,? thank)\b/)) return say(`Thank you, that's much appreciated.${callback} Have a good day.`, { stage: "done", outcome: "spoke" });
    // A question about the person that only the person should answer.
    // Said a different way each time it comes up: the same sentence is not said twice in a call.
    if (has(t, /\?|\b(tell me|why|what|how|describe|experience|salary|pay|wage)\b/)) {
      const ways = [`That one deserves a proper answer in person from ${name}. Is there a time this week for an interview?`, `That deserves a proper answer in person, from ${name}. Could we set up an interview?`, `${name} would want to give that a proper answer in person as well. Would an interview this week work?`, `That is ${name}'s to answer, in person. What day would suit for an interview?`];
      return say(vary(ways));
    }
    return say("Thanks. Is there a good time to come in, or someone to follow up with?", { stage: "close", outcome: "spoke" });
  }

  // close
  // Asked to promise the time is settled: it is the applicant's to confirm, said once, plainly.
  if (call.agreed && has(t, /\b(will (he|she|they) (be there|make it|come|show)|(he|she|they)'?ll (definitely |for sure )?(be there|make it|come|show)|is (that|it) (confirmed|set|final|definite)|can you (confirm|guarantee|promise)|for sure|definitely (be|come))\b/)) {
    const once = fresh([`${name} will confirm it with you directly.`, `That's for ${name} to confirm with you directly.`]);
    if (once) return say(once);
  }
  return say(`Thanks so much.${callback} Have a good day.`, { stage: "done", outcome: next.outcome ?? "spoke" });
}

/** The call as a record: what it was for, how it ended, and every line of it. */
export function transcript(call: Call, job: CallJob): string {
  return [`${job.company ?? "An employer"} - ${job.title ?? "a job"}${job.location ? ` (${job.location})` : ""}`, `Outcome: ${call.outcome ?? "unfinished"}`, "", ...call.lines.map((l) => `${l.who === "assistant" ? "ASSISTANT" : "THEM"}: ${l.said}`)].join("\n");
}
