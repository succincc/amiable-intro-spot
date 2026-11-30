/**
 * The countries a citizenship question lists, and the citizenship on file,
 * read by name (data/answer-path.json, kept out of the source so no
 * country's name becomes a word the logs may print). Shared by the answer
 * path (answerpath.mjs) and the option chooser (options.mjs).
 *
 * Pure: nothing printed, read or written but the data file at load.
 */
import fs from "node:fs";
import { questionKey } from "./normalize.mjs";

const COUNTRY = (() => {
  try { return JSON.parse(fs.readFileSync(new URL("./data/answer-path.json", import.meta.url), "utf8")).countries ?? {}; } catch { return {}; }
})();


/** The countries a "are you a citizen of ..." question lists, or null where it is not one such question read whole. */
export function citizenshipAsked(question) {
  const k = questionKey(question);
  const m = k.match(/^(?:are you|is your|do you (?:hold|have)) (?:a |an )?(?:citizen|citizens|national|nationals|citizenship|nationality|passport)(?: or (?:a )?(?:citizen|national|permanent resident))?(?: (?:of|in|from))(?: any of(?: the following(?: countries)?)?)? (.+)$/);
  if (!m) return null;
  if (/\b(explain|which|what|list|provide|if so|if yes|permanent resident|resident|green card|dual)\b/.test(k)) return null;
  const words = m[1].split(" ").filter(Boolean);
  const FILL = new Set(["or", "and", "the", "region", "regions", "of", "countries", "country", "following", "any", "either", "nor", "so", "called"]);
  const out = [];
  for (let i = 0; i < words.length;) {
    if (FILL.has(words[i])) { i++; continue; }
    let hit = null;
    for (let n = Math.min(5, words.length - i); n >= 1 && !hit; n--) {
      const c = COUNTRY[words.slice(i, i + n).join(" ")];
      if (c) hit = [c, n];
    }
    if (!hit) return null;
    if (!out.includes(hit[0])) out.push(hit[0]);
    i += hit[1];
  }
  if (!out.length) return null;
  return out;
}

/** The citizenship on file as one of COUNTRY's names, or null. */
export function citizenshipOnFile(p) {
  const k = questionKey(p?.citizenship ?? "").replace(/\b(citizen|citizenship|national|only|of|the)\b/g, " ").replace(/\s+/g, " ").trim();
  return COUNTRY[k] ?? null;
}

/**
 * "No" to "are you a citizen of <countries>" where none of them is the
 * citizenship on file and the person said they hold no other (the answer
 * path's one-time statement other_citizenship); null otherwise.
 */
export function noOtherCitizenship(question, p) {
  const listed = citizenshipAsked(question);
  if (!listed) return null;
  const own = citizenshipOnFile(p);
  if (!own || listed.includes(own)) return null;
  return p?.statements?.other_citizenship === "No" ? "No" : null;
}
