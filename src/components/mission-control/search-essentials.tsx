import { useState } from "react";
import { Link } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { addEligibleTitles, addTitle, titleSuggestions } from "@/lib/setup.functions";
import { supabase } from "@/integrations/supabase/client";
import { Switch } from "@/components/ui/switch";
import { parseDailyCap, percentToScore, scoreToPercent, useStats, type Profile, type SearchConfig } from "@/hooks/use-mission-control";
import { EmploymentTypesField, normalizeEmploymentTypes } from "./employment-types";
import { TownField } from "./town-field";
import { Btn, inputCls, withQueryTimeout } from "./async-state";
import { Block, Field, SaveLine } from "./settings-primitives";
function Tags({ value, onChange, placeholder }: { value: string[]; onChange: (v: string[]) => void; placeholder?: string }) {
  const [draft, setDraft] = useState("");
  const add = () => {
    const parts = draft.split(",").map((s) => s.trim()).filter(Boolean);
    if (parts.length) onChange([...new Set([...value, ...parts])]);
    setDraft("");
  };
  return (
    <div className="space-y-1">
      <div className="flex flex-wrap gap-2">
        {value.map((t) => (
          <button type="button" key={t} onClick={() => onChange(value.filter((x) => x !== t))} aria-label={`Remove ${t}`} className="inline-flex min-h-11 items-center gap-1.5 rounded-full border border-border bg-white/[0.06] px-3 text-sm hover:border-destructive md:min-h-9">
            {t} <span aria-hidden="true" className="text-muted-foreground">×</span>
          </button>
        ))}
      </div>
      <input className={inputCls} value={draft} placeholder={placeholder ?? "type and press enter"} onChange={(e) => setDraft(e.target.value)}
        onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); add(); } }} onBlur={add} />
    </div>
  );
}

const SOURCES = ["greenhouse", "lever", "ashby", "workday", "smartrecruiters", "remotive", "remoteok", "workable", "usajobs", "ziprecruiter"];

export function SearchEssentials({ initial, profile, open = false, technical = false, onboarding = false }: { initial: SearchConfig; profile: Profile; open?: boolean; technical?: boolean; onboarding?: boolean }) {
  const eligible = useServerFn(addEligibleTitles);
  const loadSuggestions = useServerFn(titleSuggestions);
  const addOneTitle = useServerFn(addTitle);
  const [eligibleNote, setEligible] = useState<string | null>(null);
  const [clearedResumeTitles, setClearedResumeTitles] = useState(false);
  const [addingTitle, setAddingTitle] = useState<string | null>(null);
  const [titleErr, setTitleErr] = useState<string | null>(null);
  const qc = useQueryClient();
  const [s, setS] = useState<SearchConfig>(initial);
  const [capMode, setCapMode] = useState<"unlimited" | "limited">(initial.daily_cap == null ? "unlimited" : "limited");
  const [capInput, setCapInput] = useState(initial.daily_cap == null ? "" : String(initial.daily_cap));
  const [homeCity, setHomeCity] = useState(profile.home_city ?? "");
  const [sendReview, setSendReview] = useState<boolean | null>(initial.send_review ?? null);
  const [sendReviewStatus, setSendReviewStatus] = useState<"idle" | "saving" | "saved" | "failed">("idle");
  const [sendReviewPending, setSendReviewPending] = useState<boolean | null>(null);
  const stats = useStats();
  const suggestionsQ = useQuery({
    queryKey: ["title-suggestions"],
    queryFn: () => withQueryTimeout(loadSuggestions()),
    refetchOnWindowFocus: false,
  });
  const radius = s.radius_miles ?? 40;
  const set = <K extends keyof SearchConfig>(k: K, v: SearchConfig[K]) => setS((x) => ({ ...x, [k]: v }));
  const titles = s.titles ?? [];
  const locs = s.locations ?? [];
  const remoteOnly = s.remote_only ?? false;
  const homeState = profile.home_state ?? profile.state ?? "home state";
  const autoPct = scoreToPercent(s.auto_apply_score, 6);
  const reviewPct = scoreToPercent(s.review_score, 4);
  const showResumeTitlesBanner = onboarding && titles.length > 0 && Boolean(profile.resume_text?.trim() || (profile.resume_word_count ?? 0) > 0) && !clearedResumeTitles;

  async function saveSendReview(next: boolean) {
    setSendReviewPending(next);
    setSendReviewStatus("saving");
    const { error } = await supabase.from("search_config").update({ send_review: next }).eq("id", 1);
    if (error) {
      setSendReviewStatus("failed");
      return;
    }
    setSendReview(next);
    set("send_review", next);
    setSendReviewStatus("saved");
    qc.setQueryData<{ profile: Profile; search: SearchConfig } | undefined>(["settings"], (prev) =>
      prev ? { ...prev, search: { ...prev.search, send_review: next } } : prev,
    );
  }
  const suggestedTitles = (suggestionsQ.data?.titles ?? []).filter(
    (t) => !titles.some((existing) => existing.toLowerCase().trim() === t.toLowerCase().trim()),
  );
  const remoteOnlySwitch = (
    <div className="space-y-1">
      <div className="flex items-center gap-2">
        <Switch
          id={onboarding ? "remote-only-onboarding" : technical ? "remote-only-tech" : "remote-only-settings"}
          checked={remoteOnly}
          aria-label="I only want remote jobs"
          onCheckedChange={(checked) => set("remote_only", checked)}
        />
        <label htmlFor={onboarding ? "remote-only-onboarding" : technical ? "remote-only-tech" : "remote-only-settings"} className="flex min-h-11 items-center text-sm">
          I only want remote jobs
        </label>
      </div>
    </div>
  );
  const homeCityField = (
    <div className="space-y-2">
      <Field
        label="Home city"
        note={
          remoteOnly
            ? "Only remote postings are applied to while this is on. Turn it off to include on-site jobs near your home city."
            : "On-site jobs are only found near where you live."
        }
      >
        <TownField className={inputCls} value={homeCity} onType={setHomeCity} onChoose={(place) => setHomeCity([place.city, place.state].filter(Boolean).join(", "))} />
      </Field>
      {onboarding ? remoteOnlySwitch : null}
    </div>
  );
  const titlesField = (
    <Field label="Job titles to search" note="Leave empty to consider every job; titles keep the search focused.">
      {showResumeTitlesBanner ? (
        <div className="mb-2 flex flex-wrap items-center justify-between gap-2 text-xs">
          <span className="text-muted-foreground">
            {titles.length} {titles.length === 1 ? "title" : "titles"} added from your resume — remove any you would not take
          </span>
          <Btn onClick={() => { set("titles", []); setClearedResumeTitles(true); }}>Clear and type my own</Btn>
        </div>
      ) : null}
      <Tags value={titles} onChange={(v) => set("titles", v)} placeholder="e.g. customer success, account manager" />
      <div className="mt-1 flex flex-wrap items-center gap-2 text-xs">
        <Btn onClick={async () => {
          setEligible("reading your resume…");
          const r = await eligible().catch(() => ({ ok: false as const, message: "Could not read the resume just now." }));
          if (!r.ok) return setEligible(r.message);
          set("titles", r.titles);
          void qc.invalidateQueries({ queryKey: ["title-suggestions"] });
          setEligible(r.added ? `added ${r.added} roles your resume shows you could be hired for. remove any you do not want.` : "every role your resume shows is already on the list.");
        }}>Add eligible roles</Btn>
        <span className="text-muted-foreground">{eligibleNote ?? "Reads your resume and adds every role you could be hired for"}</span>
      </div>
      {suggestedTitles.length > 0 ? (
        <div className="mt-2 space-y-1.5">
          <div className="text-xs text-muted-foreground">More titles that match your resume</div>
          <div className="flex flex-wrap gap-2">
            {suggestedTitles.map((t) => (
              <button
                key={t}
                type="button"
                disabled={addingTitle === t}
                onClick={async () => {
                  setAddingTitle(t);
                  setTitleErr(null);
                  try {
                    const res = await addOneTitle({ data: { title: t } });
                    if (res.ok) {
                      set("titles", res.titles);
                      await Promise.all([
                        qc.refetchQueries({ queryKey: ["title-suggestions"], type: "active" }),
                        qc.invalidateQueries({ queryKey: ["settings"] }),
                        qc.invalidateQueries({ queryKey: ["journey"] }),
                      ]);
                    } else {
                      setTitleErr(res.message || "Could not add that title.");
                    }
                  } catch (e) {
                    setTitleErr(e instanceof Error ? e.message : "Could not add that title.");
                  } finally {
                    setAddingTitle(null);
                  }
                }}
                className="inline-flex min-h-11 items-center rounded-full border border-border bg-white/[0.06] px-3 text-sm hover:border-primary hover:bg-accent md:min-h-9"
              >
                + {t}
              </button>
            ))}
          </div>
          {titleErr ? <p role="alert" className="text-xs text-destructive">{titleErr}</p> : null}
        </div>
      ) : null}
    </Field>
  );
  return (
    <Block title={technical ? "search rules" : "search"} open={open}>
      {onboarding ? (
        <>
          {homeCityField}
          {titlesField}
        </>
      ) : (
        <>
          {titlesField}
          {/* Genesis GEN-ROLES: Eligible Roles and the Targeted / Eligible / Both switch. */}
          <Link to="/roles" className="flex min-h-11 items-center justify-between rounded-lg border border-border px-3 text-sm text-foreground hover:bg-accent">
            <span>Eligible Roles: search for the roles your resume qualifies you for</span>
            <span aria-hidden className="text-muted-foreground">›</span>
          </Link>
          {homeCityField}
        </>
      )}
      <Field label={`Search radius: ${radius === 0 ? "no limit" : `${radius} mi`}`} {...(stats.isPending ? {} : { note: `${stats.data?.within_25mi ?? 0} jobs within 25 mi · ${stats.data?.within_40mi ?? 0} within 40 mi · 0 means no distance limit.` })}>
        <input type="range" min={0} max={100} className="w-full accent-primary" value={radius} onChange={(e) => set("radius_miles", Number(e.target.value))} />
      </Field>
      {!onboarding ? remoteOnlySwitch : null}
      {technical ? <><div className="space-y-1">
        <label className="flex items-center gap-2 text-xs">
          <input type="checkbox" checked={s.same_state_only ?? false} onChange={(e) => set("same_state_only", e.target.checked)} />
          same state only{homeState ? ` (${homeState})` : ""}
        </label>
        <p className="text-xs text-muted-foreground">A radius is a circle and crosses state lines. This keeps on-site jobs to your home state, whichever state your home city is in. Remote jobs are not held to it.</p>
      </div>
      <div className="space-y-1">
        <label className="flex items-center gap-2 text-xs">
          <input type="checkbox" checked={s.same_country_only ?? true} onChange={(e) => set("same_country_only", e.target.checked)} />
          only jobs in my country
        </label>
        <p className="text-xs text-muted-foreground">On unless you turn it off. Remote jobs are held to it too: a remote role advertised abroad usually cannot be worked from here. Built for the united states.</p>
      </div>
      </> : null}
      <label className="flex items-center gap-2 text-xs"><input type="checkbox" checked={s.include_remote ?? true} onChange={(e) => set("include_remote", e.target.checked)} /> Always include remote jobs</label>
      {technical ? <>
      <div className="space-y-1">
        <label className="flex items-center gap-2 text-xs"><input type="checkbox" checked={s.include_unknown_location ?? true} onChange={(e) => set("include_unknown_location", e.target.checked)} /> Keep jobs whose location can't be determined</label>
        <p className="text-xs text-muted-foreground">Many postings say 'Multiple Locations' or nothing at all. Turning this off discards them.</p>
      </div>
      <Field label="Locations"><Tags value={locs} onChange={(v) => set("locations", v)} placeholder="city and state · Remote" /></Field>
      <label className="flex items-center gap-2 text-xs"><input type="checkbox" checked={s.remote_ok ?? true} onChange={(e) => set("remote_ok", e.target.checked)} /> Remote ok</label>
      </> : null}
      <EmploymentTypesField
        value={s.employment_types}
        includeUnknown={s.employment_unknown ?? true}
        onChange={(next) => set("employment_types", next)}
        onIncludeUnknownChange={(next) => set("employment_unknown", next)}
      />
      {technical ? <><div className="grid gap-3 sm:grid-cols-2">
        <Field label={`salary floor${Number(s.salary_floor) > 0 ? ` (about $${(Number(s.salary_floor) / 2080).toFixed(2)} an hour)` : ""}`}><input type="number" className={inputCls} value={s.salary_floor ?? 0} onChange={(e) => set("salary_floor", Number(e.target.value))} /></Field>
        <div className="space-y-1.5 text-xs">
          <span className="text-muted-foreground">Daily cap</span>
          <div className="space-y-1">
            <label className="flex items-center gap-2">
              <input
                type="radio"
                name="search-daily-cap-mode"
                checked={capMode === "unlimited"}
                onChange={() => {
                  setCapMode("unlimited");
                  set("daily_cap", null);
                }}
              />
              <span>Unlimited (recommended)</span>
            </label>
            <label className="flex items-center gap-2">
              <input
                type="radio"
                name="search-daily-cap-mode"
                checked={capMode === "limited"}
                onChange={() => {
                  setCapMode("limited");
                }}
              />
              <span>Set a daily limit</span>
            </label>
          </div>
          {capMode === "limited" ? (
            <input
              type="number"
              min={1}
              max={1000}
              placeholder="1–1000"
              className={inputCls}
              value={capInput}
              onChange={(e) => {
                setCapInput(e.target.value);
                const parsed = parseDailyCap(e.target.value);
                if (parsed !== null) set("daily_cap", parsed);
              }}
            />
          ) : null}
          <span className="block text-muted-foreground">
            Unlimited means no personal limit. How many applications go out each day still depends on how many relevant openings there are, the accuracy checks every application passes, and a fair share of the engine among everyone.
          </span>
        </div>
        <Field label={`apply automatically at this match or better: ${autoPct}% match`}>
          <input type="range" min={10} max={100} step={10} className="w-full accent-primary" value={autoPct} onChange={(e) => set("auto_apply_score", percentToScore(Number(e.target.value)))} />
          <div className="mt-3 space-y-1.5 text-xs">
            <div className="text-muted-foreground">Postings held for my yes</div>
            <div className="space-y-1">
              <label className="flex items-center gap-2">
                <input
                  type="radio"
                  name="search-send-review"
                  checked={sendReview === true}
                  disabled={sendReviewStatus === "saving"}
                  onChange={() => void saveSendReview(true)}
                />
                <span>Send them without asking me</span>
              </label>
              <label className="flex items-center gap-2">
                <input
                  type="radio"
                  name="search-send-review"
                  checked={sendReview === false}
                  disabled={sendReviewStatus === "saving"}
                  onChange={() => void saveSendReview(false)}
                />
                <span>Hold them for my yes</span>
              </label>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {sendReview === null ? <span className="text-muted-foreground">Not chosen yet.</span> : null}
              {sendReviewStatus === "saving" ? <span role="status" className="text-muted-foreground">Saving…</span> : null}
              {sendReviewStatus === "saved" ? <span role="status" className="text-success">Saved ✓</span> : null}
              {sendReviewStatus === "failed" ? (
                <button
                  type="button"
                  onClick={() => { if (sendReviewPending !== null) void saveSendReview(sendReviewPending); }}
                  className="text-left text-destructive underline"
                >
                  Couldn't save — Retry
                </button>
              ) : null}
            </div>
          </div>
        </Field>
        <Field label={`show me for review at this match or better: ${reviewPct}% match`}>
          <input type="range" min={10} max={100} step={10} className="w-full accent-primary" value={reviewPct} onChange={(e) => set("review_score", percentToScore(Number(e.target.value)))} />
        </Field>
      </div>
      <Field label="Exclude titles"><Tags value={s.exclude_titles ?? []} onChange={(v) => set("exclude_titles", v)} /></Field>
      <Field label="Exclude companies"><Tags value={s.exclude_companies ?? []} onChange={(v) => set("exclude_companies", v)} /></Field>
      <Field label="No-go patterns"><Tags value={s.no_go_patterns ?? []} onChange={(v) => set("no_go_patterns", v)} /></Field>
      </> : null}
      {technical ? <Field label="Sources">
        <div className="flex flex-wrap gap-3">
          {SOURCES.map((src) => (
            <label key={src} className="flex items-center gap-1">
              <input type="checkbox" checked={(s.sources ?? []).includes(src)}
                onChange={(e) => set("sources", e.target.checked ? [...(s.sources ?? []), src] : (s.sources ?? []).filter((x) => x !== src))} />
              {src === "ziprecruiter" ? "ZipRecruiter search (read-only, no account): finds which employers are hiring; ApplyNow never applies on ZipRecruiter." : src}
            </label>
          ))}
        </div>
      </Field> : null}
      <p className="text-xs text-muted-foreground">ApplyNow never signs in to or applies on LinkedIn, Indeed, ZipRecruiter, Monster or Glassdoor. Postings found there are applied to on the employer's own site when possible, otherwise listed for you to apply yourself.</p>
      <SaveLine onSave={async () => {
        const effectiveLocs = locs.length ? locs : (!technical ? [(s.include_remote ?? true) ? "Remote" : (homeCity.trim() || "Remote")] : []);
        if (!effectiveLocs.length) throw new Error("add at least one location");
        let cap: number | null = null;
        if (technical && capMode === "limited") {
          cap = parseDailyCap(capInput);
          if (cap == null) throw new Error("daily cap must be between 1 and 1000");
        } else if (!technical && s.daily_cap != null) {
          cap = parseDailyCap(s.daily_cap);
          if (cap == null) throw new Error("daily cap must be between 1 and 1000");
        }
        const { id: _id, updated_at: _u, send_review: _sr, ...rest } = s;
        const { error } = await supabase.from("search_config").update({
          ...rest,
          remote_only: remoteOnly,
          locations: effectiveLocs,
          daily_cap: cap,
          employment_types: normalizeEmploymentTypes(s.employment_types),
          employment_unknown: s.employment_unknown ?? true,
        }).eq("id", 1);
        if (error) throw error;
        const hc = homeCity.trim() || null;
        if (hc !== (profile.home_city ?? null)) {
          // Clear the cached coordinates so the next discovery run geocodes the new home.
          const { error: pe } = await supabase.from("profile").update({ home_city: hc, home_lat: null, home_lon: null }).eq("id", 1);
          if (pe) throw pe;
        }
        void qc.invalidateQueries({ queryKey: ["autopilot"] });
        void qc.invalidateQueries({ queryKey: ["settings"] });
        void qc.invalidateQueries({ queryKey: ["start"] });
        void qc.invalidateQueries({ queryKey: ["journey"] });
      }} />
    </Block>
  );
}

