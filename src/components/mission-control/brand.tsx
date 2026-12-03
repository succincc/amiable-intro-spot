import { useState } from "react";
import { Link } from "@tanstack/react-router";
import { Send } from "lucide-react";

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

/** The ApplyNow mark: a simple rising path in a rounded square, then the name. */
export function Wordmark({ className, size = "md" }: { className?: string; size?: "md" | "lg" }) {
  const box = size === "lg" ? "size-11 rounded-2xl" : "size-8 rounded-xl";
  const icon = size === "lg" ? "size-6" : "size-4";
  return (
    <span className={cn("inline-flex items-center gap-2.5", className)}>
      <span
        className={cn(
          "flex items-center justify-center bg-primary text-primary-foreground shadow-[0_8px_24px_-10px_rgb(142_188_238/0.9)]",
          box,
        )}
        aria-hidden="true"
      >
        <Send className={icon} />
      </span>
      <span
        className={cn(
          "font-semibold tracking-tight text-foreground",
          size === "lg" ? "text-2xl" : "text-base",
        )}
      >
        ApplyNow
      </span>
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
          "relative inline-flex items-center rounded-full border border-primary/50 bg-accent px-2.5 py-0.5 text-xs font-medium text-primary",
          // A 44px tap area around a small pill.
          "before:absolute before:-inset-x-1 before:-inset-y-3 before:content-['']",
          className,
        )}
      >
        Beta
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
    <p className={cn("text-center text-xs tracking-wide text-muted-foreground", className)}>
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
