import { useState, type ReactNode } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Check, ChevronDown, Loader2, Plus, RefreshCw, RotateCcw, Trash2, X } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import { GLASS } from "@/components/onboarding/look";
import {
  addEligibleRole,
  getEligibleRoles,
  removeEligibleRole,
  setEligibleRole,
  setSearchMode,
} from "@/lib/eligible.functions";
import type { EligibleRole, SearchMode } from "@/lib/eligible";

// ============================================================================
// Eligible Roles (Genesis GEN-ROLES): the Targeted / Eligible / Both switch,
// the roles the person's resume shows they could be hired for (each with its
// reason and the resume lines behind it), approve / exclude / add, what was
// not suggested and why, and when the list was last read from the resume.
// Used on its own page (/roles, from Settings) and as onboarding step 10, where
// `beforeList` puts the step's Next above the (long) list of roles.
// ============================================================================

export const ELIGIBLE_KEY = ["eligible-roles"] as const;

const MODES: Array<{ mode: SearchMode; label: string; hint: string }> = [
  { mode: "targeted", label: "Targeted", hint: "Only the job titles you chose." },
  { mode: "eligible", label: "Eligible", hint: "The roles below that you approve." },
  { mode: "both", label: "Both", hint: "Your titles plus the roles you approve." },
];

const LEVEL_ORDER: Array<EligibleRole["level"]> = ["lead", "senior", "mid", "entry"];
const LEVEL_LABEL: Record<EligibleRole["level"], string> = {
  lead: "Leadership",
  senior: "Senior",
  mid: "Mid-level",
  entry: "Entry level",
};

const money = (n: number) => `$${Math.round(n / 1000)}k`;
const when = (iso: string | null) => {
  if (!iso) return "";
  const d = new Date(iso);
  return Number.isNaN(d.getTime())
    ? ""
    : d.toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });
};

export function EligibleRoles({
  onModeSaved,
  showTitle = true,
  wide = false,
  beforeList,
}: {
  /** Called with the mode after it was saved (onboarding step 10 uses it). */
  onModeSaved?: (mode: SearchMode) => void;
  showTitle?: boolean;
  /** Two columns of roles on a wide screen (the /roles page). */
  wide?: boolean;
  /** Shown under the mode switch, above the roles (onboarding's Next, so nobody scrolls the whole list). */
  beforeList?: ReactNode;
}) {
  const qc = useQueryClient();
  const load = useServerFn(getEligibleRoles);
  const saveMode = useServerFn(setSearchMode);
  const setRole = useServerFn(setEligibleRole);
  const addRole = useServerFn(addEligibleRole);
  const removeRole = useServerFn(removeEligibleRole);
  const [draft, setDraft] = useState("");
  const [note, setNote] = useState<string | null>(null);
  const [showWithheld, setShowWithheld] = useState(false);
  const [showExcluded, setShowExcluded] = useState(false);

  const q = useQuery({
    queryKey: ELIGIBLE_KEY,
    queryFn: () => load({ data: {} }),
    staleTime: 30_000,
    refetchOnWindowFocus: false,
  });

  const refresh = useMutation({
    mutationFn: () => load({ data: { refresh: true } }),
    onSuccess: (data) => {
      qc.setQueryData(ELIGIBLE_KEY, data);
      setNote(data.regenerated ? "Updated from your resume." : null);
    },
  });

  const act = useMutation({
    mutationFn: async (run: () => Promise<{ ok: boolean; message?: string }>) => run(),
    onSuccess: (r) => {
      setNote(r.ok ? null : (r.message ?? "That did not save. Try again."));
      void qc.invalidateQueries({ queryKey: ELIGIBLE_KEY });
      void qc.invalidateQueries({ queryKey: ["onboarding-flow"] });
    },
    onError: (e) => setNote(e instanceof Error ? e.message : "That did not save. Try again."),
  });

  if (q.isPending) {
    return (
      <div className="flex items-center gap-2 py-8 text-sm text-muted-foreground" aria-busy="true">
        <Loader2 className="size-4 animate-spin motion-reduce:animate-none" aria-hidden />
        Reading the roles your resume supports…
      </div>
    );
  }
  if (q.isError) {
    return (
      <div
        role="alert"
        className="space-y-3 rounded-lg border border-destructive/40 bg-card p-4 text-sm"
      >
        <p className="text-destructive">Your roles could not be loaded.</p>
        <Button variant="outline" className="min-h-11" onClick={() => void q.refetch()}>
          Try again
        </Button>
      </div>
    );
  }
  const s = q.data;
  if (!s.ready) {
    return (
      <div className={cn("p-4 text-sm text-muted-foreground", GLASS)}>
        Eligible Roles are being set up. Your search keeps using the job titles you chose.
      </div>
    );
  }

  const busy = act.isPending || refresh.isPending;
  const visible = s.roles.filter((r) => r.status !== "excluded");
  const excluded = s.roles.filter((r) => r.status === "excluded");
  const approved = s.roles.filter((r) => r.status === "approved" || r.status === "manual").length;
  const suggested = s.roles.filter((r) => r.status === "suggested").length;

  const chooseMode = (mode: SearchMode) =>
    act.mutate(async () => {
      const r = await saveMode({ data: { mode } });
      if (r.ok) onModeSaved?.(mode);
      return r;
    });

  return (
    <div className="space-y-6">
      {showTitle ? (
        <div className="space-y-1">
          <h1 className="text-[2rem] font-bold leading-tight tracking-tight text-foreground">
            Roles you could be hired for
          </h1>
          <p className="text-sm text-muted-foreground">
            Read from your resume. Approve the ones you want ApplyNow to search for. A role is never
            suggested if it needs a license or degree your resume does not show, or if it usually
            pays less than your minimum.
          </p>
        </div>
      ) : null}

      <section aria-labelledby="mode-label" className="max-w-xl space-y-2">
        <h3 id="mode-label" className="text-sm font-medium text-foreground">
          What should ApplyNow search for?
        </h3>
        <div
          role="radiogroup"
          aria-labelledby="mode-label"
          className={cn("grid grid-cols-3 gap-1 p-1", GLASS, "rounded-2xl")}
        >
          {MODES.map((m) => (
            <button
              key={m.mode}
              type="button"
              role="radio"
              aria-checked={s.mode === m.mode}
              disabled={busy}
              onClick={() => (s.mode === m.mode ? onModeSaved?.(m.mode) : chooseMode(m.mode))}
              className={cn(
                "min-h-12 rounded-xl px-2 text-sm font-semibold transition-colors motion-reduce:transition-none",
                s.mode === m.mode
                  ? "bg-gradient-to-b from-primary to-primary/80 text-primary-foreground shadow-md"
                  : "text-muted-foreground hover:text-foreground",
              )}
            >
              {m.label}
            </button>
          ))}
        </div>
        <p className="text-sm text-muted-foreground">
          {MODES.find((m) => m.mode === s.mode)?.hint} Targeted is the default; nothing changes
          until you choose.
        </p>
        {s.mode === "eligible" && approved === 0 ? (
          <p className="text-sm text-muted-foreground">
            Nothing is approved yet, so your own titles are searched until you approve a role.
          </p>
        ) : null}
        {s.effective.length ? (
          <div className="space-y-1">
            <p className="text-xs text-muted-foreground">ApplyNow will search for:</p>
            <div className="flex flex-wrap gap-1">
              {s.effective.slice(0, 12).map((t) => (
                <Badge key={t} variant="secondary">
                  {t}
                </Badge>
              ))}
              {s.effective.length > 12 ? (
                <Badge variant="outline">+{s.effective.length - 12} more</Badge>
              ) : null}
            </div>
          </div>
        ) : null}
      </section>

      {beforeList}

      {s.needsResume ? (
        <div className={cn("p-4 text-sm text-muted-foreground", GLASS)}>
          Add your resume first; your roles are read from it.
        </div>
      ) : (
        <>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-sm text-muted-foreground">
              {visible.length} roles · {approved} approved
              {s.generatedAt ? ` · read from your resume ${when(s.generatedAt)}` : ""}
            </p>
            <div className="flex flex-wrap gap-2">
              {suggested > 0 ? (
                <Button
                  variant="outline"
                  className="min-h-11"
                  disabled={busy}
                  onClick={() =>
                    act.mutate(() => setRole({ data: { key: "all", status: "approved" } }))
                  }
                >
                  <Check aria-hidden /> Approve all suggested
                </Button>
              ) : null}
              <Button
                variant="ghost"
                className="min-h-11"
                disabled={busy}
                onClick={() => refresh.mutate()}
              >
                <RefreshCw
                  className={cn(refresh.isPending && "animate-spin motion-reduce:animate-none")}
                  aria-hidden
                />
                Re-read my resume
              </Button>
            </div>
          </div>

          {note ? (
            <p
              role="status"
              className="rounded-md border border-border bg-muted px-3 py-2 text-sm text-foreground"
            >
              {note}
            </p>
          ) : null}

          {LEVEL_ORDER.map((level) => {
            const group = visible.filter((r) => r.level === level);
            if (!group.length) return null;
            return (
              <section key={level} className="space-y-2">
                <h3 className="text-sm font-medium text-muted-foreground">{LEVEL_LABEL[level]}</h3>
                <ul className={wide ? "grid items-start gap-3 lg:grid-cols-2" : "space-y-3"}>
                  {group.map((r) => (
                    <RoleCard
                      key={r.key}
                      role={r}
                      busy={busy}
                      onStatus={(status) =>
                        act.mutate(() => setRole({ data: { key: r.key, status } }))
                      }
                      onRemove={() => act.mutate(() => removeRole({ data: { key: r.key } }))}
                    />
                  ))}
                </ul>
              </section>
            );
          })}
          {visible.length === 0 ? (
            <p className="rounded-lg border border-dashed border-border p-4 text-sm text-muted-foreground">
              No roles were found on your resume yet. Add one below, or re-read your resume after
              updating it.
            </p>
          ) : null}

          <form
            className="flex gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              const title = draft.trim();
              if (!title) return;
              act.mutate(async () => {
                const r = await addRole({ data: { title } });
                if (r.ok) setDraft("");
                return r;
              });
            }}
          >
            <label htmlFor="add-role" className="sr-only">
              Add a role
            </label>
            <Input
              id="add-role"
              className="h-12 rounded-2xl border-foreground/15 bg-background/40 px-4 text-base"
              placeholder="Add a role, e.g. Operations Manager"
              value={draft}
              maxLength={80}
              onChange={(e) => setDraft(e.target.value)}
            />
            <Button
              type="submit"
              className="h-12 rounded-2xl bg-gradient-to-b from-primary to-primary/80 px-5 text-base"
              disabled={busy || !draft.trim()}
            >
              <Plus aria-hidden /> Add
            </Button>
          </form>

          {excluded.length ? (
            <Disclosure
              open={showExcluded}
              onToggle={() => setShowExcluded((v) => !v)}
              label={`Excluded (${excluded.length})`}
            >
              <ul className="space-y-2">
                {excluded.map((r) => (
                  <li
                    key={r.key}
                    className={cn("flex min-h-12 items-center justify-between gap-2 px-4", GLASS)}
                  >
                    <span className="text-sm text-muted-foreground line-through">{r.title}</span>
                    <Button
                      variant="ghost"
                      className="min-h-11"
                      disabled={busy}
                      onClick={() =>
                        act.mutate(() => setRole({ data: { key: r.key, status: "suggested" } }))
                      }
                    >
                      <RotateCcw aria-hidden /> Undo
                    </Button>
                  </li>
                ))}
              </ul>
            </Disclosure>
          ) : null}

          {s.withheld.length ? (
            <Disclosure
              open={showWithheld}
              onToggle={() => setShowWithheld((v) => !v)}
              label={`Not suggested, and why (${s.withheld.length})`}
            >
              <ul className="space-y-1 text-sm">
                {s.withheld.map((w) => (
                  <li key={w.title} className="text-muted-foreground">
                    <span className="text-foreground">{w.title}</span>: {w.why}
                  </li>
                ))}
              </ul>
            </Disclosure>
          ) : null}
        </>
      )}
    </div>
  );
}

function RoleCard({
  role,
  busy,
  onStatus,
  onRemove,
}: {
  role: EligibleRole;
  busy: boolean;
  onStatus: (s: "approved" | "excluded" | "suggested") => void;
  onRemove: () => void;
}) {
  const [why, setWhy] = useState(false);
  const approved = role.status === "approved" || role.status === "manual";
  return (
    <li
      className={cn(
        "space-y-3 p-4 transition-colors motion-reduce:transition-none",
        GLASS,
        approved && "border-primary/60 bg-primary/10",
      )}
    >
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0 space-y-1">
          <p className="text-lg font-semibold tracking-tight text-foreground">{role.title}</p>
          <p className="text-sm leading-relaxed text-muted-foreground">{role.reason}</p>
        </div>
        {role.status === "manual" ? (
          <Badge variant="outline">Added by you</Badge>
        ) : approved ? (
          <Badge>Approved</Badge>
        ) : null}
      </div>
      <div className="flex flex-wrap gap-1">
        {role.credentials.map((c) => (
          <Badge key={c} variant="secondary">
            You hold: {c}
          </Badge>
        ))}
        {role.pay ? (
          <span className="text-xs text-muted-foreground">
            Typical pay {money(role.pay.lo)}–{money(role.pay.hi)} (estimate)
          </span>
        ) : null}
      </div>
      {role.evidence.length ? (
        <div>
          <button
            type="button"
            className="inline-flex min-h-11 items-center gap-1 text-sm text-primary"
            aria-expanded={why}
            onClick={() => setWhy((v) => !v)}
          >
            <ChevronDown
              className={cn(
                "size-4 transition-transform motion-reduce:transition-none",
                why && "rotate-180",
              )}
              aria-hidden
            />
            Why
          </button>
          {why ? (
            <ul className="space-y-1 border-l-2 border-border pl-3 text-sm text-muted-foreground">
              {role.evidence.map((e) => (
                <li key={e}>“{e}”</li>
              ))}
            </ul>
          ) : null}
        </div>
      ) : null}
      {role.status === "manual" ? (
        <Button
          variant="ghost"
          className="min-h-11 rounded-full"
          disabled={busy}
          onClick={onRemove}
        >
          <Trash2 aria-hidden /> Remove
        </Button>
      ) : (
        <div
          role="group"
          aria-label={`Search for ${role.title}?`}
          className="grid grid-cols-2 gap-1 rounded-2xl bg-foreground/5 p-1"
        >
          <button
            type="button"
            aria-pressed={approved}
            disabled={busy}
            onClick={() => onStatus(approved ? "suggested" : "approved")}
            className={cn(
              "inline-flex min-h-11 items-center justify-center gap-1.5 rounded-xl text-sm font-medium transition-colors motion-reduce:transition-none",
              approved
                ? "bg-primary text-primary-foreground shadow-sm"
                : "text-muted-foreground hover:text-foreground",
            )}
          >
            <Check className="size-4" aria-hidden /> Approve
          </button>
          <button
            type="button"
            aria-pressed={false}
            disabled={busy}
            onClick={() => onStatus("excluded")}
            className="inline-flex min-h-11 items-center justify-center gap-1.5 rounded-xl text-sm font-medium text-muted-foreground transition-colors hover:text-foreground motion-reduce:transition-none"
          >
            <X className="size-4" aria-hidden /> Exclude
          </button>
        </div>
      )}
    </li>
  );
}

function Disclosure({
  open,
  onToggle,
  label,
  children,
}: {
  open: boolean;
  onToggle: () => void;
  label: string;
  children: React.ReactNode;
}) {
  return (
    <section className="space-y-2">
      <button
        type="button"
        className="inline-flex min-h-11 items-center gap-1 text-sm font-medium text-foreground"
        aria-expanded={open}
        onClick={onToggle}
      >
        <ChevronDown
          className={cn(
            "size-4 transition-transform motion-reduce:transition-none",
            open && "rotate-180",
          )}
          aria-hidden
        />
        {label}
      </button>
      {open ? children : null}
    </section>
  );
}
