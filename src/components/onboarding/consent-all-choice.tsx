import { useId, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";

import { Checkbox } from "@/components/ui/checkbox";
import { Label } from "@/components/ui/label";
import { supabase } from "@/integrations/supabase/client";
import { consentAllOn, withConsentAll } from "@/lib/standing";

/**
 * "Consent to all options on my behalf" (owner, 5 Dec 2026), with "What is this?" below it. Kept as the member's
 * dated standing answer `consent_all` (consentall.mjs): ticked, ApplyNow gives every consent an application asks for,
 * except anything that costs money; unticked, only what applying itself needs, and the rest waits for them.
 * Shown on onboarding's review step beside the authorization to apply, and in Settings.
 */
export function ConsentAllChoice({ className = "", defaultOpen = false }: { className?: string; defaultOpen?: boolean }) {
  const id = useId();
  const qc = useQueryClient();
  const [open, setOpen] = useState(defaultOpen);
  const [err, setErr] = useState<string | null>(null);
  const q = useQuery({
    queryKey: ["consent-all"],
    queryFn: async () => {
      const { data, error } = await supabase.from("profile").select("standing_answers").eq("id", 1).maybeSingle();
      if (error) throw error;
      return consentAllOn((data ?? {}) as Record<string, unknown>);
    },
    staleTime: 60_000,
  });
  const set = async (on: boolean) => {
    setErr(null);
    qc.setQueryData(["consent-all"], on);
    try {
      // Read, merge, write: the other standing answers are kept as they are.
      const { data, error } = await supabase.from("profile").select("standing_answers").eq("id", 1).maybeSingle();
      if (error) throw error;
      const standing = withConsentAll(data?.standing_answers, on);
      const { error: e2 } = await supabase.from("profile").update({ standing_answers: standing as never }).eq("id", 1);
      if (e2) throw e2;
      void qc.invalidateQueries({ queryKey: ["standing-answers"] });
    } catch {
      qc.setQueryData(["consent-all"], !on);
      setErr("That could not be saved; try again.");
    }
  };
  return (
    <div className={className}>
      <div className="flex items-start gap-3">
        <Checkbox id={id} className="mt-1 size-5" checked={q.data === true} disabled={q.isPending} onCheckedChange={(v) => void set(v === true)} />
        <div className="space-y-1">
          <Label htmlFor={id} className="text-sm font-medium leading-relaxed">
            Consent to all options on my behalf
          </Label>
          <button type="button" className="block text-xs text-primary underline underline-offset-2" aria-expanded={open} onClick={() => setOpen((o) => !o)}>
            What is this?
          </button>
          {open ? (
            <div className="space-y-1.5 text-xs text-muted-foreground">
              <p>
                Applications ask for your consent in many ways: consent to apply, to be contacted by phone, text or
                email, to how your data is used and shared, to background checks and drug tests, to AI screening and
                interview recording, and to agreements an employer requires before you can apply (such as arbitration,
                a non-compete or an electronic signature).
              </p>
              <p>
                When this is checked, ApplyNow gives that consent for you on every application, so none of them stops
                to wait for you. It also lets ApplyNow complete the questionnaires, written exercises and work samples
                employers send, unless the employer says AI or anyone else may not be used. Tests of your own ability
                (aptitude, skills, coding, personality, video interviews) are always yours to take. It never agrees to anything that costs you money or asks for bank or card details, and
                never signs you up for marketing emails. You can turn this off any time in Profile; any single consent
                you have said No to stays No.
              </p>
            </div>
          ) : null}
          {err ? <p role="alert" className="text-xs text-warning">{err}</p> : null}
        </div>
      </div>
    </div>
  );
}
