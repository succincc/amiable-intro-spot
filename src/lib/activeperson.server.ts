/* eslint-disable @typescript-eslint/no-explicit-any */
// ============================================================================
// activeperson.server.ts: the one way a server function reaches the server's
// own client for the signed-in person (asr/life, deep scan of 0949b97,
// warnings on callingStatus and saveCallingKeys).
//
// requireSupabaseAuth asks only "is somebody signed in". Row level security
// asks more: an active member (public.is_active_member(): the owner, or an
// approved person). A function that then works with the server's own key
// steps around row level security, so a login that was revoked or is still
// waiting for the owner's yes, holding a token not yet expired, reached that
// function's rows although the database itself would have shown it none.
//
// So the server's client is handed out here and nowhere else in a server
// function, and only after the database has said, as the signed-in person,
// that they are active. A revoked or held login gets null: nothing read,
// nothing written. A check that cannot be made (the database did not answer)
// is "not active".
// ============================================================================

/** Whether the signed-in person is active (the owner, or an approved member), asked of the database as that person. */
export async function isActivePerson(supabase: any): Promise<boolean> {
  try {
    const r = await supabase.rpc("is_active_member");
    return !r?.error && r?.data === true;
  } catch {
    return false;
  }
}

/** What a function answers a login that is not active: the same words for every one of them. */
export const NOT_ACTIVE = "This account is not active.";

type Deps = { admin?: any; forUser?: (admin: any, person: string) => any };

/**
 * The server's own client, limited to the signed-in person's rows (scope.server.ts forUser), for an
 * active person; null for anybody else. `context` is requireSupabaseAuth's: the person's own
 * session client and their id.
 */
export async function serverClientFor(context: { supabase: any; userId: string }, deps: Deps = {}): Promise<any | null> {
  if (!(await isActivePerson(context.supabase))) return null;
  const admin = deps.admin ?? (await import("@/integrations/supabase/client.server")).supabaseAdmin;
  const scope = deps.forUser ?? (await import("@/lib/scope.server")).forUser;
  return scope(admin, context.userId);
}
