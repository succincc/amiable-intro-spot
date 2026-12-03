/**
 * bannerchoice.mjs: which button of a cookie or privacy banner is pressed (Assurance, agent EXE).
 *
 * The applier answers a banner by accepting it (apply.mjs dismissBanners: on some Workday tenants a declined banner
 * comes back on the next page, and acceptance is what keeps a sign-in working). Where the person would rather the
 * engine take only what a site needs, BANNER_PREFER_DECLINE=1 presses the banner's own refusal first ("Decline",
 * "Reject all", "Necessary only") and accepts only where the banner offers no refusal. OFF by default: the choice is
 * the owner's, and what a refusal does to a portal's sign-in is known only from production.
 *
 * A refusal is pressed only inside something drawn over the page that names cookies: "Decline" elsewhere is an
 * answer (self-identification, an offer), and "Decline" under a portal's data-privacy or consent statement ends the
 * application, so neither is ever a banner's. Never a control that could send a form, never a link, never a tick
 * box: no consent is given that the person did not give.
 */
export const DECLINE_WORDS =
  /^(decline( all)?( cookies)?|reject( all)?( cookies)?|refuse( all)?( cookies)?|deny( all)?|(use |accept |allow )?(only )?(strictly )?(necessary|essential|required)( cookies)?( only)?|continue without accepting|do not accept)$/i;

/** Whether the switch is on (read at each call: a run decides once, a test may set it for one case). */
export const preferDecline = (env = process.env) => String(env.BANNER_PREFER_DECLINE ?? "") === "1";

/**
 * Whether a control is a banner's own refusal that may be pressed: `c` as outbound.mjs bannerFacts reads it
 * ({ text, sendsForm, href, overlay, aboutCookies }), plus `tick` where it is a box to tick.
 */
export function mayDecline(c = {}) {
  const t = String(c.text ?? "").replace(/\s+/g, " ").trim();
  if (!DECLINE_WORDS.test(t)) return false;
  if (c.sendsForm || c.tick || c.href) return false;
  // `cookies`: cookieBanner's reading of the page (below). The button's own words naming cookies say so too.
  return c.cookies === true || /\bcookies?\b/i.test(t);
}

/**
 * Runs in the page: whether the control stands in a cookie banner. Something drawn over the page (a dialog, a
 * fixed or sticky layer) whose own words name cookies, and that is not a statement to consent to (a data-privacy
 * consent, terms, an agreement), which a portal asks of every applicant and where refusing ends the application.
 */
export function cookieBanner(el) {
  let overlay = false;
  for (let n = el, i = 0; n && n !== document.body && i < 12; n = n.parentElement, i++) {
    const role = (n.getAttribute && n.getAttribute("role")) || "";
    const pos = getComputedStyle(n).position;
    if (n.tagName === "DIALOG" || /dialog/.test(role) || n.getAttribute?.("aria-modal") === "true" || pos === "fixed" || pos === "sticky") overlay = true;
    if (!overlay) continue;
    const words = (n.innerText || "").slice(0, 1200);
    if (/\b(data privacy|privacy) (consent|statement|agreement|acknowledge?ment)|\bconsent (statement|form)\b|\bterms (and|&) conditions\b|\bi (agree|consent) to\b/i.test(words)) return false;
    return /\bcookies?\b/i.test(words);
  }
  return false;
}
