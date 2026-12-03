import type { ReactNode } from "react";

import { cn } from "@/lib/utils";

export const QUERY_TIMEOUT_MS = 25_000;
export const TIMEOUT_RETRY_MSG = "This is taking too long — Retry";

export function withQueryTimeout<T>(promise: Promise<T>, ms = QUERY_TIMEOUT_MS): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const id = setTimeout(() => reject(new Error(TIMEOUT_RETRY_MSG)), ms);
    promise.then(
      (value) => {
        clearTimeout(id);
        resolve(value);
      },
      (err) => {
        clearTimeout(id);
        reject(err);
      },
    );
  });
}

export function Cursor({ label = "loading" }: { label?: string }) {
  return (
    <div className="flex items-center gap-2 py-6 text-sm text-muted-foreground" role="status" aria-busy="true">
      <span className="ap-cursor inline-block size-2 rounded-full bg-primary" aria-hidden="true" />
      {label === "loading" ? "Loading…" : label}
    </div>
  );
}

export function Empty({ children }: { children: ReactNode }) {
  return <div className="rounded-2xl border border-dashed border-border bg-muted px-4 py-6 text-sm text-muted-foreground">{children}</div>;
}

export function ErrorLine({ error, onRetry }: { error: unknown; onRetry?: () => void }) {
  const msg = error instanceof Error ? error.message : String((error as { message?: string })?.message ?? error);
  if (msg === TIMEOUT_RETRY_MSG && onRetry) {
    return (
      <div role="alert" className="rounded-xl border border-destructive/50 bg-destructive/10 px-4 py-2 text-sm text-destructive">
        <button type="button" onClick={onRetry} className="min-h-11 text-left underline">{TIMEOUT_RETRY_MSG}</button>
      </div>
    );
  }
  return (
    <div role="alert" className="rounded-xl border border-destructive/50 bg-destructive/10 px-4 py-2 text-sm text-destructive">
      Something went wrong: {msg}
      {onRetry ? (
        <button type="button" onClick={onRetry} className="ml-3 min-h-11 underline">Try again</button>
      ) : null}
    </div>
  );
}

export function Section({ title, children, right, className }: { title: string; children: ReactNode; right?: ReactNode; className?: string }) {
  return (
    <section className={cn("space-y-2", className)}>
      <div className="flex items-center justify-between">
        <h2 className="text-sm font-semibold text-foreground">{title}</h2>
        {right}
      </div>
      {children}
    </section>
  );
}

export function Btn({
  children, onClick, disabled, variant = "default", className, type = "button",
}: {
  children: ReactNode; onClick?: () => void; disabled?: boolean;
  variant?: "default" | "primary" | "danger" | "ghost"; className?: string; type?: "button" | "submit";
}) {
  const v = {
    default: "border-input bg-muted text-foreground hover:bg-accent",
    primary: "border-primary bg-primary text-primary-foreground hover:bg-primary/90",
    danger: "border-destructive/60 text-destructive hover:bg-destructive/10",
    ghost: "border-transparent text-muted-foreground hover:text-foreground",
  }[variant];
  return (
    <button
      type={type}
      onClick={onClick}
      disabled={disabled}
      className={cn("inline-flex min-h-11 items-center justify-center gap-2 rounded-xl border px-4 text-sm font-medium transition-colors duration-200 disabled:opacity-40 md:min-h-9", v, className)}
    >
      {children}
    </button>
  );
}

export const inputCls =
  "w-full min-h-11 rounded-xl border border-input bg-muted px-3 text-base text-foreground outline-none focus:border-primary focus:ring-2 focus:ring-ring/40 md:text-sm";
