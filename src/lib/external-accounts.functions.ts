import { createServerFn } from "@tanstack/react-start";
import { setResponseHeader } from "@tanstack/react-start/server";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { isExternalProvider, type ExternalProviderId } from "@/lib/external-accounts";

export const listExternalAccounts = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { listMemberExternalAccounts } = await import("@/lib/external-accounts.server");
    return listMemberExternalAccounts(context.supabase);
  });

export const startExternalAccountOAuth = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: { provider: ExternalProviderId }) => {
    if (!isExternalProvider(input?.provider)) throw new Error("Unknown provider");
    return { provider: input.provider };
  })
  .handler(async ({ context, data }) => {
    const { buildAuthorizationStart } = await import("@/lib/external-accounts.server");
    const res = await buildAuthorizationStart(context.userId, data.provider);
    if (res.ok) {
      setResponseHeader("Set-Cookie", res.cookieHeader);
      return { ok: true as const, url: res.url };
    }
    return res;
  });

export const validateExternalAccount = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: { provider: ExternalProviderId }) => {
    if (!isExternalProvider(input?.provider)) throw new Error("Unknown provider");
    return { provider: input.provider };
  })
  .handler(async ({ context, data }) => {
    const { refreshMemberTokenIfNeeded } = await import("@/lib/external-accounts.server");
    return refreshMemberTokenIfNeeded(context.supabase, data.provider);
  });

export const disconnectExternalAccount = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: { provider: ExternalProviderId }) => {
    if (!isExternalProvider(input?.provider)) throw new Error("Unknown provider");
    return { provider: input.provider };
  })
  .handler(async ({ context, data }) => {
    const { revokeMemberConnection } = await import("@/lib/external-accounts.server");
    return revokeMemberConnection(context.supabase, data.provider);
  });

export const setExternalAccountPrefs = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(
    (input: { provider: ExternalProviderId; search_enabled?: boolean; respect_autopilot?: boolean }) => {
      if (!isExternalProvider(input?.provider)) throw new Error("Unknown provider");
      return {
        provider: input.provider,
        ...(typeof input.search_enabled === "boolean" ? { search_enabled: input.search_enabled } : {}),
        ...(typeof input.respect_autopilot === "boolean" ? { respect_autopilot: input.respect_autopilot } : {}),
      };
    },
  )
  .handler(async ({ context, data }) => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const db = context.supabase as any;
    const patch: Record<string, unknown> = {
      updated_at: new Date().toISOString(),
      apply_enabled: false, // never enabled until provider authorization is verified
    };
    if (typeof data.search_enabled === "boolean") patch["search_enabled"] = data.search_enabled;
    if (typeof data.respect_autopilot === "boolean") patch["respect_autopilot"] = data.respect_autopilot;
    const { error } = await db
      .from("external_account_connections")
      .update(patch)
      .eq("provider", data.provider);
    if (error) throw new Error(error.message);
    return { ok: true };
  });