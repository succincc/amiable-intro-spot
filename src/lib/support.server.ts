// ============================================================================
// support.server.ts: the owner's notice of a new problem report (GENESIS,
// GEN-PANEL). Not the signed-in member's data: the server's client is used to
// find the owner (app_owner) and to send through the owner's OWN connected
// mailbox (gmail.server.ts sendToSelf, scoped to the owner with forUser, as the
// cron passes do). The notice names where the report came from, never what it
// says (support.ts ownerNotice). Best effort: false where there is no mail
// path (the owner's Gmail not connected) or anything fails.
// ============================================================================
import { ownerNotice } from "@/lib/support";

export async function notifyOwner(r: { id: string; page: string | null; app_version: string | null; screenshot_path: string | null }): Promise<boolean> {
  try {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { keeperId } = await import("@/lib/catalogueread.server");
    const owner = await keeperId(supabaseAdmin);
    if (!owner) return false;
    const { forUser } = await import("@/lib/scope.server");
    const { sendToSelf } = await import("@/lib/gmail.server");
    const n = ownerNotice(r);
    return (await sendToSelf(forUser(supabaseAdmin, owner), n.subject, n.body)).ok;
  } catch {
    return false;
  }
}
