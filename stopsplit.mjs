/**
 * "A required answer missing or not taken": which of these stops are the
 * person's and which are this program's (apx/ans).
 *
 * The rounds of 1 Dec counted this class, with "a question nothing on file
 * answers", as the majority of all stops. The class is one note for three
 * different things (apply.mjs originOf says so itself):
 *
 *   (a) the person's: a question the record does not answer (their own
 *       words, an employer's own question, a legal or personal fact);
 *   (b) this program's: an answer the record holds that the form did not
 *       take (a list that would not take the answer on file, a profile
 *       field or file left empty, or an item the answer path now answers
 *       from the record: held before the stop, or given since);
 *   (c) this program's: an item whose wording was cut short, by the
 *       applier's own note (a label kept to 60, a group's question to 70,
 *       the note to 300) or by the portal's own list, and not recovered
 *       whole anywhere on record.
 *
 * splitStops is pure (unit.mjs checks it on recorded notes); answeraudit.mjs
 * prints it from production, counts and kinds only, never a question's words.
 */
import { planPosting } from "./answerpath.mjs";
import { cutCause } from "./stopwords.mjs";
import { topicOf } from "./options.mjs";

const HEAD = /(?:stopped before clicking|refused to move past this screen over|stopped on):\s*(.*)$/is;
const PRIVATE = /password|passcode|verification code|\bpin\b|social security|\bssn\b|date of birth|birth ?date|birthday|\bdob\b/i;
const FILE = /\bresume\b|\bcv\b|cover letter|no file input|\bupload|\battach/i;
const PROFILE = /^((first|last|middle|full|legal|preferred|given|family) )?name$|^(e-?mail|phone|mobile|telephone|cell)( number| address)?$|^((street|home|mailing) )?address( line \d)?$|^(city|state|province|zip|zip code|postal code|country|county)\*?$/i;
const LIST_REFUSED = /^a list would not take the answer/i;

/** Whether a parked posting's stop is "a required answer missing or not taken" (as apply.mjs originOf). Pure. */
export function isMissingOrNotTaken(job) {
  if (String(job?.help_reason ?? "") !== "incomplete") return false;
  const note = String(job?.last_error ?? "").toLowerCase();
  if (/the portal refused to move past this screen/.test(note)) return !/no answer on file/.test(note);
  return true;
}

/** A note's items as written, each { said, cause }: cause null where whole. Pure. */
export function rawItems(note) {
  const whole = String(note ?? "").replace(/\s*\[the same again after a retry[^\]]*\]\s*$/i, "");
  const m = whole.match(HEAD);
  if (!m) return [];
  const parts = String(m[1] ?? "").split(";").map((s) => s.trim()).filter(Boolean);
  return parts.map((raw, i) => {
    const bare = raw.replace(/ \[[^\][]*\]?$/, "");
    const said = bare.replace(/^error-\s*/i, "").replace(/\s+the field .+ is required\b.*$/i, "").trim();
    return { said, cause: cutCause(bare, i === parts.length - 1, whole) };
  });
}

const bump = (o, k, n = 1) => { o[k] = (o[k] ?? 0) + n; };

/**
 * The split over parked postings: { stops, items, a, b, c, recovered,
 * postings: { person, program, both } }. a: by the kind of what the person
 * is asked; b: by why the record's answer was not taken; c: by what cut it.
 * `ctx`: as answerpath.mjs planPosting takes it. Pure.
 */
export function splitStops(jobs = [], ctx = {}) {
  const out = { stops: 0, items: 0, a: {}, b: {}, c: {}, recovered: 0, postings: { person: 0, program: 0, both: 0, none: 0 } };
  for (const j of jobs ?? []) {
    if (!isMissingOrNotTaken(j)) continue;
    out.stops++;
    let mine = 0;
    let theirs = 0;
    // What the answer path does not read as the person's (stopsOf leaves these out): said here, never asked.
    for (const r of rawItems(j.last_error)) {
      if (LIST_REFUSED.test(r.said)) { out.items++; mine++; bump(out.b, "a list would not take the answer on file"); continue; }
      if (PRIVATE.test(r.said)) { out.items++; theirs++; bump(out.a, "a private detail or the portal's own sign-in (never typed)"); continue; }
      if (FILE.test(r.said)) { out.items++; mine++; bump(out.b, "a file (resume, cover letter) left unattached"); continue; }
      if (PROFILE.test(r.said)) { out.items++; mine++; bump(out.b, "a profile field the record holds, left empty"); continue; }
    }
    let plan = { items: [] };
    try { plan = planPosting(j, ctx); } catch { plan = { items: [] }; }
    const raws = rawItems(j.last_error).filter((r) => r.cause);
    const causeOf = (q) => raws.find((r) => r.said === q || r.said.startsWith(q) || String(q).startsWith(r.said))?.cause ?? "cut short";
    for (const i of plan.items) {
      // Counted above already (the answer path normally leaves these out; never twice).
      const said = String(i.question ?? "");
      if (LIST_REFUSED.test(said) || PRIVATE.test(said) || FILE.test(said) || PROFILE.test(said)) continue;
      out.items++;
      if (i.cut && i.source === "person") {
        mine++;
        bump(out.c, causeOf(String(i.question ?? "")));
        continue;
      }
      if (i.recovered) out.recovered++;
      if (i.source !== "person") {
        mine++;
        let topic = "other";
        try { topic = topicOf(i.question ?? "", j.company ?? "") || "other"; } catch { topic = "other"; }
        bump(out.b, `the record answers it now (${i.options?.length ? "a list" : "a box"}; ${i.source}; ${topic})`);
        continue;
      }
      theirs++;
      const ask = String(i.ask ?? "");
      bump(out.a, /^(statement|fact|selfid|profile|availability):/.test(ask) ? ask.split(":")[0] : ask.startsWith("k:") ? "a fact asked once for every wording" : / @/.test(ask) ? "about one employer" : "their own words");
    }
    if (mine && theirs) out.postings.both++;
    else if (mine) out.postings.program++;
    else if (theirs) out.postings.person++;
    else out.postings.none++;
  }
  return out;
}

/** The split as report lines (counts and kinds only). Pure. */
export function splitLines(s) {
  const fmt = (o) => Object.entries(o).sort((x, y) => y[1] - x[1]).map(([k, n]) => `${k} ${n}`).join(", ") || "none";
  const sum = (o) => Object.values(o).reduce((t, n) => t + n, 0);
  return [
    `stop split: "a required answer missing or not taken" postings ${s.stops}; items ${s.items}; (a) the person's ${sum(s.a)}, (b) an answer on record not taken ${sum(s.b)}, (c) cut short, not recovered ${sum(s.c)}; completed whole from the record's own wordings ${s.recovered}`,
    `stop split: postings held by the person's items only ${s.postings.person}, by this program's only ${s.postings.program}, by both ${s.postings.both}, by nothing read ${s.postings.none}`,
    `stop split (a): ${fmt(s.a)}`,
    `stop split (b): ${fmt(s.b)}`,
    `stop split (c): ${fmt(s.c)}`,
  ];
}
