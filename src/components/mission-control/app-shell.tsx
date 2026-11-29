import type { ReactNode } from "react";
import { Link, useNavigate } from "@tanstack/react-router";

import { supabase } from "@/integrations/supabase/client";
import { agentOnline, useAgent, useAnswersNeedingCount, useEmailStats } from "@/hooks/use-mission-control";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";

const PAGES = [
  { to: "/dashboard", label: "Home" },
  { to: "/review", label: "review" },
  { to: "/inbox", label: "inbox" },
  { to: "/practice", label: "practice" },
  { to: "/settings", label: "settings" },
  { to: "/advanced", label: "Advanced" },
] as const;

export function AppShell({ children, isOwner = false }: { children: ReactNode; isOwner?: boolean }) {
  const navigate = useNavigate();
  const { data: agent } = useAgent();
  const { data: needAnswers = 0 } = useAnswersNeedingCount();
  const { data: emailStats } = useEmailStats();
  const unread = emailStats?.unread ?? 0;
  const online = agentOnline(agent);

  async function signOut() {
    await supabase.auth.signOut();
    void navigate({ to: "/", replace: true });
  }

  // The owner has one page more than anyone else.
  const NAV = isOwner ? [...PAGES, { to: "/admin", label: "admin" } as const] : PAGES;
  const item = (n: { to: string; label: string }, mobile = false) => (
    <Link
      key={n.to}
      to={n.to}
      className={mobile ? "flex-1 py-3 text-center text-[11px] text-muted-foreground" : "block px-4 py-1.5 text-sm text-muted-foreground hover:text-foreground"}
      activeProps={{ className: mobile ? "flex-1 py-3 text-center text-[11px] text-primary" : "block px-4 py-1.5 text-sm text-primary" }}
    >
      {n.label}
      {n.to === "/answers" && needAnswers > 0 ? <span className="ml-1 text-warning">{needAnswers}</span> : null}
      {n.to === "/inbox" && unread > 0 ? <span className="ml-1 text-warning">{unread}</span> : null}
    </Link>
  );

  return (
    <div className="min-h-screen bg-background text-foreground">
      <aside className="fixed inset-y-0 left-0 hidden w-[180px] flex-col border-r border-border bg-card md:flex">
        <div className="px-4 py-4 text-sm">
          <span className="text-primary">$</span> applypilot
        </div>
        <nav className="flex-1">{NAV.map((n) => item(n))}</nav>
        <div className="space-y-2 border-t border-border px-4 py-3 text-xs">
          <div className={online ? "text-success" : "text-muted-foreground"}>
            {online ? "●" : "○"} agent {online ? agent?.state ?? "idle" : "offline"}
          </div>
          <button onClick={signOut} className="text-muted-foreground hover:text-foreground">sign out</button>
        </div>
      </aside>

      <header className="sticky top-0 z-20 flex items-center justify-between border-b border-border bg-card px-3 py-2 text-xs md:hidden">
        <span><span className="text-primary">$</span> applypilot</span>
        <span className={online ? "text-success" : "text-muted-foreground"}>{online ? "●" : "○"} agent</span>
        <button onClick={signOut} className="text-muted-foreground">exit</button>
      </header>

      <main className="px-3 pb-24 pt-4 md:ml-[180px] md:px-6 md:pb-8">
        <div className="mx-auto max-w-5xl">{children}</div>
      </main>

      <nav className="fixed inset-x-0 bottom-0 z-20 flex border-t border-border bg-card md:hidden">
        {PAGES.filter((n) => n.to !== "/advanced" && n.to !== "/settings").map((n) => item(n, true))}
        <DropdownMenu><DropdownMenuTrigger asChild><Button variant="ghost" className="min-h-11 flex-1 text-xs">More</Button></DropdownMenuTrigger><DropdownMenuContent align="end"><DropdownMenuItem asChild><Link to="/settings">Settings</Link></DropdownMenuItem><DropdownMenuItem asChild><Link to="/advanced">Advanced</Link></DropdownMenuItem>{isOwner ? <DropdownMenuItem asChild><Link to="/admin">Admin</Link></DropdownMenuItem> : null}</DropdownMenuContent></DropdownMenu>
      </nav>
    </div>
  );
}
