import { createServerFn } from "@tanstack/react-start";

import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { buildErrorLog, ERROR_WINDOW_HOURS, type ErrorLog, type StopRow } from "@/lib/errorlog";

/**
 * The owner's error log (errorlog.ts): every application that stopped in the last 76 hours, across members, grouped.
 * For the owner only (is_app_owner); read with the service client, columns that say what stopped and where, never a
 * member's name or anything they typed. Bounded: the newest 5,000 stops in the window.
 */
export const errorLogReport = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }): Promise<{ ok: true; log: ErrorLog } | { ok: false; message: string }> => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const sb = context.supabase as any;
    const { data: owner, error } = await sb.rpc("is_app_owner");
    if (error || owner !== true) return { ok: false, message: "Only the owner can see the error log." };
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const admin = supabaseAdmin as any;
    const now = new Date();
    const since = new Date(now.getTime() - ERROR_WINDOW_HOURS * 3_600_000).toISOString();
    const { data, error: readError } = await admin
      .from("jobs")
      .select("user_id, ats, status, help_reason, last_error, updated_at")
      .eq("status", "needs_help")
      .gte("updated_at", since)
      .order("updated_at", { ascending: false })
      .limit(5000);
    if (readError) return { ok: false, message: `Could not read the stops: ${String(readError.message ?? readError).slice(0, 120)}` };
    return { ok: true, log: buildErrorLog((data ?? []) as StopRow[], now) };
  });
