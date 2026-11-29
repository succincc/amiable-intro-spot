import { createServerFn } from "@tanstack/react-start";

import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import type { SchedulingSettings } from "@/lib/schedprefs.server";

// ============================================================================
// scheduling.functions.ts: the signed-in person's scheduling preferences
// (schedprefs.ts) and the "book from scheduling links" sub-switch.
//
//   getScheduling()        the preferences (the defaults until any are
//                          saved), the zone they are read in, what they do
//                          and never do, and the sub-switch with what each
//                          scheduling system's links get
//   setScheduling({...})   save any of: earliest_min, latest_min, days,
//                          min_notice_hours, buffer_min, max_per_day,
//                          timezone, book_from_links
//
// Read and written with the person's own session only (own_rows). The
// preferences only narrow what their availability and calendar already
// allow. The sub-switch is off until they turn it on and does nothing unless
// "Arrange interview times" (setCommunication, kind scheduling) is on too.
// ============================================================================

export const getScheduling = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }): Promise<SchedulingSettings> => {
    const { readScheduling } = await import("@/lib/schedprefs.server");
    return readScheduling(context.supabase);
  });

type Input = {
  earliest_min?: number;
  latest_min?: number;
  days?: string[];
  min_notice_hours?: number;
  buffer_min?: number;
  max_per_day?: number;
  timezone?: string | null;
  book_from_links?: boolean;
};

export const setScheduling = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: Input) => {
    const out: Input = {};
    const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? Math.round(v) : undefined);
    for (const k of ["earliest_min", "latest_min", "min_notice_hours", "buffer_min", "max_per_day"] as const) {
      const v = num(d?.[k]);
      if (v !== undefined) out[k] = v;
    }
    if (Array.isArray(d?.days)) out.days = d.days.map((x) => String(x).toLowerCase().slice(0, 3)).slice(0, 7);
    if (d?.timezone === null || typeof d?.timezone === "string") out.timezone = d.timezone === null ? null : d.timezone.slice(0, 64);
    if (typeof d?.book_from_links === "boolean") out.book_from_links = d.book_from_links;
    return out;
  })
  .handler(async ({ context, data }): Promise<{ ok: boolean; error?: string }> => {
    const { saveScheduling } = await import("@/lib/schedprefs.server");
    const r = await saveScheduling(context.supabase, data);
    return r.ok ? { ok: true } : { ok: false, error: r.error ?? "The preferences could not be saved." };
  });
