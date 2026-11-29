import { createServerFn } from "@tanstack/react-start";

import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

// ============================================================================
// site-accounts.functions.ts — a person's portal sign-ins, read and saved
// through the panel's server so the password can be kept sealed at rest
// (sealed.ts). The browser sees each password as it is, to its own person
// only (row-level security, the caller's own session), exactly as before;
// what is stored is sealed where SEAL_KEY is set.
//
// Employers' portals only. A job board's sign-in (LinkedIn, Indeed,
// ZipRecruiter, Monster, Glassdoor) is refused here and by the database
// (boardhosts.ts, migration 20261130200000), one saved by an older version
// is never opened or listed, and no browser session is taken from the
// panel at all: the card that sent board logins and session cookies is
// gone, and nothing else ever sent a session.
// ============================================================================

export type SiteAccount = {
  host: string;
  email: string;
  password: string;
  status: string;
  note: string | null;
  created_at?: string | null;
  session_updated_at?: string | null;
};

const WHERE = "site_accounts.password";

/** This person's sign-ins, passwords opened; one that cannot be opened reads as empty. */
export const listSiteAccounts = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { data, error } = await context.supabase
      .from("site_accounts")
      .select("host,email,password,status,note,created_at,session_updated_at")
      .order("created_at", { ascending: false });
    if (error) throw new Error(error.message);
    const { openOrNull } = await import("@/lib/sealed");
    const { isBoardHost } = await import("@/lib/boardhosts");
    const out: SiteAccount[] = [];
    for (const r of data ?? []) {
      // A board's sign-in left from before its removal: never opened, never shown.
      if (isBoardHost(r.host)) continue;
      out.push({ ...(r as SiteAccount), password: (await openOrNull(r.password, WHERE)) ?? "" });
    }
    return out;
  });

/** Save one sign-in for a host: the password sealed where a key is set. */
export const saveSiteAccount = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { host: string; email: string; password: string; note: string }) => ({
    host: d?.host,
    email: d?.email,
    password: d?.password,
    note: d?.note,
  }))
  .handler(async ({ context, data }) => {
    const host = String(data.host ?? "")
      .trim()
      .toLowerCase()
      .slice(0, 200);
    if (!host) return { ok: false as const, message: "A host is needed." };
    const { isBoardHost, BOARD_SIGN_IN_REFUSED } = await import("@/lib/boardhosts");
    if (isBoardHost(host)) return { ok: false as const, message: BOARD_SIGN_IN_REFUSED };
    const { seal } = await import("@/lib/sealed");
    const password = await seal(String(data.password ?? ""), WHERE);
    const row = {
      user_id: context.userId,
      host,
      email: String(data.email ?? "").slice(0, 320),
      password,
      status: "active",
      note: String(data.note ?? "").slice(0, 200),
      last_used_at: null,
    };
    const { error } = await context.supabase
      .from("site_accounts")
      .upsert(row, { onConflict: "user_id,host" });
    return error ? { ok: false as const, message: error.message } : { ok: true as const };
  });

/** Remove the sign-in for a host. */
export const removeSiteAccount = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { host: string }) => d)
  .handler(async ({ context, data }) => {
    const { error } = await context.supabase
      .from("site_accounts")
      .delete()
      .eq("host", String(data.host ?? ""));
    return error ? { ok: false as const, message: error.message } : { ok: true as const };
  });
