// The final Submit: what may happen right before it is pressed, and what an
// application is filed as once it has been.
//
// Two Workday applications went to their employer twice on 28 Nov. Submit
// was pressed, the page then said "page is loaded", that was read as the
// form refusing, the posting was filed as an error, and the next change to
// this program offered it again. The rule kept here: once the final Submit
// has been pressed, nothing but the employer's own confirmation makes it
// "applied", and nothing at all makes it "try again" — except the form
// itself refusing the press on its fields, with the form still standing.
// Every other ending (a timeout, a crash, a page closed or gone elsewhere,
// a page still loading, a human check, a code by email, a runner killed)
// is "sent, unconfirmed": held for the person, never sent again from here.
//
// And the press is written down before it happens (begin_submit, migration
// 20261129090000; on a database without it, help_reason 'submitting' on the
// row in hand), so what a killed runner left is told apart: pressed, or
// not. Right before the press the switch and the day's cap are asked again:
// switched off, or the cap used, and the button is not pressed and the
// posting goes back to the queue as it was.
//
// Pure: apply.mjs and agent.mjs ask these; unit.mjs checks them.

/** What begin_submit (or the fallback in apply.mjs) may answer. */
export const VERDICTS = ["go", "stopped", "cap", "pressed", "gone", "unknown"];

/** The marker on a row in hand whose Submit is being pressed (no migration). */
export const PRESSING = "submitting";

/** begin_submit's answer as one of VERDICTS: anything unexpected is "unknown". */
export function verdictOf(answer) {
  const v = Array.isArray(answer) ? answer[0] : answer;
  const s = typeof v === "string" ? v : v && typeof v === "object" ? Object.values(v)[0] : null;
  return VERDICTS.includes(s) ? s : "unknown";
}

/** Whether a database error says begin_submit is not there (an older database). */
export function rpcMissing(message) {
  return /\bDB 404\b|PGRST202|Could not find the function/i.test(String(message ?? ""));
}

/**
 * The fallback's verdict where begin_submit is not there: the same order of
 * questions, from what was read one by one (not atomic between lanes; the
 * claim's own count holds the cap there).
 */
export function fallbackVerdict({ watched, autopilot, cap, pressedToday, marked }) {
  if (watched && autopilot === undefined) return "unknown";
  if (watched && autopilot !== true) return "stopped";
  // apx/perf: Infinity is "no personal limit" (daily_cap NULL, migration 20261206140000); null or NaN is still unknown.
  const c = cap === null || cap === undefined ? NaN : Number(cap);
  const n = Number(pressedToday);
  if (Number.isNaN(c) || !Number.isFinite(n)) return "unknown";
  if (n >= c) return "cap";
  if (marked === undefined || marked === null) return "unknown";
  return marked ? "go" : "gone";
}

const HELD_WHY = {
  stopped: "autopilot was switched off before Submit was pressed",
  cap: "today's daily cap was reached before Submit was pressed",
  unknown: "whether Submit may be pressed could not be read from the database",
  stopping: "the run was told to stop (its browser closed) before Submit was pressed",
};

/**
 * What a posting becomes when its Submit is not pressed. Stopped, capped or
 * unreadable: back in the queue as it was, not an attempt spent, never
 * counted as sent. Pressed before, or no longer in this run's hands: left
 * as the database has it (another writer's record is not written over),
 * and never pressed.
 */
export function heldOutcome(verdict, where = "form") {
  if (verdict === "pressed") {
    return {
      status: "needs_help", help_reason: "unconfirmed", heldAtSubmit: verdict,
      note: `Submit on this ${where} was pressed before, so it was not pressed again. It may be with the employer; it is not sent again from here.`,
    };
  }
  if (verdict === "gone" || verdict === "abandoned") {
    return { status: "queued", heldAtSubmit: verdict, noPatch: true, note: `Not pressed: the posting was no longer in this run's hands at the Submit button (${verdict}).` };
  }
  return {
    status: "queued", help_reason: null, heldAtSubmit: verdict,
    note: `Held at the Submit button, not pressed: ${HELD_WHY[verdict] ?? HELD_WHY.unknown}. Nothing was sent; the posting is back in the queue as it was.`,
  };
}

/**
 * What an application is filed as, given whether its final Submit was
 * pressed. Not pressed: as it ended. Pressed: applied only on the
 * employer's confirmation; refused by the form on its fields (formRefused,
 * the form still standing) as it ended, so it can be put right and sent;
 * anything else is sent and unconfirmed, with what was seen kept in the
 * note.
 */
export function settleAfterPress(outcome, pressed) {
  const o = outcome ?? { status: "needs_help", help_reason: "error", note: "no outcome" };
  if (!pressed || o.heldAtSubmit) return o;
  if (o.status === "applied") return o;
  if (o.status === "needs_help" && o.help_reason === "unconfirmed") return o;
  if (o.formRefused === true && o.status === "needs_help") return o;
  const was = `${o.status}${o.help_reason ? `/${o.help_reason}` : ""}`;
  const said = String(o.note ?? o.skip_reason ?? "").replace(/\s+/g, " ").trim().slice(0, 220);
  return {
    status: "needs_help",
    help_reason: "unconfirmed",
    filled: o.filled,
    afterPress: was,
    note:
      `Submit was pressed, and what followed was not a confirmation (${was}${said ? `: ${said}` : ""}). ` +
      "It may be with the employer, so it is not sent again from here. Look for a receipt, or open it to finish by hand.",
  };
}

/**
 * What a row a stopped run left "being applied to" is set to: pressed (the
 * mark written before the press) is sent and unconfirmed, set out for the
 * person and never sent again from here. Not pressed: where the database
 * keeps the mark (markKept: jobs.submitted_at, migration 20261129090000,
 * written before every press, and taken off again only when it is certain
 * no click followed), no mark means no Submit was pressed, so the posting
 * goes back to the queue, its attempt counted (three at most, as any).
 * Without the mark, whether it was pressed is not known: interrupted, set
 * out for the person, as before.
 */
export function leftInHand(row, { markKept = false } = {}) {
  const pressed = Boolean(row?.submitted_at) || row?.help_reason === PRESSING;
  if (!pressed && markKept) {
    return {
      status: "queued", help_reason: null,
      last_error: "The run working on this stopped before its Submit was pressed (no press is on record), so it was offered again.",
    };
  }
  return pressed
    ? {
        status: "needs_help", help_reason: "unconfirmed",
        last_error: "The run working on this stopped after its Submit was pressed and before any confirmation was seen. It may be with the employer, so it is not sent again from here. Look for a receipt in the mailbox or on the employer's portal.",
      }
    : {
        status: "needs_help", help_reason: "interrupted",
        last_error: "The run working on this stopped before it finished, and whether the application was sent is not known. Look for a receipt in the mailbox or on the employer's portal before applying again.",
      };
}

/**
 * A button that sends the application, by its words. advanceStep presses
 * "next" buttons without asking anybody, so one of these is never pressed
 * there: only through the Submit gate.
 */
export function finalWords(words) {
  // apx/ats (QA-D4): the words as a person reads them, punctuation and arrows aside ("Submit ›", "Submit."), and any
  // button whose words include "submit" ("Submit and Continue", "Review and Submit") is final: pressed only through
  // the Submit gate. A gated press that was only a step costs a mark; an ungated final press costs the safeguards.
  const w = String(words ?? "").replace(/[\u2190-\u21ff\u2039\u203a\u00ab\u00bb\u25b6\u25ba>.,!?:;()[\]"'*]+/g, " ").replace(/\s+/g, " ").trim();
  return /^(submit|submit (my |your |the )?application|send (my |your )?application|finish( application)?|complete (my |your )?application|apply)$/i.test(w) || /\bsubmit\b/i.test(w);
}

/**
 * Field-level words: what a form says about a box it will not take. Only
 * this, with the form still standing where it was, is read as the form
 * refusing a press.
 */
export const FIELD_REFUSAL = /required|is invalid|not valid|please (enter|select|complete|answer|provide|choose|fill)|must (be|have|contain)|cannot be (blank|empty)|need to add|missing|too (long|short)|format/i;

/** Counted for the round's last lines: pressed, and held at the button by STOP or by the cap. */
export function gateSummary(counts, pressedAt, stopSeenAt) {
  const before = stopSeenAt ? [...pressedAt.values()].filter((t) => t < stopSeenAt).length : 0;
  return (
    `submit gate: ${counts.pressed ?? 0} pressed (each written down before the press); ` +
    `prevented by STOP ${counts.stopped ?? 0} (not pressed, back in the queue); ` +
    `held by the daily cap ${counts.cap ?? 0}; held unread ${counts.unknown ?? 0}; ` +
    `${stopSeenAt ? `already committed to the employer before STOP ${before}` : "no STOP seen"}`
  );
}

/**
 * The mark on a stop filed as an error by a run that knew its Submit had
 * not been pressed. An error without it is from before the press was
 * written down, and is offered again only when its own words show the stop
 * came before any Submit (PRE_PRESS).
 */
export const NOT_PRESSED = "[Submit not pressed]";
/** Words of a stop that came before any Submit: no form reached, no button found, the page never opened. */
const PRE_PRESS = /no submit button found|never reached an application form|no next or submit button|net::err_|page\.goto|nothing was submitted|did not submit|stopped before clicking/i;
/** Words that say a Submit was, or may have been, pressed. */
// apx/ats (QA-D5): an employer's words that an application went ("Application submitted successfully", "Thank you
// for applying", "Your application has been received") are evidence it may have been sent, mark or no mark.
const PRESS_WORDS = /pressed submit|clicked submit|submit was pressed|resubmit|(was|been|and) submitted|page (is |has )?(now )?(loaded|loading)|gave up after|application (was |has been )?(successfully )?(submitted|received|sent)|submitted successfully|successfully submitted|thank you for (applying|your application|submitting)/i;
/** Negations that contain "submitted" without a press. */
const NOT_SUBMITTED = /nothing (was|has been) submitted|not (been )?submitted|did not submit/i;

/** Whether anything on a record says its Submit was, or may have been, pressed. */
export function pressEvidence(row) {
  if (!row) return true;
  if (row.submitted_at || row.applied_at || row.confirm_state || row.confirmed_at) return true;
  if (row.help_reason === "unconfirmed" || row.help_reason === "interrupted" || row.help_reason === PRESSING) return true;
  const note = String(row.last_error ?? "");
  if (note.includes(NOT_PRESSED)) return false;
  return PRESS_WORDS.test(note.replace(NOT_SUBMITTED, ""));
}

/**
 * Whether a parked posting may be offered again after a change to the
 * applying code (apply.mjs requeueStaleParked). Only a stop with nothing on
 * its record saying Submit was or may have been pressed; and an error only
 * with the mark of a run that knew it had not been pressed, or the words of
 * a stop that came before any Submit.
 */
export function mayOfferAgain(row) {
  if (pressEvidence(row)) return false;
  if (row.help_reason === "error") {
    const note = String(row.last_error ?? "");
    return note.includes(NOT_PRESSED) || PRE_PRESS.test(note);
  }
  return true;
}

/**
 * Whether a posting parked as an error was in fact submitted and then left
 * by the page: the note is a screen reader's word that another page opened
 * ("Search for Jobs page is loaded"), read after Submit as a refusal. Such
 * a posting may be with the employer; it is never offered again.
 */
export function sentPerhaps(job) {
  return String(job?.help_reason ?? "") === "error" && /\bpage (is |has )?(now )?(loaded|loading)\b/i.test(String(job?.last_error ?? ""));
}

/** Whether a posting waiting on an emailed link or code may be tried again (apply.mjs requeueAwaitingMail). */
export function mayRetryMail(row) {
  return row?.help_reason === "email_verification" && !pressEvidence(row);
}

// ---------------------------------------------------------------------------
// Found already with the employer.
//
// A posting's page that says "you have already applied" is filed as applied:
// the application is with them, whichever run, or the person, sent it. This
// round sent nothing, so the record says so (jobs.apply_mode, read by every
// report through reporting.mjs sentBy): it is never counted as an
// application this engine sent.
// ---------------------------------------------------------------------------
/** The note the applier files when the employer's page says an application is already there. */
export const ALREADY_APPLIED_NOTE = "already applied previously";
/** jobs.apply_mode for such a posting. */
export const FOUND_APPLIED = "found_applied";
/** Whether an outcome is that: applied, by the page's own word that one was there before. */
export function foundAlreadyApplied(outcome) {
  return outcome?.status === "applied" && String(outcome?.note ?? "") === ALREADY_APPLIED_NOTE;
}
