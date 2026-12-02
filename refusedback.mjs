// cl/ans (closure, Priority 3): postings the form refused over its own required questions and that were filed
// help_reason "error" (apply.mjs: the form's notices joined with " | ", the form still standing, so nothing went and
// the press came off the record: submitgate.mjs, apply.mjs `formRefused` clears submitted_at). They were outside the
// Resolve All pass; this reads them INTO it: the questions the notices name, as the "stopped on:" note the pass reads.
//
// Strict on purpose: every notice must be a question's own label (it ends in "?", or reads as an open-ended written
// question), optionally marked required. A notice that is not (a phone format, a program error, a bare "This field is
// required") leaves the posting where it is. Pure; no I/O.
import { writtenQuestion } from "./answerpath.mjs";

const REQUIRED_TAIL = /\s*(?:\*|\(required\)|-?\s*(?:this (?:field|question) )?is required\.?|-?\s*required\.?|is a required (?:field|question)\.?|please (?:answer|complete) this (?:field|question)\.?)\s*$/i;

/** The questions a refused form's notices name: [label, ...], or null where any notice is not one. */
export function refusedQuestionsOf(note) {
  const s = String(note ?? "").trim();
  if (!s || s.length > 300 || /\[the same again after a retry|stopped (?:before clicking|on):|Submit was pressed|may have gone through|not sent again/i.test(s)) return null;
  const parts = s.split(/\s+\|\s+/).map((x) => x.trim()).filter(Boolean);
  if (!parts.length || parts.length > 5) return null;
  const out = [];
  for (const raw of parts) {
    let q = raw;
    for (let i = 0; i < 3 && REQUIRED_TAIL.test(q); i++) q = q.replace(REQUIRED_TAIL, "").trim();
    // A notice cut at the note's 300 characters is never read as a whole question.
    if (q.length < 8 || q.length > 240) return null;
    if (!(/\?$/.test(q) || writtenQuestion(q))) return null;
    if (/[<>{}]|https?:|error|exception|undefined|null|timeout|failed/i.test(q)) return null;
    out.push(q.replace(/[;|[\]]/g, ","));
  }
  return [...new Set(out)];
}

/** The posting as the pass reads it: its questions as a "stopped on:" note, marked as one of these; null where it is not. */
export function refusedIntoPass(job) {
  if (!job || job.status !== "needs_help" || job.help_reason !== "error") return null;
  if (job.applied_at || job.confirm_state || job.confirmed_at || job.submitted_at || job.send_hold) return null;
  const qs = refusedQuestionsOf(job.last_error);
  if (!qs?.length) return null;
  return { ...job, last_error: `stopped on: ${qs.join("; ")}`, refusedForm: true, noteAsFiled: job.last_error };
}

/** The re-offer mark written on one released this way: released once only (a second refusal stays with the person). */
export const REFUSED_KEY = "refused-written";
