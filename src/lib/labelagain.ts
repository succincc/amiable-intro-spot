// ============================================================================
// labelagain.ts: the panel's copy of the engine's labelagain.mjs onceAsked, word for word (asr/rec3, owner's P0
// of 3 Dec 2026, sponsorship): a question as the form asks it once, where the stored label says it again (its
// validation message, its accessible name with the emphasised words left out, a placeholder, the control's machine
// names). The panel keyed "Will you require sponsorship for visa status? Will you require for visa status?" as a
// question of its own, so every such wording stayed on the person's list after they confirmed the fact.
// labelagain.test.ts holds it to the engine's. Pure.
// ============================================================================

/** A label's words as written: lower case, without punctuation (never normalize.mjs questionKey: its spellings join words, and a copy cut short must still match). */
const wordsOf = (t: unknown): string[] =>
  String(t ?? "")
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/['\u2019]/g, "")
    .replace(/[^a-z0-9+ ]+/g, " ")
    .split(" ")
    .filter(Boolean);

const NEGATION = new Set(["not", "no", "never", "non", "without", "unless", "except"]);
const PLACEHOLDER =
  /(?:\*\s*)?(?:select|choose|please select)\s*(?:\.{2,}|…|one)?\s*(?:required)?\s*$/i;
const FIELD_HEAD = /^(?:the\s+field|field)(?:\s+|$)/i;
const FIELD_TAIL =
  /\s*(?:is|are)(?:\s+(?:a\s+)?(?:required|mandatory|missing|invalid|empty|blank)(?:\s+field)?\.?)?\s*$|\s+(?:must be (?:completed|answered|filled(?: in| out)?)|cannot be (?:empty|blank)|requires an answer)\.?\s*$/i;

/** Every word of `part`, in order, among the words of `whole` (which may go on): the words `whole` has that `part` left out, or null. */
function leftOut(part: string[], whole: string[], cutShort = false): string[] | null {
  const dropped: string[] = [];
  let j = 0;
  for (let i = 0; i < part.length; i++) {
    const w = part[i] ?? "";
    // The last word of a label cut short by the store ("...or in th"): the start of the word it was.
    const same = (x: string | undefined) =>
      x === w || (cutShort && i === part.length - 1 && String(x ?? "").startsWith(w));
    while (j < whole.length && !same(whole[j])) dropped.push(whole[j++] ?? "");
    if (j >= whole.length) return null;
    j++;
  }
  return dropped;
}

function onceAskedAtMark(label: unknown): string {
  const raw = String(label ?? "")
    .replace(/\s+/g, " ")
    .trim();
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
    rest = rest
      .split(/\s+/)
      .filter(
        (t) =>
          !(
            (/_/.test(t) || /^[a-z]*\d{5,}$/i.test(t) || /^\[(?:number|phone)\]$/i.test(t)) &&
            !own.has(t.toLowerCase())
          ),
      )
      .join(" ");
    if (!rest) return first;
  }
  // A select's placeholder after the question.
  // asr/rec9: a select's placeholder between the copies ("...? Select... ...?") is the form's, never a word of the label.
  rest = rest
    .replace(/(^|\s)\*?\s*(?:select|choose|please select)\s*(?:\.{2,}|…|one)(?=\s)/gi, " ")
    .replace(/\s+/g, " ")
    .trim();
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
      if (d && d.length <= 2 && !d.some((w) => NEGATION.has(w))) {
        const before = `${first} ${rest.slice(0, m.index).trim()}`.trim();
        return before === raw ? before : onceAsked(before);
      }
    }
  }
  const field = FIELD_HEAD.test(rest);
  if (field) rest = rest.replace(FIELD_HEAD, "");
  // One copy, or several; each may be the last and cut short.
  const copies = rest
    .split(/(?<=\?)\s+/)
    .map((x) => x.replace(FIELD_HEAD, "").trim())
    .filter(Boolean);
  for (let i = 0; i < copies.length; i++) {
    let c = copies[i] ?? "";
    if (i === copies.length - 1 && (field || FIELD_HEAD.test(rest))) c = c.replace(FIELD_TAIL, "");
    else if (i === copies.length - 1)
      c = c.replace(/\s+is (?:a )?(?:required|mandatory)(?: field)?\.?\s*$/i, "");
    const ck = wordsOf(c);
    // Nothing this reads as words (another script, symbols): only stars, stops and spaces are nothing; anything else is left whole.
    if (!ck.length) {
      if (/[^\s*.:;,()\-–—]/.test(c)) return raw;
      continue;
    }
    // asr/rec9: an example list in brackets ("(e.g., H-1B visa status)") said in one copy and not the other is no word of the question's.
    const bare = (x: string) => wordsOf(x.replace(/\([^)]*\)/g, " "));
    const dropped =
      leftOut(ck, fk, i === copies.length - 1 && !/[?.]$/.test(c)) ??
      leftOut(bare(c), bare(first), i === copies.length - 1 && !/[?.]$/.test(c));
    if (!dropped) return raw;
    if (ck.length < 3 || ck.length * 3 < Math.min(fk.length, 30))
      return field && ck.length >= 2 && leftOut(ck, fk.slice(0, ck.length), true)?.length === 0
        ? first
        : raw;
    if (dropped.some((w) => NEGATION.has(w))) return raw;
    if (ck[0] !== fk[0] && !field) return raw;
  }
  return first;
}

// asr/qz: the engine's copiedByWords, word for word (a doubled label with no question mark between its copies, or the
// first copy's own examples after its mark).
function copiedByWords(raw: string): string {
  const fw = wordsOf(raw);
  if (fw.length < 10) return raw;
  const head = fw.slice(0, 4).map((w) =>
    w
      .split("")
      .map((ch) => ch.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"))
      .join("['\u2019]?"),
  );
  const re = new RegExp(`(^|[^a-z0-9+])${head.join("[^a-z0-9+]+")}(?![a-z0-9+])`, "gi");
  const bare = (x: string) => wordsOf(x.replace(/\([^)]*\)/g, " "));
  for (const m of raw.matchAll(re)) {
    const at = (m.index ?? 0) + (m[1] ?? "").length;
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
const EXPLAINS =
  /(?<=[?.])\s*(?:this|it) is (?:sometimes |often |also |commonly )?(?:called|referred to as|known as)\b[^?.]*(?:\.|$)/gi;

function onceRead(raw: string): string {
  const once = onceAskedAtMark(raw);
  return once !== raw ? once : copiedByWords(raw);
}

export function onceAsked(label: unknown): string {
  const raw = String(label ?? "")
    .replace(/\s+/g, " ")
    .trim();
  const once = onceRead(raw);
  if (once !== raw) return once;
  const plain = raw.replace(EXPLAINS, " ").replace(/\s+/g, " ").trim();
  if (plain === raw) return raw;
  const again = onceRead(plain);
  return again !== plain ? again : raw;
}
