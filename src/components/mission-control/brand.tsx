import { useState } from "react";
import { Link } from "@tanstack/react-router";
import { UserRound } from "lucide-react";

import { Button } from "@/components/ui/button";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { BETA_TEXT, SIGNATURE } from "@/lib/brand";
import { cn } from "@/lib/utils";
import { ReportProblem } from "./report-problem";

/** The wordmark: lowercase "applynow." in heavy, tight display type (the owner's reference). */
export function Wordmark({ className, size = "md" }: { className?: string; size?: "md" | "lg" }) {
  return (
    <span
      className={cn(
        "font-display font-extrabold leading-none text-foreground",
        size === "lg" ? "text-[2.5rem]" : "text-[1.625rem]",
        className,
      )}
    >
      applynow<span className="text-primary">.</span>
    </span>
  );
}

/** The understated Beta pill; tapping it opens the Beta sheet, which leads to Report a problem. */
export function BetaPill({ className }: { className?: string }) {
  const [open, setOpen] = useState(false);
  const [reporting, setReporting] = useState(false);
  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        aria-haspopup="dialog"
        aria-label="Beta: about this test version"
        className={cn(
          // The button is the 44px tap area; the small pill inside it is what shows. -my keeps the row's height.
          "group -my-2.5 inline-flex min-h-11 min-w-11 items-center justify-center rounded-full focus-visible:outline-none",
          className,
        )}
      >
        <span className="inline-flex items-center rounded-full border border-white/30 bg-white/[0.04] px-2.5 py-0.5 text-[11px] font-medium uppercase tracking-[0.08em] text-foreground/90 group-focus-visible:ring-2 group-focus-visible:ring-ring">
          Beta
        </span>
      </button>
      <Sheet open={open} onOpenChange={setOpen}>
        <SheetContent
          side="bottom"
          className="mx-auto max-w-lg sm:bottom-6 sm:rounded-3xl sm:border"
        >
          <SheetHeader className="pr-10 text-left">
            <SheetTitle>ApplyNow Beta</SheetTitle>
            <SheetDescription className="text-base leading-relaxed text-foreground">
              {BETA_TEXT}
            </SheetDescription>
          </SheetHeader>
          <div className="mt-6 flex flex-col gap-3 sm:flex-row">
            <Button
              type="button"
              className="w-full sm:w-auto"
              onClick={() => {
                setOpen(false);
                setReporting(true);
              }}
            >
              Report a problem
            </Button>
            <Button
              type="button"
              variant="outline"
              className="w-full sm:w-auto"
              onClick={() => setOpen(false)}
            >
              Close
            </Button>
          </div>
        </SheetContent>
      </Sheet>
      <ReportProblem open={reporting} onClose={() => setReporting(false)} />
    </>
  );
}

/** "Powered by Powerhouse-grade technology." in small, refined type; optionally with a link to About. */
export function PoweredBy({
  className,
  withAbout = false,
}: {
  className?: string;
  withAbout?: boolean;
}) {
  return (
    <p className={cn("text-center text-xs tracking-[0.08em] text-muted-foreground", className)}>
      <span>{SIGNATURE}</span>
      {withAbout ? (
        <>
          {" "}
          <Link
            to="/about"
            className="inline-flex min-h-11 items-center px-1 text-primary underline-offset-4 hover:underline"
          >
            About ApplyNow
          </Link>
        </>
      ) : null}
    </p>
  );
}

/** The round translucent avatar button at the top right: the person's Profile. */
export function AvatarButton({ className }: { className?: string }) {
  return (
    <Link
      to="/profile"
      aria-label="Your profile"
      className={cn(
        "flex size-11 shrink-0 items-center justify-center rounded-full border border-white/15 bg-white/10 text-foreground backdrop-blur-md transition-colors duration-200 hover:bg-white/20",
        className,
      )}
    >
      <UserRound className="size-5" aria-hidden="true" />
    </Link>
  );
}
