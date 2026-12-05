import { lazy, Suspense, useEffect, useState } from "react";
import { Link } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { ChevronRight, Loader2, X } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { supabase } from "@/integrations/supabase/client";
import type { Profile } from "@/hooks/use-mission-control";
import { gmailAuthUrl } from "@/lib/engine.functions";
import type { Precondition } from "@/lib/journey";
import { setupFixFor, type SetupFix } from "@/lib/setupfix";
import { workAuthState } from "@/lib/workauth.functions";
import { WorkAuthQuestions } from "./work-auth-questions";

// The resume reader is most of a megabyte: fetched only when its dialog opens.
const ResumeUpload = lazy(() =>
  import("./resume-upload").then((m) => ({ default: m.ResumeUpload })),
);

type Dialogs = Extract<SetupFix, { kind: "dialog" }>["what"];

/** Home's journey refetched now, so the list (and START) change the moment a fix is saved. */
async function refreshHome(qc: ReturnType<typeof useQueryClient>) {
  await Promise.all([
    qc.refetchQueries({ queryKey: ["journey"], type: "active" }),
    qc.invalidateQueries({ queryKey: ["settings"] }),
    qc.invalidateQueries({ queryKey: ["onboarding-profile"] }),
  ]);
}

/**
 * Home's "Before the first application" list (the first beta tester, 5 Dec
 * 2026): every missing thing on its own line with the one control that puts it
 * right (setupfix.ts), answered on Home where it can be — the two U.S.
 * questions, contact details, home, the resume in a focused dialog; Gmail
 * straight to Google's consent and back to Home; titles on Eligible Roles; facts
 * on the Questions page. Never a generic Settings page. Saving refetches the
 * journey, so the list shrinks and START is ready at once.
 */
export function SetupFixes({ unmet }: { unmet: Precondition[] }) {
  const [open, setOpen] = useState<Dialogs | null>(null);
  const connect = useServerFn(gmailAuthUrl);
  const [connecting, setConnecting] = useState(false);
  const items = unmet.flatMap((p) =>
    (p.missing?.length ? p.missing : [p.why]).map((m) => ({
      key: `${p.key}:${m}`,
      text: m.charAt(0).toUpperCase() + m.slice(1),
      group: p.label ?? "",
      fix: setupFixFor(p.key, m),
    })),
  );
  // The two U.S. questions are one dialog: one line for both.
  const workAuthCount = items.filter(
    (i) => i.fix?.kind === "dialog" && i.fix.what === "work_auth",
  ).length;
  const shown = items.filter(
    (i, n) =>
      !(i.fix?.kind === "dialog" && i.fix.what === "work_auth") ||
      items.findIndex((j) => j.fix?.kind === "dialog" && j.fix.what === "work_auth") === n,
  );

  const startGmail = async () => {
    if (connecting) return;
    setConnecting(true);
    try {
      const r = await connect({ data: { returnTo: "/dashboard" } });
      if (r.ok) {
        window.location.assign(r.url);
        return;
      }
      toast.error(r.message);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Gmail could not be connected. Try again.");
    }
    setConnecting(false);
  };

  return (
    <>
      <ul className="space-y-2 text-sm">
        {shown.map((i, n) => {
          const workAuth = i.fix?.kind === "dialog" && i.fix.what === "work_auth";
          const label =
            workAuth && workAuthCount > 1
              ? "Answer two questions: authorized to work in the United States, and employer sponsorship"
              : i.text;
          const first = n === 0 ? "home-setup-first" : undefined;
          return (
            <li key={i.key} className="flex items-center justify-between gap-3">
              <span className="flex min-w-0 items-start gap-2">
                <X aria-label="Not ready" className="mt-0.5 size-4 shrink-0 text-warning" />
                <span className="min-w-0 break-words">{label}</span>
              </span>
              {i.fix?.kind === "dialog" ? (
                <Button
                  id={first}
                  type="button"
                  variant="outline"
                  className="min-h-11 shrink-0"
                  onClick={() => setOpen((i.fix as { what: Dialogs }).what)}
                >
                  {i.fix.action}
                </Button>
              ) : i.fix?.kind === "gmail" ? (
                <Button
                  id={first}
                  type="button"
                  variant="outline"
                  className="min-h-11 shrink-0"
                  disabled={connecting}
                  onClick={() => void startGmail()}
                >
                  {connecting ? (
                    <Loader2
                      className="size-4 animate-spin motion-reduce:animate-none"
                      aria-hidden="true"
                    />
                  ) : null}
                  {i.fix.action}
                </Button>
              ) : i.fix?.kind === "link" ? (
                <Button id={first} asChild variant="outline" className="min-h-11 shrink-0">
                  <Link to={i.fix.to}>
                    {i.fix.action} <ChevronRight className="size-4" aria-hidden="true" />
                  </Link>
                </Button>
              ) : null}
            </li>
          );
        })}
      </ul>
      <WorkAuthDialog open={open === "work_auth"} onClose={() => setOpen(null)} />
      <ContactDialog open={open === "contact"} onClose={() => setOpen(null)} />
      <HomeDialog open={open === "home"} onClose={() => setOpen(null)} />
      <ResumeDialog open={open === "resume"} onClose={() => setOpen(null)} />
    </>
  );
}

function FixDialog({
  open,
  onClose,
  title,
  description,
  children,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  description: string;
  children: React.ReactNode;
}) {
  return (
    <Dialog open={open} onOpenChange={(o) => (o ? undefined : onClose())}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto">
        <DialogTitle>{title}</DialogTitle>
        <DialogDescription>{description}</DialogDescription>
        {children}
      </DialogContent>
    </Dialog>
  );
}

/** The two U.S. questions, each its own explicit Yes or No (never pre-chosen); closes once both are the person's own. */
function WorkAuthDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const load = useServerFn(workAuthState);
  const q = useQuery({
    queryKey: ["work-auth-state"],
    queryFn: () => load(),
    enabled: open,
    refetchOnWindowFocus: false,
  });
  const [answered, setAnswered] = useState<{ authorized?: boolean; sponsorship?: boolean }>({});
  const both =
    (answered.authorized || !!q.data?.authorized) &&
    (answered.sponsorship || !!q.data?.sponsorship);
  useEffect(() => {
    if (!open) setAnswered({});
  }, [open]);
  useEffect(() => {
    if (open && both && (answered.authorized || answered.sponsorship)) {
      toast.success("Saved. Both questions are answered.");
      onClose();
    }
  }, [open, both, answered, onClose]);
  return (
    <FixDialog
      open={open}
      onClose={onClose}
      title="Two questions before the first application"
      description="Answer each with your own Yes or No. Nothing is chosen for you; applications that ask wait for your answer."
    >
      {q.isPending ? (
        <Loader2 className="size-5 animate-spin motion-reduce:animate-none" aria-label="Loading" />
      ) : (
        <WorkAuthQuestions
          hideId
          currentAuthorized={q.data?.authorized ?? null}
          currentSponsorship={q.data?.sponsorship ?? null}
          onSaved={(field) => setAnswered((a) => ({ ...a, [field]: true }))}
        />
      )}
    </FixDialog>
  );
}

function useProfile(open: boolean) {
  return useQuery({
    queryKey: ["onboarding-profile"],
    queryFn: async () => {
      const { data, error } = await supabase.from("profile").select("*").eq("id", 1).maybeSingle();
      if (error) throw error;
      return data as Profile | null;
    },
    enabled: open,
    refetchOnWindowFocus: false,
  });
}

function Field({
  id,
  label,
  value,
  onChange,
  type = "text",
  autoComplete,
}: {
  id: string;
  label: string;
  value: string;
  onChange: (v: string) => void;
  type?: string;
  autoComplete?: string;
}) {
  return (
    <div className="space-y-1.5">
      <Label htmlFor={id}>{label}</Label>
      <Input
        id={id}
        type={type}
        autoComplete={autoComplete}
        className="min-h-11"
        value={value}
        onChange={(e) => onChange(e.target.value)}
      />
    </div>
  );
}

/** Saves the given profile fields (blank ones are left as they are), then refreshes Home. */
function useSaveProfile(onDone: () => void) {
  const qc = useQueryClient();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const save = async (fields: Record<string, string>, search?: Record<string, unknown>) => {
    setBusy(true);
    setError(null);
    try {
      const patch = Object.fromEntries(
        Object.entries(fields)
          .map(([k, v]) => [k, v.replace(/\s+/g, " ").trim()])
          .filter(([, v]) => v),
      );
      if (Object.keys(patch).length) {
        const { error: e } = await supabase.from("profile").update(patch).eq("id", 1);
        if (e) throw new Error(e.message);
      }
      if (search) {
        const { error: e } = await supabase
          .from("search_config")
          .update({ ...search, updated_at: new Date().toISOString() })
          .eq("id", 1);
        if (e) throw new Error(e.message);
      }
      await refreshHome(qc);
      toast.success("Saved.");
      onDone();
    } catch (e) {
      setError(e instanceof Error ? e.message : "That did not save. Try again.");
    } finally {
      setBusy(false);
    }
  };
  return { save, busy, error };
}

function ContactDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const p = useProfile(open);
  const [v, setV] = useState({ full_name: "", email: "", phone: "" });
  useEffect(() => {
    if (open && p.data)
      setV({
        full_name: p.data.full_name ?? "",
        email: p.data.email ?? "",
        phone: p.data.phone ?? "",
      });
  }, [open, p.data]);
  const s = useSaveProfile(onClose);
  const bad = v.email.trim() !== "" && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v.email.trim());
  return (
    <FixDialog
      open={open}
      onClose={onClose}
      title="Your contact details"
      description="Employers use these to reach you about your applications."
    >
      <form
        className="space-y-3"
        onSubmit={(e) => {
          e.preventDefault();
          if (!bad) void s.save(v);
        }}
      >
        <Field
          id="fix-full-name"
          label="Full name"
          autoComplete="name"
          value={v.full_name}
          onChange={(x) => setV({ ...v, full_name: x })}
        />
        <Field
          id="fix-email"
          label="Email"
          type="email"
          autoComplete="email"
          value={v.email}
          onChange={(x) => setV({ ...v, email: x })}
        />
        <Field
          id="fix-phone"
          label="Phone"
          type="tel"
          autoComplete="tel"
          value={v.phone}
          onChange={(x) => setV({ ...v, phone: x })}
        />
        {bad ? (
          <p role="alert" className="text-sm text-destructive">
            Enter an email address like name@example.com.
          </p>
        ) : null}
        {s.error ? (
          <p role="alert" className="text-sm text-destructive">
            {s.error}
          </p>
        ) : null}
        <Button type="submit" className="min-h-11 w-full" disabled={s.busy || bad}>
          {s.busy ? "Saving…" : "Save"}
        </Button>
      </form>
    </FixDialog>
  );
}

function HomeDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const p = useProfile(open);
  const [v, setV] = useState({ city: "", state: "" });
  useEffect(() => {
    if (open && p.data) setV({ city: p.data.city ?? "", state: p.data.state ?? "" });
  }, [open, p.data]);
  const s = useSaveProfile(onClose);
  return (
    <FixDialog
      open={open}
      onClose={onClose}
      title="Where you live"
      description="Used to find jobs within your travel distance. It is never shared beyond your applications."
    >
      <form
        className="space-y-3"
        onSubmit={(e) => {
          e.preventDefault();
          void s.save(v);
        }}
      >
        <Field
          id="fix-city"
          label="City"
          autoComplete="address-level2"
          value={v.city}
          onChange={(x) => setV({ ...v, city: x })}
        />
        <Field
          id="fix-state"
          label="State"
          autoComplete="address-level1"
          value={v.state}
          onChange={(x) => setV({ ...v, state: x })}
        />
        {s.error ? (
          <p role="alert" className="text-sm text-destructive">
            {s.error}
          </p>
        ) : null}
        <Button
          type="submit"
          className="min-h-11 w-full"
          disabled={s.busy || !v.city.trim() || !v.state.trim()}
        >
          {s.busy ? "Saving…" : "Save"}
        </Button>
        <Button
          type="button"
          variant="ghost"
          className="min-h-11 w-full"
          disabled={s.busy}
          onClick={() => void s.save({}, { remote_only: true })}
        >
          I only want remote jobs instead
        </Button>
      </form>
    </FixDialog>
  );
}

function ResumeDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const qc = useQueryClient();
  const p = useProfile(open);
  return (
    <FixDialog
      open={open}
      onClose={onClose}
      title="Your resume"
      description="Every application is written from it. Upload a PDF or Word file with selectable text."
    >
      {p.isPending ? (
        <Loader2 className="size-5 animate-spin motion-reduce:animate-none" aria-label="Loading" />
      ) : p.data ? (
        <Suspense
          fallback={
            <Loader2
              className="size-5 animate-spin motion-reduce:animate-none"
              aria-label="Loading"
            />
          }
        >
          <ResumeUpload
            initial={p.data}
            open
            onUploaded={() => {
              void refreshHome(qc);
              toast.success("Resume saved.");
              onClose();
            }}
          />
        </Suspense>
      ) : (
        <p role="alert" className="text-sm text-destructive">
          Your record could not be read. Try again.
        </p>
      )}
    </FixDialog>
  );
}
