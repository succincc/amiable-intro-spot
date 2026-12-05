import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Sparkles } from "lucide-react";

import { Btn, Cursor, Empty, ErrorLine, inputCls } from "@/components/mission-control/async-state";
import { Block, Field } from "@/components/mission-control/settings-primitives";
import { supabase } from "@/integrations/supabase/client";
import { expandJob } from "@/lib/expand.functions";
import { detailsWith, type Expansion } from "@/lib/rolelibrary";

/* ------------------------------ experience ------------------------------ */
export type Role = {
  id: string; company: string; title: string; location: string | null;
  start_date: string | null; end_date: string | null; details: string | null;
};
const BLANK_ROLE = { company: "", title: "", location: "", start_date: "", end_date: "", details: "" };
const words = (s: string | null | undefined) => String(s ?? "").trim().split(/\s+/).filter(Boolean).length;

// Genesis GEN-ROLES: exported for onboarding step 5 (work history) and the resume builder.
export function ExperienceBlock({ open = false }: { open?: boolean } = {}) {
  const qc = useQueryClient();
  const expand = useServerFn(expandJob);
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
  // "Expand this job" (rolelibrary.ts): suggestions the person keeps or unticks, never saved on their own.
  const [sugg, setSugg] = useState<Expansion | null>(null);
  const [kept, setKept] = useState<boolean[]>([]);
  const [newTitle, setNewTitle] = useState<string | null>(null);
  const [expanding, setExpanding] = useState(false);
  const refresh = () => void qc.invalidateQueries({ queryKey: ["experience"] });
  const set = (k: keyof typeof BLANK_ROLE, v: string) => setDraft((d) => ({ ...d, [k]: v }));

  const runExpand = async (role: typeof BLANK_ROLE) => {
    if (!role.company.trim() && !role.title.trim()) { setErr("Add the employer or the job title first."); return; }
    setExpanding(true); setErr(null);
    try {
      const s = await expand({ data: { title: role.title, company: role.company, location: role.location, details: role.details } });
      setSugg(s);
      setKept(s.duties.map(() => true));
      setNewTitle(s.suggestedTitle);
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Could not expand this job right now; try again.");
    } finally {
      setExpanding(false);
    }
  };

  const applySugg = () => {
    if (!sugg) return;
    const duties = sugg.duties.filter((_, i) => kept[i]);
    setDraft((d) => ({ ...d, title: newTitle || d.title, details: detailsWith(d.details, duties) }));
    setSugg(null);
  };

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
    setDraft(BLANK_ROLE); setSugg(null); refresh();
  };

  const edit = (r: Role) => ({ id: r.id, company: r.company, title: r.title, location: r.location ?? "", start_date: r.start_date ?? "", end_date: r.end_date ?? "", details: r.details ?? "" });

  return (
    <Block title={`experience (${q.data?.length ?? 0})`} open={open}>
      <p className="text-xs text-muted-foreground">Every job you have held, not only the ones on your resume — part-time, seasonal, babysitting and volunteering count. For each application the roles that suit that posting are chosen from here and written onto a one-page resume; the rest are left off. Company, title and dates go on the page exactly as you enter them.</p>
      {q.isLoading ? <Cursor /> : q.error ? <ErrorLine error={q.error} onRetry={() => q.refetch()} /> : (
        <div className="space-y-1">
          {(q.data ?? []).length === 0 ? <Empty>No roles yet. Until you add some, resumes are written from the resume above alone.</Empty> : null}
          {(q.data ?? []).map((r) => (
            <div key={r.id} className="flex items-start justify-between gap-2 border border-border p-2 text-xs">
              <div className="min-w-0">
                {/* What the resume did not give is left empty for the person to add, not guessed. */}
                <div className="truncate">{r.title || <span className="text-muted-foreground">title not read: Edit to add it</span>} · {r.company || <span className="text-muted-foreground">employer not read: Edit to add it</span>}</div>
                <div className="text-muted-foreground">{r.start_date || "?"} – {r.end_date || "present"}{r.location ? ` · ${r.location}` : ""}{r.details ? ` · ${words(r.details)} words of detail` : " · no detail yet"}</div>
              </div>
              <div className="flex shrink-0 gap-1">
                {words(r.details) < 25 ? (
                  <Btn onClick={() => { const d = edit(r); setDraft(d); void runExpand(d); }}>Expand</Btn>
                ) : null}
                <Btn onClick={() => { setDraft(edit(r)); setSugg(null); }}>Edit</Btn>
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
          <Field label="Job title" note="Whatever you called it is fine: Expand suggests the standard title"><input className={inputCls} value={draft.title} onChange={(e) => set("title", e.target.value)} /></Field>
          <Field label="Company"><input className={inputCls} value={draft.company} onChange={(e) => set("company", e.target.value)} /></Field>
          <Field label="Started" note="As it should read: Jul 2024"><input className={inputCls} value={draft.start_date} onChange={(e) => set("start_date", e.target.value)} /></Field>
          <Field label="Ended" note="Leave empty if you still work there"><input className={inputCls} value={draft.end_date} onChange={(e) => set("end_date", e.target.value)} /></Field>
          <Field label="Location"><input className={inputCls} value={draft.location} onChange={(e) => set("location", e.target.value)} /></Field>
        </div>
        <Field label="What you did there" note="A few words is enough: tap Expand this job and we will write it up the way employers expect. More detail (numbers, tools, team size) always helps.">
          <textarea className={`${inputCls} min-h-28`} value={draft.details} onChange={(e) => set("details", e.target.value)} />
        </Field>
        <div>
          <Btn onClick={() => void runExpand(draft)}>
            <span className="inline-flex items-center gap-1"><Sparkles className="size-3.5" aria-hidden />{expanding ? "Expanding…" : "Expand this job"}</span>
          </Btn>
          <span className="ml-2 text-xs text-muted-foreground">Turns a few words into a full job description an employer can read.</span>
        </div>
        {sugg ? (
          <div className="space-y-2 rounded-lg border border-primary/30 bg-primary/5 p-3 text-xs" role="region" aria-label="Suggestions for this job">
            <div className="font-medium">What this job usually involves ({sugg.familyLabel})</div>
            {sugg.about ? <div className="text-muted-foreground">What we found about the employer: {sugg.about}</div> : null}
            {sugg.titleOptions.length ? (
              <div className="space-y-1">
                <div>Job title employers will recognize:</div>
                <div className="flex flex-wrap gap-1">
                  {[...(draft.title.trim() ? [draft.title.trim()] : []), ...sugg.titleOptions.filter((t) => t.toLowerCase() !== draft.title.trim().toLowerCase())].map((t) => {
                    const on = (newTitle || draft.title.trim()) === t;
                    return (
                      <button key={t} type="button" onClick={() => setNewTitle(t === draft.title.trim() ? null : t)}
                        className={`min-h-9 rounded-full border px-3 ${on ? "border-primary bg-primary/15" : "border-border"}`} aria-pressed={on}>
                        {t}{t === draft.title.trim() ? " (yours)" : ""}
                      </button>
                    );
                  })}
                </div>
              </div>
            ) : null}
            <div>Keep what you did, and untick anything that isn't true for you:</div>
            <div className="space-y-1.5">
              {sugg.duties.map((d, i) => (
                <label key={i} className="flex items-start gap-2">
                  <input type="checkbox" className="mt-0.5" checked={!!kept[i]} onChange={(e) => setKept((k) => k.map((x, j) => (j === i ? e.target.checked : x)))} />
                  <span>{d}</span>
                </label>
              ))}
            </div>
            <div className="text-muted-foreground">Skills this job shows: {sugg.skills.join(", ")}</div>
            <div className="flex gap-2">
              <Btn onClick={applySugg}>Use these</Btn>
              <Btn onClick={() => setSugg(null)}>Dismiss</Btn>
            </div>
            <div className="text-muted-foreground">Nothing is saved until you press {draft.id ? "save changes" : "add role"}; you can edit any line first.</div>
          </div>
        ) : null}
        {err ? <ErrorLine error={err} /> : null}
        <div className="flex gap-2">
          <Btn onClick={save}>{busy ? "saving…" : draft.id ? "save changes" : "add role"}</Btn>
          {draft.id ? <Btn onClick={() => { setDraft(BLANK_ROLE); setErr(null); setSugg(null); }}>Cancel</Btn> : null}
        </div>
      </div>
    </Block>
  );
}
