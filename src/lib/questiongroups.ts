// ============================================================================
// questiongroups.ts: the questions a person is shown, once per underlying
// fact (Operation Assurance, agent REC3; owner's P0 of 3 Dec 2026, item 4).
//
// Input: the items the panel or the pass would show (a questionnaire group's
// wording, a pass item's label), each with the employer it was asked for and
// the postings it holds. Output: the same items put together where they ask
// the same fact of the same employer, in the same jurisdiction and scope,
// with one wording to show (the whole one where another occurrence has it),
// and the conditional ones whose condition is known not to apply set aside.
//
// What is one question (grouping key, never looser than this):
//   prior employment  the employer, whether the question reaches its group of
//                     companies, and which capacity / time it asks about
//                     (answerpath.ts priorEmployment; the engine's reader)
//   relatives         the employer (answerpath.ts asksRelatives)
//   a profile fact    the fact (profileFieldFor), only for the United States
//                     (any other country is its own question) and, for
//                     sponsorship, now versus now-or-in-the-future
//   age               the threshold and the direction (18+ and 21+ are two)
//   anything else     the normal form of the wording (questionKey) with the
//                     employer, after the form's machinery is taken off:
//                     machine names, numeric suffixes, a doubled label,
//                     "the field ... is required", a select's placeholder
// Two employers are never one group; a question with two conditions is never
// grouped as either condition; an unrecognised legal wording is grouped only
// with its own exact normal form.
//
// Cut-short labels ("Ha", "Have you ever been employed by Acme or any of
// its…") take the whole wording where exactly one other occurrence of the
// same employer begins with them (and, for a stem shorter than 30
// characters, only an occurrence on the same posting). Two candidates: left
// cut, never guessed.
//
// Conditional questions ("If yes, please give the dates", "If you answered
// No above, explain") are set aside where the answer to the question they
// depend on is known and does not meet the condition; where it is unknown
// they stay, after the question they depend on.
//
// Pure: no database, no engine call, nothing answered here. Hook-in for the
// panel and the pass: see docs/completion/asr-rec2.md ("questiongroups").
// ============================================================================

import { asksRelatives, priorEmployment } from "./answerpath.ts";
import { cleanLabel, machineToken } from "./formintel.ts";
import {
  ageThreshold,
  conditionsOf,
  firmOf,
  OTHER_COUNTRY,
  profileFieldFor,
  pureAge,
  questionKey,
  type Group,
  type Member,
  type Questionnaire,
} from "./questionnaire.ts";

export type QItem = {
  /** Caller's own id for the item (a questionnaire group key, a pass ask). */
  id: string;
  label: string;
  company?: string | null;
  jobIds?: string[];
  /** Where the store or the note says the label was cut short. */
  cut?: boolean;
  /** The item's place among the questions of its posting(s), for conditions: lower is asked first. */
  order?: number;
};

export type QGroup = {
  key: string;
  /** What the group is about: "prior", "relatives", "fact:<field>", "age", "wording". */
  fact: string;
  /** The employer the question is asked of (firmOf), or null where it names none. */
  employer: string | null;
  /** The wording to show: the longest whole one among the members. */
  label: string;
  members: QItem[];
  jobIds: string[];
  /** Ids of members whose cut-short label was completed from another occurrence. */
  recovered: string[];
};

export type QSkip = { item: QItem; why: string };

// --------------------------------------------------------------------------
// The form's machinery taken off a label.
// --------------------------------------------------------------------------
const FIELD_MESSAGE = /\s*\bthe field\b.*$/i;
const PLACEHOLDER = /\s*\*?\s*(?:select|choose|please select)\s*(?:\.{2,}|…|one)?\s*$/i;
// Only after the question's own end ("...? 2", "...? (2)") or joined by a machine's separator ("..._3", "...#2"):
// "Java 8" and "Java 11" stay two questions.
const NUMERIC_SUFFIX = /(?:(?<=[?:*])\s*[(#[]?\s*\d{1,3}\s*[)\]]?|[_#]\d{1,3})\s*$/;

/** A label as a person reads it: machine names, a numeric suffix, the field's validation message and a placeholder taken off; a label said twice said once. */
export function plainLabel(raw: unknown): string {
  // A machine's own suffix on an identifier ("years_of_experience_3") goes before the identifier is read as words
  // (an identifier only: one word, joined by "_" or "#"; "COVID-19" in a sentence stays).
  let t = cleanLabel(
    String(raw ?? "")
      .replace(/^(\S*[A-Za-z])[_#]\d{1,3}\s*$/, "$1")
      .replace(/\s+/g, " ")
      .trim(),
  );
  t = t
    .split(" ")
    .filter((w, i) => i === 0 || !machineToken(w))
    .join(" ");
  // "Question? ... The field Question? is required": the message is the form's, never a second question.
  const q = t.indexOf("?");
  if (q >= 0) {
    const after = t.slice(q + 1);
    if (FIELD_MESSAGE.test(after)) t = `${t.slice(0, q + 1)}${after.replace(FIELD_MESSAGE, "")}`;
  }
  t = t.replace(PLACEHOLDER, "").trim();
  // A numeric suffix a form adds to tell two boxes apart ("Are you 18 or older? 2", "years_of_experience_3"),
  // never a number the question asks about ("at least 18", "in the last 12 months").
  const bare = t.replace(NUMERIC_SUFFIX, "");
  if (
    bare !== t &&
    !/\b(?:least|over|under|last|past|than|of|within|age|aged|minimum)\s*$/i.test(bare)
  )
    t = bare.trim();
  // The same question twice in one label: once.
  const halves = t.split(/(?<=\?)\s+/);
  // The copy may leave out a word the first said (an accessible name drops emphasised words, and a word already
  // read is not read again): every word of the copy among the first's, in order, three at least and a third of it,
  // never a "not" left out (labelagain.mjs onceAsked, the engine's rule).
  if (halves.length === 2 && sameAgain(halves[0] ?? "", halves[1] ?? "")) t = halves[0] ?? t;
  return t.replace(/\s+/g, " ").trim();
}

const NEGATION = new Set(["not", "no", "never", "non", "without", "unless", "except"]);
/** Whether `copy` says `first` again: its words among the first's, in order, leaving out no negation. */
function sameAgain(first: string, copy: string): boolean {
  const f = questionKey(first).split(" ").filter(Boolean);
  const c = questionKey(copy).split(" ").filter(Boolean);
  if (c.length < 3 || c.length * 3 < f.length) return false;
  let j = 0;
  for (const w of c) {
    while (j < f.length && f[j] !== w) {
      if (NEGATION.has(f[j] ?? "")) return false;
      j++;
    }
    if (j >= f.length) return false;
    j++;
  }
  return f.slice(j).every((w) => !NEGATION.has(w));
}

/** Whether a label is cut short by the store: the caller's mark, an ellipsis, or a stem with no question mark that another occurrence continues. */
const ELLIPSIS = /(?:\.\.\.|…|\[…\])\s*$/;

// --------------------------------------------------------------------------
// What a question is about.
// --------------------------------------------------------------------------
type Fact = { fact: string; employer: string | null; key: string };

const YES_NO =
  /^(are|is|do|does|did|will|would|can|could|have|has|were|was|in the future will) you\b/;

const EMPLOYER_RELATIVE =
  /\b(here|(?:with|for|by|join|at|to) us|our|we|ours|this (?:role|position|job|location|team|store|site)|rehire|rehired|former employee|previously (?:worked|employed|applied|interviewed)|relatives?|family members?|household|conflicts? of interest|applied|interviewed|referred|referral)\b/;

/** The grouping key of one label for one employer. Pure. */
export function factOf(label: string, company: string | null = ""): Fact {
  const co = String(company ?? "");
  const firm = firmOf(co) || null;
  const k = questionKey(label, co);
  // Asked of this employer, by name or by "here", "us", "our", or about working, applying or relatives there:
  // never one question with another employer's.
  const names = /\bthis employer\b/.test(k) || EMPLOYER_RELATIVE.test(k);
  const employer = names ? firm : null;
  const own = (fact: string, rest: string): Fact => ({
    fact,
    employer,
    key: `${fact}|${employer ?? "-"}|${rest}`,
  });
  // A fact about the person alone (an age, United States authorization, sponsorship, citizenship): the same whoever asks.
  const person = (fact: string, rest: string): Fact => ({
    fact,
    employer: null,
    key: `${fact}|-|${rest}`,
  });
  // Prior employment, by the engine's own strict reader (the employer, its group, the capacity or time asked).
  const prior = co ? priorEmployment(label, co) : null;
  if (prior) {
    const others = prior.names
      .slice(1)
      .map((n) => firmOf(n))
      .sort()
      .join("+");
    return {
      fact: "prior",
      employer: firm,
      key: `prior|${firm ?? "-"}|${prior.group ? "group" : "own"}|${prior.variant}|${others}`,
    };
  }
  if (co && asksRelatives(label, co))
    return { fact: "relatives", employer: firm, key: `relatives|${firm ?? "-"}` };
  // Two conditions in one: a question of its own, whatever fact either names.
  if (conditionsOf(k)) return own("wording", k);
  const age = ageThreshold(k);
  if (age)
    return pureAge(k)
      ? person("age", `${age.n}|${age.under ? "under" : "over"}`)
      : own("wording", k);
  const field = profileFieldFor(k);
  // Only a yes or no asked the same way round ("will you require sponsorship" and "can you work without
  // sponsorship" take opposite answers), and never citizenship (a yes or no, a country, or a list of statuses).
  if (field && !OTHER_COUNTRY.test(k) && YES_NO.test(k)) {
    const way = /\b(without|not|no longer|never|unable)\b/.test(k) ? "negated" : "plain";
    if (field === "needs_sponsorship")
      return person(
        "fact:needs_sponsorship",
        `${/\bfuture\b/.test(k) ? "now-or-future" : "now"}|${way}`,
      );
    if (field === "work_authorized" || field === "over_18")
      return person(`fact:${field}`, `us|${way}`);
  }
  return own("wording", k);
}

// --------------------------------------------------------------------------
// Cut-short labels completed from another occurrence.
// --------------------------------------------------------------------------
const wordsOf = (t: string) => questionKey(t).split(" ").filter(Boolean);

/** Whether `stem` (words, the last perhaps broken) begins `whole`. */
function begins(stem: string[], whole: string[]): boolean {
  if (!stem.length || stem.length > whole.length) return false;
  for (let i = 0; i < stem.length; i++) {
    const s = stem[i] ?? "";
    const w = whole[i] ?? "";
    if (s === w) continue;
    if (i === stem.length - 1 && w.startsWith(s)) continue;
    return false;
  }
  return stem.length < whole.length || (stem.at(-1) ?? "") !== (whole.at(-1) ?? "");
}

/** The whole wording a cut-short label stands for, where exactly one other occurrence gives it; null otherwise. Pure. */
export function wholeWording(item: QItem, all: QItem[]): string | null {
  const mine = plainLabel(item.label).replace(ELLIPSIS, "").trim();
  const stem = wordsOf(mine);
  if (!stem.length) return null;
  const firm = firmOf(item.company ?? "");
  const jobs = new Set(item.jobIds ?? []);
  const short = mine.length < 30;
  const found = new Map<string, string>();
  for (const o of all) {
    if (o === item || o.id === item.id) continue;
    if (firmOf(o.company ?? "") !== firm) continue;
    if (short && !(o.jobIds ?? []).some((j) => jobs.has(j))) continue;
    const theirs = plainLabel(o.label);
    if (ELLIPSIS.test(theirs) || (o.cut && !/\?\s*$/.test(theirs))) continue;
    if (begins(stem, wordsOf(theirs))) found.set(questionKey(theirs, o.company ?? ""), theirs);
  }
  return found.size === 1 ? ([...found.values()][0] ?? null) : null;
}

// --------------------------------------------------------------------------
// Conditional questions.
// --------------------------------------------------------------------------
export type Condition = { when: "yes" | "no" | "other" };

/** The answer a conditional question waits for ("If yes, ...", "If you answered no above, ..."); null for a question that stands alone. Pure. */
export function conditionOf(label: string): Condition | null {
  const k = questionKey(label);
  const m = k.match(
    /^if (?:you (?:answered|selected|chose|checked|said|responded) |the answer (?:above |to the (?:previous|above) question )?is |your answer (?:above )?is )?(yes|no|so|not|other)\b/,
  );
  if (!m) return null;
  const w = m[1];
  return { when: w === "yes" || w === "so" ? "yes" : w === "no" || w === "not" ? "no" : "other" };
}

/** Whether a known answer meets a condition; null where the answer says neither. */
function meets(c: Condition, answer: string): boolean | null {
  const a = questionKey(answer);
  if (c.when === "other") return /^other\b/.test(a) ? true : a ? false : null;
  if (/^(yes|y|true)\b/.test(a)) return c.when === "yes";
  if (/^(no|n|false|none)\b/.test(a)) return c.when === "no";
  return null;
}

// --------------------------------------------------------------------------
// The grouping.
// --------------------------------------------------------------------------

/**
 * The items put together by fact, employer, jurisdiction and scope. `known`:
 * answers already settled (by item id), used only to set aside a conditional
 * question whose condition is not met; nothing else is decided from it. Pure.
 */
export function groupQuestions(
  items: QItem[],
  known: Record<string, string> = {},
): { groups: QGroup[]; skipped: QSkip[] } {
  const skipped: QSkip[] = [];
  const kept: Array<{ item: QItem; label: string; recovered: boolean }> = [];
  for (const item of items) {
    // A conditional question: its parent is the nearest earlier item sharing a posting.
    const cond = conditionOf(plainLabel(item.label));
    if (cond) {
      const jobs = new Set(item.jobIds ?? []);
      const parent = items
        .filter(
          (o) =>
            o !== item &&
            (o.order ?? 0) < (item.order ?? 0) &&
            (o.jobIds ?? []).some((j) => jobs.has(j)) &&
            !conditionOf(plainLabel(o.label)),
        )
        .sort((a, b) => (b.order ?? 0) - (a.order ?? 0))[0];
      const answer = parent ? known[parent.id] : undefined;
      if (parent && answer !== undefined && meets(cond, answer) === false) {
        skipped.push({ item, why: `its condition (${cond.when}) is not met by the answer above` });
        continue;
      }
    }
    const plain = plainLabel(item.label);
    const cutNow = Boolean(item.cut) || ELLIPSIS.test(plain) || !/[?.:]\s*$/.test(plain);
    const whole = cutNow ? wholeWording(item, items) : null;
    kept.push({
      item,
      label: whole ?? plain.replace(ELLIPSIS, "").trim(),
      recovered: Boolean(whole),
    });
  }
  const byKey = new Map<string, QGroup>();
  for (const { item, label, recovered } of kept) {
    const f = factOf(label, item.company ?? "");
    let g = byKey.get(f.key);
    if (!g) {
      g = {
        key: f.key,
        fact: f.fact,
        employer: f.employer,
        label,
        members: [],
        jobIds: [],
        recovered: [],
      };
      byKey.set(f.key, g);
    }
    g.members.push(item);
    for (const j of item.jobIds ?? []) if (!g.jobIds.includes(j)) g.jobIds.push(j);
    if (recovered) g.recovered.push(item.id);
    // The wording shown: a whole one over a cut one, then the longest.
    const better = (a: string, b: string) =>
      (/\?\s*$/.test(a) ? 1 : 0) - (/\?\s*$/.test(b) ? 1 : 0) || a.length - b.length;
    if (better(label, g.label) > 0) g.label = label;
  }
  const groups = [...byKey.values()].sort(
    (a, b) => b.jobIds.length - a.jobIds.length || a.key.localeCompare(b.key),
  );
  return { groups, skipped };
}

// --------------------------------------------------------------------------
// The panel's questionnaire, put together (the hook-in; REC3, 3 Dec 2026).
// --------------------------------------------------------------------------

/** Whether a questionnaire group may be put together with another: an answer saved per wording, nothing settled on file. */
const mergeable = (g: Group) =>
  g.saveTo === "answer" && !g.statement && !g.profileField && !g.onFile && !g.settledBy;

/**
 * The questionnaire with groups that ask one fact of one employer in one jurisdiction and scope put together
 * (factOf), and a cut-short group joined to the one whole wording it begins (wholeWording). Only groups saved as
 * answers per wording are touched (a statement, a profile fact, an age, a question on file are already one each), and
 * only groups of the same kind of answer. The group that stays keeps its own key (the one holding most postings);
 * the others' keys are listed in `absorbed`, and every posting's blocking keys are read through them. Saving the
 * group saves each member's own wording, as before. Every group nothing joins is returned exactly as built. Pure.
 */
export function groupQuestionnaire(q: Questionnaire): Questionnaire {
  const eligible = q.groups.filter(mergeable);
  if (eligible.length < 2) return q;
  const itemOf = (g: Group): QItem => ({
    id: g.key,
    label: g.members[0]?.question ?? g.question,
    company: g.members[0]?.company ?? "",
    jobIds: g.jobIds,
    cut: g.cut,
  });
  const items = eligible.map(itemOf);
  const bucket = new Map<string, Group[]>();
  for (const [i, g] of eligible.entries()) {
    const it = items[i];
    if (!it) continue;
    let label = plainLabel(it.label);
    if (g.cut) {
      const whole = wholeWording(it, items);
      if (!whole) continue;
      label = whole;
    } else {
      // Every member must say the same fact (a group is one normal form already; this only guards it).
      const k0 = factOf(label, it.company ?? "").key;
      if (g.members.some((m) => factOf(plainLabel(m.question), m.company ?? "").key !== k0))
        continue;
    }
    const k = `${g.kind}|${factOf(label, it.company ?? "").key}`;
    const list = bucket.get(k);
    if (list) list.push(g);
    else bucket.set(k, [g]);
  }
  const into = new Map<string, Group>(); // absorbed key -> the group it joins
  const merged = new Map<string, Group>(); // the staying key -> the merged group
  for (const list of bucket.values()) {
    if (list.length < 2) continue;
    const stay = [...list].sort((a, b) => b.blocks - a.blocks)[0];
    if (!stay) continue;
    const jobs = new Set<string>();
    const members: Member[] = [];
    const seen = new Set<string>();
    for (const g of list)
      for (const m of g.members) {
        const id = `${m.question}\u0000${m.company ?? ""}`;
        if (seen.has(id)) continue;
        seen.add(id);
        members.push(m);
      }
    for (const g of list) for (const j of g.jobIds) jobs.add(j);
    const whole = list.find((g) => !g.cut);
    const m: Group = {
      ...stay,
      question: stay.cut && whole ? whole.question : stay.question,
      blocks: jobs.size,
      options: list.reduce<string[]>((b, g) => (g.options.length > b.length ? g.options : b), []),
      sensitive: list.some((g) => g.sensitive),
      cut: list.every((g) => g.cut),
      wordings: members.length,
      members,
      jobIds: [...jobs],
      absorbed: list.filter((g) => g !== stay).map((g) => g.key),
    };
    merged.set(stay.key, m);
    for (const g of list) if (g !== stay) into.set(g.key, m);
  }
  if (!into.size) return q;
  // Each posting's blocking keys read through the joins; frees counted again where a posting's keys changed.
  const touched = new Set<string>();
  const blocking = q.blocking.map((b) => {
    if (!b.keys.some((k) => into.has(k))) return b;
    touched.add(b.jobId);
    return { ...b, keys: [...new Set(b.keys.map((k) => into.get(k)?.key ?? k))] };
  });
  const keysOf = new Map(blocking.map((b) => [b.jobId, b.keys]));
  const groups: Group[] = [];
  for (const g of q.groups) {
    if (into.has(g.key)) continue;
    const out = merged.get(g.key) ?? g;
    if (merged.has(g.key) || out.jobIds.some((j) => touched.has(j)))
      groups.push({
        ...out,
        frees: out.jobIds.filter((j) => (keysOf.get(j) ?? []).every((k) => k === out.key)).length,
      });
    else groups.push(g);
  }
  groups.sort(
    (a, b) => b.blocks - a.blocks || b.frees - a.frees || a.question.localeCompare(b.question),
  );
  return { ...q, groups, blocking };
}
