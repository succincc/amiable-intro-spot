import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import {
  AlertTriangle,
  Archive,
  Building2,
  CheckCircle2,
  ChevronDown,
  Clock,
  ExternalLink,
  RefreshCw,
  UserRound,
  type LucideIcon,
} from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { listAssessmentCategories } from "@/lib/assesscat.functions";
import { setAssessmentDone } from "@/lib/assessments.functions";
import type { CategorizedItem } from "@/lib/assesscat.server";
import type { Category } from "@/lib/assesscat";

// ============================================================================
// assessments-view.tsx — gen/assess: the person's assessments in six compact
// glass sections, each with a count (listAssessmentCategories). Each item is
// one clean row: an icon, the employer, the role and a plain status. The ones
// only the person can take get one primary button ("Open assessment") and a
// "Prepare" link that opens a short brief. Semantic tokens only.
// ============================================================================

const ORDER: Category[] = [
  "personal",
  "auto_processing",
  "waiting_employer",
  "auto_completed",
  "technical_failure",
  "expired_duplicate",
];
const OPEN_BY_DEFAULT = new Set<Category>(["personal", "auto_processing", "technical_failure"]);
const ICON: Record<Category, LucideIcon> = {
  personal: UserRound,
  auto_processing: RefreshCw,
  waiting_employer: Clock,
  auto_completed: CheckCircle2,
  technical_failure: AlertTriangle,
  expired_duplicate: Archive,
};

/** One plain sentence: where this one stands. */
function statusOf(item: CategorizedItem, c: Category): string {
  switch (c) {
    case "personal":
      return item.destination.from === "portal_task"
        ? "Waiting for you in the employer's portal"
        : "Ready for you to take";
    case "auto_processing":
      return item.why === "sent_awaiting_confirmation"
        ? "Sent, waiting for the employer to confirm"
        : "ApplyNow is filling this in for you";
    case "waiting_employer":
      return item.why === "optional_survey"
        ? "Optional feedback survey, nothing needed"
        : "Done, the employer has it";
    case "auto_completed":
      return "Completed for you";
    case "technical_failure":
      return "We couldn't open this one, you can try it yourself";
    case "expired_duplicate":
      return item.why === "duplicate" ? "Already listed above" : "Closed, nothing to do";
  }
}

/** What kind of thing it is, in plain words, when no posting names the role. */
const KIND_WORDS: Record<string, string> = {
  personality: "Personality questionnaire",
  cognitive: "Reasoning test",
  skills_test: "Skills test",
  coding: "Coding test",
  video_interview: "Video interview",
  work_sample: "Work sample",
  written_questions: "Written questions",
  screening_questionnaire: "Screening questions",
  background_check: "Background check",
  reference_check: "References",
};
const roleOf = (item: CategorizedItem) =>
  item.role ??
  KIND_WORDS[item.kind] ??
  (item.nature === "survey" ? "Feedback survey" : "Assessment");

const safeHref = (url: string | null | undefined) =>
  url && /^https?:\/\//i.test(url.trim()) ? url.trim() : null;

function dueOf(item: CategorizedItem) {
  if (item.due_at) {
    const ms = Date.parse(item.due_at);
    if (!Number.isNaN(ms))
      return `Due ${new Date(ms).toLocaleDateString(undefined, { month: "short", day: "numeric" })}`;
  }
  return item.due_text ? `Due ${item.due_text}` : null;
}

/** A record of the assessments table (not a portal stop or a stored email): the person can mark it done. */
const markable = (item: CategorizedItem) =>
  !item.ref.startsWith("job:") && !item.ref.startsWith("mail:");

function ItemRow({
  item,
  c,
  busy,
  onMark,
}: {
  item: CategorizedItem;
  c: Category;
  busy: boolean;
  onMark: (id: string, what: "done" | "not_needed") => void;
}) {
  const [prepOpen, setPrepOpen] = useState(false);
  const Icon = ICON[c];
  const href = safeHref(item.destination.url);
  const due = dueOf(item);
  const briefId = `prep-${item.ref.replace(/[^a-zA-Z0-9_-]/g, "")}`;
  const personal = c === "personal";
  return (
    <li className="py-3 first:pt-1 last:pb-1">
      <div className="flex items-start gap-3">
        <span
          className={cn(
            "mt-0.5 flex size-9 shrink-0 items-center justify-center rounded-full",
            personal ? "bg-primary/15 text-primary" : "bg-muted text-muted-foreground",
          )}
          aria-hidden="true"
        >
          <Icon className="size-4" />
        </span>
        <div className="min-w-0 flex-1 space-y-1">
          <p className="break-words text-sm font-medium text-foreground">{roleOf(item)}</p>
          <p className="flex items-center gap-1.5 break-words text-xs text-muted-foreground">
            <Building2 className="size-3.5 shrink-0" aria-hidden="true" />
            {item.employer ?? "Employer not named"}
          </p>
          <p className="text-xs text-muted-foreground">
            {statusOf(item, c)}
            {due ? <span className="text-foreground"> · {due}</span> : null}
          </p>
          {personal || (c === "technical_failure" && href) ? (
            <div className="space-y-1 pt-2">
              {href ? (
                <Button
                  asChild
                  variant={personal ? "default" : "outline"}
                  className="h-auto min-h-11 w-full max-w-full whitespace-normal rounded-full px-5 sm:w-auto"
                >
                  <a href={href} target="_blank" rel="noopener noreferrer">
                    {personal ? "Open assessment" : "Try it yourself"}
                    <ExternalLink className="ml-2 size-4" aria-hidden="true" />
                  </a>
                </Button>
              ) : null}
              {personal ? (
                <div className="flex flex-wrap items-center gap-x-4 text-sm">
                  {item.prep.length ? (
                    <button
                      type="button"
                      className="min-h-11 font-medium text-primary underline-offset-4 hover:underline"
                      aria-expanded={prepOpen}
                      aria-controls={briefId}
                      onClick={() => setPrepOpen((v) => !v)}
                    >
                      Prepare
                    </button>
                  ) : null}
                  {markable(item) ? (
                    <>
                      <button
                        type="button"
                        className="min-h-11 text-muted-foreground underline-offset-4 hover:text-foreground hover:underline disabled:opacity-50"
                        disabled={busy}
                        onClick={() => onMark(item.ref, "done")}
                      >
                        I've done it
                      </button>
                      <button
                        type="button"
                        className="min-h-11 text-muted-foreground underline-offset-4 hover:text-foreground hover:underline disabled:opacity-50"
                        disabled={busy}
                        onClick={() => onMark(item.ref, "not_needed")}
                      >
                        Not needed
                      </button>
                    </>
                  ) : null}
                </div>
              ) : null}
            </div>
          ) : null}
          {personal && prepOpen ? (
            <div
              id={briefId}
              className="mt-2 rounded-xl border border-border/60 bg-background/40 p-3"
            >
              <p className="text-xs font-medium text-foreground">How to get ready</p>
              <ul className="mt-1 list-disc space-y-1 pl-5 text-xs text-muted-foreground">
                {item.prep.map((line, i) => (
                  <li key={i}>{line}</li>
                ))}
              </ul>
              {item.destination.from === "portal_task" ? (
                <p className="mt-2 text-xs text-muted-foreground">
                  Sign in with your account for this employer; it is under your tasks.
                </p>
              ) : null}
            </div>
          ) : null}
        </div>
      </div>
    </li>
  );
}

const glass =
  "rounded-2xl border border-border/60 bg-card/60 text-card-foreground shadow-sm backdrop-blur-md";

/** The six groups. `only` limits it to some groups (Home's "Needs your attention" may show only "personal"). */
export function AssessmentsView({
  only,
  compact = false,
}: { only?: Category[]; compact?: boolean } = {}) {
  const qc = useQueryClient();
  const fetchCategories = useServerFn(listAssessmentCategories);
  const markDone = useServerFn(setAssessmentDone);
  const [busyId, setBusyId] = useState<string | null>(null);
  const q = useQuery({
    queryKey: ["assessment-categories"],
    refetchInterval: 120_000,
    queryFn: () => fetchCategories(),
  });

  async function handleMark(id: string, what: "done" | "not_needed") {
    if (
      what === "not_needed" &&
      !window.confirm("Set this assessment aside? You will not be reminded about it.")
    )
      return;
    setBusyId(id);
    try {
      const res = await markDone({ data: { id, what } });
      toast(res.said);
      await Promise.all([
        qc.invalidateQueries({ queryKey: ["assessment-categories"] }),
        qc.invalidateQueries({ queryKey: ["assessments"] }),
      ]);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not update this assessment.");
    } finally {
      setBusyId(null);
    }
  }

  if (q.isLoading) {
    return (
      <div
        className={cn(glass, "space-y-3 p-4")}
        aria-busy="true"
        aria-label="Loading your assessments"
      >
        {[0, 1, 2].map((i) => (
          <div key={i} className="h-10 rounded-lg bg-muted/60 motion-safe:animate-pulse" />
        ))}
      </div>
    );
  }
  if (q.isError) {
    return (
      <div role="alert" className={cn(glass, "flex flex-wrap items-center gap-3 p-4 text-sm")}>
        <AlertTriangle className="size-4 text-destructive" aria-hidden="true" />
        <span className="flex-1 text-foreground">We couldn't load your assessments.</span>
        <Button
          variant="outline"
          className="min-h-11 rounded-full"
          onClick={() => void q.refetch()}
        >
          Try again
        </Button>
      </div>
    );
  }
  const data = q.data;
  const groups = ORDER.filter((c) => !only || only.includes(c))
    .map((c) => ({ c, items: (data?.items ?? []).filter((i) => i.category === c) }))
    .filter((g) => g.items.length > 0);
  if (!groups.length) {
    return (
      <div className={cn(glass, "flex items-center gap-3 p-4 text-sm text-muted-foreground")}>
        <CheckCircle2 className="size-4" aria-hidden="true" />
        No assessments right now. We'll show them here the moment an employer sends one.
      </div>
    );
  }
  return (
    <div className="space-y-3">
      {groups.map(({ c, items }) => {
        const Icon = ICON[c];
        return (
          <details
            key={c}
            open={compact ? c === "personal" : OPEN_BY_DEFAULT.has(c)}
            className={cn(glass, "group")}
          >
            <summary className="flex min-h-12 cursor-pointer list-none items-center gap-3 px-4 py-3 [&::-webkit-details-marker]:hidden">
              <Icon
                className={cn(
                  "size-4 shrink-0",
                  c === "personal" ? "text-primary" : "text-muted-foreground",
                )}
                aria-hidden="true"
              />
              <span className="flex-1 text-sm font-semibold text-foreground">
                {data?.labels?.[c] ?? c}
              </span>
              <span
                className={cn(
                  "min-w-7 rounded-full px-2 py-0.5 text-center text-xs font-semibold",
                  c === "personal"
                    ? "bg-primary text-primary-foreground"
                    : "bg-muted text-muted-foreground",
                )}
              >
                {items.length}
              </span>
              <ChevronDown
                className="size-4 shrink-0 text-muted-foreground motion-safe:transition-transform group-open:rotate-180"
                aria-hidden="true"
              />
            </summary>
            <ul className="divide-y divide-border/60 px-4 pb-2">
              {items.map((item) => (
                <ItemRow
                  key={item.ref}
                  item={item}
                  c={c}
                  busy={busyId === item.ref}
                  onMark={handleMark}
                />
              ))}
            </ul>
          </details>
        );
      })}
    </div>
  );
}
