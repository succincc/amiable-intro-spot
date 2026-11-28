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
 * The human check on the screen, as evidence: whose it is and what kind
 * ("recaptcha checkbox", "hcaptcha widget", "turnstile widget", "a
 * challenge frame"), or null where none a person would have to operate is
 * shown. A stop is called a human check only with this in its note, so
 * the record says what was seen, not only that something was.
 */
export async function captchaSeen(page) {
  for (const frame of page.frames()) {
    const shown = await frame
      .evaluate(() => {
        const big = (e) => {
          const r = e.getBoundingClientRect();
          const st = getComputedStyle(e);
          return r.width > 40 && r.height > 40 && st.visibility !== "hidden" && st.display !== "none" && st.opacity !== "0";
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
          const said = (src + " " + String(e.className || "")).toLowerCase().replace(/[-_]/g, "");
          const vendor = /recaptcha/.test(said) ? "recaptcha" : /hcaptcha/.test(said) ? "hcaptcha" : /turnstile/.test(said) ? "turnstile" : "an unnamed";
          const kind = vendor === "recaptcha" ? (/bframe/.test(src) ? "picture challenge" : "checkbox") : vendor === "an unnamed" ? "challenge frame" : "widget";
          return `${vendor} ${kind}`;
        }
        return null;
      })
      .catch(() => null);
    if (shown) return shown;
  }
  return null;
}

/** A note for a human-check stop, with what was seen and where. */
export async function checkNote(page, where) {
  const seen = (await captchaSeen(page).catch(() => null)) ?? "a check";
  return `human check: ${seen}, ${where}. The portal asks for a person here; open the posting to finish it.`;
}
