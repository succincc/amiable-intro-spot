import { useState, type ReactNode } from "react";
import { Link, useNavigate } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Home, CircleHelp, Inbox, MoreHorizontal, Settings, SlidersHorizontal, Shield, LogOut } from "lucide-react";

import { supabase } from "@/integrations/supabase/client";
import { useEmailStats, useStats } from "@/hooks/use-mission-control";
import { getActivity, getJourney } from "@/lib/journey.functions";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";

const DESKTOP_PAGES = [
  { to: "/dashboard", label: "Home", icon: Home },
  { to: "/review", label: "Questions", icon: CircleHelp },
  { to: "/inbox", label: "Inbox", icon: Inbox },
  { to: "/settings", label: "Settings", icon: Settings },
  { to: "/advanced", label: "Advanced", icon: SlidersHorizontal },
] as const;

const MOBILE_PAGES = [
  { to: "/dashboard", label: "Home", icon: Home },
  { to: "/review", label: "Questions", icon: CircleHelp },
  { to: "/inbox", label: "Inbox", icon: Inbox },
] as const;

export function AppShell({ children, isOwner = false }: { children: ReactNode; isOwner?: boolean }) {
  const navigate = useNavigate();
  const [moreOpen, setMoreOpen] = useState(false);
  const loadJourney = useServerFn(getJourney);
  const loadActivity = useServerFn(getActivity);
  const journey = useQuery({ queryKey: ["journey"], queryFn: () => loadJourney(), refetchInterval: 60_000, refetchOnWindowFocus: true });
  const activity = useQuery({ queryKey: ["activity"], queryFn: () => loadActivity({ data: { days: 14, limit: 100 } }), refetchInterval: 60_000, refetchOnWindowFocus: true });
  const { data: emailStats } = useEmailStats();
  const { data: stats } = useStats();
  const questionCount = activity.data?.counts.question ?? 0;
  const unread = emailStats?.unread ?? 0;
  const loadedJourney = journey.isPending || journey.isError ? undefined : journey.data;
  const running = loadedJourney?.running === true;
  const hasSent =
    (activity.data?.counts.sent ?? 0) > 0 ||
    (activity.data?.byYou.sent ?? 0) > 0 ||
    (stats ? stats.applied + stats.interviews + stats.offers + stats.rejected > 0 : false);
  const statusNode = journey.isPending ? (
    <span className="text-xs text-muted-foreground">…</span>
  ) : journey.isError || !loadedJourney ? (
    <button
      type="button"
      onClick={() => void journey.refetch()}
      className="text-left text-xs text-warning underline"
    >
      Status unknown — Retry
    </button>
  ) : (
    <span className={`text-xs ${running ? "text-success" : "text-muted-foreground"}`}>
      {running ? "● Running" : hasSent ? "Stopped" : "○ Not started"}
    </span>
  );

  async function signOut() {
    setMoreOpen(false);
    await supabase.auth.signOut({ scope: "local" });
    void navigate({ to: "/", replace: true });
  }

  // The owner has one page more than anyone else.
  const NAV = isOwner ? [...DESKTOP_PAGES, { to: "/admin", label: "Admin", icon: Shield } as const] : DESKTOP_PAGES;
  const badgeFor = (to: string) => (to === "/review" ? questionCount : to === "/inbox" ? unread : 0);

  return (
    <div className="min-h-screen bg-background text-foreground">
      <aside className="fixed inset-y-0 left-0 hidden w-[200px] flex-col border-r border-border bg-card md:flex">
        <div className="space-y-1 border-b border-border px-4 py-4">
          <div className="text-sm font-medium">ApplyNow</div>
          <div>{statusNode}</div>
        </div>
        <nav aria-label="Main navigation" className="flex-1 py-2">
          {NAV.map((n) => {
            const Icon = n.icon;
            const badge = badgeFor(n.to);
            return (
              <Link
                key={n.to}
                to={n.to}
                className="flex min-h-11 items-center gap-2.5 px-4 py-2 text-sm text-muted-foreground hover:text-foreground"
                activeProps={{ className: "flex min-h-11 items-center gap-2.5 px-4 py-2 text-sm font-medium text-primary" }}
              >
                <Icon className="size-4 shrink-0" aria-hidden="true" />
                <span className="flex-1">{n.label}</span>
                {badge > 0 ? <span className="text-xs font-medium text-warning">{badge}</span> : null}
              </Link>
            );
          })}
        </nav>
        <div className="space-y-2 border-t border-border px-4 py-3 text-xs">
          <Link to="/privacy" className="block py-1 text-muted-foreground hover:text-foreground">Privacy</Link>
          <button type="button" onClick={() => void signOut()} className="flex min-h-11 w-full items-center gap-2 text-left text-muted-foreground hover:text-foreground">
            <LogOut className="size-4" aria-hidden="true" />
            <span>Sign out</span>
          </button>
        </div>
      </aside>

      <header className="sticky top-0 z-20 flex items-center justify-between border-b border-border bg-card px-3 py-2 text-xs md:hidden">
        <span className="font-medium">ApplyNow</span>
        {statusNode}
      </header>

      <main className="px-4 pb-24 pt-4 md:ml-[200px] md:px-6 md:pb-8">
        <div className="mx-auto max-w-5xl">{children}</div>
      </main>

      <nav aria-label="Mobile navigation" className="fixed inset-x-0 bottom-0 z-20 flex border-t border-border bg-card pb-[env(safe-area-inset-bottom)] md:hidden">
        {MOBILE_PAGES.map((n) => {
          const Icon = n.icon;
          const badge = badgeFor(n.to);
          return (
            <Link
              key={n.to}
              to={n.to}
              className="flex min-h-14 flex-1 flex-col items-center justify-center gap-1 px-1 py-2 text-xs text-muted-foreground"
              activeProps={{ className: "flex min-h-14 flex-1 flex-col items-center justify-center gap-1 px-1 py-2 text-xs font-medium text-primary" }}
            >
              <span className="relative">
                <Icon className="size-5" aria-hidden="true" />
                {badge > 0 ? <span className="absolute -right-3 -top-1 text-xs font-medium text-warning">{badge}</span> : null}
              </span>
              <span>{n.label}</span>
            </Link>
          );
        })}
        <button
          type="button"
          onClick={() => setMoreOpen(true)}
          aria-expanded={moreOpen}
          className="flex min-h-14 flex-1 flex-col items-center justify-center gap-1 px-1 py-2 text-xs text-muted-foreground"
        >
          <MoreHorizontal className="size-5" aria-hidden="true" />
          <span>More</span>
        </button>
      </nav>

      <Dialog open={moreOpen} onOpenChange={setMoreOpen}>
        <DialogContent className="max-h-[90dvh] overflow-y-auto">
          <DialogTitle>More</DialogTitle>
          <DialogDescription className="sr-only">Settings, Advanced, Privacy, and Sign out</DialogDescription>
          <div className="divide-y divide-border">
            <Link to="/settings" onClick={() => setMoreOpen(false)} className="flex min-h-11 items-center gap-3 py-3 text-sm">
              <Settings className="size-4" aria-hidden="true" />Settings
            </Link>
            <Link to="/advanced" onClick={() => setMoreOpen(false)} className="flex min-h-11 items-center gap-3 py-3 text-sm">
              <SlidersHorizontal className="size-4" aria-hidden="true" />Advanced
            </Link>
            {isOwner ? (
              <Link to="/admin" onClick={() => setMoreOpen(false)} className="flex min-h-11 items-center gap-3 py-3 text-sm">
                <Shield className="size-4" aria-hidden="true" />Admin
              </Link>
            ) : null}
            <Link to="/privacy" onClick={() => setMoreOpen(false)} className="flex min-h-11 items-center gap-3 py-3 text-sm text-muted-foreground">
              Privacy
            </Link>
            <button type="button" onClick={() => void signOut()} className="flex min-h-11 w-full items-center gap-3 py-3 text-left text-sm text-destructive">
              <LogOut className="size-4" aria-hidden="true" />Sign out
            </button>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
