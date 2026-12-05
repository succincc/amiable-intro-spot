import { AiKey } from "@/components/mission-control/ai-key";
import { accountsOn, recoveryOn, withAccountsChoice, withOptOut, RECOVERY_OPT_OUT } from "@/lib/standing";
import { IntroAgain } from "@/components/onboarding/intro-again";
import { TownField } from "@/components/mission-control/town-field";
import { addEligibleTitles, afterResume } from "@/lib/setup.functions";
import { cleanResumeText } from "@/lib/resume-parse";
import { CallingExtra } from "@/components/mission-control/calling-extra";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { useNavigate } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";

import { Btn, Cursor, Empty, ErrorLine, inputCls, withQueryTimeout } from "@/components/mission-control/async-state";

import { EmploymentTypesField, normalizeEmploymentTypes } from "@/components/mission-control/employment-types";
import { Switch } from "@/components/ui/switch";
import { supabase } from "@/integrations/supabase/client";
import {
  agentOnline, parseDailyCap, percentToScore, relTime, scoreToPercent, useAgent, useStats,
  type Company, type Profile, type SearchConfig,
} from "@/hooks/use-mission-control";
import { addCompanyByUrl, syncAnswers } from "@/lib/engine.functions";
import { getCompanySummary, listCompanies } from "@/lib/companies.functions";
import { exportMyData } from "@/lib/myexport.functions";
import { PAGE_SIZE, showingLine, type CompanyFilter, type Cursor as PageCursor, type Json } from "@/lib/companylist";
import { sensitiveProvenance } from "@/lib/workauth.functions";
import { listSiteAccounts, removeSiteAccount, saveSiteAccount } from "@/lib/site-accounts.functions";
import { LargeEmployerImport } from "@/components/mission-control/large-employer-import";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { GmailSettings } from "@/components/mission-control/gmail-settings";
import { InterviewCalendar } from "@/components/mission-control/interview-calendar";
import { CommunicationCard } from "@/components/mission-control/communication-card";
import { NoticesCard } from "@/components/mission-control/notices-card";
import { SchedulingCard } from "@/components/mission-control/scheduling-card";
import { ArchiveCard } from "@/components/mission-control/archive-card";
import { extractResumeText, looksScanned } from "@/lib/resume-parse";
import bridgeCode from "../../../gmail-bridge/Code.gs?raw";

import { Block, Field, SaveLine } from "./settings-primitives";
import { ResumeUpload } from "./resume-upload";
import { ResumesCard } from "./resumes-card";
import { SearchEssentials } from "./search-essentials";
import { DiscoverySources } from "./discovery-sources";
import { VisibilityCard } from "./visibility-card";
import { WorkAuthQuestions } from "./work-auth-questions";

const SETTINGS_PROFILE_COLUMNS = [
  "id", "full_name", "preferred_name", "email", "phone",
  "address", "city", "state", "postal_code", "country",
  "linkedin_url", "github_url", "portfolio_url",
  "target_role", "years_experience", "education_level", "earliest_start", "date_of_birth",
  "salary_expectation", "work_authorized", "needs_sponsorship", "over_18", "citizenship",
  "can_background_check", "willing_to_relocate", "veteran_status", "disability_status",
  "gender", "hispanic_latino", "race_ethnicity",
  "home_city", "home_state",
  "resume_file_path", "resume_file_name", "resume_word_count", "resume_error", "tailor_resumes",
  "create_accounts", "account_recovery", "standing_answers",
  "availability", "availability_slots", "interview_holds",
  "daily_summary", "notify_moments", "follow_up", "auto_reply",
  "calls_enabled", "calls_min_score", "calls_targets_only",
].join(",");

type SettingsData = { profile: Profile; search: SearchConfig };

function patchSettingsProfile(qc: ReturnType<typeof useQueryClient>, patch: Partial<Profile>) {
  qc.setQueryData<SettingsData | undefined>(["settings"], (prev) =>
    prev ? { ...prev, profile: { ...prev.profile, ...patch } } : prev,
  );
}

function useSettingsData() {
  return useQuery({
    queryKey: ["settings"],
    staleTime: 60_000,
    refetchOnWindowFocus: false,
    queryFn: async (): Promise<SettingsData> => {
      const [p, s] = await withQueryTimeout(Promise.all([
        supabase.from("profile").select(SETTINGS_PROFILE_COLUMNS).eq("id", 1).single(),
        supabase.from("search_config").select("*").eq("id", 1).single(),
      ]));
      if (p.error) throw p.error;
      if (s.error) throw s.error;
      return { profile: p.data as unknown as Profile, search: s.data };
    },
  });
}

export type SettingsSectionName = "account" | "search" | "notifications" | "calling" | "contact" | "work" | "resume" | "interview-availability";

/**
 * One section of the settings, for the Genesis Settings and Profile pages: the
 * same blocks the single long page had, grouped by what a person is looking
 * for. Every control the old page and the old Advanced page offered a member
 * is in exactly one section (docs/UI-OVERHAUL.md, Genesis).
 */
export function SettingsSection({ name, isOwner = false }: { name: SettingsSectionName; isOwner?: boolean }) {
  const navigate = useNavigate();
  const q = useSettingsData();
  if (q.isPending) return <Cursor />;
  if (q.error || !q.data) return <ErrorLine error={q.error} onRetry={() => void q.refetch()} />;
  const { profile, search } = q.data;
  switch (name) {
    case "account":
      return <div className="space-y-3">
        <Block title="Email connection" open><GmailSettings /></Block>
        <EmailBlock initial={profile} open={false} />
        <ApplyingBlock initial={profile} />
        {/* Owner rule (Genesis): no browser extension is offered to members; owner-only. */}
        {isOwner ? <AgentBlock /> : null}
        <YourDataBlock />
        <Block title="My archive"><ArchiveCard /></Block>
        <div className="pt-2">
          <Btn className="min-h-11" variant="danger" onClick={async () => { await supabase.auth.signOut({ scope: "local" }); void navigate({ to: "/", replace: true }); }}>Sign out</Btn>
        </div>
      </div>;
    case "search":
      return <div className="space-y-3">
        <SearchEssentials key={`titles-${search.titles?.length ?? 0}`} initial={search} profile={profile} open />
        <CompaniesBlock isOwner={isOwner} />
        <SearchEssentials technical initial={search} profile={profile} />
        <VisibilityCard />
      </div>;
    case "notifications":
      return <div className="space-y-3">
        <EmailMeBlock initial={profile} />
        <NoticesCard />
        <CommunicationCard />
      </div>;
    case "calling":
      return <Block title="Calling (optional, paid by the person)" open><CallingExtra initial={profile as unknown as Record<string, unknown>} /></Block>;
    case "contact":
      return <ProfileBlock initial={profile} />;
    case "work":
      return <ExperienceBlock />;
    case "resume":
      // The resume mode (and its optional premium keys) lives with the resume.
      return <div className="space-y-3">
        <ResumeUpload initial={profile} open />
        <ResumesCard />
      </div>;
    case "interview-availability":
      return <div className="space-y-3">
        <InterviewAvailabilityBlock initial={profile} />
        <SchedulingCard />
      </div>;
  }
}

export function SettingsControls({ advanced = false, isOwner = false, gmailBanner = null }: { advanced?: boolean; isOwner?: boolean; gmailBanner?: { ok: boolean; text: string } | null }) {
  const navigate = useNavigate();
  const q = useSettingsData();
  if (q.isPending) return <Cursor />;
  if (q.error || !q.data) return <ErrorLine error={q.error} onRetry={() => void q.refetch()} />;
  return <div className="space-y-3">
    {gmailBanner ? <p role="status" className={gmailBanner.ok ? "text-success" : "text-warning"}>{gmailBanner.text}</p> : null}
    {advanced ? <>
      <ApplyingBlock initial={q.data.profile} />
      <ExperienceBlock />
      <CompaniesBlock isOwner={isOwner} />
      <SearchEssentials technical initial={q.data.search} profile={q.data.profile} />
      <EmailBlock initial={q.data.profile} open={false} />
      <Block title="Calling (optional, paid by the person)"><CallingExtra initial={q.data.profile as unknown as Record<string, unknown>} /></Block>
      {isOwner ? <AgentBlock /> : null}
      <VisibilityCard />
      <YourDataBlock />
      <Block title="My archive"><ArchiveCard /></Block>
    </> : <>
      <ResumeUpload initial={q.data.profile} />
      <ResumesCard />
      <Block title="Email" open><GmailSettings /></Block>
      <SearchEssentials key={`titles-${q.data.search.titles?.length ?? 0}`} initial={q.data.search} profile={q.data.profile} />
      <ProfileBlock initial={q.data.profile} />
      <InterviewAvailabilityBlock initial={q.data.profile} />
      <SchedulingCard />
      <CommunicationCard />
      <EmailMeBlock initial={q.data.profile} />
      <NoticesCard />
      <Block title="Advanced settings">
        <div className="space-y-4">
          <div className="space-y-2">
            <h3 className="text-sm font-medium">Your own AI key (optional)</h3>
            <p className="text-xs text-muted-foreground">
              Not needed. ApplyNow uses its shared free allowance for everyone; a key of your own only adds to your own allowance.
            </p>
            <AiKey />
          </div>
          <VisibilityCard />
        </div>
      </Block>
      {/* Genesis GEN-ROLES: the post-onboarding introduction, re-openable. */}
      <Block title="Help"><IntroAgain /></Block>
      <div className="pt-2">
        <Btn className="min-h-11" onClick={async () => { await supabase.auth.signOut({ scope: "local" }); void navigate({ to: "/", replace: true }); }}>Sign out</Btn>
      </div>
    </>}
  </div>;
}

/* ------------------------------- profile -------------------------------- */
const TEXT_FIELDS: Array<[keyof Profile, string]> = [
  ["full_name", "full name"], ["preferred_name", "preferred name"], ["email", "email"], ["phone", "phone"],
  ["address", "address"], ["city", "city"], ["state", "state"], ["postal_code", "postal code"], ["country", "country"],
  ["linkedin_url", "linkedin url"], ["github_url", "github url"], ["portfolio_url", "portfolio url"],
  ["target_role", "target role"], ["years_experience", "years experience"], ["education_level", "education level"],
  ["earliest_start", "earliest start"],
  // Used only to work out an age for "are you over 18". Never typed into a form.
  ["date_of_birth", "Date of birth (MM/DD/YYYY), optional and private"],
];
const SELECTS: Array<[keyof Profile, string, string[]]> = [
  ["work_authorized", "work authorized", ["Yes", "No"]],
  ["needs_sponsorship", "needs sponsorship", ["No", "Yes"]],
  ["over_18", "over 18", ["Yes", "No"]],
  // "Which, if any, of these countries are you a citizen of" can only be
  // answered "none" by someone with the one citizenship.
  ["citizenship", "citizenship", ["United States only", "United States and another country", "Another country"]],
  ["can_background_check", "can pass background check", ["Yes", "No"]],
  ["willing_to_relocate", "willing to relocate", ["No", "Yes"]],
  ["veteran_status", "veteran status", ["I am not a protected veteran", "I am a protected veteran", "I do not wish to answer"]],
  // Worded as the federal form words it, so what is chosen here is what is
  // ticked there.
  ["disability_status", "disability status", [
    "I do not want to answer",
    "No, I do not have a disability and have not had one in the past",
    "Yes, I have a disability, or have had one in the past",
  ]],
  ["gender", "gender", ["Decline to self-identify", "Male", "Female", "Non-binary"]],
  ["hispanic_latino", "hispanic or latino", ["No", "Yes", "Decline to self-identify"]],
  ["race_ethnicity", "race / ethnicity", ["Decline to self-identify", "American Indian or Alaska Native", "Asian", "Black or African American", "Hispanic or Latino", "Native Hawaiian or Other Pacific Islander", "White", "Two or More Races"]],
];

const SENSITIVE_FIELDS = new Set<string>([
  "work_authorized",
  "needs_sponsorship",
  "citizenship",
  "veteran_status",
  "disability_status",
  "gender",
  "race_ethnicity",
]);
const PROVENANCE_LABEL: Record<string, string> = {
  user_entered: "You entered this",
  user_confirmed: "You confirmed this",
  unknown: "Not confirmed yet: forms that ask wait for you",
};

export function ProfileBlock({ initial, contactOnly = false }: { initial: Profile; contactOnly?: boolean }) {
  const qc = useQueryClient();
  const sync = useServerFn(syncAnswers);
  const loadProvenance = useServerFn(sensitiveProvenance);
  const provQ = useQuery({
    queryKey: ["sensitive-provenance"],
    queryFn: () => withQueryTimeout(loadProvenance()),
    enabled: !contactOnly,
    staleTime: 60_000,
    refetchOnWindowFocus: false,
  });
  const prov = provQ.data?.provenance ?? {};
  const [p, setP] = useState<Profile>(initial);
  const set = (k: keyof Profile, v: string | number | null) => setP((x) => ({ ...x, [k]: v }));
  const missingUsAuth = !contactOnly && prov["work_authorized"] === "unknown";
  const missingUsSponsor = !contactOnly && prov["needs_sponsorship"] === "unknown";
  return (
    <Block title="Profile" open={contactOnly}>
      {missingUsAuth || missingUsSponsor ? (
        <WorkAuthQuestions
          showAuthorized={missingUsAuth}
          showSponsorship={missingUsSponsor}
          currentAuthorized={prov["work_authorized"] === "unknown" ? null : (p.work_authorized ?? null)}
          currentSponsorship={prov["needs_sponsorship"] === "unknown" ? null : (p.needs_sponsorship ?? null)}
        />
      ) : null}
      <div className="grid gap-3 sm:grid-cols-2">
        {TEXT_FIELDS.filter(([key]) => !contactOnly || ["full_name", "email", "phone"].includes(key)).map(([k, label]) => (
          <Field key={k} label={label} {...(k === "date_of_birth" ? { note: "Used only to answer age questions, such as whether you are 18 or older. Never typed into an employer's form." } : {})}>
            {k === "city" ? (
              // The town is chosen from a list as it is typed, and brings its
              // state, country and postal code with it.
              <TownField
                className={inputCls}
                value={p.city ?? ""}
                onType={(v) => set("city", v)}
                onChoose={(place) => setP((x) => ({
                  ...x,
                  city: place.city,
                  country: place.country,
                  ...(place.state ? { state: place.state } : {}),
                  ...(place.postal_code ? { postal_code: place.postal_code } : {}),
                }))}
              />
            ) : (
              <input className={inputCls} value={(p[k] as string) ?? ""} onChange={(e) => set(k, e.target.value)} />
            )}
          </Field>
        ))}
        {!contactOnly ? <><Field label="Salary expectation"><input type="number" className={inputCls} value={p.salary_expectation ?? ""} onChange={(e) => set("salary_expectation", e.target.value ? Number(e.target.value) : null)} /></Field>
        {SELECTS.map(([k, label, opts]) => {
          const isSensitive = SENSITIVE_FIELDS.has(k);
          const status = isSensitive ? prov[k] : undefined;
          const noteText = status ? PROVENANCE_LABEL[status] : undefined;
          const currentVal = status === "unknown" ? "" : ((p[k] as string) ?? (isSensitive ? "" : opts[0]));
          return (
            <Field key={k} label={label} {...(noteText ? { note: noteText } : {})}>
              <select
                className={inputCls}
                value={currentVal}
                onChange={(e) => set(k, e.target.value || null)}
              >
                {isSensitive ? <option value="">Not confirmed yet</option> : null}
                {opts.map((o) => <option key={o} value={o}>{o}</option>)}
              </select>
            </Field>
          );
        })}</> : null}
      </div>
      <SaveLine onSave={async () => {
        // Fields owned by other sections are left out so a stale copy here never overwrites them.
        const { id: _id, updated_at: _u, resume_text: _r, home_city: _hc, home_lat: _hl, home_lon: _ho, home_state: _hs, auto_reply: _ar, autopilot: _ap, follow_up: _fu, daily_summary: _ds, availability: _av, availability_slots: _as, interview_holds: _ih, notify_moments: _nm, health_state: _hst, health_notified_at: _hn, calls_enabled: _ce, calls_min_score: _cm, calls_targets_only: _ct, account_recovery: _acr,
          resume_file_path: _fp, resume_file_name: _fn, resume_word_count: _wc, resume_error: _re, ...rest } = p;
        // Set by its own switch in the resume block; newer than the generated types.
        delete (rest as Record<string, unknown>)["tailor_resumes"];
        const values = contactOnly ? { full_name: p.full_name, email: p.email, phone: p.phone } : rest;
        const { error } = await supabase.from("profile").update(values).eq("id", 1);
        if (error) throw error;
        // Every waiting question is gone through again with what was just saved.
        void sync().catch(() => undefined);
        void qc.invalidateQueries({ queryKey: ["journey"] });
        void qc.invalidateQueries({ queryKey: ["sensitive-provenance"] });
      }} />
    </Block>
  );
}

/* -------------------------------- search -------------------------------- */
/* ------------------------------ experience ------------------------------ */
type Role = {
  id: string; company: string; title: string; location: string | null;
  start_date: string | null; end_date: string | null; details: string | null;
};
const BLANK_ROLE = { company: "", title: "", location: "", start_date: "", end_date: "", details: "" };

// Genesis GEN-ROLES: exported for onboarding step 5 (work history).
export function ExperienceBlock({ open = false }: { open?: boolean } = {}) {
  const qc = useQueryClient();
  // The table is newer than the generated types.
  const db = supabase as any;
  const q = useQuery({
    queryKey: ["experience"],
    queryFn: async (): Promise<Role[]> => {
      const { data, error } = await db.from("experience").select("*").order("created_at", { ascending: false });
      if (error) throw error;
      return data ?? [];
    },
  });
  const [draft, setDraft] = useState<typeof BLANK_ROLE & { id?: string }>(BLANK_ROLE);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const refresh = () => void qc.invalidateQueries({ queryKey: ["experience"] });
  const set = (k: keyof typeof BLANK_ROLE, v: string) => setDraft((d) => ({ ...d, [k]: v }));

  const save = async () => {
    if (!draft.company.trim() || !draft.title.trim()) { setErr("company and title are needed"); return; }
    setBusy(true); setErr(null);
    const row = {
      company: draft.company.trim(), title: draft.title.trim(), location: draft.location.trim() || null,
      start_date: draft.start_date.trim() || null, end_date: draft.end_date.trim() || null,
      details: draft.details.trim() || null, updated_at: new Date().toISOString(),
    };
    const { error } = draft.id
      ? await db.from("experience").update(row).eq("id", draft.id)
      : await db.from("experience").insert(row);
    setBusy(false);
    if (error) { setErr(error.message); return; }
    setDraft(BLANK_ROLE); refresh();
  };

  return (
    <Block title={`experience (${q.data?.length ?? 0})`} open={open}>
      <p className="text-xs text-muted-foreground">Every job you have held, not only the ones on your resume. For each application the roles that suit that posting are chosen from here and written onto a one-page resume; the rest are left off. Company, title and dates go on the page exactly as you enter them.</p>
      {q.isLoading ? <Cursor /> : q.error ? <ErrorLine error={q.error} onRetry={() => q.refetch()} /> : (
        <div className="space-y-1">
          {(q.data ?? []).length === 0 ? <Empty>No roles yet. Until you add some, resumes are written from the resume above alone.</Empty> : null}
          {(q.data ?? []).map((r) => (
            <div key={r.id} className="flex items-start justify-between gap-2 border border-border p-2 text-xs">
              <div className="min-w-0">
                {/* What the resume did not give is left empty for the person to add, not guessed. */}
                <div className="truncate">{r.title || <span className="text-muted-foreground">title not read: Edit to add it</span>} · {r.company || <span className="text-muted-foreground">employer not read: Edit to add it</span>}</div>
                <div className="text-muted-foreground">{r.start_date || "?"} – {r.end_date || "present"}{r.location ? ` · ${r.location}` : ""}{r.details ? ` · ${r.details.trim().split(/\s+/).length} words of detail` : " · no detail yet"}</div>
              </div>
              <div className="flex shrink-0 gap-1">
                <Btn onClick={() => setDraft({ id: r.id, company: r.company, title: r.title, location: r.location ?? "", start_date: r.start_date ?? "", end_date: r.end_date ?? "", details: r.details ?? "" })}>Edit</Btn>
                <Btn onClick={async () => {
                  if (!window.confirm(`remove ${r.title} at ${r.company}?`)) return;
                  const { error } = await db.from("experience").delete().eq("id", r.id);
                  if (error) setErr(error.message); else { if (draft.id === r.id) setDraft(BLANK_ROLE); refresh(); }
                }}>Remove</Btn>
              </div>
            </div>
          ))}
        </div>
      )}
      <div className="space-y-2 border border-border p-2">
        <div className="text-xs text-muted-foreground">{draft.id ? "edit role" : "add a role"}</div>
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
          <Field label="Job title"><input className={inputCls} value={draft.title} onChange={(e) => set("title", e.target.value)} /></Field>
          <Field label="Company"><input className={inputCls} value={draft.company} onChange={(e) => set("company", e.target.value)} /></Field>
          <Field label="Started" note="As it should read: Jul 2024"><input className={inputCls} value={draft.start_date} onChange={(e) => set("start_date", e.target.value)} /></Field>
          <Field label="Ended" note="Leave empty if you still work there"><input className={inputCls} value={draft.end_date} onChange={(e) => set("end_date", e.target.value)} /></Field>
          <Field label="Location"><input className={inputCls} value={draft.location} onChange={(e) => set("location", e.target.value)} /></Field>
        </div>
        <Field label="What you did there" note="Everything worth knowing, in your own words: responsibilities, results, numbers, tools, team size. More is better — only what suits a posting is used.">
          <textarea className={`${inputCls} min-h-28`} value={draft.details} onChange={(e) => set("details", e.target.value)} />
        </Field>
        {err ? <ErrorLine error={err} /> : null}
        <div className="flex gap-2">
          <Btn onClick={save}>{busy ? "saving…" : draft.id ? "save changes" : "add role"}</Btn>
          {draft.id ? <Btn onClick={() => { setDraft(BLANK_ROLE); setErr(null); }}>Cancel</Btn> : null}
        </div>
      </div>
    </Block>
  );
}

/* ------------------------------- companies ------------------------------ */
const ATS_URL: Record<string, (t: string) => string> = {
  greenhouse: (t) => `job-boards.greenhouse.io/${t}`,
  lever: (t) => `jobs.lever.co/${t}`,
  ashby: (t) => `jobs.ashbyhq.com/${t}`,
  workable: (t) => `apply.workable.com/${t}`,
};

function fmtNum(v: unknown): string {
  return typeof v === "number" && Number.isFinite(v) ? v.toLocaleString("en-US") : "—";
}

function asObj(v: Json | undefined): Record<string, Json> | null {
  return v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, Json>) : null;
}

const COMPANY_FILTER_CHIPS: Array<{ key: CompanyFilter; label: string }> = [
  { key: "all", label: "All" },
  { key: "monitored", label: "Monitored" },
  { key: "hiring", label: "Hiring" },
  { key: "paused", label: "Paused" },
  { key: "errors", label: "Errors" },
];

function CompaniesBlock({ isOwner }: { isOwner: boolean }) {
  const qc = useQueryClient();
  const loadSummary = useServerFn(getCompanySummary);
  const loadList = useServerFn(listCompanies);
  const addByUrl = useServerFn(addCompanyByUrl);

  const [qInput, setQInput] = useState("");
  const [debouncedQ, setDebouncedQ] = useState("");
  const [filter, setFilter] = useState<CompanyFilter>("all");
  const [page, setPage] = useState(0);
  const [cursors, setCursors] = useState<Array<PageCursor | null>>([null]);
  const [knownTotal, setKnownTotal] = useState<number | null>(null);

  useEffect(() => {
    const id = window.setTimeout(() => {
      setDebouncedQ(qInput.trim());
      setPage(0);
      setCursors([null]);
      setKnownTotal(null);
    }, 300);
    return () => window.clearTimeout(id);
  }, [qInput]);

  const summaryQ = useQuery({
    queryKey: ["company-summary"],
    queryFn: () => withQueryTimeout(loadSummary()),
    staleTime: 60_000,
    refetchOnWindowFocus: false,
  });

  const currentCursor = cursors[page] ?? null;
  const q = useQuery({
    queryKey: ["companies", debouncedQ, filter, page],
    queryFn: async () => {
      const res = await withQueryTimeout(loadList({ data: { q: debouncedQ, filter, after: currentCursor } }));
      if (!res.ok) throw new Error(res.message ?? "Could not load companies.");
      return res;
    },
  });

  useEffect(() => {
    if (page === 0 && q.data && q.data.total !== null) {
      setKnownTotal(q.data.total);
    }
  }, [page, q.data]);

  const [url, setUrl] = useState("");
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; t: string } | null>(null);
  const refresh = () => {
    void qc.invalidateQueries({ queryKey: ["companies"] });
    void qc.invalidateQueries({ queryKey: ["company-summary"] });
  };

  const mine = summaryQ.data?.mine ?? null;
  const catalogue = summaryQ.data?.catalogue ?? null;
  const cold = asObj(catalogue?.["cold"]);
  const candidates = asObj(catalogue?.["candidates"]);
  const failedByClass = asObj(catalogue?.["failed_by_class"]);
  const storedClassObj = asObj(failedByClass?.["stored"]);
  const estimatedClassObj = asObj(failedByClass?.["estimated"]);
  const titleCount = mine ? fmtNum(mine.employer_records) : "—";

  return (
    <Block title={`companies (${titleCount})`}>
      {mine ? (
        <div className="space-y-0.5 text-xs">
          <div>
            Monitored {fmtNum(mine.monitored)} · hiring {fmtNum(mine.hiring)} · eligible vacancies {fmtNum(mine.eligible_vacancies)} · applications submitted {fmtNum(mine.applications_submitted)}
          </div>
          <div className="text-muted-foreground">
            As of {mine.as_of ? relTime(mine.as_of) : "—"} · {mine.source}
          </div>
        </div>
      ) : summaryQ.error ? (
        <ErrorLine error={summaryQ.error} onRetry={() => void summaryQ.refetch()} />
      ) : null}

      {catalogue ? (
        <div className="space-y-2 border border-border bg-card p-3 text-xs">
          <h3 className="font-medium">Catalogue</h3>
          {cold ? (
            <div className="space-y-0.5 border-b border-border pb-2">
              <div>
                Cold-tier employers: {fmtNum(cold["east_coast"] ?? cold["total"])} East Coast · {fmtNum(cold["nj"])} NJ · {fmtNum(cold["with_website"])} with a website
              </div>
              <div className="text-muted-foreground">
                Published-release manifest{typeof cold["as_of"] === "string" ? ` · ${relTime(cold["as_of"])}` : ""} — Cold records are candidates: not verified employers, not actively hiring.
              </div>
            </div>
          ) : null}
          {candidates ? (
            <div className="space-y-0.5 border-b border-border pb-2">
              <div>
                Candidates: resolved {fmtNum(candidates["resolved"])} · failed {fmtNum(candidates["failed"])} · pending {fmtNum(candidates["pending"])} · skipped {fmtNum(candidates["skipped"])} · verified careers pages {fmtNum(candidates["verified_careers_pages"])}
                {candidates["pending_never_checked"] !== undefined || candidates["pending_checked_before"] !== undefined
                  ? ` · pending never checked ${fmtNum(candidates["pending_never_checked"])} · checked before ${fmtNum(candidates["pending_checked_before"])}`
                  : ""}
              </div>
              <div className="text-muted-foreground">
                {typeof candidates["source"] === "string" ? candidates["source"] : "production measurement"}
              </div>
            </div>
          ) : null}
          {failedByClass ? (
            <div className="space-y-1">
              <div className="font-medium">Failed by class</div>
              {storedClassObj && Object.keys(storedClassObj).length > 0 ? (
                <div className="space-y-0.5">
                  <div className="flex flex-wrap gap-x-3 gap-y-1">
                    {Object.entries(storedClassObj).map(([k, v]) => <span key={k}>{k}: {fmtNum(v)}</span>)}
                  </div>
                  <div className="text-muted-foreground">production measurement (stored class)</div>
                </div>
              ) : null}
              {estimatedClassObj && Object.keys(estimatedClassObj).length > 0 ? (
                <div className="space-y-0.5">
                  <div className="flex flex-wrap gap-x-3 gap-y-1">
                    {Object.entries(estimatedClassObj).map(([k, v]) => <span key={k}>{k}: {fmtNum(v)}</span>)}
                  </div>
                  <div className="text-muted-foreground">estimate (class read from the note)</div>
                </div>
              ) : null}
              {failedByClass["unclassified"] !== undefined ? (
                <div className="text-muted-foreground">Unclassified: {fmtNum(failedByClass["unclassified"])}</div>
              ) : null}
            </div>
          ) : null}
        </div>
      ) : null}

      <LargeEmployerImport canManage={isOwner} />

      <div className="space-y-2">
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
          <input
            className={`${inputCls} flex-1`}
            placeholder="Search companies"
            aria-label="Search companies"
            value={qInput}
            onChange={(e) => setQInput(e.target.value)}
          />
          <div className="flex flex-wrap gap-1 text-xs">
            {COMPANY_FILTER_CHIPS.map((chip) => (
              <button
                key={chip.key}
                type="button"
                onClick={() => {
                  setFilter(chip.key);
                  setPage(0);
                  setCursors([null]);
                  setKnownTotal(null);
                }}
                className={`border px-2 py-1 ${filter === chip.key ? "border-primary text-primary" : "border-border text-muted-foreground"}`}
              >
                {chip.label}
              </button>
            ))}
          </div>
        </div>
      </div>

      {q.isLoading ? <Cursor /> : q.error ? <ErrorLine error={q.error} onRetry={() => void q.refetch()} /> : (
        <div className="space-y-2">
          <div className="divide-y divide-border border border-border text-xs">
            <div className="flex items-center gap-2 px-2 py-1 text-muted-foreground">
              <span className="w-3" /><span className="flex-1">Company</span><span>Portal</span>
              <span className="w-10 text-right">Jobs</span><span className="w-8 text-right">Pulled</span><span className="w-3" />
            </div>
            {q.data?.rows.map((c) => (
              <div key={c.id} className="flex items-center gap-2 px-2 py-1.5">
                <input type="checkbox" checked={c.enabled ?? true} onChange={async (e) => {
                  const { error } = await supabase.from("companies").update({ enabled: e.target.checked }).eq("id", c.id);
                  if (error) {
                    toast.error(error.message);
                    return;
                  }
                  refresh();
                }} />
                <span className="min-w-0 flex-1 truncate">{c.name}{c.last_error ? <span className="block truncate text-destructive">{c.last_error}</span> : null}</span>
                <span className="text-cyan">{c.ats}</span>
                <span className="hidden max-w-48 truncate text-muted-foreground sm:block">{c.careers_url ?? ATS_URL[c.ats]?.(c.token) ?? c.token}</span>
                <span className="w-10 text-right text-muted-foreground">{c.job_count ?? 0}</span>
                <span className="w-8 text-right text-muted-foreground" title="Last pulled">{relTime(c.last_pulled)}</span>
                <button type="button" aria-label={`Remove ${c.name}`} className="text-destructive" onClick={async () => {
                  if (!confirm(`Remove ${c.name}?`)) return;
                  const { error } = await supabase.from("companies").delete().eq("id", c.id);
                  if (error) {
                    toast.error(error.message);
                    return;
                  }
                  refresh();
                }}>X</button>
              </div>
            ))}
          </div>
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
            <Btn disabled={page === 0} onClick={() => setPage((p) => Math.max(0, p - 1))}>Previous</Btn>
            <span>{showingLine(1 + PAGE_SIZE * page, q.data?.rows.length ?? 0, knownTotal)}</span>
            <Btn
              disabled={!q.data?.next}
              onClick={() => {
                const nextCursor = q.data?.next;
                if (!nextCursor) return;
                setCursors((prev) => {
                  const copy = [...prev];
                  copy[page + 1] = nextCursor;
                  return copy;
                });
                setPage((p) => p + 1);
              }}
            >
              Next
            </Btn>
          </div>
        </div>
      )}
      <form className="space-y-2" onSubmit={async (e) => {
        e.preventDefault();
        if (!url.trim()) return;
        setBusy(true); setMsg(null);
        try {
          const res = await addByUrl({ data: name.trim() ? { url: url.trim(), name: name.trim() } : { url: url.trim() } });
          setMsg({ ok: res.ok, t: res.message });
          if (res.ok) { setUrl(""); setName(""); refresh(); }
        } catch (ex) { setMsg({ ok: false, t: (ex as Error).message }); }
        finally { setBusy(false); }
      }}>
        <div className="grid gap-2 sm:grid-cols-[1fr_180px_auto]">
          <Field label="Paste a company's careers page URL">
            <input className={inputCls} inputMode="url" placeholder="https://company.wd5.myworkdayjobs.com/External" value={url} onChange={(e) => setUrl(e.target.value)} />
          </Field>
          <Field label="Company name (optional)">
            <input className={inputCls} value={name} onChange={(e) => setName(e.target.value)} />
          </Field>
          <div className="flex items-end"><Btn variant="primary" type="submit" disabled={busy || !url.trim()}>{busy ? "adding…" : "add"}</Btn></div>
        </div>
        {msg ? <div className={`text-xs ${msg.ok ? "text-success" : "text-destructive"}`}>{msg.t}</div> : null}
        <p className="text-xs text-muted-foreground">
          Find a company you want to work for, open its jobs page, and paste the address. Works with Workday, Greenhouse, Lever, Ashby, Workable and SmartRecruiters — which covers most large employers.
        </p>
      </form>
    </Block>
  );
}

function YourDataBlock() {
  const runExport = useServerFn(exportMyData);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);

  async function download() {
    setBusy(true);
    setErr(null);
    setNote(null);
    try {
      const data = await runExport();
      const today = new Date().toISOString().slice(0, 10);
      const blob = new Blob([JSON.stringify(data, null, 2)], { type: "application/json" });
      const href = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = href;
      a.download = `applynow-my-data-${today}.json`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(href);
      const parts: string[] = [];
      if (data.cut_short.length > 0) parts.push(`Cut short at row cap: ${data.cut_short.join(", ")}.`);
      if (data.not_read.length > 0) parts.push(`Could not be read: ${data.not_read.join(", ")}.`);
      if (parts.length > 0) setNote(parts.join(" "));
    } catch (error) {
      setErr(error instanceof Error ? error.message : "Could not download your data.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="space-y-2 border border-border bg-card p-4">
      <h3 className="text-sm font-medium">Your data</h3>
      <Button type="button" variant="outline" size="sm" className="min-h-11" disabled={busy} onClick={() => void download()}>
        {busy ? "Preparing…" : "Download my data"}
      </Button>
      <p className="text-xs text-muted-foreground">
        Your own records as one file. Passwords, tokens, keys and sign-in sessions are never included.
      </p>
      {note ? <p role="status" className="text-xs text-warning">{note}</p> : null}
      {err ? <p role="alert" className="text-xs text-destructive">{err}</p> : null}
    </section>
  );
}

/* --------------------------------- agent -------------------------------- */
/**
 * Whether the applier may register on an employer's portal, and what it
 * created when it did.
 *
 * The column and the gate behind it were built together; this switch was not,
 * so the setting defaulted to false and could not be changed from anywhere —
 * while the applier's own error message told you to change it in Settings.
 */
function ApplyingBlock({ initial }: { initial: Profile }) {
  const qc = useQueryClient();
  // Owner (5 Dec 2026): on for every member unless they turned it off (standing.ts accountsOn).
  const [createAccounts, setCreateAccounts] = useState(accountsOn(initial as Record<string, unknown>));
  // Owner (5 Dec 2026): on for every member unless they turned it off (standing.ts recoveryOn).
  const [accountRecovery, setAccountRecovery] = useState(recoveryOn(initial as Record<string, unknown>));
  const [recoverySaving, setRecoverySaving] = useState(false);
  const [recoveryError, setRecoveryError] = useState<string | null>(null);
  const [saveErr, setSaveErr] = useState<string | null>(null);

  // An account made by hand, recorded here so the applier can use it.
  //
  // Some portals will not let a script register — and sometimes it is simply
  // faster to do it yourself. Either way the applier then cannot get in,
  // because the password it has is one it generated for an account that was
  // never created. Thirty seconds of typing beats any amount of guessing at
  // a registration form from the outside.
  const [host, setHost] = useState("");
  const [acctEmail, setAcctEmail] = useState(initial.email ?? "");
  const [acctPassword, setAcctPassword] = useState("");
  const [acctBusy, setAcctBusy] = useState(false);
  const [acctMsg, setAcctMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [shownPasswords, setShownPasswords] = useState<Record<string, boolean>>({});
  const [confirmRemoveHost, setConfirmRemoveHost] = useState<string | null>(null);
  const [removeBusy, setRemoveBusy] = useState(false);
  const saveAccountFn = useServerFn(saveSiteAccount);
  const listAccountsFn = useServerFn(listSiteAccounts);
  const removeAccountFn = useServerFn(removeSiteAccount);

  async function saveAccount() {
    // Paste a whole job URL if you like; only the host matters, and typing
    // one out on a phone invites a typo that fails silently later.
    let cleanHost = host.trim().replace(/^https?:\/\//i, "").split("/")[0] ?? "";
    cleanHost = cleanHost.toLowerCase();
    if (!cleanHost || !acctEmail.trim() || !acctPassword) {
      setAcctMsg({ ok: false, text: "Host, email and password are needed." }); return;
    }
    setAcctBusy(true);
    setAcctMsg(null);
    // Through the panel's server, so the password can be kept sealed.
    const saved = await saveAccountFn({
      data: {
        host: cleanHost,
        email: acctEmail.trim() || initial.email || "",
        password: acctPassword,
        note: "added by hand",
      },
    });
    setAcctBusy(false);
    if (!saved.ok) {
      setAcctMsg({ ok: false, text: saved.message });
      return;
    }
    setAcctPassword("");
    setHost("");
    setAcctMsg({ ok: true, text: `Saved for ${cleanHost}. The applier will sign in with it.` });
    void qc.invalidateQueries({ queryKey: ["site-accounts"] });
  }

  const accounts = useQuery({
    queryKey: ["site-accounts"],
    queryFn: () => withQueryTimeout(listAccountsFn()),
    staleTime: 60_000,
    refetchOnWindowFocus: false,
  });

  return (
    <Block title="Applying: portal accounts" open={false}>
      <div className="space-y-1">
        <label className="flex items-center gap-2 text-xs">
          <input
            type="checkbox"
            checked={createAccounts}
            onChange={async (e) => {
              const v = e.target.checked;
              setCreateAccounts(v);
              setSaveErr(null);
              // Merged into what is stored now (not what this page loaded), so no answer given elsewhere is lost.
              const { data: now } = await supabase.from("profile").select("standing_answers").eq("id", 1).maybeSingle();
              const standing = withAccountsChoice(now?.standing_answers ?? (initial as Record<string, unknown>)["standing_answers"], v);
              const { error } = await supabase
                .from("profile")
                .update({ create_accounts: v, standing_answers: standing as never })
                .eq("id", 1);
              if (error) {
                setCreateAccounts(!v);
                setSaveErr(error.message);
              } else {
                patchSettingsProfile(qc, { create_accounts: v, standing_answers: standing as never });
              }
            }}
          />
          Register an account when a portal demands one
        </label>
        <p className="text-xs text-muted-foreground">
          On for everyone by default. ApplyNow registers with your email and a password made for that
          one employer — never the password you use here, so a portal being breached costs exactly that
          portal. Workday requires an account before it will show a form, and Workday is most of the
          Fortune 500. Off: a posting behind a sign-in is parked for you to do by hand.
        </p>
        {saveErr ? <ErrorLine error={saveErr} /> : null}
      </div>

      <div className="space-y-1">
        <div className="flex items-start gap-2">
          <Switch
            id="account-recovery"
            aria-label="Recover employer accounts by email"
            checked={accountRecovery}
            disabled={recoverySaving}
            onCheckedChange={async (value) => {
              const previous = accountRecovery;
              setAccountRecovery(value);
              setRecoverySaving(true);
              setRecoveryError(null);
              try {
                // Merged into what is stored now, so no answer given elsewhere is lost.
                const { data: now } = await supabase.from("profile").select("standing_answers").eq("id", 1).maybeSingle();
                const standing = withOptOut(now?.standing_answers ?? (initial as Record<string, unknown>)["standing_answers"], RECOVERY_OPT_OUT, value);
                const { data, error } = await supabase.from("profile")
                  .update({ account_recovery: value, standing_answers: standing as never }).eq("id", 1)
                  .select("account_recovery, standing_answers").single();
                if (error) throw error;
                setAccountRecovery(recoveryOn(data as Record<string, unknown>));
                patchSettingsProfile(qc, { account_recovery: data.account_recovery, standing_answers: data.standing_answers });
              } catch (error) {
                setAccountRecovery(previous);
                setRecoveryError(error instanceof Error ? error.message : "Could not save account recovery permission.");
              } finally {
                setRecoverySaving(false);
              }
            }}
          />
          <label htmlFor="account-recovery" className="min-w-0 text-xs">
            Let ApplyNow reset a job portal password through my own email when the portal already has an account under my email (at most once a week per portal)
          </label>
        </div>
        {recoveryError ? <ErrorLine error={recoveryError} /> : null}
      </div>

      <div className="space-y-1 border border-border p-2 text-xs">
        <div className="text-muted-foreground">accounts created ({accounts.data?.length ?? 0})</div>
        {accounts.isLoading ? (
          <Cursor />
        ) : accounts.error ? (
          <ErrorLine error={accounts.error} onRetry={() => void accounts.refetch()} />
        ) : !accounts.data?.length ? (
          <Empty>None yet</Empty>
        ) : (
          <div className="space-y-2">
            {accounts.data.map((a) => (
              <div key={a.host} className="space-y-1 border-b border-border pb-2 last:border-0">
                <div className="break-all font-medium">{a.host}</div>
                <div className="text-muted-foreground">
                  {a.email} · <span className={shownPasswords[a.host] ? "select-all break-all" : ""}>{shownPasswords[a.host] ? a.password : "••••••••"}</span>
                </div>
                <div
                  className={
                    a.status === "active"
                      ? "text-success"
                      : a.status === "pending_verification"
                        ? "text-warning"
                        : "text-destructive"
                  }
                >
                  {a.status}
                  {a.note ? ` — ${a.note}` : ""}
                  {a.session_updated_at ? " · session synced" : ""}
                </div>
                <div className="flex flex-wrap gap-2 pt-1">
                  <Btn className="min-h-11" onClick={() => setShownPasswords((prev) => ({ ...prev, [a.host]: !prev[a.host] }))}>
                    {shownPasswords[a.host] ? "Hide" : "Show"}
                  </Btn>
                  <Btn variant="danger" className="min-h-11" onClick={() => setConfirmRemoveHost(a.host)}>
                    Remove
                  </Btn>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
      <Dialog open={confirmRemoveHost !== null} onOpenChange={(open) => { if (!open) setConfirmRemoveHost(null); }}>
        <DialogContent className="max-h-[90dvh] overflow-y-auto">
          <DialogTitle>Remove saved portal account?</DialogTitle>
          <DialogDescription>Remove the stored sign-in for {confirmRemoveHost ?? ""}?</DialogDescription>
          <div className="flex flex-wrap gap-2">
            <Button type="button" variant="outline" className="min-h-11" onClick={() => setConfirmRemoveHost(null)}>Cancel</Button>
            <Button type="button" variant="destructive" className="min-h-11" disabled={removeBusy} onClick={async () => {
              if (!confirmRemoveHost) return;
              setRemoveBusy(true);
              try {
                const res = await removeAccountFn({ data: { host: confirmRemoveHost } });
                if (!res.ok) setAcctMsg({ ok: false, text: res.message });
                else {
                  setConfirmRemoveHost(null);
                  void qc.invalidateQueries({ queryKey: ["site-accounts"] });
                }
              } catch (error) {
                setAcctMsg({ ok: false, text: error instanceof Error ? error.message : "Could not remove account." });
              } finally {
                setRemoveBusy(false);
              }
            }}>Remove</Button>
          </div>
        </DialogContent>
      </Dialog>

      <div className="space-y-2 border border-border p-2 text-xs">
        <div className="text-muted-foreground">
          Add an account you made yourself
        </div>
        <p className="text-muted-foreground">
          Registered on a portal by hand? Put it here and the applier signs in with it instead of
          trying to register. Paste the job URL or just the host — only the host is kept.
        </p>
        <input
          className={inputCls}
          placeholder="att.wd1.myworkdayjobs.com"
          value={host}
          onChange={(e) => setHost(e.target.value)}
          autoCapitalize="off"
          autoCorrect="off"
        />
        <input
          className={inputCls}
          placeholder="email you registered with"
          value={acctEmail}
          onChange={(e) => setAcctEmail(e.target.value)}
          autoCapitalize="off"
          autoCorrect="off"
        />
        <input
          className={inputCls}
          type="password"
          placeholder="password you set"
          value={acctPassword}
          onChange={(e) => setAcctPassword(e.target.value)}
        />
        <Btn variant="primary" disabled={acctBusy} onClick={() => void saveAccount()}>
          {acctBusy ? "saving…" : "Save account"}
        </Btn>
        {acctMsg ? (
          <p className={`break-words ${acctMsg.ok ? "text-success" : "text-warning"}`}>
            {acctMsg.text}
          </p>
        ) : null}
        <p className="text-muted-foreground">
          For an employer's own careers portal only. A job board's sign-in (LinkedIn, Indeed, ZipRecruiter, Monster, Glassdoor) is never stored.
        </p>
      </div>
    </Block>
  );
}

function AgentBlock() {
  const { data: agent } = useAgent();
  const online = agentOnline(agent);
  const [dl, setDl] = useState<string | null>(null);
  const [origin, setOrigin] = useState("");
  useEffect(() => setOrigin(window.location.origin), []);

  async function download() {
    setDl(null);
    try {
      const res = await fetch("/applypilot-extension.zip");
      if (!res.ok) throw new Error(`download failed: ${res.status}`);
      const blob = await res.blob();
      const a = document.createElement("a");
      a.href = URL.createObjectURL(blob);
      a.download = "applypilot-extension.zip";
      a.click();
      URL.revokeObjectURL(a.href);
    } catch (e) {
      setDl((e as Error).message);
    }
  }

  return (
    <Block title="Optional: Chrome extension" open={false}>
      <p className="text-xs text-muted-foreground">
        Optional. Applying runs on ApplyNow's servers; the extension only helps you with postings you apply to yourself (a human check or a sign-in only you can pass).
      </p>
      <div className="grid grid-cols-2 gap-2 text-xs sm:grid-cols-5">
        <div><div className="text-muted-foreground">Status</div><div className={online ? "text-success" : "text-muted-foreground"}>{online ? "● online" : "○ offline"}</div></div>
        <div><div className="text-muted-foreground">State</div>{agent?.state ?? "idle"}</div>
        <div><div className="text-muted-foreground">Last seen</div>{relTime(agent?.last_seen)}</div>
        <div><div className="text-muted-foreground">Applied today</div>{agent?.applied_today ?? 0}</div>
        <div><div className="text-muted-foreground">Version</div>{agent?.version ?? "—"}</div>
      </div>
      <Btn variant="primary" onClick={download}>Download chrome extension</Btn>
      {dl ? <ErrorLine error={dl} /> : null}
      <pre className="whitespace-pre-wrap border border-border p-2 text-xs">{`1. unzip applypilot-extension.zip
2. open chrome://extensions
3. turn on "Developer mode" (top right)
4. click "Load unpacked" → pick the unzipped folder
5. pin the ApplyNow icon, click it
6. sign in with the same email + password you use here
   (the database address is already filled in${origin ? `; panel: ${origin}` : ""})

for postings you apply to yourself (human checks or sign-ins):
7. open your by-hand list in the extension. each posting opens in front of you.
   where the site asks you to prove you are a person, do — the form
   behind it is filled from your profile with your resume attached for
   you to review and submit. a question nothing on file answers is
   ringed in orange for you to answer.
   (already installed? download again and press the reload arrow on
   the extension's card to get this.)`}</pre>
    </Block>
  );
}

/* --------------------------------- email -------------------------------- */
const BRIDGE_SETUP = (bridgeCode.match(/SETUP[\s\S]*?Executions, in the left sidebar\./)?.[0] ?? "")
  .split("\n").map((l) => l.replace(/^\s*\*\s?/, "")).join("\n");

function InterviewAvailabilityBlock({ initial }: { initial: Profile }) {
  const qc = useQueryClient();
  const [availability, setAvailability] = useState(initial.availability ?? "");
  const [availabilitySaved, setAvailabilitySaved] = useState(false);
  const [saveErr, setSaveErr] = useState<string | null>(null);
  return (
    <Block title="When you can interview" open>
      <InterviewCalendar
        initialSlots={(initial as Profile & { availability_slots?: unknown }).availability_slots}
        initialHolds={(initial as Profile & { interview_holds?: unknown }).interview_holds}
        zone={String((initial as Profile & { timezone?: string | null }).timezone ?? "") || "America/New_York"}
      />
      <div className="space-y-1">
        <label className="block text-xs" htmlFor="availability">When I can interview, in words</label>
        <input
          id="availability"
          className={`${inputCls} min-h-11`}
          placeholder="weekdays between 9am and 5pm Eastern, with a day's notice"
          maxLength={300}
          value={availability}
          onChange={(e) => { setAvailability(e.target.value); setAvailabilitySaved(false); }}
          onBlur={async () => {
            setSaveErr(null);
            const { error } = await supabase.from("profile").update({ availability: availability.trim() || null }).eq("id", 1);
            if (error) setSaveErr(error.message); else { setAvailabilitySaved(true); patchSettingsProfile(qc, { availability: availability.trim() || null }); }
          }}
        />
        <p className="text-xs text-muted-foreground">Written once, in your own words. If Google Calendar access was granted when Gmail was connected, replies offer specific free hours inside these times — it sees only when you are busy, never what an event is. Otherwise this is offered as it stands. Left empty, replies say your schedule is flexible and ask them to name a time.{availabilitySaved ? " Saved." : ""}</p>
        {saveErr ? <ErrorLine error={saveErr} /> : null}
      </div>
    </Block>
  );
}

function EmailMeBlock({ initial }: { initial: Profile }) {
  const qc = useQueryClient();
  const [dailySummary, setDailySummary] = useState(initial.daily_summary ?? false);
  const [notify, setNotify] = useState((initial as Profile & { notify_moments?: boolean | null }).notify_moments !== false);
  const [followUp, setFollowUp] = useState(initial.follow_up ?? false);
  const [saveErr, setSaveErr] = useState<string | null>(null);
  return (
    <Block title="Email me" open>
      <div className="space-y-1">
        <label className="flex min-h-11 items-center gap-2 text-xs">
          <input type="checkbox" checked={dailySummary} onChange={async (e) => {
            const v = e.target.checked;
            setDailySummary(v); setSaveErr(null);
            const { error } = await supabase.from("profile").update({ daily_summary: v }).eq("id", 1);
            if (error) { setDailySummary(!v); setSaveErr(error.message); } else patchSettingsProfile(qc, { daily_summary: v });
          }} />
          Email me a summary of each day
        </label>
        <p className="text-xs text-muted-foreground">Off: nothing is sent. On: one email each morning to your own Gmail — what was applied to in the last 24 hours, which replies are worth reading, what is stuck and why, and how much is waiting.</p>
      </div>
      <div className="space-y-1">
        <label className="flex min-h-11 items-center gap-2 text-xs">
          <input type="checkbox" checked={notify} onChange={async (e) => {
            const v = e.target.checked;
            setNotify(v); setSaveErr(null);
            // eslint-disable-next-line @typescript-eslint/no-explicit-any
            const { error } = await (supabase.from("profile") as any).update({ notify_moments: v }).eq("id", 1);
            if (error) { setNotify(!v); setSaveErr(error.message); } else { patchSettingsProfile(qc, { notify_moments: v }); void qc.invalidateQueries({ queryKey: ["notices"] }); }
          }} />
          Email me when an interview is booked, an assessment arrives, or an offer comes
        </label>
        <p className="text-xs text-muted-foreground">On: one email to your own Gmail for each. An interview comes with its time, how to join, a calendar file, and what the posting asks for beside your resume; a link to pick a time, an assessment and an offer are passed on as they are. Also one if the system itself stops working. Off: interviews are still marked on your calendar of windows, quietly.</p>
      </div>
      <div className="space-y-1">
        <label className="flex min-h-11 items-center gap-2 text-xs">
          <input type="checkbox" checked={followUp} onChange={async (e) => {
            const v = e.target.checked;
            setFollowUp(v); setSaveErr(null);
            const { error } = await supabase.from("profile").update({ follow_up: v }).eq("id", 1);
            if (error) { setFollowUp(!v); setSaveErr(error.message); } else patchSettingsProfile(qc, { follow_up: v });
          }} />
          Email the employer after each application, with my resume attached
        </label>
        <p className="text-xs text-muted-foreground">Off: nothing is sent. On: after an application goes in, a short note written for that role is sent from your gmail to the contact address the employer publishes on its own site. One per employer a month, at most 25 a day, and none where no address is published.</p>
      </div>
      {saveErr ? <ErrorLine error={saveErr} /> : null}
    </Block>
  );
}

function EmailBlock({ initial, open }: { initial: Profile; open: boolean }) {
  const qc = useQueryClient();
  const [autoReply, setAutoReply] = useState(initial.auto_reply ?? false);
  const [saveErr, setSaveErr] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const sync = useQuery({
    queryKey: ["email-sync"],
    refetchInterval: 60_000,
    queryFn: async () => {
      const { data, error } = await supabase.from("email_sync").select("*").eq("id", 1).maybeSingle();
      if (error) throw error;
      return data;
    },
  });
  const last = sync.data?.last_run_at;
  // The mailbox is read once an hour.
  const fresh = !!last && Date.now() - new Date(last).getTime() < 100 * 60_000;

  return (
    <Block title="Email" open={open}>
      <div className="space-y-1" id="email-switches">
        <label className="flex items-center gap-2 text-xs">
          <input type="checkbox" checked={autoReply} onChange={async (e) => {
            const v = e.target.checked;
            setAutoReply(v); setSaveErr(null);
            const { error } = await supabase.from("profile").update({ auto_reply: v }).eq("id", 1);
            if (error) { setAutoReply(!v); setSaveErr(error.message); } else patchSettingsProfile(qc, { auto_reply: v });
          }} />
          Send replies to interview requests without showing me first
        </label>
        <p className="text-xs text-muted-foreground">Off: drafts wait here. On: a reply to a scheduling request goes out within about half an hour. Offers and assessments always wait, whatever this is set to.</p>
        {saveErr ? <ErrorLine error={saveErr} /> : null}
      </div>

      <div className="space-y-1 border border-border p-2 text-xs">
        <div className="text-muted-foreground">Gmail bridge</div>
        {sync.isLoading ? <Cursor /> : sync.error ? <ErrorLine error={sync.error} onRetry={() => sync.refetch()} /> : (
          <>
            <div className={fresh ? "text-success" : "text-destructive"}>
              {fresh ? "●" : "○"} last sync: {last ? `${relTime(last)} ago` : "never"}
            </div>
            {sync.data?.last_status ? <div>Status: {sync.data.last_status}</div> : null}
            {sync.data?.last_error ? <div className="text-destructive">Error: {sync.data.last_error}</div> : null}
            {!fresh ? <div className="text-muted-foreground">A bridge that has stopped looks exactly like an empty inbox. If this is red, check Executions in Apps Script.</div> : null}
          </>
        )}
      </div>

      <pre className="whitespace-pre-wrap border border-border p-2 text-xs">{BRIDGE_SETUP}</pre>
      <div className="flex items-center gap-2">
        <Btn onClick={async () => { await navigator.clipboard.writeText(bridgeCode); setCopied(true); setTimeout(() => setCopied(false), 2000); }}>
          {copied ? "copied" : "copy"}
        </Btn>
        <span className="text-xs text-muted-foreground">Gmail-bridge/Code.gs · uses the existing ENGINE_API_KEY</span>
      </div>
      <pre className="max-h-80 overflow-auto border border-border p-2 text-[11px] leading-4">{bridgeCode}</pre>
    </Block>
  );
}
