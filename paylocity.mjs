// Paylocity's application: the person's own address block.
//
// Production, 30 Nov (apply.yml 46532019533 and 46533737685, lane "other",
// the first Paylocity postings read by boards.mjs): 6 tried, 0 sent; 4 stopped
// "15 required items are still empty", 2 ran out of time on the form. Both
// logs show the same three boxes of Paylocity's address block refusing the
// general chooser, each typed into and left empty:
//   - Address Line 1 (`public-site-address-address-1`): an INPUT with
//     role=combobox that suggests addresses and takes what is typed; the
//     chooser waited for a suggestion to pick, found none, and emptied it.
//   - Country (`public-site-address-country`) and State
//     (`public-site-address-us-state`): Paylocity's own pick-one widget
//     (a `pcty-input-select`, its frame `<id>-input-base`), which draws the
//     chosen line beside an empty text box: Country already showed
//     "United States" and was still counted as empty; State showed
//     "Select a state" and typing into it offered no list.
// The same three boxes repeat in further address blocks on the form (with
// other ids); those are not the person's home address and are left as they
// were: what nothing on file answers stays the person's question.
//
// Here: the home block only, on Paylocity's own host. The line is typed and
// kept (its suggestions closed unchosen). A pick-one is opened and only a
// line whose words are exactly the answer (a state by its name or its
// two-letter code) is pressed; nothing is chosen otherwise, and the drawn
// line is read back. A pick-one that already draws a real choice (not a
// prompt to choose) is an answer, not an empty box.

import { stateCode, stateName } from "./near.mjs";

export const isPaylocityHost = (host) => /(^|\.)paylocity\.com$/i.test(String(host ?? ""));

/** The person's own address boxes, by their id. */
export const HOME_ADDRESS = {
  "public-site-address-address-1": "line",
  "public-site-address-country": "pick",
  "public-site-address-us-state": "pick",
};

/** Which of the home block's boxes an id is: "line", "pick" or null. */
export const homeBox = (id) => HOME_ADDRESS[String(id ?? "")] ?? null;

/** What a pick-one draws, as an answer: "" where it is a prompt to choose. */
export function drawnChoice(text) {
  const t = String(text ?? "").replace(/\s+/g, " ").trim();
  if (!t) return "";
  if (/^(-|–|—)*\s*(please )?(select|choose|search)\b/i.test(t)) return "";
  if (/\b(required|is invalid|must be|error)\b/i.test(t)) return "";
  return t.slice(0, 60);
}

/** Whether a line on the list is exactly the answer wanted (a state by name or code). */
export function sameChoice(line, want) {
  const flat = (s) => String(s ?? "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
  const a = flat(line);
  const w = flat(want);
  if (!a || !w) return false;
  if (a === w) return true;
  const code = stateCode(want);
  if (code && (a === code.toLowerCase() || a === flat(stateName(code)))) return true;
  if (/^(us|usa|united states( of america)?)$/.test(w) && /^(us|usa|united states( of america)?)$/.test(a)) return true;
  return false;
}

/** The text a pick-one draws in its frame, less its own label. */
async function drawn(el) {
  return el
    .evaluate((n) => {
      // Only Paylocity's own pick-one frame: a plain box beside other text is never read as answered.
      const frame = n.closest('[data-automation-id$="-input-base"]');
      if (!frame) return "";
      let text = (frame.innerText ?? "").replace(/\s+/g, " ").trim();
      for (const l of frame.querySelectorAll("label, legend")) text = text.replace((l.innerText ?? "").replace(/\s+/g, " ").trim(), "").trim();
      return text.replace(/^\*+|\*+$/g, "").trim();
    })
    .catch(() => "");
}

/** Whether a Paylocity pick-one already draws an answer beside its empty box. */
export async function paylocityChosen(el) {
  return drawnChoice(await drawn(el));
}

/**
 * The home address box, answered: { ok, how } — ok only where the page then
 * holds the answer. Never presses anything but the widget and a line that is
 * exactly the answer.
 */
export async function fillHomeBox(page, el, want) {
  const id = await el.getAttribute("id").catch(() => null);
  const kind = homeBox(id);
  if (!kind || !String(want ?? "").trim()) return { ok: false, how: "not this block" };
  return fillBox(page, el, kind, want, id === "public-site-address-country");
}

/**
 * One box of an address block answered: "line" typed and kept (suggestions
 * closed unchosen), "pick" chosen only by a line that is exactly the answer.
 * A country pick is never chosen: what the page drew is left as it is.
 */
export async function fillBox(page, el, kind, want, isCountry = false) {
  if (!String(want ?? "").trim()) return { ok: false, how: "nothing to give" };
  if (kind === "line") {
    await el.click({ timeout: 3000 }).catch(() => {});
    await el.fill("", { timeout: 3000 }).catch(() => {});
    await el.type(String(want), { delay: 35 }).catch(() => {});
    await page.waitForTimeout(600);
    // Its suggestions are closed unchosen: what was typed is the answer.
    await page.keyboard.press("Escape").catch(() => {});
    await page.waitForTimeout(200);
    const kept = String(await el.inputValue().catch(() => "")).trim();
    return { ok: kept.length > 0, how: kept ? "typed and kept" : "not kept" };
  }
  // A pick-one: already the answer?
  const before = drawnChoice(await drawn(el));
  if (before && sameChoice(before, want)) return { ok: true, how: "already chosen" };
  // Country: the general reading of its label ("...-address-country") asks
  // for the street, never a country. What the page itself drew is left as it
  // is, and nothing is chosen for the person.
  if (isCountry) return { ok: false, how: before ? "the page's own choice left as it is" : "nothing chosen (no country asked of the record here)" };
  await el.click({ timeout: 3000 }).catch(() => {});
  await page.waitForTimeout(500);
  // Only lines drawn after the press, visible, whose words are exactly the answer.
  const where = (await el.ownerFrame().catch(() => null)) ?? page;
  const lines = where.locator('[role="option"], [role="listbox"] li, [class*="option" i], [class*="menu-item" i], [class*="dropdown-item" i], ul[class*="select" i] li');
  const n = Math.min(await lines.count().catch(() => 0), 400);
  let pressed = false;
  for (let i = 0; i < n && !pressed; i++) {
    const line = lines.nth(i);
    if (!(await line.isVisible().catch(() => false))) continue;
    const text = String(await line.innerText().catch(() => "")).replace(/\s+/g, " ").trim();
    if (!sameChoice(text, want)) continue;
    await line.click({ timeout: 3000 }).catch(() => {});
    pressed = true;
  }
  if (!pressed) {
    await page.keyboard.press("Escape").catch(() => {});
    return { ok: false, how: `no line that is exactly the answer among ${n}` };
  }
  await page.waitForTimeout(400);
  const after = drawnChoice(await drawn(el));
  const held = String(await el.inputValue().catch(() => "")).trim();
  return { ok: sameChoice(after, want) || sameChoice(held, want), how: "chosen from its list" };
}

// ---------------------------------------------------------------------------
// A previous employer's address block (employerhistory.mjs).
//
// The work-history part of the application repeats the address block for
// each employer. Its boxes are told apart from the home block's by their ids
// (the home block's are exactly HOME_ADDRESS) and tied to an employer by the
// employer's name box in the same part of the form. Only an address the
// person confirmed, or one their own town for the role settled, is given;
// nothing else is typed, and the home address never is.

/** Which box of an address block an id or label is: line, line2, city, pick, zip, country; null otherwise. */
export function addressKind(id, label = "") {
  const s = `${String(id ?? "")} ${String(label ?? "")}`.toLowerCase();
  if (!/address|street|city|state|zip|postal|country/.test(s)) return null;
  if (/country/.test(s)) return "country";
  if (/address[-_ ]?(line)?[-_ ]?2\b|address-2|suite|apt/.test(s)) return "line2";
  if (/address[-_ ]?(line)?[-_ ]?1\b|address-1|street/.test(s)) return "line";
  if (/\bcity\b|-city/.test(s)) return "city";
  if (/zip|postal/.test(s)) return "zip";
  if (/\bstate\b|-state|us-state|province|region/.test(s)) return "pick";
  return null;
}

/**
 * Whether an element sits in a previous employer's block: the employer's name
 * typed in that block, and the town that block's own City box holds; null
 * where it is the home block or no employer box shares its part of the form.
 */
export async function historyBlockOf(el) {
  return el
    .evaluate((n) => {
      if (/^public-site-address-(address-1|address-2|city|us-state|zip|country)$/.test(n.id ?? "")) return null;
      const label = (x) => {
        const id = x.getAttribute("id");
        const l = (id && document.querySelector(`label[for="${CSS.escape(id)}"]`)) || x.closest("label");
        return `${l?.innerText ?? ""} ${x.getAttribute("aria-label") ?? ""} ${x.getAttribute("name") ?? ""} ${id ?? ""}`.toLowerCase();
      };
      let box = n.parentElement;
      for (let d = 0; box && d < 10; d++, box = box.parentElement) {
        if (box.querySelector("#public-site-address-address-1")) return null;
        const boxes = [...box.querySelectorAll("input:not([type=hidden]), select")].filter((x) => x !== n);
        const emp = boxes.find((x) => /\b(employer|company)( name)?\b/.test(label(x)) && !/address|phone|email|city|state|zip|country|website/.test(label(x)));
        if (!emp) continue;
        const city = boxes.find((x) => /\bcity\b|-city/.test(label(x)));
        return { employer: String(emp.value ?? "").trim().slice(0, 120), city: String(city?.value ?? "").trim().slice(0, 60) };
      }
      return null;
    })
    .catch(() => null);
}
