import { useEffect, useRef, useState, type ComponentType } from "react";
import * as DialogPrimitive from "@radix-ui/react-dialog";
import {
  CalendarCheck,
  ChevronLeft,
  ChevronRight,
  Cloud,
  Compass,
  FileText,
  ListChecks,
  Power,
  Rocket,
  Send,
  Sparkles,
} from "lucide-react";

import { Button } from "@/components/ui/button";
import { INTRO_CARDS, INTRO_WELCOME, SIGNATURE } from "@/lib/brand";
import { cn } from "@/lib/utils";

const ICONS: Record<string, ComponentType<{ className?: string }>> = {
  welcome: Rocket,
  applies: Send,
  servers: Cloud,
  eligible: Compass,
  resume: FileText,
  qzero: ListChecks,
  messages: CalendarCheck,
  connected: Sparkles,
  start: Power,
};

type Card = { key: string; title: string; body: string; credit?: string };
const WITH_WELCOME: readonly Card[] = [INTRO_WELCOME, ...INTRO_CARDS];

/**
 * The product introduction: a short full-screen sequence, one idea per card,
 * swipeable (or arrow keys, or Next / Back), skippable at any point. It opens
 * on the welcome card (INTRO_WELCOME, with its credit line) unless `welcome`
 * is false. Shown once on a new member's first sign-in after approval, leading
 * into onboarding (onboarding/first-login-intro.tsx), and replayed from
 * Settings; never before sign-up (the owner, 5 Dec 2026).
 *
 * Contract (binding, Genesis): onClose on Skip, dismiss and the last card's
 * "Not yet"; onStart on the last card's "Start". With `doneLabel` (before
 * sign-up, where nothing starts yet) the last card has one button of that
 * name, calling onClose: "Start" there read as START. It never marks itself seen
 * and never changes autopilot: callers do both. Motion is short and stops
 * entirely under prefers-reduced-motion (styles.css).
 */
export function ProductIntro({
  open,
  onClose,
  onStart,
  doneLabel,
  welcome = true,
}: {
  open: boolean;
  onClose: () => void;
  onStart?: () => void;
  doneLabel?: string;
  welcome?: boolean;
}) {
  const [index, setIndex] = useState(0);
  const startX = useRef<number | null>(null);
  const cards: readonly Card[] = welcome ? WITH_WELCOME : INTRO_CARDS;
  const last = cards.length - 1;
  const card = cards[index] ?? cards[0]!;
  const Icon = ICONS[card.key] ?? Send;

  useEffect(() => {
    if (open) setIndex(0);
  }, [open]);

  const go = (next: number) => setIndex(Math.max(0, Math.min(last, next)));

  return (
    <DialogPrimitive.Root open={open} onOpenChange={(next) => (next ? undefined : onClose())}>
      <DialogPrimitive.Portal>
        <DialogPrimitive.Content
          aria-describedby="product-intro-body"
          onKeyDown={(e) => {
            if (e.key === "ArrowRight") go(index + 1);
            if (e.key === "ArrowLeft") go(index - 1);
          }}
          onPointerDown={(e) => {
            startX.current = e.clientX;
          }}
          onPointerUp={(e) => {
            if (startX.current === null) return;
            const dx = e.clientX - startX.current;
            startX.current = null;
            if (Math.abs(dx) > 48) go(index + (dx < 0 ? 1 : -1));
          }}
          className="fixed inset-0 z-50 flex flex-col overflow-y-auto bg-background text-foreground outline-none"
          style={{ backgroundImage: "var(--app-gradient)" }}
        >
          <div className="mx-auto flex w-full max-w-lg flex-1 flex-col px-4 pb-[max(1.5rem,env(safe-area-inset-bottom))] pt-4">
            <div className="flex items-center justify-between">
              <span className="text-sm text-muted-foreground" aria-live="polite">
                {index + 1} of {cards.length}
              </span>
              {index < last ? (
                <Button type="button" variant="ghost" onClick={onClose}>
                  Skip
                </Button>
              ) : (
                <span className="h-11" />
              )}
            </div>

            <div
              key={card.key}
              className="ap-rise flex flex-1 flex-col items-center justify-center gap-8 py-8 text-center"
            >
              <div
                className="glass flex size-32 items-center justify-center rounded-[2rem]"
                aria-hidden="true"
              >
                <Icon className="ap-float size-14 text-primary" />
              </div>
              <div className="space-y-3">
                <DialogPrimitive.Title className="type-title">{card.title}</DialogPrimitive.Title>
                <DialogPrimitive.Description
                  id="product-intro-body"
                  className="mx-auto max-w-sm text-lg leading-relaxed text-muted-foreground"
                >
                  {card.body}
                </DialogPrimitive.Description>
                {card.credit ? (
                  <p className="mx-auto max-w-sm pt-2 text-xs leading-relaxed tracking-wide text-muted-foreground/80">
                    {card.credit}
                  </p>
                ) : null}
              </div>
            </div>

            <div
              className="-mx-4 flex justify-center py-4"
              role="tablist"
              aria-label="Introduction cards"
            >
              {cards.map((c, i) => (
                <button
                  key={c.key}
                  type="button"
                  role="tab"
                  aria-selected={i === index}
                  aria-label={`Card ${i + 1}: ${c.title}`}
                  onClick={() => go(i)}
                  className="flex h-11 max-w-10 flex-1 items-center justify-center"
                >
                  <span
                    className={cn(
                      "block h-2 rounded-full transition-all duration-200",
                      i === index ? "w-6 bg-primary" : "w-2 bg-muted-foreground/50",
                    )}
                  />
                </button>
              ))}
            </div>

            {index < last ? (
              <div className="flex gap-3">
                <Button
                  type="button"
                  variant="outline"
                  className="flex-1"
                  disabled={index === 0}
                  onClick={() => go(index - 1)}
                >
                  <ChevronLeft aria-hidden="true" /> Back
                </Button>
                <Button type="button" className="flex-1" onClick={() => go(index + 1)}>
                  Next <ChevronRight aria-hidden="true" />
                </Button>
              </div>
            ) : doneLabel ? (
              <div className="flex flex-col gap-3">
                <Button type="button" size="lg" onClick={onClose}>
                  {doneLabel}
                </Button>
                <p className="pt-2 text-center text-xs tracking-wide text-muted-foreground">
                  {SIGNATURE}
                </p>
              </div>
            ) : (
              <div className="flex flex-col gap-3">
                <Button type="button" size="lg" onClick={() => (onStart ? onStart() : onClose())}>
                  Start
                </Button>
                <Button type="button" variant="outline" size="lg" onClick={onClose}>
                  Not yet
                </Button>
                <p className="pt-2 text-center text-xs tracking-wide text-muted-foreground">
                  {SIGNATURE}
                </p>
              </div>
            )}
          </div>
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}
