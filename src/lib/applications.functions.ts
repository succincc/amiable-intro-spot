import { createServerFn } from "@tanstack/react-start";

import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { isAppStage, type AppStage } from "@/lib/appstatus";
import type { ApplicationsPage } from "@/lib/applications.server";
import { bindUser } from "@/lib/sessionowner";

// ============================================================================
// applications.functions.ts: the Applications page (GENESIS polish).
//
//   listApplications({ stage?: "all" | AppStage, offset?, limit? })
//       the member's own applications (the same definition Home counts),
//       newest first, paged on the database, with exact per-stage counts.
// ============================================================================

export const listApplications = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { stage?: string; offset?: number; limit?: number } | undefined) => ({
    stage: (isAppStage(d?.stage) ? d?.stage : "all") as AppStage | "all",
    offset: Math.max(0, Math.min(Number(d?.offset) || 0, 100_000)),
    limit: Math.max(1, Math.min(Number(d?.limit) || 50, 100)),
  }))
  .handler(async ({ context, data }): Promise<ApplicationsPage> => {
    const { readApplications } = await import("@/lib/applications.server");
    return readApplications(bindUser(context.supabase, context.userId) as never, data);
  });
