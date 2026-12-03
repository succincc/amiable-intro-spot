/**
 * labelagain.mjs: a question as the form asks it once, where the stored label says it again.
 *
 * Production, 2 Dec 2026 (the masked wordings of the answers audit): a third of the wordings no reader took were one
 * question followed by itself in a form's own machinery, which every reader then weighed as a second question:
 *   - the field's validation message: "Will you require sponsorship? The field Will you require sponsorship? is required";
 *   - the accessible name read after the label with the form's emphasised words left out ("Will you now or in the
 *     future require sponsorship for employment visa status? Will you now or in the future require for visa status?");
 *   - a select's placeholder ("...brand?* Select..").
 * onceAsked returns the first question alone only where what follows is nothing but that: the same words in the same
 * order (every word of the tail is a word of the question, in order, at least three of them and at least a third of
 * the question), never where the tail brings a word of its own or the copy drops a "not", "no" or "never" (a form
 * that asks the question and its opposite is read as it stands). Otherwise the label is returned unchanged. Pure.
 */
/** A label's words as written: lower case, without punctuation (never normalize.mjs questionKey: its spellings join words, and a copy cut short must still match). */
const wordsOf = (t) => String(t ?? "").toLowerCase().normalize("NFKD").replace(/[\u0300-\u036f]/g, "").replace(/['\u2019]/g, "").replace(/[^a-z0-9+ ]+/g, " ").split(" ").filter(Boolean);

const NEGATION = new Set(["not", "no", "never", "non", "without", "unless", "except"]);
const PLACEHOLDER = /(?:\*\s*)?(?:select|choose|please select)\s*(?:\.{2,}|…|one)?\s*(?:required)?\s*$/i;
const FIELD_HEAD = /^(?:the\s+field|field)(?:\s+|$)/i;
const FIELD_TAIL = /\s*(?:is|are)(?:\s+(?:a\s+)?(?:required|mandatory|missing|invalid|empty|blank)(?:\s+field)?\.?)?\s*$|\s+(?:must be (?:completed|answered|filled(?: in| out)?)|cannot be (?:empty|blank)|requires an answer)\.?\s*$/i;

/** Every word of `part`, in order, among the words of `whole` (which may go on): the words `whole` has that `part` left out, or null. */
function leftOut(part, whole, cutShort = false) {
  const dropped = [];
  let j = 0;
  for (let i = 0; i < part.length; i++) {
    const w = part[i];
    // The last word of a label cut short by the store ("...or in th"): the start of the word it was.
    const same = (x) => x === w || (cutShort && i === part.length - 1 && x.startsWith(w));
    while (j < whole.length && !same(whole[j])) dropped.push(whole[j++]);
    if (j >= whole.length) return null;
    j++;
  }
  return dropped;
}

function onceAskedAtMark(label) {
  const raw = String(label ?? "").replace(/\s+/g, " ").trim();
  const at = raw.indexOf("?");
  if (at < 0 || at === raw.length - 1) return raw;
  const first = raw.slice(0, at + 1);
  let rest = raw.slice(at + 1).trim();
  const fk = wordsOf(first);
  if (fk.length < 3) return raw;
  // The control's own machine names between the copies ("...? question_35522267003 Do you ...?", Greenhouse): never words
  // of the question (an underscore, or letters run into five digits or more, and not a word the question itself uses).
  {
    const own = new Set(first.toLowerCase().split(/\s+/));
    rest = rest.split(/\s+/).filter((t) => !((/_/.test(t) || /^[a-z]*\d{5,}$/i.test(t) || /^\[(?:number|phone)\]$/i.test(t)) && !own.has(t.toLowerCase()))).join(" ");
    if (!rest) return first;
  }
  // A select's placeholder after the question.
  // asr/rec9: a select's placeholder between the copies ("...? Select... ...?") is the form's, never a word of the label.
  rest = rest.replace(/(^|\s)\*?\s*(?:select|choose|please select)\s*(?:\.{2,}|…|one)(?=\s)/gi, " ").replace(/\s+/g, " ").trim();
  if (!rest) return first;
  const noPlace = rest.replace(PLACEHOLDER, "").trim();
  if (!noPlace.replace(/[*\s.]+/g, "")) return first;
  rest = noPlace || rest;
  // The validation message after anything else the label says ("...? Current employees apply internally. The field Have you ... is required").
  {
    const m = [...rest.matchAll(/(?:^|\s)the field\b/gi)].at(-1);
    if (m && m.index > 0) {
      const tail = rest.slice(m.index).trim().replace(FIELD_HEAD, "").replace(FIELD_TAIL, "");
      const tk = wordsOf(tail);
      // The message says the whole label again (the question and what follows it), perhaps cut short.
      const pre = wordsOf(`${first} ${rest.slice(0, m.index)}`);
      const d = leftOut(tk, pre.slice(0, tk.length + 2), !/[?.]$/.test(tail));
      if (d && d.length <= 2 && !d.some((w) => NEGATION.has(w))) { const before = `${first} ${rest.slice(0, m.index).trim()}`.trim(); return before === raw ? before : onceAsked(before); }
    }
  }
  const field = FIELD_HEAD.test(rest);
  if (field) rest = rest.replace(FIELD_HEAD, "");
  // One copy, or several; each may be the last and cut short.
  const copies = rest.split(/(?<=\?)\s+/).map((x) => x.replace(FIELD_HEAD, "").trim()).filter(Boolean);
  for (let i = 0; i < copies.length; i++) {
    let c = copies[i];
    if (i === copies.length - 1 && (field || FIELD_HEAD.test(rest))) c = c.replace(FIELD_TAIL, "");
    else if (i === copies.length - 1) c = c.replace(/\s+is (?:a )?(?:required|mandatory)(?: field)?\.?\s*$/i, "");
    const ck = wordsOf(c);
    // Nothing this reads as words (another script, symbols): only stars, stops and spaces are nothing; anything else is left whole.
    if (!ck.length) { if (/[^\s*.:;,()\-–—]/.test(c)) return raw; continue; }
    // asr/rec9: an example list in brackets ("(e.g., H-1B visa status)") said in one copy and not the other is no word of the question's.
    const bare = (x) => wordsOf(x.replace(/\([^)]*\)/g, " "));
    const dropped = leftOut(ck, fk, i === copies.length - 1 && !/[?.]$/.test(c)) ?? leftOut(bare(c), bare(first), i === copies.length - 1 && !/[?.]$/.test(c));
    if (!dropped) return raw;
    if (ck.length < 3 || ck.length * 3 < Math.min(fk.length, 30)) return field && ck.length >= 2 && leftOut(ck, fk.slice(0, ck.length), true)?.length === 0 ? first : raw;
    if (dropped.some((w) => NEGATION.has(w))) return raw;
    if (ck[0] !== fk[0] && !field) return raw;
  }
  return first;
}

/**
 * asr/qz (production resolve run 47087550507): the same doubled label where no question mark divides the copies ("will
 * you ... require sponsorship for employment visa status (e.g., h-1b visa status, etc) will you ... require for visa
 * status (e.g., ...)"), or where the first copy's own examples follow its mark ("...united states? (e.g. f-1, opt-ead)
 * do you now ... require to work in the united states? (e.g. ...)"). The second copy starts with the first copy's first
 * four words; every word of it is a word of the first, in order (the last may be cut short); it leaves out at most
 * three of the first's words (the emphasised ones), never a "not", "no" or "never"; and it is at least a third of the
 * first. Then the first copy, as written; otherwise the label unchanged. Pure.
 */
function copiedByWords(raw) {
  const fw = wordsOf(raw);
  if (fw.length < 10) return raw;
  const head = fw.slice(0, 4).map((w) => w.split("").map((ch) => ch.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("['\u2019]?"));
  const re = new RegExp(`(^|[^a-z0-9+])${head.join("[^a-z0-9+]+")}(?![a-z0-9+])`, "gi");
  const bare = (x) => wordsOf(x.replace(/\([^)]*\)/g, " "));
  for (const m of raw.matchAll(re)) {
    const at = m.index + m[1].length;
    if (at === 0) continue;
    const first = raw.slice(0, at).trim();
    const second = raw.slice(at).trim();
    const fk = wordsOf(first);
    const sk = wordsOf(second);
    if (sk.length < 3 || sk.length * 3 < Math.min(fk.length, 30) || sk[0] !== fk[0]) continue;
    const cut = !/[?.)]$/.test(second);
    const dropped = leftOut(sk, fk, cut) ?? leftOut(bare(second), bare(first), cut);
    if (!dropped || dropped.length > 3 || dropped.some((w) => NEGATION.has(w))) continue;
    return first;
  }
  return raw;
}

// asr/qz: a sentence that only names the question ("this is sometimes called sponsorship ...") between its copies.
const EXPLAINS = /(?<=[?.])\s*(?:this|it) is (?:sometimes |often |also |commonly )?(?:called|referred to as|known as)\b[^?.]*(?:\.|$)/gi;

function onceRead(raw) {
  const once = onceAskedAtMark(raw);
  return once !== raw ? once : copiedByWords(raw);
}

export function onceAsked(label) {
  const raw = String(label ?? "").replace(/\s+/g, " ").trim();
  const once = onceRead(raw);
  if (once !== raw) return once;
  // The copies with a sentence that only names the question between them: read once without it; else as written.
  const plain = raw.replace(EXPLAINS, " ").replace(/\s+/g, " ").trim();
  if (plain === raw) return raw;
  const again = onceRead(plain);
  return again !== plain ? again : raw;
}
