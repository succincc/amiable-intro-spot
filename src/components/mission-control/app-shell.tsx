import { type ReactNode } from "react";
import { Link, useNavigate, useRouterState } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import {
  BriefcaseBusiness,
  CalendarClock,
  Home,
  Inbox,
  LogOut,
  Settings,
  UserRound,
} from "lucide-react";

import { supabase } from "@/integrations/supabase/client";
import { useEmailStats, useStats } from "@/hooks/use-mission-control";
import { getActivity, getJourney } from "@/lib/journey.functions";
import { attentionCount } from "@/lib/journey";
import { listAssessments } from "@/lib/assessments.functions";
import { cn } from "@/lib/utils";
import { AvatarButton, BetaPill, PoweredBy, Wordmark } from "./brand";

// Primary navigation, the same six places on every screen size: a bottom bar
// on phones, a side rail on desktop. Questions is reached from Home ("Needs
// your attention") and Profile ("Answers on file"); owner-only administration
// lives in Settings → Administration, shown only when the owner check passes.
export const PRIMARY_NAV = [
  { to: "/dashboard", label: "Home", icon: Home },
  { to: "/applications", label: "Applications", icon: BriefcaseBusiness },
  { to: "/inbox", label: "Inbox", icon: Inbox },
  { to: "/interviews", label: "Interviews", icon: CalendarClock },
  { to: "/profile", label: "Profile", icon: UserRound },
  { to: "/settings", label: "Settings", icon: Settings },
] as const;

function StatusDot({ tone }: { tone: "on" | "off" }) {
  return (
    <span
      aria-hidden="true"
      className={cn(
        "inline-block size-2 rounded-full",
        tone === "on" ? "bg-success" : "bg-muted-foreground",
      )}
    />
  );
}

export function AppShell({
  children,
  isOwner = false,
}: {
  children: ReactNode;
  isOwner?: boolean;
}) {
  const navigate = useNavigate();
  // Home carries its own footer (HomeFooter); every other page gets the signature here.
  const onHome = useRouterState({ select: (st) => st.location.pathname === "/dashboard" });
  const loadJourney = useServerFn(getJourney);
  const loadActivity = useServerFn(getActivity);
  // Home asks the same three a moment later; an answer under 15 s old is shared, not asked
  // again (a change still refetches at once: realtime and every action invalidate them).
  const journey = useQuery({
    queryKey: ["journey"],
    queryFn: () => loadJourney(),
    // Every two minutes (it rebuilds the person's review); a hidden tab does not ask at all.
    refetchInterval: 120_000,
    refetchOnWindowFocus: true,
    staleTime: 15_000,
  });
  const activity = useQuery({
    queryKey: ["activity"],
    queryFn: () => loadActivity({ data: { days: 14, limit: 100 } }),
    refetchInterval: 120_000,
    refetchOnWindowFocus: true,
    staleTime: 15_000,
  });
  const { data: emailStats } = useEmailStats();
  const { data: stats } = useStats();
  const loadAssessments = useServerFn(listAssessments);
  const assessments = useQuery({ queryKey: ["assessments"], queryFn: () => loadAssessments(), refetchInterval: 60_000, staleTime: 15_000 });
  const openAssessments = (assessments.data?.rows ?? []).filter((r) => r.status === "invited" || r.status === "reminded").length;
  // The Home badge is the "Needs your attention" count: one definition (journey.ts attentionCount).
  const questionCount = attentionCount(activity.data?.items ?? [], activity.data?.counts.question ?? 0, openAssessments);
  const unread = emailStats?.unread ?? 0;
  // The last good answer stays shown while a refresh fails (Linda's report, 5 Dec 2026): "Status unknown" only when
  // there has never been one.
  const loadedJourney = journey.data;
  const running = loadedJourney?.running === true;
  const hasSent =
    (activity.data?.counts.sent ?? 0) > 0 ||
    (activity.data?.byYou.sent ?? 0) > 0 ||
    (stats ? stats.applied + stats.interviews + stats.offers + stats.rejected > 0 : false);
  // Only loaded data: "…" while loading, "Status unknown — Retry" on error.
  const statusNode = journey.isPending && !loadedJourney ? (
    <span className="text-sm text-muted-foreground" aria-label="Loading status">
      …
    </span>
  ) : !loadedJourney ? (
    <button
      type="button"
      onClick={() => void journey.refetch()}
      className="min-h-11 text-left text-sm text-warning underline underline-offset-4"
    >
      Status unknown — Retry
    </button>
  ) : (
    <span
      className={cn(
        "inline-flex items-center gap-2 text-sm",
        running ? "text-success" : "text-muted-foreground",
      )}
    >
      <StatusDot tone={running ? "on" : "off"} />
      {/* Before the first START there is nothing to have stopped: a member ready to begin reads "Ready". */}
      {running ? "Running" : hasSent ? "Stopped" : loadedJourney.canStart ? "Ready" : "Not started"}
    </span>
  );

  async function signOut() {
    await supabase.auth.signOut({ scope: "local" });
    void navigate({ to: "/", replace: true });
  }

  const badgeFor = (to: string) =>
    to === "/dashboard" ? questionCount : to === "/inbox" ? unread : 0;
  const badgeLabel = (to: string, n: number) =>
    to === "/inbox" ? `${n} unread` : `${n} need${n === 1 ? "s" : ""} your attention`;

  return (
    <div className="min-h-dvh text-foreground" data-owner={isOwner ? "yes" : undefined}>
      <a
        href="#main"
        className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-50 focus:rounded-xl focus:bg-primary focus:px-4 focus:py-2 focus:text-primary-foreground"
      >
        Skip to content
      </a>

      {/* Desktop side rail */}
      <aside className="glass fixed inset-y-6 left-6 z-20 hidden w-[232px] flex-col rounded-3xl md:flex">
        <div className="space-y-3 px-5 pb-4 pt-5">
          <div className="flex items-center gap-2">
            <Link to="/dashboard" aria-label="ApplyNow home" className="inline-flex min-h-11 items-center rounded-xl">
              <Wordmark />
            </Link>
            <BetaPill />
          </div>
          <div>{statusNode}</div>
        </div>
        <nav aria-label="Main navigation" className="flex-1 space-y-1 px-3">
          {PRIMARY_NAV.map((n) => {
            const Icon = n.icon;
            const badge = badgeFor(n.to);
            return (
              <Link
                key={n.to}
                to={n.to}
                className="flex min-h-11 items-center gap-3 rounded-xl px-3 py-2 text-sm text-muted-foreground transition-colors duration-200 hover:bg-muted hover:text-foreground"
                activeProps={{ className: "bg-accent font-medium !text-foreground" }}
              >
                <Icon className="size-5 shrink-0" aria-hidden="true" />
                <span className="flex-1">{n.label}</span>
                {badge > 0 ? (
                  <span
                    className="rounded-full bg-warning px-2 py-0.5 text-xs font-semibold text-warning-foreground"
                    aria-label={badgeLabel(n.to, badge)}
                  >
                    {badge}
                  </span>
                ) : null}
              </Link>
            );
          })}
        </nav>
        <div className="space-y-1 border-t border-border px-3 py-3 text-sm">
          <Link
            to="/privacy"
            className="flex min-h-11 items-center rounded-xl px-3 text-muted-foreground hover:bg-muted hover:text-foreground"
          >
            Privacy
          </Link>
          <button
            type="button"
            onClick={() => void signOut()}
            className="flex min-h-11 w-full items-center gap-3 rounded-xl px-3 text-left text-muted-foreground hover:bg-muted hover:text-foreground"
          >
            <LogOut className="size-5" aria-hidden="true" />
            <span>Sign out</span>
          </button>
        </div>
      </aside>

      {/* Mobile header */}
      <header className="sticky top-0 z-30 flex min-h-16 items-center justify-between gap-3 border-b border-white/10 bg-background/85 px-4 pt-[env(safe-area-inset-top)] backdrop-blur-xl md:hidden">
        <div className="flex items-center gap-2">
          <Link to="/dashboard" aria-label="ApplyNow home" className="inline-flex min-h-11 items-center rounded-xl">
            <Wordmark />
          </Link>
          <BetaPill />
        </div>
        <div className="flex items-center gap-3">
          {statusNode}
          <AvatarButton />
        </div>
      </header>

      <main id="main" className="relative px-4 pb-[calc(6.5rem+env(safe-area-inset-bottom))] pt-6 md:ml-[256px] md:px-10 md:pb-12 md:pt-10">
        <div className="absolute right-10 top-9 hidden md:block">
          <AvatarButton />
        </div>
        <div className="mx-auto max-w-5xl">{children}</div>
        {onHome ? null : (
          <footer className="mx-auto mt-12 max-w-5xl border-t border-border pt-4">
            <PoweredBy withAbout />
          </footer>
        )}
      </main>

      {/* Mobile bottom bar */}
      <nav
        aria-label="Main navigation"
        className="fixed inset-x-0 bottom-0 z-20 grid grid-cols-6 border-t border-white/10 bg-background/55 pb-[env(safe-area-inset-bottom)] backdrop-blur-2xl md:hidden"
      >
        {PRIMARY_NAV.map((n) => {
          const Icon = n.icon;
          const badge = badgeFor(n.to);
          return (
            <Link
              key={n.to}
              to={n.to}
              className="flex min-h-16 flex-col items-center justify-center gap-1 px-0 py-2 text-[10px] leading-none tracking-tight text-muted-foreground min-[400px]:text-[11px]"
              activeProps={{ className: "font-semibold !text-primary" }}
            >
              <span className="relative">
                <Icon className="size-6" aria-hidden="true" />
                {badge > 0 ? (
                  <span
                    className="absolute -right-3 -top-1.5 min-w-5 rounded-full bg-warning px-1 text-center text-[11px] font-semibold leading-5 text-warning-foreground"
                    aria-label={badgeLabel(n.to, badge)}
                  >
                    {badge > 99 ? "99+" : badge}
                  </span>
                ) : null}
              </span>
              <span className="whitespace-nowrap">{n.label}</span>
            </Link>
          );
        })}
      </nav>
    </div>
  );
}
