/**
 * formstate.mjs: what an application form held when Submit was pressed,
 * kept with the application (2 Dec 2026, the owner's requirement: "securely
 * retain the exact submitted resume, relevant form answers, professional
 * responses and submission evidence").
 *
 * The resume sent is kept by resumesubmit.mjs (resume_submissions). This
 * keeps the rest: right after the submit gate says yes and right before the
 * press, every visible field of the form as it stands, by its label: what
 * was typed, chosen, ticked and written, open-ended answers included. That
 * is the form's own state, so it is the same for every hiring system and
 * every way the engine filled it.
 *
 * Never kept: passwords, files, hidden fields, and any field whose label is
 * a social security number, a date of birth, a bank or card number (those are
 * never typed by the engine either). Values and labels are capped in length.
 *
 * Where: public.application_evidence (migration 20261205120000), one row per
 * press, the person's own (row level security; removed with the posting and
 * with the person; nobody can change a row once written). Feature-detected:
 * without the table nothing is written and the application goes on. A write
 * that fails never holds up the press.
 */

/** A label for a secret the engine never types and evidence never keeps. Pure. */
export const NEVER_KEPT = /\b(ssn|social security|social insurance|sin number|date of birth|birth ?date|dob|bank account|routing number|account number|credit card|card number|cvv|cvc|iban|password|passcode|one[- ]time code|verification code)\b/i;

/** Runs in the page: the visible fields of the form as they stand. Kept self-contained (it is serialised). */
export function readFormState(root) {
  const doc = root && root.ownerDocument ? root.ownerDocument : document;
  const scope = root && root.querySelectorAll ? root : doc;
  const visible = (el) => {
    const r = el.getBoundingClientRect();
    const s = doc.defaultView.getComputedStyle(el);
    return r.width > 0 && r.height > 0 && s.visibility !== "hidden" && s.display !== "none";
  };
  const text = (el) => (el ? String(el.innerText || el.textContent || "").replace(/\s+/g, " ").trim() : "");
  const labelOf = (el) => {
    if (el.labels && el.labels.length) return text(el.labels[0]);
    const by = el.getAttribute("aria-labelledby");
    if (by) return by.split(/\s+/).map((i) => text(doc.getElementById(i))).join(" ").trim();
    const aria = el.getAttribute("aria-label");
    if (aria) return aria.trim();
    const fs = el.closest("fieldset");
    if (fs && fs.querySelector("legend")) return text(fs.querySelector("legend"));
    const wrap = el.closest("label");
    if (wrap) return text(wrap);
    return (el.getAttribute("placeholder") || el.getAttribute("name") || "").trim();
  };
  const out = [];
  const seenGroups = new Set();
  for (const el of scope.querySelectorAll("input, select, textarea")) {
    if (out.length >= 150) break;
    const type = (el.getAttribute("type") || el.tagName).toLowerCase();
    if (["password", "file", "hidden", "submit", "button", "image", "reset"].includes(type)) continue;
    if (!visible(el)) continue;
    let value = "";
    if (el.tagName === "SELECT") value = el.selectedIndex >= 0 ? text(el.options[el.selectedIndex]) : "";
    else if (type === "radio") {
      if (seenGroups.has(el.name)) continue;
      seenGroups.add(el.name);
      const on = el.name ? scope.querySelector(`input[type=radio][name="${CSS.escape(el.name)}"]:checked`) : (el.checked ? el : null);
      value = on ? (on.labels && on.labels.length ? text(on.labels[0]) : on.value) : "";
      const fs = el.closest("fieldset");
      out.push({ q: fs && fs.querySelector("legend") ? text(fs.querySelector("legend")) : labelOf(el), a: value, t: "choice" });
      continue;
    } else if (type === "checkbox") value = el.checked ? "checked" : "not checked";
    else value = String(el.value || "");
    out.push({ q: labelOf(el), a: value, t: el.tagName === "TEXTAREA" ? "text" : type });
  }
  return out;
}

/** The fields as kept: never a secret, every string capped, empty labels and values dropped. Pure. */
/**
 * A label as words: camelCase, snake_case, dots and dashes split, letters
 * spaced out one by one joined ("S.S.N." -> "ssn"), so "socialSecurityNumber",
 * "ssn_field", "Social-Security Number" and "S.S.N." all read as what they are.
 */
export function labelWords(label) {
  return String(label ?? "")
    .replace(/([a-z])([A-Z])/g, "$1 $2")
    .replace(/[_\-.:/\\|()[\]{}]+/g, " ")
    .replace(/\b(?:[a-z] ){1,}[a-z]\b/gi, (m) => m.replace(/ /g, ""))
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();
}

/** Words a label must never carry for its value to be kept (read over the WHOLE label, not its first 300 characters). */
const NEVER_KEPT_WORDS = /\b(ssn|social ?security|social ?insurance|sin number|tax ?id|tin|itin|date ?of ?birth|dateofbirth|birth ?date|birthdate|birthday|dob|bank ?account|routing ?number|account ?number|credit ?card|debit ?card|card ?number|cvv|cvc|iban|swift|password|passcode|pin|one ?time ?code|verification ?code|security ?code|driver'?s? ?licen[cs]e ?number|passport ?number)\b/;

/** A value that is itself a secret whatever its label says: an SSN shape, nine digits alone, or a payment card number (Luhn). */
export function secretValue(value) {
  const v = String(value ?? "").trim();
  if (/^\d{3}[- ]?\d{2}[- ]?\d{4}$/.test(v)) return true;
  const digits = v.replace(/[\s-]/g, "");
  return /^\d{13,19}$/.test(digits) && luhn(digits);
}

/** Whether a run of digits passes the card-number check (Luhn). */
function luhn(digits) {
  let sum = 0;
  for (let i = 0; i < digits.length; i++) {
    let d = Number(digits[digits.length - 1 - i]);
    if (i % 2 === 1) { d *= 2; if (d > 9) d -= 9; }
    sum += d;
  }
  return sum % 10 === 0;
}

/** What stands where an identifier was, inside a kept answer. */
export const NOT_KEPT = "[not kept]";
/** An SSN shape inside longer text: 3-2-4 digits with the same dash or space between, or nine digits alone, not part of a longer number. */
export const SSN_INSIDE = /(?<![\d+$.,-])(?:\d{3}([- ])\d{2}\1\d{4}|\d{9})(?![\d-]|[.,]\d)/g;
/** A run of digit groups (single spaces or dashes between) long enough to hold a card number. */
export const CARD_RUN = /(?<![\d-])\d+(?:[ -]\d+)*(?![\d-])/g;

/**
 * A kept answer with any SSN shape or payment card number inside it replaced
 * by "[not kept]" (QA-D3): the same shapes secretValue refuses as a whole
 * value. A card number is 13 to 19 digits that pass the Luhn check, taken as
 * whole digit groups (longest first), so a phone number, a postal code, a
 * year or a salary stays as written. Pure.
 */
export function redactInside(value) {
  const text = String(value ?? "");
  const cards = text.replace(CARD_RUN, (run) => {
    const groups = run.split(/[ -]/);
    if (run.replace(/[ -]/g, "").length < 13) return run;
    const seps = run.match(/[ -]/g) ?? [];
    let out = "";
    let i = 0;
    while (i < groups.length) {
      let hit = 0;
      let digits = "";
      for (let j = i; j < groups.length && digits.length + groups[j].length <= 19; j++) {
        digits += groups[j];
        if (digits.length >= 13 && luhn(digits)) hit = j - i + 1;
      }
      out += hit ? NOT_KEPT : groups[i];
      i += hit || 1;
      if (i < groups.length) out += seps[i - 1];
    }
    return out;
  });
  return cards.replace(SSN_INSIDE, NOT_KEPT);
}

export function keepable(fields) {
  const out = [];
  for (const f of Array.isArray(fields) ? fields : []) {
    const whole = String(f?.q ?? "").replace(/\s+/g, " ").trim();
    const q = whole.slice(0, 300);
    const a = String(f?.a ?? "").trim().slice(0, 4000);
    if (!q && !a) continue;
    if (NEVER_KEPT.test(whole) || NEVER_KEPT_WORDS.test(labelWords(whole))) continue;
    if (secretValue(a)) continue;
    out.push({ q, a: redactInside(a), t: String(f?.t ?? "").slice(0, 12) });
  }
  return out.slice(0, 150);
}

export const EVIDENCE = { kept: 0, skipped: 0, failed: 0 };
let TABLE;

/**
 * Read the form (a frame or element handle the engine is filling) and keep
 * what it holds for this application. Returns "kept", "no-table" or
 * "failed"; never throws.
 */
export async function keepEvidence(db, { jobId, form, where = "form" }) {
  if (TABLE === false || process.env.APPLICATION_EVIDENCE === "off" || !jobId || !form) { EVIDENCE.skipped++; return "no-table"; }
  try {
    const raw = await form.evaluate(readFormState).catch(() => null);
    const fields = keepable(raw ?? []);
    await db("application_evidence", {
      method: "POST",
      headers: { Prefer: "return=minimal" },
      body: JSON.stringify({ job_id: jobId, stage: String(where).slice(0, 60), fields, field_count: fields.length }),
    });
    TABLE = true;
    EVIDENCE.kept++;
    return "kept";
  } catch (e) {
    if (/PGRST205|42P01|application_evidence/.test(String(e?.message ?? e)) && /does not exist|could not find|schema cache/i.test(String(e?.message ?? e))) { TABLE = false; EVIDENCE.skipped++; return "no-table"; }
    EVIDENCE.failed++;
    return "failed";
  }
}
export function resetEvidence() { TABLE = undefined; for (const k of Object.keys(EVIDENCE)) EVIDENCE[k] = 0; }
