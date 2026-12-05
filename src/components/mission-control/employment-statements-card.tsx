import { useId, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { getStanding, setStanding } from "@/lib/resolveall.functions";
import type { StandingState } from "@/lib/resolveall.server";
import {
  DEFAULT_STANDING_KEYS,
  EMPLOYMENT_DEFAULTS_NOTE,
  EMPLOYMENT_STATEMENT_KEYS,
  type StandingKey,
} from "@/lib/standing";
import { ErrorLine } from "./async-state";
import { ItemStatusLine } from "./questions-editors";
import { relativeAnswer, relativeDraft, type ItemSaveStatus } from "./review-answer-state";
import { shouldAutosave } from "./review-card-state";

// ============================================================================
// Profile: the answers ApplyNow gives for every member until they change them (owner's decisions of 5 Dec 2026;
// standing.ts STANDING_DEFAULTS). Never asked in onboarding or on the Questions page; shown and changed here, each
// saved as the person's own through setStanding the moment it is chosen (or the box is left), and "Use the default"
// removes the person's own answer so the default stands again.
// ============================================================================

type Question = StandingState["questions"][number];

const LIST_TEXT: Record<string, { title: string; list: string; none: string }> = {
  unlisted_employers: {
    title: "Employers not on your résumé",
    list: "Employers you have worked for that are not on your résumé, one per line",
    none: "None: my résumé lists every employer I have worked for (apart from any listed here)",
  },
  relative_employers: {
    title: "Where relatives or members of your household work now",
    list: "Employers where a relative or a member of your household works, one per line",
    none: "None that I know of (apart from any listed here)",
  },
  relative_former_employers: {
    title: "Where relatives or members of your household worked in the past",
    list: "Employers where a relative or a member of your household worked, one per line",
    none: "None that I know of (apart from any listed here)",
  },
  contact_employers: {
    title: "Where your friends or personal or professional contacts work now",
    list: "Employers where your friends or contacts work, one per line",
    none: "None that I know of (apart from any listed here)",
  },
};

const STANDING_TITLE: Record<string, string> = {
  ai_screening: "Employers may use an AI or automated tool to review your application",
  future_roles: "Employers may keep your application details for their other or future roles",
  interview_recording: "Employers may record or transcribe your interviews",
  accuracy_attestation: "ApplyNow certifies for you that the information you gave is true and complete",
  how_heard: 'How "How did you hear about this job?" is answered, where the posting does not say',
  age_21: "Are you 21 or older?",
};

function useStanding() {
  const load = useServerFn(getStanding);
  const save = useServerFn(setStanding);
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ["standing-answers"], queryFn: () => load(), refetchOnWindowFocus: false });
  const [status, setStatus] = useState<Record<string, ItemSaveStatus>>({});
  const [error, setError] = useState<Record<string, string>>({});
  async function put(key: string, value: string | null) {
    setStatus((c) => ({ ...c, [key]: "saving" }));
    setError((c) => ({ ...c, [key]: "" }));
    try {
      const res = await save({ data: { answers: { [key]: value } } });
      if (!res.ok) {
        setStatus((c) => ({ ...c, [key]: "failed" }));
        setError((c) => ({ ...c, [key]: res.error ?? "Could not save answer." }));
        return;
      }
      setStatus((c) => ({ ...c, [key]: "saved" }));
      await Promise.all([
        qc.refetchQueries({ queryKey: ["standing-answers"], type: "active" }),
        qc.invalidateQueries({ queryKey: ["foundation"] }),
        qc.invalidateQueries({ queryKey: ["resolve-status"] }),
        qc.invalidateQueries({ queryKey: ["review"] }),
      ]);
    } catch (e) {
      setStatus((c) => ({ ...c, [key]: "failed" }));
      setError((c) => ({ ...c, [key]: e instanceof Error ? e.message : "Could not save answer." }));
    }
  }
  return { q, put, status, error };
}

function Source({ item }: { item: Question }) {
  if (item.from === "default")
    return <span className="text-xs text-muted-foreground">Assumed by ApplyNow until you change it</span>;
  if (item.from === "birth")
    return <span className="text-xs text-muted-foreground">Read from your date of birth whenever a form asks</span>;
  if (item.at)
    return <span className="text-xs text-muted-foreground">Your answer, saved {new Date(item.at).toLocaleDateString()}</span>;
  return <span className="text-xs text-muted-foreground">Not answered: forms that ask it wait for you</span>;
}

function ListStatement({
  item,
  ready,
  status,
  error,
  onSave,
}: {
  item: Question;
  ready: boolean;
  status: ItemSaveStatus;
  error: string;
  onSave: (value: string | null) => void;
}) {
  const id = useId();
  const text = LIST_TEXT[item.key] ?? { title: item.label, list: "Employers, one per line", none: "None that I know of" };
  const start = relativeDraft(item.effective ?? null);
  const [employers, setEmployers] = useState(start.employers);
  const [choice, setChoice] = useState<"none" | "unsure" | null>(start.choice);
  const [problem, setProblem] = useState<string | null>(null);
  const [lastSaved, setLastSaved] = useState<string | null>(item.value);
  const busy = status === "saving" || !ready;
  function save(nextChoice: "none" | "unsure" | null, nextEmployers: string) {
    const r = relativeAnswer(nextEmployers, nextChoice);
    if (!r.text) {
      setProblem(r.error ?? "Could not save answer.");
      return;
    }
    setProblem(null);
    if (r.text === lastSaved) return;
    setLastSaved(r.text);
    onSave(r.text);
  }
  return (
    <div id={`standing-q-${item.key}`} className="min-w-0 space-y-3 p-3">
      <div className="space-y-0.5">
        <p className="break-words text-sm font-medium">{text.title}</p>
        <Source item={item} />
      </div>
      <div role="radiogroup" aria-label={text.title} className="space-y-1">
        {(["none", "unsure"] as const).map((option) => (
          <label key={option} className="flex min-h-11 items-start gap-3 text-sm">
            <input
              type="radio"
              name={`${id}-choice`}
              className="mt-1 h-4 w-4 shrink-0 accent-primary"
              checked={choice === option}
              disabled={busy}
              onChange={() => {
                setChoice(option);
                save(option, employers);
              }}
            />
            <span>{option === "none" ? text.none : "Not sure"}</span>
          </label>
        ))}
      </div>
      <div className="space-y-1">
        <label htmlFor={`${id}-list`} className="block text-xs text-muted-foreground">
          {text.list}
        </label>
        <Textarea
          id={`${id}-list`}
          value={employers}
          disabled={busy}
          rows={2}
          onChange={(e) => setEmployers(e.target.value)}
          onBlur={() => {
            if (choice) save(choice, employers);
          }}
        />
      </div>
      <div className="flex min-h-6 flex-wrap items-center gap-2">
        <ItemStatusLine status={status} onRetry={() => save(choice, employers)} />
        {item.value !== null ? (
          <Button
            type="button"
            size="sm"
            variant="ghost"
            className="min-h-11"
            disabled={busy}
            onClick={() => {
              setLastSaved(null);
              onSave(null);
            }}
          >
            Use the default
          </Button>
        ) : null}
      </div>
      {problem || error ? (
        <p role="alert" className="break-words text-xs text-destructive">
          {problem || error}
        </p>
      ) : null}
    </div>
  );
}

function StandingDefault({
  item,
  ready,
  status,
  error,
  onSave,
}: {
  item: Question;
  ready: boolean;
  status: ItemSaveStatus;
  error: string;
  onSave: (value: string | null) => void;
}) {
  const title = STANDING_TITLE[item.key] ?? item.label;
  const [draft, setDraft] = useState(item.effective ?? "");
  const [lastSaved, setLastSaved] = useState<string | null>(item.effective ?? null);
  const [picked, setPicked] = useState<string | null>(item.effective ?? null);
  const busy = status === "saving" || !ready;
  const saveTyped = () => {
    if (!shouldAutosave(draft, lastSaved)) return;
    setLastSaved(draft.trim());
    onSave(draft.trim());
  };
  return (
    <div id={`standing-q-${item.key}`} className="min-w-0 space-y-2 p-3">
      <div className="space-y-0.5">
        <p className="break-words text-sm font-medium">{title}</p>
        <Source item={item} />
      </div>
      {item.from === "birth" ? (
        <p className="text-sm">{item.effective}</p>
      ) : item.kind === "text" ? (
        <Input
          type="text"
          aria-label={title}
          autoComplete="off"
          enterKeyHint="done"
          maxLength={80}
          className="min-h-11 sm:max-w-sm"
          value={draft}
          disabled={busy}
          onChange={(e) => setDraft(e.target.value)}
          onBlur={saveTyped}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              saveTyped();
            }
          }}
        />
      ) : (
        <div role="group" aria-label={title} className="flex flex-wrap gap-2">
          {(["Yes", "No"] as const).map((opt) => (
            <Button
              key={opt}
              type="button"
              size="sm"
              className="min-h-11 min-w-16"
              variant={picked === opt ? "default" : "outline"}
              aria-pressed={picked === opt}
              disabled={busy}
              onClick={() => {
                if (picked === opt && status === "saved") return;
                setPicked(opt);
                onSave(opt);
              }}
            >
              {opt}
            </Button>
          ))}
        </div>
      )}
      <div className="flex min-h-6 flex-wrap items-center gap-2">
        <ItemStatusLine status={status} onRetry={() => (item.kind === "text" ? saveTyped() : picked && onSave(picked))} />
        {item.value !== null && item.from !== "birth" && item.key !== "age_21" ? (
          <Button
            type="button"
            size="sm"
            variant="ghost"
            className="min-h-11"
            disabled={busy}
            onClick={() => {
              setLastSaved(null);
              onSave(null);
            }}
          >
            Use the default
          </Button>
        ) : null}
      </div>
      {error ? (
        <p role="alert" className="break-words text-xs text-destructive">
          {error}
        </p>
      ) : null}
    </div>
  );
}

/** Profile: the four employment history statements, with the owner's defaults shown and changeable. */
export function EmploymentStatementsCard() {
  const { q, put, status, error } = useStanding();
  if (q.isPending) return <div className="glass h-24 animate-pulse rounded-2xl" aria-busy="true" />;
  if (q.error || !q.data) return <ErrorLine error={q.error} onRetry={() => void q.refetch()} />;
  const byKey = new Map(q.data.questions.map((x) => [x.key, x]));
  return (
    <div className="glass space-y-2 rounded-2xl p-2">
      <p className="px-3 pt-2 text-sm text-muted-foreground">{EMPLOYMENT_DEFAULTS_NOTE}</p>
      <div className="divide-y divide-border">
        {EMPLOYMENT_STATEMENT_KEYS.map((key: StandingKey) => {
          const item = byKey.get(key);
          if (!item) return null;
          return (
            <ListStatement
              key={`${key}:${item.value ?? "default"}`}
              item={item}
              ready={q.data.ready}
              status={status[key] ?? "idle"}
              error={error[key] ?? ""}
              onSave={(v) => void put(key, v)}
            />
          );
        })}
      </div>
    </div>
  );
}

/** Profile: the standing answers given for every member at sign-up, how-heard, and the age read from the date of birth. */
export function StandingDefaultsCard() {
  const { q, put, status, error } = useStanding();
  if (q.isPending) return <div className="glass h-24 animate-pulse rounded-2xl" aria-busy="true" />;
  if (q.error || !q.data) return <ErrorLine error={q.error} onRetry={() => void q.refetch()} />;
  const byKey = new Map(q.data.questions.map((x) => [x.key, x]));
  const keys: StandingKey[] = [...DEFAULT_STANDING_KEYS, ...(q.data.dobOnFile ? (["age_21"] as StandingKey[]) : [])];
  return (
    <div className="glass space-y-2 rounded-2xl p-2">
      <p className="px-3 pt-2 text-sm text-muted-foreground">
        You agreed to these when you asked for an account. ApplyNow answers them for you on every application; change any
        that is not right for you.
      </p>
      <div className="divide-y divide-border">
        {keys.map((key) => {
          const item = byKey.get(key);
          if (!item) return null;
          return (
            <StandingDefault
              key={`${key}:${item.value ?? "default"}`}
              item={item}
              ready={q.data.ready}
              status={status[key] ?? "idle"}
              error={error[key] ?? ""}
              onSave={(v) => void put(key, v)}
            />
          );
        })}
      </div>
    </div>
  );
}
