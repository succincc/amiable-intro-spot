import { createServerFn } from "@tanstack/react-start";

import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import type { AuditDb, AuditResult } from "@/lib/pastaudit.server";

// ============================================================================
// pastaudit.functions.ts: the signed-in person's private "Review past
// applications" list (pastaudit.ts): their sent applications that may have
// rested on a default fact they never confirmed or an answer they never
// gave, and marking one looked at. Their own session only; nothing here
// resends or changes an application.
// ============================================================================

/** Rebuild and read the person's own audit. `ready` is false until migration 20261129172000 is in place. */
export const listPastApplications = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }): Promise<AuditResult> => {
    const { loadAudit } = await import("@/lib/pastaudit.server");
    return loadAudit(context.supabase as unknown as AuditDb);
  });

/** Mark one past application looked at, or not. */
export const markPastApplicationReviewed = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { jobId: string; reviewed?: boolean }) => ({
    jobId: String(d?.jobId ?? "").slice(0, 64),
    reviewed: d?.reviewed !== false,
  }))
  .handler(async ({ context, data }) => {
    if (!/^[0-9a-f-]{36}$/i.test(data.jobId))
      return { ok: false as const, message: "Not one of your applications." };
    const { markReviewed } = await import("@/lib/pastaudit.server");
    return markReviewed(context.supabase as unknown as AuditDb, data.jobId, data.reviewed);
  });
