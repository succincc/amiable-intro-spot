// ============================================================================
// review.server.ts: the onboarding review (review.ts) read from, and saved
// to, one person's own rows, with their own session: row-level security
// keeps every read and write to that person (own_rows). Shared by
// review.functions.ts and questionnaire.functions.ts.
//
// Saving says who said it: answers.provenance "person" and, for a profile
// fact, a review_marks row with the value confirmed (migration
// 20261129110000). Until that migration is in place the questionnaire
// still saves as it did, and the review's own saves say it is not ready.
//
// What goes back to the queue on a save is the database's to decide
// (questionnaire_reconsider, migration 20261129050000): only postings whose
// every outstanding question is then settled. It is counted here, never done.
// ============================================================================

import {
  engineQKey,
  savedWording,
  cleanAnswer,
  type AnswerRow,
  type Group,
  type WaitingJob,
} from "@/lib/questionnaire";
import { answerFromGiven } from "@/lib/knowledge";
import { ownerOf } from "@/lib/sessionowner";
import { SELFID, SELFID_ASK, SELFID_DECLINE, SELFID_ITEM, selfIdSave, type SelfIdCategory } from "@/lib/selfid";
import {
  buildReview,
  correctionEntry,
  FACTS,
  REVIEW_WRITABLE,
  reviewValue,
  type Mark,
  type Review,
  type ReviewAnswerRow,
  type ReviewEntry,
} from "@/lib/review";

// The person's own session, read by table name; the rows are typed where they are used.
export type Db = {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  from: (t: string) => any;
};
type Err = { message: string; code?: string } | null;

export async function pages<T>(
  query: (from: number) => PromiseLike<{ data: unknown; error: Err }>,
  most = 20_000,
): Promise<T[]> {
  // The first page alone; past a full one, the next ones four at a time
  // rather than one after another (P0, 3 Dec: a person with thousands of
  // postings waited on ten round trips in a row). Same rows, same order.
  const out: T[] = [];
  const take = (r: { data: unknown; error: Err }) => {
    if (r.error) throw new Error(r.error.message);
    const rows = (r.data ?? []) as T[];
    out.push(...rows);
    return rows.length === 1000;
  };
  if (most <= 0 || !take(await query(0))) return out;
  for (let from = 1000; from < most;) {
    const batch: number[] = [];
    for (let k = 0; k < 4 && from < most; k++, from += 1000) batch.push(from);
    const results = await Promise.all(batch.map((f) => query(f)));
    for (const r of results) if (!take(r)) return out;
  }
  return out;
}

/** A column or table this database does not have yet (a migration not yet published). */
export const notThereYet = (e: Err) =>
  !!e &&
  (/^(42703|42P01|PGRST204|PGRST205)$/.test(String(e.code ?? "")) ||
    /does not exist|schema cache|could not find/i.test(e.message));

export async function loadProfile(supabase: Db) {
  const { data: p, error } = await supabase.from("profile").select("*").eq("id", 1).maybeSingle();
  if (error) throw new Error(error.message);
  return (p ?? null) as Record<string, unknown> | null;
}

/**
 * The newest parked postings, at most PARKED_READ (Tim, 5 Dec: the questions step did not load, and every page's
 * shell rebuilt the review each minute from every parked posting). The questions are the same; only the count each
 * answer would free stops at this many. Nothing the engine reads changes.
 */
export const PARKED_READ = 2000;
export async function loadParked(supabase: Db) {
  return pages<WaitingJob>(
    (from) =>
      supabase
        .from("jobs")
        .select("id,company,last_error,status,help_reason,applied_at,confirm_state")
        .eq("status", "needs_help")
        .eq("help_reason", "incomplete")
        .is("applied_at", null)
        .order("updated_at", { ascending: false })
        .order("id", { ascending: true })
        .range(from, from + 999),
    PARKED_READ,
  );
}

const ANSWER_COLUMNS =
  "id,q_key,question,answer,confirmed,options,field_type,generated,reusable,times_used";

/** The person's answers, with who said each where the database says it; and whether it does. */
export async function loadAnswers(
  supabase: Db,
): Promise<{ rows: ReviewAnswerRow[]; provenance: boolean }> {
  const read = (cols: string) =>
    pages<ReviewAnswerRow>((from) =>
      supabase
        .from("answers")
        .select(cols)
        .order("id", { ascending: true })
        .range(from, from + 999),
    );
  const probe = await supabase.from("answers").select("provenance").limit(1);
  if (notThereYet(probe.error)) return { rows: await read(ANSWER_COLUMNS), provenance: false };
  if (probe.error) throw new Error(probe.error.message);
  return { rows: await read(`${ANSWER_COLUMNS},provenance`), provenance: true };
}

export async function loadMarks(supabase: Db): Promise<{ marks: Mark[]; ready: boolean }> {
  const { data, error } = await supabase
    .from("review_marks")
    .select("item,state,value,at")
    .limit(5000);
  if (notThereYet(error)) return { marks: [], ready: false };
  if (error) throw new Error(error.message);
  return { marks: (data ?? []) as Mark[], ready: true };
}

/** The employers of postings the applier answered or will answer forms for. */
async function loadEmployers(supabase: Db): Promise<string[]> {
  // Page by the last id seen, not by offset (5 Dec 2026: the offset pages re-read every row before each page, and
  // this was the database's heaviest read: 2,691 calls at 211 ms). Same rows, same order, at most 10,000.
  const names = new Set<string>();
  let after: string | null = null;
  for (let read = 0; read < 10_000; ) {
    let q = supabase
      .from("jobs")
      .select("id,company")
      .in("status", ["queued", "applying", "applied", "interview", "offer", "rejected"])
      .order("id", { ascending: true })
      .limit(1000);
    if (after !== null) q = q.gt("id", after);
    const { data, error } = await q;
    if (error) throw new Error(error.message);
    const rows = (data ?? []) as Array<{ id: string; company: string | null }>;
    for (const r of rows) if (r.company) names.add(r.company);
    read += rows.length;
    if (rows.length < 1000) break;
    after = rows[rows.length - 1]?.id ?? null;
    if (after === null) break;
  }
  return [...names];
}

/**
 * Whether the applier follows the person's standing choices for voluntary
 * self-identification: it says so in the summary it keeps each round
 * (candidate_knowledge.summary.intel.on, written with the repository
 * variable CANDIDATE_INTEL at 1). False where it has not said, or the
 * table is not there: the review then asks nothing new.
 */
export async function loadIntel(supabase: Db): Promise<boolean> {
  const { data, error } = await supabase
    .from("candidate_knowledge")
    .select("summary")
    .limit(1)
    .maybeSingle();
  if (error) {
    if (notThereYet(error)) return false;
    throw new Error(error.message);
  }
  const summary = (data as { summary?: unknown } | null)?.summary;
  const intel = (summary as { intel?: { on?: unknown } } | null | undefined)?.intel;
  return intel?.on === true;
}

/**
 * Whether the self-identification choices are asked (Confirm these once, onboarding): where the applier follows them
 * (loadIntel), and for a new member it has not reported on yet (no summary row): it follows them by default since
 * 30 Nov 2026 (the repository variable CANDIDATE_INTEL, 1 unless set to 0), and an applier that does not says so
 * (intel.on false). Linda's report (5 Dec 2026): asked in onboarding, never first during discovery.
 */
export async function selfIdAsked(supabase: Db): Promise<boolean> {
  const { data, error } = await supabase
    .from("candidate_knowledge")
    .select("summary")
    .limit(1)
    .maybeSingle();
  if (error) {
    if (notThereYet(error)) return false;
    throw new Error(error.message);
  }
  if (!data) return true;
  const summary = (data as { summary?: unknown }).summary;
  const intel = (summary as { intel?: { on?: unknown } } | null | undefined)?.intel;
  return intel?.on === true;
}

/**
 * The signed-in person a session belongs to, where the server function said
 * (sessionowner.ts bindUser): two reads of the same person's review at the same moment (the
 * dashboard asks for the journey and the activity together) share one load.
 * Nothing is kept once a load is done, so nothing read is ever stale, and a
 * load is shared only between sessions of the same verified person.
 */
const LOADING = new Map<string, Promise<{ review: Review; ready: boolean }>>();

export async function loadReview(supabase: Db): Promise<{ review: Review; ready: boolean }> {
  const who = ownerOf(supabase);
  if (!who) return loadReviewNow(supabase);
  const going = LOADING.get(who);
  if (going) return going;
  // At most REVIEW_LIMIT_MS: a slow or failed load is dropped from the shared map either way, so the next read starts
  // afresh rather than waiting on it (Linda's report, 5 Dec 2026).
  const p = withLimit(loadReviewNow(supabase), REVIEW_LIMIT_MS, "the review took too long").finally(() => LOADING.delete(who));
  LOADING.set(who, p);
  return p;
}

/** The longest the review is waited for. */
export const REVIEW_LIMIT_MS = 9_000;

/** A promise that rejects after ms, whatever the one it races does. */
export function withLimit<T>(p: Promise<T>, ms: number, why: string): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error(why)), ms);
  });
  return Promise.race([p, late]).finally(() => clearTimeout(timer));
}

async function loadReviewNow(supabase: Db): Promise<{ review: Review; ready: boolean }> {
  const [profile, jobs, answers, marks, employers, intel] = await Promise.all([
    loadProfile(supabase),
    loadParked(supabase),
    loadAnswers(supabase),
    loadMarks(supabase),
    loadEmployers(supabase),
    loadIntel(supabase),
  ]);
  return {
    review: buildReview({
      profile,
      jobs,
      answers: answers.rows,
      marks: marks.marks,
      employers,
      intel,
    }),
    ready: answers.provenance && marks.ready,
  };
}

/** How many of the person's postings are parked on a missing answer now. */
async function parkedCount(supabase: Db): Promise<number> {
  const { count } = await supabase
    .from("jobs")
    .select("id", { count: "exact", head: true })
    .eq("status", "needs_help")
    .eq("help_reason", "incomplete");
  return count ?? 0;
}

/**
 * A write that says the person said it; where the database cannot hold
 * that yet, the same write without it (what the questionnaire always did).
 */
async function asPerson(write: (said: { provenance?: "person" }) => PromiseLike<{ error: Err }>) {
  const first = await write({ provenance: "person" });
  if (!notThereYet(first.error)) return first;
  return write({});
}

export type SaveResult =
  { ok: true; saved: number; reconsidered: number } | { ok: false; message: string };

/**
 * Save the person's answer to one question parked postings are waiting on
 * (questionnaire.ts): one of the profile's own facts, or a confirmed answer
 * under each writing of the question the forms used, said as the person's.
 */
export async function saveGroupAnswer(supabase: Db, g: Group, answer: string): Promise<SaveResult> {
  const clean = cleanAnswer(g.kind, g.options, answer);
  if (!clean.ok) return clean;
  let saved = 0;
  if (g.saveTo === "statement") {
    // One answer for every wording of it (review.ts STATEMENTS); the
    // database sends back each posting it then settles (migration
    // 20261129170000).
    const r = await markConfirmed(supabase, `statement:${g.statement ?? ""}`, clean.value);
    if (!r.ok) return r;
    saved = 1;
  } else if (g.saveTo === "profile") {
    const field = g.profileField ?? "";
    if (!PROFILE_WRITABLE.has(field))
      return { ok: false, message: "That field is not one a questionnaire saves." };
    const value = field === "salary_expectation" ? Math.round(Number(clean.value)) : clean.value;
    const { error } = await supabase
      .from("profile")
      .update({ [field]: value })
      .eq("id", 1);
    if (error) return { ok: false, message: error.message };
    // A default fact said by the person: confirmed at the value they gave,
    // which is also what sends back the postings it held (a value the same
    // as the one on file changes no profile column).
    if (FACTS[field]) {
      const r = await markConfirmed(supabase, `fact:${field}`, String(value));
      if (!r.ok && r.message !== NOT_READY) return r;
    }
    saved = 1;
  } else {
    for (const m of g.members) {
      const wording = savedWording(m);
      if (m.waitingIds.length && wording === m.question) {
        // The question as the applier recorded it, now answered.
        const { error } = await asPerson((said) =>
          supabase
            .from("answers")
            .update({ answer: clean.value, confirmed: true, generated: false, ...said })
            .in("id", m.waitingIds),
        );
        if (error) return { ok: false, message: error.message };
      } else {
        // A writing nothing recorded, or one said as its employer's own:
        // a confirmed answer of its own.
        const q_key = engineQKey(wording);
        if (q_key.length < 3) continue;
        const { error } = await asPerson((said) =>
          supabase.from("answers").upsert(
            {
              q_key,
              question: wording.slice(0, 300),
              answer: clean.value,
              confirmed: true,
              generated: false,
              field_type:
                m.fieldType ??
                (g.kind === "number" ? "number" : g.kind === "date" ? "date" : "text"),
              options: m.options,
              ...said,
            },
            { onConflict: "user_id,q_key" },
          ),
        );
        if (error) return { ok: false, message: error.message };
      }
      saved++;
    }
  }
  // What the database sent back to the queue on that save.
  let reconsidered = 0;
  for (let i = 0; i < g.jobIds.length; i += 100) {
    const { count } = await supabase
      .from("jobs")
      .select("id", { count: "exact", head: true })
      .in("id", g.jobIds.slice(i, i + 100))
      .eq("status", "queued");
    reconsidered += count ?? 0;
  }
  return { ok: true, saved, reconsidered };
}

const NOT_READY = "The review is not ready yet: try again after the next update.";

/** A review mark saying the person confirmed an item, at a value. */
async function markConfirmed(
  supabase: Db,
  item: string,
  value: string,
): Promise<{ ok: true } | { ok: false; message: string }> {
  const { error } = await supabase
    .from("review_marks")
    .upsert(
      { item, state: "confirmed", value, at: new Date().toISOString() },
      { onConflict: "user_id,item" },
    );
  if (notThereYet(error)) return { ok: false, message: NOT_READY };
  return error ? { ok: false, message: error.message } : { ok: true };
}

// The profile's facts a questionnaire may save, and nothing else.
export const PROFILE_WRITABLE = new Set([
  "veteran_status",
  "earliest_start",
  "country",
  "citizenship",
  "date_of_birth",
  "over_18",
  "needs_sponsorship",
  "work_authorized",
  "salary_expectation",
  "years_experience",
  "education_level",
  "can_background_check",
  "willing_to_relocate",
]);

/**
 * Save one review item: confirm it as it stands, or with another value; or
 * skip it, where it is the person's to leave. Looked up again from the
 * person's own rows by its key: what is saved, and where, comes from those
 * rows, never from the request beyond the key and the answer.
 */
export async function saveReviewItem(
  supabase: Db,
  data: { key: string; answer: string; skip: boolean },
): Promise<SaveResult> {
  const { review, ready } = await loadReview(supabase);
  let item = review.entries.find((e) => e.key === data.key);
  // Confirm these once (foundation.server.ts) asks every self-identification the person has not made a choice
  // for, also where the review lists none (no application waits on it yet): the same save, from the same
  // choices, so a tap there is kept instead of answered "That is no longer waiting for you".
  // Only where they are asked (selfIdAsked: the applier follows standing choices, or has not reported yet for a new
  // member): otherwise a self-identification is not offered at all.
  if (!item && /^selfid:/.test(data.key) && !data.skip && (await selfIdAsked(supabase))) {
    const cat = data.key.slice("selfid:".length) as SelfIdCategory;
    if (SELFID[cat])
      item = {
        key: data.key,
        reason: "selfid_preference",
        options: [SELFID_DECLINE, SELFID_ASK, ...SELFID[cat].choices],
      } as unknown as ReviewEntry;
  }
  // A fact or statement answered a moment ago on the same page: the other answer may still be chosen (a confirm card
  // stays after a click; owner's decision of 5 Dec 2026). Saved exactly as the first answer was.
  if (!item && !data.skip && /^(fact|statement):[a-z_0-9]+$/.test(data.key))
    item = correctionEntry(data.key, await loadProfile(supabase)) ?? undefined;
  if (!item) return { ok: false, message: "That is no longer waiting for you." };
  if (data.skip) {
    if (!item.skippable)
      return { ok: false, message: "This one is needed to apply for you; it cannot be skipped." };
    if (!ready)
      return {
        ok: false,
        message: "The review is not ready yet: try again after the next update.",
      };
    const { error } = await supabase
      .from("review_marks")
      .upsert(
        { item: item.key, state: "skipped", value: null, at: new Date().toISOString() },
        { onConflict: "user_id,item" },
      );
    return error ? { ok: false, message: error.message } : { ok: true, saved: 0, reconsidered: 0 };
  }
  if (item.reason === "selfid_preference") {
    if (!ready) return { ok: false, message: NOT_READY };
    return saveSelfId(supabase, item, data.answer);
  }
  if (item.knowledge) return saveKnowledgeItem(supabase, item, data.answer);
  if (item.source === "question" && item.group)
    return saveGroupAnswer(supabase, item.group, data.answer);
  if (!ready)
    return { ok: false, message: "The review is not ready yet: try again after the next update." };
  const v = reviewValue(item, data.answer);
  if (!v.ok) return v;
  const before = await parkedCount(supabase);
  if (item.source === "fact") return saveFact(supabase, item, v.value, v.same, before);
  if (item.source === "statement") {
    const r = await markConfirmed(supabase, item.key, v.value);
    if (!r.ok) return r;
    return {
      ok: true,
      saved: 1,
      reconsidered: Math.max(0, before - (await parkedCount(supabase))),
    };
  }
  return saveAnswerRows(supabase, item, v.value, before);
}

async function saveFact(
  supabase: Db,
  item: ReviewEntry,
  value: string,
  same: boolean,
  before: number,
): Promise<SaveResult> {
  const field = item.profileField ?? "";
  if (!REVIEW_WRITABLE.has(field))
    return { ok: false, message: "That field is not one the review saves." };
  if (!same) {
    // A value changed is a profile fact saved: the database sends back what it settles.
    const { error } = await supabase
      .from("profile")
      .update({ [field]: value })
      .eq("id", 1);
    if (error) return { ok: false, message: error.message };
  }
  const { error } = await supabase
    .from("review_marks")
    .upsert(
      { item: `fact:${field}`, state: "confirmed", value, at: new Date().toISOString() },
      { onConflict: "user_id,item" },
    );
  if (error) return { ok: false, message: error.message };
  return { ok: true, saved: 1, reconsidered: Math.max(0, before - (await parkedCount(supabase))) };
}

async function saveAnswerRows(
  supabase: Db,
  item: ReviewEntry,
  value: string,
  before: number,
): Promise<SaveResult> {
  if (!item.rowIds.length) return { ok: false, message: "Nothing on file to confirm." };
  // Rows that already say it: said as the person's, the answer as it is.
  // Rows that say otherwise: the person's answer, which the database reads
  // as an answer saved (questionnaire_reconsider).
  const { data: rows, error: readErr } = await supabase
    .from("answers")
    .select("id,answer")
    .in("id", item.rowIds);
  if (readErr) return { ok: false, message: readErr.message };
  const list = (rows ?? []) as Array<Pick<AnswerRow, "id" | "answer">>;
  const sameIds = list.filter((r) => String(r.answer ?? "").trim() === value).map((r) => r.id);
  const otherIds = list.filter((r) => String(r.answer ?? "").trim() !== value).map((r) => r.id);
  if (sameIds.length) {
    const { error } = await supabase
      .from("answers")
      .update({ provenance: "person", confirmed: true, generated: false })
      .in("id", sameIds);
    if (error) return { ok: false, message: error.message };
  }
  if (otherIds.length) {
    const { error } = await supabase
      .from("answers")
      .update({ answer: value, provenance: "person", confirmed: true, generated: false })
      .in("id", otherIds);
    if (error) return { ok: false, message: error.message };
  }
  return {
    ok: true,
    saved: sameIds.length + otherIds.length,
    reconsidered: Math.max(0, before - (await parkedCount(supabase))),
  };
}

/**
 * Save the person's standing choice for one category of voluntary
 * self-identification (selfid.ts): the review's own record ("decline",
 * "ask" or "own:<their words>"), the profile's column for it where their
 * choice is an answer or a decline, and the item answered as a parked
 * posting's note names it, which the database reads as an answer saved and
 * sends back each posting that waited on it alone (questionnaire_reconsider).
 * The record first: an application sent back reads it.
 */
async function saveSelfId(supabase: Db, item: ReviewEntry, raw: string): Promise<SaveResult> {
  const category = item.key.slice("selfid:".length) as SelfIdCategory;
  const save = selfIdSave(category, raw);
  if (!save) return { ok: false, message: "Choose one of the answers offered." };
  const before = await parkedCount(supabase);
  const r = await markConfirmed(supabase, item.key, save.mark);
  if (!r.ok) return r;
  for (const [field, value] of Object.entries(save.profile ?? {})) {
    if (!REVIEW_WRITABLE.has(field)) continue;
    const { error } = await supabase
      .from("profile")
      .update({ [field]: value })
      .eq("id", 1);
    if (error) return { ok: false, message: error.message };
    // Theirs at this value, even where it is the column's default.
    const m = await markConfirmed(supabase, `fact:${field}`, value);
    if (!m.ok) return m;
  }
  const question = SELFID_ITEM[category];
  const { error } = await asPerson((said) =>
    supabase.from("answers").upsert(
      {
        q_key: engineQKey(question),
        question,
        answer: String(raw).trim().slice(0, 300),
        confirmed: true,
        generated: false,
        field_type: "text",
        options: item.options,
        ...said,
      },
      { onConflict: "user_id,q_key" },
    ),
  );
  if (error) return { ok: false, message: error.message };
  return { ok: true, saved: 1, reconsidered: Math.max(0, before - (await parkedCount(supabase))) };
}

/** A write that says a rule wrote it from the person's own answer; without the column, the same write without it. */
async function asRule(write: (said: { provenance?: "rule" }) => PromiseLike<{ error: Err }>) {
  const first = await write({ provenance: "rule" });
  if (!notThereYet(first.error)) return first;
  return write({});
}

/**
 * Save the person's one answer to a fact several waiting wordings come down
 * to (review.ts, knowledge.ts): their years in all on the profile, or their
 * own answer under the fact's question ("About you: ..."), said as theirs;
 * then each waiting wording answered from it where that alone settles it
 * ("at least 3 years of SQL" from 4 years of SQL), written as a rule's, which
 * the database reads as an answer saved and sends back the postings it
 * settles (questionnaire_reconsider). A wording it does not settle stays
 * waiting, as it was.
 */
async function saveKnowledgeItem(
  supabase: Db,
  item: ReviewEntry,
  raw: string,
): Promise<SaveResult> {
  const k = item.knowledge;
  if (!k) return { ok: false, message: "That is no longer waiting for you." };
  const clean = cleanAnswer(item.kind, item.options, raw);
  if (!clean.ok) return clean;
  const before = await parkedCount(supabase);
  if (k.meaning === "years:total") {
    const { error } = await supabase
      .from("profile")
      .update({ years_experience: clean.value })
      .eq("id", 1);
    if (error) return { ok: false, message: error.message };
  } else {
    const { error } = await asPerson((said) =>
      supabase.from("answers").upsert(
        {
          q_key: engineQKey(item.question),
          question: item.question.slice(0, 300),
          answer: clean.value,
          confirmed: true,
          generated: false,
          field_type: item.kind === "number" ? "number" : "text",
          options: [],
          ...said,
        },
        { onConflict: "user_id,q_key" },
      ),
    );
    if (error) return { ok: false, message: error.message };
  }
  let saved = 1;
  for (const g of k.groups) {
    if (g.saveTo === "profile") continue; // the profile's own fact, saved above
    for (const m of g.members) {
      const v = answerFromGiven(m.question, clean.value, m.company ?? "");
      if (v === null) continue;
      const wording = savedWording(m);
      // The fact's own question, where an application waits on it as such:
      // the person's answer saved above is that row, and stays theirs.
      if (engineQKey(wording) === engineQKey(item.question)) continue;
      const { error } =
        m.waitingIds.length && wording === m.question
          ? await asRule((said) =>
              supabase
                .from("answers")
                .update({ answer: v, confirmed: true, generated: false, ...said })
                .in("id", m.waitingIds),
            )
          : await asRule((said) =>
              supabase.from("answers").upsert(
                {
                  q_key: engineQKey(wording),
                  question: wording.slice(0, 300),
                  answer: v,
                  confirmed: true,
                  generated: false,
                  field_type: m.fieldType ?? "text",
                  options: m.options,
                  ...said,
                },
                { onConflict: "user_id,q_key" },
              ),
            );
      if (error) return { ok: false, message: error.message };
      saved++;
    }
  }
  return { ok: true, saved, reconsidered: Math.max(0, before - (await parkedCount(supabase))) };
}
