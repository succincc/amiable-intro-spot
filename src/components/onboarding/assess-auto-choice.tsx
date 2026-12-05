import { useId, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";

import { Checkbox } from "@/components/ui/checkbox";
import { Label } from "@/components/ui/label";
import { supabase } from "@/integrations/supabase/client";
import { assessAutoOn, withAssessAuto } from "@/lib/standing";

/**
 * "Complete assessments for me" (owner, 5 Dec 2026: "on by default, but part of the consent screen"), beside Consent
 * to all on onboarding's review step and in Profile. Ticked unless the member unticks it; kept as their dated standing
 * answer assess_auto (consentall.mjs assessAutoOn).
 */
export function AssessAutoChoice({ className = "", defaultOpen = false }: { className?: string; defaultOpen?: boolean }) {
  const id = useId();
  const qc = useQueryClient();
  const [open, setOpen] = useState(defaultOpen);
  const [err, setErr] = useState<string | null>(null);
  const q = useQuery({
    queryKey: ["assess-auto"],
    queryFn: async () => {
      const { data, error } = await supabase.from("profile").select("standing_answers").eq("id", 1).maybeSingle();
      if (error) throw error;
      return assessAutoOn((data ?? {}) as Record<string, unknown>);
    },
    staleTime: 60_000,
  });
  const on = q.data !== false; // on by default, also while it loads
  const set = async (v: boolean) => {
    setErr(null);
    qc.setQueryData(["assess-auto"], v);
    try {
      // Read, merge, write: the member's other standing answers are kept as they are.
      const { data, error } = await supabase.from("profile").select("standing_answers").eq("id", 1).maybeSingle();
      if (error) throw error;
      const { error: e2 } = await supabase.from("profile").update({ standing_answers: withAssessAuto(data?.standing_answers, v) as never }).eq("id", 1);
      if (e2) throw e2;
    } catch {
      qc.setQueryData(["assess-auto"], !v);
      setErr("That could not be saved; try again.");
    }
  };
  return (
    <div className={className}>
      <div className="flex items-start gap-3">
        <Checkbox id={id} className="mt-1 size-5" checked={on} onCheckedChange={(v) => void set(v === true)} />
        <div className="space-y-1">
          <Label htmlFor={id} className="text-sm font-medium leading-relaxed">
            Complete assessments for me
          </Label>
          <button type="button" className="block text-xs text-primary underline underline-offset-2" aria-expanded={open} onClick={() => setOpen((o) => !o)}>
            What is this?
          </button>
          {open ? (
            <div className="space-y-1.5 text-xs text-muted-foreground">
              <p>
                After you apply, employers often send an assessment. With this on, ApplyNow completes it for you as
                soon as it arrives: questionnaires, written questions and work samples, and personality questionnaires,
                which it answers the way you describe yourself in Your work style.
              </p>
              <p>
                If an assessment says AI or anyone else may not be used, or it tests your own ability (aptitude, skills,
                coding) or is a video interview, ApplyNow pauses and emails you the link, the deadline and how to
                prepare. Nothing is ever made up about you.
              </p>
            </div>
          ) : null}
          {err ? <p role="alert" className="text-xs text-warning">{err}</p> : null}
        </div>
      </div>
    </div>
  );
}
