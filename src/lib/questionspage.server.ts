// ============================================================================
// questionspage.server.ts: the Questions page's one read (questionspage.ts),
// with the signed-in person's own session only (own_rows): nobody's page
// shows another person's questions or answers, the owner's included.
//
// One call returns the counts, reconciled, and one page of the section asked
// for (A by default; B and C are collapsed, so only their counts come back
// until they are opened). Section B alone reads no posting at all.
// Built on the review (review.server.ts loadReview, which is built on
// buildQuestionnaire): the same items, the same keys, the same saves.
// ============================================================================

import { explicitReason } from "@/lib/oneclick";
import { kindOf, PROFILE_FIELDS, STATEMENT_LABELS } from "@/lib/questionnaire";
import {
  answerVersion,
  factVersion,
  groupAttention,
  groupOf,
  handlingOf,
  pageOf,
  reconcile,
  statementVersion,
  trimOptions,
  waitingVersion,
  PAGE_MAX,
  type PageItem,
} from "@/lib/questionspage";

export type QuestionsPageDb = {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  from: (t: string) => any;
};

export type Section = "A" | "B" | "C";
export type SectionPage = { items: PageItem[]; total: number; offset: number; next: number | null };
export type QuestionsPage = {
  /** Present unless only section B was asked for (it reads no posting). */
  counts: ReturnType<typeof reconcile> | null;
  section: Section;
  page: SectionPage;
};

const text = (v: unknown): string | null => {
  if (v === null || v === undefined) return null;
  const s = String(v).trim();
  return s ? s : null;
};

type Mark = { item: string; state: string; value: string | null; at: string | null };

/** Section B: the person's confirmed facts and statements, then their own answers, a page at a time. */
async function confirmedPage(
  db: QuestionsPageDb,
  offset: number,
  limit: number,
): Promise<SectionPage> {
  const [{ data: marks, error: me }, { data: profile, error: pe }] = await Promise.all([
    db
      .from("review_marks")
      .select("item,state,value,at")
      .eq("state", "confirmed")
      .or("item.like.fact:*,item.like.statement:*")
      .limit(500),
    db.from("profile").select(Object.keys(PROFILE_FIELDS).join(",")).eq("id", 1).maybeSingle(),
  ]);
  if (me) throw new Error(me.message);
  if (pe) throw new Error(pe.message);
  const p = (profile ?? {}) as Record<string, unknown>;
  const head: PageItem[] = [];
  for (const m of (marks ?? []) as Mark[]) {
    if (m.item.startsWith("fact:")) {
      const field = m.item.slice(5);
      const spec = PROFILE_FIELDS[field];
      if (!spec) continue;
      const onFile = text(p[field]);
      head.push({
        key: m.item,
        question: spec.label,
        kind: spec.kind,
        ...trimOptions(spec.options),
        value: onFile ?? text(m.value),
        version: factVersion(onFile, m),
        explicit: explicitReason({ question: spec.label, key: m.item, profileField: field }),
        skippable: false,
        blocks: 0,
        frees: 0,
        employer: null,
        group: m.item,
      });
    } else {
      const st = m.item.slice("statement:".length);
      const label = STATEMENT_LABELS[st];
      if (!label) continue;
      head.push({
        key: m.item,
        question: label,
        kind: "yesno",
        options: ["Yes", "No"],
        moreOptions: 0,
        value: text(m.value),
        version: statementVersion(m),
        explicit: explicitReason({ question: label, key: m.item }),
        skippable: false,
        blocks: 0,
        frees: 0,
        employer: null,
        group: m.item,
      });
    }
  }
  head.sort((a, b) => a.question.localeCompare(b.question));
  const { count, error: ce } = await db
    .from("answers")
    .select("id", { count: "exact", head: true })
    .eq("provenance", "person");
  if (ce) throw new Error(ce.message);
  const total = head.length + (count ?? 0);
  const l = Math.max(1, Math.min(Math.floor(limit) || 20, PAGE_MAX));
  const o = Math.max(0, Math.min(Math.floor(offset) || 0, total));
  const items = head.slice(o, o + l);
  const want = l - items.length;
  if (want > 0 && (count ?? 0) > 0) {
    const from = Math.max(0, o - head.length);
    const { data: rows, error } = await db
      .from("answers")
      .select("q_key,question,answer,field_type,options,provenance,provenance_at")
      .eq("provenance", "person")
      .order("question", { ascending: true })
      .order("q_key", { ascending: true })
      .range(from, from + want - 1);
    if (error) throw new Error(error.message);
    for (const r of (rows ?? []) as Array<{
      q_key: string;
      question: string | null;
      answer: string | null;
      field_type: string | null;
      options: unknown;
      provenance: string | null;
      provenance_at: string | null;
    }>) {
      const options = Array.isArray(r.options)
        ? r.options.map((x) => String(x ?? "").trim()).filter(Boolean)
        : [];
      const question = r.question ?? r.q_key;
      items.push({
        key: `answer:${r.q_key}`,
        question,
        kind: kindOf(r.q_key, options.slice(0, 40), r.field_type),
        ...trimOptions(options),
        value: text(r.answer),
        version: answerVersion(text(r.answer), r.provenance, r.provenance_at),
        explicit: explicitReason({ question, key: r.q_key }),
        skippable: false,
        blocks: 0,
        frees: 0,
        employer: null,
        group: `answer:${r.q_key}`,
      });
    }
  }
  return { items, total, offset: o, next: o + items.length < total ? o + items.length : null };
}

export async function questionsPage(
  db: QuestionsPageDb,
  q: { section?: Section; offset?: number; limit?: number },
): Promise<QuestionsPage> {
  const section: Section = q.section ?? "A";
  const offset = q.offset ?? 0;
  const limit = q.limit ?? 20;
  if (section === "B")
    return { counts: null, section, page: await confirmedPage(db, offset, limit) };

  const { loadReview } = await import("@/lib/review.server");
  const { review } = await loadReview(db);
  const attention: PageItem[] = [];
  const handling: PageItem[] = [];
  const sources: string[] = [];
  for (const e of review.entries) {
    const h = handlingOf(e);
    const item: PageItem = {
      key: e.key,
      question: e.question,
      kind: e.kind,
      ...trimOptions(e.options),
      value: e.onFile,
      version: waitingVersion(e),
      explicit: explicitReason(e),
      skippable: e.skippable,
      blocks: e.blocks,
      frees: e.frees,
      employer: e.employer,
      group: groupOf(e),
    };
    if (h.section === "A") {
      attention.push(item);
      sources.push(e.source);
    } else handling.push({ ...item, work: h.work });
  }
  // Counted as section B lists them: only the facts and statements it shows, and the person's own answers.
  const [marksR, answersR] = await Promise.all([
    db
      .from("review_marks")
      .select("item")
      .eq("state", "confirmed")
      .or("item.like.fact:*,item.like.statement:*")
      .limit(500),
    db.from("answers").select("id", { count: "exact", head: true }).eq("provenance", "person"),
  ]);
  if (marksR.error) throw new Error(marksR.error.message);
  if (answersR.error) throw new Error(answersR.error.message);
  const confirmedMarks = ((marksR.data ?? []) as Array<{ item: string }>).filter((m) =>
    m.item.startsWith("fact:")
      ? Boolean(PROFILE_FIELDS[m.item.slice(5)])
      : Boolean(STATEMENT_LABELS[m.item.slice("statement:".length)]),
  ).length;
  const confirmedAnswers = answersR.count ?? 0;
  // One question asked in several ways is one question (REC's questiongroups.ts, landed on main 3 Dec):
  // by fact, employer, jurisdiction and scope. Only the counts and the `group` label change; every item stays listed.
  groupAttention(attention, new Map(review.entries.map((e) => [e.key, e.group?.jobIds ?? []])));
  const counts = reconcile({
    attention: attention.map((a, i) => ({
      group: a.group,
      source: sources[i] ?? "question",
      blocks: a.blocks,
      frees: a.frees,
    })),
    handling,
    waitingApplications: review.waitingPostings,
    unlockedByShown: review.unlockedByShown,
    partlyResolvedByShown: review.partlyResolvedByShown,
    waitingOnCut: review.waitingOnCut,
    otherBlockers: review.otherBlockers,
    answeredStillWaiting: review.answeredStillWaiting,
    confirmed: confirmedMarks + confirmedAnswers,
  });
  return { counts, section, page: pageOf(section === "A" ? attention : handling, offset, limit) };
}
