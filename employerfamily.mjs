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

// Words that name no one employer: never enough alone to say the resume names it.
const GENERIC = new Set(["inc", "llc", "ltd", "corp", "corporation", "company", "co", "group", "holdings", "the", "and", "of", "for", "services", "service", "solutions", "systems", "technologies", "technology", "international", "global", "national", "american", "america", "united", "bank", "health", "healthcare", "financial", "partners", "associates", "enterprises", "industries", "stores", "store", "platforms", "worldwide", "usa", "us", "north", "new", "first"]);

/** A name's words, as a question key, without the words every firm has. */
const words = (t) => questionKey(t).replace(/\b(inc|llc|ltd|corp|corporation|company|co|the)\b/g, " ").split(" ").filter(Boolean);

/**
 * Whether a resume may name `company` (apx/ans, QA-D2): its own words, its
 * group's other names, the same letters with the spaces and hyphens taken out
 * (Wal-Mart / Walmart), its initials (IBM for International Business
 * Machines, and the other way round), its first distinctive word (Meta), or a
 * capitalised short form starting with its letter (any doubt counts). Only
 * where none of these is in the resume may a "No" be said for the person.
 * Pure.
 */
export function mayName(resume, company) {
  const raw = String(resume ?? "");
  const r = ` ${questionKey(raw)} `;
  const rj = r.replace(/ /g, "");
  const tokens = r.trim().split(" ");
  const names = [company, ...familyOf(company)];
  for (const n of names) {
    const w = words(n);
    if (!w.length) continue;
    const f = w.join(" ");
    if (r.includes(` ${f} `)) return true;
    const fj = w.join("");
    if (fj.length >= 4 && rj.includes(fj)) return true;
    const own = w.filter((x) => !GENERIC.has(x));
    if (own[0] && own[0].length >= 4 && r.includes(` ${own[0]} `)) return true;
    // Initials, either way round.
    if (w.length >= 2) {
      const ini = w.map((x) => x[0]).join("");
      if (ini.length >= 2 && tokens.includes(ini)) return true;
      const iniOwn = w.filter((x) => !["and", "of", "the", "for"].includes(x)).map((x) => x[0]).join("");
      if (iniOwn.length >= 2 && tokens.includes(iniOwn)) return true;
      const iniSmall = w.map((x) => (["of", "and", "the", "for"].includes(x) ? x : x[0])).join("");
      if (iniSmall.length >= 3 && tokens.includes(iniSmall)) return true;
    }
    if (w.length === 1 && w[0].length >= 2 && w[0].length <= 5) {
      const a = w[0];
      for (let i = 0; i + a.length <= tokens.length; i++) if (tokens.slice(i, i + a.length).map((x) => x[0]).join("") === a) return true;
    }
    // Doubt: a capitalised short form (2 to 5 letters) starting with the employer's own letter.
    const first = (own[0] ?? w[0])[0]?.toUpperCase();
    if (first && new RegExp(`\\b${first}[A-Z&]{1,4}\\b`).test(raw.replace(/\b(I|II|III|IV|USA|US|NJ|NY|CA|TX|PA|FL)\b/g, " "))) return true;
  }
  return false;
}
