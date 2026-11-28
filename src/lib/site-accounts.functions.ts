import { createServerFn } from "@tanstack/react-start";

import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

// ============================================================================
// site-accounts.functions.ts — a person's portal sign-ins, read and saved
// through the panel's server so the password can be kept sealed at rest
// (sealed.ts). The browser sees each password as it is, to its own person
// only (row-level security, the caller's own session), exactly as before;
// what is stored is sealed where SEAL_KEY is set.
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
    const out: SiteAccount[] = [];
    for (const r of data ?? []) {
      out.push({ ...(r as SiteAccount), password: (await openOrNull(r.password, WHERE)) ?? "" });
    }
    return out;
  });

/** Save one sign-in for a host: the password sealed where a key is set. */
export const saveSiteAccount = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(
    (d: { host: string; email: string; password: string; note: string; session?: unknown }) => d,
  )
  .handler(async ({ context, data }) => {
    const host = String(data.host ?? "")
      .trim()
      .toLowerCase()
      .slice(0, 200);
    if (!host) return { ok: false as const, message: "A host is needed." };
    const { seal, isSealed } = await import("@/lib/sealed");
    const password = await seal(String(data.password ?? ""), WHERE);
    // A saved browser session is sealed as its JSON text (sealed.ts JSON_COLUMNS).
    // With no key set, it is stored as it came, exactly as before.
    let session: unknown = data.session;
    if (session !== undefined && session !== null) {
      const sealedText = await seal(JSON.stringify(session), "site_accounts.session_state");
      if (isSealed(sealedText)) session = sealedText;
    }
    const row = {
      user_id: context.userId,
      host,
      email: String(data.email ?? "").slice(0, 320),
      password,
      status: "active",
      note: String(data.note ?? "").slice(0, 200),
      last_used_at: null,
      ...(data.session !== undefined
        ? { session_state: session as never, session_updated_at: new Date().toISOString() }
        : {}),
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
