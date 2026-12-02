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

/** Waits until something is drawn to press or type into: true, or false after `ms`. */
export async function waitDrawn(where, ms = 25_000, step = 1000) {
  const end = Date.now() + ms;
  for (;;) {
    const s = await screenShape(where);
    if (s && !isEmptyShape(s)) return true;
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
