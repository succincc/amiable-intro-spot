import { createServerFn } from "@tanstack/react-start";

import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import {
  buildQuestionnaire,
  type AnswerRow,
  type Group,
  type Kind,
  type WaitingJob,
} from "@/lib/questionnaire";
import type { SaveResult } from "@/lib/review.server";
import { groupQuestionnaire } from "@/lib/questiongroups";

// ============================================================================
// questionnaire.functions.ts: the questions the signed-in person's parked
// postings are waiting on, once each (questionnaire.ts), and saving an
// answer to one.
//
// Read and written with the person's own session (own_rows): nobody sees or
// answers another's. An answer is saved where the applier reads it: one of
// the profile's own facts, or a confirmed answer under each writing of the
// question the forms used, said as the person's own (answers.provenance,
// migration 20261129110000; review.server.ts saveGroupAnswer). The database then sends every posting of theirs
// that was waiting on it, and on nothing else, back to the queue (migration
// 20261129050000); what came back is counted here from the posting rows.
// ============================================================================

/** One outstanding question, as the panel shows it. */
export type QuestionnaireItem = {
  /** Stable while the question waits; passed back to save an answer. */
  key: string;
  /** The question as the forms most often wrote it, or the profile field's own label. */
  question: string;
  /** Postings it holds up. */
  blocks: number;
  /** Of those, the ones that go back to the queue once this alone is answered. */
  frees: number;
  kind: Kind;
  /** For "choice" (and "yesno"): the form's own answers, to be shown as they are. */
  options: string[];
  /** Saved to the profile field named, as a confirmed answer to the question, or as the person's answer to a statement (one answer for every wording). */
  saveTo: "profile" | "answer" | "statement";
  profileField: string | null;
  /** The statement it is, for saveTo "statement" (review.ts): asked as its own question. */
  statement: string | null;
  /** Another profile field that would settle it too ("date_of_birth" for an age question). */
  settledBy: string | null;
  /** The record already answers it, and a form stopped on it all the same. */
  onFile: boolean;
  /** Only the person can say: never guessed, and theirs to leave unanswered. */
  sensitive: boolean;
  /** The employer a question about "this company" is about; null for every other. */
  employer: string | null;
  /** The forms' wording was cut short in the record and no full wording is on file. */
  cut: boolean;
  /** How many writings of it the forms used. */
  wordings: number;
};

export type QuestionnaireResult = {
  items: QuestionnaireItem[];
  waitingPostings: number;
  answeredStillWaiting: number;
};

// The person's own session, read by table name; the rows are typed where they are used.
type Db = {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  from: (t: string) => any;
};

async function pages<T>(
  query: (from: number) => PromiseLike<{ data: unknown; error: { message: string } | null }>,
): Promise<T[]> {
  const out: T[] = [];
  for (let from = 0; from < 20_000; from += 1000) {
    const { data, error } = await query(from);
    if (error) throw new Error(error.message);
    const rows = (data ?? []) as T[];
    out.push(...rows);
    if (rows.length < 1000) break;
  }
  return out;
}

/**
 * The person's own parked postings, answers and profile, and the
 * questionnaire made from them, as the applier reads the record: a default
 * fact the person never confirmed is not on file (review.ts
 * forQuestionnaire), so a posting waiting on one is asked as that fact.
 */
async function load(supabase: Db) {
  const { data: p, error } = await supabase.from("profile").select("*").eq("id", 1).maybeSingle();
  if (error) throw new Error(error.message);
  const { loadMarks, loadAnswers } = await import("@/lib/review.server");
  const { forQuestionnaire } = await import("@/lib/review");
  const { marks } = await loadMarks(supabase);
  const qi = forQuestionnaire((p ?? null) as Record<string, unknown> | null, marks);
  const jobs = await pages<WaitingJob>((from) =>
    supabase
      .from("jobs")
      .select("id,company,last_error,status,help_reason,applied_at,confirm_state")
      .eq("status", "needs_help")
      .eq("help_reason", "incomplete")
      .is("applied_at", null)
      .order("id", { ascending: true })
      .range(from, from + 999),
  );
  const answers: AnswerRow[] = (await loadAnswers(supabase)).rows;
  // One question per fact, employer, jurisdiction and scope (questiongroups.ts): as the Review page shows it.
  return groupQuestionnaire(
    buildQuestionnaire({
      jobs,
      answers,
      profile: qi.profile,
      statements: qi.statements,
      held: qi.held,
      statementTimes: qi.statementTimes,
    }),
  );
}

const publicItem = ({ members: _m, jobIds: _j, ...g }: Group): QuestionnaireItem => g;

/** The questions this person's parked postings are waiting on, most blocking first. */
export const listQuestionnaire = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }): Promise<QuestionnaireResult> => {
    const q = await load(context.supabase as unknown as Db);
    return {
      items: q.groups.map(publicItem),
      waitingPostings: q.waitingPostings,
      answeredStillWaiting: q.answeredStillWaiting,
    };
  });

export type { SaveResult };

/**
 * Save the person's answer to one outstanding question. The question is
 * looked up again from their own records by its key: what is saved, and
 * where, comes from those records, never from the request beyond the key
 * and the answer.
 */
export const saveQuestionnaireAnswer = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { key: string; answer: string }) => ({
    key: String(d?.key ?? "").slice(0, 600),
    answer: String(d?.answer ?? "").slice(0, 1000),
  }))
  .handler(async ({ context, data }): Promise<SaveResult> => {
    const supabase = context.supabase as unknown as Db;
    const q = await load(supabase);
    const g = q.groups.find((x) => x.key === data.key);
    if (!g) return { ok: false, message: "That question is no longer waiting on an answer." };
    // Saved as the person's own (answers.provenance, migration 20261129110000).
    const { saveGroupAnswer } = await import("@/lib/review.server");
    return saveGroupAnswer(supabase, g, data.answer);
  });
