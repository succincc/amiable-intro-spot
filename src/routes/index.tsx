import { lazy, Suspense, useEffect, useState } from "react";
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { Loader2 } from "lucide-react";

import { BetaPill, PoweredBy, Wordmark } from "@/components/mission-control/brand";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { supabase } from "@/integrations/supabase/client";
import { signupProblem, standing, standingMessage } from "@/lib/access";
import { SIGNUP_CONSENT_LINE } from "@/lib/standing";

// The product introduction comes before the sign-up form (the owner, 5 Dec 2026): pressing
// "Request access" opens it on its welcome card, and the form shows once it is finished or
// skipped. Loaded when the page is idle, so signing in never waits for it.
const loadIntro = () => import("@/components/mission-control/product-intro");
const ProductIntro = lazy(() => loadIntro().then((m) => ({ default: m.ProductIntro })));
const INTRO_SEEN = "applynow.intro.before-signup";

export const Route = createFileRoute("/")({
  ssr: false,
  head: () => ({
    meta: [
      { title: "Sign in · ApplyNow Mission Control" },
      {
        name: "description",
        content: "Sign in to the private ApplyNow Mission Control panel.",
      },
      { property: "og:title", content: "Sign in · ApplyNow Mission Control" },
      {
        property: "og:description",
        content: "Sign in to the private ApplyNow Mission Control panel.",
      },
      { name: "robots", content: "noindex" },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: LoginPage,
});

function LoginPage() {
  const navigate = useNavigate();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [checking, setChecking] = useState(true);
  const [mode, setMode] = useState<"in" | "up">("in");
  const [fullName, setFullName] = useState("");
  const [confirm, setConfirm] = useState("");
  const [notice, setNotice] = useState<string | null>(null);
  const [reference, setReference] = useState<string | null>(null);
  const [canRetry, setCanRetry] = useState(false);
  const [introOpen, setIntroOpen] = useState(false);

  // Sign up: the introduction first, once per browser session.
  function toSignUp() {
    let seen = false;
    try {
      seen = sessionStorage.getItem(INTRO_SEEN) === "1";
    } catch {
      seen = false;
    }
    setMode("up");
    setNotice(null);
    setReference(null);
    setCanRetry(false);
    if (!seen) setIntroOpen(true);
  }
  function introDone() {
    setIntroOpen(false);
    try {
      sessionStorage.setItem(INTRO_SEEN, "1");
    } catch {
      // Private mode: shown again next time "Request access" is pressed.
    }
    window.setTimeout(() => document.getElementById("fullName")?.focus(), 50);
  }
  useEffect(() => {
    const t = window.setTimeout(() => void loadIntro().catch(() => undefined), 1500);
    return () => window.clearTimeout(t);
  }, []);

  // A login is let through only as the owner or once approved; anyone else
  // is signed back out and told where their request stands.
  async function enter(name = "") {
    setCanRetry(false);
    const s = await standing(name);
    if (s === "owner" || s === "approved") {
      void navigate({ to: "/dashboard", replace: true });
      return;
    }
    if (s === "pending" || s === "denied") {
      await supabase.auth.signOut({ scope: "local" });
    } else {
      setCanRetry(true);
    }
    setNotice(standingMessage(s));
    setChecking(false);
  }

  useEffect(() => {
    let active = true;
    void supabase.auth.getSession().then(({ data }) => {
      if (!active) return;
      if (data.session) {
        void enter();
      } else {
        setChecking(false);
      }
    });
    return () => {
      active = false;
    };
  }, [navigate]);

  async function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true);
    setNotice(null);
    setReference(null);
    setCanRetry(false);
    if (mode === "up") {
      const problem = signupProblem({ fullName, email, password, confirm });
      if (problem) {
        setBusy(false);
        toast.error(problem);
        return;
      }
      // The request is made by the panel's server: signing up on one's own
      // is switched off, so a login only ever exists as a request the owner
      // has yet to answer.
      let answer: { ok?: boolean; message?: string; reference?: string } = {};
      try {
        const res = await fetch("/api/public/access/request", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ full_name: fullName.trim(), email: email.trim(), password }),
        });
        answer = ((await res.json()) as typeof answer) ?? {};
      } catch {
        answer = { ok: false, message: "The request could not be sent. Check your connection and try again." };
      }
      if (!answer.ok) {
        setBusy(false);
        toast.error(answer.message ?? "The request could not be made.");
        return;
      }
      setNotice(answer.message ?? "Sign-up request sent. Approval is decided by the owner.");
      setReference(typeof answer.reference === "string" && answer.reference.trim() ? answer.reference.trim() : null);
      setBusy(false);
      setMode("in");
      setPassword("");
      setConfirm("");
      return;
    }
    try {
      const { error } = await supabase.auth.signInWithPassword({ email, password });
      if (error) {
        setBusy(false);
        const isBanned = /banned/i.test(error.message);
        const isNetwork = /failed to fetch|networkerror|load failed/i.test(error.message);
        toast.error(isBanned
          ? "Your request is waiting for the owner's answer. You can sign in once it is approved."
          : isNetwork
            ? "Can't reach ApplyNow right now. Check your connection and try again."
            : error.message);
        return;
      }
      await enter();
      setBusy(false);
    } catch (err) {
      setBusy(false);
      const msg = err instanceof Error ? err.message : "";
      const isNetwork = /failed to fetch|networkerror|load failed/i.test(msg);
      toast.error(isNetwork ? "Can't reach ApplyNow right now. Check your connection and try again." : (msg || "Could not sign in. Please try again."));
    }
  }

  if (checking) {
    return (
      <div className="flex min-h-dvh items-center justify-center" role="status" aria-label="Loading">
        <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" aria-hidden="true" />
      </div>
    );
  }

  return (
    <main className="flex min-h-dvh items-center justify-center px-4 py-10">
      <div className={introOpen ? "hidden" : "w-full max-w-md space-y-8 md:max-w-lg"}>
        <div className="space-y-8 text-left">
          <div className="flex items-center gap-2">
            <Wordmark size="lg" />
            <BetaPill />
          </div>
          <div className="space-y-2">
            <h1 className="type-hero">Your career, elevated.</h1>
            <p className="text-base text-muted-foreground">
              {mode === "up" ? "ApplyNow is invitation only. Ask for access below." : "Your next opportunity is closer than you think."}
            </p>
          </div>
        </div>

        <form onSubmit={handleSubmit} className="glass space-y-5 rounded-[24px] p-6">
          {notice ? (
            <div role="status" className="space-y-2 rounded-xl border border-border bg-muted p-3 text-sm">
              <p>{notice}</p>
              {reference ? (
                <div className="space-y-1">
                  <p className="font-mono text-sm">Your reference: {reference}</p>
                  <p className="text-xs text-muted-foreground">Keep this; the owner may ask you to read it back.</p>
                </div>
              ) : null}
              {canRetry ? (
                <Button type="button" variant="outline" size="sm" disabled={busy}
                  onClick={() => { setBusy(true); setNotice(null); setReference(null); void enter().finally(() => setBusy(false)); }}>
                  Try again
                </Button>
              ) : null}
            </div>
          ) : null}
          {mode === "up" ? (
            <div className="space-y-2">
              <Label htmlFor="fullName">Full name</Label>
              <Input id="fullName" autoComplete="name" required value={fullName} onChange={(event) => setFullName(event.target.value)} />
            </div>
          ) : null}
          <div className="space-y-2">
            <Label htmlFor="email">Email</Label>
            <Input
              id="email"
              type="email"
              autoComplete="username"
              required
              value={email}
              onChange={(event) => setEmail(event.target.value)}
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="password">Password</Label>
            <Input
              id="password"
              type="password"
              autoComplete={mode === "up" ? "new-password" : "current-password"}
              required
              value={password}
              onChange={(event) => setPassword(event.target.value)}
            />
          </div>
          {mode === "up" ? (
            <div className="space-y-2">
              <Label htmlFor="confirm">Confirm password</Label>
              <Input id="confirm" type="password" autoComplete="new-password" required value={confirm} onChange={(event) => setConfirm(event.target.value)} />
            </div>
          ) : null}
          {mode === "up" ? <p className="text-xs text-muted-foreground">{SIGNUP_CONSENT_LINE}</p> : null}
          <Button type="submit" size="lg" className="w-full" disabled={busy}>
            {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : mode === "up" ? "Request access" : "Sign in"}
          </Button>
          <p className="text-center text-sm text-muted-foreground">
            {mode === "up" ? "Already approved? " : "No account? "}
            <button type="button" className="min-h-11 font-medium text-primary underline underline-offset-4" onClick={() => { if (mode === "in") { toSignUp(); return; } setMode("in"); setNotice(null); setReference(null); setCanRetry(false); }}>
              {mode === "up" ? "Sign in" : "Request access"}
            </button>
            {mode === "up" ? " Access is by the owner's approval." : ""}
          </p>
        </form>
        <PoweredBy withAbout />
      </div>
      {introOpen ? (
        <Suspense fallback={<div className="fixed inset-0 z-50 bg-background" aria-busy="true" />}>
          <ProductIntro open={introOpen} onClose={introDone} doneLabel="Continue to sign up" />
        </Suspense>
      ) : null}
    </main>
  );
}
