/**
 * historyaddress.mjs: a previous employer's address, as the form's own controls ask for it (asr/exe, 3 Dec 2026).
 *
 * Paylocity names a work-history entry's address boxes only by machine ids
 * ("public-candidate-work-history-address-0-address-1", "...-0-city", "...-0-us-state", "...-0-zip"); Workday names a
 * work-experience block's boxes "workExperience-<n>--location"; other systems "employment[0].address.city",
 * "work_history_1_zip". Read as labels, such a box reached the stop note as "address line 1
 * public-candidate-work-history-address-0-address-1" and from there the person, as if it were a question. It is not one:
 * it is one part of an address the program types from the person's stored rows (employerhistory.mjs: confirmed by the
 * person, or settled by research), and where nothing is on file the program researches it and holds the posting. That
 * hold is the program's, never a question for the person.
 *
 *   historyAddressControl(text)  -> { entry, part, system } | null    any id, name or label text holding such a control
 *   historyAddressItem(ctl, tag) -> the stop note's item for it (no machine id; "work history address" kept, so the
 *                                   answer pass and its layers read it as the researchable item it is)
 *   partValue(part, address, role) -> what one box takes, or "" (never the home address: addressFor already refuses it)
 *   leftOptional(part, marks)    -> whether the box is left empty because the form lets it be (no research, no hold)
 *   heldNotAsked(items)          -> { ask, held }: the person's questions, and the controls held for research instead
 *                                   (by their machine names, or for one posting by the words of a label held on it
 *                                   this visit: holdLabel; a visit begins with beginHeld)
 *   loadCounties(db)             -> Map(employer_key|town -> county), or null where the column is not there
 *   countyFor(map, key, address) -> the county on file for that employer's address in its town, or ""
 *
 * Pure except loadCounties (one read; the column is felt for, never assumed).
 */

import { STATES } from "./quiet.mjs";

/** The machine words of an id or a label as words ("workExperience-1--location" -> "work experience 1 location"). */
export function machineWords(text) {
  return String(text ?? "")
    .replace(/([a-z])([A-Z])/g, "$1 $2")
    .toLowerCase()
    .replace(/[-_.[\]:/#]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

// The field word of an address part, longest first, and the part it is.
const FIELD = [
  [/^(?:street )?address ?line ?1$|^address ?1$|^street(?: address)?$|^line ?1$/, "line"],
  [/^(?:street )?address ?line ?2$|^address ?2$|^line ?2$|^suite$|^apt$/, "line2"],
  [/^city$|^town$|^city name$/, "city"],
  [/^(?:us )?state$|^state code$|^province$|^region$|^state province$/, "pick"],
  [/^zip(?: ?code)?$|^postal(?: ?code)?$|^post code$/, "zip"],
  [/^county$/, "county"],
  [/^country(?: code)?$/, "country"],
  [/^location$|^city state$|^work location$/, "location"],
  [/^address$|^full address$|^employer address$|^company address$/, "full"],
];
const partOf = (w) => FIELD.find(([re]) => re.test(w))?.[1] ?? null;

// The list a box belongs to: a previous employer's entry (never education, references, the home block).
const LIST = "(?:public candidate )?(?:work ?history|employment(?: history)?|work ?experience|experience|previous employers?|prior employers?|past employers?|employers?|employment records?)";
const ADDR = "(?:(?:employer |company )?address )?";
const WORDS = "((?:street |us |state |zip |postal |post |full |employer |company |city |work )?(?:address ?line ?[12]|address ?[12]|address|street(?: address)?|line ?[12]|suite|apt|city(?: name| state)?|town|state(?: code| province)?|province|region|zip(?: ?code)?|postal(?: ?code)?|post code|county|country(?: code)?|location))";
// "<list> <n> [address] <field>" (Paylocity, Workday, most) and "<list> <field> <n>" (a few).
const ENTRY_FIRST = new RegExp(`\\b${LIST} (\\d{1,3}) ${ADDR}${WORDS}\\b`);
const ENTRY_LAST = new RegExp(`\\b${LIST} ${ADDR}${WORDS} (\\d{1,3})\\b`);
// Paylocity's own: "public candidate work history address <n> <field>".
const PAYLOCITY = /\bpublic candidate work ?history address (\d{1,3}) (address 1|address 2|city|county|us state|state|zip|country)\b/;

/**
 * Whether id, name or label text holds a previous employer's address control: { entry, part, system } or null. Only a
 * control tied to a numbered entry of a work-history list is one; a question in words is the answer pass's, and the
 * home block ("public-site-address-..."), an education or a reference block never are.
 */
export function historyAddressControl(text) {
  const raw = String(text ?? "");
  if (!raw.trim() || raw.length > 600) return null;
  const w = machineWords(raw);
  if (/\b(education|school|college|university|reference|referee|emergency contact)\b/.test(w)) return null;
  let m = w.match(PAYLOCITY);
  if (m) return { entry: m[1], part: partOf(m[2].replace(/^us /, "")) ?? (/state/.test(m[2]) ? "pick" : null), system: "paylocity" };
  m = w.match(ENTRY_FIRST);
  let entry = m?.[1];
  let field = m?.[2];
  if (!m) {
    m = w.match(ENTRY_LAST);
    entry = m?.[2];
    field = m?.[1];
  }
  if (!m) return null;
  const part = partOf(String(field).replace(/^(?:employer|company|work) (?=address|location)/, "").trim()) ?? partOf(String(field).trim());
  if (!part) return null;
  // Workday's one free-text box of a block is its location ("workExperience-<n>--location").
  const system = /\bwork ?experience \d+ location\b/.test(w) ? "workday" : "other";
  return { entry, part, system };
}

const PART_WORDS = { line: "street address", line2: "second address line", city: "city", pick: "state", zip: "ZIP code", county: "county", country: "country", location: "location (city and state)", full: "address" };

/**
 * The stop note's item for such a control: what it is, in words, with the form's block number and the employer's tag
 * (employer-xxxxx) where known. Keeps "work history address" so fieldanswer.mjs workHistoryAddressAsked and the
 * answer pass's layers (asklayer.mjs: researchable) read it for what it is; never the machine id.
 */
export function historyAddressItem(ctl, tag = "") {
  if (!ctl) return "";
  const who = tag ? ` at ${tag}` : "";
  return `work history address (form block ${ctl.entry}): a previous employer's ${PART_WORDS[ctl.part] ?? "address"}${who}, held for the program's research`;
}

/**
 * The control a text names by a machine id of its own (a token with separators and a digit, as a box's id or name is
 * written: "public-candidate-work-history-address-0-zip", "workexperience-42--location", "employment[0].address.city"),
 * or null. Never a label's plain words ("Employer 1 City"): the applier types a control it finds by its id or name only.
 */
export function machineControl(text) {
  for (const t of String(text ?? "").slice(0, 600).match(/[A-Za-z][A-Za-z0-9]*(?:[-_.[\]]+[A-Za-z0-9]+)+\]?/g) ?? []) {
    if (!/\d/.test(t)) continue;
    const c = historyAddressControl(t);
    if (c) return c;
  }
  return null;
}

/**
 * Whether an item of a stop note, or a question about to be recorded, is a control the applier types or holds (by its
 * machine id; never a country, which the applier leaves to its own rules) or the item written for one.
 */
export function historyAddressHeld(text) {
  const s = String(text ?? "");
  if (/^work history address \(form block \d{1,3}\): a previous employer's /.test(s)) return !/^work history address \(form block \d{1,3}\): a previous employer's country\b/.test(s);
  const c = machineControl(s);
  return !!c && c.part !== "country";
}

/**
 * What one box takes from a typeable address ({ street, street2, city, state, zip, county?, country }) and, for a
 * location box, the role's own town as the person gave it ({ city, state }) first. "" where nothing is on file for it.
 */
export function partValue(part, address, role = null) {
  const a = address ?? {};
  const s = (x) => String(x ?? "").trim();
  switch (part) {
    case "line": return s(a.street);
    case "line2": return s(a.street2);
    case "city": return s(a.city);
    case "pick": return s(a.state);
    case "zip": return s(a.zip);
    case "county": return s(a.county);
    case "country": return /^(us|usa)$/i.test(s(a.country)) ? "United States" : s(a.country);
    case "location": {
      if (role && s(role.city) && s(role.state)) return `${s(role.city)}, ${s(role.state)}`;
      return s(a.city) && s(a.state) ? `${s(a.city)}, ${s(a.state)}` : "";
    }
    case "full": return s(a.street) && s(a.city) && s(a.state) ? `${s(a.street)}${s(a.street2) ? ` ${s(a.street2)}` : ""}, ${s(a.city)}, ${s(a.state)}${s(a.zip) ? ` ${s(a.zip)}` : ""}` : "";
    default: return "";
  }
}

/**
 * Whether a previous employer's address box is left empty because the form lets it be (the owner: "skip addresses on
 * applications if allowed"): nothing typed, nothing researched for it, nothing held. `marks` is what the page says of
 * the box: { required } (the attribute, aria-required, a "required" class on its wrapper or an asterisk on its label),
 * { words } (its label, aria-label and placeholder) and { formMarks } (the form marks other boxes required).
 *   - a box the page requires is typed or held as before;
 *   - a box whose own words say "optional" is left empty;
 *   - on any system but Paylocity, a box the form leaves unmarked while it marks others required is optional;
 *     Paylocity refuses its work-history address boxes empty with no mark on them (rehearsal 46543365658), so there
 *     only the word "optional" counts;
 *   - never a location box (the role's own town, the person's own words, not an address researched) nor a country.
 */
export function leftOptional(part, marks = {}, { paylocity = false } = {}) {
  if (!marks || marks.required || part === "location" || part === "country") return false;
  if (/\boptional\b/i.test(String(marks.words ?? ""))) return true;
  return !paylocity && !!marks.formMarks;
}

/**
 * Unknown questions split: the person's ({ question }), and the previous employers' address controls held instead:
 * by their machine names, or (for the posting `jobId` only) by the words of a box held on it this visit.
 */
export function heldNotAsked(items, jobId = null) {
  const ask = [];
  const held = [];
  for (const u of items ?? []) (historyAddressHeld(u?.question) || (jobId != null && heldLabel(u?.question, jobId)) ? held : ask).push(u);
  return { ask, held };
}

const missingColumn = (e) => /42703|PGRST204|column .* does not exist|could not find .* column/i.test(String(e?.message ?? e ?? ""));
const missingTable = (e) => /PGRST20[05]|42P01|relation .* does not exist|schema cache|DB 404/i.test(String(e?.message ?? e ?? ""));

const town = (s) => String(s ?? "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();

/**
 * The counties on file for the person's previous employers' addresses (a column a later migration may add): a Map of
 * "employer_key|town" -> county, or null where the table or the column is not there. Felt for, never assumed.
 */
export async function loadCounties(db) {
  try {
    const rows = await db("employer_addresses?select=employer_key,city,status,county&limit=200");
    const out = new Map();
    for (const r of Array.isArray(rows) ? rows : []) {
      if (!r?.county || !r.city || !/^(confirmed|resolved)$/.test(String(r.status ?? ""))) continue;
      out.set(`${r.employer_key}|${town(r.city)}`, String(r.county).trim().slice(0, 60));
    }
    return out;
  } catch (e) {
    if (missingColumn(e) || missingTable(e)) return null;
    throw e;
  }
}

/** The county on file for an employer's typeable address in that address's own town, or "". */
export function countyFor(map, employerKey, address) {
  if (!map || !employerKey || !address?.city) return "";
  return map.get(`${employerKey}|${town(address.city)}`) ?? "";
}

// The words a person reads in a label, without the box's machine names ("location workexperience-42--location" ->
// "location"): how a portal's own refusal ("Error-Location") names a box this visit held.
const labelKey = (label) => String(label ?? "").toLowerCase().split(/\s+/).filter((t) => t && !/[-_.[\]:/#]|\d/.test(t)).join(" ").replace(/[^a-z ]+/g, "").trim();
// Per posting (lanes may apply for several at once); a visit starts with none (beginHeld).
const HELD = new Map();

/** A posting's visit begins: nothing of it held yet. */
export function beginHeld(jobId) { HELD.delete(jobId); }

/** A box held this visit for research: its label's words, kept for that posting alone. */
export function holdLabel(jobId, label) {
  const k = labelKey(label);
  if (!k || jobId == null) return;
  if (!HELD.has(jobId)) HELD.set(jobId, new Set());
  HELD.get(jobId).add(k);
}

/** Whether a question about to be recorded for `jobId` names a box held for research on that posting this visit. */
export function heldLabel(question, jobId) {
  const k = labelKey(question);
  return !!k && !!HELD.get(jobId)?.has(k);
}

/** For the self-test and the unit checks: nothing held. */
export function resetHeld() { HELD.clear(); }

/**
 * The one line of a native list that is exactly the value ({ text, value } lines): its words or its value the same,
 * a state also by its full name. Index, or -1: nothing near is ever chosen.
 */
export function exactLine(lines, part, want) {
  const w = String(want ?? "").trim().toLowerCase();
  if (!w) return -1;
  const also = part === "pick" && STATES[w.toUpperCase()] ? STATES[w.toUpperCase()].toLowerCase() : "";
  const hits = (lines ?? []).map((l, i) => ({ i, t: String(l?.text ?? "").trim().toLowerCase(), v: String(l?.value ?? "").trim().toLowerCase() }))
    .filter((l) => l.t === w || l.v === w || (also && l.t === also));
  return hits.length === 1 ? hits[0].i : -1;
}
