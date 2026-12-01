import { createServerFn } from "@tanstack/react-start";

import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import type { VisibilityChange, VisibilityState } from "@/lib/visibility.server";
import type { PageValue } from "@/lib/visibility";

// ============================================================================
// visibility.functions.ts: the signed-in person's opt-in recruiter visibility
// (Workstream 10; src/lib/visibility.ts for the rules). All OFF by default.
//
//   getVisibility()                 what is on, the fields chosen, what is
//                                   published, the page's address, recruiter
//                                   search wording from the person's own words
//   setVisibility({...})            enabled, fields ({ key: true|false }),
//                                   public_page, contact_opt_in, portfolio_url
//                                   (turning on never publishes)
//   publishVisibility()             build the page now from the person's own
//                                   profile facts, the chosen fields only
//   revokeVisibility()              off, page gone, nothing published kept,
//                                   any authorised introduction revoked
//   authorizeIntroduction({ draftHash, domain })
//                                   the person's approval of ONE exact message
//                                   to one recipient domain (nothing is sent)
//   getPublicPortfolio({ slug })    the public page's data (no sign-in): only
//                                   the published, chosen fields of an enabled,
//                                   unrevoked page, and only while the panel's
//                                   PUBLIC_PORTFOLIO_PAGES is 1
// ============================================================================

export const getVisibility = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }): Promise<VisibilityState> => {
    const { readVisibility } = await import("@/lib/visibility.server");
    return readVisibility(context.supabase);
  });

export const setVisibility = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: VisibilityChange) => {
    const out: VisibilityChange = {};
    for (const k of ["enabled", "public_page", "contact_opt_in"] as const)
      if (typeof d?.[k] === "boolean") out[k] = d[k];
    if (d?.fields && typeof d.fields === "object" && !Array.isArray(d.fields)) {
      out.fields = Object.fromEntries(
        Object.entries(d.fields)
          .filter(([, v]) => v === true || v === false)
          .slice(0, 40),
      ) as Record<string, boolean>;
    }
    if (d?.portfolio_url === null || typeof d?.portfolio_url === "string")
      out.portfolio_url = d.portfolio_url === null ? null : d.portfolio_url.slice(0, 500);
    return out;
  })
  .handler(async ({ context, data }): Promise<{ ok: boolean; error?: string }> => {
    const { saveVisibility } = await import("@/lib/visibility.server");
    return saveVisibility(context.supabase, String(context.userId), data);
  });

export const publishVisibility = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(
    async ({
      context,
    }): Promise<{ ok: boolean; error?: string; published?: Record<string, PageValue> }> => {
      const { publishVisibility: publish } = await import("@/lib/visibility.server");
      return publish(context.supabase, String(context.userId));
    },
  );

export const revokeVisibility = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }): Promise<{ ok: boolean; error?: string }> => {
    const { revokeVisibility: revoke } = await import("@/lib/visibility.server");
    return revoke(context.supabase, String(context.userId));
  });

export const authorizeIntroduction = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { draftHash: string; domain: string }) => ({
    draftHash: String(d?.draftHash ?? "")
      .toLowerCase()
      .slice(0, 64),
    domain: String(d?.domain ?? "")
      .toLowerCase()
      .trim()
      .slice(0, 253),
  }))
  .handler(async ({ context, data }): Promise<{ ok: boolean; error?: string }> => {
    const { authorizeIntroduction: authorize } = await import("@/lib/visibility.server");
    return authorize(context.supabase, String(context.userId), data.draftHash, data.domain);
  });

export const getPublicPortfolio = createServerFn({ method: "POST" })
  .inputValidator((d: { slug: string }) => ({
    slug: String(d?.slug ?? "")
      .toLowerCase()
      .slice(0, 32),
  }))
  .handler(async ({ data }): Promise<{ page: Record<string, PageValue> | null }> => {
    const { publicPortfolio } = await import("@/lib/visibility.server");
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    return { page: await publicPortfolio(supabaseAdmin, data.slug) };
  });
