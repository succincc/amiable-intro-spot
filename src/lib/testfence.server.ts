/* eslint-disable @typescript-eslint/no-explicit-any */
// Whether the account a server-side session works for is a test account
// (testfence.ts): its sign-in address (the session's own, the login's where
// the server acts for the person, the member row's), its profile's address or
// its connected mailbox's address on a test domain. Read with the session it is
// given (the person's own rows), so it answers for that person only. Any one
// address on a test domain is enough; nothing read means a real account.
import { isTestEmail } from "@/lib/testfence";

export async function isTestAccount(supabase: any): Promise<boolean> {
  const seen: unknown[] = [];
  let me: string | null = supabase?.forUserId ? String(supabase.forUserId) : null;
  try {
    const u = await supabase?.auth?.getUser?.();
    seen.push(u?.data?.user?.email);
    me ??= u?.data?.user?.id ? String(u.data.user.id) : null;
  } catch {
    /* no sign-in to read: the rows below decide */
  }
  // The sign-in address where the session is the server's own, acting for one person (scope.server.ts forUser).
  try {
    const id = supabase?.forUserId;
    if (id && supabase?.auth?.admin?.getUserById) {
      const u = await supabase.auth.admin.getUserById(String(id));
      seen.push(u?.data?.user?.email);
    }
  } catch {
    /* not the server's own client */
  }
  // The person's own member row only: the owner's session can read everyone's.
  if (me) {
    try {
      const { data } = await supabase
        .from("members")
        .select("email")
        .eq("user_id", me)
        .maybeSingle();
      seen.push(data?.email);
    } catch {
      /* no member row (the owner) */
    }
  }
  try {
    const { data } = await supabase.from("profile").select("email").eq("id", 1).maybeSingle();
    seen.push(data?.email);
  } catch {
    /* no profile */
  }
  try {
    const { data } = await supabase.from("google_tokens").select("email").eq("id", 1).maybeSingle();
    seen.push(data?.email);
  } catch {
    /* no mailbox */
  }
  return seen.some((e) => isTestEmail(e));
}
