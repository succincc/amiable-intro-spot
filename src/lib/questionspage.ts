// ============================================================================
// questionspage.ts: the Questions page in three sections (asr/life; owner's
// decision of 3 Dec). Pure: oneclick/questionspage.server.ts reads.
//
//   A "Needs your attention"   what only the person can answer, once each
//   B "Confirmed information"  what the person has said (collapsed, editable)
//   C "ApplyNow is handling"   software work: a question the form cut short
//                               (read back whole), one the record already
//                               answers (recognition), one the posting itself
//                               answers (research: how they heard of it).
//                               Shown, never as the person's question, never hidden.
//
// Grouping: REC's pure module src/lib/questiongroups.ts (wired in questionspage.server.ts; groupOf below is
// branch when this was written) will say which items are one question asked
// in several ways. Until it lands, `groupOf` is the identity (each item its
// own group), which can only over-count questions, never hide one. To wire it:
// replace the body of groupOf with questiongroups' grouping of the item.
// ============================================================================

import { versionOf } from "@/lib/oneclick";
import { yesFirst } from "@/lib/questionnaire";
import { groupQuestions } from "@/lib/questiongroups";

/** How a waiting item is handled: by the person (A) or by ApplyNow (C), and why. */
export type Handling =
  { section: "A" } | { section: "C"; work: "read-back" | "recognition" | "research" };

/** The posting itself answers these: where the person found it (owner's decision: its actual discovery source). */
export const RESEARCH =
  /\bhow did you (hear|learn|find out) (about|of)\b|\bwhere did you (hear|learn|find)\b|\breferral source\b|\bsource of (this |your )?application\b|\bhow were you referred\b/i;

export function handlingOf(item: {
  cut?: boolean;
  question: string;
  group?: { onFile?: boolean } | null;
  source?: string;
}): Handling {
  if (item.cut) return { section: "C", work: "read-back" };
  if (item.group?.onFile) return { section: "C", work: "recognition" };
  if (item.source === "question" && RESEARCH.test(item.question))
    return { section: "C", work: "research" };
  return { section: "A" };
}

/** The group a waiting item belongs to (the seam for questiongroups.ts; see above). */
export function groupOf(item: { key: string }): string {
  return item.key;
}

/** The version of a waiting item, as oneclick.server.ts compares it on save. */
export const waitingVersion = (e: {
  key: string;
  onFile: string | null;
  provenance: string;
  conflicting: boolean;
}) => versionOf([e.key, e.onFile, e.provenance, e.conflicting]);
/** The version of a confirmed fact: the column, and the mark's state, value and time. */
export const factVersion = (
  onFile: string | null,
  mark: { state?: string | null; value?: string | null; at?: string | null } | null,
) => versionOf([onFile, mark?.state ?? null, mark?.value ?? null, mark?.at ?? null]);
/** The version of a confirmed statement: the mark's state, value and time. */
export const statementVersion = (
  mark: { state?: string | null; value?: string | null; at?: string | null } | null,
) => versionOf([mark?.state ?? null, mark?.value ?? null, mark?.at ?? null]);
/** The version of a confirmed answer row: its answer, who said it and when. */
export const answerVersion = (
  answer: string | null,
  provenance: string | null,
  at: string | null,
) => versionOf([answer, provenance, at]);

/** One item as the page shows it: small, no posting ids, no other wordings. */
export type PageItem = {
  key: string;
  question: string;
  kind: string;
  /** At most 12 choices are sent; `moreOptions` says how many more there are (shown as a text field then). */
  options: string[];
  moreOptions: number;
  /** What is on file now (B: the person's value; A: an assumption to confirm, or null). */
  value: string | null;
  version: string;
  /** "sensitive" or "consent": the click needs an explicit confirm (oneclick.ts). */
  explicit: "sensitive" | "consent" | null;
  /** May be left unanswered. */
  skippable: boolean;
  /** Applications it holds up, and those that go once this alone is answered. */
  blocks: number;
  frees: number;
  employer: string | null;
  group: string;
  /** C only: what ApplyNow is doing about it. */
  work?: "read-back" | "recognition" | "research";
};

export const PAGE_MAX = 50;

/** One page of a list: never more than PAGE_MAX items. */
export function pageOf<T>(
  all: T[],
  offset: number,
  limit: number,
): { items: T[]; total: number; offset: number; next: number | null } {
  const o = Math.max(0, Math.min(Number.isFinite(offset) ? Math.floor(offset) : 0, all.length));
  const l = Math.max(1, Math.min(Number.isFinite(limit) ? Math.floor(limit) : 20, PAGE_MAX));
  const items = all.slice(o, o + l);
  return {
    items,
    total: all.length,
    offset: o,
    next: o + items.length < all.length ? o + items.length : null,
  };
}

export const trimOptions = (options: string[]) => ({
  options: yesFirst(options).slice(0, 12),
  moreOptions: Math.max(0, options.length - 12),
});

/**
 * The counts, reconciled: unique questions (one per group), of which facts about the person
 * and questions, and the applications they hold up. Each A item is counted once; an
 * application waiting on several items is counted once (the review's own posting counts).
 */
export function reconcile(x: {
  attention: Array<{ group: string; source: string; blocks: number; frees: number }>;
  handling: Array<{ group: string }>;
  waitingApplications: number;
  unlockedByShown: number;
  partlyResolvedByShown: number;
  waitingOnCut: number;
  otherBlockers: number;
  answeredStillWaiting: number;
  confirmed: number;
}) {
  const groups = new Map<string, string>();
  for (const a of x.attention) if (!groups.has(a.group)) groups.set(a.group, a.source);
  const facts = [...groups.values()].filter((s) => s === "fact" || s === "statement").length;
  return {
    uniqueQuestions: groups.size,
    facts,
    questions: groups.size - facts,
    items: x.attention.length,
    applications: {
      waiting: x.waitingApplications,
      sentWhenShownAnswered: x.unlockedByShown,
      partlyResolvedByShown: x.partlyResolvedByShown,
      waitingOnReadBack: x.waitingOnCut,
      waitingOnOther: x.otherBlockers,
      answeredStillWaiting: x.answeredStillWaiting,
    },
    handling: new Set(x.handling.map((h) => h.group)).size,
    confirmed: x.confirmed,
  };
}

/**
 * Section A's items put together where they are one question asked in several ways (questiongroups.ts: by fact,
 * employer, jurisdiction and scope). Sets each item's `group`; every item stays listed. Pure.
 */
export function groupAttention(attention: PageItem[], jobsOf: Map<string, string[]>): void {
  const { groups } = groupQuestions(
    attention.map((a, i) => ({
      id: a.key,
      label: a.question,
      company: a.employer,
      jobIds: jobsOf.get(a.key) ?? [],
      order: i,
    })),
  );
  const byKey = new Map<string, string>();
  for (const g of groups) for (const m of g.members) byKey.set(m.id, g.key);
  for (const a of attention) a.group = byKey.get(a.key) ?? groupOf(a);
}
