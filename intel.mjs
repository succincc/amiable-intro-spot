/**
 * The applier's side of three questions that were once answered for
 * everybody and are now answered from the record (docs/DEFAULTS.md):
 *
 *   "Do you meet the basic qualifications?"   requirements.mjs
 *   "Is this pay acceptable?"                 pay.mjs
 *   voluntary self-identification             selfid.mjs
 *
 * knowledge.mjs answers them (knowledgeAnswer with context.intel). This
 * file keeps, for one posting's form, what those answers were, so that:
 *
 *  - a form that waits on one is parked on what the person is to be asked
 *    (the one missing fact, the posting's own question, their standing
 *    choice) and not on the form's vague wording (noteWithAsks);
 *  - an application whose own answer would be a verified No ("No, I do not
 *    meet the minimum qualifications", "No, that pay is not acceptable")
 *    is not sent: it stops before Submit and the posting is set aside with
 *    the reason (stopBeforeSubmit). The rule, in full: a verified No to
 *    either question is never sent and never turned into a Yes;
 *  - an application the person asked to be asked about each time waits for
 *    them even where the form would have gone without the answer.
 *
 * The switch: the repository variable CANDIDATE_INTEL (the applier's
 * environment). "1": the three are answered as above. Anything else: they
 * are answered as before (the old defaults), and the applier only counts
 * what it would have done (reportOnly), so the change can be measured on
 * live forms before it is made.
 *
 * Pure: nothing printed, nothing read or written.
 */
import { questionKey } from "./normalize.mjs";
import { asksQualifications } from "./requirements.mjs";
import { asksPayAcceptable } from "./pay.mjs";
import { selfIdCategory } from "./selfid.mjs";

/** Whether the three former defaults are answered from the record (the repository variable CANDIDATE_INTEL is 1). */
export const intelOn = (env = process.env) => String(env?.CANDIDATE_INTEL ?? "").trim() === "1";

const STOPS_AT = /(stopped before clicking|refused to move past this screen over|stopped on):\s*/i;
const said = (a) => a?.provenance === "person" || (a?.provenance == null && /^about you:/i.test(String(a?.question ?? "").trim()));

/**
 * Whether a saved answer is one a form's question is not answered from
 * while the switch is on: an answer to "do you meet the qualifications" or
 * "is this pay acceptable" (given about one posting, never the next one's:
 * knowledge.mjs reads the person's own, for the posting it was given
 * about); a self-identification the person did not give; and one they gave
 * before making a standing choice for its category, which now speaks.
 */
export function notUsedNow(a, prefs = {}) {
  const q = String(a?.question || a?.q_key || "");
  if (!q) return false;
  if (asksQualifications(q) || asksPayAcceptable(q)) return true;
  const cat = selfIdCategory(q);
  if (!cat) return false;
  return !said(a) || Boolean(prefs?.[cat]?.choice);
}

/**
 * What was asked of the record for one posting's form, and what it said.
 * note(label, lines, result) is given every knowledgeAnswer result that is
 * one of the three (result.intel); the rest reads it back.
 */
export function makeLedger() {
  const by = new Map();
  const key = (t) => questionKey(String(t ?? "").replace(/ \[[^\][]*\]?$/, ""));
  return {
    note(label, lines, r) {
      if (!r?.intel) return;
      const k = key(label);
      if (!k) return;
      const before = by.get(k);
      // A reading with the list in hand says more than one without it.
      if (before && before.lines > 0 && !(lines?.length)) return;
      by.set(k, { label: String(label), kind: r.intel, category: r.query?.category ?? null, answered: r.answer !== null, lines: lines?.length ?? 0, asks: r.asks ?? [], each: r.each ?? null, skip: r.skip ?? null, hold: Boolean(r.hold), rule: r.rule ?? "" });
    },
    /**
     * What the person is asked in place of a stopped item: what the record
     * left open; or, where the record had an answer and the form stopped
     * on the question all the same (no line of its list said it, or it
     * would not take it), this posting's own question. [] where the item
     * is none of the three.
     */
    asksFor(item) {
      const k = key(item);
      if (!k) return [];
      let e = by.get(k);
      // An item cut short by the note (a label kept to 60 characters).
      if (!e && k.length >= 20) for (const [full, v] of by) if (full.startsWith(k)) { e = v; break; }
      if (!e) return [];
      return e.asks.length ? e.asks : e.answered && e.each ? [e.each] : [];
    },
    /** Every entry, for counting. */
    entries: () => [...by.values()],
    /** The first verified No that should stop the application, or null. */
    skip: () => [...by.values()].find((e) => e.skip)?.skip ?? null,
    /** What the person asked to be asked about each time, unanswered for this application. */
    holds: () => [...by.values()].filter((e) => e.hold && !e.answered).flatMap((e) => e.asks),
  };
}

const clean = (q) => String(q ?? "").replace(/[;[\]]/g, ",").replace(/\s+/g, " ").trim();

/**
 * A parked posting's note with each stopped item that is one of the three
 * questions written as what the person is to be asked for it (`asksOf(item)`
 * gives the questions, [] for none), once each; `also` are questions to add
 * (what they asked to be asked about each time). Whatever else the note
 * says is kept as it was. As factgate.mjs noteWithFacts, which it follows.
 */
export function noteWithAsks(note, asksOf, also = []) {
  const text = String(note ?? "");
  const m = text.match(STOPS_AT);
  if (!m) return text;
  const head = text.slice(0, m.index + m[0].length);
  const rest = text.slice(m.index + m[0].length);
  const tail = rest.match(/\s*\[the same again after a retry[^\]]*\]\s*$/i)?.[0] ?? "";
  const body = tail ? rest.slice(0, rest.length - tail.length) : rest;
  const out = [];
  let changed = false;
  const put = (q) => { const t = clean(q); if (t && !out.includes(t)) out.push(t); };
  for (const raw of body.split(";")) {
    const item = raw.trim();
    if (!item) continue;
    const asks = (asksOf(item) ?? []).map((a) => a?.question ?? a).filter(Boolean);
    if (asks.length) { changed = true; for (const q of asks) put(q); }
    else if (!out.includes(item)) out.push(item);
  }
  for (const a of also ?? []) {
    const q = clean(a?.question ?? a);
    if (q && !out.includes(q)) { out.push(q); changed = true; }
  }
  if (!changed) return text;
  return `${head}${out.join("; ")}${tail}`;
}

/**
 * What happens to an application at its final Submit, from its ledger:
 * null to go on; else the outcome it ends with, Submit not pressed.
 *   a verified No    { status: "skipped", skip_reason }: not sent, and not
 *                    sent as a Yes either;
 *   asked each time  { status: "needs_help", help_reason: "incomplete" }
 *                    parked on this application's own question(s).
 */
export function stopBeforeSubmit(ledger) {
  if (!ledger) return null;
  const skip = ledger.skip();
  if (skip) {
    const why = `Not sent: ${skip.reason}. The form asks it, and the truthful answer would be No.`;
    return { status: "skipped", skip_reason: why.slice(0, 280), note: why.slice(0, 280), intelStop: "no" };
  }
  const holds = ledger.holds();
  if (holds.length) {
    const list = [...new Set(holds.map((a) => clean(a.question)))].slice(0, 5).join("; ");
    return { status: "needs_help", help_reason: "incomplete", intelStop: "ask", asks: holds, note: `Everything else is filled; you asked to be asked each time. Stopped before clicking: ${list}`.slice(0, 600) };
  }
  return null;
}

/**
 * One line for the tally of what a question of the three came to (the
 * public log's counts): `only` marks a round that still answers as before
 * and only counts.
 */
export function tallyOf(r, only = false) {
  if (!r?.intel) return null;
  const what = r.intel === "qualifications" ? "minimum qualifications asked" : r.intel === "pay" ? "pay asked" : "self-identification asked";
  const came = r.answer !== null
    ? r.skip ? "a verified No, so the application stops before Submit"
      : r.intel === "selfid" ? "the person's standing choice or own answer"
      : `${/^n/i.test(String(r.settled ?? r.answer)) ? "No" : /^y/i.test(String(r.settled ?? r.answer)) ? "Yes" : "an answer"} from the record`
    : r.hold ? "waits: the person asked to be asked each time"
    : r.asks?.[0]?.perPosting ? "the person is asked about this posting"
    : r.asks?.[0]?.category ? "no standing choice: left empty, or waits where the form insists"
    : r.asks?.length ? "the person is asked for one missing fact"
    : "the person is asked as the form wrote it";
  return `former default${only ? ", counted only" : ""}: ${what}: ${came}`;
}
