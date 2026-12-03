/**
 * fillerrors.mjs: what the fill path tried and the page did not take, counted instead of discarded.
 *
 * apply.mjs held 672 catches that threw an error away (`.catch(() => {})`, `.catch(() => null)`; pre-flight P3-A).
 * Most are harmless (a read, a wait, a scroll, a tab closed). 272 follow an action meant to change the form or
 * move through it: a box typed into, a list line chosen, a box ticked, a file attached, a key or a button
 * pressed, a page opened, in the form and in a sign-in. A failure there became a later, different-looking stop
 * ("a profile field left empty", a give-up with no named step). Those 272 now count the failure, by the screen the
 * posting was on (phasecap.mjs), the kind of control and the cause's class, and the applier prints the counts once
 * per posting. What each call returns is unchanged (lost(kind) is `() => {}`, lost(kind, null) is `() => null`):
 * this names causes, it changes no behaviour. Counts and program words only: never a label, a value or a page's
 * own message.
 */
import { AsyncLocalStorage } from "node:async_hooks";
import { PHASES } from "./phasecap.mjs";

const SCOPE = new AsyncLocalStorage();
/** The postings in hand, by id: read where a posting is given up on from outside its own run (apply.mjs job budget). */
const IN_HAND = new Map();

/** A failure's class, from the browser driver's own words; never the words themselves. Pure. */
export function causeOf(e) {
  const m = String(e?.message ?? e ?? "").toLowerCase();
  if (/outbound:/.test(m)) return "held by outbound protection";
  if (/target (page, context or browser )?(has been )?closed|browser has been closed|context was destroyed|page closed/.test(m)) return "page closed";
  if (/detached|not attached|execution context was destroyed|frame was detached|element is not attached/.test(m)) return "redrawn";
  if (/intercepts pointer events|covered|another element/.test(m)) return "covered";
  if (/not visible|hidden|outside of the viewport/.test(m)) return "not visible";
  if (/not enabled|disabled|not editable|readonly/.test(m)) return "not editable";
  if (/did not find some options|no option|not a select/.test(m)) return "no such line";
  if (/net::|navigation|err_|interrupted by another/.test(m)) return "navigation";
  if (/timeout|timed out|exceeded/.test(m)) return "timeout";
  if (/no node found|no element|resolved to 0|strict mode violation/.test(m)) return "not found";
  return "other";
}

/** Runs `work` with a posting's own counts (one per call of the applier for one posting). */
export function fillScope(job, work) {
  const store = { id: job?.id ?? null, counts: {}, total: 0 };
  if (store.id != null) IN_HAND.set(store.id, store);
  const done = () => { if (store.id != null && IN_HAND.get(store.id) === store) IN_HAND.delete(store.id); };
  return SCOPE.run(store, () => Promise.resolve().then(work).finally(done));
}

/** A posting's counts so far, read from outside its run: { total, counts } or null. */
export function fillCountsOf(job) {
  const s = job?.id != null ? IN_HAND.get(job.id) : null;
  return s ? { total: s.total, counts: { ...s.counts } } : null;
}

/** For a note: " Before that the page did not take N action(s), most often: <screen | control | cause> (k)." or "". Pure given the counts. */
export function fillNote(c) {
  if (!c || !c.total) return "";
  const [k, n] = Object.entries(c.counts).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))[0];
  return ` Before that the page did not take ${c.total} action(s), most often: ${k} (${n}).`;
}

/** A catch that counts the failure for the posting in hand and returns `fallback`, as the discarding catch did. */
export function lost(kind, fallback = undefined) {
  return (e) => {
    const s = SCOPE.getStore();
    if (s) {
      const screen = (s.id != null ? PHASES.get(s.id)?.name : null) ?? "before the form";
      const k = `${screen} | ${kind} | ${causeOf(e)}`;
      s.counts[k] = (s.counts[k] ?? 0) + 1;
      s.total++;
    }
    return fallback;
  };
}

/** The posting in hand's counts so far: { total, counts } (a copy), or null outside a scope. */
export function fillCounts() {
  const s = SCOPE.getStore();
  return s ? { total: s.total, counts: { ...s.counts } } : null;
}

/** One line for the log, or "" where nothing was lost: the largest counts first, at most twelve. Pure given the counts. */
export function fillSummary(c = fillCounts()) {
  if (!c || !c.total) return "";
  const top = Object.entries(c.counts).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
  const shown = Object.fromEntries(top.slice(0, 12));
  return `fill path: ${c.total} action(s) the page did not take, by screen | control | cause: ${JSON.stringify(shown)}${top.length > 12 ? ` (and ${top.length - 12} more kind(s))` : ""}`;
}

/**
 * Assurance (agent EXE): a record the applier meant to write and could not. Of the catches still discarding an error
 * after the fill path's were converted, these are the ones that lose something of the person's: a question that then
 * never reaches them (so the posting waits on a question nobody was asked), a hand-off's record, an answer brought
 * to their own, a stop's mark. Each is now counted by what it was and the failure's class, in the run's own tally
 * (apply.mjs `used`, printed with every round), and returns what the old catch returned: behaviour is unchanged.
 * The class only, never the database's words (they can carry a row).
 */
export function writeCause(e) {
  const m = String(e?.message ?? e ?? "").toLowerCase();
  // The database's own answer first (apply.mjs db: "DB <status>: ..."): a number further on is anything's.
  const status = Number((m.match(/^db (\d{3})\b/) ?? [])[1] ?? 0);
  if (status === 401 || status === 403) return "refused";
  if (status === 409) return "already there";
  if (status >= 400 && status < 500) return "rejected";
  if (status >= 500) return "database error";
  if (/timeout|timed out|aborted/.test(m)) return "timeout";
  if (/fetch failed|network|econn|enotfound|socket|eai_again/.test(m)) return "unreachable";
  if (/permission denied|not authori[sz]ed|row-level security/.test(m)) return "refused";
  if (/duplicate key|already exists/.test(m)) return "already there";
  if (/violates|invalid input|could not find the/.test(m)) return "rejected";
  return "other";
}

/** A catch for a write: `used` is the run's tally (name, n); returns `fallback`, as the discarding catch did. */
export function notWritten(used, what, fallback = undefined) {
  return (e) => {
    try { used(`record not written: ${what} (${writeCause(e)})`); } catch { /* the tally never ends an application */ }
    return fallback;
  };
}
