import { useEffect, useState, type ComponentType } from "react";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { Bell, ChevronLeft, ChevronRight, Info, PhoneCall, PlayCircle, Search, Shield, Sparkles, UserRound } from "lucide-react";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { withQueryTimeout } from "@/components/mission-control/async-state";
import { ConnectedIntelligence } from "@/components/mission-control/connected-intelligence";
import { PageHeader } from "@/components/mission-control/page-header";
import { ProductIntro } from "@/components/mission-control/product-intro";
import { SettingsSection } from "@/components/mission-control/settings-controls";
import { ConnectedAccountsCard } from "@/components/mission-control/connected-accounts-card";
import { NeverShowAssessmentsRow } from "@/components/mission-control/assess-never-show";
import { cn } from "@/lib/utils";
import { getJourney } from "@/lib/journey.functions";
export const Route = createFileRoute("/_authenticated/settings")({
  validateSearch: (search: Record<string, unknown>) => ({
    ...(typeof search["gmail"] === "string" ? { gmail: search["gmail"] } : {}),
    ...(typeof search["detail"] === "string" ? { detail: search["detail"] } : {}),
    ...(typeof search["section"] === "string" ? { section: search["section"] } : {}),
  }),
  head: () => ({
    meta: [
      { title: "Settings · ApplyNow" },
      { name: "description", content: "Your account, search preferences, notifications and more." },
      { property: "og:title", content: "Settings · ApplyNow" },
      { property: "og:description", content: "Your account, search preferences, notifications and more." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: Settings,
});

type SectionKey = "account" | "search" | "connected" | "notifications" | "calling" | "about" | "administration";
const SECTIONS: Array<{ key: SectionKey; label: string; note: string; icon: ComponentType<{ className?: string }>; owner?: true }> = [
  { key: "account", label: "Account", note: "Email connection, employer sign-ins, your data", icon: UserRound },
  { key: "search", label: "Search preferences", note: "Jobs, places, companies", icon: Search },
  { key: "connected", label: "Connected Intelligence", note: "Optional AI of your own", icon: Sparkles },
  { key: "notifications", label: "Notifications", note: "What ApplyNow tells you, and how", icon: Bell },
  { key: "calling", label: "Calling", note: "Optional phone calls", icon: PhoneCall },
  { key: "about", label: "About", note: "The introduction, the technology", icon: Info },
  { key: "administration", label: "Administration", note: "Owner only", icon: Shield, owner: true },
];

function Settings() {
  const search = Route.useSearch();
  const { access } = Route.useRouteContext();
  const isOwner = access === "owner";
  const navigate = Route.useNavigate();
  const rootNavigate = useNavigate();
  const loadJourney = useServerFn(getJourney);
  const journey = useQuery({
    queryKey: ["journey"],
    queryFn: () => withQueryTimeout(loadJourney()),
    staleTime: 30_000,
    refetchInterval: 60_000,
    refetchOnWindowFocus: false,
  });
  const [gmailBanner, setGmailBanner] = useState<{ ok: boolean; text: string } | null>(null);
  useEffect(() => {
    if (search.gmail === undefined && search.detail === undefined) return;
    if (journey.isPending) return;
    if (journey.data && !journey.data.running) {
      void rootNavigate({
        to: "/dashboard",
        search: {
          ...(search.gmail !== undefined ? { gmail: search.gmail } : {}),
          ...(search.detail !== undefined ? { detail: search.detail } : {}),
        },
        replace: true,
      });
      return;
    }
    if (search.gmail === "connected" || search.gmail === "failed") {
      setGmailBanner({ ok: search.gmail === "connected", text: search.detail ?? (search.gmail === "connected" ? "Gmail connected." : "Gmail connection failed.") });
    }
    void navigate({ search: (prev) => {
      const { gmail: _gmail, detail: _detail, ...rest } = prev;
      return rest;
    }, replace: true });
  }, [search.gmail, search.detail, journey.isPending, journey.data, navigate, rootNavigate]);

  const visible = SECTIONS.filter((s) => !s.owner || isOwner);
  const current = visible.find((s) => s.key === search.section) ?? null;
  // On desktop a section is always open (Account first); on a phone the list comes first.
  const shown = current ?? visible[0]!;
  const go = (key: SectionKey | null) =>
    void navigate({ search: (prev) => {
      const { section: _s, ...rest } = prev;
      return key ? { ...rest, section: key } : rest;
    } });

  return (
    <div className="page-stack">
      <PageHeader title="Settings" description="Everything here can be changed at any time." />
      {gmailBanner ? <p role="status" className={gmailBanner.ok ? "text-success" : "text-warning"}>{gmailBanner.text}</p> : null}
      <div className="grid gap-6 md:grid-cols-[260px_minmax(0,1fr)]">
        <nav aria-label="Settings sections" className={cn("glass h-fit overflow-hidden rounded-2xl", current ? "hidden md:block" : "")}>
          <ul className="divide-y divide-border">
            {visible.map((s) => {
              const Icon = s.icon;
              const active = shown.key === s.key;
              return (
                <li key={s.key}>
                  <button
                    type="button"
                    onClick={() => go(s.key)}
                    aria-current={active ? "page" : undefined}
                    className={cn("flex min-h-14 w-full items-center gap-3 px-4 py-3 text-left transition-colors duration-200 hover:bg-muted", active && "md:bg-accent")}
                  >
                    <Icon className="size-5 shrink-0 text-primary" aria-hidden="true" />
                    <span className="min-w-0 flex-1">
                      <span className="block text-sm font-medium">{s.label}</span>
                      <span className="block truncate text-xs text-muted-foreground">{s.note}</span>
                    </span>
                    <ChevronRight className="size-4 shrink-0 text-muted-foreground md:hidden" aria-hidden="true" />
                  </button>
                </li>
              );
            })}
          </ul>
        </nav>
        <section aria-labelledby="settings-section-title" className={cn("min-w-0 space-y-4", current ? "" : "hidden md:block")}>
          <button type="button" onClick={() => go(null)} className="inline-flex min-h-11 items-center gap-1 text-sm text-muted-foreground hover:text-foreground md:hidden">
            <ChevronLeft className="size-4" aria-hidden="true" /> All settings
          </button>
          <h2 id="settings-section-title" className="type-section">{shown.label}</h2>
          <SectionBody name={shown.key} isOwner={isOwner} />
        </section>
      </div>
    </div>
  );
}

function SectionBody({ name, isOwner }: { name: SectionKey; isOwner: boolean }) {
  switch (name) {
    case "account":
      return (
        <div className="space-y-4">
          <SettingsSection name="account" isOwner={isOwner} />
          {/* Job platform connections: no platform issues candidate authorization to ApplyNow yet (docs/BOARDS.md), so the
              card is the owner's until one does; members see nothing they cannot use. */}
          {isOwner ? <ConnectedAccountsCard /> : null}
        </div>
      );
    case "search":
      return (
        <div className="space-y-4">
          <SettingsSection name="search" isOwner={isOwner} />
          <NeverShowAssessmentsRow />
        </div>
      );
    case "connected":
      return <ConnectedIntelligence />;
    case "notifications":
      return <SettingsSection name="notifications" isOwner={isOwner} />;
    case "calling":
      return <SettingsSection name="calling" isOwner={isOwner} />;
    case "about":
      return <AboutSection />;
    case "administration":
      return isOwner ? <AdministrationSection /> : null;
  }
}

function AboutSection() {
  const [intro, setIntro] = useState(false);
  const navigate = useNavigate();
  return (
    <div className="space-y-4">
      <div className="glass space-y-3 rounded-2xl p-4">
        <p className="text-sm text-muted-foreground">A short tour of what ApplyNow does for you. It changes nothing.</p>
        <button type="button" onClick={() => setIntro(true)} className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-primary px-4 text-sm font-medium text-primary-foreground">
          <PlayCircle className="size-5" aria-hidden="true" /> Watch the introduction
        </button>
      </div>
      <LinkRow to="/about" label="About ApplyNow" note="The technology under the hood, with measured facts" />
      <LinkRow to="/privacy" label="Privacy" note="What is kept, and what never is" />
      <ProductIntro
        open={intro}
        onClose={() => setIntro(false)}
        onStart={() => {
          // The replay never presses START itself: it takes the person to Home, where START is.
          setIntro(false);
          void navigate({ to: "/dashboard" });
        }}
      />
    </div>
  );
}

function AdministrationSection() {
  return (
    <div className="space-y-3">
      <p className="text-sm text-muted-foreground">Visible to the owner only.</p>
      <LinkRow to="/admin" label="Members and workspaces" note="Access requests, approvals, member activity" />
      <LinkRow to="/advanced" label="Diagnostics and technical controls" note="Rounds, queues and engine settings" />
      <LinkRow to="/jobs" label="All jobs found" note="Every posting, with filters" />
    </div>
  );
}

function LinkRow({ to, label, note }: { to: "/admin" | "/advanced" | "/jobs" | "/about" | "/privacy"; label: string; note: string }) {
  return (
    <Link to={to} className="glass flex min-h-14 items-center gap-3 rounded-2xl px-4 py-3 transition-colors duration-200 hover:bg-accent">
      <span className="min-w-0 flex-1">
        <span className="block text-sm font-medium">{label}</span>
        <span className="block text-xs text-muted-foreground">{note}</span>
      </span>
      <ChevronRight className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
    </Link>
  );
}
