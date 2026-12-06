import { phoneProblem } from "@/lib/phone";
import { lazy, Suspense, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useNavigate } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { CheckCircle2, ChevronLeft, Loader2 } from "lucide-react";

import { FLOW_KEY, LATER_KEY } from "./flow-keys";
import { AddressFields } from "./address-fields";
import { PayFields } from "./pay-fields";
import { AssessAutoChoice } from "./assess-auto-choice";
import { ConsentAllChoice } from "./consent-all-choice";
import { WorkStyleChoice } from "./work-style-choice";
import { OutreachChoice } from "./outreach-choice";
import { GmailStep, useGmailConnect, useGmailConnection } from "./gmail-step";
import { LiquidScene } from "@/components/liquid-scene";
import { BACKDROP, GLASS, HEADLINE, PRIMARY, STEP_IN, TILE, TILE_OFF, TILE_ON } from "./look";
import { useWorkAuth, workAuthAnswered, WorkAuthStep } from "./work-auth-step";

import { EMPLOYMENT_TYPES } from "@/components/mission-control/employment-types";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { supabase } from "@/integrations/supabase/client";
import type { Profile } from "@/hooks/use-mission-control";
import { gmailSync } from "@/lib/engine.functions";
import { getJourney } from "@/lib/journey.functions";
import { getOnboardingFlow, saveOnboardingStep } from "@/lib/onboardflow.functions";
import { getFoundation } from "@/lib/foundation.functions";
import { foundationRequiredOpen } from "@/lib/foundation";
import { SELFID_CATEGORIES } from "@/lib/selfid";
import { stepAfter, stepForMissing, type FlowAction, type StepId } from "@/lib/onboardflow";

// ============================================================================
// The onboarding flow (Genesis GEN-ROLES): one step per screen, iPhone-style.
// The server holds the current step (getOnboardingFlow), so closing the
// browser or opening another device resumes on the same screen. Back,
// Continue, Save and exit; Skip only on optional steps. A member who already
// finished setting up sees only "A few new things". Protected answers are
// asked through the existing review cards and the U.S. work authorization
// questions, never through this flow's fields.
//
// The first beta tester (5 Dec 2026): the introduction is shown before sign-up
// (not here); Calendar and calls are in Settings only; Gmail's consent comes
// back to the step after Gmail and starts the first reading; the two U.S.
// questions are a step; the review says what START still needs, each with the
// step that collects it, so Home is ready for START when the flow ends.
// ============================================================================

export { FLOW_KEY, LATER_KEY };

type Values = Record<string, string | number | boolean | string[] | null>;

// The cards a few steps borrow from Settings are loaded when their step is near,
// not with the first screen: the welcome step needs none of them, and together
// they are most of the flow's weight (the résumé reader, the review, Settings).
const CARDS = {
  aiKey: () => import("@/components/mission-control/ai-key"),
  foundation: () => import("@/components/mission-control/foundation-card"),
  resume: () => import("@/components/mission-control/resume-upload"),
  review: () => import("@/components/mission-control/review-card"),
  settings: () => import("@/components/mission-control/settings-controls"),
  roles: () => import("@/components/roles/eligible-roles"),
};
const AiKey = lazy(() => CARDS.aiKey().then((m) => ({ default: m.AiKey })));
const FoundationCard = lazy(() => CARDS.foundation().then((m) => ({ default: m.FoundationCard })));
const ResumeUpload = lazy(() => CARDS.resume().then((m) => ({ default: m.ResumeUpload })));
const ReviewCard = lazy(() => CARDS.review().then((m) => ({ default: m.ReviewCard })));
const ExperienceBlock = lazy(() => CARDS.settings().then((m) => ({ default: m.ExperienceBlock })));
const EligibleRoles = lazy(() => CARDS.roles().then((m) => ({ default: m.EligibleRoles })));

/** The self-identification choices: asked by the foundation card only, never again by the review card under it. */
const SELFID_ASKS = SELFID_CATEGORIES.map((c) => `selfid:${c}`);

/** What each step borrows, fetched while the step before it is on screen. */
const STEP_CARDS: Partial<Record<StepId, Array<keyof typeof CARDS>>> = {
  resume: ["resume"],
  history: ["settings"],
  search_mode: ["roles"],
  foundation: ["foundation", "review"],
  ai: ["aiKey"],
};

function CardLoading() {
  return (
    <div
      className="flex min-h-24 items-center gap-2 text-sm text-muted-foreground"
      aria-busy="true"
    >
      <Loader2 className="size-4 animate-spin motion-reduce:animate-none" aria-hidden /> Loading…
    </div>
  );
}

const SUBTITLE: Partial<Record<StepId, string>> = {
  welcome:
    "A few minutes now, and ApplyNow can apply to jobs for you. You can stop and come back at any step.",
  contact: "Employers use these to reach you about your applications.",
  home: "Used to find jobs within your travel distance. It is never shared beyond your applications.",
  resume:
    "Upload your resume. It is read for your work history and the roles you could be hired for.",
  history: "Check the jobs read from your resume. Fix any title or date that is wrong.",
  background:
    "Your highest education and how long you have worked. Certifications and skills are read from your resume; change your resume to change them.",
  pay: "ApplyNow skips jobs that pay less than this, where the posting says.",
  employment_types: "Choose every kind of work you would take.",
  distance: "How far you will travel to work, and whether you want remote jobs.",
  search_mode:
    "Targeted: only the job titles listed below. Eligible: the roles your resume qualifies you for. Both: all of them. You can change this later in Settings.",
  work_auth:
    "Two questions almost every application asks. Answer each with your own Yes or No; nothing is chosen for you.",
  foundation:
    "Most applications ask these. Answer each once; ApplyNow fills the routine ones for you (you can change them any time in Profile), and the optional questions about yourself can always be declined.",
  gmail:
    "ApplyNow reads replies from employers to keep each application up to date, and confirmation and verification emails arrive there.",
  boards:
    "ApplyNow never signs in to LinkedIn, Indeed, ZipRecruiter, Glassdoor or Monster for you. Jobs found there are sent to the employer's own site, or listed for you to apply to yourself.",
  ai: "Optional: your own AI key can help write tailored answers. ApplyNow works without one, at no cost.",
  review: "Check what ApplyNow will use, then authorize it to apply for you.",
  enter: "You are set up. Nothing is sent until you press START on Home.",
};

/** Remembers that Google's return started the first mailbox reading, so a reload does not start another. */
const FIRST_SYNC_KEY = "applynow.gmail.first-sync";

export function OnboardingFlow() {
  const qc = useQueryClient();
  const navigate = useNavigate();
  const load = useServerFn(getOnboardingFlow);
  const save = useServerFn(saveOnboardingStep);
  const syncMail = useServerFn(gmailSync);
  const flowQ = useQuery({ queryKey: FLOW_KEY, queryFn: () => load(), refetchOnWindowFocus: true });
  const profileQ = useQuery({
    queryKey: ["onboarding-profile"],
    queryFn: async () => {
      const { data, error } = await supabase.from("profile").select("*").eq("id", 1).maybeSingle();
      if (error) throw error;
      return data as Profile | null;
    },
    refetchOnWindowFocus: false,
  });
  const flow = flowQ.data;
  const current = flow?.current ?? "welcome";
  const [values, setValues] = useState<Values>({});
  const [message, setMessage] = useState<string | null>(null);
  const [stale, setStale] = useState(false);
  // Google's return: "Gmail successfully connected" on the step after Gmail, or why it did not connect.
  const [mailBanner, setMailBanner] = useState<StepId | null>(null);
  const [mailNote, setMailNote] = useState<string | null>(null);
  const returned = useRef(false);
  // Pasted resume text not saved yet: Continue saves it first, rather than refusing the step.
  const resumeSave = useRef<(() => Promise<void>) | null>(null);

  // Each step starts from what the record already holds.
  useEffect(() => {
    setValues((flow?.prefill?.[current] ?? {}) as Values);
    setMessage(null);
    setStale(false);
  }, [current, flow?.prefill]);

  // This step's cards and the next one's, so Continue never waits on a download.
  const order = flow?.steps;
  const ids = useMemo(() => (order ?? []).map((s) => s.id), [order]);
  useEffect(() => {
    const next = ids[ids.indexOf(current) + 1];
    for (const id of [current, next]) {
      for (const card of (id && STEP_CARDS[id]) || []) void CARDS[card]().catch(() => undefined);
    }
  }, [current, ids]);

  const move = useMutation({
    mutationFn: (input: { action: FlowAction; values?: Values; target?: string; step?: StepId }) =>
      save({
        data: {
          step: input.step ?? current,
          action: input.action,
          values: input.values ?? {},
          target: input.target ?? "",
        },
      }),
    onSuccess: (r, input) => {
      if (!r.ok) {
        setMessage(r.message);
        setStale(/another device/.test(r.message));
        return;
      }
      qc.setQueryData(FLOW_KEY, r.flow);
      void qc.invalidateQueries({ queryKey: ["onboarding-profile"] });
      void qc.invalidateQueries({ queryKey: ["journey"] });
      if (input.action === "exit") {
        try {
          sessionStorage.setItem(LATER_KEY, "1");
        } catch {
          // Without session storage the flow simply opens again next time.
        }
        void navigate({ to: "/dashboard" });
      } else if (r.flow.completedAt && current === r.flow.current) {
        void navigate({ to: "/dashboard" });
      }
    },
    onError: (e) =>
      setMessage(
        e instanceof Error ? e.message : "That did not save. Check your connection and try again.",
      ),
  });

  // Back from Google's consent page (gmailAuthUrl returnTo, oauthreturn.ts): the address
  // carries gmail=connected|failed. Connected: the first mailbox reading starts once, and the
  // flow moves on to the step after Gmail. Failed: stay on Gmail and say why. The address is
  // cleaned either way, so a reload does neither again.
  useEffect(() => {
    if (returned.current || !flow?.ready) return;
    let params: URLSearchParams;
    try {
      params = new URLSearchParams(window.location.search);
    } catch {
      return;
    }
    const result = params.get("gmail");
    if (result !== "connected" && result !== "failed") return;
    returned.current = true;
    const detail = (params.get("detail") ?? "").slice(0, 300);
    void navigate({ to: "/onboarding", replace: true });
    if (result === "failed") {
      setMailNote(detail || "Gmail did not connect. Press Connect Gmail to try again.");
      return;
    }
    void qc.invalidateQueries({ queryKey: ["gmail-connection"] });
    void qc.invalidateQueries({ queryKey: ["journey"] });
    let first = true;
    try {
      first = sessionStorage.getItem(FIRST_SYNC_KEY) !== detail;
      sessionStorage.setItem(FIRST_SYNC_KEY, detail);
    } catch {
      // Without session storage: once for this page, as the ref already ensures.
    }
    if (first) {
      void syncMail({ data: {} })
        .catch(() => undefined)
        .finally(() => {
          void qc.invalidateQueries({ queryKey: ["gmail-connection"] });
          void qc.invalidateQueries({ queryKey: ["journey"] });
        });
    }
    const ahead = stepAfter(
      "gmail",
      flow.steps.map((s) => s.id),
    );
    setMailBanner(flow.current === "gmail" ? ahead : flow.current);
    if (flow.current === "gmail") move.mutate({ action: "continue", step: "gmail" });
  }, [flow, navigate, qc, syncMail, move]);

  const steps = flow?.steps ?? [];
  const at = Math.max(
    0,
    steps.findIndex((s) => s.id === current),
  );
  const step = steps[at];
  const short = flow?.path === "new_things";
  const pct = steps.length ? Math.round(((at + 1) / steps.length) * 100) : 0;
  const workAuth = useWorkAuth(current === "work_auth");
  // Linda's report (5 Dec 2026): every screening question and self-identification choice is asked on the foundation
  // step, and Continue waits until each is answered, so none comes up after onboarding. The card's own list (same key).
  const loadFoundation = useServerFn(getFoundation);
  const foundationQ = useQuery({
    queryKey: ["foundation"],
    queryFn: () => loadFoundation(),
    enabled: current === "foundation",
    refetchOnWindowFocus: false,
  });
  // What the card itself shows as open (6 Dec 2026: Continue stayed blocked over "the last question above" while
  // every question on the card was answered and saved); the list's own count until the card has reported.
  const [cardOpen, setCardOpen] = useState<number | null>(null);
  const foundationLeft =
    current !== "foundation" ? 0 : cardOpen !== null ? cardOpen : foundationQ.isSuccess ? foundationRequiredOpen(foundationQ.data.items) : 0;
  const mail = useGmailConnection(current === "gmail");
  const mailConnect = useGmailConnect(`/onboarding?step=${stepAfter("gmail", ids) ?? "gmail"}`);

  if (flowQ.isPending) {
    return (
      <Screen>
        <div
          className="flex flex-1 items-center justify-center gap-2 text-sm text-muted-foreground"
          aria-busy="true"
        >
          <Loader2 className="size-4 animate-spin motion-reduce:animate-none" aria-hidden /> Loading
          your setup…
        </div>
      </Screen>
    );
  }
  if (flowQ.isError || !flow) {
    return (
      <Screen>
        <div role="alert" className="m-auto max-w-sm space-y-3 text-center text-sm">
          <p className="text-destructive">Your setup could not be loaded.</p>
          <Button variant="outline" className="min-h-11" onClick={() => void flowQ.refetch()}>
            Try again
          </Button>
        </div>
      </Screen>
    );
  }
  if (!flow.ready) {
    return (
      <Screen>
        <div className="m-auto max-w-sm space-y-3 text-center text-sm text-muted-foreground">
          <p>The new setup is not switched on yet. Your existing settings keep working.</p>
          <Button className="min-h-11" onClick={() => void navigate({ to: "/dashboard" })}>
            Go to Home
          </Button>
        </div>
      </Screen>
    );
  }

  const go = (action: FlowAction, extra?: Values) =>
    move.mutate({ action, values: { ...values, ...shown(current, values), ...(extra ?? {}) } });
  const next = async () => {
    if (current === "resume" && resumeSave.current) {
      try {
        await resumeSave.current();
      } catch (e) {
        setMessage(e instanceof Error ? e.message : "Your resume did not save. Try again.");
        return;
      }
    }
    go("continue");
  };
  const busy = move.isPending;
  // Gmail not connected yet: the step's main action is connecting it; "Connect later" moves on.
  const mailToConnect = current === "gmail" && mail.isSuccess && !mail.data?.connected;
  const blocked =
    (current === "review" && values["authorize"] !== true) ||
    (current === "work_auth" && !workAuthAnswered(workAuth.data)) ||
    // A number no U.S. employer's form takes stops every application that asks for it (6 Dec 2026).
    (current === "contact" && phoneProblem(values["phone"]) !== null) ||
    foundationLeft > 0;
  const label =
    current === "enter"
      ? "Enter ApplyNow"
      : current === "welcome"
        ? "Get started"
        : mailToConnect
          ? "Connect Gmail"
          : "Continue";

  return (
    <Screen>
      <header className="space-y-3 pt-2">
        <div className="flex min-h-11 items-center justify-between gap-2">
          <Button
            variant="ghost"
            className="min-h-11 rounded-full px-3 text-muted-foreground hover:text-foreground"
            disabled={busy || at === 0}
            onClick={() => move.mutate({ action: "back" })}
            aria-label="Back"
          >
            <ChevronLeft aria-hidden /> Back
          </Button>
          <span className="text-center text-xs tabular-nums text-muted-foreground">
            {at + 1} of {steps.length}
          </span>
          <Button
            variant="ghost"
            className="min-h-11 rounded-full px-3 text-muted-foreground hover:text-foreground"
            disabled={busy}
            onClick={() => go("exit")}
          >
            Save and exit
          </Button>
        </div>
        <div
          role="progressbar"
          aria-label={`Step ${at + 1} of ${steps.length}`}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={pct}
          className="h-1 overflow-hidden rounded-full bg-foreground/10"
        >
          <div
            className="h-full rounded-full bg-primary transition-[width] duration-500 ease-out motion-reduce:transition-none"
            style={{ width: `${pct}%` }}
          />
        </div>
      </header>

      <div key={current} className={`flex-1 space-y-6 pb-8 pt-8 sm:pt-12 ${STEP_IN}`}>
        {mailBanner === current ? (
          <p
            role="status"
            className={`flex items-center gap-3 px-4 py-3 text-base font-medium text-foreground ${GLASS}`}
          >
            <CheckCircle2 className="size-6 shrink-0 text-success" aria-hidden />
            Gmail successfully connected
          </p>
        ) : null}
        <div className="space-y-3">
          {short ? <p className="text-sm font-medium text-primary">A few new things</p> : null}
          <h1 className={HEADLINE}>{step?.title ?? "Welcome"}</h1>
          {SUBTITLE[current] ? (
            <p className="text-base leading-relaxed text-muted-foreground sm:text-lg">
              {SUBTITLE[current]}
            </p>
          ) : null}
          {short && current === "search_mode" ? (
            <p className="text-sm text-muted-foreground">
              New in ApplyNow: you can search for the roles your resume qualifies you for, not only
              the titles you typed.
            </p>
          ) : null}
        </div>
        <Suspense fallback={<CardLoading />}>
          <StepBody
            id={current}
            values={values}
            set={(k, v) => setValues((x) => ({ ...x, [k]: v }))}
            profile={profileQ.data ?? null}
            prefill={flow.prefill}
            onResume={() => void qc.invalidateQueries({ queryKey: ["onboarding-profile"] })}
            resumeSave={resumeSave}
            foundationAsks={foundationQ.data?.items.map((i) => i.ask) ?? []}
            onFoundationOpen={setCardOpen}
            nextAbove={
              <Button className={PRIMARY} disabled={busy} onClick={() => void next()}>
                {busy ? (
                  <Loader2 className="animate-spin motion-reduce:animate-none" aria-hidden />
                ) : null}
                Next
              </Button>
            }
            mailNote={mailNote}
            mailError={mailConnect.error}
            steps={ids}
            onFix={(target) => move.mutate({ action: "goto", target })}
            busy={busy}
          />
        </Suspense>
      </div>

      <footer className="sticky bottom-0 -mx-4 space-y-2 bg-gradient-to-t from-background via-background/95 to-background/0 px-4 pb-[max(1rem,env(safe-area-inset-bottom))] pt-6 sm:static sm:mx-0 sm:bg-none sm:px-0 sm:pb-10">
        {message ? (
          <div
            role="alert"
            className="space-y-2 rounded-2xl border border-destructive/40 bg-card/70 p-3 text-sm text-destructive backdrop-blur-xl"
          >
            <p>{message}</p>
            {stale ? (
              <Button variant="outline" className="min-h-11" onClick={() => void flowQ.refetch()}>
                Reload
              </Button>
            ) : null}
          </div>
        ) : null}
        {foundationLeft > 0 ? (
          <p role="status" className="text-center text-sm text-muted-foreground">
            {`Answer the ${foundationLeft === 1 ? "last question" : `${foundationLeft} questions`} above to continue.`}
          </p>
        ) : null}
        <Button
          className={PRIMARY}
          disabled={busy || blocked || mailConnect.busy}
          onClick={() => (mailToConnect ? void mailConnect.start() : void next())}
        >
          {busy || mailConnect.busy ? (
            <Loader2 className="animate-spin motion-reduce:animate-none" aria-hidden />
          ) : null}
          {label}
        </Button>
        {current === "work_auth" && blocked ? (
          <p className="text-center text-sm text-muted-foreground">
            Answer both questions to continue.
          </p>
        ) : null}
        {mailToConnect ? (
          <Button
            variant="ghost"
            className="min-h-11 w-full rounded-2xl text-muted-foreground hover:text-foreground"
            disabled={busy || mailConnect.busy}
            onClick={() => void next()}
          >
            Connect later in Settings
          </Button>
        ) : step?.optional ? (
          <Button
            variant="ghost"
            className="min-h-11 w-full rounded-2xl text-muted-foreground hover:text-foreground"
            disabled={busy}
            onClick={() => move.mutate({ action: "skip" })}
          >
            Skip for now
          </Button>
        ) : null}
      </footer>
    </Screen>
  );
}

function Screen({ children }: { children: ReactNode }) {
  return (
    <div className={`fixed inset-0 z-40 overflow-y-auto bg-background ${BACKDROP}`}>
      {/* The living background inside the overlay too (it paints above the overlay's own fill, under its content). */}
      <LiquidScene />
      <div className="mx-auto flex min-h-full w-full max-w-xl flex-col px-4 pt-[max(0.5rem,env(safe-area-inset-top))] sm:px-6">
        {children}
      </div>
    </div>
  );
}

function TextField({
  id,
  label,
  value,
  onChange,
  type = "text",
  autoComplete,
  inputMode,
  error,
}: {
  id: string;
  label: string;
  value: unknown;
  onChange: (v: string) => void;
  type?: string;
  autoComplete?: string;
  inputMode?: "text" | "numeric" | "tel" | "email" | "url";
  error?: string | null;
}) {
  return (
    <div className="space-y-2">
      <Label htmlFor={id} className="text-sm text-muted-foreground">
        {label}
      </Label>
      <Input
        id={id}
        className="h-14 rounded-2xl border-foreground/15 bg-background/40 px-4 text-base backdrop-blur"
        type={type}
        autoComplete={autoComplete}
        inputMode={inputMode}
        value={value === null || value === undefined ? "" : String(value)}
        onChange={(e) => onChange(e.target.value)}
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? `${id}-error` : undefined}
      />
      {error ? (
        <p id={`${id}-error`} role="alert" className="text-sm text-destructive">
          {error}
        </p>
      ) : null}
    </div>
  );
}

const EDUCATION = [
  "High school",
  "Some college",
  "Associate's",
  "Bachelor's",
  "Master's",
  "Doctorate",
];

function StepBody({
  id,
  values,
  set,
  profile,
  prefill,
  onResume,
  resumeSave,
  nextAbove,
  mailNote,
  mailError,
  steps,
  onFix,
  busy,
  foundationAsks = [],
  onFoundationOpen,
}: {
  id: StepId;
  values: Values;
  set: (k: string, v: Values[string]) => void;
  profile: Profile | null;
  prefill: Record<string, Record<string, unknown>>;
  onResume: () => void;
  resumeSave: { current: (() => Promise<void>) | null };
  /** The step's Next, shown above a long list (Targeted, Eligible, or Both). */
  nextAbove: ReactNode;
  mailNote: string | null;
  mailError: string | null;
  steps: StepId[];
  onFix: (step: StepId) => void;
  busy: boolean;
  /** What the foundation card asks: the review card below it never asks the same again. */
  foundationAsks?: string[];
  /** The foundation card's own count of what it shows as open (onboarding's Continue waits on it). */
  onFoundationOpen?: (open: number) => void;
}) {
  const types = useMemo(
    () =>
      new Set(
        Array.isArray(values["employment_types"]) ? (values["employment_types"] as string[]) : [],
      ),
    [values],
  );
  switch (id) {
    case "welcome":
      return (
        <ol className={`space-y-4 p-5 text-base text-foreground ${GLASS}`}>
          {[
            "Tell us about you and the work you want.",
            "Upload your resume; your work history and roles are read from it.",
            "Answer the questions every application asks, once.",
            "Then press START whenever you are ready.",
          ].map((t, n) => (
            <li key={t} className="flex items-start gap-3">
              <span className="flex size-7 shrink-0 items-center justify-center rounded-full bg-primary/15 text-sm font-semibold text-primary">
                {n + 1}
              </span>
              <span className="pt-0.5">{t}</span>
            </li>
          ))}
        </ol>
      );
    case "contact":
      return (
        <div className={`space-y-4 p-4 sm:p-5 ${GLASS}`}>
          <TextField
            id="full_name"
            label="Full name"
            autoComplete="name"
            value={values["full_name"]}
            onChange={(v) => set("full_name", v)}
          />
          <TextField
            id="preferred_name"
            label="Preferred first name (optional)"
            autoComplete="nickname"
            value={values["preferred_name"]}
            onChange={(v) => set("preferred_name", v)}
          />
          <TextField
            id="email"
            label="Email"
            type="email"
            inputMode="email"
            autoComplete="email"
            value={values["email"]}
            onChange={(v) => set("email", v)}
          />
          <TextField
            id="phone"
            label="Phone"
            type="tel"
            inputMode="tel"
            autoComplete="tel"
            value={values["phone"]}
            onChange={(v) => set("phone", v)}
            error={phoneProblem(values["phone"])}
          />
          <TextField
            id="linkedin_url"
            label="LinkedIn profile link (recommended)"
            type="url"
            inputMode="url"
            autoComplete="url"
            value={values["linkedin_url"]}
            onChange={(v) => set("linkedin_url", v)}
          />
          <p className="text-xs text-muted-foreground">
            Many application forms require it. Without one we write "N/A" there. We only type the link in; nothing is read from LinkedIn.
          </p>
        </div>
      );
    case "home":
      return (
        <div className={`p-4 sm:p-5 ${GLASS}`}>
          <AddressFields values={values} set={set} />
        </div>
      );
    case "resume":
      return profile ? (
        <Glass>
          <ResumeUpload initial={profile} open onUploaded={onResume} saveRef={resumeSave} />
        </Glass>
      ) : (
        <p className="text-sm text-muted-foreground">Loading your record…</p>
      );
    case "history":
      return (
        <Glass>
          <ExperienceBlock open />
        </Glass>
      );
    case "background":
      return (
        <div className="space-y-4">
          <fieldset className="space-y-2">
            <legend className="text-sm font-medium text-foreground">Highest education</legend>
            <div className="grid grid-cols-2 gap-2">
              {EDUCATION.map((e) => (
                <Choice
                  key={e}
                  selected={values["education_level"] === e}
                  onClick={() => set("education_level", e)}
                >
                  {e}
                </Choice>
              ))}
            </div>
          </fieldset>
          <TextField
            id="years_experience"
            label="Years of work experience"
            type="number"
            inputMode="numeric"
            value={values["years_experience"]}
            onChange={(v) => set("years_experience", v === "" ? null : Number(v))}
          />
        </div>
      );
    case "pay":
      return (
        <div className="space-y-2">
          <PayFields yearly={values["salary_min"]} onYearly={(v) => set("salary_min", v)} />
          <p className="text-sm text-muted-foreground">
            Fill either one; the other follows (40 hours a week, 52 weeks). Roles that usually pay
            less are not suggested to you.
          </p>
        </div>
      );
    case "employment_types":
      return (
        <div className="grid grid-cols-2 gap-2">
          {EMPLOYMENT_TYPES.map((t) => (
            <Choice
              key={t.code}
              selected={types.has(t.code)}
              onClick={() => {
                const next = new Set(types);
                if (next.has(t.code)) next.delete(t.code);
                else next.add(t.code);
                set("employment_types", [...next]);
              }}
            >
              {t.label}
            </Choice>
          ))}
        </div>
      );
    case "distance": {
      const radius =
        typeof values["radius_miles"] === "number" ? (values["radius_miles"] as number) : 25;
      return (
        <div className="space-y-5">
          <div className="space-y-2">
            <Label htmlFor="radius">Travel up to {radius} miles</Label>
            <input
              id="radius"
              type="range"
              min={0}
              max={100}
              step={5}
              value={radius}
              onChange={(e) => set("radius_miles", Number(e.target.value))}
              className="h-11 w-full accent-primary"
            />
          </div>
          <ToggleRow
            id="include_remote"
            label="Include remote jobs"
            checked={values["include_remote"] === true}
            onChange={(v) => set("include_remote", v)}
          />
          <ToggleRow
            id="remote_only"
            label="Remote jobs only"
            checked={values["remote_only"] === true}
            onChange={(v) => set("remote_only", v)}
          />
        </div>
      );
    }
    case "search_mode":
      // The first beta tester: Next sits above the suggested titles too, so nobody has to
      // scroll the whole list to move on (the footer's Continue stays).
      return <EligibleRoles showTitle={false} beforeList={nextAbove} />;
    case "work_auth":
      return <WorkAuthStep />;
    case "foundation":
      return (
        <div className="space-y-4">
          <Glass>
            <FoundationCard onOpenChange={onFoundationOpen} />
          </Glass>
          <Glass>
            <ReviewCard mode="setup" excludedKeys={[...SELFID_ASKS, ...foundationAsks]} />
          </Glass>
        </div>
      );
    case "gmail":
      return (
        <div className="space-y-4">
          <GmailStep note={mailNote} connectError={mailError} />
          <OutreachChoice />
        </div>
      );
    case "boards":
      return (
        <Glass>
          <p className="text-base text-muted-foreground">
            Employer portal accounts can be added later in Settings, under Applying. There is
            nothing to connect here now.
          </p>
        </Glass>
      );
    case "ai":
      return (
        <Glass>
          <AiKey primaryOnly />
        </Glass>
      );
    case "review":
      return (
        <div className="space-y-4">
          <StartReadiness steps={steps} onFix={onFix} busy={busy} />
          <dl className={`divide-y divide-foreground/10 text-sm ${GLASS}`}>
            <Row label="Name" value={prefill["contact"]?.["full_name"]} />
            <Row label="Email" value={prefill["contact"]?.["email"]} />
            <Row
              label="Home"
              value={[prefill["home"]?.["city"], prefill["home"]?.["state"]]
                .filter(Boolean)
                .join(", ")}
            />
            <Row
              label="Resume"
              value={profile?.resume_file_name ?? (profile?.resume_text ? "On file" : "")}
            />
            <Row
              label="Minimum pay"
              value={
                prefill["pay"]?.["salary_min"]
                  ? `$${Number(prefill["pay"]?.["salary_min"]).toLocaleString()}`
                  : ""
              }
            />
            <Row
              label="Travel"
              value={
                prefill["distance"]
                  ? `${prefill["distance"]?.["radius_miles"] ?? "—"} miles${prefill["distance"]?.["remote_only"] ? ", remote only" : prefill["distance"]?.["include_remote"] ? ", plus remote" : ""}`
                  : ""
              }
            />
          </dl>
          <div className={`flex items-start gap-3 p-4 ${GLASS}`}>
            <Checkbox
              id="authorize"
              className="mt-1 size-5"
              checked={values["authorize"] === true}
              onCheckedChange={(v) => set("authorize", v === true)}
            />
            <Label htmlFor="authorize" className="text-sm leading-relaxed">
              I authorize ApplyNow to apply to jobs for me, using only my resume and the answers I
              gave. Nothing is sent until I press START, and STOP pauses everything.
            </Label>
          </div>
          <ConsentAllChoice className={`p-4 ${GLASS}`} />
          <AssessAutoChoice className={`p-4 ${GLASS}`} />
          <WorkStyleChoice className={`p-4 ${GLASS}`} />
        </div>
      );
    case "enter":
      return (
        <p className="text-base text-foreground">Go to Home to press START when you are ready.</p>
      );
    default:
      return null;
  }
}

/**
 * What START still needs, on the review step (journey.ts startPreconditions,
 * read as Home reads it): "Ready for START" when nothing is, otherwise each
 * missing thing with the onboarding step that collects it, so the flow never
 * ends with Home saying "a few things are needed first".
 */
function StartReadiness({
  steps,
  onFix,
  busy,
}: {
  steps: StepId[];
  onFix: (step: StepId) => void;
  busy: boolean;
}) {
  const load = useServerFn(getJourney);
  const q = useQuery({
    queryKey: ["journey"],
    queryFn: () => load(),
    staleTime: 0,
    refetchOnMount: "always",
  });
  if (q.isPending) {
    return (
      <div className={`flex items-center gap-2 p-4 text-sm text-muted-foreground ${GLASS}`}>
        <Loader2 className="size-4 animate-spin motion-reduce:animate-none" aria-hidden /> Checking
        what START needs…
      </div>
    );
  }
  if (q.isError || !q.data) return null;
  const items = q.data.preconditions
    .filter((p) => !p.met)
    .flatMap((p) =>
      (p.missing?.length ? p.missing : [p.why]).map((m) => ({
        key: `${p.key}:${m}`,
        text: m.charAt(0).toUpperCase() + m.slice(1),
        step: stepForMissing(p.key, m),
      })),
    );
  if (!items.length) {
    return (
      <p
        role="status"
        className={`flex items-center gap-3 px-4 py-3 text-base font-medium text-foreground ${GLASS}`}
      >
        <CheckCircle2 className="size-6 shrink-0 text-success" aria-hidden />
        Ready for START: everything ApplyNow needs is on file.
      </p>
    );
  }
  return (
    <div className={`space-y-3 p-4 ${GLASS}`}>
      <p className="text-base font-medium text-foreground">Still needed before START</p>
      <ul className="space-y-2">
        {items.map((i) => (
          <li key={i.key} className="flex items-center justify-between gap-3 text-sm">
            <span className="min-w-0 break-words text-muted-foreground">{i.text}</span>
            {i.step && steps.includes(i.step) ? (
              <Button
                variant="outline"
                className="min-h-11 shrink-0 rounded-xl"
                disabled={busy}
                onClick={() => onFix(i.step as StepId)}
              >
                Fix
              </Button>
            ) : null}
          </li>
        ))}
      </ul>
    </div>
  );
}

/**
 * What a step shows as already chosen is saved with it: the distance step shows
 * 25 miles and both switches off before anything is touched, and Continue used
 * to save none of that (the review then said "Travel: Not given").
 */
function shown(id: StepId, values: Values): Values {
  if (id !== "distance") return {};
  return {
    radius_miles: typeof values["radius_miles"] === "number" ? values["radius_miles"] : 25,
    include_remote: values["include_remote"] === true,
    remote_only: values["remote_only"] === true,
  };
}

function Glass({ children }: { children: ReactNode }) {
  return <div className={`p-4 sm:p-5 ${GLASS}`}>{children}</div>;
}

function Choice({
  selected,
  onClick,
  children,
}: {
  selected: boolean;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      aria-pressed={selected}
      onClick={onClick}
      className={`${TILE} ${selected ? TILE_ON : TILE_OFF}`}
    >
      {children}
    </button>
  );
}

function ToggleRow({
  id,
  label,
  checked,
  onChange,
}: {
  id: string;
  label: string;
  checked: boolean;
  onChange: (v: boolean) => void;
}) {
  return (
    <div className={`flex min-h-14 items-center justify-between gap-3 px-4 ${GLASS}`}>
      <Label htmlFor={id} className="text-base">
        {label}
      </Label>
      <Switch id={id} checked={checked} onCheckedChange={onChange} />
    </div>
  );
}

function Row({ label, value }: { label: string; value: unknown }) {
  const v = value === null || value === undefined || value === "" ? "Not given" : String(value);
  return (
    <div className="flex min-h-11 items-center justify-between gap-3 px-3">
      <dt className="text-muted-foreground">{label}</dt>
      <dd className="text-right text-foreground">{v}</dd>
    </div>
  );
}
