/**
 * A human check on the screen, as evidence.
 *
 * Moved out of apply.mjs on 28 Nov as the first step of taking that file
 * apart (docs/MODULES.md): these depend on nothing else in it. A check a
 * person must operate is never got round; this only says whether one is
 * shown, whose it is, what kind, and writes that into the stop's note.
 */

export async function visibleCaptcha(page) {
  return Boolean(await captchaSeen(page));
}

/**
 * A challenge that blocks the visitor now: rendered and not already passed
 * (a Turnstile or reCAPTCHA widget that passed by itself holds its token and
 * blocks nothing). What a stop BEFORE any press is held for: an invisible
 * check, a script tag, an empty widget box or a passed widget never holds a
 * posting (humangate.mjs).
 */
export async function blockingCaptcha(page) {
  if (!page || page.isClosed?.()) return null;
  return captchaSeen(page, { unsolvedOnly: true });
}

/**
 * The human check on the screen, as evidence: whose it is and what kind
 * ("recaptcha checkbox", "hcaptcha widget", "turnstile widget", "a
 * challenge frame"), or null where none a person would have to operate is
 * shown. A stop is called a human check only with this in its note, so
 * the record says what was seen, not only that something was.
 */
export async function captchaSeen(page, { unsolvedOnly = false } = {}) {
  for (const frame of page.frames()) {
    const shown = await frame
      .evaluate((unsolvedOnly) => {
        // Shown means a person could see it: of a size, inside the page (a
        // check's frame parked at top:-10000px waits there unseen), and no
        // box around it made transparent (reCAPTCHA hides its challenge's
        // holder by opacity as well as visibility).
        const big = (e) => {
          const r = e.getBoundingClientRect();
          const st = getComputedStyle(e);
          if (!(r.width > 40 && r.height > 40 && st.visibility !== "hidden" && st.display !== "none" && st.opacity !== "0")) return false;
          if (r.bottom + window.scrollY <= 0 || r.right + window.scrollX <= 0) return false;
          // reCAPTCHA's challenge frame waits in a holder made transparent;
          // only that frame is judged by its holders (another check may be
          // fading in at the moment it is read).
          if (/bframe/.test(e.getAttribute("src") || "")) for (let p = e.parentElement; p; p = p.parentElement) if (getComputedStyle(p).opacity === "0") return false;
          return true;
        };
        const sel =
          ".g-recaptcha, .h-captcha, .cf-turnstile, iframe[src*='recaptcha'], iframe[src*='hcaptcha'], iframe[src*='turnstile'], iframe[title*='challenge' i]";
        for (const e of document.querySelectorAll(sel)) {
          if (e.getAttribute("data-size") === "invisible") continue;
          if (e.closest(".grecaptcha-badge")) continue;
          const src = e.getAttribute("src") || "";
          if (/size=invisible/.test(src)) continue;
          // reCAPTCHA's own frames: "anchor" is the checkbox, "bframe" the
          // picture challenge. Anything else it loads is plumbing.
          if (/recaptcha/.test(src) && !/anchor|bframe/.test(src)) continue;
          if (!big(e)) continue;
          // A widget's box that drew nothing (its script never ran: no frame
          // inside it) is no challenge, however it is named or sized
          // (humangate.mjs, the owner's rule of 1 Dec: rendered, or none).
          if (e.tagName !== "IFRAME" && !e.querySelector("iframe")) continue;
          // Done already: the widget's own answer field holds its token (a
          // check that passed by itself, as Turnstile often does). Only that
          // widget's field counts, not an invisible badge's elsewhere.
          if (unsolvedOnly && !/bframe/.test(src)) {
            const box = e.closest(".g-recaptcha, .h-captcha, .cf-turnstile") ?? e.parentElement;
            const tok = box?.querySelector("textarea[name='g-recaptcha-response'], textarea[name='h-captcha-response'], input[name='cf-turnstile-response']");
            if (tok && String(tok.value || "").trim()) continue;
          }
          const said = (src + " " + String(e.className || "")).toLowerCase().replace(/[-_]/g, "");
          const vendor = /recaptcha/.test(said) ? "recaptcha" : /hcaptcha/.test(said) ? "hcaptcha" : /turnstile/.test(said) ? "turnstile" : "an unnamed";
          const kind = vendor === "recaptcha" ? (/bframe/.test(src) ? "picture challenge" : "checkbox") : vendor === "an unnamed" ? "challenge frame" : "widget";
          return `${vendor} ${kind}`;
        }
        return null;
      }, unsolvedOnly)
      .catch(() => null);
    if (shown) return shown;
  }
  return null;
}

/**
 * A human check shown at the final Submit and not done: what it is, or
 * null. Pressing over one only has the employer refuse the application and
 * files it as maybe sent; it is set out for the person instead. An
 * invisible check (a badge, size=invisible) is not one: those pages are
 * pressed as before.
 */
export async function unsolvedCheckAtSubmit(page) {
  if (!page || page.isClosed?.()) return null;
  return captchaSeen(page, { unsolvedOnly: true });
}

/** A note for a human-check stop, with what was seen and where. */
export async function checkNote(page, where) {
  const seen = (await captchaSeen(page).catch(() => null)) ?? "a check";
  return `human check: ${seen}, ${where}. The portal asks for a person here; open the posting to finish it.`;
}
