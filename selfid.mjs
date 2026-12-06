/**
 * The person's own standing choice for voluntary self-identification:
 * gender, race or ethnicity, veteran status, disability, sexual
 * orientation.
 *
 * Until now a form's way of declining was chosen for everybody who had
 * said nothing ("Decline to self-identify", "I do not want to answer"), as
 * though declining were their choice (docs/DEFAULTS.md). It is theirs to
 * make. Once, per category, in the onboarding review, the person chooses
 * one of three things, and may skip the question altogether:
 *
 *   own      a self-identification they give, used where a form offers it;
 *   decline  "decline to answer for me, every time": the form's own way of
 *            declining is chosen, as their standing choice;
 *   ask      "ask me each time": an application that asks waits for them.
 *
 * With no choice made nothing is said for them: a question that may be
 * left empty is left empty, and a form that will not go without a
 * selection waits for their choice (the review's item for that category),
 * never for a guess and never for a decline nobody chose. Nothing is ever
 * inferred from a name, a resume or anything else.
 *
 * Where it is kept: the review's own record (review_marks, item
 * "selfid:<category>", value "decline", "ask" or "own:<their words>"), and
 * for the four categories the profile has a column for, that column where
 * the person set it themselves (a value other than the column's default,
 * or the default confirmed in the review: factgate.mjs factClass). A
 * column still at its default that nobody confirmed is no choice.
 *
 * Pure: nothing printed, nothing read or written. src/lib/selfid.ts is the
 * panel's copy, held to loadtest/selfid-keys.json with this one.
 */
import { questionKey } from "./normalize.mjs";

export const SELFID_CATEGORIES = ["gender", "race", "veteran", "disability", "orientation"];

/** What the review offers besides the person's own words, and what each is saved as. */
export const SELFID_DECLINE = "Decline to answer for me, every time";
export const SELFID_ASK = "Ask me each time";

/**
 * Each category: its name, the profile column that holds a
 * self-identification (null for none), that column's default
 * (supabase/baseline/schema.json), the words a declined answer is held in,
 * and the self-identifications the review offers (the Settings page's).
 */
export const SELFID = {
  gender: {
    label: "Gender", field: "gender", default: "Decline to self-identify", declined: "Decline to self-identify",
    choices: ["Male", "Female", "Non-binary"],
  },
  race: {
    label: "Race / ethnicity", field: "race_ethnicity", default: "Decline to self-identify", declined: "Decline to self-identify",
    choices: ["American Indian or Alaska Native", "Asian", "Black or African American", "Hispanic or Latino", "Native Hawaiian or Other Pacific Islander", "White", "Two or More Races"],
  },
  veteran: {
    label: "Veteran status", field: "veteran_status", default: "I am not a protected veteran", declined: "I do not wish to answer",
    choices: ["I am not a protected veteran", "I am a protected veteran"],
  },
  disability: {
    label: "Disability status", field: "disability_status", default: "I do not wish to answer", declined: "I do not want to answer",
    choices: ["No, I do not have a disability and have not had one in the past", "Yes, I have a disability, or have had one in the past"],
  },
  orientation: {
    label: "Sexual orientation", field: null, default: null, declined: "Decline to self-identify",
    choices: ["Heterosexual or straight", "Gay or lesbian", "Bisexual"],
  },
};

/** The review's item for a category, as a parked posting's note names it (read as that item by the panel). */
export const SELFID_ITEM = {
  gender: "About you: your standing choice for voluntary gender questions",
  race: "About you: your standing choice for voluntary race and ethnicity questions",
  veteran: "About you: your standing choice for voluntary veteran questions",
  disability: "About you: your standing choice for voluntary disability questions",
  orientation: "About you: your standing choice for voluntary sexual orientation questions",
};
const ITEM_CATEGORY = Object.fromEntries(Object.entries(SELFID_ITEM).map(([c, q]) => [questionKey(q), c]));
/** The category a note's item is the review's item for, or null. */
export const selfIdItemCategory = (item) => ITEM_CATEGORY[questionKey(item)] ?? null;

const DECLINES = /prefer not|decline|declined|don'?t wish|do not wish|dont wish|choose not|not to (answer|say|disclose|self[- ]?identify|identify|specify)|rather not|wish not to|not (to )?disclose|(do not|don'?t|dont) want to answer|not specified|undisclosed|no answer/i;
/** Whether words are a way of declining to say. */
export const declines = (v) => DECLINES.test(String(v ?? ""));

/**
 * Which self-identification a question asks for, or null. On the question
 * as written. "Veteran employment agency" asks which agency sent a
 * veteran, and "disability accommodation" what help is needed: neither is
 * a self-identification.
 */
export function selfIdCategory(question) {
  const t = String(question ?? "").toLowerCase().replace(/\s+/g, " ");
  if (!t.trim()) return null;
  if (/veteran[^?]{0,40}\b(agency|organi[sz]ation|representative|program)\b/.test(t)) return null;
  if (/\b(accommodat\w*|adjustments?)\b/.test(t) && !/\b(self[- ]?identif|voluntary|check one|please (check|select) one)\b/.test(t)) return null;
  if (/sexual ?orientation|\blgbt\w*|\btransgender\b|\bidentify as (gay|lesbian|bisexual|queer)/.test(t)) return "orientation";
  if (/\bgender\b|\bpronouns?\b|\bsex\b(?!ual)/.test(t)) return "gender";
  if (/\bveterans?\b|\bmilitary (status|service)\b|\barmed forces\b/.test(t)) return "veteran";
  if (/\bdisabilit\w*|\bdisabled\b/.test(t)) return "disability";
  if (/\brace\b|\bracial\b|\bethnic\w*|\bhispanic\b|\blatin[oax]\b|\blatinx\b|person of colou?r/.test(t)) return "race";
  return null;
}

const blank = (v) => v === null || v === undefined || String(v).trim() === "";

/**
 * The person's standing choice per category:
 *   { gender: { choice, value }, race: ..., ... }
 * with choice "own" (value: their words), "decline", "ask" or null (none
 * made). `profile` is the row as it is on file (not the one held facts
 * are blanked in); `marks` the review's record.
 */
export function selfIdPrefs(profile = {}, marks = [], answers = []) {
  const out = {};
  // cert/qz3 (owner, 3 Dec 2026): a self-identification the person stated once, in their own answer to any wording of
  // it (provenance "person", confirmed), stands for every wording of that category, where every such answer of theirs
  // agrees; their review choice and the profile's own column come first. Never a guess: only what they said.
  const stated = {};
  for (const a of answers ?? []) {
    if (a?.confirmed !== true || a?.provenance !== "person") continue;
    const v = String(a?.answer ?? "").trim();
    let cat = null;
    try { cat = selfIdCategory(String(a?.question ?? a?.q_key ?? "")); } catch { cat = null; }
    if (!cat || !v) continue;
    (stated[cat] ??= new Set()).add(declines(v) ? "\u0000decline" : v);
  }
  const p = profile ?? {};
  for (const cat of SELFID_CATEGORIES) {
    const spec = SELFID[cat];
    const mark = (marks ?? []).find((m) => m?.item === `selfid:${cat}` && m?.state === "confirmed");
    const said = String(mark?.value ?? "").trim();
    if (said === "ask") { out[cat] = { choice: "ask", value: null }; continue; }
    if (said === "decline") { out[cat] = { choice: "decline", value: spec.declined }; continue; }
    if (/^own:/.test(said) && said.slice(4).trim()) { out[cat] = { choice: "own", value: said.slice(4).trim() }; continue; }
    // The profile's own column, where the person put it there themselves.
    const v = spec.field ? String(p[spec.field] ?? "").trim() : "";
    if (v) {
      const confirmed = (marks ?? []).some((m) => m?.item === `fact:${spec.field}` && m?.state === "confirmed" && String(m.value ?? "").trim() === v);
      if (v !== spec.default || confirmed) {
        out[cat] = declines(v) ? { choice: "decline", value: v } : { choice: "own", value: v };
        continue;
      }
    }
    const said1 = stated[cat] && stated[cat].size === 1 ? [...stated[cat]][0] : null;
    if (said1) { out[cat] = said1 === "\u0000decline" ? { choice: "decline", value: spec.declined } : { choice: "own", value: said1 }; continue; }
    out[cat] = { choice: null, value: null };
  }
  // Hispanic or Latino, asked apart on most forms: the person's own answer
  // on the profile (a column with no default) goes with their race choice.
  out.hispanic = blank(p.hispanic_latino) ? null : String(p.hispanic_latino).trim();
  // Owner, 6 Dec 2026: the member's own pick for a form that requires a gender and gives no way to decline
  // (standing.mjs gender_if_required), kept beside a decline or no choice; never where they gave their own.
  const forced = p?.standing_answers?.gender_if_required;
  const fv = String((forced && typeof forced === "object" ? forced.value : "") ?? "").trim();
  const fit = SELFID.gender.choices.find((c) => c.toLowerCase() === fv.toLowerCase());
  if (fit && out.gender && out.gender.choice !== "own" && out.gender.choice !== "ask" && forced?.at) out.gender = { ...out.gender, ifRequired: fit };
  return out;
}

/**
 * The profile as the applier may answer self-identification from it: each
 * category's column holding the person's own words, the words of their
 * standing decline, or nothing (no choice made, or "ask me each time").
 * The column's default is never left standing as though they chose it.
 */
export function maskSelfId(profile = {}, prefs = {}) {
  const out = { ...(profile ?? {}) };
  for (const cat of SELFID_CATEGORIES) {
    const spec = SELFID[cat];
    if (!spec.field) continue;
    const pref = prefs?.[cat];
    out[spec.field] = pref?.choice === "own" || pref?.choice === "decline" ? pref.value : null;
  }
  // "Ask me each time" for race is for Hispanic or Latino too (a column
  // with no default: an answer there is the person's own otherwise).
  if (prefs?.race?.choice === "ask") out.hispanic_latino = null;
  return out;
}

const flat = (v) => String(v ?? "").toLowerCase().replace(/['’]/g, "").replace(/[^a-z0-9]+/g, " ").trim();
const SAME = [
  [/^(man|male|m)$/, /^(man|male|cisgender man|cis man|m)$/],
  [/^(woman|female|f)$/, /^(woman|female|cisgender woman|cis woman|f)$/],
  [/^(non binary|nonbinary)$/, /^(non binary|nonbinary|non binary third gender|nonbinary third gender)$/],
  [/^(heterosexual or straight|heterosexual|straight)$/, /^(heterosexual|straight|heterosexual or straight|straight or heterosexual|straight heterosexual|heterosexual straight)$/],
  [/^(gay or lesbian|gay|lesbian)$/, /^(gay or lesbian|lesbian or gay|gay lesbian|lesbian gay|homosexual)$/],
];

/**
 * The one line of a form's list that is the person's own
 * self-identification, or null: the same words; a known other spelling of
 * them ("Man" for "Male"); for a veteran or a disability answer, the one
 * line that says the same yes or no and declines nothing; else the one
 * line that begins with their words ("White (Not Hispanic or Latino)").
 * Never the nearest line, never a line that says "not" where they did not.
 */
export function ownLine(category, value, options) {
  const lines = (options ?? []).map((o) => String(o ?? "").trim()).filter(Boolean);
  const mine = flat(value);
  if (!mine || !lines.length || declines(value)) return null;
  const same = lines.filter((o) => flat(o) === mine);
  if (same.length) return same[0];
  for (const [a, b] of SAME) {
    if (!a.test(mine)) continue;
    const hits = lines.filter((o) => b.test(flat(o)));
    if (hits.length === 1) return hits[0];
  }
  const real = lines.filter((o) => !declines(o));
  if (category === "veteran" || category === "disability") {
    const neg = (t) => /\b(not|no|never|non)\b/.test(flat(t).replace(/\bnot (wish|want|to)\b/g, " "));
    const about = category === "veteran" ? /\bveteran|\bserved\b|\bmilitary\b/ : /\bdisab/;
    const side = real.filter((o) => (about.test(flat(o)) || /^(yes|no)\b/.test(flat(o))) && neg(o) === neg(value));
    // "I am a veteran, but not a protected one" says neither of the two plainly.
    const plain = side.filter((o) => !/\bbut\b/.test(flat(o)));
    return plain.length === 1 ? plain[0] : null;
  }
  const starts = real.filter((o) => flat(o).startsWith(`${mine} `) && !/^(not|non)\b/.test(flat(o)));
  return starts.length === 1 ? starts[0] : null;
}

/** The question put to the person about one application, where they chose to be asked each time (or their choice is not on this form's list). */
export function selfIdPostingQuestion(category, posting = {}) {
  const spec = SELFID[category];
  if (!spec) return null;
  const company = String(posting.company ?? "").replace(/[;[\]"?]/g, " ").replace(/\s+/g, " ").trim().slice(0, 60) || "this employer";
  const ref = String(posting.id ?? "").replace(/[^a-z0-9]/gi, "").slice(0, 6);
  return `Your ${spec.label.toLowerCase()} answer for your application to ${company}${ref ? ` (posting ${ref})` : ""}`;
}

/**
 * What to say to a self-identification question, from the person's
 * standing choice:
 *   { category, say, value, pick, ask, perPosting, rule }
 *   say "own"      value is their self-identification (pick: its line of
 *                  the list, where one line is it);
 *       "decline"  value is the declined answer (pick: the list's own way
 *                  of declining, where it has one);
 *       "wait"     nothing is said: the question is left empty, and a form
 *                  that will not go without it waits on `ask` (the
 *                  review's item for the category, or, perPosting, this
 *                  application's own question).
 * `own`: the person's answer about this very application, where they gave
 * one (selfIdPostingQuestion).
 */
export function selfIdSay(question, options = [], { prefs = {}, posting = null, own = null } = {}) {
  const category = selfIdCategory(question);
  if (!category) return null;
  const lines = (options ?? []).map((o) => String(o?.text ?? o ?? "").trim()).filter(Boolean);
  const perPosting = { question: selfIdPostingQuestion(category, posting ?? {}), kind: lines.length >= 2 ? "choice" : "text", options: lines, perPosting: true };
  // Their answer about this application stands first.
  if (!blank(own)) {
    if (declines(own)) {
      const pick = lines.find((o) => declines(o)) ?? null;
      return { category, say: lines.length && !pick ? "wait" : "decline", value: String(own).trim(), pick, ask: lines.length && !pick ? perPosting : null, perPosting: true, rule: "the person's own answer for this application" };
    }
    const pick = lines.length ? lines.find((o) => flat(o) === flat(own)) ?? ownLine(category, own, lines) : null;
    return { category, say: "own", value: String(own).trim(), pick, ask: null, perPosting: true, rule: "the person's own answer for this application" };
  }
  const pref = prefs?.[category] ?? { choice: null, value: null };
  // Hispanic or Latino on its own: their own answer to that, where they gave one and did not ask to be asked.
  const hispanicOnly = category === "race" && /\b(hispanic|latin[oax]|latinx)\b/i.test(String(question)) && !/\b(race|racial)\b/i.test(String(question));
  if (hispanicOnly && prefs?.hispanic && pref.choice !== "ask" && pref.choice !== "decline") {
    if (declines(prefs.hispanic)) {
      const pick = lines.find((o) => declines(o)) ?? null;
      return { category, say: lines.length && !pick ? "wait" : "decline", value: prefs.hispanic, pick, ask: lines.length && !pick ? perPosting : null, perPosting: false, rule: "the person's own answer on file" };
    }
    return { category, say: "own", value: prefs.hispanic, pick: null, ask: null, perPosting: false, rule: "the person's own answer on file" };
  }
  // A question their own self-identification does not answer: pronouns are
  // not a gender, being transgender is not an orientation, and a race other
  // than Hispanic or Latino is not a yes or a no to that. Never worked out
  // from it: this application's own question (a standing decline, or a wish
  // to be asked each time, still speaks for it below).
  const beside = /\bpronouns?\b/i.test(String(question)) || (/\btransgender\b/i.test(String(question)) && !/sexual ?orientation/i.test(String(question))) || (hispanicOnly && !/\b(hispanic|latin)/i.test(String(pref.value ?? "")));
  if (pref.choice === "own" && beside) return { category, say: "wait", value: null, pick: null, ask: perPosting, perPosting: true, rule: "their own self-identification does not answer this question" };
  if (pref.choice === "own" && hispanicOnly) {
    // "Hispanic or Latino" is what they gave: a yes where that is asked as a yes or a no, else the line that is it.
    const pick = lines.length ? ownLine(category, pref.value, lines) ?? lines.find((o) => /^(yes|y)\b/i.test(o.trim()) && !/\bnot\b/i.test(o)) ?? null : null;
    return { category, say: "own", value: lines.length ? pick ?? pref.value : "Yes", pick, ask: null, perPosting: false, rule: "the self-identification the person gave" };
  }
  if (pref.choice === "own") {
    const pick = lines.length ? ownLine(category, pref.value, lines) : null;
    return { category, say: "own", value: pref.value, pick, ask: null, perPosting: false, rule: "the self-identification the person gave" };
  }
  // A list that requires an answer and gives no way to decline: the member's own pick for such forms, where they gave one.
  const forcedPick = (l) => (pref.ifRequired && l.length && !l.some((o) => declines(o)) ? ownLine(category, pref.ifRequired, l) : null);
  if (pref.choice === "decline") {
    const pick = lines.find((o) => declines(o)) ?? null;
    const forced = pick ? null : forcedPick(lines);
    if (forced) return { category, say: "own", value: pref.ifRequired, pick: forced, ask: null, perPosting: false, rule: "the person's own pick for a form that gives no way to decline" };
    if (lines.length && !pick) return { category, say: "wait", value: null, pick: null, ask: perPosting, perPosting: true, rule: "the person's standing choice is to decline, and this list has no way to" };
    return { category, say: "decline", value: pref.value ?? SELFID[category].declined, pick, ask: null, perPosting: false, rule: "the person's standing choice: decline to answer" };
  }
  if (pref.choice === "ask") return { category, say: "wait", value: null, pick: null, ask: perPosting, perPosting: true, always: true, rule: "the person asked to be asked each time" };
  {
    const forced = forcedPick(lines);
    if (forced) return { category, say: "own", value: pref.ifRequired, pick: forced, ask: null, perPosting: false, rule: "the person's own pick for a form that gives no way to decline" };
  }
  return { category, say: "wait", value: null, pick: null, ask: { question: SELFID_ITEM[category], kind: "choice", options: [SELFID_DECLINE, SELFID_ASK, ...SELFID[category].choices], category }, perPosting: false, rule: "no standing choice made: nothing is said for the person" };
}

/**
 * What the review saves for a choice made there: { mark, profile } where
 * mark is the value of the review's record ("decline", "ask",
 * "own:<words>") and profile the column to write with it (null for none).
 * Null where the answer is none of the category's choices.
 */
export function selfIdSave(category, answer) {
  const spec = SELFID[category];
  const v = String(answer ?? "").trim();
  if (!spec || !v) return null;
  if (v === SELFID_ASK) return { mark: "ask", profile: null };
  if (v === SELFID_DECLINE) return { mark: "decline", profile: spec.field ? { [spec.field]: spec.declined } : null };
  const hit = spec.choices.find((c) => c.toLowerCase() === v.toLowerCase());
  if (!hit) return null;
  return { mark: `own:${hit}`, profile: spec.field ? { [spec.field]: hit } : null };
}
