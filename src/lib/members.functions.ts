import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { isPersonId, removalRefusal, removeLeftovers } from "./memberremoval";

// Only the app owner removes a person, and never themselves. The login is
// deleted with the service key (which never leaves this server function);
// every row whose user_id references it goes with it, and the few tables whose
// user_id does not are emptied of that person here (memberremoval.ts).
export const removeMember = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { user_id: string }) => d)
  .handler(async ({ context, data }) => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const sb = context.supabase as any;
    const { data: owner, error } = await sb.rpc("is_app_owner");
    if (error || owner !== true)
      return { ok: false as const, message: "Only the owner can do this." };
    const id = String(data?.user_id ?? "");
    const early = removalRefusal(context.userId, id, false, true);
    if (early) return { ok: false as const, message: early };
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const admin = supabaseAdmin as any;
    // Only someone on the list of requests, and never an owner: never a login that is not there.
    const { data: row } = await admin
      .from("members")
      .select("user_id")
      .eq("user_id", id)
      .maybeSingle();
    const { data: isOwner, error: ownerUnread } = await admin
      .from("app_owner")
      .select("user_id")
      .eq("user_id", id)
      .maybeSingle();
    if (ownerUnread)
      return {
        ok: false as const,
        message: "Could not check who the owner is; nothing was removed.",
      };
    const refused = removalRefusal(context.userId, id, !!isOwner, !!row);
    if (refused) return { ok: false as const, message: refused };
    // Rows with no reference to the login and the person's files first, then the
    // login (memberpurge.server.ts): if anything fails the login stays, so the
    // owner can try again.
    const { purgePerson } = await import("@/lib/memberpurge.server");
    const done = await purgePerson(admin, id, (who) => supabaseAdmin.auth.admin.deleteUser(who));
    if (!done.ok)
      return { ok: false as const, message: `Not removed yet: ${done.problems.join("; ")}` };
    // Once more after the login: a trigger may write the event log while the cascade runs.
    const failed = await removeLeftovers(admin, id);
    if (failed.length)
      return {
        ok: false as const,
        message: `The login is removed; some of the person's records could not be: ${failed.join(", ")}. Nobody signed in can read them; remove the person again to finish.`,
      };
    return { ok: true as const };
  });

// Back to the day the person was approved (owner, 5 Dec 2026): everything on the account is wiped but the login and
// the approval, and the person goes through onboarding again. Owner only; never the owner's own account. The rows go
// in one transaction in the database, as the owner (admin_reset_member, migration 20261216110000: every posting
// applied to, or perhaps sent, remembered for good first, so no employer gets the same application twice); then the
// person's files, with the server's key (the owner's login only reads members' files). Counts only come back.
export const resetMember = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { user_id: string }) => d)
  .handler(async ({ context, data }) => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const sb = context.supabase as any;
    const { data: owner, error } = await sb.rpc("is_app_owner");
    if (error || owner !== true)
      return { ok: false as const, message: "Only the owner can do this." };
    const id = String(data?.user_id ?? "");
    if (!isPersonId(id) || id === context.userId)
      return { ok: false as const, message: "Not an account that can be reset." };
    const { data: done, error: failed } = await sb.rpc("admin_reset_member", { p_user: id });
    if (failed) {
      const m = String(failed.message ?? failed);
      return {
        ok: false as const,
        message: /admin_reset_member|schema cache|does not exist/i.test(m)
          ? "The reset is not switched on yet: apply migration 20261216110000_member_reset.sql."
          : `Nothing was reset: ${m.slice(0, 160)}`,
      };
    }
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { removePersonFiles } = await import("@/lib/memberpurge.server");
    const files = await removePersonFiles(supabaseAdmin, id, ["artifacts", "support"]);
    const remembered = Number((done as { remembered?: unknown } | null)?.remembered ?? 0) || 0;
    if (files.problems.length)
      return {
        ok: false as const,
        message: `The account is reset; some of their files could not be removed (${files.problems.join("; ")}). Reset again to finish.`,
      };
    return { ok: true as const, remembered, files: files.files };
  });

// The owner's answer to a request, and the login following it at once
// (accesshold.server.ts): approved releases the login, denied (refused or
// suspended) holds it again so its session cannot be refreshed. Owner only;
// never the owner's own row. The panel's direct update of members.status is
// still honoured by the scheduled tick's syncHolds, within one tick.
export const decideMember = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { user_id: string; status: "approved" | "denied" }) => d)
  .handler(async ({ context, data }) => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const sb = context.supabase as any;
    const { data: owner, error } = await sb.rpc("is_app_owner");
    if (error || owner !== true)
      return { ok: false as const, message: "Only the owner can do this." };
    const id = String(data?.user_id ?? "");
    const status = data?.status;
    if (status !== "approved" && status !== "denied")
      return { ok: false as const, message: "The answer is approved or denied." };
    if (!/^[0-9a-f-]{36}$/i.test(id) || id === context.userId)
      return { ok: false as const, message: "Not a request that can be answered." };
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const admin = supabaseAdmin as any;
    const { data: isOwner } = await admin.from("app_owner").select("user_id").eq("user_id", id).maybeSingle();
    if (isOwner) return { ok: false as const, message: "Not a request that can be answered." };
    // The row first, as the owner (row-level security decides), then the login.
    const { data: rows, error: upd } = await sb
      .from("members")
      .update({ status, decided_at: new Date().toISOString() })
      .eq("user_id", id)
      .select("user_id");
    if (upd || !rows?.length) return { ok: false as const, message: "That request was not found." };
    const { setHold } = await import("@/lib/accesshold.server");
    const failed = await setHold(supabaseAdmin.auth.admin, id, status !== "approved");
    if (failed)
      return {
        ok: false as const,
        message: "The answer is saved; the login will follow it within the next scheduled check.",
      };
    return { ok: true as const };
  });

// Bring every login into line with the request list now (owner only): the
// same as the scheduled tick does. Counts only.
export const syncAccessHolds = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const sb = context.supabase as any;
    const { data: owner, error } = await sb.rpc("is_app_owner");
    if (error || owner !== true)
      return { ok: false as const, held: 0, released: 0, failed: 0, message: "Only the owner can do this." };
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { syncHolds } = await import("@/lib/accesshold.server");
    const r = await syncHolds(supabaseAdmin, supabaseAdmin.auth.admin);
    return { ...r, ok: r.ok as boolean };
  });
