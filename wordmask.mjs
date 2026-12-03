/**
 * wordmask.mjs: a form's wording as a public log may print it (Operation Assurance, agent REC3, 3 Dec 2026).
 *
 * A wording is the employer's own text, and it often names the employer: "do you have relatives currently working
 * for <employer>", "have you worked at or for <employer>". quiet.mjs strikes employers it was told of, by their
 * written forms; a stored wording is often lower case and an employer's name may be an ordinary word, which that net
 * lets through (production log of 3 Dec 2026). maskWording replaces every employer it is given, in any case, as a
 * whole name or as its distinctive first word, with its alias (employer-xxxxx), before the line is printed. Pure but
 * for the alias's key (quiet.mjs aliasFor).
 */
import { aliasFor } from "./quiet.mjs";

const SUFFIX = /\b(inc|incorporated|llc|llp|lp|ltd|limited|plc|corp|corporation|company|co|group|holdings|the)\b/g;
const PLAIN = new Set(["american", "national", "united", "general", "first", "global", "international", "north", "south", "east", "west", "new", "great", "health", "services", "systems", "solutions", "partners", "bank", "care", "home", "community", "medical", "center", "university", "college", "school", "state", "city", "county", "department"]);
const esc = (t) => t.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const flat = (t) => String(t ?? "").toLowerCase().replace(/&/g, " and ").replace(/['’]/g, "").replace(/[^a-z0-9]+/g, " ").trim();

/** The forms of an employer's name to strike, longest first: the whole name, without its suffixes, and its first distinctive word. */
export function nameForms(company) {
  const full = flat(company);
  if (full.length < 2) return [];
  const bare = full.replace(SUFFIX, " ").replace(/\s+/g, " ").trim();
  const forms = new Set([full, bare].filter((f) => f.length >= 3));
  const first = bare.split(" ").find((w) => w.length >= 4 && !PLAIN.has(w));
  if (first) forms.add(first);
  // A short name of capitals or digits ("HP", "3M") only as written in full.
  if (bare.length === 2) forms.add(bare);
  return [...forms].sort((a, b) => b.length - a.length);
}

/** `text` with each of `companies` replaced by its alias, in any case and with any punctuation between its words. */
export function maskWording(text, companies = []) {
  let s = String(text ?? "");
  const all = [];
  for (const c of new Set((companies ?? []).map((x) => String(x ?? "").trim()).filter(Boolean)))
    for (const f of nameForms(c)) all.push([f, aliasFor(c)]);
  all.sort((a, b) => b[0].length - a[0].length);
  for (const [form, alias] of all) {
    const body = form.split(" ").map(esc).join("[^A-Za-z0-9]+");
    s = s.replace(new RegExp(`(^|[^A-Za-z0-9])(?:the\\s+)?${body}(?:['’]s)?(?![A-Za-z0-9])`, "gi"), (m, lead) => `${lead}${alias}`);
  }
  return s;
}
