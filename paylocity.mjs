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
  // Only lines drawn after the press, visible, whose words are exactly the answer.
  const where = (await el.ownerFrame().catch(() => null)) ?? page;
  const lines = where.locator('[role="option"], [role="listbox"] li, [class*="option" i], [class*="menu-item" i], [class*="dropdown-item" i], ul[class*="select" i] li, [id*="-option-"]');
  let n = 0;
  const pressExact = async () => {
    n = Math.min(await lines.count().catch(() => 0), 400);
    for (let i = 0; i < n; i++) {
      const line = lines.nth(i);
      if (!(await line.isVisible().catch(() => false))) continue;
      const text = String(await line.innerText().catch(() => "")).replace(/\s+/g, " ").trim();
      if (!sameChoice(text, want)) continue;
      await line.click({ timeout: 3000 }).catch(() => {});
      return true;
    }
    return false;
  };
  // fc-thru3: the ways such a list is opened, one after another, each only while no exact line is shown (canary
  // 46579476108: a work-history State list "offered no options" on a press): a press on the box; the arrow key;
  // the frame's own open button; and, for a searchable list drawn only as letters are typed, the answer's own
  // words typed (the full state name), its lines then read the same way. Only an exact line is ever pressed.
  await el.click({ timeout: 3000 }).catch(() => {});
  await page.waitForTimeout(500);
  let pressed = await pressExact();
  if (!pressed) {
    await el.press("ArrowDown").catch(() => {});
    await page.waitForTimeout(400);
    pressed = await pressExact();
  }
  if (!pressed) {
    const opener = await el.evaluateHandle((n) => n.closest('[data-automation-id$="-input-base"], [class*="pcty-input-select"]')?.querySelector('button, [class*="indicator" i], [aria-label="open" i]') ?? null).catch(() => null);
    const btn = opener?.asElement?.() ?? null;
    if (btn) { await btn.click({ timeout: 3000 }).catch(() => {}); await page.waitForTimeout(400); pressed = await pressExact(); }
  }
  let typed = false;
  if (!pressed) {
    const words = stateName(stateCode(want) ?? "") || String(want);
    await el.click({ timeout: 3000 }).catch(() => {});
    await el.fill("").catch(() => {});
    await el.type(words, { delay: 35 }).catch(() => {});
    typed = true;
    await page.waitForTimeout(600);
    pressed = await pressExact();
  }
  if (!pressed) {
    await page.keyboard.press("Escape").catch(() => {});
    // What was typed to search is taken back: a search box is never left holding words as if chosen.
    if (typed) await el.fill("").catch(() => {});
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

/** Which box of an address block an id or label is: line, line2, city, pick, zip, country, county; null otherwise. */
export function addressKind(id, label = "") {
  const s = `${String(id ?? "")} ${String(label ?? "")}`.toLowerCase();
  if (!/address|street|city|state|zip|postal|country|county/.test(s)) return null;
  if (/country/.test(s)) return "country";
  if (/county/.test(s)) return "county";
  if (/address[-_ ]?(line)?[-_ ]?2\b|address-2|suite|apt/.test(s)) return "line2";
  if (/address[-_ ]?(line)?[-_ ]?1\b|address-1|street/.test(s)) return "line";
  if (/\bcity\b|-city/.test(s)) return "city";
  if (/zip|postal/.test(s)) return "zip";
  if (/\bstate\b|-state|us-state|province|region/.test(s)) return "pick";
  return null;
}

/** A work-history entry's number from a box's id or name ("public-candidate-work-history-address-1-city" -> "1"), or null. */
export function historyEntry(idOrName) {
  const m = String(idOrName ?? "").match(/work-?history[-_.\[]*(?:address[-_.]*)?(\d+)/i);
  return m ? m[1] : null;
}

/**
 * Which block an address box belongs to:
 *   null                         the home block (public-site-address-*) or no block found;
 *   { kind: "history", employer, city, entry }  a previous employer's block: the
 *                                employer's name as typed in that entry (or "" where
 *                                none is found) and that entry's own City box;
 *   { kind: "other" }            another block (education, references): never given
 *                                the home address; left as it is.
 * Production ids (rehearsal 46551627621): the home block public-site-address-*,
 * a work-history entry public-candidate-work-history-address-<n>-{country,
 * address-1, address-2, city, county, us-state, zip}, and education blocks.
 */
export async function historyBlockOf(el) {
  return el
    .evaluate((n) => {
      const id = n.id ?? "";
      const name = n.getAttribute("name") ?? "";
      if (/^public-site-address-/.test(id)) return null;
      const labelOf = (x) => {
        const xid = x.getAttribute("id");
        const l = (xid && document.querySelector(`label[for="${CSS.escape(xid)}"]`)) || x.closest("label");
        return `${l?.innerText ?? ""} ${x.getAttribute("aria-label") ?? ""} ${x.getAttribute("name") ?? ""} ${xid ?? ""}`.toLowerCase();
      };
      const isEmployer = (x) => /\b(employer|company|organi[sz]ation|business)( ?name)?\b|employer-?name|company-?name/.test(labelOf(x)) && !/address|phone|email|city|state|zip|country|county|website|url|supervisor|manager|contact/.test(labelOf(x));
      const boxes = [...document.querySelectorAll("input:not([type=hidden]), select")];
      const entry = (`${id} ${name}`.match(/work-?history[-_.[]*(?:address[-_.]*)?(\d+)/i) ?? [])[1];
      if (entry !== undefined) {
        const sameEntry = (x) => {
          const t = `${x.id ?? ""} ${x.getAttribute("name") ?? ""}`;
          return /work-?history|employment|experience/i.test(t) && new RegExp(`(^|\\D)${entry}(\\D|$)`).test(t.replace(/address-[12]\b/gi, ""));
        };
        const emp = boxes.find((x) => x !== n && sameEntry(x) && isEmployer(x));
        const city = boxes.find((x) => sameEntry(x) && /(^|-)city$|\bcity\b/.test(labelOf(x)) && /address/i.test(x.id ?? ""));
        return { kind: "history", entry, employer: String(emp?.value ?? "").trim().slice(0, 120), city: String(city?.value ?? "").trim().slice(0, 60) };
      }
      if (/education|school|college|reference/i.test(`${id} ${name}`)) return { kind: "other" };
      let box = n.parentElement;
      for (let d = 0; box && d < 10; d++, box = box.parentElement) {
        if (box.querySelector("#public-site-address-address-1")) return null;
        const near = [...box.querySelectorAll("input:not([type=hidden]), select")].filter((x) => x !== n);
        const emp = near.find(isEmployer);
        if (!emp) continue;
        const city = near.find((x) => /\bcity\b|-city/.test(labelOf(x)));
        return { kind: "history", entry: null, employer: String(emp.value ?? "").trim().slice(0, 120), city: String(city?.value ?? "").trim().slice(0, 60) };
      }
      return null;
    })
    .catch(() => null);
}

/** The ids of a work-history entry's boxes that are not its address, as shapes (digits as #), for the tracker. */
export async function historyEntryShapes(page) {
  return page
    .evaluate(() => [...new Set([...document.querySelectorAll("input:not([type=hidden]), select, textarea")]
      .map((x) => `${x.id || x.getAttribute("name") || ""}`)
      .filter((t) => /work-?history|employment/i.test(t) && !/address/i.test(t))
      .map((t) => t.replace(/\d+/g, "#").replace(/[^a-z#._-]/gi, "").slice(0, 60)))].slice(0, 30))
    .catch(() => []);
}

// ---------------------------------------------------------------------------
// "How did you hear about us?" (production 1 Dec 2026, apply run 46729012098:
// "Next Step" refused twice with info.howDidYouHearAboutUs-error "Please
// select an option"). The box carries no words a person reads — only its
// machine name — so the general reading never took it for the question, and
// it was left empty. Found here by that name; answered only with the
// posting's actual discovery source (owner decision, 1 Dec; formintel.mjs),
// by the one line of its own list that says it. Unknown source, or no such
// line: left for the person, never a guess.

/** Whether an id or name is Paylocity's how-did-you-hear box. Pure. */
export const isHowHeardBox = (idOrName) => /(^|[.\-_])howDidYouHear(AboutUs)?$/i.test(String(idOrName ?? "").trim());

/**
 * Which of the list's lines says where the posting was found, or -1.
 * `discovery` is formintel.mjs's discoveryOf(): { kind: "company" | "board", name }.
 * A line naming a referral, an agency or an event is never taken. Pure.
 */
export function howHeardLine(lines, discovery, prefs = []) {
  if (!discovery) return -1;
  const ls = (lines ?? []).map((o) => String(o ?? "").replace(/\s+/g, " ").trim());
  for (const re of prefs) {
    const hit = ls.map((o, i) => (o && !drawnPrompt(o) && re.test(o) && !/\b(agenc|recruit|staffing|referr|employee|friend|event|fair)/i.test(o) ? i : -1)).filter((i) => i >= 0);
    if (hit.length === 1) return hit[0];
  }
  return -1;
}
const drawnPrompt = (t) => /^(-|–|—)*\s*(please )?(select|choose|search)\b/i.test(String(t ?? "").trim());

/**
 * The how-did-you-hear box on the page answered: { found, ok, how }. A plain
 * <select> is given its line; Paylocity's drawn pick-one is opened (a press,
 * the arrow key, its own open button) and the line pressed.
 */
export async function fillHowHeard(page, form, discovery, prefs = []) {
  const handle = await form
    .evaluateHandle(() => Array.from(document.querySelectorAll("input, select")).find((n) => /(^|[.\-_])howDidYouHear(AboutUs)?$/i.test(n.id || "") || /(^|[.\-_])howDidYouHear(AboutUs)?$/i.test(n.getAttribute("name") || "")) ?? null)
    .catch(() => null);
  const el = handle?.asElement?.() ?? null;
  if (!el) return { found: false, ok: false, how: "no such box" };
  if (!discovery) return { found: true, ok: false, how: "where the posting was found is not on its record; left for the person" };
  const tag = await el.evaluate((n) => n.tagName).catch(() => "");
  if (tag === "SELECT") {
    const about = await el.evaluate((n) => ({ at: n.selectedIndex, value: n.value, texts: Array.from(n.options).map((o) => (o.text ?? "").replace(/\s+/g, " ").trim()) })).catch(() => null);
    if (!about) return { found: true, ok: false, how: "could not be read" };
    if (String(about.value ?? "").trim() && !drawnPrompt(about.texts[about.at])) return { found: true, ok: true, how: "already chosen", already: true };
    const i = howHeardLine(about.texts, discovery, prefs);
    if (i < 0) return { found: true, ok: false, how: `no one line among ${about.texts.length} says where the posting was found; left for the person` };
    await el.selectOption({ index: i }, { timeout: 3000 }).catch(() => {});
    const held = await el.evaluate((n) => n.selectedIndex).catch(() => -1);
    return { found: true, ok: held === i, how: held === i ? "chosen from its list: where the posting was found" : "did not hold" };
  }
  const before = drawnChoice(await drawn(el));
  const typedBefore = String(await el.inputValue().catch(() => "")).trim();
  if (before || typedBefore) return { found: true, ok: true, how: "already chosen", already: true };
  const where = (await el.ownerFrame().catch(() => null)) ?? page;
  const lines = where.locator('[role="option"], [role="listbox"] li, [class*="option" i], [class*="menu-item" i], [class*="dropdown-item" i], ul[class*="select" i] li, [id*="-option-"]');
  let seen = 0;
  const press = async () => {
    const n = Math.min(await lines.count().catch(() => 0), 200);
    const shown = [];
    for (let i = 0; i < n; i++) {
      const line = lines.nth(i);
      if (!(await line.isVisible().catch(() => false))) continue;
      shown.push({ line, text: String(await line.innerText().catch(() => "")).replace(/\s+/g, " ").trim() });
    }
    seen = shown.length;
    if (!shown.length) return null;
    const i = howHeardLine(shown.map((x) => x.text), discovery, prefs);
    if (i < 0) return false;
    await shown[i].line.click({ timeout: 3000 }).catch(() => {});
    return true;
  };
  await el.click({ timeout: 3000 }).catch(() => {});
  await page.waitForTimeout(500);
  let pressed = await press();
  if (pressed === null) {
    await el.press("ArrowDown").catch(() => {});
    await page.waitForTimeout(400);
    pressed = await press();
  }
  if (pressed === null) {
    const opener = await el.evaluateHandle((n) => n.closest('[data-automation-id$="-input-base"], [class*="pcty-input-select"]')?.querySelector('button, [class*="indicator" i], [aria-label="open" i]') ?? null).catch(() => null);
    const btn = opener?.asElement?.() ?? null;
    if (btn) { await btn.click({ timeout: 3000 }).catch(() => {}); await page.waitForTimeout(400); pressed = await press(); }
  }
  if (!pressed) {
    await page.keyboard.press("Escape").catch(() => {});
    return { found: true, ok: false, how: pressed === null ? "its list did not open; left for the person" : `no one line among ${seen} says where the posting was found; left for the person` };
  }
  await page.waitForTimeout(400);
  const after = drawnChoice(await drawn(el));
  const held = String(await el.inputValue().catch(() => "")).trim();
  return { found: true, ok: !!(after || held), how: after || held ? "chosen from its list: where the posting was found" : "pressed, and the box shows nothing" };
}
