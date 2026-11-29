import { createServerFn } from "@tanstack/react-start";

import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import type { NoticeSettings } from "@/lib/urgent.server";

// ============================================================================
// notices.functions.ts: the signed-in person's immediate notices (urgent.ts):
// an interview request, a link to pick an interview time, a message with a
// deadline.
//
//   getNotices()                    what is open now, the person's settings,
//                                   what a notice does and never does, and
//                                   whether notices are being sent yet
//   setNoticePrefs({...})           immediate (email at once), reminders
//                                   (0, 1 or 2), quiet_from / quiet_to
//                                   (minutes from midnight; null for none),
//                                   assessment_reminders
//   setNoticeHandled({ id, how })   "done" (the person dealt with it) or
//                                   "dismiss" (set aside): no more reminders
//
// Read and written with the person's own session only (own_rows). Nothing
// here is ever sent to an employer.
// ============================================================================

export const getNotices = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }): Promise<NoticeSettings> => {
    const { readNotices } = await import("@/lib/urgent.server");
    return readNotices(context.supabase);
  });

type Prefs = { immediate?: boolean; reminders?: number; quiet_from?: number | null; quiet_to?: number | null; assessment_reminders?: boolean };

export const setNoticePrefs = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: Prefs) => {
    const out: Prefs = {};
    if (typeof d?.immediate === "boolean") out.immediate = d.immediate;
    if (typeof d?.assessment_reminders === "boolean") out.assessment_reminders = d.assessment_reminders;
    if (typeof d?.reminders === "number" && Number.isFinite(d.reminders)) out.reminders = Math.round(d.reminders);
    for (const k of ["quiet_from", "quiet_to"] as const) {
      if (d?.[k] === null) out[k] = null;
      else if (typeof d?.[k] === "number" && Number.isFinite(d[k])) out[k] = Math.round(d[k] as number);
    }
    return out;
  })
  .handler(async ({ context, data }): Promise<{ ok: boolean; error?: string }> => {
    const { saveNoticePrefs } = await import("@/lib/urgent.server");
    return saveNoticePrefs(context.supabase, data);
  });

export const setNoticeHandled = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { id: string; how: "done" | "dismiss" }) => ({
    id: String(d?.id ?? "").slice(0, 64),
    how: d?.how === "dismiss" ? ("dismiss" as const) : d?.how === "done" ? ("done" as const) : null,
  }))
  .handler(async ({ context, data }): Promise<{ ok: boolean; said: string }> => {
    if (!/^[0-9a-f-]{36}$/i.test(data.id) || !data.how) return { ok: false, said: "Not one of your notices." };
    const { markNotice } = await import("@/lib/urgent.server");
    return markNotice(context.supabase, data.id, data.how);
  });
