import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";

import { supabase } from "@/integrations/supabase/client";
import { ratingsWithDefault, TRAITS, WORK_STYLE_MIN, withWorkStyle, type Rating } from "@/lib/workstyle";

/**
 * "Your work style" (owner, 5 Dec 2026): about 40 quick "Me / Not Me" taps, so ApplyNow can complete personality
 * questionnaires (Traitify and the like) the way the member describes themselves. Optional; saved as they tap, as
 * their dated standing answer work_style (src/lib/workstyle.ts, workstyle.mjs). Shown on onboarding's review step and
 * in Profile, Standing answers.
 */
export function WorkStyleChoice({ className = "" }: { className?: string }) {
  const qc = useQueryClient();
  const [err, setErr] = useState<string | null>(null);
  const q = useQuery({
    queryKey: ["work-style"],
    queryFn: async () => {
      const { data, error } = await supabase.from("profile").select("standing_answers").eq("id", 1).maybeSingle();
      if (error) throw error;
      // The owner's default (6 Dec 2026): the traits employers read well are chosen as "Me" until the member taps otherwise.
      return ratingsWithDefault((data ?? {}) as Record<string, unknown>);
    },
    staleTime: 60_000,
  });
  const ratings = q.data ?? {};
  const done = Object.keys(ratings).length;
  const rate = async (key: string, r: Rating) => {
    setErr(null);
    const next = { ...ratings, [key]: r };
    qc.setQueryData(["work-style"], next);
    try {
      // Read, merge, write: the member's other standing answers are kept as they are.
      const { data, error } = await supabase.from("profile").select("standing_answers").eq("id", 1).maybeSingle();
      if (error) throw error;
      const merged = { ...ratingsWithDefault((data ?? {}) as Record<string, unknown>), [key]: r };
      const { error: e2 } = await supabase.from("profile").update({ standing_answers: withWorkStyle(data?.standing_answers, merged) as never }).eq("id", 1);
      if (e2) throw e2;
    } catch {
      qc.setQueryData(["work-style"], ratings);
      setErr("That could not be saved; try again.");
    }
  };
  return (
    <div className={className}>
      <div className="space-y-1">
        <h3 className="text-base font-semibold text-foreground">Your work style</h3>
        <p className="text-sm text-muted-foreground">
          Some employers send a personality questionnaire after you apply. Tap Me or Not Me for each, and ApplyNow
          answers those for you the way you describe yourself. It takes about two minutes.
        </p>
        <p className="text-xs text-muted-foreground" aria-live="polite">
          {done} of {TRAITS.length} answered{done >= WORK_STYLE_MIN ? ": enough for ApplyNow to answer for you" : `; ${WORK_STYLE_MIN - done} more and ApplyNow can answer for you`}
        </p>
      </div>
      <ul className="mt-3 grid gap-2 sm:grid-cols-2">
        {TRAITS.map(([key, word]) => {
          const r = ratings[key];
          return (
            <li key={key} className="flex items-center justify-between gap-2 rounded-xl border border-foreground/10 px-3 py-2">
              <span className="text-sm text-foreground">{word}</span>
              <span className="flex shrink-0 gap-1" role="group" aria-label={word}>
                <button type="button" aria-pressed={r === "me"} onClick={() => void rate(key, "me")} className={`min-h-9 rounded-lg px-3 text-xs font-medium transition-colors ${r === "me" ? "bg-primary text-primary-foreground" : "bg-card/60 text-foreground hover:bg-card"}`}>
                  Me
                </button>
                <button type="button" aria-pressed={r === "not_me"} onClick={() => void rate(key, "not_me")} className={`min-h-9 rounded-lg px-3 text-xs font-medium transition-colors ${r === "not_me" ? "bg-foreground/80 text-background" : "bg-card/60 text-foreground hover:bg-card"}`}>
                  Not me
                </button>
              </span>
            </li>
          );
        })}
      </ul>
      {err ? <p role="alert" className="mt-2 text-xs text-warning">{err}</p> : null}
    </div>
  );
}
