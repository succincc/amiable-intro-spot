import { Fragment, useEffect, useRef, useState } from "react";
import { Link } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { getFoundation } from "@/lib/foundation.functions";
import type { FoundationItem } from "@/lib/foundation.server";
import { foundationShown } from "@/lib/foundation";
import { setStanding } from "@/lib/resolveall.functions";
import { listReview, saveReview } from "@/lib/review.functions";
import type { ReviewItem } from "@/lib/review";
import { STANDING, type StandingKey } from "@/lib/standing";
import { SELFID, SELFID_DECLINE, type SelfIdCategory } from "@/lib/selfid";
import { supabase } from "@/integrations/supabase/client";
import { AvailabilityCard } from "./availability-card";
import { FactItemEditor, ItemStatusLine, StandingItemEditor } from "./questions-editors";
import { RelativesCard } from "./relatives-card";
import type { ItemSaveStatus } from "./review-answer-state";
import { shouldAutosave } from "./review-card-state";

const LIST_KEYS = new Set(["relative_employers", "relative_former_employers", "contact_employers", "unlisted_employers"]);

function releasesText(item: FoundationItem): string {
  if (item.releases <= 0) return "Helps future applications";
  const n = item.atLeast || !item.measured ? `at least ${item.releases.toLocaleString()}` : item.releases.toLocaleString();
  return `Answering this lets ${n} application${item.releases === 1 ? "" : "s"} go`;
}

function FallbackReviewConfirm({
  item,
  status,
  onSave,
  onRetry,
}: {
  item: FoundationItem;
  status: ItemSaveStatus;
  onSave: (answer: string) => void;
  onRetry: () => void;
}) {
  const isStatement = item.ask.startsWith("statement:");
  const [choice, setChoice] = useState<string>("");
  // Owner's decision of 5 Dec 2026: Yes or No saves on the click and stays chosen (the other may be chosen instead);
  // a typed answer saves on leaving the box or pressing Enter. No separate save button.
  const [lastSaved, setLastSaved] = useState<string | null>(null);
  const busy = status === "saving";
  const saveTyped = () => {
    if (!shouldAutosave(choice, lastSaved)) return;
    setLastSaved(choice.trim());
    onSave(choice.trim());
  };

  if (isStatement) {
    return (
      <div className="space-y-2">
        <div role="group" aria-label={item.label} className="flex flex-wrap items-center gap-2">
          {(["Yes", "No"] as const).map((opt) => (
            <Button
              key={opt}
              type="button"
              size="sm"
              variant={choice === opt ? "default" : "outline"}
              aria-pressed={choice === opt}
              disabled={busy}
              className="min-h-11 min-w-16"
              onClick={() => {
                if (choice === opt && status === "saved") return;
                setChoice(opt);
                setLastSaved(opt);
                onSave(opt);
              }}
            >
              {opt}
            </Button>
          ))}
          <ItemStatusLine status={status} onRetry={onRetry} />
        </div>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
      <Input
        type="text"
        aria-label={item.label}
        autoComplete="off"
        enterKeyHint="done"
        value={choice}
        disabled={busy}
        className="min-h-11 sm:max-w-sm"
        onChange={(e) => setChoice(e.target.value)}
        onBlur={saveTyped}
        onKeyDown={(e) => {
          if (e.key === "Enter") {
            e.preventDefault();
            saveTyped();
          }
        }}
      />
      <div className="flex min-h-6 flex-wrap items-center gap-2">
        <ItemStatusLine status={status} onRetry={onRetry} />
      </div>
    </div>
  );
}

export function FoundationCard({ onOpenChange }: { onOpenChange?: ((open: number) => void) | undefined } = {}) {
  const qc = useQueryClient();
  const loadFoundation = useServerFn(getFoundation);
  const loadReview = useServerFn(listReview);
  const saveOneReview = useServerFn(saveReview);
  const saveStandingFn = useServerFn(setStanding);

  const q = useQuery({
    queryKey: ["foundation"],
    queryFn: () => loadFoundation(),
    refetchOnWindowFocus: false,
  });
  const items = q.data?.items ?? [];
  const hasReviewItems = items.some(
    (i) => i.ask.startsWith("statement:") || i.ask.startsWith("fact:") || i.ask.startsWith("selfid:"),
  );
  const reviewQ = useQuery({
    queryKey: ["review"],
    queryFn: () => loadReview(),
    enabled: hasReviewItems,
    refetchOnWindowFocus: false,
  });

  const [statusByAsk, setStatusByAsk] = useState<Record<string, ItemSaveStatus>>({});
  const [savedLocally, setSavedLocally] = useState<Record<string, boolean>>({});
  // Why a save failed, in the server's own plain words (never a bare "Couldn't save").
  const [reasonByAsk, setReasonByAsk] = useState<Record<string, string>>({});
  const fail = (ask: string, why: unknown) => {
    const text =
      typeof why === "string" && why.trim()
        ? why.trim()
        : why instanceof Error && why.message
          ? why.message
          : "The answer did not reach ApplyNow. Check your connection and try again.";
    setReasonByAsk((c) => ({ ...c, [ask]: text }));
    setStatusByAsk((c) => ({ ...c, [ask]: "failed" }));
  };
  const retryRef = useRef<Record<string, () => void>>({});
  // A review item answered here leaves the review's list; its editor stays, as it was shown, so the answer can be changed.
  const reviewSeen = useRef(new Map<string, ReviewItem>());
  // The same for this card's own items (owner, 5 Dec 2026: an answer stays chosen where it was given): a universal
  // question answered here leaves the list on the next read, and stays on the card, in its place, until the page is left.
  const seen = useRef(new Map<string, FoundationItem>());
  // "Decline all for me" (Linda's report, 5 Dec 2026): the self-identification choices it made, shown as chosen.
  const [forced, setForced] = useState<Record<string, string>>({});
  const [decliningAll, setDecliningAll] = useState(false);

  for (const i of items) seen.current.set(i.ask, i);
  const current = new Set(items.map((i) => i.ask));
  const shownItems = [...seen.current.values()].filter((i) => current.has(i.ask) || savedLocally[i.ask]);
  // Onboarding's Continue (6 Dec 2026, a beta tester: "Answer the last question above to continue" with every answer on
  // the card saved): what this card shows as still open, by the same reading it shows, reported to whoever gates on it.
  const openHere = shownItems.filter(
    (i) => /^(standing|selfid):/.test(i.ask) && foundationShown(i) && !i.answeredSincePass && !savedLocally[i.ask],
  ).length;
  useEffect(() => {
    onOpenChange?.(openHere);
  }, [openHere, onOpenChange]);
  if (shownItems.length === 0) return null;

  for (const r of reviewQ.data?.items ?? []) reviewSeen.current.set(r.key, r);
  const reviewByKey = reviewSeen.current;

  async function invalidateAfterSave() {
    await Promise.all([
      qc.invalidateQueries({ queryKey: ["foundation"] }),
      qc.invalidateQueries({ queryKey: ["review"] }),
      qc.invalidateQueries({ queryKey: ["standing-answers"] }),
      qc.invalidateQueries({ queryKey: ["work-availability"] }),
      qc.invalidateQueries({ queryKey: ["work-auth-state"] }),
      qc.invalidateQueries({ queryKey: ["resolve-status"] }),
      qc.invalidateQueries({ queryKey: ["questions-page-counts"] }),
      qc.invalidateQueries({ queryKey: ["questions-page-b"] }),
      qc.invalidateQueries({ queryKey: ["journey"] }),
    ]);
  }

  async function handleStanding(ask: string, key: string, value: string | null) {
    const trimmed = value === null ? null : value.trim();
    if (statusByAsk[ask] === "saving" || (value !== null && !trimmed)) return;
    retryRef.current[ask] = () => void handleStanding(ask, key, trimmed);
    setStatusByAsk((c) => ({ ...c, [ask]: "saving" }));
    try {
      const res = await saveStandingFn({ data: { answers: { [key]: trimmed } } });
      if (!res.ok) {
        fail(ask, res.error);
        return;
      }
      setStatusByAsk((c) => ({ ...c, [ask]: "saved" }));
      setSavedLocally((c) => ({ ...c, [ask]: true }));
      await invalidateAfterSave();
    } catch (e) {
      fail(ask, e);
    }
  }

  /** A profile field saved through the profile itself (as Settings does), then confirmed as theirs. */
  async function handleProfile(ask: string, field: "citizenship" | "date_of_birth" | "earliest_start", value: string) {
    const v = value.trim();
    if (statusByAsk[ask] === "saving" || !v) return;
    retryRef.current[ask] = () => void handleProfile(ask, field, v);
    setStatusByAsk((c) => ({ ...c, [ask]: "saving" }));
    try {
      const { error } = await supabase
        .from("profile")
        .update(field === "citizenship" ? { citizenship: v } : field === "earliest_start" ? { earliest_start: v } : { date_of_birth: v })
        .eq("id", 1);
      if (error) {
        fail(ask, error.message);
        return;
      }
      setStatusByAsk((c) => ({ ...c, [ask]: "saved" }));
      setSavedLocally((c) => ({ ...c, [ask]: true }));
      await invalidateAfterSave();
    } catch (e) {
      fail(ask, e);
    }
  }

  async function handleReview(ask: string, answer?: string, skip = false, refresh = true): Promise<boolean> {
    const trimmed = (answer ?? "").trim();
    if (statusByAsk[ask] === "saving" || (!skip && !trimmed)) return false;
    retryRef.current[ask] = () => void handleReview(ask, trimmed, skip);
    setStatusByAsk((c) => ({ ...c, [ask]: "saving" }));
    try {
      const res = await saveOneReview({ data: skip ? { key: ask, skip: true } : { key: ask, answer: trimmed } });
      if (!res.ok) {
        fail(ask, "message" in res ? res.message : undefined);
        return false;
      }
      setStatusByAsk((c) => ({ ...c, [ask]: "saved" }));
      if (!skip) setSavedLocally((c) => ({ ...c, [ask]: true }));
      if (refresh) await invalidateAfterSave();
      return true;
    } catch (e) {
      fail(ask, e);
      return false;
    }
  }

  const visible = shownItems.filter(foundationShown);
  const selfIdOpen = visible.filter(
    (i) => i.ask.startsWith("selfid:") && !i.answeredSincePass && !savedLocally[i.ask],
  );
  const firstSelfId = visible.find((i) => i.ask.startsWith("selfid:"))?.ask ?? null;

  /** Every self-identification choice not yet made: declined, one after another, then the lists read again once. */
  async function declineAll() {
    if (decliningAll || selfIdOpen.length === 0) return;
    setDecliningAll(true);
    try {
      for (const i of selfIdOpen) {
        setForced((c) => ({ ...c, [i.ask]: SELFID_DECLINE }));
        await handleReview(i.ask, SELFID_DECLINE, false, false);
      }
      await invalidateAfterSave();
    } finally {
      setDecliningAll(false);
    }
  }

  return (
    <section id="confirm-these-once" className="glass space-y-4 rounded-3xl p-5" aria-labelledby="confirm-these-once-title">
      <div className="space-y-1">
        <h2 id="confirm-these-once-title" className="type-section">Confirm these once</h2>
        <p className="text-sm text-muted-foreground">Each is asked once. ApplyNow never guesses these for you.</p>
      </div>
      <div className="space-y-3">
        {visible.map((item) => {
          // Answered before this page was opened: said so. Answered here: the editor stays, its answer chosen.
          const answered = item.answeredSincePass && !savedLocally[item.ask];
          const status = statusByAsk[item.ask] ?? "idle";
          const onRetry = () => retryRef.current[item.ask]?.();

          return (
            <Fragment key={item.ask}>
            {item.ask === firstSelfId ? (
              <div className="flex flex-col gap-2 pt-2 sm:flex-row sm:items-end sm:justify-between">
                <div className="space-y-0.5">
                  <h3 className="text-base font-medium">Voluntary self-identification</h3>
                  <p className="text-sm text-muted-foreground">
                    Employers may ask these; answering is always optional. Choose yours, or decline them all in one tap.
                  </p>
                </div>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="min-h-11 shrink-0"
                  disabled={decliningAll || selfIdOpen.length === 0}
                  onClick={() => void declineAll()}
                >
                  {decliningAll ? "Declining…" : "Decline all for me"}
                </Button>
              </div>
            ) : null}
            <div className="flex min-w-0 flex-col gap-3 rounded-2xl border border-border bg-white/[0.04] p-4">
              {status === "failed" && reasonByAsk[item.ask] ? (
                <p role="alert" className="order-last text-sm text-destructive">
                  Not saved: {reasonByAsk[item.ask]}
                </p>
              ) : null}
              <div className="space-y-0.5">
                <p className="break-words text-base font-medium leading-snug">{item.label}</p>
                {item.universal && item.releases <= 0 ? null : <p className="text-sm text-primary">{releasesText(item)}</p>}
              </div>

              {answered ? (
                <p role="status" className="text-xs text-success">Saved. ApplyNow will use this on its next check</p>
              ) : item.ask.startsWith("standing:") ? (
                (() => {
                  const key = item.ask.slice("standing:".length);
                  if (LIST_KEYS.has(key)) {
                    // A list (employers), not a yes/no: chips, "None that I know of" and "Not sure".
                    return (
                      <RelativesCard
                        hideId
                        heading={null}
                        {...(key === "unlisted_employers"
                          ? { note: "Asked once. An employer on your resume or on this list is never answered No. Every other employer's \"have you worked here before\" is answered No." }
                          : {})}
                        listLabel={
                          key === "unlisted_employers"
                            ? "Employers you have worked for that are NOT on your resume, one per line"
                            : key === "contact_employers"
                            ? "Employers where your friends or contacts work, one per line"
                            : key === "relative_former_employers"
                              ? "Employers where a relative or a member of your household worked in the past, one per line"
                              : "Employers where a relative or a member of your household works, one per line"
                        }
                        value={null}
                        ready
                        onSave={async (text) => {
                          const res = await saveStandingFn({ data: { answers: { [key]: text } } });
                          if (!res.ok) throw new Error(res.error ?? "Could not save answer.");
                          setSavedLocally((c) => ({ ...c, [item.ask]: true }));
                          await invalidateAfterSave();
                        }}
                      />
                    );
                  }
                  const spec = STANDING[key as StandingKey];
                  return (
                    <StandingItemEditor
                      hideId
                      hideLabel
                      item={{
                        key: key as StandingKey,
                        label: spec?.label ?? item.label,
                        kind: spec?.kind ?? "yesno",
                        value: null,
                        at: null,
                      }}
                      ready
                      status={status}
                      onSave={(val) => void handleStanding(item.ask, key, val)}
                      onRetry={onRetry}
                    />
                  );
                })()
              ) : item.ask.startsWith("selfid:") && SELFID[item.ask.slice("selfid:".length) as SelfIdCategory] ? (
                <ChoiceRow
                  label={item.label}
                  choices={[...SELFID[item.ask.slice("selfid:".length) as SelfIdCategory].choices, SELFID_DECLINE]}
                  display={(c) => (c === SELFID_DECLINE ? "I don't wish to answer" : c)}
                  status={status}
                  value={forced[item.ask] ?? null}
                  onPick={(c) => {
                    setForced((f) => {
                      const { [item.ask]: _gone, ...rest } = f;
                      return rest;
                    });
                    void handleReview(item.ask, c);
                  }}
                  onRetry={onRetry}
                />
              ) : item.ask === "profile:citizenship" ? (
                <CitizenshipEditor status={status} onSave={(v) => void handleProfile(item.ask, "citizenship", v)} onRetry={onRetry} />
              ) : item.ask === "fact:earliest_start" ? (
                <StartDateEditor status={status} onSave={(v) => void handleReview(item.ask, v)} onRetry={onRetry} />
              ) : item.ask === "profile:date_of_birth" ? (
                <DateOfBirthEditor status={status} onSave={(v) => void handleProfile(item.ask, "date_of_birth", v)} onRetry={onRetry} />
              ) : item.ask.startsWith("statement:") || item.ask.startsWith("fact:") || item.ask.startsWith("selfid:") ? (
                (() => {
                  const reviewItem = reviewByKey.get(item.ask);
                  if (reviewItem) {
                    return (
                      <FactItemEditor
                        item={reviewItem}
                        hideLabel
                        initialValue=""
                        status={status}
                        ready={reviewQ.data?.ready ?? true}
                        onSave={(answer) => void handleReview(item.ask, answer)}
                        {...(reviewItem.skippable ? { onSkip: () => void handleReview(item.ask, undefined, true) } : {})}
                        onRetry={onRetry}
                      />
                    );
                  }
                  return (
                    <FallbackReviewConfirm
                      item={item}
                      status={status}
                      onSave={(answer) => void handleReview(item.ask, answer)}
                      onRetry={onRetry}
                    />
                  );
                })()
              ) : item.ask === "availability:profile" ? (
                <AvailabilityCard
                  hideId
                  onSaved={() => {
                    setSavedLocally((c) => ({ ...c, [item.ask]: true }));
                    void invalidateAfterSave();
                  }}
                />
              ) : item.ask.startsWith("profile:") ? (
                <Button asChild variant="outline" size="sm" className="min-h-11">
                  <Link to="/profile" hash="contact">Update in your profile</Link>
                </Button>
              ) : null}
            </div>
            </Fragment>
          );
        })}
      </div>
    </section>
  );
}
/** Selectable answers, one tap each; never free text. */
function ChoiceRow({
  label,
  choices,
  display = (c) => c,
  status,
  value = null,
  onPick,
  onRetry,
}: {
  label: string;
  choices: string[];
  display?: (c: string) => string;
  status: ItemSaveStatus;
  /** A choice made for this row elsewhere ("Decline all for me"), shown as chosen. */
  value?: string | null;
  onPick: (c: string) => void;
  onRetry: () => void;
}) {
  const [own, setPicked] = useState<string | null>(null);
  const picked = value ?? own;
  return (
    <div className="space-y-2">
      <div role="group" aria-label={label} className="flex flex-wrap gap-2">
        {choices.map((c) => (
          <Button
            key={c}
            type="button"
            variant={picked === c ? "default" : "outline"}
            aria-pressed={picked === c}
            disabled={status === "saving"}
            className="h-auto min-h-11 whitespace-normal rounded-full text-left"
            onClick={() => {
              setPicked(c);
              onPick(c);
            }}
          >
            {display(c)}
          </Button>
        ))}
      </div>
      <ItemStatusLine status={status} onRetry={onRetry} />
    </div>
  );
}

/** Citizenship as choices. Saved as the country, the way applications read it. */
function CitizenshipEditor({ status, onSave, onRetry }: { status: ItemSaveStatus; onSave: (v: string) => void; onRetry: () => void }) {
  const [other, setOther] = useState(false);
  const [country, setCountry] = useState("");
  const [declined, setDeclined] = useState(false);
  if (declined)
    return <p className="text-sm text-muted-foreground">Not answered. ApplyNow will ask you when an application needs it.</p>;
  return (
    <div className="space-y-2">
      <div role="group" aria-label="Citizenship" className="flex flex-wrap gap-2">
        <Button type="button" variant="outline" className="min-h-11 rounded-full" disabled={status === "saving"} onClick={() => onSave("United States")}>
          U.S. citizen
        </Button>
        <Button type="button" variant={other ? "default" : "outline"} className="min-h-11 rounded-full" onClick={() => setOther(true)}>
          Lawful permanent resident or other
        </Button>
        <Button type="button" variant="outline" className="min-h-11 rounded-full" onClick={() => setDeclined(true)}>
          I don't wish to answer
        </Button>
      </div>
      {other ? (
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
          <Input aria-label="Country of citizenship" placeholder="Country of citizenship" value={country} enterKeyHint="done" onChange={(e) => setCountry(e.target.value)} className="sm:max-w-sm"
            onBlur={() => { if (country.trim()) onSave(country.trim()); }}
            onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); if (country.trim()) onSave(country.trim()); } }} />
        </div>
      ) : null}
      <ItemStatusLine status={status} onRetry={onRetry} />
    </div>
  );
}

/** Date of birth as a date, kept as MM/DD/YYYY (the profile's form). Never typed into an application. */
/**
 * When the member could start (owner, 5 Dec 2026): Immediately, Two weeks, One month, or their own date or length of
 * time. Each application gets the date it comes to from the day it is sent ("Two weeks" from 12/5 is 12/19).
 */
export const START_CHOICES = ["Immediately", "Two weeks", "One month"] as const;
function StartDateEditor({ status, onSave, onRetry }: { status: ItemSaveStatus; onSave: (v: string) => void; onRetry: () => void }) {
  const [picked, setPicked] = useState<string | null>(null);
  const [other, setOther] = useState(false);
  const [text, setText] = useState("");
  const saveOther = () => { const v = text.trim(); if (v && status !== "saving") onSave(v); };
  return (
    <div className="space-y-2">
      <div role="group" aria-label="When could you start a new job?" className="flex flex-wrap gap-2">
        {START_CHOICES.map((c) => (
          <Button key={c} type="button" variant={picked === c && !other ? "default" : "outline"} aria-pressed={picked === c && !other}
            disabled={status === "saving"} className="min-h-11"
            onClick={() => { setOther(false); setPicked(c); onSave(c); }}>
            {c}
          </Button>
        ))}
        <Button type="button" variant={other ? "default" : "outline"} aria-pressed={other} disabled={status === "saving"} className="min-h-11"
          onClick={() => { setOther(true); setPicked(null); }}>
          Other
        </Button>
      </div>
      {other ? (
        <Input aria-label="Your start date or notice" placeholder="A date (01/15/2027) or a time (6 weeks)" value={text} className="min-h-11"
          onChange={(e) => setText(e.target.value)} onBlur={saveOther}
          onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); saveOther(); } }} />
      ) : null}
      <p className="text-xs text-muted-foreground">Each application gets the actual date: "Two weeks" chosen on 12/5 is written as 12/19.</p>
      <ItemStatusLine status={status} onRetry={onRetry} />
    </div>
  );
}

function DateOfBirthEditor({ status, onSave, onRetry }: { status: ItemSaveStatus; onSave: (v: string) => void; onRetry: () => void }) {
  const [iso, setIso] = useState("");
  const asProfile = (v: string) => {
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(v);
    return m ? `${m[2]}/${m[3]}/${m[1]}` : "";
  };
  return (
    <div className="space-y-2">
      <p className="text-xs text-muted-foreground">Kept private and never typed into an application: used only to answer age questions such as "Are you 18 or older?".</p>
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
        <input type="date" aria-label="Date of birth" value={iso} max={new Date().toISOString().slice(0, 10)} onChange={(e) => setIso(e.target.value)}
          onBlur={() => { if (asProfile(iso) && status !== "saving") onSave(asProfile(iso)); }}
          onKeyDown={(e) => { if (e.key === "Enter" && asProfile(iso)) { e.preventDefault(); onSave(asProfile(iso)); } }} />
      </div>
      <ItemStatusLine status={status} onRetry={onRetry} />
    </div>
  );
}
