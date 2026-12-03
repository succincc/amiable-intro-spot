/**
 * blankscreen.mjs: a portal screen drawn with nothing on it (closure REL, 2 Dec 2026).
 *
 * The production holds report (audit 46776117059) names its largest defect
 * class "No submit button found after filling 0 fields. The page offered: no
 * buttons; 0 box(es)": 11 Workday postings at 10 employers. The round's own
 * log (46763564700) shows each one the same way: Apply, then Apply Manually
 * (or the posting itself), and a screen that holds one heading and nothing a
 * person could press or type into, the document "complete". The applier looked
 * again once after 4.5 s and gave up. Workday draws its application step by
 * script after the document has loaded, and late on a slow tenant.
 *
 * Here: a screen with no control at all is waited on (up to `ms`, polling),
 * and, still empty, loaded again once and waited on again. Only then is it a
 * screen with nothing on it, said as that (EMPTY_SCREEN_NOTE), never as a
 * form whose Submit button could not be found.
 */

/** The note of a screen that stayed empty through the wait and a reload. */
/** The same, where only the portal's own header (a language, Settings, the account) was drawn. */
export const HEADER_ONLY_NOTE =
  "The portal drew only its own header (language, settings, the account) and no application step, and it stayed so through a minute's wait and a reload; nothing was typed or pressed. Usually the portal's own trouble drawing the page: offered again in a later run.";

export const EMPTY_SCREEN_NOTE =
  "The portal drew its application step with nothing on it (no button, no box) and it stayed empty through a minute's wait and a reload; nothing was typed or pressed. Usually the portal's own trouble drawing the page: offered again in a later run.";

/** Runs in the page: what is shown that a person could press or type into, and the first heading's words. */
export function shapeInPage() {
  const shown = (e) => {
    const r = e.getBoundingClientRect();
    const s = getComputedStyle(e);
    return r.width > 0 && r.height > 0 && s.visibility !== "hidden" && s.display !== "none";
  };
  const all = (sel) => Array.from(document.querySelectorAll(sel)).filter(shown);
  return {
    controls: all("button, [role=button], input[type=submit], input[type=button]").length,
    // What each thing to press says, in a few words (a portal's own header: a language, Settings, the account), for isChromeOnly.
    words: all("button, [role=button], input[type=submit], input[type=button]").slice(0, 12).map((b) => String(b.innerText || b.value || b.getAttribute("aria-label") || b.getAttribute("title") || "").replace(/\s+/g, " ").trim().slice(0, 60)),
    boxes: all("input:not([type=hidden]), textarea, select, [role=combobox], [role=radio], [role=checkbox]").length,
    busy: all('[data-automation-id="loadingSpinner"], [aria-busy="true"]').length,
    heading: ((all("h1, h2, [role=heading]")[0] || {}).innerText || "").replace(/\s+/g, " ").trim().slice(0, 70),
    title: String(document.title || "").slice(0, 70),
  };
}

/** The screen's shape, or null where it cannot be read. */
export async function screenShape(where) {
  try {
    return await where.evaluate(shapeInPage);
  } catch {
    return null;
  }
}

/** Whether the shape holds nothing to press or type into. Pure. */
export function isEmptyShape(shape) {
  return Boolean(shape) && shape.controls === 0 && shape.boxes === 0;
}

/**
 * A portal's own header and nothing else (Renaissance, holds report class A': "No submit button found ... The page
 * offered: button//on/English | button//on/Settings | button//on/<address>; 0 box(es)", 2 Workday postings): the
 * language picker, Settings, the signed-in account's own button, a skip link. Whether a shape holds no box and
 * nothing to press but these: the application step itself is not drawn, as on an empty screen. Pure.
 */
const CHROME = /^(english|español|espanol|français|francais|deutsch|italiano|português|portugues|nederlands|polski|svenska|dansk|norsk|suomi|日本語|中文|한국어)\b.{0,24}$|^(settings|account settings|skip to main content|candidate home|search for jobs|job alerts|sign out|log ?out|menu|help|accessibility|careers( home)?)$|^[^\s@]+@[^\s@]+\.[a-z]{2,}$/i;
export function isChromeOnly(shape) {
  if (!shape || shape.boxes !== 0 || !Array.isArray(shape.words) || shape.controls === 0) return false;
  // Every control read (at most twelve are): one unread, or one that says anything else, and it is not this.
  return shape.controls === shape.words.length && shape.words.every((w) => !w || CHROME.test(w)) && shape.words.some(Boolean);
}

/** Nothing of the application drawn: an empty screen, or the portal's own header alone. Pure. */
export function nothingDrawn(shape) {
  return isEmptyShape(shape) || isChromeOnly(shape);
}

/** Waits until something is drawn to press or type into: true, or false after `ms`. */
export async function waitDrawn(where, ms = 25_000, step = 1000) {
  const end = Date.now() + ms;
  for (;;) {
    const s = await screenShape(where);
    if (s && !nothingDrawn(s)) return true;
    if (Date.now() >= end) return false;
    await new Promise((r) => setTimeout(r, step));
  }
}

/**
 * An empty screen given its time: waited on, then loaded again once and waited
 * on. { drawn, reloaded }. `page` is the tab, `where` the frame read (the same
 * on Workday). Never throws.
 */
export async function giveScreenTime(page, where = page, { wait = 25_000, after = 20_000 } = {}) {
  if (await waitDrawn(where, wait)) return { drawn: true, reloaded: false };
  await page.reload({ waitUntil: "domcontentloaded", timeout: 45_000 }).catch(() => {});
  const frame = where === page ? page : page.mainFrame?.() ?? page;
  return { drawn: await waitDrawn(frame, after), reloaded: true };
}

/**
 * Assurance (round 46983934974): the same at the DOOR. Five Workday postings were looked at for their way in while
 * the posting's own page had drawn nothing at all: no banner was answered and Apply was never pressed; the step
 * loop's reload above then drew the posting itself, a cookie banner over its Apply, and it was filed "No submit
 * button found after filling 0 fields. The page offered: ... Decline | Accept Cookies | ... | Apply" (or "Never
 * reached an application form"). A page with nothing a person could press, follow or type into is given its time
 * and loaded again once BEFORE the way in is looked for, so the banner, Apply and the sign-in follow in their order.
 */

/**
 * Runs in a frame: how many things are shown that a person could press, follow or type into. The page's own
 * document counts its links too; a frame inside it counts only boxes and buttons (a human check's badge, a consent
 * or analytics frame carry links and nothing of the posting), and a frame's own box is never counted for it.
 */
export function doorCountInPage() {
  const shown = (e) => {
    const r = e.getBoundingClientRect();
    const s = getComputedStyle(e);
    return r.width > 0 && r.height > 0 && s.visibility !== "hidden" && s.display !== "none";
  };
  const own = window.top === window;
  const sel = own
    ? "a[href], button, [role=button], [role=link], input:not([type=hidden]), textarea, select, [role=combobox], sdf-button"
    : "button, input:not([type=hidden]):not([type=checkbox]), textarea, select, [role=combobox], sdf-button";
  return Array.from(document.querySelectorAll(sel)).filter(shown).length;
}

/** Whether nothing at all is drawn in any of the frames: true only where every frame was read and holds nothing. */
export async function doorBlank(frames) {
  let read = 0;
  for (const f of frames) {
    let n = null;
    try { n = await f.evaluate(doorCountInPage); } catch { n = null; }
    if (n == null) continue;
    read++;
    if (n > 0) return false;
  }
  return read > 0;
}

/**
 * A blank door given its time: waited on, then loaded again once and waited on. `framesOf()` returns the frames to
 * read now. { blank: false } where something was there at once; else { blank: true, drawn, reloaded }. Never throws.
 */
export async function giveDoorTime(page, framesOf, { wait = 12_000, after = 20_000, step = 1000 } = {}) {
  if (!(await doorBlank(framesOf()))) return { blank: false, drawn: true, reloaded: false };
  const until = async (ms) => {
    const end = Date.now() + ms;
    for (;;) {
      if (!(await doorBlank(framesOf()))) return true;
      if (Date.now() >= end) return false;
      await new Promise((r) => setTimeout(r, step));
    }
  };
  if (await until(wait)) return { blank: true, drawn: true, reloaded: false };
  await page.reload({ waitUntil: "domcontentloaded", timeout: 45_000 }).catch(() => {});
  return { blank: true, drawn: await until(after), reloaded: true };
}
