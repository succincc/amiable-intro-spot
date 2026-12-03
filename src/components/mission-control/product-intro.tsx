import { useEffect, useState } from "react";
import { BriefcaseBusiness, Inbox, ListChecks, Power, type LucideIcon } from "lucide-react";

import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { BACKDROP, HEADLINE, PRIMARY } from "@/components/onboarding/look";

// ============================================================================
// ProductIntro: the one-time introduction after onboarding.
//
// This is GEN-ROLES's stand-in, written to the contract agreed through the
// coordinator (same path, name and props). UI-SHELL's version replaces this
// file at merge.
//
// It never marks itself seen; the caller does, with setIntroSeen. It never
// starts autopilot: "Start" only calls onStart, and the caller routes to Home,
// where the person presses START themselves.
// ============================================================================

type Card = { icon: LucideIcon; title: string; body: string };

const CARDS: Card[] = [
  {
    icon: BriefcaseBusiness,
    title: "ApplyNow finds jobs for you",
    body: "It searches employers' own career sites for the roles you chose or approved, near you or remote, at or above your minimum pay.",
  },
  {
    icon: ListChecks,
    title: "It applies with your answers only",
    body: "Every application uses your resume and the answers you confirmed. When a form asks something new, it waits and asks you. It never guesses.",
  },
  {
    icon: Inbox,
    title: "It keeps track of replies",
    body: "Confirmations, interviews and next steps from employers are matched to each application in your Gmail, so you always see where things stand.",
  },
  {
    icon: Power,
    title: "You are in control",
    body: "Nothing is sent until you press START on Home, and STOP pauses everything at once.",
  },
];

export function ProductIntro({
  open,
  onClose,
  onStart,
}: {
  open: boolean;
  onClose: () => void;
  onStart?: () => void;
}) {
  const [i, setI] = useState(0);
  useEffect(() => {
    if (open) setI(0);
  }, [open]);
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);
  if (!open) return null;
  const card = CARDS[i] ?? CARDS[0]!;
  const Icon = card.icon;
  const last = i === CARDS.length - 1;
  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="intro-title"
      className={`fixed inset-0 z-50 flex flex-col bg-background ${BACKDROP} px-4 pb-[max(1rem,env(safe-area-inset-bottom))] pt-[max(1rem,env(safe-area-inset-top))]`}
    >
      <div className="flex justify-end">
        <Button variant="ghost" className="min-h-11" onClick={onClose}>
          Skip
        </Button>
      </div>
      <div className="mx-auto flex w-full max-w-md flex-1 flex-col items-center justify-center gap-6 text-center">
        <div className="flex size-20 items-center justify-center rounded-3xl bg-primary/10 text-primary">
          <Icon className="size-10" aria-hidden />
        </div>
        <h2 id="intro-title" className={HEADLINE}>
          {card.title}
        </h2>
        <p className="text-base text-muted-foreground">{card.body}</p>
        <div className="flex gap-2" aria-label={`Card ${i + 1} of ${CARDS.length}`}>
          {CARDS.map((c, n) => (
            <span
              key={c.title}
              className={cn("h-2 w-2 rounded-full", n === i ? "bg-primary" : "bg-muted")}
            />
          ))}
        </div>
      </div>
      <div className="mx-auto flex w-full max-w-md gap-2">
        {last ? (
          <>
            <Button
              variant="outline"
              className="h-14 flex-1 rounded-2xl text-base"
              onClick={onClose}
            >
              Not yet
            </Button>
            <Button
              className={cn(PRIMARY, "flex-1")}
              onClick={() => (onStart ? onStart() : onClose())}
            >
              Start
            </Button>
          </>
        ) : (
          <>
            {i > 0 ? (
              <Button
                variant="outline"
                className="h-14 flex-1 rounded-2xl text-base"
                onClick={() => setI(i - 1)}
              >
                Back
              </Button>
            ) : null}
            <Button className={cn(PRIMARY, "flex-1")} onClick={() => setI(i + 1)}>
              Next
            </Button>
          </>
        )}
      </div>
    </div>
  );
}
