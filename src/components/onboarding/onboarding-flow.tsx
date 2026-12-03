import { useEffect, useMemo, useState, type ReactNode } from "react";
import { useNavigate } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { ChevronLeft, Loader2 } from "lucide-react";

import { AiKey } from "@/components/mission-control/ai-key";
import { AvailabilityCard } from "@/components/mission-control/availability-card";
import { EMPLOYMENT_TYPES } from "@/components/mission-control/employment-types";
import { FoundationCard } from "@/components/mission-control/foundation-card";
import { GmailSettings } from "@/components/mission-control/gmail-settings";
import { ProductIntro } from "@/components/mission-control/product-intro";
import { ResumeUpload } from "@/components/mission-control/resume-upload";
import { ReviewCard } from "@/components/mission-control/review-card";
import { ExperienceBlock } from "@/components/mission-control/settings-controls";
import { EligibleRoles } from "@/components/roles/eligible-roles";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Progress } from "@/components/ui/progress";
import { Switch } from "@/components/ui/switch";
import { supabase } from "@/integrations/supabase/client";
import type { Profile } from "@/hooks/use-mission-control";
import { getOnboardingFlow, saveOnboardingStep, setIntroSeen } from "@/lib/onboardflow.functions";
import type { FlowAction, StepId } from "@/lib/onboardflow";

// ============================================================================
// The onboarding flow (Genesis GEN-ROLES): one step per screen, iPhone-style.
// The server holds the current step (getOnboardingFlow), so closing the
// browser or opening another device resumes on the same screen. Back,
// Continue, Save and exit; Skip only on optional steps. A member who already
// finished setting up sees only "A few new things". Protected answers are
// asked through the existing review cards, never through this flow's fields.
// ============================================================================

export const FLOW_KEY = ["onboarding-flow"] as const;
export const LATER_KEY = "applynow-onboarding-later";

type Values = Record<string, string | number | boolean | string[] | null>;

const SUBTITLE: Partial<Record<StepId, string>> = {
  welcome:
    "A few minutes now, and ApplyNow can apply to jobs for you. You can stop and come back at any step.",
  contact: "Employers use these to reach you about your applications.",
  home: "Used to find jobs within your travel distance. It is never shared beyond your applications.",
  resume:
    "Upload your resume. It is read for your work history and the roles you could be hired for.",
  history: "Check the jobs read from your resume. Fix any title or date that is wrong.",
  background:
    "Your certifications and skills are read from your resume. Change your resume to change them.",
  pay: "ApplyNow skips jobs that pay less than this, where the posting says.",
  employment_types: "Choose every kind of work you would take.",
  distance: "How far you will travel to work, and whether you want remote jobs.",
  search_mode: "Search for the titles you chose, the roles your resume qualifies you for, or both.",
  foundation:
    "Most applications ask these. Answer each once. Nothing is assumed for you, and the optional questions about yourself can always be declined.",
  gmail:
    "ApplyNow reads replies from employers to keep each application up to date. You can connect later in Settings.",
  boards:
    "ApplyNow never signs in to LinkedIn, Indeed, ZipRecruiter, Glassdoor or Monster for you. Jobs found there are sent to the employer's own site, or listed for you to apply to yourself.",
  ai: "Optional: your own AI key can help write tailored answers. ApplyNow works without one, at no cost.",
  calendar: "Optional: when you are free for interviews, so a booking never clashes.",
  review: "Check what ApplyNow will use, then authorize it to apply for you.",
  intro: "How ApplyNow works, in four short cards.",
  enter: "You are set up. Nothing is sent until you press START on Home.",
};

export function OnboardingFlow() {
  const qc = useQueryClient();
  const navigate = useNavigate();
  const load = useServerFn(getOnboardingFlow);
  const save = useServerFn(saveOnboardingStep);
  const seen = useServerFn(setIntroSeen);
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
  const [introOpen, setIntroOpen] = useState(false);

  // Each step starts from what the record already holds.
  useEffect(() => {
    setValues((flow?.prefill?.[current] ?? {}) as Values);
    setMessage(null);
    setStale(false);
    setIntroOpen(current === "intro");
  }, [current, flow?.prefill]);

  const move = useMutation({
    mutationFn: (input: { action: FlowAction; values?: Values; target?: string }) =>
      save({
        data: {
          step: current,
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

  const steps = flow?.steps ?? [];
  const at = Math.max(
    0,
    steps.findIndex((s) => s.id === current),
  );
  const step = steps[at];
  const short = flow?.path === "new_things";
  const pct = steps.length ? Math.round(((at + 1) / steps.length) * 100) : 0;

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
    move.mutate({ action, values: { ...values, ...(extra ?? {}) } });
  const busy = move.isPending;
  const finishIntro = async () => {
    setIntroOpen(false);
    try {
      await seen({ data: { seen: true } });
    } catch {
      // The introduction can be opened again from Settings either way.
    }
    go("continue");
  };

  return (
    <Screen>
      <header className="space-y-3">
        <div className="flex min-h-11 items-center justify-between gap-2">
          <Button
            variant="ghost"
            className="min-h-11 px-2"
            disabled={busy || at === 0}
            onClick={() => move.mutate({ action: "back" })}
            aria-label="Back"
          >
            <ChevronLeft aria-hidden /> Back
          </Button>
          <span className="text-center text-sm leading-tight text-muted-foreground">
            {at + 1} of {steps.length}
          </span>
          <Button
            variant="ghost"
            className="min-h-11 px-2"
            disabled={busy}
            onClick={() => go("exit")}
          >
            Save and exit
          </Button>
        </div>
        <Progress value={pct} aria-label={`Step ${at + 1} of ${steps.length}`} />
      </header>

      <div className="flex-1 space-y-4 py-6">
        <div className="space-y-2">
          {short ? <p className="text-sm font-medium text-primary">A few new things</p> : null}
          <h1 className="text-2xl font-semibold text-foreground">{step?.title ?? "Welcome"}</h1>
          {SUBTITLE[current] ? (
            <p className="text-base text-muted-foreground">{SUBTITLE[current]}</p>
          ) : null}
          {short && current === "search_mode" ? (
            <p className="text-sm text-muted-foreground">
              New in ApplyNow: you can search for the roles your resume qualifies you for, not only
              the titles you typed.
            </p>
          ) : null}
        </div>
        <StepBody
          id={current}
          values={values}
          set={(k, v) => setValues((x) => ({ ...x, [k]: v }))}
          profile={profileQ.data ?? null}
          prefill={flow.prefill}
          onResume={() => void qc.invalidateQueries({ queryKey: ["onboarding-profile"] })}
        />
      </div>

      <footer className="sticky bottom-0 -mx-4 space-y-2 border-t border-border bg-background px-4 pb-[max(1rem,env(safe-area-inset-bottom))] pt-3">
        {message ? (
          <div
            role="alert"
            className="space-y-2 rounded-lg border border-destructive/40 bg-card p-3 text-sm text-destructive"
          >
            <p>{message}</p>
            {stale ? (
              <Button variant="outline" className="min-h-11" onClick={() => void flowQ.refetch()}>
                Reload
              </Button>
            ) : null}
          </div>
        ) : null}
        <Button
          className="min-h-12 w-full text-base"
          disabled={busy || (current === "review" && values["authorize"] !== true)}
          onClick={() => (current === "intro" ? setIntroOpen(true) : go("continue"))}
        >
          {busy ? (
            <Loader2 className="animate-spin motion-reduce:animate-none" aria-hidden />
          ) : null}
          {current === "enter"
            ? "Enter ApplyNow"
            : current === "welcome"
              ? "Get started"
              : current === "intro"
                ? "Show me"
                : "Continue"}
        </Button>
        {step?.optional ? (
          <Button
            variant="ghost"
            className="min-h-11 w-full"
            disabled={busy}
            onClick={() => move.mutate({ action: "skip" })}
          >
            Skip for now
          </Button>
        ) : null}
      </footer>

      <ProductIntro
        open={introOpen}
        onClose={() => void finishIntro()}
        onStart={() => void finishIntro()}
      />
    </Screen>
  );
}

function Screen({ children }: { children: ReactNode }) {
  return (
    <div className="fixed inset-0 z-40 overflow-y-auto bg-background">
      <div className="mx-auto flex min-h-full w-full max-w-lg flex-col px-4 pt-[max(0.5rem,env(safe-area-inset-top))]">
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
}: {
  id: string;
  label: string;
  value: unknown;
  onChange: (v: string) => void;
  type?: string;
  autoComplete?: string;
  inputMode?: "text" | "numeric" | "tel" | "email";
}) {
  return (
    <div className="space-y-1">
      <Label htmlFor={id}>{label}</Label>
      <Input
        id={id}
        className="min-h-11 text-base"
        type={type}
        autoComplete={autoComplete}
        inputMode={inputMode}
        value={value === null || value === undefined ? "" : String(value)}
        onChange={(e) => onChange(e.target.value)}
      />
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
}: {
  id: StepId;
  values: Values;
  set: (k: string, v: Values[string]) => void;
  profile: Profile | null;
  prefill: Record<string, Record<string, unknown>>;
  onResume: () => void;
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
        <ul className="space-y-2 text-base text-foreground">
          <li>Tell us about you and the work you want.</li>
          <li>Upload your resume; your work history and roles are read from it.</li>
          <li>Answer the questions every application asks, once.</li>
          <li>Then press START whenever you are ready.</li>
        </ul>
      );
    case "contact":
      return (
        <div className="space-y-3">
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
          />
        </div>
      );
    case "home":
      return (
        <div className="space-y-3">
          <TextField
            id="address"
            label="Street address"
            autoComplete="street-address"
            value={values["address"]}
            onChange={(v) => set("address", v)}
          />
          <TextField
            id="city"
            label="City"
            autoComplete="address-level2"
            value={values["city"]}
            onChange={(v) => set("city", v)}
          />
          <div className="grid grid-cols-2 gap-3">
            <TextField
              id="state"
              label="State"
              autoComplete="address-level1"
              value={values["state"]}
              onChange={(v) => set("state", v)}
            />
            <TextField
              id="postal_code"
              label="ZIP code"
              inputMode="numeric"
              autoComplete="postal-code"
              value={values["postal_code"]}
              onChange={(v) => set("postal_code", v)}
            />
          </div>
          <TextField
            id="country"
            label="Country"
            autoComplete="country-name"
            value={values["country"]}
            onChange={(v) => set("country", v)}
          />
        </div>
      );
    case "resume":
      return profile ? (
        <ResumeUpload initial={profile} open onUploaded={onResume} />
      ) : (
        <p className="text-sm text-muted-foreground">Loading your record…</p>
      );
    case "history":
      return <ExperienceBlock />;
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
          <TextField
            id="salary_min"
            label="Minimum yearly pay (USD)"
            inputMode="numeric"
            value={values["salary_min"]}
            onChange={(v) =>
              set(
                "salary_min",
                v.replace(/[^\d]/g, "") === "" ? null : Number(v.replace(/[^\d]/g, "")),
              )
            }
          />
          <p className="text-sm text-muted-foreground">
            Roles that usually pay less are not suggested to you.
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
      return <EligibleRoles showTitle={false} />;
    case "foundation":
      return (
        <div className="space-y-4">
          <FoundationCard />
          <ReviewCard mode="setup" />
        </div>
      );
    case "gmail":
      return <GmailSettings />;
    case "boards":
      return (
        <p className="text-sm text-muted-foreground">
          Employer portal accounts can be added later in Settings, under Applying. There is nothing
          to connect here now.
        </p>
      );
    case "ai":
      return <AiKey primaryOnly />;
    case "calendar":
      return <AvailabilityCard hideId />;
    case "review":
      return (
        <div className="space-y-4">
          <dl className="divide-y divide-border rounded-xl border border-border bg-card text-sm">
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
          <div className="flex items-start gap-3 rounded-xl border border-border bg-card p-3">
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
        </div>
      );
    case "intro":
      return (
        <p className="text-sm text-muted-foreground">Press Show me to see the introduction.</p>
      );
    case "enter":
      return (
        <p className="text-base text-foreground">Go to Home to press START when you are ready.</p>
      );
    default:
      return null;
  }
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
      className={
        selected
          ? "min-h-11 rounded-xl border border-primary bg-primary/10 px-3 text-sm font-medium text-foreground"
          : "min-h-11 rounded-xl border border-border bg-card px-3 text-sm text-foreground hover:bg-accent"
      }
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
    <div className="flex min-h-11 items-center justify-between gap-3 rounded-xl border border-border bg-card px-3">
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
