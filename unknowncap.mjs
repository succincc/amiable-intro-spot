/**
 * unknowncap.mjs: how many of a screen's unknown questions are handed to the person (Assurance, agent EXE).
 *
 * The applier kept the first 12 unknown questions of a screen and dropped the rest without a word: a posting then
 * waited on a question that was never put to the person (capture table, ren-exe: "12 unknowns a screen"). Round
 * 46983934974 shows how soon 12 is reached: Greenhouse forms with 14, 16 and 28 required items empty, each list
 * named twice (its own box and its required stand-in), so six real questions filled the twelve.
 *
 * Here: the same question read twice on one screen is one question; a screen may hand over up to
 * UNKNOWNS_A_SCREEN of them (a bound, so a broken page cannot write without end); and what is left over is
 * counted and said, never dropped silently. Pure.
 */

/** A screen's bound. The answers table keeps one row per question and person, so a repeat costs nothing. */
export const UNKNOWNS_A_SCREEN = 60;

/** The key the answers row is kept under (apply.mjs recordUnknowns: the same reading). */
export const unknownKey = (question) => String(question ?? "").toLowerCase().replace(/[^\w\s]/g, " ").replace(/\s+/g, " ").trim().slice(0, 200);

/**
 * The unknown questions to hand over, in the order read: each once (by its key; where one reading carries the
 * employer's options and its twin does not, the one with options is kept), at most `max`; `left` is how many
 * distinct questions did not fit, `repeats` how many readings were the same question again.
 */
export function unknownsToRecord(list, max = UNKNOWNS_A_SCREEN) {
  const seen = new Map();
  let repeats = 0;
  for (const u of list ?? []) {
    const key = unknownKey(u?.question);
    if (key.length < 4) continue;
    const had = seen.get(key);
    if (had) {
      repeats++;
      if (!(had.options ?? []).length && (u.options ?? []).length) seen.set(key, u);
      continue;
    }
    seen.set(key, u);
  }
  const all = [...seen.values()];
  const bound = Math.max(0, Number(max) || 0);
  return { take: all.slice(0, bound), left: Math.max(0, all.length - bound), repeats };
}
