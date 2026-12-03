import { createServerFn } from "@tanstack/react-start";

import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

// ============================================================================
// support.functions.ts: Beta "Report a Problem" (GENESIS, GEN-PANEL;
// migration 20261213140000_support_reports, support.ts).
//
//   submitReport({ page, appVersion, description, screenshotPath?, diag? })
//       any signed-in member: one report, stored as their own row (RLS,
//       app_uid), cleaned first (support.ts). The screenshot, where there is
//       one, was uploaded by the browser to the private "support" bucket under
//       the member's own folder (<their id>/<uuid>.png|jpg|webp, storage RLS).
//       At most REPORTS_PER_HOUR an hour. The owner is told by e-mail through
//       the existing path (gmail.server.ts sendToSelf, the owner's own
//       connected mailbox), with where it came from and never what it says.
//   listMyReports()   the member's own reports (status included)
//   listReports({ status?, limit? })   owner only: every report, newest first,
//       with a ten-minute link to each screenshot
//   setReportStatus({ id, status })    owner only: open | seen | closed
// ============================================================================

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Sb = any;
const missing = (e: { code?: string; message?: string } | null) =>
  !!e && (/^(42703|42P01|PGRST204|PGRST205)$/.test(String(e.code ?? "")) || /does not exist|schema cache|could not find/i.test(String(e.message ?? "")));
const NOT_OPEN = { ok: false as const, message: "Problem reports are not open yet." };

async function isOwner(sb: Sb): Promise<boolean> {
  const { data, error } = await sb.rpc("is_app_owner");
  return !error && data === true;
}

export const submitReport = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: import("@/lib/support").ReportInput) => d ?? {})
  .handler(async ({ context, data }) => {
    const sb = context.supabase as Sb;
    const { reportRow, ownerNotice, REPORTS_PER_HOUR } = await import("@/lib/support");
    const email = typeof (context.claims as { email?: unknown })?.email === "string" ? String((context.claims as { email: string }).email) : null;
    const v = reportRow(data, { userId: String(context.userId), email });
    if (!v.ok) return v;
    const hour = new Date(Date.now() - 3_600_000).toISOString();
    const recent = await sb.from("support_reports").select("id", { count: "exact", head: true }).eq("user_id", context.userId).gte("created_at", hour);
    if (recent.error) return missing(recent.error) ? NOT_OPEN : { ok: false as const, message: "The report could not be sent; try again in a minute." };
    if ((recent.count ?? 0) >= REPORTS_PER_HOUR) return { ok: false as const, message: "Thank you: several reports have arrived from you this hour. Please send this one a little later." };
    const { data: row, error } = await sb.from("support_reports").insert(v.row).select("id, page, app_version, screenshot_path").single();
    if (error) return missing(error) ? NOT_OPEN : { ok: false as const, message: "The report could not be sent; try again in a minute." };
    // The owner's notice: best effort, never in the way of the report.
    let notified = false;
    try {
      const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
      const { keeperId } = await import("@/lib/catalogueread.server");
      const owner = await keeperId(supabaseAdmin);
      if (owner) {
        const { forUser } = await import("@/lib/scope.server");
        const { sendToSelf } = await import("@/lib/gmail.server");
        const n = ownerNotice(row);
        notified = (await sendToSelf(forUser(supabaseAdmin, owner), n.subject, n.body)).ok;
      }
    } catch {
      notified = false;
    }
    return { ok: true as const, id: String(row.id), notified };
  });

export const listMyReports = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const sb = context.supabase as Sb;
    const { data, error } = await sb
      .from("support_reports")
      .select("id, created_at, page, description, status, screenshot_path")
      .eq("user_id", context.userId)
      .order("created_at", { ascending: false })
      .limit(50);
    if (error) return missing(error) ? { ok: true as const, reports: [] } : { ok: false as const, message: error.message };
    return { ok: true as const, reports: (data ?? []) as Array<{ id: string; created_at: string; page: string | null; description: string; status: string; screenshot_path: string | null }> };
  });

export const listReports = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { status?: string; limit?: number } | undefined) => ({
    status: ["open", "seen", "closed"].includes(String(d?.status)) ? String(d?.status) : null,
    limit: Math.min(200, Math.max(1, Number(d?.limit) || 50)),
  }))
  .handler(async ({ context, data }) => {
    const sb = context.supabase as Sb;
    if (!(await isOwner(sb))) return { ok: false as const, message: "For the owner only." };
    let q = sb.from("support_reports").select("id, user_id, created_at, page, app_version, description, screenshot_path, diag, status").order("created_at", { ascending: false }).limit(data.limit);
    if (data.status) q = q.eq("status", data.status);
    const { data: rows, error } = await q;
    if (error) return missing(error) ? { ok: true as const, reports: [] } : { ok: false as const, message: error.message };
    // A short-lived link to each screenshot, read as the owner (storage RLS: the owner reads the support bucket).
    const reports = await Promise.all(
      ((rows ?? []) as Array<Record<string, unknown>>).map(async (r) => {
        let screenshotUrl: string | null = null;
        if (typeof r["screenshot_path"] === "string") {
          const s = await sb.storage.from("support").createSignedUrl(r["screenshot_path"], 600).catch(() => null);
          screenshotUrl = s?.data?.signedUrl ?? null;
        }
        return { ...r, screenshotUrl };
      }),
    );
    return { ok: true as const, reports };
  });

export const setReportStatus = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { id: string; status: string }) => ({ id: String(d?.id ?? "").slice(0, 64), status: String(d?.status ?? "") }))
  .handler(async ({ context, data }) => {
    const sb = context.supabase as Sb;
    if (!(await isOwner(sb))) return { ok: false as const, message: "For the owner only." };
    if (!/^[0-9a-f-]{36}$/i.test(data.id) || !["open", "seen", "closed"].includes(data.status)) return { ok: false as const, message: "Not a report or a status." };
    const { error } = await sb.from("support_reports").update({ status: data.status }).eq("id", data.id);
    return error ? { ok: false as const, message: error.message } : { ok: true as const };
  });
