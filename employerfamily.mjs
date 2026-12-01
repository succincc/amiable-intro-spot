/**
 * The other names of an employer's own group (apx/ans), from the same list
 * the answer path reads (data/answer-path.json families): "Ahold Delhaize"
 * with Giant Food, Stop & Shop and the rest. Used so that a person who
 * said their resume lists every employer is never answered "No" to "Have
 * you ever worked for Ahold Delhaize?" when their resume names Giant Food
 * (held-out loadtest/answer-path.json deduce; factgate.mjs statementAnswer).
 * Pure apart from reading the list once.
 */
import fs from "node:fs";
import { questionKey } from "./normalize.mjs";

let FAMILIES = null;
function families() {
  if (FAMILIES) return FAMILIES;
  try { FAMILIES = JSON.parse(fs.readFileSync(new URL("./data/answer-path.json", import.meta.url), "utf8")).families ?? []; } catch { FAMILIES = []; }
  return FAMILIES;
}

const firm = (t) => ` ${questionKey(t).replace(/\b(inc|llc|ltd|corp|corporation|company|co|group|holdings|the)\b/g, " ").replace(/\s+/g, " ").trim()} `;

/** Every other name of the group `company` belongs to ([] where it is in none). Pure. */
export function familyOf(company) {
  const c = firm(company);
  if (c.trim().length < 2) return [];
  const out = [];
  for (const fam of families()) {
    const hit = fam.some((n) => { const f = firm(n); return f === c || (f.trim().length >= 4 && c.includes(f)) || (c.trim().length >= 4 && f.includes(c)); });
    if (hit) for (const n of fam) if (firm(n) !== c && !out.includes(n)) out.push(n);
  }
  return out;
}
