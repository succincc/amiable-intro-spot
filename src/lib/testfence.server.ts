/* eslint-disable @typescript-eslint/no-explicit-any */
// Whether the account a server-side session works for is a test account
// (testfence.ts): its sign-in address, its profile's address or its
// connected mailbox's address on a test domain. Read with the session it is
// given (the person's own rows), so it answers for that person only. Any one
// address on a test domain is enough; nothing read means a real account.
import { isTestEmail } from "@/lib/testfence";

export async function isTestAccount(supabase: any): Promise<boolean> {
  const seen: unknown[] = [];
  try {
    const u = await supabase?.auth?.getUser?.();
    seen.push(u?.data?.user?.email);
  } catch {
    /* no sign-in to read: the rows below decide */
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
