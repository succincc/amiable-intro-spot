/**
 * framegone.mjs: a frame that went away while the program read it, before
 * any Submit was pressed (apx/ats, 1 Dec 2026).
 *
 * iCIMS opens its application in a frame it reloads after its first step;
 * a read of the old frame throws "frame.$$: Frame was detached" (Playwright),
 * and the posting was filed as an error, the round's "program defect"
 * (other lane, 1 Dec 09:05 ET: employer-31750). Nothing on the employer's
 * side refused anything: the page simply moved under the read.
 *
 * Before any press, such a throw puts the posting back in the queue once,
 * its attempt spent (so the claim's three attempts still bound it), with a
 * note that says so. Met again on the next try, it is filed as the error it
 * is. After a press it is never this: settleAfterPress files it as sent and
 * unconfirmed, as before. Pure.
 */
export const FRAME_GONE = /frame (was )?detached|execution context was destroyed|target (page, context or browser )?(has been )?closed/i;
export const FRAME_GONE_NOTE = "The page was redrawn while it was read (a frame went away mid-step); nothing was pressed. Requeued to apply.";

/** The outcome for a throw while applying, or null to file it as an error. Pure. */
export function frameGoneOutcome(err, { pressed = false, job = null } = {}) {
  if (pressed) return null;
  const msg = String(err?.message ?? err ?? "");
  if (!FRAME_GONE.test(msg)) return null;
  if (String(job?.last_error ?? "").startsWith(FRAME_GONE_NOTE)) return null;
  return { status: "queued", note: FRAME_GONE_NOTE };
}
