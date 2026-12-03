import { SetAsideApplications } from "@/components/mission-control/assess-never-show";
import { useState } from "react";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useInfiniteQuery, useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import {
  BriefcaseBusiness,
  ChevronDown,
  ChevronRight,
  CircleHelp,
  ExternalLink,
} from "lucide-react";

import {
  Cursor,
  Empty,
  ErrorLine,
  withQueryTimeout,
} from "@/components/mission-control/async-state";
import { JobDetailMeta } from "@/components/mission-control/job-detail-meta";
import { PageHeader } from "@/components/mission-control/page-header";
import { ResolveAllCard } from "@/components/mission-control/resolve-all-card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { relTime, useRealtimeInvalidate } from "@/hooks/use-mission-control";
import { listApplications } from "@/lib/applications.functions";
import { STAGE_ORDER, STAGE_WORDS, stageOf, type AppStage } from "@/lib/appstatus";
import { getHomeStats } from "@/lib/homestats.functions";
import { getResolveStatus } from "@/lib/resolveall.functions";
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

const PAGE = 50;

const TONE: Record<AppStage, string> = {
  awaiting: "border-border bg-muted text-foreground",
  confirmed: "border-primary/50 bg-accent text-primary",
  more_info: "border-warning/60 bg-warning/15 text-warning",
  interview: "border-success/50 bg-success/15 text-success",
  offer: "border-success/50 bg-success/15 text-success",
  not_selected: "border-border bg-muted text-muted-foreground",
};

function ApplicationsPage() {
  useRealtimeInvalidate("jobs", [["applications"], ["home-stats-all"]]);
  const navigate = useNavigate();
  const [filter, setFilter] = useState<AppStage | "all">("all");
  const [open, setOpen] = useState<string | null>(null);
  const load = useServerFn(listApplications);
  const loadStats = useServerFn(getHomeStats);
  const loadResolve = useServerFn(getResolveStatus);

  // The same numbers Home shows (all time), from the same server function.
  const stats = useQuery({
    queryKey: ["home-stats-all"],
    queryFn: () =>
      withQueryTimeout(
        loadStats({ data: { range: "all", tzOffsetMinutes: new Date().getTimezoneOffset() } }),
      ),
    staleTime: 30_000,
  });
  const resolve = useQuery({
    queryKey: ["resolve-status"],
    queryFn: () => loadResolve(),
    staleTime: 30_000,
  });
  const list = useInfiniteQuery({
    queryKey: ["applications", filter],
    queryFn: ({ pageParam }) =>
      withQueryTimeout(load({ data: { stage: filter, offset: pageParam, limit: PAGE } })),
    initialPageParam: 0,
    getNextPageParam: (last) => last.next,
    staleTime: 30_000,
  });
  const first = list.data?.pages[0];
  const counts = first?.counts;
  const all = counts ? STAGE_ORDER.reduce((n, s) => n + counts[s], 0) : null;
  const rows = (list.data?.pages ?? []).flatMap((p) => p.rows);
  const waiting = resolve.data?.waitingPostings ?? 0;
  const a = stats.data?.applications;

  return (
    <div className="page-stack">
      <PageHeader
        title="Applications"
        description="Every application ApplyNow sent for you, and where it stands."
      />

      <section aria-label="Summary" className="grid grid-cols-3 gap-3">
        <Tile
          label="Applications"
          value={a ? a.submitted : null}
          note={a ? `${a.confirmed.toLocaleString()} confirmed` : null}
        />
        <Tile label="Interviews" value={stats.data ? stats.data.employer.interviews : null} />
        <Tile label="Offers" value={stats.data ? stats.data.employer.offers : null} />
      </section>
      {stats.error ? <ErrorLine error={stats.error} onRetry={() => void stats.refetch()} /> : null}

      {waiting > 0 ? (
        <Link
          to="/review"
          className="glass flex min-h-14 items-center gap-3 rounded-2xl px-4 py-3 transition-colors duration-200 hover:bg-accent"
        >
          <CircleHelp className="size-5 shrink-0 text-warning" aria-hidden="true" />
          <span className="min-w-0 flex-1 text-sm">
            <span className="font-medium">
              {waiting.toLocaleString()} jobs are waiting on your answers.
            </span>{" "}
            <span className="text-muted-foreground">They have not been sent yet.</span>
          </span>
          <span className="inline-flex shrink-0 items-center gap-1 text-sm font-medium text-primary">
            Answer them <ChevronRight className="size-4" aria-hidden="true" />
          </span>
        </Link>
      ) : null}

      <ResolveAllCard onOpenItem={() => void navigate({ to: "/review" })} />

      <div
        role="group"
        aria-label="Show"
        className="scroll-fade-x -mx-4 flex gap-2 overflow-x-auto px-4 pb-1 pr-10"
      >
        <Chip active={filter === "all"} onClick={() => setFilter("all")}>
          All{all !== null ? ` (${all.toLocaleString()})` : ""}
        </Chip>
        {STAGE_ORDER.map((s) => (
          <Chip key={s} active={filter === s} onClick={() => setFilter(s)}>
            {STAGE_WORDS[s]}
            {counts ? ` (${counts[s].toLocaleString()})` : ""}
          </Chip>
        ))}
      </div>

      {list.isPending ? (
        <Cursor />
      ) : list.error ? (
        <ErrorLine error={list.error} onRetry={() => void list.refetch()} />
      ) : rows.length === 0 ? (
        <Empty>
          <span className="flex items-start gap-3">
            <BriefcaseBusiness className="mt-0.5 size-5 shrink-0" aria-hidden="true" />
            <span>
              {filter === "all"
                ? "No applications sent yet. When ApplyNow sends one it appears here with its status in plain words."
                : "None right now."}
            </span>
          </span>
        </Empty>
      ) : (
        <ul className="space-y-3">
          {rows.map((row) => {
            const stage = stageOf(row) ?? "awaiting";
            const expanded = open === row.id;
            const when =
              stage === "confirmed" && row.confirmed_at
                ? `Confirmed ${relTime(row.confirmed_at)}`
                : row.applied_at
                  ? `Sent ${relTime(row.applied_at)}`
                  : null;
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
                      {when ? <span className="text-xs text-muted-foreground">{when}</span> : null}
                    </span>
                  </span>
                  <ChevronDown
                    className={cn(
                      "mt-1 size-4 shrink-0 self-center text-muted-foreground transition-transform duration-200",
                      expanded && "rotate-180",
                    )}
                    aria-hidden="true"
                  />
                </button>
                {expanded ? (
                  <div className="space-y-3 border-t border-border p-4 text-sm">
                    <JobDetailMeta jobId={row.id} />
                    <a
                      href={row.apply_url ?? row.url}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex min-h-11 items-center gap-2 rounded-xl border border-input bg-muted px-4"
                    >
                      View the posting <ExternalLink className="size-4" aria-hidden="true" />
                    </a>
                  </div>
                ) : null}
              </li>
            );
          })}
        </ul>
      )}
      {list.hasNextPage ? (
        <Button
          type="button"
          variant="outline"
          className="self-center"
          disabled={list.isFetchingNextPage}
          onClick={() => void list.fetchNextPage()}
        >
          {list.isFetchingNextPage ? "Loading…" : "Show more"}
        </Button>
      ) : null}

      <p className="text-sm text-muted-foreground">
        Looking for every job ApplyNow found, including ones not applied to?{" "}
        <Link to="/jobs" className="text-primary underline underline-offset-4">
          See all jobs found
        </Link>
      </p>

      <section className="glass-card space-y-3 p-5" aria-labelledby="set-aside-title">
        <h2 id="set-aside-title" className="type-section">Set aside</h2>
        <p className="text-sm text-muted-foreground">
          Applications set aside because the employer requires a test you must take yourself. Reopen any of them.
        </p>
        <SetAsideApplications />
      </section>
    </div>
  );
}

function Tile({
  label,
  value,
  note,
}: {
  label: string;
  value: number | null;
  note?: string | null;
}) {
  return (
    <div className="glass rounded-3xl p-4 md:p-5">
      <div className="text-sm text-muted-foreground">{label}</div>
      <div className="type-stat mt-2">{value === null ? "…" : value.toLocaleString()}</div>
      {note ? <div className="mt-2 text-xs text-muted-foreground">{note}</div> : null}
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
