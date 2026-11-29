/**
 * What a form is made of, shared by every portal's filler: which controls
 * count as fields, what kind of item a required one is, what a refusal
 * names, and which of the refused items have no answer on file.
 *
 * Workday draws most of its questions as buttons that open lists, groups of
 * role=radio and spinbuttons, not as inputs. A screen of nothing but those
 * was read as "no fields at all" and filed as never having reached a form,
 * when it was the application refusing to move on over a question; and a
 * refusal over questions nothing on file answers was filed as this
 * program's defect, when the answers are the person's to give. These are
 * the pieces each of those decisions is made from, pure, so they have their
 * own checks, and the same for Workday and for a careers site's own form.
 */

/** Every control a person fills in, native or drawn by the portal. */
export const FIELD_SELECTOR = [
  "input:not([type=hidden]):not([type=submit]):not([type=button]):not([type=image]):not([type=reset])",
  "textarea",
  "select",
  'button[aria-haspopup="listbox"]',
  '[role=combobox]',
  '[role=radio]',
  '[role=checkbox]',
  '[role=spinbutton]',
  '[data-automation-id="multiselectInputContainer"]',
].join(", ");

const plain = (t) => String(t ?? "").replace(/\s+/g, " ").trim();
const words = (t) => plain(t).toLowerCase().replace(/^error\s*[-:]\s*/i, "").replace(/[^a-z0-9 ]+/g, " ").replace(/\s+/g, " ").trim();

/**
 * The items a refused screen names, in its own words: "Error-<label>" with
 * the "Error-" taken off, the list's own heading ("Errors Found") left out,
 * each once.
 */
export function refusalNames(rejected) {
  const out = [];
  for (const r of rejected ?? []) {
    const raw = typeof r === "string" ? r : r?.id === "errorHeading" && r?.shows ? r.shows : r?.label || r?.shows || r?.id || "";
    // A banner holding the whole list: each "Error-" is an item.
    for (const piece of plain(raw).split(/\s*(?=\bError\s*[-:])/)) {
      const t = plain(piece).replace(/^errors? found\s*/i, "").replace(/^error\s*[-:]\s*/i, "").replace(/^\s*errors?\s*$/i, "").trim();
      if (!t || t.length < 3 || /^(select one|search|errors?|errors found)$/i.test(t)) continue;
      // A portal's own id for its error list ("errorMessage", "errorBanner") names no field.
      if (/^[a-z]+(?:[A-Z][a-z]*)+$/.test(t) && /error|alert|banner|message/i.test(t)) continue;
      if (!out.some((o) => words(o).startsWith(words(t)) || words(t).startsWith(words(o)))) out.push(t);
    }
  }
  return out;
}

/**
 * Which refused items are questions nothing on file answers: an item and an
 * unanswered question are the same when one's words begin the other's
 * (the portal cuts its list short; the applier's label may carry more).
 */
export function unanswered(names, questions) {
  const asked = (questions ?? []).map((q) => words(typeof q === "string" ? q : q?.question)).filter((q) => q.length >= 6);
  return (names ?? []).filter((n) => {
    const w = words(n);
    if (w.length < 6) return false;
    return asked.some((q) => q.startsWith(w.slice(0, 40)) || w.startsWith(q.slice(0, 40)));
  });
}

/**
 * The kind of a required item, by its words or its portal id: what a
 * report can count without saying anything the item said.
 */
export function itemKind(text) {
  const t = String(text ?? "").toLowerCase().replace(/^\s*error\s*[-:]\s*/, "").trim();
  if (/datesection(month|day|year)|^(month|day|year)$|\b(month|day|year)\b.*\b(input|spin)|\bdate\b/.test(t)) return "date";
  if (/password/.test(t)) return "password";
  if (/social security|\bssn\b|date of birth|birth ?date/.test(t)) return "private detail";
  if (/resume|\bcv\b|curriculum/.test(t)) return "resume";
  if (/hear about|source|referr(al|ed) by|how did you (find|learn)/.test(t)) return "how they heard";
  if (/previous(ly)? (work|employ)|former employee|candidateispreviousworker|worked (for|at) .* before|rehire/.test(t)) return "previous employment";
  if (/sponsor/.test(t)) return "sponsorship";
  if (/authori[sz]ed|eligible to work|right to work|work permit/.test(t)) return "work authorisation";
  if (/citizen|clearance/.test(t)) return "citizenship or clearance";
  if (/disabilit|veteran|gender|\bsex\b|ethnic|race|hispanic|self[- ]?ident|pronoun|sexual orientation/.test(t)) return "self-identification";
  if (/agree|consent|terms|acknowledg|certif|attest|privacy/.test(t)) return "agreement";
  if (/\b(1[68]|21) (years|or older)|\bare you (at least )?(1[68]|21)\b|\bage\b|years of age/.test(t)) return "age";
  if (/phone|mobile|device type/.test(t)) return "phone";
  if (/address|city|state|postal|zip|country|county|region/.test(t)) return "address";
  if (/e-?mail/.test(t)) return "email";
  if (/\bname\b/.test(t)) return "name";
  if (/salary|pay|compensation|rate|wage/.test(t)) return "pay";
  if (/start|availab|shift|hours|schedule|relocat|travel|commute/.test(t)) return "availability";
  if (/convict|felon|criminal|background/.test(t)) return "background";
  if (/licen[cs]e|certificat|degree|education|school|gpa/.test(t)) return "qualification";
  if (/\?/.test(t) || /^(are|do|did|have|has|will|would|can|could|is|if|please|what|which|how|why|describe|tell)\b/.test(t)) return "a question";
  return "other";
}

/**
 * A stop's items, by kind: the part of a note after "Stopped before
 * clicking:", "refused to move past this screen over:" or "Stopped on:",
 * split into its items and each counted by kind. For the reporters.
 */
export function stopItems(note) {
  const n = String(note ?? "");
  const m = n.match(/(?:stopped before clicking|refused to move past this screen over|stopped on|the page offered)\s*:\s*(.*)$/i);
  if (!m) return [];
  return m[1].split(/\s*(?:;|\s\|\s)\s*/).map((x) => x.replace(/\[the same again.*$/i, "").trim()).filter(Boolean).map(itemKind);
}

/**
 * The question a drawn control asks, once. A label read from a Workday list
 * button is its label, then its aria-label (the label again, and "Select
 * One Required"), then its id: "will you … status? will you … status? select
 * one required in-q-7". Read that way a question is two questions, and the
 * rules decline a question that sets two conditions. The first copy,
 * without the widget's own words.
 */
export function questionOf(label) {
  let t = plain(label).replace(/\*/g, "");
  t = t.replace(/\s+(?:select one|required|search|choose one|please select)(?:\s+(?:select one|required|search))*\b.*$/i, "").trim();
  const w = t.split(" ");
  for (let i = 3; i < w.length; i++) {
    const m = Math.min(6, w.length - i);
    if (m < 3) break;
    if (w.slice(i, i + m).join(" ").toLowerCase() === w.slice(0, m).join(" ").toLowerCase()) return w.slice(0, i).join(" ").trim();
  }
  return t;
}

/**
 * A page's address after Submit that is the portal's own confirmation:
 * Greenhouse's job boards go on to ".../jobs/<id>/confirmation", and an
 * employer's board that embeds one is sent on to its own thank-you page
 * ("/thank-you", "?submitted=true"). Taken only where the address has
 * changed from the form's and the form is gone from the page: a page that
 * merely mentions thanks proves nothing, and nothing here ever presses
 * anything again.
 */
export function confirmationAddress(before, now) {
  let a, b;
  try { a = new URL(before); b = new URL(now); } catch { return false; }
  if (a.href.replace(/#.*$/, "") === b.href.replace(/#.*$/, "")) return false;
  const path = b.pathname.toLowerCase();
  if (/\/(confirmation|confirmed|application[-_]?(submitted|received|complete|confirmation)|thank[-_]?you|thanks|success|submitted)(\/|$|\.html?$)/.test(path)) return true;
  return /[?&](submitted|application_submitted|applied|success|thank[-_]?you)=(true|1|yes)\b/i.test(b.search);
}
