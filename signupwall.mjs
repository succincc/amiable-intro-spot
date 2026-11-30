/**
 * A sign-up page standing where an application should be.
 *
 * 30 Nov (apply.yml run 46350529657, lane "none"): two postings on one
 * third-party careers site, each "Apply now" opening a job board's own
 * page, "/sign-up", headed "Sign up to apply to remote jobs on the #1
 * remote work board": a username box, an email box, "Already a member?
 * Log in". The applier typed into it, found no Submit, and filed each as
 * "No submit button found", counted as this program's to fix. It is the
 * board's wall: applications there are taken only from an account on it,
 * and no account is made on a job board for the person. Said as that, the
 * posting is the person's to open, nothing is typed into the board's form,
 * and two such answers from one employer rest it (apply.mjs, "only from a
 * signed-in account").
 *
 * Told by the page's own shape alone: an address or a heading that says
 * sign up or register; its membership line ("Already a member?"); every
 * box shown one an account asks for (a username, an email) and none an
 * application asks for (a name, a phone, a resume, a question); no
 * password box (a registration has its own way, apply.mjs ensureAccount).
 * apply.mjs asks it only on a site other than the posting's own, after the
 * password wall's wait. Pure, so it has its own checks.
 */

const PLACE = /\/(sign-?up|signup|register|registration|create-?account)(\/|$|\?|#)/i;
const HEADING = /^(sign ?up|register|create (an |your )?account)\b|\b(sign ?up|register|create an account) to apply\b/i;
const ACCOUNT_BOX = /user ?name|e-?mail|password|log ?in|sign ?in|account/i;
const APPLICATION_BOX = /first|last|full ?name|^name$|your name|phone|mobile|resume|cv\b|cover|linkedin|address|city|zip|postal|salary|experience|why|tell us/i;

/**
 * @param shape { path, headings: string[], boxes: [{ type, said }], text }
 *   `said` is a box's own name, id, placeholder and label, lower-cased.
 * @returns a short reason, or null where the page is not such a wall.
 */
export function signUpWall(shape) {
  if (!shape) return null;
  const boxes = (shape.boxes ?? []).filter((b) => !/^(hidden|submit|button|image|reset|checkbox|radio)$/i.test(String(b.type ?? "")));
  if (!boxes.length || boxes.length > 4) return null;
  if (boxes.some((b) => /^(file|textarea|select-one|select-multiple|tel)$/i.test(String(b.type ?? "")))) return null;
  if (boxes.some((b) => /^password$/i.test(String(b.type ?? "")))) return null; // the password wall has its own way (apply.mjs ensureAccount)
  if (!boxes.every((b) => ACCOUNT_BOX.test(String(b.said ?? "")) || /^email$/i.test(String(b.type ?? "")))) return null;
  // "Email address" is an account's box: only the rest of what a box says is
  // read for an application's words.
  if (boxes.some((b) => APPLICATION_BOX.test(String(b.said ?? "").replace(/user ?name|e-?mail address/gi, "")))) return null;
  const place = PLACE.test(String(shape.path ?? ""));
  const heading = (shape.headings ?? []).some((h) => HEADING.test(String(h ?? "").trim()));
  if (!place && !heading) return null;
  // The membership line of a sign-up form, not any "Log in" in a nav bar.
  const member = /already (a member|have an account|registered)|have an account\?/i.test(String(shape.text ?? ""));
  if (!member) return null;
  return place && heading ? "a sign-up page by its address and its heading" : place ? "a sign-up page by its address" : "a sign-up page by its heading";
}

export const SIGNUP_NOTE =
  "The Apply button leads to a sign-up page: this board takes applications only from a signed-in account on it, and no account is made there for you. Open the posting, sign in or register there yourself, and apply. Nothing was typed into it.";
