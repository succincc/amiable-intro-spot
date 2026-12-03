/**
 * formverify.mjs: what the employer's form actually holds, read back from the
 * page, before any press that can send it (closure REL, 2 Dec 2026).
 *
 * The defect this closes: the answer pass could settle a question and release
 * a posting while the filler never entered that answer, and Submit could then
 * be pressed with a required box empty (e2e 46764767219: a released posting
 * pressed with its prior-employment list on "Select..."). A settled answer in
 * the database is never proof the employer's form holds it; only the page is.
 *
 * Three parts:
 *   noteIntent(el, value)  the filler says what it meant a field to hold. Kept
 *                          on the element itself under a symbol (nothing in the
 *                          markup, nothing sent), so it dies with the element.
 *   readFieldsInPage()     runs in each frame: every visible field as it stands,
 *                          read from its own control (a native select's chosen
 *                          option, a radio group's checked button, a react-select
 *                          or drawn pick-one's value inside its OWN container, a
 *                          box's text), whether it is required, whether the page
 *                          marks it invalid, and what the filler meant it to hold.
 *   verifyForm(frames)     reads every frame, repairs a field that lost what the
 *                          filler meant once by another way (select by label,
 *                          type and pick, click the label), reads again, and
 *                          says what is still wrong: required and empty, or not
 *                          holding what was meant. apply.mjs beforeFinalSubmit
 *                          asks it before anything is written down, on every
 *                          way an application is sent, and presses nothing
 *                          while it names a problem.
 *
 * Never a guess: a required field nothing was meant for is named for the
 * person, never filled here. Pure helpers are exported for unit.mjs.
 */
import { notApplicationField } from "./formintel.mjs";
import { drawnOptions } from "./drawnpick.mjs";

/** The key an intent is kept under on an element (a symbol of the page's own realm). */
export const INTENT_KEY = "applynow.intent";

/** Say what the filler meant `el` (a Playwright ElementHandle or Locator) to hold. Never throws. */
export async function noteIntent(el, value) {
  if (!el || value === undefined || value === null) return false;
  const v = typeof value === "boolean" ? (value ? "checked" : "unchecked") : String(value);
  if (!v.trim()) return false;
  return el
    .evaluate((n, [k, val]) => { try { n[Symbol.for(k)] = val; return true; } catch { return false; } }, [INTENT_KEY, v])
    .then((x) => x === true, () => false);
}

/** Words as compared: lower case, accents off, punctuation and spacing collapsed. Pure. */
export function normal(s) {
  return String(s ?? "")
    .normalize("NFKD").replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[*\u2022]/g, " ")
    .replace(/[^a-z0-9+@.]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/** Whether what a field shows is what was meant. A phone by its digits; a pick by its words. Pure. */
/** A written date as { y, m, d }: year first (ISO) or year last (month/day/year, as US forms show it). Pure. */
export function ymd(t) {
  const g = String(t ?? "").trim().match(/^(\d{1,4})[-/.](\d{1,2})[-/.](\d{1,4})$/);
  if (!g) return null;
  const [x, y2, z] = [g[1], g[2], g[3]];
  if (x.length === 4) return { y: Number(x), m: Number(y2), d: Number(z) };
  if (z.length === 4) return { y: Number(z), m: Number(x), d: Number(y2) };
  return null;
}

export function retained(intent, actual, kind = "text") {
  const want = String(intent ?? "");
  const got = String(actual ?? "");
  if (!want.trim()) return true;
  if (kind === "checkbox") return /^(checked|true|yes|on|1)$/i.test(want) ? /^checked$/i.test(got) : /^unchecked$/i.test(want) ? !/^checked$/i.test(got) : true;
  const dw = want.replace(/\D/g, "");
  const dg = got.replace(/\D/g, "");
  // A date written another way ("2024-05-01" shown as "05/01/2024"): the same year, month and day, in order.
  if (/^\d{1,4}[-/.]\d{1,2}[-/.]\d{1,4}$/.test(want.trim())) {
    const a = ymd(want);
    const b = ymd(got);
    return Boolean(a && b && a.y === b.y && a.m === b.m && a.d === b.d);
  }
  // A phone number (or any number) is kept when its digits are, however the box formats them.
  if (/^[\d\s()+.-]{7,}$/.test(want.trim()) && dw.length >= 7) return dg.length >= 7 && (dg.endsWith(dw.slice(-10)) || dw.endsWith(dg.slice(-10)));
  const a = normal(want);
  const b = normal(got);
  if (!b) return false;
  if (a === b) return true;
  // A pick may show more than was typed ("United States" as "United States of America (+1)"), or the
  // box may hold a shorter form of it; words, not letters, so "No" is never kept by "None of the above".
  const wa = a.split(" ");
  const wb = b.split(" ");
  const inside = (x, y) => x.length > 0 && x.every((w) => y.includes(w));
  // A widget that says only how many lines it holds ("1 selected") holds what was chosen as far as can be read.
  if (kind === "combo" && /^[1-9]\d* selected$/.test(b)) return true;
  if (kind === "select" || kind === "combo" || kind === "radio") return inside(wa, wb) || (wb.length >= 2 && inside(wb, wa));
  // A box may complete what was typed ("Princeton" as "Princeton, NJ, USA") or keep what its length allows.
  return inside(wa, wb) || (wb.length >= 3 && inside(wb, wa));
}

/**
 * Runs IN the page (serialised; keep it self-contained): the visible fields of
 * this document, each read from its own control. `key` is the intent key.
 */
export function readFieldsInPage(key) {
  const SYM = Symbol.for(key);
  const doc = document;
  const out = [];
  const txt = (e) => (e ? String(e.innerText || e.textContent || "").replace(/\s+/g, " ").trim() : "");
  const shown = (e) => {
    if (!e || !e.getBoundingClientRect) return false;
    const r = e.getBoundingClientRect();
    const s = getComputedStyle(e);
    if (!(r.width > 0 && r.height > 0 && s.visibility !== "hidden" && s.display !== "none" && !e.closest("[hidden], [aria-hidden=true]"))) return false;
    // What no person can see is never a field the person is asked for: pushed off the page, clipped to nothing or
    // made transparent (a trap box, agentfixtures.mjs gorse), whatever its markup says.
    if (r.right + window.scrollX <= 0 || r.bottom + window.scrollY <= 0) return false;
    for (let a = e; a && a.nodeType === 1; a = a.parentElement) {
      const st = getComputedStyle(a);
      if (st.opacity === "0") return false;
      const clip = String(st.clip || "").replace(/\s|px|,/g, "");
      if (clip === "rect(0000)" || /inset\(50%\)/.test(st.clipPath || "")) return false;
    }
    return true;
  };
  const FIELDS = "input:not([type=hidden]):not([type=submit]):not([type=button]):not([type=image]):not([type=reset]):not([type=file]):not([type=password]), select, textarea";
  const labelOf = (el) => {
    if (el.labels && el.labels.length) return txt(el.labels[0]);
    const by = el.getAttribute("aria-labelledby");
    if (by) { const t = by.split(/\s+/).map((i) => txt(doc.getElementById(i))).join(" ").trim(); if (t) return t; }
    const aria = el.getAttribute("aria-label");
    if (aria && aria.trim()) return aria.trim();
    const fs = el.closest("fieldset");
    if (fs && fs.querySelector("legend")) return txt(fs.querySelector("legend"));
    const wrap = el.closest("label");
    if (wrap) return txt(wrap);
    // A cell before the box (table forms), or the nearest label in its own container.
    const cell = el.closest("td");
    if (cell && cell.previousElementSibling) { const t = txt(cell.previousElementSibling); if (t) return t; }
    let box = el.parentElement;
    for (let d = 0; box && d < 4; d++, box = box.parentElement) {
      if (box.querySelectorAll(FIELDS).length > 1) break;
      const l = box.querySelector("label, legend, [class*=label i]");
      if (l && txt(l)) return txt(l);
    }
    return (el.getAttribute("placeholder") || el.getAttribute("name") || el.id || "").trim();
  };
  // The container that is this field's alone: climbed while it holds no other field.
  const ownBox = (el, depth = 5) => {
    let box = el.parentElement;
    let mine = el.parentElement;
    for (let d = 0; box && d < depth; d++, box = box.parentElement) {
      if (box.querySelectorAll(FIELDS).length > 1 || box.tagName === "FORM" || box === doc.body) break;
      mine = box;
    }
    return mine;
  };
  const starred = (t) => /\*\s*$|\*\s*\(required\)|\(required\)\s*$|^\s*\*/.test(String(t || ""));
  const PROMPT = /^(-+\s*)?(please\s+)?(select|choose|pick|search|start typing|type to search)\b.{0,30}$|^-+$|^select one$|^none selected$/i;
  const errorNear = (el, box) => {
    const ids = [el.getAttribute("aria-describedby"), el.getAttribute("aria-errormessage")].filter(Boolean).join(" ").split(/\s+/).filter(Boolean);
    for (const i of ids) {
      const e = doc.getElementById(i);
      const t = txt(e);
      if (t && shown(e) && /required|invalid|must|please|error|enter a|select a|can.?t be blank|not valid/i.test(t)) return t.slice(0, 120);
    }
    if (box) {
      for (const e of box.querySelectorAll('[role=alert], .error, .field-error, .error-message, [class*="error" i]:not(input):not(select):not(textarea), [class*="invalid-feedback" i]')) {
        const t = txt(e);
        if (t && shown(e) && t.length < 160 && /required|invalid|must|please|error|enter a|select a|can.?t be blank|not valid/i.test(t)) return t.slice(0, 120);
      }
    }
    return "";
  };
  const groups = new Map();
  const all = Array.from(doc.querySelectorAll(FIELDS));
  all.forEach((el, i) => {
    const type = (el.getAttribute("type") || (el.tagName === "SELECT" ? "select" : el.tagName === "TEXTAREA" ? "textarea" : "text")).toLowerCase();
    const label = labelOf(el);
    const name = el.getAttribute("name") || "";
    const id = el.id || "";
    if (/honeypot|bot[-_]?field|leave[-_]?blank/i.test(name + " " + id) || /robots? only|do not fill|don'?t fill|leave (this )?(field )?(blank|empty)/i.test(label)) return;
    const intent = el[SYM] === undefined ? null : String(el[SYM]);
    const place = {
      type, name,
      inSearch: !!el.closest('[role=search], form[action*="search" i], form[class*="search" i], form[id*="search" i], nav, [role=navigation]'),
      inBanner: !!el.closest('[id*="cookie" i], [class*="cookie" i], [id*="onetrust" i], [class*="onetrust" i], [id*="consent-banner" i], [class*="consent-banner" i]'),
      ownForm: !!(el.form && el.form.querySelectorAll("input:not([type=hidden]), select, textarea").length <= 2),
    };
    if (type === "radio" || type === "checkbox") {
      const gname = name || `#${i}`;
      const k = `${type}:${gname}`;
      let g = groups.get(k);
      if (!g) {
        const fs = el.closest("fieldset, [role=radiogroup], [role=group]");
        const ask = fs ? txt(fs.querySelector("legend, [class*=label i], label")) || fs.getAttribute("aria-label") || label : label;
        g = { i, kind: type, label: type === "checkbox" && !name.endsWith("[]") ? label : ask || label, name: gname, required: false, shown: false, value: "", picked: [], intent: null, invalid: false, error: "", place };
        groups.set(k, g);
      }
      const fs = el.closest("fieldset, [role=radiogroup], [role=group]");
      g.required = g.required || el.required || el.getAttribute("aria-required") === "true" || (fs ? fs.getAttribute("aria-required") === "true" || starred(txt(fs.querySelector("legend"))) : false) || (type === "checkbox" && starred(label));
      // A styled radio/checkbox hides its native input behind its label: the label being shown counts.
      g.shown = g.shown || shown(el) || (el.labels && Array.from(el.labels).some(shown)) || shown(el.parentElement);
      if (el.checked) g.picked.push(el.labels && el.labels.length ? txt(el.labels[0]) : el.value);
      // A tick box is kept when each box ticked (or left clear) on purpose still is; the first one that is not is named.
      if (intent !== null && type === "checkbox") {
        const on = /^(checked|true|yes|on|1)$/i.test(intent);
        if (on !== el.checked && !g.bad) g.bad = { i, intent: on ? "checked" : "unchecked", value: el.checked ? "checked" : "unchecked" };
      } else if (intent !== null && (/^(checked|true)$/i.test(intent) || el.checked || g.intent === null)) {
        g.intent = /^(checked|true)$/i.test(intent) ? (el.labels && el.labels.length ? txt(el.labels[0]) : el.value) : intent;
      }
      g.invalid = g.invalid || el.getAttribute("aria-invalid") === "true";
      if (!g.error) g.error = errorNear(el, fs || ownBox(el));
      return;
    }
    if (!shown(el)) return;
    const box = ownBox(el);
    let kind = el.tagName === "SELECT" ? "select" : el.tagName === "TEXTAREA" ? "textarea" : "text";
    let value = "";
    if (el.tagName === "SELECT") {
      const o = el.selectedIndex >= 0 ? el.options[el.selectedIndex] : null;
      value = o && String(o.value ?? "") !== "" && !PROMPT.test(txt(o)) ? txt(o) || o.value : "";
      if (el.multiple) value = Array.from(el.selectedOptions).map((x) => txt(x)).filter(Boolean).join(", ");
    } else {
      value = String(el.value ?? "");
      const combo = el.getAttribute("role") === "combobox" || /select__input|react-select|select2-search|choices__input/i.test(String(el.className || "") + " " + String(el.id || ""));
      if (combo) {
        kind = "combo";
        // Its answer is drawn in its own container (react-select's single value), never in a neighbour's.
        // Workday draws each chosen line as a pill beside its prompt box.
        const pills = box ? Array.from(box.querySelectorAll('[data-automation-id="selectedItem"]')).map(txt).filter(Boolean) : [];
        const drawn = pills.length ? { innerText: pills.join(", ") } : box ? box.querySelector('[class*="singleValue" i], [class*="single-value" i], [class*="multiValue" i], [class*="multi-value" i], .select2-selection__rendered, .choices__item--selectable') : null;
        const hidden = box ? box.querySelector("input[type=hidden]") : null;
        const multi = box ? (txt(box).match(/(\d+)\s+items?\s+selected/i) || [])[1] : null;
        if (drawn && txt(drawn) && !PROMPT.test(txt(drawn))) value = txt(drawn);
        else if (multi && Number(multi) > 0) value = `${multi} selected`;
        else if (hidden && String(hidden.value || "").trim()) value = value || String(hidden.value);
        else if (!value.trim() && box) {
          // A pick-one that draws what was picked beside its own empty search box (Paylocity, Workday prompts):
          // what its own container says that is not its question, a prompt or a complaint.
          let t = txt(box);
          for (const l of box.querySelectorAll("label, legend, [class*=label i], [role=alert], [class*=error i]")) t = t.replace(txt(l), "");
          t = t.replace(/^\*+|\*+$/g, "").trim();
          if (t && !PROMPT.test(t) && !/\b(required|is invalid|must be|error)\b/i.test(t) && t !== label) value = t.slice(0, 80);
        }
      }
    }
    if (type === "date" || type === "number" || type === "email" || type === "tel") kind = kind === "text" ? type : kind;
    const required = el.required || el.getAttribute("aria-required") === "true" || starred(label) || (el.labels && Array.from(el.labels).some((l) => !!l.querySelector('[class*="required" i], abbr[title*="required" i]')));
    out.push({ i, kind, label, name, id, required, value: value.trim(), empty: !value.trim(), intent, invalid: el.getAttribute("aria-invalid") === "true", error: errorNear(el, box), place, disabled: !!el.disabled || el.readOnly === true });
  });
  // Drawn pick-ones with no input of their own (a button or div role=combobox / listbox, Workday's "Select One").
  Array.from(doc.querySelectorAll('[role=combobox]:not(input), button[aria-haspopup=listbox]')).forEach((el, j) => {
    if (!shown(el) || el.querySelector(FIELDS)) return;
    const v = txt(el);
    const aria = String(el.getAttribute("aria-label") || "");
    // Workday says a prompt is required, and what it holds, inside its own aria-label ("Source Select One Required").
    const ariaRequired = /\sRequired$/.test(aria);
    let label = labelOf(el);
    if (label === aria.trim()) {
      label = aria.replace(/\s+Required$/, "").trim();
      const tail = " " + (v || "Select One");
      if (label.endsWith(tail)) label = label.slice(0, -tail.length).trim();
    }
    const intent = el[SYM] === undefined ? null : String(el[SYM]);
    const required = el.getAttribute("aria-required") === "true" || ariaRequired || starred(label);
    const value = v && !PROMPT.test(v) ? v : "";
    out.push({ i: -1 - j, kind: "combo", label, name: "", id: el.id || "", required, value, empty: !value, intent, invalid: el.getAttribute("aria-invalid") === "true", error: errorNear(el, ownBox(el)), place: { type: "combobox" }, disabled: el.getAttribute("aria-disabled") === "true" });
  });
  for (const g of groups.values()) {
    if (!g.shown) continue;
    const empty = !g.picked.length;
    if (g.kind === "checkbox") {
      out.push({ i: g.bad ? g.bad.i : g.i, kind: "checkbox", label: g.label, name: g.name, id: "", required: g.required, value: g.bad ? g.bad.value : empty ? "unchecked" : "checked", empty, intent: g.bad ? g.bad.intent : null, invalid: g.invalid, error: g.error, place: g.place });
      continue;
    }
    out.push({ i: g.i, kind: g.kind, label: g.label, name: g.name, id: "", required: g.required, value: g.picked.join(", "), empty, intent: g.intent, invalid: g.invalid, error: g.error, place: g.place });
  }
  return out;
}

/**
 * What is wrong with a frame's fields, as read (pure): each problem is
 * { label, why: "empty" | "not kept" | "refused", field }. A required field is
 * empty only by its own control; a field the filler meant something for must
 * show it; a field the page refuses (error text beside it) is named too.
 */
export function problemsOf(fields = []) {
  const out = [];
  for (const f of fields ?? []) {
    if (!f) continue;
    const label = String(f.label ?? "").trim();
    if (notApplicationField(label, f.place ?? {}) || /\(optional\)|^optional\b|\boptional$/i.test(label)) continue;
    if (f.disabled && !f.intent) continue;
    if (f.intent != null && !retained(f.intent, f.value, f.kind)) {
      // A checkbox meant clear and clear, or a pick that shows what was meant, is kept; anything else is not.
      out.push({ label: label || f.name || f.id || "unnamed field", why: f.empty ? "empty" : "not kept", field: f });
      continue;
    }
    if (f.required && f.empty) {
      // A checkbox meant to stay clear (marketing, never ticked) is not "empty".
      if (f.kind === "checkbox" && /^unchecked$/i.test(String(f.intent ?? ""))) continue;
      out.push({ label: label || f.name || f.id || "unnamed field", why: "empty", field: f });
      continue;
    }
    if (f.error && (f.required || f.intent != null) && !f.empty) out.push({ label: label || f.name || "unnamed field", why: "refused", field: f });
  }
  return out;
}

/** The items a stop names, one per question, each whole. Pure. */
export function problemItems(problems = []) {
  const seen = new Set();
  const out = [];
  for (const p of problems) {
    const words = String(p.label).replace(/\s+/g, " ").replace(/\s*\*+\s*$/, "").trim();
    const k = normal(words);
    if (seen.has(k)) continue;
    seen.add(k);
    out.push(p.why === "empty" ? words : p.why === "refused" ? `${words} (the form refuses what it holds: ${String(p.field?.error ?? "").slice(0, 80)})` : `${words} (the answer entered did not stay)`);
  }
  return out;
}

/** Every frame of the pages (or frames) given, once. */
export function framesOf(where) {
  const list = Array.isArray(where) ? where : where instanceof Set ? [...where] : where ? [where] : [];
  const out = new Set();
  for (const w of list) {
    if (!w) continue;
    if (typeof w.frames === "function") { for (const f of w.frames()) out.add(f); continue; }
    if (typeof w.evaluate === "function") out.add(w);
  }
  return [...out];
}

const FIELD_SEL = "input:not([type=hidden]):not([type=submit]):not([type=button]):not([type=image]):not([type=reset]):not([type=file]):not([type=password]), select, textarea";

/** Read every frame. Frames that cannot be read (gone, cross-site and closed) are counted, never called empty. */
export async function readAll(where) {
  const read = [];
  let unread = 0;
  for (const f of framesOf(where)) {
    try {
      if (typeof f.isDetached === "function" && f.isDetached()) continue;
      const fields = await f.evaluate(readFieldsInPage, INTENT_KEY);
      read.push({ frame: f, fields: Array.isArray(fields) ? fields : [] });
    } catch {
      unread++;
    }
  }
  return { read, unread };
}

/**
 * A drawn pick-one (a button or div that opens a list: Workday's "Select One") that lost its line: opened
 * again and the line that says exactly what was meant chosen; nothing else is ever taken in its place.
 */
async function repairDrawn(frame, f) {
  const el = (await frame.$$("[role=combobox]:not(input), button[aria-haspopup=listbox]").catch(() => []))[-1 - f.i];
  if (!el) return false;
  const want = String(f.intent);
  try {
    await el.scrollIntoViewIfNeeded({ timeout: 2000 }).catch(() => {});
    await el.click({ timeout: 3000 }).catch(() => el.click({ force: true, timeout: 3000 }));
    await new Promise((r) => setTimeout(r, 600));
    // This widget's own list where it names one; otherwise the lists shown.
    const own = await el.getAttribute("aria-controls").catch(() => null);
    const options = await frame.$$(own ? `[id="${String(own).replace(/["\\]/g, "")}"] [role=option]` : "[role=listbox] [role=option], [role=option]").catch(() => []);
    const seen = [];
    for (const o of options.slice(0, 300)) {
      if (!(await o.isVisible().catch(() => false))) continue;
      seen.push({ o, t: ((await o.innerText().catch(() => "")) || "").replace(/\s+/g, " ").trim() });
    }
    const pick = seen.find((x) => normal(x.t) === normal(want));
    if (!pick) { await el.press("Escape").catch(() => {}); return false; }
    await pick.o.click({ timeout: 3000 }).catch(() => pick.o.click({ force: true, timeout: 3000 }).catch(() => {}));
    return true;
  } catch {
    return false;
  }
}

/** One more try for a field that did not keep what was meant, by another way than the filler's. */
async function repairOne(frame, f) {
  if (f.intent == null) return false;
  if (f.i < 0) return repairDrawn(frame, f);
  const el = (await frame.$$(FIELD_SEL).catch(() => []))[f.i];
  if (!el) return false;
  const want = String(f.intent);
  try {
    if (f.kind === "select") {
      const options = await el.evaluate((s) => Array.from(s.options).map((o) => ({ t: (o.innerText || o.textContent || "").replace(/\s+/g, " ").trim(), v: o.value }))).catch(() => []);
      // The line that says exactly what was meant first; a longer line holding its words only after.
      const hit = options.find((o) => normal(o.t) === normal(want) && o.v !== "") ?? options.find((o) => retained(want, o.t, "select") && o.v !== "") ?? options.find((o) => normal(o.v) === normal(want));
      if (!hit) return false;
      await el.selectOption({ value: hit.v }, { timeout: 3000 });
      // A keyboard pick for a select whose own handler did not see the programmatic one.
      await el.evaluate((s) => { s.dispatchEvent(new Event("input", { bubbles: true })); s.dispatchEvent(new Event("change", { bubbles: true })); }).catch(() => {});
      return true;
    }
    if (f.kind === "checkbox") {
      const on = /^(checked|true|yes|on|1)$/i.test(want);
      await el.evaluate((n, on2) => {
        if (n.checked === on2) return;
        const lab = (n.labels && n.labels[0]) || n.closest("label");
        if (lab) lab.click(); else n.click();
      }, on);
      return true;
    }
    if (f.kind === "radio") {
      const name = await el.getAttribute("name").catch(() => null);
      const radios = name ? await frame.$$(`input[type=radio][name="${String(name).replace(/["\\]/g, "\\$&")}"]`).catch(() => []) : [el];
      for (const r of radios) {
        const t = await r.evaluate((n) => ((n.labels && n.labels[0] && (n.labels[0].innerText || n.labels[0].textContent)) || n.value || "").replace(/\s+/g, " ").trim()).catch(() => "");
        if (normal(t) === normal(want) || retained(want, t, "radio")) {
          await r.evaluate((n) => { const lab = (n.labels && n.labels[0]) || n.closest("label"); if (lab) lab.click(); else n.click(); });
          return true;
        }
      }
      return false;
    }
    if (f.kind === "combo") {
      // Type and pick: the words typed, the list's own option chosen by its words, else Enter.
      await el.click({ timeout: 3000 }).catch(() => {});
      await el.fill("", { timeout: 2000 }).catch(() => {});
      await el.type(want.slice(0, 40), { delay: 30 });
      await frame.waitForTimeout?.(700);
      const options = await frame.$$("[role=option]").catch(() => []);
      const seen = [];
      for (const o of options.slice(0, 200)) {
        if (!(await o.isVisible().catch(() => false))) continue;
        seen.push({ o, t: ((await o.innerText().catch(() => "")) || "").replace(/\s+/g, " ").trim() });
      }
      // Assurance (round 46983934974): a list drawn with no roles at all (the live Greenhouse phone country, 244
      // lines) is read as the filler reads it (drawnpick.mjs), cleared first so every line shows; the same rule
      // below then takes only the line that was meant.
      if (!seen.length) {
        const page = typeof frame.page === "function" ? frame.page() : frame;
        await el.fill("", { timeout: 2000 }).catch(() => {});
        for (const d of (await drawnOptions(page, frame, el).catch(() => [])).slice(0, 400)) seen.push({ o: d.el, t: String(d.text ?? "").replace(/\s+/g, " ").trim() });
      }
      // Exactly the line that was chosen first ("United States +1", never "United States Minor Outlying Islands +1").
      const pick = seen.find((x) => normal(x.t) === normal(want)) ?? seen.find((x) => retained(want, x.t, "combo"));
      if (pick) { await pick.o.click({ timeout: 3000 }).catch(() => pick.o.click({ force: true, timeout: 3000 }).catch(() => {})); return true; }
      // No line says what was meant: nothing is taken in its place (Enter would take whatever line is first).
      await el.fill("", { timeout: 2000 }).catch(() => {});
      await el.press("Escape").catch(() => {});
      return false;
    }
    // A box: typed again, the way a person types, then left.
    await el.fill("", { timeout: 3000 }).catch(() => {});
    await el.type(want, { delay: 15 });
    await el.evaluate((n) => n.blur()).catch(() => {});
    return true;
  } catch {
    return false;
  }
}

/**
 * Read every frame, repair once what did not keep the filler's answer, read
 * again. { ok, problems, items, fields, unread, repaired }. ok is false while
 * any required field is empty or any meant answer is not held. Never throws.
 */
export async function verifyForm(where, { repair = true } = {}) {
  try {
    let { read, unread } = await readAll(where);
    let problems = read.flatMap((r) => problemsOf(r.fields).map((p) => ({ ...p, frame: r.frame })));
    let repaired = 0;
    // Two rounds at most: re-entering one field can redraw its neighbour (a country chosen again empties the number).
    for (let round = 0; repair && round < 2 && problems.some((p) => p.field?.intent != null); round++) {
      let now = 0;
      for (const p of problems) if (p.field?.intent != null && (await repairOne(p.frame, p.field))) now++;
      if (!now) break;
      repaired += now;
      await new Promise((r) => setTimeout(r, 400));
      ({ read, unread } = await readAll(where));
      problems = read.flatMap((r) => problemsOf(r.fields).map((p) => ({ ...p, frame: r.frame })));
    }
    const fields = read.reduce((n, r) => n + r.fields.length, 0);
    return { ok: problems.length === 0, problems: problems.map(({ frame, ...p }) => p), items: problemItems(problems), fields, unread, repaired, frames: read.length };
  } catch (e) {
    // Never pressed on a form that could not be read back.
    return { ok: false, problems: [], items: ["the form could not be read back before Submit"], fields: 0, unread: 1, repaired: 0, frames: 0, error: String(e?.message ?? e).slice(0, 80) };
  }
}

/** Counts for the public log: never a label or a value. Pure. */
export function verifySummary(v) {
  if (!v) return "not read";
  const by = (w) => (v.problems ?? []).filter((p) => p.why === w).length;
  return `${v.fields ?? 0} field(s) in ${v.frames ?? 0} frame(s) read back; ${by("empty")} required empty, ${by("not kept")} not kept, ${by("refused")} refused; ${v.repaired ?? 0} repaired${v.unread ? `; ${v.unread} frame(s) unreadable` : ""}`;
}
