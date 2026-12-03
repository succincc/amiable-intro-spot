// A pick-one list a page draws for itself, with none of the roles a list is
// usually read by (apply.mjs reads [role=listbox] and [role=option]).
//
// Production, 1 Dec 2026 (apply run 46729012098, the "other" lane): every
// Pinpoint application stopped on its pick-one boxes — country, gender,
// ethnicity, veteran status — each a react-select drawn over a hidden
// <select>. The log said, of an open list, `"listboxes":0 … "options":0 …
// "expanded":"true","controls":"react-select-5-listbox"`: the box named its
// list and nothing on the page carried a role, so the lines were never seen;
// and a closed one (`"expanded":"false","controls":null`) was never opened,
// because a press on the box's own middle closes a list already open.
//
// What this does, as a person would: opens the list (the keyboard's Down
// first, which opens and never closes; then a press on the frame), clears
// whatever was typed so every line shows, and reads the lines for what they
// are — by the list the box names, by the ids the widget gives its lines, or
// by the widget's own menu. It chooses nothing: apply.mjs picks the line by
// meaning and presses it, as for any other list.

/** The lines of the list `node` (a search box inside a drawn pick-one) opens, in the page. */
function readDrawn(input) {
  const shown = (e) => {
    const r = e.getBoundingClientRect();
    const st = getComputedStyle(e);
    return r.width > 0 && r.height > 0 && st.visibility !== "hidden" && st.display !== "none";
  };
  document.querySelectorAll("[data-ap-drawn]").forEach((e) => e.removeAttribute("data-ap-drawn"));
  // The widget: the frame around the box's own "control" (the box itself is never one: an
  // ordinary text box classed form-control is no pick-one).
  const control = input.parentElement?.closest('[class*="control" i]:not(input):not(form):not(body)') ?? null;
  const root = control && control.querySelectorAll("input:not([type=hidden]), textarea").length === 1 ? (control.parentElement ?? control) : null;
  const owns = input.getAttribute("aria-controls") || input.getAttribute("aria-owns");
  const list = owns ? document.getElementById(owns) : null;
  const isLine = (e) => !/no-?options|message|placeholder|loading|group-?heading/i.test(typeof e.className === "string" ? e.className : "");
  let pool = [];
  // The widget numbers its lines after its list: react-select-5-listbox, react-select-5-option-0.
  const stem = owns && /-listbox$/.test(owns) ? owns.replace(/-listbox$/, "") : null;
  if (stem) pool = Array.from(document.querySelectorAll(`[id^="${CSS.escape(stem)}-option-"]`));
  const within = (box) => Array.from(box.querySelectorAll('[role=option], [id*="-option-"], [class*="option" i], [tabindex="-1"]')).filter(isLine);
  if (!pool.length && list) pool = within(list);
  if (!pool.length && root) {
    for (const menu of root.querySelectorAll('[class*="menu" i]')) {
      if (!shown(menu)) continue;
      pool = within(menu);
      if (pool.length) break;
    }
  }
  pool = pool.filter(shown);
  // A line, not the frame around several of them.
  pool = pool.filter((e) => !pool.some((o) => o !== e && e.contains(o)));
  const out = [];
  pool.slice(0, 300).forEach((e) => {
    const text = (e.innerText || e.textContent || "").replace(/\s+/g, " ").trim();
    if (!text || /^no (options|results|items)\b/i.test(text)) return;
    e.setAttribute("data-ap-drawn", String(out.length));
    out.push(text);
  });
  return { widget: !!root || !!list, expanded: input.getAttribute("aria-expanded"), texts: out };
}

/**
 * The options of a drawn pick-one whose list carries no roles, as
 * [{ el, text }] — the shape apply.mjs's own reader gives. Empty where the
 * box is not such a widget, or its list will not open.
 */
export async function drawnOptions(page, form, node, say = () => {}) {
  const is = await node
    .evaluate((n) => n.tagName === "INPUT" && (n.getAttribute("role") === "combobox" || n.getAttribute("aria-autocomplete") === "list" || /^react-select-/.test(n.id || "")))
    .catch(() => false);
  if (!is) return [];
  const read = async () => (await node.evaluate(readDrawn).catch(() => null)) ?? { widget: false, expanded: null, texts: [] };
  const collect = async (seen) => {
    const out = [];
    for (let i = 0; i < seen.texts.length; i++) {
      const el = await form.$(`[data-ap-drawn="${i}"]`).catch(() => null);
      if (el) out.push({ el, text: seen.texts[i] });
    }
    return out;
  };
  const steps = [
    // As it stands.
    async () => {},
    // What was typed narrows the list to nothing: cleared, it shows every line.
    async () => {
      const typed = await node.inputValue().catch(() => "");
      if (typed) await node.fill("", { timeout: 2000 }).catch(() => {});
    },
    // Closed: the keyboard's Down opens a list and never closes one.
    async (seen) => {
      if (seen.expanded === "true") return;
      await node.focus().catch(() => {});
      await page.keyboard.press("ArrowDown").catch(() => {});
    },
    // Still closed: a press on the frame, away from the box itself.
    async (seen) => {
      if (seen.expanded === "true") return;
      const frame = await node.evaluateHandle((n) => n.closest('[class*="control" i]')).catch(() => null);
      await frame?.asElement()?.click({ position: { x: 6, y: 6 }, timeout: 2000 }).catch(() => {});
    },
  ];
  let seen = await read();
  for (const step of steps) {
    await step(seen);
    if (step !== steps[0]) await page.waitForTimeout(350);
    seen = await read();
    if (!seen.widget) return [];
    if (seen.texts.length) {
      say(seen.texts.length);
      return await collect(seen);
    }
  }
  return [];
}

/**
 * Assurance (round 46983934974, both Greenhouse lanes): a pick-one's own required stand-in. While nothing is chosen
 * the widget keeps a second box in its shell: required, no type, not for people (no tab stop, transparent, no pointer),
 * and it throws away whatever is typed. The required scan named it as an item of its own ("country country country
 * phone; phone"), counted every unanswered list twice ("16 required items" for 8), and read its question from the
 * container kept to 60 characters: the audit's "a label kept to 60" items on Greenhouse. Runs in the page: true only
 * where the box is such a stand-in AND the list's own search box beside it is itself marked required, so the list is
 * still held to its answer by its own box and nothing required goes unread.
 */
export function listStandIn(n) {
  if (!n || n.tagName !== "INPUT" || n.getAttribute("role") === "combobox") return false;
  const type = (n.getAttribute("type") || "").toLowerCase();
  if (type && type !== "text") return false;
  const st = getComputedStyle(n);
  const notForPeople = n.getAttribute("aria-hidden") === "true" || (n.tabIndex === -1 && (st.opacity === "0" || st.pointerEvents === "none"));
  if (!notForPeople) return false;
  let box = n.parentElement;
  for (let d = 0; box && d < 3; d++, box = box.parentElement) {
    if (box.tagName === "FORM") return false;
    const combos = box.querySelectorAll("input[role=combobox]");
    if (combos.length > 1) return false;
    if (combos.length === 1) {
      const c = combos[0];
      const others = Array.from(box.querySelectorAll("input:not([type=hidden]), select, textarea")).filter((e) => e !== c && e !== n);
      if (others.length) return false;
      return c.getAttribute("aria-required") === "true" || c.getAttribute("required") !== null;
    }
  }
  return false;
}
