import { useId, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";

import { GLASS } from "./look";

import { Switch } from "@/components/ui/switch";
import { supabase } from "@/integrations/supabase/client";

/**
 * "Reach out to employers for me", under Connect Gmail (owner, 5 Dec 2026). The same switch as Settings, Email me,
 * "Email the employer after each application" (profile.follow_up): on, a short note written for each role is sent
 * from the person's Gmail to the hiring contact the employer makes public, with the resume made for that posting.
 * Off until the person turns it on here or in Settings.
 */
export function OutreachChoice() {
  const id = useId();
  const qc = useQueryClient();
  const q = useQuery({
    queryKey: ["onboarding-follow-up"],
    queryFn: async () => {
      const { data, error } = await supabase.from("profile").select("follow_up").eq("id", 1).maybeSingle();
      if (error) throw error;
      return data?.follow_up === true;
    },
    staleTime: 60_000,
  });
  const [err, setErr] = useState<string | null>(null);
  const on = q.data === true;
  const set = async (v: boolean) => {
    setErr(null);
    qc.setQueryData(["onboarding-follow-up"], v);
    const { error } = await supabase.from("profile").update({ follow_up: v }).eq("id", 1);
    if (error) {
      qc.setQueryData(["onboarding-follow-up"], !v);
      setErr("That could not be saved; try again, or change it later in Settings.");
    }
  };
  return (
    <div className={`space-y-2 p-4 sm:p-5 ${GLASS}`}>
      <div className="flex items-start justify-between gap-4">
        <label htmlFor={id} className="space-y-1">
          <span className="block text-base font-semibold text-foreground">Reach out to employers for me</span>
          <span className="block text-sm text-muted-foreground">
            After every application, ApplyNow emails the employer&apos;s hiring contact from your Gmail: a short note
            written for that role, with the resume made for it attached. It puts you in front of a person, not just a
            portal, and gets more replies. One note per employer a month; replies come straight to your inbox.
          </span>
        </label>
        <Switch id={id} checked={on} disabled={q.isPending} onCheckedChange={(v) => void set(v)} className="mt-1 shrink-0" />
      </div>
      {err ? <p role="alert" className="text-sm text-warning">{err}</p> : null}
    </div>
  );
}
