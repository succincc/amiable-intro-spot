import type { ComponentType } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import {
  ArrowLeft,
  Bot,
  BrainCircuit,
  ClipboardCheck,
  Compass,
  FileText,
  FormInput,
  Handshake,
  ListChecks,
  MessagesSquare,
  Radar,
  Users,
} from "lucide-react";

import { BetaPill, PoweredBy, Wordmark } from "@/components/mission-control/brand";
import { HERITAGE, TECHNOLOGIES, type TechStatus } from "@/lib/brand";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/about")({
  head: () => ({
    meta: [
      { title: "About ApplyNow · Under the hood" },
      {
        name: "description",
        content: "The technology behind ApplyNow, in plain words, with only measured facts.",
      },
      { property: "og:title", content: "About ApplyNow · Under the hood" },
      {
        property: "og:description",
        content: "The technology behind ApplyNow, in plain words, with only measured facts.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: AboutPage,
});

const ICONS: Record<string, ComponentType<{ className?: string }>> = {
  engine: Bot,
  eligible: Compass,
  qzero: ListChecks,
  resume: FileText,
  forms: FormInput,
  nexus: BrainCircuit,
  shared: Users,
  discovery: Radar,
  assess: ClipboardCheck,
  comms: MessagesSquare,
  chatgpt: Handshake,
};

const STATUS_TONE: Record<TechStatus, string> = {
  Live: "border-success/50 bg-success/15 text-success",
  Optional: "border-primary/50 bg-accent text-primary",
  Experimental: "border-warning/60 bg-warning/15 text-warning",
  "Waiting on a partner": "border-border bg-muted text-muted-foreground",
};

function AboutPage() {
  return (
    <main className="min-h-dvh px-4 pb-12 pt-6 md:px-8">
      <div className="mx-auto max-w-4xl space-y-10">
        <nav className="flex items-center justify-between gap-3">
          <Link
            to="/dashboard"
            className="inline-flex min-h-11 items-center gap-2 rounded-xl px-2 text-sm text-muted-foreground hover:text-foreground"
          >
            <ArrowLeft className="size-4" aria-hidden="true" /> Back
          </Link>
          <span className="flex items-center gap-2">
            <Wordmark />
            <BetaPill />
          </span>
        </nav>

        <header className="space-y-3">
          <p className="text-sm font-medium text-primary">Under the hood</p>
          <h1 className="type-title md:text-4xl md:leading-tight">About ApplyNow</h1>
          <p className="max-w-2xl text-lg leading-relaxed text-muted-foreground">
            ApplyNow finds jobs, tailors a truthful resume and applies for you on employers' own
            sites, then reads their replies and helps with interviews. Here is what does the work.
          </p>
        </header>

        <section aria-labelledby="tech-heading" className="space-y-4">
          <h2 id="tech-heading" className="type-section">
            The technology
          </h2>
          <ul className="grid gap-4 sm:grid-cols-2">
            {TECHNOLOGIES.map((t) => {
              const Icon = ICONS[t.key] ?? Bot;
              return (
                <li key={t.key} className="glass flex flex-col gap-3 rounded-2xl p-5">
                  <div className="flex items-start justify-between gap-3">
                    <span
                      className="flex size-11 items-center justify-center rounded-xl bg-accent text-primary"
                      aria-hidden="true"
                    >
                      <Icon className="size-5" />
                    </span>
                    <span
                      className={cn(
                        "rounded-full border px-2.5 py-0.5 text-xs font-medium",
                        STATUS_TONE[t.status],
                      )}
                    >
                      {t.status}
                    </span>
                  </div>
                  <h3 className="text-base font-semibold">{t.title}</h3>
                  <p className="text-sm leading-relaxed text-muted-foreground">{t.description}</p>
                  {t.fact ? (
                    <p className="rounded-xl border border-border bg-muted px-3 py-2 text-sm leading-relaxed">
                      <span className="font-medium text-primary">Measured: </span>
                      {t.fact}
                    </p>
                  ) : null}
                </li>
              );
            })}
          </ul>
        </section>

        <section aria-labelledby="heritage-heading" className="glass space-y-3 rounded-2xl p-6">
          <h2 id="heritage-heading" className="type-section">
            Heritage
          </h2>
          <p className="leading-relaxed text-muted-foreground">{HERITAGE}</p>
        </section>

        <footer className="space-y-2 border-t border-border pt-6">
          <PoweredBy />
          <p className="text-center text-xs">
            <Link
              to="/privacy"
              className="inline-flex min-h-11 items-center text-muted-foreground underline-offset-4 hover:underline"
            >
              Privacy
            </Link>
          </p>
        </footer>
      </div>
    </main>
  );
}
