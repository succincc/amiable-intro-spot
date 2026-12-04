/**
 * What the applier may say on a form from the profile's defaults, and what
 * waits for the person's one-time confirmation instead.
 *
 * The profile's columns have defaults (work authorised "Yes", no
 * sponsorship, over 18 "Yes", passes a background check "Yes", not a
 * protected veteran, not relocating, starts immediately, lives in the
 * United States). A person who never opened Settings has all of them on
 * file, and until now the applier sent them on every form that asked, as
 * the person's own answer. A fact still at its default that the person
 * never confirmed (review_marks, migration 20261129110000) and that nothing
 * the person said implies (src/lib/review.ts factClass: an adult date of
 * birth, a United States citizenship, a state of the United States as
 * home) is HELD here: the applier answers as though it were not on file.
 *
 * Held is not stopped. Only a form that asks a held fact waits: it is
 * parked "incomplete" on the fact itself, written as the fact's own
 * question (FACT_ITEM), which the questionnaire, the onboarding review and
 * the database (migration 20261129170000) all read as that profile field,
 * so the review shows the fact with the postings it holds up and frees,
 * and the person's confirmation sends those postings back to the queue at
 * once (where nothing else they stopped on still waits). Every other form
 * goes on as before. A veteran status held is answered by declining to say
 * where the form allows it, which claims nothing.
 *
 * And four statements one answer of the person's settles for every
 * wording a form uses (STATEMENTS): never terminated, bound by no
 * restrictive agreement, never debarred or sanctioned, a resume that lists
 * every employer. Asked once in the review; until the person answers, a
 * form that asks one waits for them (the rules that used to answer these
 * "No" for everybody are gone: docs/DEFAULTS.md). A "No" (nothing adverse)
 * answers every wording "No"; a "Yes" answers none of them: each wording
 * then goes to the person on its own, since "terminated, ever" says
 * nothing of "in the last five years, for cause".
 *
 * Pure: nothing printed, nothing read or written. The same rules are in
 * src/lib/review.ts and src/lib/questionnaire.ts (the panel) and in the
 * database (profile_verified, question_statement), held to one list of
 * examples (loadtest/question-keys.json "statements", "facts").
 */
import { questionKey } from "./normalize.mjs";
import { mayName } from "./employerfamily.mjs";
import { ageFrom } from "./eligibility.mjs";
import { isCompound, OTHER_COUNTRY, WORK_AUTH, SPONSOR } from "./screening.mjs";

/** The profile's facts whose default claims something about the person, and each default (supabase/baseline/schema.json). */
export const FACT_DEFAULTS = {
  work_authorized: "Yes",
  needs_sponsorship: "No",
  over_18: "Yes",
  can_background_check: "Yes",
  veteran_status: "I am not a protected veteran",
  willing_to_relocate: "No",
  earliest_start: "Immediately",
  country: "United States",
};

/** The fact's own question, as a parked posting's note names it: each is read as that profile field by the panel and the database. */
export const FACT_ITEM = {
  work_authorized: "Are you authorized to work in the United States?",
  needs_sponsorship: "Will you need visa sponsorship to work?",
  over_18: "Are you 18 or older?",
  can_background_check: "Can you pass a background check?",
  veteran_status: "Veteran status",
  willing_to_relocate: "Are you willing to relocate?",
  earliest_start: "When could you start a new job?",
  country: "Country you live in",
};

/** A veteran status nobody confirmed is sent as this: declining to say claims nothing. */
export const VETERAN_DECLINE = "I do not wish to answer";

const US_STATE_CODES = new Set("AL AK AZ AR CA CO CT DE FL GA HI ID IL IN IA KS KY LA ME MD MA MI MN MS MO MT NE NV NH NJ NM NY NC ND OH OK OR PA RI SC SD TN TX UT VT VA WA WV WI WY DC".split(" "));
const US_STATE_NAMES = new Set(["alabama", "alaska", "arizona", "arkansas", "california", "colorado", "connecticut", "delaware", "florida", "georgia", "hawaii", "idaho", "illinois", "indiana", "iowa", "kansas", "kentucky", "louisiana", "maine", "maryland", "massachusetts", "michigan", "minnesota", "mississippi", "missouri", "montana", "nebraska", "nevada", "new hampshire", "new jersey", "new mexico", "new york", "north carolina", "north dakota", "ohio", "oklahoma", "oregon", "pennsylvania", "rhode island", "south carolina", "south dakota", "tennessee", "texas", "utah", "vermont", "virginia", "washington", "west virginia", "wisconsin", "wyoming", "district of columbia"]);

/** Whether a state on file is one of the United States (or the District): home is then in the United States. */
export function usState(s) {
  const t = String(s ?? "").trim();
  return US_STATE_CODES.has(t.toUpperCase()) || US_STATE_NAMES.has(t.toLowerCase().replace(/\s+/g, " "));
}

const blank = (v) => v === null || v === undefined || String(v).trim() === "";

/**
 * How far one of these facts can be trusted, as src/lib/review.ts
 * factClass reads it: "verified" (the person set it, or confirmed it at
 * this value), "derived" (what the person said implies it), "unverified"
 * (the default, never confirmed), "missing".
 */
export function factClass(field, p, marks = [], now = new Date()) {
  if (!p) return "missing";
  const v = p[field];
  if (blank(v)) return "missing";
  const value = String(v).trim();
  const mark = (marks ?? []).find((m) => m?.item === `fact:${field}` && m?.state === "confirmed");
  if (mark && String(mark.value ?? "").trim() === value) return "verified";
  const d = FACT_DEFAULTS[field];
  if (d === undefined || value !== d) return "verified";
  if (field === "over_18") {
    const age = ageFrom(p.date_of_birth, now);
    if (age !== null) return age >= 18 ? "derived" : "unverified";
    // The person's own total years of work, 18 or more: they have lived at
    // least that long (docs/DEFAULTS.md). Nothing else is read as an age.
    if (yearsSaid(p.years_experience) >= 18) return "derived";
  }
  // Work authorization and sponsorship are never derived from a citizenship (the owner's decision 4b, 1 Dec 2026).
  if (field === "country" && usState(p.state)) return "derived";
  return "unverified";
}

/**
 * The total years of work the person gave, as a plain number ("20", "20+",
 * "18.5 years"), or NaN for anything else (a range, words, blank). Pure.
 */
export function yearsSaid(v) {
  const m = String(v ?? "").trim().match(/^(\d{1,2}(?:\.\d+)?)\s*\+?\s*(?:years?|yrs?)?$/i);
  return m ? Number(m[1]) : NaN;
}

/** The facts held for the person's confirmation: at their default, never confirmed, implied by nothing they said. */
export function heldFacts(p, marks = [], now = new Date()) {
  return Object.keys(FACT_DEFAULTS).filter((f) => factClass(f, p, marks, now) === "unverified");
}

const ITEM_FIELD = Object.fromEntries(Object.entries(FACT_ITEM).map(([f, q]) => [questionKey(q), f]));

/**
 * The default fact a question is answered from, where it is one of these
 * (or null): read widely, since it is used only to leave unused a saved
 * answer the person did not give to a question about a held fact.
 */
export function factOfQuestion(question) {
  const k = questionKey(question);
  if (!k) return null;
  if (ITEM_FIELD[k]) return ITEM_FIELD[k];
  if (isCompound(question) || OTHER_COUNTRY.test(k)) return null;
  if (WORK_AUTH.test(k)) return SPONSOR.test(k) ? "needs_sponsorship" : "work_authorized";
  if (SPONSOR.test(k)) return "needs_sponsorship";
  if (/\b(18|legal working age|age of majority)\b/.test(k) && /\b(age|old|older|over|under|least|majority)\b/.test(k) && !/\b(experience|worked|service|hours?|miles?|pounds?|lbs|months?|credits?)\b/.test(k)) return "over_18";
  if (/background check|drug (screen|test)/.test(k)) return "can_background_check";
  if (/\brelocat/.test(k)) return "willing_to_relocate";
  if (/\bveteran/.test(k) && !/\b(agency|organization|representative|program)\b/.test(k)) return "veteran_status";
  if (/\b(start date|when (can|could|would) you (start|begin|join)|earliest (start|date|available)|available to start|availability date|date available|notice period)\b/.test(k)) return "earliest_start";
  if (/^(country|country of residence|what country do you (live|reside) in|which country do you (live|reside) in|country you (live|reside) in)$/.test(k)) return "country";
  return null;
}

/**
 * asr/rec (production, 2 Dec 2026): the two U.S. work facts the person CONFIRMED in the review while the profile's own
 * column is empty. The column's default was withdrawn (migration 20261203120500 sets an unconfirmed "Yes" / "No" to
 * NULL), and a confirmation at the value that used to be on file writes the review's mark without the column: the
 * mark then says "confirmed: No" and the profile says nothing, so every reader (the applier's pickers, the pass) had
 * no fact and six Workday sponsorship lists were left "wanted null" in one round. The mark is the person's own act
 * and carries their value: { field: "Yes" | "No" } for each such fact, {} otherwise. Never where the column holds a
 * value (the column stands, and a mark that disagrees with it confirms nothing), never another value than Yes or No,
 * never one fact from the other. Pure.
 */
export function confirmedBlankFacts(p, marks = [], answers = []) {
  const out = {};
  for (const f of ["work_authorized", "needs_sponsorship"]) {
    if (!blank(p?.[f])) continue;
    const mark = (marks ?? []).find((m) => m?.item === `fact:${f}` && m?.state === "confirmed");
    const v = yesNoSaid(mark?.value);
    if (v) { out[f] = v; continue; }
    // No mark: the person's own answer to the fact's OWN question (FACT_ITEM, the wording the panel asks it in), where
    // every such answer of theirs says the same. Never another wording's answer, never one the rules gave.
    const own = (answers ?? []).filter((a) => a?.provenance === "person" && a?.confirmed !== false && ownItem(a, f)).map((a) => yesNoSaid(a?.answer)).filter(Boolean);
    if (own.length && new Set(own).size === 1) out[f] = own[0];
  }
  return out;
}

/** "Yes" / "No" as a person or the panel may have saved it (yes, Y, true; no, N, false), else null. */
export const yesNoSaid = (v) => { const t = String(v ?? "").trim(); return /^(y|yes|true)$/i.test(t) ? "Yes" : /^(n|no|false)$/i.test(t) ? "No" : null; };
const ownItem = (a, f) => { const k = questionKey(FACT_ITEM[f]); return String(a?.q_key ?? "") === k || questionKey(a?.question ?? "") === k; };

/**
 * Where each fact stands on the person's record, for the round's one line (asr/rec, owner 3 Dec 2026: a confirmed
 * sponsorship answer was "not held and not answered" in production, and nothing said which of these it was):
 *   column   the profile's own column holds a value        mark   the review holds it confirmed
 * { field: { state, held, answers } }: state one of
 *   "both"                              column and a confirmed mark at the same value
 *   "both, differing"                   column and a confirmed mark at another value (the column stands; the mark confirms nothing)
 *   "column only"                       a value the person entered (not the column's default), no mark
 *   "column only, at its default"       the default nobody confirmed: held
 *   "mark only"                         confirmed in the review, the column empty: read from the mark (confirmedBlankFacts)
 *   "mark only, not a yes or no"        a confirmed mark whose value is neither: read as nothing
 *   "mark only, not confirmed"          a mark in another state (skipped): nothing
 *   "answer only"                       no column, no mark; the person's own answer to the fact's own question
 *   "neither"                           nothing on file: the question is theirs
 *   "read failed"                       the review's record could not be read
 * `answers`: how many of the person's own answers ask this fact in any wording (factOfQuestion), and whether they
 * agree. Names and counts only: never a value. Pure.
 */
export function factStates(p, marks = [], answers = [], { marksFailed = false, now = new Date() } = {}) {
  const out = {};
  const mine = (answers ?? []).filter((a) => a?.provenance === "person");
  for (const f of Object.keys(FACT_DEFAULTS)) {
    const col = !blank(p?.[f]);
    const m = (marks ?? []).find((x) => x?.item === `fact:${f}`);
    const asked = mine.filter((a) => { try { return factOfQuestion(String(a?.question || a?.q_key || "")) === f; } catch { return false; } });
    const said = new Set(asked.map((a) => String(a?.answer ?? "").trim().toLowerCase()).filter(Boolean));
    const answersNote = { count: asked.length, agree: said.size <= 1 };
    let state;
    if (marksFailed) state = "read failed";
    else if (col && m?.state === "confirmed") state = String(m.value ?? "").trim() === String(p[f]).trim() ? "both" : "both, differing";
    else if (col) state = String(p[f]).trim() === FACT_DEFAULTS[f] && factClass(f, p, marks, now) === "unverified" ? "column only, at its default" : "column only";
    else if (m?.state === "confirmed") state = yesNoSaid(m.value) || !["work_authorized", "needs_sponsorship", "over_18", "can_background_check", "willing_to_relocate"].includes(f) ? "mark only" : "mark only, not a yes or no";
    else if (m) state = "mark only, not confirmed";
    else if (mine.some((a) => a?.confirmed !== false && ownItem(a, f) && yesNoSaid(a?.answer))) state = "answer only";
    else state = "neither";
    out[f] = { state, held: !marksFailed && factClass(f, p, marks, now) === "unverified", answers: answersNote };
  }
  return out;
}

/** The round's line for factStates: each fact, its state, whether it is held, and the person's own answers that ask it. */
export function factStatesLine(states) {
  const part = ([f, s]) => `${f} ${s.state}${s.held ? " (held)" : ""}${s.answers.count ? ` [own answers asking it: ${s.answers.count}, ${s.answers.agree ? "agreeing" : "differing"}]` : ""}`;
  return `facts on file, by where each stands (column, mark, both, neither): ${Object.entries(states).map(part).join("; ")}`;
}

/** The profile as the applier may answer from it: each held fact as though not on file (a veteran status, declined). */
export function asVerified(p, held) {
  const out = { ...(p ?? {}) };
  for (const f of held ?? []) out[f] = f === "veteran_status" ? VETERAN_DECLINE : null;
  return out;
}

// ---------------------------------------------------------------------------
// The statements, and the questions only the person answers
// ---------------------------------------------------------------------------

/**
 * Questions whose answer only the person gives, once per wording (and per
 * employer where the wording names one): relatives and household members
 * at an employer, a conflict of interest or a financial interest, an
 * earlier application or interview there. On a questionKey. As
 * src/lib/questionnaire.ts PERSON_TOPIC and the database's
 * question_person_topic.
 */
export const PERSON_TOPIC =
  /\b(relatives?|family members?|related to (anyone|an employee|any employee|someone|a current)|immediate family|household|conflicts? of interest|financial interest|previously applied|applied (to|with|at) this employer (before|previously)|previously interviewed|interviewed (with|at) this employer)\b/;

/** Words that make a question a follow-up to write in, not a yes or a no. */
const FOLLOW_UP = /\b(explain|describe|details?|reason|why|when|where|which|what|list|provide|if so|if yes|please (state|indicate|specify))\b/;
const YES_NO_START = /^(have|has|had|were|was|are|is|do|does|did|will|would) (you|there)\b/;

/**
 * The statements, each asked once as a yes or no in the adverse sense
 * ("have you ever been terminated..."), and the questions (as a questionKey
 * writes them, with the posting's employer read as "this employer") each
 * settles. resume_complete is asked the other way round: "Yes" is the
 * resume listing every employer, which settles "have you worked for this
 * employer" as "No" where the resume does not name the employer at all.
 */
export const STATEMENTS = {
  terminated: {
    label: "Have you ever been terminated, fired, dismissed, discharged or asked to resign from a job?",
    asks: (k) =>
      /^(have|has|had|were|was) you\b/.test(k) &&
      /\b(terminated|fired|dismissed|discharged|let go|asked to resign|forced to resign|resigned in lieu|involuntarily separated)\b/.test(k) &&
      !/\b(convict\w*|criminal|crime|military|armed forces|dishonorabl\w*|honorabl\w*)\b/.test(k),
  },
  restrictive_agreement: {
    label: "Are you bound by a non-compete, non-solicitation or any other agreement that could restrict your work for a new employer?",
    asks: (k) =>
      YES_NO_START.test(k) &&
      /\b(non ?competes?|noncompetes?|non ?solicitations?|nonsolicitations?|non ?solicit|restrictive covenants?|covenants? not to compete|entered into any agreements?|agreements? (that|which) (would|could|might|may) (restrict|prevent|prohibit|limit)|(restrict|prevent|prohibit|limit)s? you from (working|accepting|joining|performing)|post employment (restrictions?|obligations?|covenants?)|employment agreements? (and|or|and or) (post employment )?restrictions?)\b/.test(k),
  },
  debarment: {
    label: "Have you ever been debarred, excluded, suspended, sanctioned or disqualified by a government agency or a licensing board, or are you the subject of a pending inquiry or investigation?",
    asks: (k) =>
      YES_NO_START.test(k) &&
      /\b(debar\w*|excluded|exclusion lists?|sanction\w*|ofac|suspended|revoked|barred from|disqualified|investigat\w*|pending (inquiry|investigation|proceedings?)|licensing board|governmental entity)\b/.test(k) &&
      !/\b(school|student|academic|convict\w*|criminal|crime|driver|driving|drivers)\b/.test(k),
  },
  resume_complete: {
    label: "Does your resume list every employer you have ever worked for (as an employee, contractor, consultant, temporary or contingent worker, or intern), up to today, including the larger company any of them belonged to?",
    asks: (k) =>
      /^(have|did|are|were|do) you (ever |previously |currently |now |ever previously |also )*(been )?(worked|work|working|employed|been employed|interned|done contract work|provided (any )?contract work|worked as an? (contractor|consultant|intern|temporary worker|contingent worker))( (full time|part time|as an? (employee|contractor|intern|consultant)))? (for|at|by|with) this employer$/.test(k),
    inverse: true,
  },
};

/**
 * The statement a question is settled by, or null. On the question as
 * written (read with the posting's employer, `company`).
 */
export function statementFor(question, company = "") {
  const k = questionKey(question, company);
  if (!k || FOLLOW_UP.test(k)) return null;
  if (isCompound(question)) return null;
  for (const [id, s] of Object.entries(STATEMENTS)) if (s.asks(k)) return id;
  return null;
}

/** Whether a resume names an employer anywhere (its name as questionKey reads one: no "Inc.", no "The"). */
export function resumeNames(resume, company) {
  const firm = questionKey(company).replace(/\b(inc|llc|ltd|corp|corporation|company|co|group|holdings|the)\b/g, " ").replace(/\s+/g, " ").trim();
  if (firm.length < 3) return true; // nothing to look for: never read as absent
  return ` ${questionKey(resume)} `.includes(` ${firm} `);
}

/** The person's answer to each statement, from their review marks: { id: "Yes" | "No" }. */
export function statementsFrom(marks) {
  const out = {};
  for (const m of marks ?? []) {
    if (m?.state !== "confirmed" || !/^statement:/.test(String(m.item ?? ""))) continue;
    const id = String(m.item).slice("statement:".length);
    const v = String(m.value ?? "").trim();
    if (STATEMENTS[id] && /^(yes|no)$/i.test(v)) out[id] = /^y/i.test(v) ? "Yes" : "No";
  }
  return out;
}

/**
 * A question's answer from the statements the person confirmed
 * (`p.statements`), or null: the question then waits for the person.
 * `p.posting_company` and `p.resume_text` for resume_complete.
 */
export function statementAnswer(question, p) {
  const company = String(p?.posting_company ?? "");
  const id = statementFor(question, company);
  if (!id) return null;
  const said = p?.statements?.[id];
  if (!said) return null;
  if (STATEMENTS[id].inverse) {
    if (said !== "Yes" || !company) return null;
    // apx/ans (QA-D2): "No" only where the resume plausibly names no form of the employer: not its group's other
    // names (Giant Food for Ahold Delhaize), its initials (IBM), another spelling (Wal-Mart) or a short form; in doubt, the person's.
    return resumeNames(p?.resume_text, company) || mayName(p?.resume_text, company) ? null : "No";
  }
  return said === "No" ? "No" : null;
}

// ---------------------------------------------------------------------------
// A parked posting's note, with the held facts it waits on named as facts
// ---------------------------------------------------------------------------
const STOPS_AT = /(stopped before clicking|refused to move past this screen over|stopped on):\s*/i;

/**
 * A parked posting's note with each stopped item the applier left empty
 * because of a held fact written as that fact's own question (FACT_ITEM),
 * once. `factsOf(item)` gives the held facts an item waited on ([] for
 * none). Whatever else the note says is kept as it was.
 */
export function noteWithFacts(note, factsOf) {
  const text = String(note ?? "");
  const m = text.match(STOPS_AT);
  if (!m) return text;
  const head = text.slice(0, m.index + m[0].length);
  const rest = text.slice(m.index + m[0].length);
  const tail = rest.match(/\s*\[the same again after a retry[^\]]*\]\s*$/i)?.[0] ?? "";
  const body = tail ? rest.slice(0, rest.length - tail.length) : rest;
  const out = [];
  let changed = false;
  for (const raw of body.split(";")) {
    const item = raw.trim();
    if (!item) continue;
    const facts = (factsOf(item.replace(/ \[[^\][]*\]?$/, "")) ?? []).filter((f) => FACT_ITEM[f]);
    if (facts.length) {
      changed = true;
      for (const f of facts) if (!out.includes(FACT_ITEM[f])) out.push(FACT_ITEM[f]);
    } else out.push(item);
  }
  if (!changed) return text;
  return `${head}${out.join("; ")}${tail}`;
}
