/**
 * One answer under its several spellings.
 *
 * A profile says "US"; a form offers "United States". A profile says "NJ";
 * a list says "New Jersey". A person holds a "Bachelor's"; the list says
 * "BA/BS". Each of these stopped a real application with every other field
 * filled, and each was first patched where it was met — a state here, a
 * degree there — so the same answer was understood on one portal and not on
 * the next. This is the one place that says when two spellings are one
 * answer, used by every list, tick-box and pick-one, whatever the portal.
 *
 * It only ever says "these two are the same thing". It never supplies an
 * answer, and it never treats a near-miss as a match: "Male" is not
 * "Female", "CA" alone is California or Canada and matches either only
 * when the other side settles which.
 */

const flat = (t) => String(t ?? "").toLowerCase().normalize("NFKD").replace(/[̀-ͯ]/g, "").replace(/[.'’]/g, "").replace(/[^a-z0-9+]+/g, " ").trim();

const STATES = {
  AL: "Alabama", AK: "Alaska", AZ: "Arizona", AR: "Arkansas", CA: "California", CO: "Colorado", CT: "Connecticut", DE: "Delaware",
  DC: "District of Columbia", FL: "Florida", GA: "Georgia", HI: "Hawaii", ID: "Idaho", IL: "Illinois", IN: "Indiana", IA: "Iowa",
  KS: "Kansas", KY: "Kentucky", LA: "Louisiana", ME: "Maine", MD: "Maryland", MA: "Massachusetts", MI: "Michigan", MN: "Minnesota",
  MS: "Mississippi", MO: "Missouri", MT: "Montana", NE: "Nebraska", NV: "Nevada", NH: "New Hampshire", NJ: "New Jersey",
  NM: "New Mexico", NY: "New York", NC: "North Carolina", ND: "North Dakota", OH: "Ohio", OK: "Oklahoma", OR: "Oregon",
  PA: "Pennsylvania", RI: "Rhode Island", SC: "South Carolina", SD: "South Dakota", TN: "Tennessee", TX: "Texas", UT: "Utah",
  VT: "Vermont", VA: "Virginia", WA: "Washington", WV: "West Virginia", WI: "Wisconsin", WY: "Wyoming", PR: "Puerto Rico",
};

// Canonical name first; then every other way a form or a profile writes it.
const COUNTRIES = [
  ["united states", "us", "usa", "u s", "u s a", "united states of america", "america", "the united states", "united states (us)", "us only"],
  ["united kingdom", "uk", "gb", "great britain", "britain", "england", "united kingdom of great britain and northern ireland"],
  ["canada", "ca", "can"], ["mexico", "mx", "mex"], ["india", "in", "ind"], ["germany", "de", "deu", "deutschland"],
  ["france", "fr", "fra"], ["spain", "es", "esp"], ["italy", "it", "ita"], ["ireland", "ie", "irl"], ["netherlands", "nl", "nld", "the netherlands", "holland"],
  ["australia", "au", "aus"], ["new zealand", "nz", "nzl"], ["brazil", "br", "bra"], ["japan", "jp", "jpn"], ["china", "cn", "chn"],
  ["singapore", "sg", "sgp"], ["philippines", "ph", "phl", "the philippines"], ["poland", "pl", "pol"], ["israel", "il", "isr"],
  ["sweden", "se", "swe"], ["switzerland", "ch", "che"], ["portugal", "pt", "prt"], ["colombia", "co", "col"], ["argentina", "ar", "arg"],
];

const DEGREES = [
  ["high school", "high school diploma", "high school or equivalent", "high school diploma or equivalent", "ged", "hs diploma", "secondary school", "high school graduate", "high school diploma ged"],
  ["associate", "associates", "associate degree", "associates degree", "aa", "as", "aas", "aa as", "2 year degree", "two year degree"],
  ["bachelor", "bachelors", "bachelor degree", "bachelors degree", "ba", "bs", "bsc", "bba", "ba bs", "bs ba", "ba bs bsn", "undergraduate degree", "4 year degree", "four year degree", "college degree", "bachelor of science", "bachelor of arts"],
  ["master", "masters", "master degree", "masters degree", "ma", "ms", "msc", "mba", "ma ms", "ma ms mba", "graduate degree", "master of science", "master of arts", "master of business administration"],
  ["doctorate", "doctoral", "doctoral degree", "doctorate degree", "phd", "ph d", "doctor of philosophy"],
];

// The kind of phone: the number on file is answered as a mobile (apply.mjs),
// and lists spell that several ways. "Cell Phone" against "Mobile" stopped a
// required "Phone Device Type" on 28 Nov with every other box filled.
const PHONES = [["mobile", "mobile phone", "cell", "cell phone", "cellphone", "cellular", "cellular phone", "mobile cell", "cell mobile", "mobile cell phone", "smartphone"]];

const YES = ["yes", "y", "true", "yes i do", "yes i am", "yes i have", "yes i can", "yes i will", "i do", "i am", "i have", "affirmative", "correct"];
const NO = ["no", "n", "false", "no i do not", "no i am not", "no i have not", "no i cannot", "no i will not", "i do not", "i am not", "i have not", "negative"];

const table = new Map(); // flat spelling -> Set of "class:id"
const put = (spelling, id) => { const k = flat(spelling); if (!k) return; if (!table.has(k)) table.set(k, new Set()); table.get(k).add(id); };
for (const [code, name] of Object.entries(STATES)) { put(code, `state:${code}`); put(name, `state:${code}`); put(`${name} (${code})`, `state:${code}`); put(`${code} - ${name}`, `state:${code}`); }
for (const [name, ...rest] of COUNTRIES) for (const s of [name, ...rest]) put(s, `country:${name}`);
for (const [name, ...rest] of DEGREES) for (const s of [name, ...rest]) put(s, `degree:${name}`);
for (const [name, ...rest] of PHONES) for (const s of [name, ...rest]) put(s, `phone:${name}`);
for (const s of YES) put(s, "yesno:yes");
for (const s of NO) put(s, "yesno:no");
// "no" is never Norway and "in"/"or"/"me"/"as"/"ma"/"ms" are words before they
// are places or degrees: a two-letter spelling counts only where the other
// side is unambiguous (see sameAnswer).

/** Every reading a spelling has: "CA" is California and Canada. Empty when it is none of these. */
export function readings(text) {
  return [...(table.get(flat(text)) ?? [])];
}

/**
 * Whether two spellings are one answer. `about` is the question, where
 * known: it settles a spelling that has two readings ("CA" under "Country"
 * is Canada; under "State" it is California).
 */
export function sameAnswer(a, b, about = "") {
  const fa = flat(a), fb = flat(b);
  if (!fa || !fb) return false;
  if (fa === fb) return true;
  let ra = readings(a), rb = readings(b);
  if (!ra.length || !rb.length) return false;
  const q = flat(about);
  const want = /\bcountr/.test(q) ? "country:" : /\b(state|province|region)\b/.test(q) ? "state:" : /\b(degree|education|diploma)\b/.test(q) ? "degree:" : null;
  if (want) { ra = ra.filter((r) => r.startsWith(want)); rb = rb.filter((r) => r.startsWith(want)); }
  return ra.some((r) => rb.includes(r));
}

/**
 * Which of a list's options is this answer, by meaning: its index, or -1.
 * Exactly one option must mean it; two that do ("Bachelor's (in progress)"
 * and "Bachelor's (completed)" both reduce to nothing here, so neither is
 * taken) leave the choice where it was.
 */
export function optionMeaning(options, answer, about = "") {
  const hits = [];
  (options ?? []).forEach((o, i) => { if (sameAnswer(o, answer, about)) hits.push(i); });
  return hits.length === 1 ? hits[0] : -1;
}

/**
 * A place against a list of areas: "Princeton, NJ" over "New York / New
 * Jersey Metro", "Bay Area", "Other". The option that names the town; else
 * the only option that names the state, by its name or its letters as a
 * word of their own; else the list's own "other", where it has one; else
 * nothing. Never the nearest-sounding one.
 */
export function placeOption(options, place) {
  const [townRaw, stateRaw] = String(place ?? "").split(",").map((s) => s.trim());
  const town = flat(townRaw);
  const code = Object.keys(STATES).find((c) => c === String(stateRaw ?? "").toUpperCase() || flat(STATES[c]) === flat(stateRaw));
  const texts = (options ?? []).map((o) => String(o ?? ""));
  if (town.length > 2) {
    const i = texts.findIndex((t) => new RegExp(`(^| )${town}( |$)`).test(flat(t)));
    if (i >= 0) return i;
  }
  if (code) {
    const name = flat(STATES[code]);
    const hits = texts.map((t, i) => (new RegExp(`(^| )${name}( |$)`).test(flat(t)) || new RegExp(`(^|[^A-Za-z])${code}([^A-Za-z]|$)`).test(t) ? i : -1)).filter((i) => i >= 0);
    if (hits.length === 1) return hits[0];
    if (hits.length > 1) return -1;
  }
  const other = texts.map((t, i) => (/^(other|not listed|none of (the above|these)|elsewhere|outside (of )?these)\b/i.test(t.trim()) ? i : -1)).filter((i) => i >= 0);
  return other.length === 1 ? other[0] : -1;
}

/**
 * A city against a location picker's own lines (beta acceptance, Greenhouse canary of 4 Dec 2026): the record says
 * "Hamilton Township" and the picker lists "West Hamilton, United States", "Township of Hamilton, United States",
 * "Township of Hamilton, New Jersey, United States". The line whose place is the same place ("X Township" is
 * "Township of X", as for borough, city, village and town; "West X" is another place), in the person's state where
 * any line names a state, of the same kind where several are left; else the only line naming the place where no line
 * names a state; else -1. Never the nearest-sounding one. The index, or -1. Pure.
 */
export function cityOption(options, city, state = "") {
  const KIND = "township|twp|borough|boro|city|village|town";
  const core = (t) => {
    let x = flat(t);
    let kind = "";
    const pre = x.match(new RegExp(`^(${KIND}) of (.+)$`));
    const post = x.match(new RegExp(`^(.+?) (${KIND})$`));
    if (pre) [kind, x] = [pre[1], pre[2]];
    else if (post) [x, kind] = [post[1], post[2]];
    kind = { twp: "township", boro: "borough" }[kind] ?? kind;
    return { name: x.trim(), kind };
  };
  const want = core(city);
  if (want.name.length < 3) return -1;
  const code = Object.keys(STATES).find((c) => c === String(state ?? "").trim().toUpperCase() || flat(STATES[c]) === flat(state));
  const namesState = (t, c) => t.split(",").slice(1).some((seg) => flat(seg) === flat(STATES[c]) || seg.trim().toUpperCase() === c);
  const anyState = (t) => Object.keys(STATES).find((c) => namesState(t, c));
  const texts = (options ?? []).map((o) => String(o ?? ""));
  const same = texts.map((t, i) => ({ t, i, c: core(t.split(",")[0]) })).filter((o) => o.c.name === want.name);
  if (!same.length) return -1;
  let pool = same;
  if (same.some((o) => anyState(o.t))) {
    if (!code) return -1;
    pool = same.filter((o) => namesState(o.t, code));
  }
  if (pool.length > 1 && want.kind) {
    const kinded = pool.filter((o) => o.c.kind === want.kind);
    if (kinded.length) pool = kinded;
  }
  return pool.length === 1 ? pool[0].i : -1;
}

/**
 * Being eighteen, against a list of ages: "16 years old", "17 years old",
 * "18 years old or older". The answer on file is a yes to "are you at least
 * 18"; the list asks the same thing and wants it said as one of its own
 * lines. The index of the one line that is eighteen or over, or -1: a list
 * that is not all ages, a list with two such lines ("18-24", "25-34" asks
 * how old, which nothing on file says), and any answer but a yes, are left
 * alone. Which age under eighteen is never chosen.
 */
export function ageOption(options, adult) {
  if (adult !== true) return -1;
  const texts = (options ?? []).map((o) => flat(o));
  if (texts.length < 2 || texts.length > 8) return -1;
  const age = (t) => { const m = t.match(/(?:^| )(1[0-9]|[2-9][0-9])(?: |\+|$)/); return m ? Number(m[1]) : null; };
  const reads = (t) => age(t) != null || /\b(adult|minor)\b/.test(t);
  if (!texts.every(reads)) return -1;
  const isAdult = (t) => {
    const n = age(t);
    if (/\b(under|younger|less than|below|minor)\b/.test(t)) return false;
    if (n == null) return /\badult\b/.test(t);
    return n >= 18;
  };
  const hits = texts.map((t, i) => (isAdult(t) ? i : -1)).filter((i) => i >= 0);
  return hits.length === 1 ? hits[0] : -1;
}

/**
 * One question under its several writings.
 *
 * "Are you legally authorized to work in the United States?*" and "are you
 * legally authorised to work in the US (required)" are one question, and an
 * answer the person gave to the first is their answer to the second. Two
 * questions are the same here only when they come to the same words once
 * the marks a form adds are taken off: capitals, punctuation, the star and
 * "(required)", a number in front ("3."), "&" for "and", "please" at the
 * start and "(yes/no)" at the end, the employer's own name, numbers written
 * as words ("eighteen" is 18), and spellings that differ between forms and
 * never between meanings. Nothing is matched by being near: one word more
 * or less is another question, and a number is never another number.
 *
 * The employer is matched as whole words ("Ross" is not in "gross"), and
 * "this company", "this organization", "our company" are "this employer":
 * each is the employer at hand. A question naming one employer is never
 * another's: with company "Beta", "Have you worked for Acme?" keeps its
 * "acme".
 *
 * The database holds a copy of this (public.question_key, migration
 * 20261129050000) and the panel another (src/lib/questionnaire.ts); all
 * three are held to one list of examples (loadtest/question-keys.json).
 */
const NUMBER_WORDS = [
  ["twenty one", "21"], ["twenty five", "25"],
  ["one", "1"], ["two", "2"], ["three", "3"], ["four", "4"], ["five", "5"], ["six", "6"], ["seven", "7"], ["eight", "8"], ["nine", "9"], ["ten", "10"],
  ["eleven", "11"], ["twelve", "12"], ["thirteen", "13"], ["fourteen", "14"], ["fifteen", "15"], ["sixteen", "16"], ["seventeen", "17"], ["eighteen", "18"],
  ["nineteen", "19"], ["twenty", "20"], ["thirty", "30"], ["forty", "40"], ["fifty", "50"],
];
const SPELLINGS = [
  ["authorised", "authorized"], ["authorisation", "authorization"], ["organisation", "organization"], ["licence", "license"], ["licences", "licenses"],
  ["labour", "labor"], ["centre", "center"], ["programme", "program"], ["behaviour", "behavior"], ["favour", "favor"], ["honour", "honor"], ["e mail", "email"],
];
const SPELLING_RES = SPELLINGS.map(([from, to]) => [new RegExp(`\\b${from}\\b`, "g"), to]);
const NUMBER_RES = NUMBER_WORDS.map(([from, to]) => [new RegExp(`\\b${from}\\b`, "g"), to]);
/**
 * A label read twice and glued ("how often are you willing to travel? how often are you willing to travel?",
 * "privacy statement privacy statement"), or its text followed by a cut-off second copy: one copy (6 Dec 2026: the
 * reader takes a field's label and its legend, aria-label or prompt together; doubled, no reader placed it, and it
 * went to the member as a question of its own, once for every way it was doubled). Words compared without case or
 * punctuation; a real question that repeats a short phrase inside itself is left alone. Pure.
 */
export function undouble(text) {
  const raw = String(text ?? "").replace(/\s+/g, " ").trim();
  const words = raw.split(" ");
  const n = words.length;
  if (n < 4) return raw;
  const w = words.map((x) => x.toLowerCase().replace(/[^a-z0-9]+/g, ""));
  for (let k = 2; k <= n - 2; k++) {
    const rest = n - k;
    if (rest > k) continue;                       // the second part is a copy of the first, never longer
    if (k === 2 ? rest !== 2 : rest < Math.max(3, Math.ceil(k * 0.5))) continue;
    let same = true;
    for (let i = 0; i < rest && same; i++) if (w[k + i] !== w[i] || !w[i] && w[k + i]) same = false;
    if (same && w.slice(0, k).some(Boolean)) return words.slice(0, k).join(" ").replace(/\s+[^A-Za-z0-9\s]+$/, "");
  }
  return nearDouble(words, w) ?? raw;
}

// A copy with a word or two the page dropped ("what is your eligibility to work in the us? what is your to work in
// the us?": a member's Questions page, 6 Dec 2026): the second part's words, in order, all among the first part's,
// at least 70% of them, starting with the same word, the first part ending a sentence. Only a whole copy: two
// questions that start alike ("are you willing to travel? are you willing to relocate?") differ in a word the first
// does not have, and stay as they are.
function nearDouble(words, w) {
  const idx = w.map((x, i) => (x ? i : -1)).filter((i) => i >= 0);
  const m = idx.length;
  if (m < 8) return null;
  for (let k = Math.ceil(m / 2); k <= m - 4; k++) {
    const first = idx.slice(0, k).map((i) => w[i]);
    const second = idx.slice(k).map((i) => w[i]);
    if (second.length > k || second.length < Math.max(4, Math.ceil(k * 0.7)) || second[0] !== first[0]) continue;
    const cut = words.slice(0, idx[k]).join(" ").replace(/\s+[^A-Za-z0-9\s]+$/, "");
    if (!/[?.:!]$/.test(cut)) continue;
    let j = 0;
    for (const x of first) if (j < second.length && x === second[j]) j++;
    if (j === second.length) return cut;
  }
  return null;
}

export function questionKey(question, company = "") {
  let t = undouble(question).toLowerCase().normalize("NFKD").replace(/[\u0300-\u036f]/g, "");
  // What a form adds around a question, before its punctuation goes.
  t = t.replace(/[([]\s*(required|optional|if applicable|select one|choose one|please select|please choose|yes\s*\/\s*no|y\s*\/\s*n)\s*[)\]]/g, " ");
  t = t.replace(/([?*:])\s*(required|mandatory|optional)\s*$/, "$1");
  t = t.replace(/^\s*(required|mandatory|optional)\s*[:*-]\s*/, "");
  t = t.replace(/\*+/g, " ");
  t = t.replace(/^\s*q(uestion)?\s*\d{1,2}\s*[.):-]\s*/, "").replace(/^\s*\d{1,2}\s*[.)]\s+/, "");
  t = t.replace(/&/g, " and ");
  const firm = String(company ?? "").toLowerCase().replace(/[^a-z0-9 ]+/g, " ").replace(/\b(inc|llc|ltd|corp|corporation|company|co|group|holdings|the)\b/g, " ").replace(/\s+/g, " ").trim();
  t = t.replace(/['\u2019]/g, "").replace(/[^a-z0-9+ ]+/g, " ").replace(/\s+/g, " ").trim();
  t = t.replace(/^please /, "").replace(/ (yes or no|yes no|y n)$/, "");
  if (firm.length >= 3) t = t.replace(new RegExp(`\\b${firm}s?\\b`, "g"), "this employer");
  t = t.replace(/\b(this|our) (company|organization|organisation|firm|business)\b/g, "this employer").replace(/this employer( (inc|llc|ltd|corp|corporation|co|company|group|holdings))+\b/g, "this employer");
  for (const [re, to] of SPELLING_RES) t = t.replace(re, to);
  t = t.replace(/\b(the )?(united states of america|united states|u s a|u s|usa)\b/g, "us");
  for (const [re, to] of NUMBER_RES) t = t.replace(re, to);
  return t.replace(/\s+/g, " ").trim();
}

// Words a form may put before or after a question without changing what it
// asks: "Please answer below: what is your desired salary (USD)".
const FILLER = new Set(["please", "kindly", "answer", "below", "here", "usd"]);

/**
 * Whether two writings ask one thing: the same words (questionKey), or the
 * one inside the other with nothing round it but a form's filler. Never a
 * word that says something: "how many years of experience do you have" is
 * not "... in sales", "are you 18 or older" is not "... and able to lift 50
 * pounds", and no number is another.
 */
export function sameQuestion(a, b, company = "") {
  return sameKeys(questionKey(a, company), questionKey(b, company));
}
function sameKeys(ka, kb) {
  if (ka.length < 12 || kb.length < 12) return false;
  if (ka === kb) return true;
  const [s, l] = ka.length <= kb.length ? [ka.split(" "), kb.split(" ")] : [kb.split(" "), ka.split(" ")];
  for (let at = 0; at + s.length <= l.length; at++) {
    if (!s.every((w, i) => l[at + i] === w)) continue;
    if ([...l.slice(0, at), ...l.slice(at + s.length)].every((w) => FILLER.has(w))) return true;
  }
  return false;
}

/**
 * Answers already given, by question as written and by question however
 * written. Where two saved questions come to the same words and hold
 * different answers, that writing answers nothing: the person said two
 * things, and which applies here is not this program's to choose.
 *
 * A row is found by its q_key and, where the row carries it, by its
 * question as the form wrote it: a q_key is the question with its marks
 * already turned to spaces, so "(required)" in it is the word "required"
 * and no longer a mark questionKey can take off.
 */
export function answerIndex(rows, company = "") {
  const exact = new Map();
  const byKey = new Map();
  const clash = new Set();
  const norm = (a) => String(a).trim().toLowerCase();
  for (const r of rows ?? []) {
    const q = String(r?.q_key ?? "");
    const a = r?.answer;
    if (!q || a === null || a === undefined || String(a).trim() === "") continue;
    exact.set(q, a);
    const keys = new Set([questionKey(q, company), r?.question ? questionKey(r.question, company) : ""]);
    for (const k of keys) {
      if (k.length < 12) continue;
      if (byKey.has(k) && norm(byKey.get(k)) !== norm(a)) clash.add(k);
      else byKey.set(k, a);
    }
  }
  for (const k of clash) byKey.delete(k);
  return {
    exact,
    find(question) {
      const k = questionKey(question, company);
      return k.length >= 12 && byKey.has(k) ? byKey.get(k) : null;
    },
    /** The one answer given to this question with only a form's filler round it (sameQuestion); null for none, or for two that differ. */
    near(question) {
      const same = this.find(question);
      if (same !== null) return same;
      const kq = questionKey(question, company);
      const said = new Map();
      for (const [k, a] of byKey) if (sameKeys(k, kq)) said.set(norm(a), a);
      return said.size === 1 ? [...said.values()][0] : null;
    },
  };
}

/** A date, in the forms a form may want it: what was meant is one day. */
export function dateForms(value) {
  const d = value instanceof Date ? value : new Date(String(value ?? ""));
  if (Number.isNaN(d.getTime())) return null;
  const y = d.getUTCFullYear(), m = d.getUTCMonth() + 1, day = d.getUTCDate();
  const p = (n) => String(n).padStart(2, "0");
  const month = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"][m - 1];
  return { iso: `${y}-${p(m)}-${p(day)}`, us: `${p(m)}/${p(day)}/${y}`, eu: `${p(day)}/${p(m)}/${y}`, monthYear: `${p(m)}/${y}`, long: `${month} ${day}, ${y}`, monthName: `${month} ${y}`, year: String(y) };
}

/**
 * The questions waiting for the person, as the person should see them.
 *
 * The same question reaches the Answers page in several writings ("Are you
 * legally authorized to work in the United States?" from one form, "Are
 * you authorised to work in the US? *" from the next), and each waits as if
 * it were new. An answer to any one of them is already used for all the
 * others (answerIndex), so the extra writings ask the person for nothing
 * more. They are grouped by meaning here; the writing kept is the one with
 * the fullest list of options, and a duplicate is set aside only when its
 * options are all in the kept one's, so nothing a form offered is lost.
 * A writing that holds an answer of any kind is never one set aside.
 *
 * And ranked: by how many stopped applications name the question among
 * the fields that stopped them (jobs.last_error), so the answer that
 * unblocks the most comes first.
 *
 * @param rows     [{ id, question, options }] waiting
 * @param stopped  [{ last_error }] applications stopped on a required answer
 * @returns [{ key, keep, extra: [ids], unblocks }] most unblocking first
 */
export function groupWaiting(rows, stopped = []) {
  const flat = (t) => String(t ?? "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
  const groups = new Map();
  for (const r of rows ?? []) {
    const key = questionKey(r?.question);
    if (key.length < 8) continue;
    (groups.get(key) ?? groups.set(key, []).get(key)).push(r);
  }
  const notes = (stopped ?? []).map((s) => ` ${questionKey(s?.last_error)} `);
  const out = [];
  for (const [key, list] of groups) {
    const opts = (r) => (Array.isArray(r.options) ? r.options.map(flat).filter(Boolean) : []);
    const sorted = [...list].sort((a, b) => opts(b).length - opts(a).length || Number(a.id) - Number(b.id));
    const keep = sorted[0];
    const kept = new Set(opts(keep));
    const extra = sorted.slice(1).filter((r) => !String(r.answer ?? "").trim() && opts(r).every((o) => kept.has(o))).map((r) => r.id);
    // A field's label in a stop note is the form's own words; the start of
    // the question, long enough not to match by chance, is what is looked for.
    const probe = key.split(" ").slice(0, 8).join(" ");
    const unblocks = probe.length >= 12 ? notes.filter((n) => n.includes(` ${probe}`)).length : 0;
    out.push({ key, keep, extra, unblocks });
  }
  return out.sort((a, b) => b.unblocks - a.unblocks || b.extra.length - a.extra.length);
}

/**
 * A model's reply to a pick-one, as one of the list's own lines, or null.
 *
 * The prompt lists the options numbered and asks for one copied word for
 * word. The hosted model, measured on 28 Nov (localai.yml), answered "5+"
 * for "5+ years" and "Bachelor" for "Bachelor's": right answers, thrown away
 * because they were not exact copies, and the question left waiting. Small
 * models answer with the option's number. So, in order: the option itself;
 * the one option the reply is a whole-word start of, or means (normalize's
 * equivalences); the option's number, only where no option has a digit in
 * it (a "2" against "1-2 years" could be a count). Two candidates, or none,
 * is null: nothing is ever chosen for the model.
 */
export function optionFromReply(options, reply) {
  const list = (options ?? []).map((o) => String(o ?? ""));
  const said = String(reply ?? "").trim().replace(/^["'“”]+|["'“”.]+$/g, "").trim();
  if (!said || !list.length) return null;
  const key = (t) => String(t).toLowerCase().replace(/[^a-z0-9+]+/g, " ").trim();
  const k = key(said);
  if (!k) return null;
  const exact = list.filter((o) => key(o) === k);
  if (exact.length === 1) return exact[0];
  if (exact.length > 1) return null;
  const starts = list.filter((o) => key(o).startsWith(`${k} `));
  if (starts.length === 1) return starts[0];
  if (starts.length > 1) return null;
  const i = optionMeaning(list, said);
  if (i >= 0) return list[i];
  if (/^\d{1,2}$/.test(said) && !list.some((o) => /\d/.test(o))) {
    const n = Number(said);
    if (n >= 1 && n <= list.length) return list[n - 1];
  }
  return null;
}

/**
 * The answers a round goes by: every answer the person confirmed, and the
 * answers the model wrote that were kept for reuse (saveGeneratedAnswer)
 * where they are safe to use again. The model's answer is used only when it
 * was written after the person's record last changed, within 60 days, and
 * no confirmed answer covers the same question in any writing: what the
 * person said always wins, and never clashes with a guess. One person's
 * rows only, as the database gives them.
 */
export function withRemembered(confirmed, generated, profileUpdatedAt, now = Date.now(), company = "") {
  const sure = (confirmed ?? []).filter((a) => a && a.q_key);
  const said = new Set(sure.map((a) => String(a.q_key)));
  const saidKeys = new Set(sure.map((a) => questionKey(a.q_key, company)).filter((k) => k.length >= 12));
  const since = Math.max(Date.parse(profileUpdatedAt ?? "") || 0, now - 60 * 86_400_000);
  const kept = (generated ?? []).filter((a) => {
    if (!a || !a.q_key || a.answer === null || a.answer === undefined || String(a.answer).trim() === "") return false;
    if ((Date.parse(a.created_at ?? "") || 0) < since) return false;
    if (said.has(String(a.q_key))) return false;
    const k = questionKey(a.q_key, company);
    return !(k.length >= 12 && saidKeys.has(k));
  });
  // Confirmed last: where the same exact question appears twice, the later wins.
  return [...kept, ...sure];
}
