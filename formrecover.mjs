/**
 * formrecover.mjs: a value the form refused for its format, typed again as the form's own words show it, before
 * anything is sent (asr/exe, 3 Dec 2026).
 *
 * A screen refused over "Please enter a valid phone number, as (555) 555-5555" (or a ZIP code "as 12345", a date
 * "MM/DD/YYYY") held the right value in another shape. The applier's step loop gave up on the same refusal twice and
 * set the posting out for the person, who had nothing to answer. The repair, within the same visit and bounded to
 * once a screen: the box the form marks invalid is read with its own error text; where the box is a phone, a ZIP code
 * or a date and the error shows the shape it wants, the same value is typed in that shape; then the screen is pressed
 * again (a Next or Continue: never a final Submit, which goes through the read-back gate and is never pressed twice).
 * Nothing new is said: the digits and the date stay the person's own, only their punctuation changes.
 *
 *   exampleIn(text)              -> the example shape an error shows ("(555) 555-5555", "12345-6789", "MM/DD/YYYY") or ""
 *   kindOf(label, value)         -> "phone" | "zip" | "date" | null
 *   reshape(kind, value, example) -> the same value in the example's shape, or null (nothing to change, or no shape)
 *   repairFormats(frame, note)   -> how many refused boxes were typed again (reads the page; types only reshaped values)
 *
 * Pure except repairFormats, which is given the frame (no browser library is imported here).
 */

import { framesOf } from "./formverify.mjs";

// Edges by lookaround, not \b: a shape written with "#" ("###-###-####") has no word edge beside its "#".
const PHONE_EX = /(?<![0-9a-z#_])(?:\+?1[\s.-]?)?(?:\(\s*[0-9x#_]{3}\s*\)|[0-9x#_]{3})[\s.-]?[0-9x#_]{3}[\s.-]?[0-9x#_]{4}(?![0-9a-z#_])/gi;
const ZIP_EX = /(?<![0-9a-z#])(?:[0-9x#]{5}-[0-9x#]{4}|[0-9#]{5})(?![0-9a-z#-])/gi;
const DATE_EX = /(?<![0-9a-z])(?:(?:mm|dd|\d{1,2})[/.-](?:mm|dd|\d{1,2})[/.-](?:yyyy|yy|\d{4})|(?:yyyy|\d{4})[/.-](?:mm|\d{1,2})[/.-](?:dd|\d{1,2}))(?![0-9a-z])/gi;
// A placeholder shape ("(555) 555-5555", "###", "x", "MM/DD/YYYY") is the example; a number that is none of these may
// be the refused value quoted back.
const isPlaceholder = (m) => /[x#_]|mm|dd|yy/i.test(m) || /^(?:1?5{10}|5{5}|5{9}|12345|123456789)$/.test(m.replace(/\D/g, ""));

/**
 * The example shape an error's words show, by the kind asked for; "" where none. Never the refused value itself where
 * the error quotes it ("12/31/2024 is not valid, use YYYY-MM-DD"): a placeholder shape first, then the last other one.
 */
export function exampleIn(text, kind = null, value = "") {
  const s = String(text ?? "").slice(0, 400);
  const own = String(value ?? "").replace(/\D/g, "");
  const all = (re) => [...s.matchAll(re)].map((m) => m[0].trim()).filter((m) => !own || m.replace(/\D/g, "") !== own || isPlaceholder(m));
  const pick = (re) => { const m = all(re); return m.find(isPlaceholder) ?? m.at(-1) ?? ""; };
  if (kind === "phone") return pick(PHONE_EX);
  if (kind === "zip") return pick(ZIP_EX);
  if (kind === "date") return pick(DATE_EX);
  return pick(DATE_EX) || pick(PHONE_EX) || pick(ZIP_EX);
}

/** What kind of value a box holds, by its label and its value: a phone, a ZIP code, a date; null otherwise. */
export function kindOf(label, value) {
  // A box named only by its machine name ("phoneNumber", "candidate_phone") read as words.
  const l = String(label ?? "").replace(/([a-z])([A-Z])/g, "$1 $2").toLowerCase().replace(/[_.-]+/g, " ");
  const v = String(value ?? "").trim();
  if (/\b(phone|mobile|cell|telephone|tel)\b/.test(l) && v.replace(/\D/g, "").length >= 10) return "phone";
  if (/\b(zip|postal)\b/.test(l) && /^\d{5}(?:-?\d{4})?$/.test(v)) return "zip";
  if (/\bdate\b|\bdob\b|\bwhen\b|\bstart\b|\bavailab/.test(l) && (/^\d{1,2}[/.-]\d{1,2}[/.-]\d{4}$/.test(v) || /^\d{4}-\d{1,2}-\d{1,2}$/.test(v))) return "date";
  return null;
}

/** Each digit of the template taken in order from `digits`; letters (x, #, _) are digits too. Null if counts differ. */
function intoShape(template, digits) {
  const slots = (template.match(/[0-9x#_]/gi) ?? []).length;
  if (slots !== digits.length) return null;
  let i = 0;
  return template.replace(/[0-9x#_]/gi, () => digits[i++]);
}

/** The same value in the example's shape, or null (no shape shown, nothing would change, or it does not fit). */
export function reshape(kind, value, example) {
  const v = String(value ?? "").trim();
  const ex = String(example ?? "").trim();
  if (!v || !ex) return null;
  let out = null;
  if (kind === "phone") {
    let d = v.replace(/\D/g, "");
    if (d.length === 11 && d.startsWith("1")) d = d.slice(1);
    if (d.length !== 10) return null;
    const exDigits = (ex.match(/[0-9x#_]/gi) ?? []).length;
    // "+1 (555) 555-5555": the country's code is the example's own, kept as it is shown.
    if (exDigits === 11) {
      const lead = ex.match(/^\+?1/)?.[0];
      const rest = lead ? intoShape(ex.slice(lead.length), d) : null;
      out = rest == null ? null : lead + rest;
    } else out = intoShape(ex, d);
  } else if (kind === "zip") {
    const d = v.replace(/\D/g, "");
    const slots = (ex.match(/[0-9x#]/gi) ?? []).length;
    if (slots === 5) out = d.slice(0, 5).length === 5 ? d.slice(0, 5) : null;
    else if (slots === 9) out = d.length === 9 ? intoShape(ex, d) : null;
  } else if (kind === "date") {
    const m1 = v.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/);
    const m2 = v.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
    const [mo, da, yr] = m1 ? [m1[1], m1[2], m1[3]] : m2 ? [m2[2], m2[3], m2[1]] : [];
    if (!yr) return null;
    const parts = ex.split(/([/.-])/);
    if (parts.length !== 5) return null;
    const sep = parts[1];
    const pad = (n, w) => String(Number(n)).padStart(w, "0");
    const one = (tok) => {
      const t = tok.toLowerCase();
      if (/^y+$/.test(t) || /^\d{4}$/.test(t)) return t === "yy" ? String(yr).slice(2) : String(yr);
      if (t === "mm") return pad(mo, 2);
      if (t === "dd") return pad(da, 2);
      return null;
    };
    const order = [parts[0], parts[2], parts[4]];
    // A numeric example ("12/31/2024", "2024-12-31") says its order by where its year and its >12 day stand.
    if (order.every((t) => /^\d+$/.test(t))) {
      if (/^\d{4}$/.test(order[0])) out = [yr, pad(mo, 2), pad(da, 2)].join(sep);
      else if (Number(order[0]) > 12) out = [pad(da, 2), pad(mo, 2), yr].join(sep);
      else out = [pad(mo, order[0].length), pad(da, order[1].length), yr].join(sep);
    } else {
      const got = order.map(one);
      if (got.some((x) => x == null)) return null;
      out = got.join(sep);
    }
  }
  return out && out !== v ? out : null;
}

/**
 * The boxes of a frame the form marks refused (aria-invalid, or an invalid state with an error beside it), each typed
 * again where it is a phone, a ZIP code or a date whose error shows the shape it wants. `note(el, value)` records what
 * was meant for the read-back (formverify.mjs noteIntent). Returns how many were typed again.
 */
export async function repairFormats(frame, note = async () => {}) {
  const boxes = await frame.$$('input:not([type=hidden]):not([type=checkbox]):not([type=radio]):not([type=file])').catch(() => []);
  let fixed = 0;
  for (const el of boxes.slice(0, 80)) {
    const read = await el
      .evaluate((n) => {
        const shown = n.offsetParent !== null || n.getClientRects().length > 0;
        const invalid = n.getAttribute("aria-invalid") === "true" || (typeof n.matches === "function" && n.matches(":invalid") && !!n.value);
        if (!shown || !invalid || n.disabled || n.readOnly) return null;
        const own = (n.getAttribute("aria-describedby") ?? "").split(/\s+/).filter(Boolean).map((id) => document.getElementById(id)?.innerText ?? "").join(" ");
        let near = "";
        for (let p = n.parentElement, d = 0; p && d < 3 && !near; d++, p = p.parentElement) {
          const err = p.querySelector('[role=alert], .error, .fe, [class*="error" i], [data-automation-id="inputAlert"]');
          if (err && err !== n) near = err.innerText ?? "";
        }
        const lab = (n.id && document.querySelector(`label[for="${CSS.escape(n.id)}"]`)?.innerText) || n.closest("label")?.innerText || n.getAttribute("aria-label") || n.name || n.id || "";
        return { label: String(lab).replace(/\s+/g, " ").trim().slice(0, 80), value: n.value, error: `${own} ${near} ${n.validationMessage ?? ""} ${n.getAttribute("title") ?? ""} ${n.getAttribute("placeholder") ?? ""}`.replace(/\s+/g, " ").trim().slice(0, 400) };
      })
      .catch(() => null);
    if (!read) continue;
    const kind = kindOf(read.label, read.value);
    if (!kind) continue;
    const want = reshape(kind, read.value, exampleIn(read.error, kind, read.value));
    if (!want) continue;
    const cleared = await el.fill("", { timeout: 3000 }).then(() => true).catch(() => false);
    if (!cleared) continue;
    await el.type(want, { delay: 20 }).catch(() => {});
    await el.evaluate((n) => { n.dispatchEvent(new Event("change", { bubbles: true })); n.blur(); }).catch(() => {});
    const kept = String(await el.inputValue().catch(() => "")).trim();
    if (kept === want) { fixed++; await note(el, want).catch(() => {}); continue; }
    // Not kept as typed (a mask that rewrote it): the value it held is put back as it was, never left mangled.
    await el.fill(read.value, { timeout: 3000 }).catch(() => {});
  }
  return fixed;
}

/** repairFormats over every frame of the pages or frames given (formverify.mjs framesOf); the total typed again. */
export async function repairFormatsIn(where, note = async () => {}) {
  let fixed = 0;
  for (const f of framesOf(where)) fixed += await repairFormats(f, note).catch(() => 0);
  return fixed;
}
