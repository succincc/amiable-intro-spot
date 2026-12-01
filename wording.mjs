/**
 * A question whole, where a portal's own error list cut it short.
 *
 * Workday names a refused field in its error list by the first 60 to 90
 * characters of its label ("The field Have you ever worked a... is
 * required"), and the applier's note keeps no more. The label itself is on
 * the page: when a screen is refused, the applier reads the page's labels
 * (a read, nothing pressed or typed) and records each refused question it
 * finds whole as a question waiting for the person's answer (apply.mjs
 * recordUnknowns), so the review asks it once in its own words and the
 * answer path reads it whole (answerpath.mjs fullWording).
 *
 * And the other way: the writings of the person's own record a cut stop is
 * matched against (wordingRows), for answerback.mjs and the reports.
 */
import { questionKey } from "./normalize.mjs";

/** The stem of a cut writing: its words, the last (perhaps broken) one aside. */
export function stemKey(text) {
  return questionKey(String(text ?? "").replace(/(\.\.\.|…)\s*$/, "")).replace(/ ?\S*$/, "");
}

/**
 * The one text of `texts` that starts with all of `name` (its last,
 * perhaps broken, word aside) and says more; null where none or several
 * different ones do, or the start is too short to tell (under 20 letters).
 */
export function wholeOf(name, texts = []) {
  const stem = stemKey(name);
  if (stem.length < 20) return null;
  const own = questionKey(name);
  const hits = new Map();
  for (const t of texts ?? []) {
    const raw = String(t ?? "").replace(/\s+/g, " ").replace(/\s*\*\s*$/, "").trim();
    if (raw.length > 1200 || raw.length < 10) continue;
    const k = questionKey(raw);
    // apx/ans: a label on the page that is the name itself says the name was whole: nothing to complete, and
    // never a longer, different question that happens to start the same way.
    if (k === own) return null;
    if (!k.startsWith(`${stem} `)) continue;
    if (!hits.has(k)) hits.set(k, raw);
  }
  if (hits.size === 1) return [...hits.values()][0];
  // apx/ans: a label and the boxes around it (its group, its fieldset) read as several texts that all start
  // with the label: the label is the one the others hold whole, its own last mark included ("?", ".", ":"),
  // so two different questions with the same start ("... an employee?" and "... an employee or contractor?")
  // are never taken for one.
  const flat = (t) => String(t).replace(/\*/g, " ").replace(/\s+/g, " ").trim();
  const byLength = [...hits.values()].sort((a, b) => flat(a).length - flat(b).length);
  const label = flat(byLength[0]);
  if (/[?.:]$/.test(label) && byLength.slice(1).every((t) => flat(t).startsWith(`${label} `) || flat(t) === label)) return byLength[0];
  return null;
}

/** A refused name as the field's label: Workday's "Error-" and its "The field ... is required" aside. */
function clean(n) {
  return String(n ?? "").replace(/^error\s*[-:]\s*/i, "").replace(/\s+the field .+ is required\b.*$/i, "").replace(/^the field\s+(.+?)\s+is required\.?$/i, "$1").trim();
}

/** The refused names an unknown question already holds whole (formkit.mjs unanswered, the same way round). */
function heldWhole(name, unknown = []) {
  const stem = stemKey(name);
  return (unknown ?? []).some((u) => {
    const k = questionKey(typeof u === "string" ? u : u?.question);
    return k && stem.length >= 6 && k.startsWith(stem);
  });
}

/**
 * The refused questions read whole from the page: [{ question, type }] for
 * each name the error list cut short that no unknown question already
 * holds and exactly one label on the page completes. `frame` is the page or
 * the form's frame; only read.
 */
export async function wholeRefused(frame, names = [], unknown = []) {
  const want = (names ?? []).map(clean).filter((n) => stemKey(n).length >= 20 && !heldWhole(n, unknown));
  if (!want.length || !frame?.evaluate) return [];
  let texts = [];
  try {
    texts = await frame.evaluate(() => {
      const out = [];
      const sel = 'label, legend, [data-automation-id*="formLabel"], [data-automation-id*="richText"], [id$="-label"], [id*="label" i], [role="group"] > :first-child, fieldset > :first-child, p, h3, h4';
      for (const el of Array.from(document.querySelectorAll(sel)).slice(0, 1500)) {
        const t = (el.innerText || el.textContent || "").replace(/\s+/g, " ").trim();
        if (t.length >= 10 && t.length <= 1200) out.push(t);
      }
      // apx/ans: a question a box names only by reference (aria-labelledby / aria-describedby), read whole.
      for (const el of Array.from(document.querySelectorAll("[aria-labelledby], [aria-describedby]")).slice(0, 400)) {
        for (const id of `${el.getAttribute("aria-labelledby") ?? ""} ${el.getAttribute("aria-describedby") ?? ""}`.split(/\s+/).filter(Boolean)) {
          const ref = document.getElementById(id);
          const t = (ref?.innerText || ref?.textContent || "").replace(/\s+/g, " ").trim();
          if (t.length >= 10 && t.length <= 1200 && !out.includes(t)) out.push(t);
        }
      }
      return out;
    });
  } catch {
    texts = [];
  }
  const out = [];
  for (const n of want) {
    const whole = wholeOf(clean(n), texts);
    if (whole && !out.some((o) => o.question === whole)) out.push({ question: whole.slice(0, 300), type: "text" });
  }
  return out;
}

/**
 * The writings of the person's own record a cut stop may be completed from,
 * each { question, options }: every answers row (answered since or not),
 * the questions of past applications (past_application_audit.answers),
 * the stops earlier notes named (posting_reconsiderations.before_note) and
 * the questions a posting's own text asks. Wording only: never an answer.
 */
export function wordingRows({ answers = [], audits = [], notes = [], descriptions = [] } = {}, stopsOf = null) {
  const out = [];
  for (const a of answers ?? []) if (a?.question || a?.q_key) out.push({ question: a.question || a.q_key, q_key: a.q_key, options: a.options ?? [], from: "answers" });
  for (const r of audits ?? []) {
    for (const x of Array.isArray(r?.answers) ? r.answers : []) {
      const q = x?.question ?? x?.q ?? x?.label;
      if (q) out.push({ question: String(q), options: [], from: "past applications" });
    }
  }
  if (stopsOf) for (const n of notes ?? []) for (const s of stopsOf(n)) if (!s.cut) out.push({ question: s.item, options: [], from: "earlier notes" });
  for (const d of descriptions ?? []) {
    for (const m of String(d ?? "").match(/[A-Z][^.?!\n]{25,300}\?/g) ?? []) out.push({ question: m.trim(), options: [], from: "posting text" });
  }
  return out;
}
