import { createFileRoute, Link } from "@tanstack/react-router";
import {
  BriefcaseBusiness,
  ChevronRight,
  CircleHelp,
  FileText,
  ListChecks,
  Search,
  ShieldCheck,
  SlidersHorizontal,
  UserRound,
  UsersRound,
} from "lucide-react";
import type { ComponentType, ReactNode } from "react";

import { AssessAutoChoice } from "@/components/onboarding/assess-auto-choice";
import { ConsentAllChoice } from "@/components/onboarding/consent-all-choice";
import { WorkStyleChoice } from "@/components/onboarding/work-style-choice";
import { PageHeader } from "@/components/mission-control/page-header";
import { SettingsSection } from "@/components/mission-control/settings-controls";
import {
  EmploymentStatementsCard,
  StandingDefaultsCard,
} from "@/components/mission-control/employment-statements-card";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { getActivity } from "@/lib/journey.functions";

export const Route = createFileRoute("/_authenticated/profile")({
  head: () => ({
    meta: [
      { title: "Profile · ApplyNow" },
      {
        name: "description",
        content: "Your contact details, resume, work history and the answers ApplyNow uses.",
      },
      { property: "og:title", content: "Profile · ApplyNow" },
      {
        property: "og:description",
        content: "Your contact details, resume, work history and the answers ApplyNow uses.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: ProfilePage,
});

function ProfilePage() {
  // The same read the app shell makes, so the count matches Home's.
  const loadActivity = useServerFn(getActivity);
  const needing = useQuery({
    queryKey: ["activity"],
    queryFn: () => loadActivity({ data: { days: 14, limit: 100 } }),
    refetchInterval: 60_000,
  });
  const open = needing.data?.counts.question ?? 0;
  return (
    <div className="page-stack">
      <PageHeader
        title="Profile"
        description="What ApplyNow knows about you. It only ever uses what is here, and never guesses."
      />

      <Group id="contact" icon={UserRound} title="Contact details">
        <SettingsSection name="contact" />
      </Group>

      <Group id="resume" icon={FileText} title="Resume">
        <SettingsSection name="resume" />
      </Group>

      <Group id="work" icon={BriefcaseBusiness} title="Work history">
        <SettingsSection name="work" />
      </Group>

      <Group id="employment-statements" icon={UsersRound} title="Employment history statements">
        <EmploymentStatementsCard />
      </Group>

      <Group id="standing-answers" icon={ShieldCheck} title="Standing answers">
        <ConsentAllChoice className="glass rounded-2xl p-4" />
        <AssessAutoChoice className="glass rounded-2xl p-4" />
        <WorkStyleChoice className="glass rounded-2xl p-4" />
        <StandingDefaultsCard />
      </Group>

      <Group id="answers" icon={ListChecks} title="Answers on file">
        <p className="text-sm text-muted-foreground">
          The answers ApplyNow reuses on application forms. Questions only you can answer wait for
          you; nothing personal or legal is ever guessed.
        </p>
        <div className="space-y-3">
          <Row
            to="/review"
            icon={CircleHelp}
            label="Questions waiting for you"
            note={
              needing.isPending
                ? "…"
                : needing.isError
                  ? "Count unavailable"
                  : open > 0
                    ? `${open} to answer`
                    : "Nothing waiting"
            }
          />
          <Row
            to="/answers"
            icon={ListChecks}
            label="All saved answers"
            note="See and change what is on file"
          />
        </div>
      </Group>

      <Group id="preferences" icon={SlidersHorizontal} title="Preferences">
        <div className="space-y-3">
          <Link
            to="/settings"
            search={{ section: "search" }}
            className="glass flex min-h-14 items-center gap-3 rounded-2xl px-4 py-3 transition-colors duration-200 hover:bg-accent"
          >
            <Search className="size-5 shrink-0 text-primary" aria-hidden="true" />
            <span className="min-w-0 flex-1">
              <span className="block text-sm font-medium">Search preferences</span>
              <span className="block text-xs text-muted-foreground">
                The jobs, places and companies you want
              </span>
            </span>
            <ChevronRight className="size-4 text-muted-foreground" aria-hidden="true" />
          </Link>
          <Row
            to="/interviews"
            icon={SlidersHorizontal}
            label="When you can interview"
            note="Your available times and how far ahead"
          />
        </div>
      </Group>
    </div>
  );
}

function Group({
  id,
  icon: Icon,
  title,
  children,
}: {
  id: string;
  icon: ComponentType<{ className?: string }>;
  title: string;
  children: ReactNode;
}) {
  return (
    <section id={id} aria-labelledby={`${id}-title`} className="space-y-3 scroll-mt-20">
      <h2 id={`${id}-title`} className="type-section flex items-center gap-2">
        <Icon className="size-5 text-primary" aria-hidden="true" />
        {title}
      </h2>
      {children}
    </section>
  );
}

function Row({
  to,
  icon: Icon,
  label,
  note,
}: {
  to: "/review" | "/answers" | "/interviews";
  icon: ComponentType<{ className?: string }>;
  label: string;
  note: string;
}) {
  return (
    <Link
      to={to}
      className="glass flex min-h-14 items-center gap-3 rounded-2xl px-4 py-3 transition-colors duration-200 hover:bg-accent"
    >
      <Icon className="size-5 shrink-0 text-primary" aria-hidden="true" />
      <span className="min-w-0 flex-1">
        <span className="block text-sm font-medium">{label}</span>
        <span className="block text-xs text-muted-foreground">{note}</span>
      </span>
      <ChevronRight className="size-4 text-muted-foreground" aria-hidden="true" />
    </Link>
  );
}
