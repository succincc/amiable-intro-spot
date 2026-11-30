import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { removalRefusal, removeLeftovers } from "./memberremoval";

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
    if (error || owner !== true) return { ok: false as const, message: "Only the owner can do this." };
    const id = String(data?.user_id ?? "");
    const early = removalRefusal(context.userId, id, false, true);
    if (early) return { ok: false as const, message: early };
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const admin = supabaseAdmin as any;
    // Only someone on the list of requests, and never an owner: never a login that is not there.
    const { data: row } = await admin.from("members").select("user_id").eq("user_id", id).maybeSingle();
    const { data: isOwner, error: ownerUnread } = await admin.from("app_owner").select("user_id").eq("user_id", id).maybeSingle();
    if (ownerUnread) return { ok: false as const, message: "Could not check who the owner is; nothing was removed." };
    const refused = removalRefusal(context.userId, id, !!isOwner, !!row);
    if (refused) return { ok: false as const, message: refused };
    const gone = await supabaseAdmin.auth.admin.deleteUser(id);
    if (gone.error) return { ok: false as const, message: gone.error.message };
    // After the login: a trigger may write the event log while the cascade runs.
    const failed = await removeLeftovers(admin, id);
    if (failed.length) return { ok: false as const, message: `The login is removed; some of the person's records could not be: ${failed.join(", ")}. They stay out of every page (nobody signed in can read them); tell the engineer.` };
    return { ok: true as const };
  });
