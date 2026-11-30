// A portal's sign-in step drawn with nothing to type into yet.
//
// Workday's "Create Account/Sign In" step (the first of six) opens on a
// chooser: Sign in with Apple, Google, LinkedIn — and "Sign in with email",
// which draws the email and password boxes only when pressed. Its title is
// the posting's, not "Sign In", and its language picker (a button that opens
// a list) counts as a field. So the wall test, which asked for no field at
// all and a title saying sign in, passed it by, and the round reported "no
// submit button found after filling 0 fields": 16 claims in 16 rounds on
// 30 Nov (production lane logs, workday@0..2of3), each with the way through
// printed in its own note.
//
// The step is told by the page's own words: the progress bar's current step
// naming the account step, or a heading that says Sign In / Create Account
// with a way in by email on the same screen. Never by a third party's
// button: those stay unpressed (ensureAccount's own guard).

const TITLE_WALL = /sign ?in|log ?in|create account/i;
const STEP_WALL = /\bcreate (an )?account\b|\bsign[\s-]?in\b|\blog[\s-]?in\b/i;
const HEADING_WALL = /^(sign[\s-]?in|log[\s-]?in|create (an )?account)$/i;
const THIRD_PARTY = /google|linkedin|apple|facebook|microsoft|github|okta|indeed|sso|single[- ]sign/i;
const EMAIL_WAY =
  /^(sign|log)\s*(in|up)?\s*(with|using)\s+e-?mail$|^(continue|proceed|use)\s+(with\s+|using\s+)?e-?mail$/i;

const plain = (t) => String(t ?? "").replace(/\s+/g, " ").trim();

/**
 * Whether what was read of a screen is an account step with no box drawn.
 * `seen`: { title, step, headings[], buttons[], boxes } as readSignInStep
 * returns it. Returns the reason ("title", "step", "heading") or "".
 */
export function signInStepShape(seen) {
  if (!seen) return "";
  // Boxes to type into make it a form, read and filled as one.
  if (Number(seen.boxes ?? 0) > 0) return "";
  if (TITLE_WALL.test(plain(seen.title))) return "title";
  const step = plain(seen.step);
  if (step && STEP_WALL.test(step)) return "step";
  const emailWay = (seen.buttons ?? []).some((b) => {
    const t = plain(b);
    return t && !THIRD_PARTY.test(t) && EMAIL_WAY.test(t);
  });
  if (emailWay && (seen.headings ?? []).some((h) => HEADING_WALL.test(plain(h)))) return "heading";
  return "";
}

/** Reads the screen for signInStepShape: words and counts only. */
export async function readSignInStep(page) {
  return await page
    .evaluate(() => {
      const shown = (e) => {
        const r = e.getBoundingClientRect();
        return r.width > 0 && r.height > 0;
      };
      const text = (e) => (e.innerText || e.value || e.getAttribute("aria-label") || "").replace(/\s+/g, " ").trim();
      const step = document.querySelector('[data-automation-id="progressBarActiveStep"], [aria-current="step"]');
      return {
        title: (document.title ?? "").slice(0, 80),
        step: step ? text(step).slice(0, 80) : "",
        headings: Array.from(document.querySelectorAll("h1, h2, h3, [role=heading]")).filter(shown).map(text).filter(Boolean).slice(0, 12),
        buttons: Array.from(document.querySelectorAll("button, a, [role=button], input[type=button], input[type=submit]"))
          .filter(shown)
          .map(text)
          .filter((t) => t && t.length < 40)
          .slice(0, 60),
        boxes: Array.from(
          document.querySelectorAll(
            "input:not([type=hidden]):not([type=submit]):not([type=button]):not([type=image]):not([type=reset]):not([type=checkbox]):not([type=radio]), textarea, select",
          ),
        ).filter(shown).length,
      };
    })
    .catch(() => null);
}
