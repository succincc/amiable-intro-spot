import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";

import { Btn, ErrorLine, inputCls } from "@/components/mission-control/async-state";
import { ExperienceBlock } from "@/components/mission-control/experience-block";
import { Field } from "@/components/mission-control/settings-primitives";
import { supabase } from "@/integrations/supabase/client";
import { composeResume, type BuildRole } from "@/lib/resumebuild";

/**
 * "I don't have a resume — build one for me" (owner, 5 Dec 2026). The person adds each job they have had (part-time,
 * seasonal, babysitting and volunteering all count), expands each with "Expand this job", adds their school and
 * anything they are good at, and a resume is written from that (resumebuild.ts). The text goes into the resume box
 * for them to read and change; it is theirs from then on, as an uploaded one would be.
 */
export function ResumeBuilder({ onBuilt }: { onBuilt: (text: string) => Promise<void> }) {
  const qc = useQueryClient();
  const [school, setSchool] = useState("");
  const [skills, setSkills] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  const build = async () => {
    setBusy(true); setErr(null);
    try {
      const db = supabase as any;
      const [{ data: profile, error: pe }, { data: roles, error: re }] = await Promise.all([
        db.from("profile").select("full_name,email,phone,city,state,linkedin_url").eq("id", 1).maybeSingle(),
        db.from("experience").select("company,title,location,start_date,end_date,details").order("created_at", { ascending: false }),
      ]);
      if (pe || re) throw pe ?? re;
      const text = composeResume({ profile: profile ?? {}, roles: (roles ?? []) as BuildRole[], school, skills });
      if (!text || text.length < 200) {
        setErr("Add at least one job (or your school) above, and tap Expand this job on it, then build again.");
        return;
      }
      await onBuilt(text);
      void qc.invalidateQueries({ queryKey: ["experience"] });
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Could not build the resume right now; try again.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-3 rounded-xl border border-primary/30 bg-primary/5 p-3 text-xs">
      <div className="text-sm font-medium">Let&apos;s build your resume together</div>
      <ol className="list-decimal space-y-1 pl-5 text-muted-foreground">
        <li>Add every job you have had below — part-time, seasonal, babysitting and volunteering all count.</li>
        <li>On each one, tap <span className="font-medium text-foreground">Expand this job</span>: a few words become a full description. Untick anything you didn&apos;t do.</li>
        <li>Add your school, then tap <span className="font-medium text-foreground">Build my resume</span>.</li>
      </ol>
      <ExperienceBlock open />
      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
        <Field label="School (optional)" note="For example: Freehold High School, Class of 2025">
          <input className={inputCls} value={school} onChange={(e) => setSchool(e.target.value)} />
        </Field>
        <Field label="Anything else you're good at (optional)" note="For example: Spanish, Microsoft Word, driver's license">
          <input className={inputCls} value={skills} onChange={(e) => setSkills(e.target.value)} />
        </Field>
      </div>
      {err ? <ErrorLine error={err} /> : null}
      <Btn variant="primary" className="px-4 py-2" onClick={() => void build()}>{busy ? "Building…" : "Build my resume"}</Btn>
    </div>
  );
}
