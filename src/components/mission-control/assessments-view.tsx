import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { AlertTriangle, Archive, CheckCircle2, ChevronDown, Clock, ExternalLink, RefreshCw, UserRound, type LucideIcon } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { listAssessmentCategories } from "@/lib/assesscat.functions";
import { setAssessmentDone } from "@/lib/assessments.functions";
import type { CategorizedItem } from "@/lib/assesscat.server";
import type { Category } from "@/lib/assesscat";

// ============================================================================
// assessments-view.tsx — gen/assess: the person's assessments in six groups,
// in plain words (listAssessmentCategories). The personal ones carry a short
// way to get ready and the direct link; everything else says what ApplyNow is
// doing or that nothing is needed. Semantic tokens only.
// ============================================================================

const ORDER: Category[] = ["personal", "auto_processing", "waiting_employer", "auto_completed", "technical_failure", "expired_duplicate"];
const OPEN_BY_DEFAULT = new Set<Category>(["personal", "auto_processing", "waiting_employer", "technical_failure"]);
const ICON: Record<Category, LucideIcon> = {
  personal: UserRound,
  auto_processing: RefreshCw,
  waiting_employer: Clock,
  auto_completed: CheckCircle2,
  technical_failure: AlertTriangle,
  expired_duplicate: Archive,
};
const NOTE: Record<Category, string> = {
  personal: "This one measures you, so only you can take it.",
  auto_processing: "ApplyNow is completing this from your verified answers.",
  waiting_employer: "Nothing needed from you.",
  auto_completed: "Completed by ApplyNow.",
  technical_failure: "We could not open or complete this automatically.",
  expired_duplicate: "Closed or already listed; nothing to do.",
};

const safeHref = (url: string | null | undefined) => (url && /^https?:\/\//i.test(url.trim()) ? url.trim() : null);

function dueLine(item: CategorizedItem) {
  if (item.due_at) {
    const ms = Date.parse(item.due_at);
    if (!Number.isNaN(ms)) return `Due ${new Date(ms).toLocaleDateString(undefined, { month: "short", day: "numeric" })}`;
  }
  return item.due_text ? `Due ${item.due_text}` : null;
}

function linkLabel(item: CategorizedItem) {
  if (item.destination.from === "portal_task") return "Open your candidate home";
  if (item.destination.from === "posting") return "Open the posting";
  return "Open assessment";
}

/** A record of the assessments table (not a portal stop or a stored email): the person can mark it done. */
const markable = (item: CategorizedItem) => !item.ref.startsWith("job:") && !item.ref.startsWith("mail:");

function ItemRow({ item, category, busy, onMark }: { item: CategorizedItem; category: Category; busy: boolean; onMark: (id: string, what: "done" | "not_needed") => void }) {
  const href = safeHref(item.destination.url);
  const due = dueLine(item);
  const note = category === "waiting_employer" && item.why === "optional_survey" ? "An optional feedback survey; skipping it does not affect your application." : NOTE[category];
  return (
    <li className="space-y-2 rounded-md border border-border bg-card p-3 text-card-foreground">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h4 className="min-w-0 break-words text-sm font-medium">{item.what}</h4>
        {due ? <span className="text-xs text-muted-foreground">{due}</span> : null}
      </div>
      <p className="text-xs text-muted-foreground">{note}</p>
      {category === "personal" && item.destination.from === "portal_task" ? (
        <p className="text-xs text-muted-foreground">Sign in with your account for this employer; the assessment is waiting under your tasks.</p>
      ) : null}
      {category === "personal" && item.prep.length ? (
        <div className="space-y-1">
          <p className="text-xs font-medium">How to get ready</p>
          <ul className="list-disc space-y-1 pl-5 text-xs text-muted-foreground">
            {item.prep.map((line, i) => (
              <li key={i}>{line}</li>
            ))}
          </ul>
        </div>
      ) : null}
      {(category === "personal" || category === "technical_failure") && href ? (
        <div className="flex flex-wrap gap-2">
          <Button asChild variant={category === "personal" ? "default" : "outline"} className="h-auto min-h-11 max-w-full whitespace-normal">
            <a href={href} target="_blank" rel="noopener noreferrer">
              {category === "personal" ? linkLabel(item) : "Open it yourself"}
              <ExternalLink className="ml-2 size-4" aria-hidden="true" />
            </a>
          </Button>
          {category === "personal" && markable(item) ? (
            <>
              <Button variant="outline" className="min-h-11" disabled={busy} onClick={() => onMark(item.ref, "done")}>
                I've done it
              </Button>
              <Button variant="ghost" className="min-h-11" disabled={busy} onClick={() => onMark(item.ref, "not_needed")}>
                Not needed
              </Button>
            </>
          ) : null}
        </div>
      ) : null}
    </li>
  );
}

/** The six groups. `only` limits it to some groups (Home's "Needs your attention" may show only "personal"). */
export function AssessmentsView({ only, compact = false }: { only?: Category[]; compact?: boolean } = {}) {
  const qc = useQueryClient();
  const fetchCategories = useServerFn(listAssessmentCategories);
  const markDone = useServerFn(setAssessmentDone);
  const [busyId, setBusyId] = useState<string | null>(null);
  const q = useQuery({ queryKey: ["assessment-categories"], refetchInterval: 120_000, queryFn: () => fetchCategories() });

  async function handleMark(id: string, what: "done" | "not_needed") {
    if (what === "not_needed" && !window.confirm("Set this assessment aside? You will not be reminded about it.")) return;
    setBusyId(id);
    try {
      const res = await markDone({ data: { id, what } });
      toast(res.said);
      await Promise.all([qc.invalidateQueries({ queryKey: ["assessment-categories"] }), qc.invalidateQueries({ queryKey: ["assessments"] })]);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not update this assessment.");
    } finally {
      setBusyId(null);
    }
  }

  if (q.isLoading) {
    return (
      <div className="py-6 text-sm text-muted-foreground" aria-busy="true">
        Loading your assessments…
      </div>
    );
  }
  if (q.isError) {
    return (
      <div role="alert" className="flex flex-wrap items-center gap-3 rounded-md border border-destructive/50 px-3 py-2 text-sm text-destructive">
        <span>We could not load your assessments.</span>
        <Button variant="outline" className="min-h-11" onClick={() => void q.refetch()}>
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
    return <div className="rounded-md border border-dashed border-border px-3 py-6 text-sm text-muted-foreground">No assessments yet.</div>;
  }
  return (
    <div className="space-y-3">
      {groups.map(({ c, items }) => {
        const Icon = ICON[c];
        const label = data?.labels?.[c] ?? c;
        return (
          <details key={c} open={compact ? c === "personal" : OPEN_BY_DEFAULT.has(c)} className="group rounded-md border border-border bg-background">
            <summary className="flex min-h-11 cursor-pointer list-none items-center gap-3 px-3 py-2 text-sm font-medium text-foreground [&::-webkit-details-marker]:hidden">
              <Icon className={c === "personal" ? "size-4 shrink-0 text-primary" : "size-4 shrink-0 text-muted-foreground"} aria-hidden="true" />
              <span className="flex-1">{label}</span>
              <span className="rounded-full bg-muted px-2 py-0.5 text-xs text-muted-foreground">{items.length}</span>
              <ChevronDown className="size-4 shrink-0 text-muted-foreground motion-safe:transition-transform group-open:rotate-180" aria-hidden="true" />
            </summary>
            <ul className="space-y-2 px-3 pb-3">
              {items.map((item) => (
                <ItemRow key={item.ref} item={item} category={c} busy={busyId === item.ref} onMark={handleMark} />
              ))}
            </ul>
          </details>
        );
      })}
    </div>
  );
}
