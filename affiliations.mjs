/**
 * affiliations.mjs: relatives and household members at an employer, from what the person knows (owner's decision,
 * 3 Dec 2026).
 *
 * The statement it replaces asked "Does a relative or a member of your household work for ANY employer you apply to?":
 * every employer, future ones included, which nobody can know. Here the person says once what they do know (the
 * standing answer `relative_employers`, standing.mjs; no migration: the existing standing_answers column):
 *
 *   a list     the employers where a relative or household member works, as they know them
 *   none       "none that I know of" (alone, or beside the list for every other employer)
 *   unsure     "not sure" (alone, or beside the list)
 *
 * written as text:  "none"  |  "unsure"  |  "none other: Acme Parts; Beta Foods"  |  "unsure other: Acme Parts"
 * (a bare list "Acme Parts; Beta Foods" is read as "unsure other": nothing was said of other employers).
 *
 * An employer-specific question ("Do you have any relatives working at X?") is then answered by matching the list:
 *   X on the list                         "Yes" (theirs to detail: a question that asks who, or a follow-up, stays theirs)
 *   X not on the list, and "none"         "No"
 *   X not on the list, and "unsure"       the person's, for that question
 * Uncertainty is never a "Yes" and never a "No". A name is matched as the employer's own under another writing or one
 * of its family (`same`, answerpath.mjs sameFirm); an entry too short to be a name is ignored. Pure.
 */
export const AFFILIATIONS_KEY = "relative_employers";

const clean = (s) => String(s ?? "").replace(/[\u0000-\u001f<>{}]/g, " ").replace(/\s+/g, " ").trim();
const SUFFIX_RE = /(?:\s|^)(?:incorporated|inc|llc|corp|corporation|ltd|limited|co|company|holdings?|group)[.,\s]*$/i;

/** Canonical employer alias for harmless suffix/punctuation variations. */
export function normalizeEmployerAlias(name) {
  let normalized = clean(name).toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
  while (SUFFIX_RE.test(normalized)) normalized = normalized.replace(SUFFIX_RE, " ").trim();
  return normalized.replace(/\s+/g, " ");
}

/** The standing text as { employers, others: "none" | "unsure" }, or null where nothing readable was said. */
export function affiliationsOf(text) {
  const t = clean(text);
  if (!t) return null;
  if (/^(none|none that i know of|no|nobody|no one)\.?$/i.test(t)) return { employers: [], others: "none" };
  if (/^(unsure|not sure|i am not sure|i'?m not sure|don'?t know|unknown)\.?$/i.test(t)) return { employers: [], others: "unsure" };
  const m = t.match(/^(none other|unsure other)\s*:\s*(.*)$/i);
  const list = (m ? m[2] : t).split(/\s*;\s*|\s*\n\s*/).map(clean).filter((x) => x.replace(/[^a-z0-9]/gi, "").length >= 2).slice(0, 40);
  if (!list.length) return m ? { employers: [], others: /^none/i.test(m[1]) ? "none" : "unsure" } : null;
  return { employers: list, others: m && /^none/i.test(m[1]) ? "none" : "unsure" };
}

/** The text to save for a choice: the panel's and the tests' one writing. */
export function affiliationsText({ employers = [], others = "unsure" } = {}) {
  const list = (employers ?? []).map(clean).filter(Boolean);
  if (!list.length) return others === "none" ? "none" : "unsure";
  return `${others === "none" ? "none other" : "unsure other"}: ${list.join("; ")}`;
}

/**
 * The answer to "does a relative or household member work for this employer?": { answer, why } or null (the person's).
 * `same(a, b)`: whether two employer names are one (answerpath.mjs sameFirm).
 */
export function relativeAt(company, aff, same, near = nearAlias) {
  const name = clean(company);
  if (!aff || !name) return null;
  const normName = normalizeEmployerAlias(name);
  const on = aff.employers.some((e) => {
    try { if (typeof same === "function" && same(e, name)) return true; } catch { /* fallback below */ }
    const normE = normalizeEmployerAlias(e);
    return Boolean(normE && normName && normE.length >= 3 && normE === normName);
  });
  if (on) return { answer: "Yes", why: "the person listed this employer among those where a relative or household member works" };
  // Vanguard release review (R1): a listed employer that may be this one under a longer or shorter name ("Wells Fargo"
  // and "Wells Fargo Bank"), or one of its family, is not proof of identity, and never a "No" either: the person's.
  const close = aff.employers.some((e) => { try { return nearAlias(e, name) || (typeof near === "function" && near(e, name)); } catch { return true; } });
  if (close) return null;
  if (aff.others === "none") return { answer: "No", why: "the person said they know of no relative or household member at an employer they did not list" };
  return null;
}

/** Whether two employer names may be one under a longer or shorter writing: one's words open the other's. Pure. */
export function nearAlias(a, b) {
  const wa = normalizeEmployerAlias(a).split(" ").filter(Boolean);
  const wb = normalizeEmployerAlias(b).split(" ").filter(Boolean);
  if (!wa.length || !wb.length) return false;
  const [s, l] = wa.length <= wb.length ? [wa, wb] : [wb, wa];
  return s.join("").length >= 2 && s.every((w, i) => l[i] === w);
}
