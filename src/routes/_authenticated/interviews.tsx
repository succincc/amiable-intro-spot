import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { CalendarClock, ChevronRight, Mail, MapPin, Mic, Phone, Video } from "lucide-react";
import type { ComponentType } from "react";

import {
  Cursor,
  Empty,
  ErrorLine,
  withQueryTimeout,
} from "@/components/mission-control/async-state";
import { PageHeader } from "@/components/mission-control/page-header";
import { SettingsSection } from "@/components/mission-control/settings-controls";
import { relTime } from "@/hooks/use-mission-control";
import { listInbox } from "@/lib/inbox.functions";
import { getActivity } from "@/lib/journey.functions";

export const Route = createFileRoute("/_authenticated/interviews")({
  head: () => ({
    meta: [
      { title: "Interviews · ApplyNow" },
      {
        name: "description",
        content:
          "Interviews on your calendar, interview requests from employers, and when you are free.",
      },
      { property: "og:title", content: "Interviews · ApplyNow" },
      {
        property: "og:description",
        content:
          "Interviews on your calendar, interview requests from employers, and when you are free.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: InterviewsPage,
});

const KIND: Record<string, { label: string; icon: ComponentType<{ className?: string }> }> = {
  in_person: { label: "In person", icon: MapPin },
  phone: { label: "Phone", icon: Phone },
  virtual: { label: "Video", icon: Video },
};

function when(start: string, end: string) {
  const s = new Date(start);
  const e = new Date(end);
  const day = s.toLocaleDateString(undefined, { weekday: "long", month: "long", day: "numeric" });
  const t = (d: Date) => d.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });
  return `${day}, ${t(s)} to ${t(e)}`;
}

function InterviewsPage() {
  const loadActivity = useServerFn(getActivity);
  const loadInbox = useServerFn(listInbox);
  // The same read the app shell makes (one cache entry).
  const activity = useQuery({
    queryKey: ["activity"],
    queryFn: () => loadActivity({ data: { days: 14, limit: 100 } }),
    refetchInterval: 60_000,
  });
  const requests = useQuery({
    queryKey: ["inbox", "interview", "interviews-page"],
    queryFn: () =>
      withQueryTimeout(loadInbox({ data: { category: "interview", offset: 0, limit: 20 } })),
    staleTime: 30_000,
  });
  const booked = activity.data?.booked ?? [];

  return (
    <div className="page-stack">
      <PageHeader
        title="Interviews"
        description="Interviews on your calendar, requests from employers, and the times you are free."
      />

      <section aria-labelledby="booked-title" className="space-y-3">
        <h2 id="booked-title" className="type-section">
          On your calendar
        </h2>
        {activity.isPending ? (
          <Cursor />
        ) : activity.error ? (
          <ErrorLine error={activity.error} onRetry={() => void activity.refetch()} />
        ) : booked.length === 0 ? (
          <Empty>
            <span className="flex items-start gap-3">
              <CalendarClock className="mt-0.5 size-5 shrink-0" aria-hidden="true" />
              No interviews booked yet. When an employer confirms a time, it appears here.
            </span>
          </Empty>
        ) : (
          <ul className="space-y-3">
            {booked.map((b) => {
              const k = b.kind ? KIND[b.kind] : undefined;
              const Icon = k?.icon ?? CalendarClock;
              return (
                <li
                  key={`${b.start}-${b.jobId ?? ""}`}
                  className="glass flex items-start gap-3 rounded-2xl p-4"
                >
                  <span
                    className="flex size-11 shrink-0 items-center justify-center rounded-xl bg-accent text-primary"
                    aria-hidden="true"
                  >
                    <Icon className="size-5" />
                  </span>
                  <span className="min-w-0 flex-1 space-y-1">
                    <span className="block font-medium">
                      {b.title ?? "Interview"}
                      {b.employer ? ` · ${b.employer}` : ""}
                    </span>
                    <span className="block text-sm text-muted-foreground">
                      {when(b.start, b.end)}
                    </span>
                    {k ? (
                      <span className="block text-xs text-muted-foreground">{k.label}</span>
                    ) : null}
                  </span>
                </li>
              );
            })}
          </ul>
        )}
      </section>

      <section aria-labelledby="requests-title" className="space-y-3">
        <div className="flex items-center justify-between gap-3">
          <h2 id="requests-title" className="type-section">
            Interview requests
          </h2>
          <Link
            to="/inbox"
            className="inline-flex min-h-11 items-center gap-1 text-sm text-primary"
          >
            Open Inbox <ChevronRight className="size-4" aria-hidden="true" />
          </Link>
        </div>
        {requests.isPending ? (
          <Cursor />
        ) : requests.error ? (
          <ErrorLine error={requests.error} onRetry={() => void requests.refetch()} />
        ) : (requests.data?.rows.length ?? 0) === 0 ? (
          <Empty>No interview requests in your email yet.</Empty>
        ) : (
          <ul className="glass divide-y divide-border overflow-hidden rounded-2xl">
            {requests.data!.rows.map((r) => (
              <li key={r.id} className="flex items-start gap-3 p-4">
                <Mail className="mt-0.5 size-5 shrink-0 text-primary" aria-hidden="true" />
                <span className="min-w-0 flex-1">
                  <span className={`block truncate ${r.is_read ? "" : "font-semibold"}`}>
                    {r.subject || "(no subject)"}
                  </span>
                  <span className="block truncate text-sm text-muted-foreground">
                    {[
                      r.company ?? r.from_addr,
                      r.received_at ? relTime(r.received_at) : null,
                      r.replied_at ? "Replied" : null,
                    ]
                      .filter(Boolean)
                      .join(" · ")}
                  </span>
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section aria-labelledby="free-title" className="space-y-3">
        <h2 id="free-title" className="type-section">
          When you can interview
        </h2>
        <p className="text-sm text-muted-foreground">
          Replies to interview requests only offer times from inside these windows, and never the
          same hour to two employers.
        </p>
        <SettingsSection name="interview-availability" />
      </section>

      <Link
        to="/practice"
        className="glass flex min-h-14 items-center gap-3 rounded-2xl px-4 py-3 transition-colors duration-200 hover:bg-accent"
      >
        <Mic className="size-5 shrink-0 text-primary" aria-hidden="true" />
        <span className="min-w-0 flex-1">
          <span className="block text-sm font-medium">Practice for an interview</span>
          <span className="block text-xs text-muted-foreground">
            A practice interviewer for the job you are interviewing for
          </span>
        </span>
        <ChevronRight className="size-4 text-muted-foreground" aria-hidden="true" />
      </Link>
    </div>
  );
}
