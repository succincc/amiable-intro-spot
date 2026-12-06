import { createFileRoute, Outlet, redirect, useRouter } from "@tanstack/react-router";

import { AppShell } from "@/components/mission-control/app-shell";
import { PoweredBy, Wordmark } from "@/components/mission-control/brand";
import { OnboardingRedirect } from "@/components/onboarding/onboarding-redirect";
import { FirstLoginIntro } from "@/components/onboarding/first-login-intro";
import { Button } from "@/components/ui/button";
import { supabase } from "@/integrations/supabase/client";
import { CHECK_MS, rememberStanding, rememberedStanding, standing, standingMessage } from "@/lib/access";
import { Loader2 } from "lucide-react";

// The door is checked in full when the panel is opened (a typed address, a
// reload, a new tab: this module starts empty) and again after ADMITTED_FOR.
// Between those, moving from page to page as the same signed-in person reuses
// the answer instead of three Supabase round trips before every page shows.
// Signing out, or another person signing in, never reuses it; the database's
// row-level security answers every read whatever this says.
// 15 minutes (6 Dec 2026, a beta tester: "clicking around in general hurts"): at 30 seconds nearly every page
// change paid three round trips to the database before it showed.
const ADMITTED_FOR = 15 * 60_000;
let admitted: { userId: string; until: number; context: Admitted } | null = null;
type Admitted = {
  user: NonNullable<Awaited<ReturnType<typeof supabase.auth.getUser>>["data"]["user"]>;
  access: Awaited<ReturnType<typeof standing>>;
  ready: boolean;
};

export const Route = createFileRoute("/_authenticated")({
  ssr: false,
  beforeLoad: async (): Promise<Admitted> => {
    if (admitted && Date.now() < admitted.until) {
      const { data: local } = await supabase.auth.getSession();
      if (local.session?.user?.id === admitted.userId) return admitted.context;
    }
    admitted = null;
    const { data, error } = await supabase.auth.getUser();
    if (error || !data.user) throw redirect({ to: "/" });
    // Typing a page's address is not a way in: a login that is not the
    // owner's, or not yet approved, is signed out and sent to the door.
    let access = await standing();
    // A slow or failed check (6 Dec 2026: "Access check unavailable" while the database was busy): asked once more,
    // then the answer this person was last given on this device, owner or approved within a week. Row-level
    // security still answers every read whatever this says.
    if (access === "unknown") access = await standing();
    if (access === "unknown") access = rememberedStanding(data.user.id) ?? "unknown";
    else if (access === "owner" || access === "approved") rememberStanding(data.user.id, access);
    if (access === "pending" || access === "denied") {
      await supabase.auth.signOut({ scope: "local" });
      throw redirect({ to: "/" });
    }
    if (access === "unknown") {
      return { user: data.user, access, ready: false };
    }
    // The rows a person's panel expects to find are made the first time
    // they come in. Until the database can do that, an approved person has
    // a login and nothing behind it, and is told so.
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const made = await (supabase as any).rpc("ensure_workspace").abortSignal(AbortSignal.timeout(CHECK_MS));
    const ready = !made.error && made.data === "ready";
    const context = { user: data.user, access, ready };
    // Only a full welcome is reused; "not ready yet" is asked again on the next page.
    if (access === "owner" || ready) {
      admitted = { userId: data.user.id, until: Date.now() + ADMITTED_FOR, context };
    }
    return context;
  },
  component: AuthenticatedLayout,
  // While the door is checked: the wordmark and a word, never an empty page (Tim, 5 Dec).
  pendingComponent: Opening,
  pendingMs: 300,
});

function Opening() {
  return (
    <main className="flex min-h-dvh flex-col items-center justify-center gap-6 px-4" aria-busy="true">
      <Wordmark size="lg" />
      <p className="flex items-center gap-2 text-sm text-muted-foreground">
        <Loader2 className="size-4 animate-spin motion-reduce:animate-none" aria-hidden /> Opening ApplyNow…
      </p>
    </main>
  );
}

function AuthenticatedLayout() {
  const { access, ready } = Route.useRouteContext();
  const router = useRouter();
  if (access === "unknown") {
    return (
      <main className="flex min-h-dvh flex-col items-center justify-center gap-8 px-4 py-10">
        <Wordmark size="lg" />
        <div className="glass w-full max-w-md space-y-4 rounded-3xl p-6 text-base">
          <h1 className="type-section">Access check unavailable</h1>
          <p className="text-muted-foreground">{standingMessage("unknown")}</p>
          <div className="flex items-center gap-3">
            <Button type="button" variant="outline" size="sm" onClick={() => void router.invalidate()}>
              Try again
            </Button>
            <Button type="button" variant="ghost" onClick={() => void supabase.auth.signOut({ scope: "local" }).then(() => window.location.assign("/"))}>
              Sign out
            </Button>
          </div>
        </div>
        <PoweredBy />
      </main>
    );
  }
  // Each person has a workspace of their own, and sees nothing of anyone
  // else's. Where one could not be made yet, the person is told, rather
  // than shown an empty panel that looks broken.
  if (access !== "owner" && !ready) {
    return (
      <main className="flex min-h-dvh flex-col items-center justify-center gap-8 px-4 py-10">
        <Wordmark size="lg" />
        <div className="glass w-full max-w-md space-y-4 rounded-3xl p-6 text-base">
          <h1 className="type-section">Welcome to ApplyNow. You are approved</h1>
          <p className="text-muted-foreground">Your own workspace is being set up and is not open yet. You will be able to sign in here as soon as it is.</p>
          <Button type="button" variant="outline" onClick={() => void supabase.auth.signOut({ scope: "local" }).then(() => window.location.assign("/"))}>Sign out</Button>
        </div>
        <PoweredBy />
      </main>
    );
  }
  return (
    <AppShell isOwner={access === "owner"}>
      <OnboardingRedirect />
      {access !== "owner" ? <FirstLoginIntro /> : null}
      <Outlet />
    </AppShell>
  );
}

