import { useMemo, useState } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { BriefcaseBusiness, ChevronDown, ExternalLink } from "lucide-react";

import {
  Cursor,
  Empty,
  ErrorLine,
  withQueryTimeout,
} from "@/components/mission-control/async-state";
import { JobDetailMeta } from "@/components/mission-control/job-detail-meta";
import { PageHeader } from "@/components/mission-control/page-header";
import { Badge } from "@/components/ui/badge";
import { supabase } from "@/integrations/supabase/client";
import { relTime, useRealtimeInvalidate } from "@/hooks/use-mission-control";
import {
  APPLICATIONS_FILTER,
  HELP_WORDS,
  STAGE_ORDER,
  STAGE_WORDS,
  isApplication,
  stageOf,
  type AppStage,
} from "@/lib/appstatus";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/_authenticated/applications")({
  head: () => ({
    meta: [
      { title: "Applications · ApplyNow" },
      {
        name: "description",
        content: "Every application ApplyNow sent for you, and where each one stands.",
      },
      { property: "og:title", content: "Applications · ApplyNow" },
      {
        property: "og:description",
        content: "Every application ApplyNow sent for you, and where each one stands.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: ApplicationsPage,
});

const LIMIT = 500;
const COLUMNS =
  "id,title,company,status,applied_at,confirm_state,confirmed_at,help_reason,location,remote,url,apply_url,updated_at";
type Row = {
  id: string;
  title: string;
  company: string | null;
  status: string;
  applied_at: string | null;
  confirm_state: string | null;
  confirmed_at: string | null;
  help_reason: string | null;
  location: string | null;
  remote: boolean | null;
  url: string;
  apply_url: string | null;
  updated_at: string | null;
};

const TONE: Record<AppStage, string> = {
  needs_you: "border-warning/60 bg-warning/15 text-warning",
  awaiting: "border-border bg-muted text-foreground",
  confirmed: "border-primary/50 bg-accent text-primary",
  interview: "border-success/50 bg-success/15 text-success",
  offer: "border-success/50 bg-success/15 text-success",
  not_selected: "border-border bg-muted text-muted-foreground",
};

function ApplicationsPage() {
  useRealtimeInvalidate("jobs", [["applications"]]);
  const [filter, setFilter] = useState<AppStage | "all">("all");
  const [open, setOpen] = useState<string | null>(null);
  const q = useQuery({
    queryKey: ["applications"],
    queryFn: async (): Promise<Row[]> => {
      const { data, error } = await withQueryTimeout(
        Promise.resolve(
          supabase
            .from("jobs")
            .select(COLUMNS)
            .or(APPLICATIONS_FILTER)
            .order("updated_at", { ascending: false, nullsFirst: false })
            .limit(LIMIT),
        ),
      );
      if (error) throw error;
      return (data ?? []) as unknown as Row[];
    },
    staleTime: 30_000,
  });

  const placed = useMemo(
    () =>
      (q.data ?? [])
        .map((r) => ({ row: r, stage: stageOf(r) }))
        .filter((x): x is { row: Row; stage: AppStage } => x.stage !== null),
    [q.data],
  );
  const counts = useMemo(() => {
    const c: Record<AppStage, number> = {
      needs_you: 0,
      awaiting: 0,
      confirmed: 0,
      interview: 0,
      offer: 0,
      not_selected: 0,
    };
    for (const p of placed) c[p.stage] += 1;
    return c;
  }, [placed]);
  const sent = placed.filter((p) => isApplication(p.stage)).length;
  const shown = filter === "all" ? placed : placed.filter((p) => p.stage === filter);
  const capped = (q.data?.length ?? 0) >= LIMIT;

  return (
    <div className="page-stack">
      <PageHeader
        title="Applications"
        description="Every application sent for you and where it stands. Attempts that did not go through are never counted here."
      />

      {q.isPending ? (
        <Cursor />
      ) : q.error ? (
        <ErrorLine error={q.error} onRetry={() => void q.refetch()} />
      ) : (
        <>
          <section aria-label="Summary" className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <Tile
              label="Applications sent"
              value={sent}
              note={capped ? `of your latest ${LIMIT}` : undefined}
            />
            <Tile
              label="Confirmed by employer"
              value={counts.confirmed + counts.interview + counts.offer}
            />
            <Tile label="Interviews" value={counts.interview} />
            <Tile label="Offers" value={counts.offer} />
          </section>

          <div
            role="group"
            aria-label="Show"
            className="-mx-4 flex gap-2 overflow-x-auto px-4 pb-1"
          >
            <Chip active={filter === "all"} onClick={() => setFilter("all")}>
              All ({placed.length})
            </Chip>
            {STAGE_ORDER.map((s) => (
              <Chip key={s} active={filter === s} onClick={() => setFilter(s)}>
                {STAGE_WORDS[s]} ({counts[s]})
              </Chip>
            ))}
          </div>

          {placed.length === 0 ? (
            <Empty>
              <span className="flex items-start gap-3">
                <BriefcaseBusiness className="mt-0.5 size-5 shrink-0" aria-hidden="true" />
                <span>
                  No applications yet. When ApplyNow sends one it appears here with its status in
                  plain words.{" "}
                  <Link to="/dashboard" className="text-primary underline underline-offset-4">
                    Go to Home
                  </Link>{" "}
                  to start.
                </span>
              </span>
            </Empty>
          ) : shown.length === 0 ? (
            <Empty>Nothing here right now.</Empty>
          ) : (
            <ul className="space-y-3">
              {shown.map(({ row, stage }) => {
                const expanded = open === row.id;
                const when =
                  stage === "confirmed" && row.confirmed_at
                    ? `Confirmed ${relTime(row.confirmed_at)}`
                    : row.applied_at
                      ? `Sent ${relTime(row.applied_at)}`
                      : row.updated_at
                        ? `Updated ${relTime(row.updated_at)}`
                        : null;
                const needsQuestion =
                  stage === "needs_you" &&
                  ["incomplete", "unknown_question", "private_detail"].includes(
                    String(row.help_reason),
                  );
                return (
                  <li key={row.id} className="glass rounded-2xl">
                    <button
                      type="button"
                      aria-expanded={expanded}
                      onClick={() => setOpen(expanded ? null : row.id)}
                      className="flex min-h-16 w-full items-start gap-3 rounded-2xl p-4 text-left"
                    >
                      <span className="min-w-0 flex-1 space-y-1">
                        <span className="block truncate font-medium">{row.title}</span>
                        <span className="block truncate text-sm text-muted-foreground">
                          {[row.company, row.remote ? "Remote" : row.location]
                            .filter(Boolean)
                            .join(" · ") || "Employer not named"}
                        </span>
                        <span className="flex flex-wrap items-center gap-2 pt-1">
                          <Badge variant="outline" className={cn("whitespace-nowrap", TONE[stage])}>
                            {STAGE_WORDS[stage]}
                          </Badge>
                          {when ? (
                            <span className="text-xs text-muted-foreground">{when}</span>
                          ) : null}
                        </span>
                      </span>
                      <span className="flex shrink-0 items-center self-center">
                        <ChevronDown
                          className={cn(
                            "size-4 text-muted-foreground transition-transform duration-200",
                            expanded && "rotate-180",
                          )}
                          aria-hidden="true"
                        />
                      </span>
                    </button>
                    {expanded ? (
                      <div className="space-y-3 border-t border-border p-4 text-sm">
                        {stage === "needs_you" ? (
                          <p className="text-warning">
                            {HELP_WORDS[String(row.help_reason)] ?? "This one is waiting on you."}
                          </p>
                        ) : null}
                        <JobDetailMeta jobId={row.id} />
                        <div className="flex flex-wrap gap-3">
                          {needsQuestion ? (
                            <Link
                              to="/review"
                              className="inline-flex min-h-11 items-center rounded-xl bg-primary px-4 font-medium text-primary-foreground"
                            >
                              Answer the question
                            </Link>
                          ) : null}
                          <a
                            href={row.apply_url ?? row.url}
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex min-h-11 items-center gap-2 rounded-xl border border-input bg-muted px-4"
                          >
                            View the posting <ExternalLink className="size-4" aria-hidden="true" />
                          </a>
                        </div>
                      </div>
                    ) : null}
                  </li>
                );
              })}
            </ul>
          )}
          {capped ? (
            <p className="text-xs text-muted-foreground">Showing your latest {LIMIT}.</p>
          ) : null}
        </>
      )}

      <p className="text-sm text-muted-foreground">
        Looking for every job ApplyNow found, including ones not applied to?{" "}
        <Link to="/jobs" className="text-primary underline underline-offset-4">
          See all jobs found
        </Link>
      </p>
    </div>
  );
}

function Tile({ label, value, note }: { label: string; value: number; note?: string | undefined }) {
  return (
    <div className="glass rounded-2xl p-4">
      <div className="text-2xl font-semibold tabular-nums">{value.toLocaleString()}</div>
      <div className="text-sm text-muted-foreground">{label}</div>
      {note ? <div className="text-xs text-muted-foreground">{note}</div> : null}
    </div>
  );
}

function Chip({
  active,
  onClick,
  children,
}: {
  active: boolean;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      aria-pressed={active}
      onClick={onClick}
      className={cn(
        "min-h-11 shrink-0 whitespace-nowrap rounded-full border px-4 text-sm transition-colors duration-200",
        active
          ? "border-primary bg-primary text-primary-foreground"
          : "border-input bg-muted text-foreground hover:bg-accent",
      )}
    >
      {children}
    </button>
  );
}
