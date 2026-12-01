/**
 * A stop note that names each item whole (apx/ans).
 *
 * Root cause of most "cut short" questions (production audit 46663625085:
 * 90 of 519 questions cut short, 43 with no whole wording anywhere): the
 * applier itself cut every item it wrote into a parked posting's note. A
 * required box left empty was named by its label kept to 60 characters, a
 * pick-one group by its question kept to 70, a refused screen's questions to
 * 90, and the note as a whole to 300. The reader had the whole label; the
 * note threw the rest away, and the answer path (answerpath.mjs stopsOf)
 * then had to treat each such item as cut short (lengths 59/60/69/70, or the
 * last item of a note at the 300 cap) and ask the person a question it
 * could not even show whole.
 *
 * Here, pure:
 * - wholeItem: an item as written into a note: the whole label, with only
 *   the note's own separators made commas. Only a label longer than
 *   ITEM_MAX (the length the answers table keeps a question to) is cut, and
 *   then always visibly, with "…", so no reader takes it for whole.
 * - fitNote: a note kept to NOTE_MAX at an item boundary where it can be;
 *   an item that has to be cut is cut visibly ("…").
 * - WHOLE_MARK: the sentence a note written this way carries, so the
 *   readers know its items were never cut silently.
 * - itemCut: the one rule for whether a note's item is cut short, shared by
 *   answerpath.mjs, questionclean.mjs and (copied, with a unit check that
 *   the two agree) src/lib/questionnaire.ts. A note without the mark is read
 *   as before (legacy lengths and the 300 cap), except that an item ending
 *   in its own question mark is whole: no cut ever ends exactly on one and
 *   leaves more of the same question unsaid. Conservative by design: an
 *   item that may be cut is treated as cut (the person is asked), never as
 *   whole (where a rule could answer a different question from its start).
 */

/** The length the answers table keeps a question to (apply.mjs recordUnknowns). */
export const ITEM_MAX = 300;
/** A parked posting's note: long enough for eight whole items. */
export const NOTE_MAX = 2000;
/** The sentence a note carries when every item in it is named whole. */
export const WHOLE_MARK = "Each item is named whole.";
export const WHOLE_RE = /\beach item (?:is |below )?named whole\b/i;

/** An item as written into a note: whole, its own separators made commas; cut only past `max`, and then visibly. Pure. */
export function wholeItem(label, max = ITEM_MAX) {
  const t = String(label ?? "").replace(/\s+/g, " ").replace(/[;|]/g, ",").trim();
  if (t.length <= max) return t;
  const head = t.slice(0, max - 1);
  const atWord = head.replace(/\s+\S*$/, "");
  return `${atWord.length >= max / 2 ? atWord : head}…`;
}

/** A refused field's name as its label: the portal's "Error-" and "The field … is required" taken off. Pure. */
export function refusedLabel(name) {
  return String(name ?? "")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/^error\s*[-:]\s*/i, "")
    .replace(/^the field\s+(.+?)\s+is required\b.*$/i, "$1")
    .replace(/([?.:*])\s+the field\b.*$/i, "$1")
    .replace(/\s+the field .+ is required\b.*$/i, "")
    .trim();
}

/** A note kept to `max`: cut at the last whole item that fits; an item that has to be cut is cut visibly. Pure. */
export function fitNote(note, max = NOTE_MAX) {
  const n = String(note ?? "");
  if (n.length <= max) return n;
  const head = n.slice(0, max + 1);
  const at = head.lastIndexOf(";");
  const colon = Math.max(head.lastIndexOf("Stopped before clicking: "), head.lastIndexOf("Stopped on: "), head.lastIndexOf("screen over: "));
  if (at > 0 && at > colon) return n.slice(0, at);
  return `${n.slice(0, max - 1)}…`;
}

/**
 * Whether one item of a note is cut short. `bare`: the item without its
 * trailing "[…]" tag; `last`: whether it is the note's last item; `whole`:
 * the whole note (the retry tail taken off). Pure.
 */
export function itemCut(bare, last, whole) {
  const b = String(bare ?? "").trim();
  if (/(\.\.\.|…)$/.test(b)) return true;
  if (/\?\s*\**$/.test(b)) return false;
  const w = String(whole ?? "");
  // Written whole, then perhaps cut by a later step's own cap (300 or 600, apply.mjs): only an exact cap length says so.
  if (WHOLE_RE.test(w)) return Boolean(last) && [299, 300, 599, 600].includes(w.length);
  return [59, 60, 69, 70].includes(b.length) || (Boolean(last) && w.length >= 299);
}

/**
 * Why an item was cut, for the reports (never its words): "visibly cut",
 * "a label kept to 60", "a group's question kept to 70", "the note's 300
 * cap", or null where it is whole. Pure.
 */
export function cutCause(bare, last, whole) {
  if (!itemCut(bare, last, whole)) return null;
  const b = String(bare ?? "").trim();
  if (/(\.\.\.|…)$/.test(b)) return /\.\.\.$/.test(b) ? "the portal's own list cut it" : "visibly cut (longer than a question is kept)";
  if ([59, 60].includes(b.length)) return "a label kept to 60";
  if ([69, 70].includes(b.length)) return "a group's question kept to 70";
  return "the note's 300 cap";
}

const textsOf = (unknown) => (unknown ?? []).map((u) => (typeof u === "string" ? u : u?.question)).filter(Boolean);
const saidWhole = (texts) => (n) => {
  const label = refusedLabel(n);
  return wholeItem(wholeFrom(label, texts) ?? label);
};

/**
 * The note of a form stopped with required items empty (apply.mjs), each
 * item whole: a refused question the portal's list cut short is named by
 * its whole wording where `unknown` holds it (read from the page, wording.mjs
 * wholeRefused). `lead`: any sentence before it. Pure.
 */
export function missingNote(filled, missing = [], unknown = [], lead = "") {
  const said = saidWhole(textsOf(unknown));
  const items = [...new Set((missing ?? []).map((m) => (/ \[[^\][]*\]$/.test(String(m)) ? wholeItem(m) : said(m))).filter(Boolean))];
  return fitNote(
    `${lead}Filled ${filled} fields, but ${missing.length} required item${missing.length === 1 ? " is" : "s are"} still empty — submitting would be rejected. ` +
      `${WHOLE_MARK} Stopped before clicking: ${items.slice(0, 8).join("; ")}`,
  );
}

/**
 * The note of a screen the portal refused to move past (apply.mjs
 * refusedScreen), each item whole. `open`: the refused items nothing on file
 * answers, where every refused item is one (null otherwise). Pure.
 */
export function refusedNote(filled, names = [], blockedBy = [], open = null, unknown = []) {
  const said = saidWhole(textsOf(unknown));
  if (open) {
    return fitNote(
      `Filled ${filled} fields, then the portal refused to move past this screen over ${open.length} question(s) ` +
        `with no answer on file (they are on the Answers page). ${WHOLE_MARK} Stopped on: ${open.slice(0, 8).map((q) => said(q).replace(/[[\]]/g, ",")).join("; ")}`,
    );
  }
  const items = names.length ? names.map(said) : (blockedBy ?? []).map((n) => wholeItem(String(n)));
  return fitNote(`Filled ${filled} fields (each item below named whole), then the portal refused to move past this screen over: ${items.join("; ")}`);
}

/**
 * The whole wording, among `texts`, of an item the note names: the one text
 * that is the item itself or starts with the item as far as it goes (its
 * last, perhaps broken, word aside). Null where none, or several different
 * ones, do. Wording only. Pure.
 */
export function wholeFrom(item, texts = []) {
  const k = (t) => String(t ?? "").toLowerCase().replace(/(\.\.\.|…)\s*$/, "").replace(/[^a-z0-9]+/g, " ").trim();
  const own = k(item);
  const stem = own.replace(/ ?\S*$/, "");
  if (stem.length < 20) return null;
  // Only an item that may be cut is completed: one shown cut ("…", "..."), or one at least as long as a
  // portal's list keeps a label (50+) and not ending in its own mark. A whole short item is never
  // swapped for a longer, different question that starts the same way.
  const it = String(item ?? "").trim();
  if (!/(\.\.\.|…)$/.test(it) && (it.length < 50 || /[?.!:)*]$/.test(it))) return null;
  const hits = new Map();
  for (const t of texts ?? []) {
    const raw = String(typeof t === "string" ? t : t?.question ?? "").replace(/\s+/g, " ").trim();
    const key = k(raw);
    if (key === own) return null;
    if (!key || key.length <= own.length - 1 || !key.startsWith(`${stem} `)) continue;
    if (!hits.has(key)) hits.set(key, raw);
  }
  return hits.size === 1 ? [...hits.values()][0] : null;
}
