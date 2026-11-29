import { createServerFn } from "@tanstack/react-start";

import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import {
  buildQuestionnaire,
  cleanAnswer,
  engineQKey,
  savedWording,
  type AnswerRow,
  type Group,
  type Kind,
  type WaitingJob,
} from "@/lib/questionnaire";

// ============================================================================
// questionnaire.functions.ts: the questions the signed-in person's parked
// postings are waiting on, once each (questionnaire.ts), and saving an
// answer to one.
//
// Read and written with the person's own session (own_rows): nobody sees or
// answers another's. An answer is saved where the applier reads it: one of
// the profile's own facts, or a confirmed answer under each writing of the
// question the forms used. The database then sends every posting of theirs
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
  /** Saved to the profile field named, or as a confirmed answer to the question. */
  saveTo: "profile" | "answer";
  profileField: string | null;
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

/** The person's own parked postings, answers and profile, and the questionnaire made from them. */
async function load(supabase: Db) {
  const { data: p, error } = await supabase.from("profile").select("*").eq("id", 1).maybeSingle();
  if (error) throw new Error(error.message);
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
  const answers = await pages<AnswerRow>((from) =>
    supabase
      .from("answers")
      .select("id,q_key,question,answer,confirmed,options,field_type")
      .order("id", { ascending: true })
      .range(from, from + 999),
  );
  return buildQuestionnaire({
    jobs,
    answers,
    profile: (p ?? null) as Record<string, unknown> | null,
  });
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

// The profile's facts a questionnaire may save, and nothing else.
const PROFILE_WRITABLE = new Set([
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

export type SaveResult =
  { ok: true; saved: number; reconsidered: number } | { ok: false; message: string };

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
    const clean = cleanAnswer(g.kind, g.options, data.answer);
    if (!clean.ok) return clean;
    let saved = 0;
    if (g.saveTo === "profile") {
      const field = g.profileField ?? "";
      if (!PROFILE_WRITABLE.has(field))
        return { ok: false, message: "That field is not one a questionnaire saves." };
      const value = field === "salary_expectation" ? Math.round(Number(clean.value)) : clean.value;
      const { error } = await supabase
        .from("profile")
        .update({ [field]: value })
        .eq("id", 1);
      if (error) return { ok: false, message: error.message };
      saved = 1;
    } else {
      for (const m of g.members) {
        const wording = savedWording(m);
        if (m.waitingIds.length && wording === m.question) {
          // The question as the applier recorded it, now answered.
          const { error } = await supabase
            .from("answers")
            .update({ answer: clean.value, confirmed: true, generated: false })
            .in("id", m.waitingIds);
          if (error) return { ok: false, message: error.message };
        } else {
          // A writing nothing recorded, or one said as its employer's own:
          // a confirmed answer of its own.
          const q_key = engineQKey(wording);
          if (q_key.length < 3) continue;
          const { error } = await supabase.from("answers").upsert(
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
            },
            { onConflict: "user_id,q_key" },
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
  });
