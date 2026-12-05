import { useId, useState, type ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import type { StandingState } from "@/lib/resolveall.server";
import type { ReviewItem } from "@/lib/review";
import { isStandingConsent, type ItemSaveStatus } from "./review-answer-state";
import { shouldAutosave } from "./review-card-state";

export type StandingQuestion = StandingState["questions"][number];

/** Yes before No, whatever order the form listed them in; other options keep their order. */
function yesFirst(options: string[]): string[] {
  const yes = options.filter((o) => /^yes\b/i.test(o.trim()));
  return yes.length ? [...yes, ...options.filter((o) => !/^yes\b/i.test(o.trim()))] : options;
}

export function ItemStatusLine({ status, onRetry }: { status: ItemSaveStatus; onRetry: () => void }) {
  if (status === "saving") return <span role="status" className="text-xs text-muted-foreground">Saving…</span>;
  if (status === "saved") return <span role="status" className="text-xs text-success">Saved ✓</span>;
  if (status === "failed") {
    return (
      <button type="button" onClick={onRetry} className="text-left text-xs text-destructive underline">
        Couldn't save — Retry
      </button>
    );
  }
  return null;
}

export function FactItemEditor({
  item,
  initialValue = "",
  hideLabel = false,
  status,
  ready = true,
  onSave,
  onSkip,
  onRetry,
}: {
  item: ReviewItem;
  initialValue?: string;
  hideLabel?: boolean;
  status: ItemSaveStatus;
  ready?: boolean;
  onSave: (answer: string) => void;
  onSkip?: () => void;
  onRetry: () => void;
}) {
  const id = useId();
  const [draft, setDraft] = useState(initialValue);
  // Owner's decision of 5 Dec 2026: no separate save button; a choice saves on the click, a typed answer on leaving
  // the box or pressing Enter, and the editor stays with the answer shown so it can be changed.
  const [lastSaved, setLastSaved] = useState<string | null>(initialValue.trim() || null);
  const saveTyped = () => {
    if (!shouldAutosave(draft, lastSaved)) return;
    setLastSaved(draft.trim());
    onSave(draft.trim());
  };
  const busy = status === "saving";
  const disabled = busy || (!ready && item.source !== "question");
  const hasOptions = item.options.length > 0;
  const oneClick = hasOptions && !item.sensitive;

  return (
    <div className={`min-w-0 space-y-3 ${hideLabel ? "" : "rounded-2xl border border-border bg-white/[0.04] p-4"}`} aria-labelledby={`${id}-q`}>
      <div className="space-y-1">
        {item.employer ? (
          <span className="inline-block max-w-full break-words border border-cyan/40 px-2 py-0.5 text-xs text-cyan">{item.employer}</span>
        ) : null}
        {hideLabel ? (
          <span id={`${id}-q`} className="sr-only">{item.question}</span>
        ) : (
          <h3 id={`${id}-q`} className="break-words text-sm font-medium">{item.question}</h3>
        )}
        {item.sensitive ? (
          <p className="break-words text-xs text-muted-foreground">Only you can answer this; ApplyNow never guesses it.</p>
        ) : null}
        {item.onFile !== null && !item.sensitive ? (
          <p className="break-words text-xs text-muted-foreground">On file: {item.onFile}</p>
        ) : null}
        {item.blocks > 0 && !hideLabel ? (
          <p className="break-words text-xs text-muted-foreground">
            Holds {item.blocks} applications; answering this frees {item.frees}.
          </p>
        ) : null}
      </div>

      {oneClick ? (
        <div className="flex flex-wrap items-center gap-2" role="group" aria-labelledby={`${id}-q`}>
          {yesFirst(item.options).map((option, idx) => (
            <Button
              key={`${idx}-${option}`}
              type="button"
              size="sm"
              variant={draft === option ? "default" : "outline"}
              aria-pressed={draft === option}
              disabled={disabled}
              className="h-auto min-h-11 max-w-full whitespace-normal break-words text-left"
              onClick={() => {
                setDraft(option);
                onSave(option);
              }}
            >
              {option}
            </Button>
          ))}
          <ItemStatusLine status={status} onRetry={onRetry} />
        </div>
      ) : hasOptions ? (
        <div className="space-y-2">
          <div role="radiogroup" aria-labelledby={`${id}-q`} className="space-y-2">
            {yesFirst(item.options).map((option, idx) => {
              const optId = `${id}-opt-${idx}`;
              return (
                <label key={`${idx}-${option}`} htmlFor={optId} className="flex min-h-11 max-w-full cursor-pointer items-start gap-3 break-words rounded-xl border border-border bg-white/[0.04] px-3 py-2 text-sm">
                  <input
                    id={optId}
                    type="radio"
                    name={`${id}-radio`}
                    value={option}
                    checked={draft === option}
                    disabled={disabled}
                    onChange={() => {
                      setDraft(option);
                      setLastSaved(option);
                      onSave(option);
                    }}
                    className="mt-1 h-4 w-4 shrink-0 accent-primary"
                  />
                  <span>{option}</span>
                </label>
              );
            })}
          </div>
          <div className="flex min-h-6 flex-wrap items-center gap-2">
            <ItemStatusLine status={status} onRetry={onRetry} />
          </div>
        </div>
      ) : (
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
          <Input
            type={item.kind === "number" ? "number" : "text"}
            inputMode={item.kind === "date" ? "numeric" : undefined}
            placeholder={item.kind === "date" ? "MM/DD/YYYY" : undefined}
            aria-labelledby={`${id}-q`}
            autoComplete="off"
            enterKeyHint="done"
            value={draft}
            disabled={disabled}
            className="min-h-11 sm:max-w-sm"
            onChange={(e) => setDraft(e.target.value)}
            onBlur={saveTyped}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                saveTyped();
              }
            }}
          />
          <div className="flex min-h-6 flex-wrap items-center gap-2">
            {status === "idle" && lastSaved === null ? (
              <span className="text-xs text-muted-foreground">Saved when you leave the box or press Enter</span>
            ) : null}
            <ItemStatusLine status={status} onRetry={onRetry} />
          </div>
        </div>
      )}

      {item.skippable && onSkip ? (
        <button type="button" className="block text-left text-xs text-muted-foreground underline disabled:opacity-40" disabled={disabled} onClick={onSkip}>
          Leave unanswered
        </button>
      ) : null}
    </div>
  );
}

export function StandingItemEditor({
  item,
  ready,
  status,
  hideId = false,
  hideLabel = false,
  focused = false,
  allowClear = false,
  onSave,
  onRetry,
}: {
  item: StandingQuestion;
  ready: boolean;
  status: ItemSaveStatus;
  hideId?: boolean;
  hideLabel?: boolean;
  focused?: boolean;
  allowClear?: boolean;
  onSave: (value: string | null) => void;
  onRetry: () => void;
}) {
  const consent = isStandingConsent(item.key, item.kind);
  const [draft, setDraft] = useState(item.value ?? "");
  const [selected, setSelected] = useState<string | null>(item.value);
  // Owner's decision of 5 Dec 2026: saved on the click, or on leaving the box or pressing Enter; no separate button.
  const [lastSaved, setLastSaved] = useState<string | null>(item.value);
  const saveTyped = () => {
    if (!shouldAutosave(draft, lastSaved)) return;
    setLastSaved(draft.trim());
    onSave(draft.trim());
  };
  const busy = status === "saving";
  const disabled = busy || !ready;
  const isFreeText = item.kind === "number" || item.kind === "text";

  return (
    <div
      id={hideId ? undefined : `standing-q-${item.key}`}
      className={`min-w-0 space-y-3 ${hideLabel ? "" : "rounded-2xl border border-border bg-white/[0.04] p-4"} ${focused ? "border-l-2 border-l-primary bg-primary/5" : ""}`}
    >
      {!hideLabel || consent ? (
        <div className="space-y-1">
          {!hideLabel ? <p className="break-words text-sm font-medium">{item.label}</p> : null}
          {consent ? (
            <p className="break-words text-xs text-muted-foreground">
              Asked once. Your choice is saved when you tap it; until you choose, forms requiring this wait for you.
            </p>
          ) : null}
        </div>
      ) : null}

      {isFreeText ? (
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
          <Input
            type={item.kind === "number" ? "number" : "text"}
            min={item.kind === "number" ? 0 : undefined}
            max={item.kind === "number" ? 500 : undefined}
            maxLength={item.kind === "text" ? 80 : undefined}
            aria-label={item.label}
            placeholder={item.kind === "number" ? "pounds" : "Your answer"}
            autoComplete="off"
            enterKeyHint="done"
            value={draft}
            disabled={disabled}
            className="min-h-11 sm:max-w-sm"
            onChange={(e) => setDraft(e.target.value)}
            onBlur={saveTyped}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                saveTyped();
              }
            }}
          />
          <div className="flex min-h-6 flex-wrap items-center gap-2">
            {allowClear && item.value !== null ? (
              <Button type="button" size="sm" variant="ghost" className="min-h-11" disabled={disabled} onClick={() => { setDraft(""); setLastSaved(null); onSave(null); }}>
                Clear
              </Button>
            ) : null}
            <ItemStatusLine status={status} onRetry={onRetry} />
          </div>
        </div>
      ) : consent ? (
        <div className="space-y-2">
          <div className="flex flex-wrap items-center gap-2" role="group" aria-label={item.label}>
            {(["Yes", "No"] as const).map((opt) => (
              <Button
                key={opt}
                type="button"
                size="sm"
                variant={selected === opt ? "default" : "outline"}
                aria-pressed={selected === opt}
                className="min-h-11"
                disabled={disabled}
                onClick={() => {
                  if (selected === opt && status === "saved") return;
                  setSelected(opt);
                  onSave(opt);
                }}
              >
                {opt}
              </Button>
            ))}
          </div>
          <div className="flex min-h-6 flex-wrap items-center gap-2">
            {allowClear && item.value !== null ? (
              <Button type="button" size="sm" variant="ghost" className="min-h-11" disabled={disabled} onClick={() => { setSelected(null); onSave(null); }}>
                Clear
              </Button>
            ) : null}
            <ItemStatusLine status={status} onRetry={onRetry} />
          </div>
        </div>
      ) : (
        <div className="flex flex-wrap items-center gap-2" role="group" aria-label={item.label}>
          {(["Yes", "No"] as const).map((opt) => (
            <Button
              key={opt}
              type="button"
              size="sm"
              variant={(selected ?? item.value) === opt ? "default" : "outline"}
              aria-pressed={(selected ?? item.value) === opt}
              className="min-h-11"
              disabled={disabled}
              onClick={() => {
                setSelected(opt);
                onSave(opt);
              }}
            >
              {opt}
            </Button>
          ))}
          {allowClear && item.value !== null ? (
            <Button type="button" size="sm" variant="ghost" className="min-h-11" disabled={disabled} onClick={() => { setSelected(null); onSave(null); }}>
              Clear
            </Button>
          ) : null}
          <ItemStatusLine status={status} onRetry={onRetry} />
        </div>
      )}
    </div>
  );
}

export function ConfirmedRow({
  id,
  label,
  value,
  date,
  editing,
  focused = false,
  onToggleEdit,
  children,
}: {
  id?: string;
  label: string;
  value: string;
  date: string | null;
  editing: boolean;
  focused?: boolean;
  onToggleEdit: () => void;
  children: ReactNode;
}) {
  return (
    <div id={id} className={`min-w-0 space-y-2 p-3 ${focused ? "border-l-2 border-l-primary bg-primary/5" : ""}`}>
      <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1 text-sm">
        <div className="min-w-0 flex-1 break-words">
          <span className="font-medium">{label}</span>
          <span className="mx-2 text-muted-foreground">·</span>
          <span>{value}</span>
          {date ? <span className="ml-2 text-xs text-muted-foreground">{date}</span> : null}
        </div>
        <button type="button" onClick={onToggleEdit} className="inline-flex min-h-11 shrink-0 items-center rounded-xl px-3 text-sm font-medium text-primary hover:bg-accent">
          {editing ? "Close" : "Edit"}
        </button>
      </div>
      {editing ? <div className="pt-1">{children}</div> : null}
    </div>
  );
}